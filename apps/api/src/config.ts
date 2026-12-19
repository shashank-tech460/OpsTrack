import { isIP } from 'node:net';
import { environmentSchema } from '@opstrack/contracts';
import { z } from 'zod';

const TEST_URI = /^mongodb:\/\/(?:127\.0\.0\.1|\[::1\])(?::([1-9][0-9]{0,4}))?$/;
const TEST_DATABASE = /^opstrack_test_[a-f0-9]{24}$/;

export function isTestMongoUri(value: string): boolean {
  const match = TEST_URI.exec(value);
  return match !== null && match[0] === value && Number(match[1] ?? 27017) <= 65_535;
}

export function isTestDatabaseName(value: string): boolean {
  return TEST_DATABASE.test(value);
}

function isSessionSecret(value: string): boolean {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) return false;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.toString('base64url') === value && bytes.some((byte) => byte !== bytes[0]);
}

const environment = z
  .object({
    NODE_ENV: environmentSchema.default('development'),
    HOST: z
      .string()
      .refine((value) => isIP(value) !== 0)
      .default('127.0.0.1'),
    PORT: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.number().int().min(1).max(65_535))
      .default(4000),
    APP_ORIGIN: z.url().default('http://127.0.0.1:5173'),
    MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\/\S+$/),
    MONGODB_DB_NAME: z.string().regex(/^[a-z][a-z0-9_]{0,62}$/),
    SESSION_SECRET: z.string().refine(isSessionSecret),
    TRUSTED_PROXY_IP: z
      .string()
      .refine((value) => isIP(value) !== 0)
      .optional(),
  })
  .superRefine((config, ctx) => {
    const origin = new URL(config.APP_ORIGIN);
    const production = config.NODE_ENV === 'production';
    const validOrigin =
      config.APP_ORIGIN === origin.origin &&
      (production
        ? origin.protocol === 'https:'
        : origin.protocol === 'http:' &&
          ['127.0.0.1', '[::1]', 'localhost'].includes(origin.hostname));
    if (!validOrigin)
      ctx.addIssue({ code: 'custom', path: ['APP_ORIGIN'], message: 'Invalid origin.' });

    if (!production && !['127.0.0.1', '::1'].includes(config.HOST)) {
      ctx.addIssue({ code: 'custom', path: ['HOST'], message: 'Use a loopback address.' });
    }

    if (production !== Boolean(config.TRUSTED_PROXY_IP)) {
      ctx.addIssue({
        code: 'custom',
        path: ['TRUSTED_PROXY_IP'],
        message: 'Set a single trusted proxy IP in production only.',
      });
    }

    if (
      (config.NODE_ENV === 'development' && config.MONGODB_DB_NAME !== 'opstrack_dev') ||
      (config.NODE_ENV === 'test' && !isTestDatabaseName(config.MONGODB_DB_NAME)) ||
      (production &&
        (config.MONGODB_DB_NAME === 'opstrack_dev' ||
          config.MONGODB_DB_NAME.startsWith('opstrack_test_')))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_DB_NAME'],
        message: 'Invalid database for environment.',
      });
    }

    if (config.NODE_ENV === 'test' && !isTestMongoUri(config.MONGODB_URI)) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'Use a database-free loopback URI.',
      });
    }
  });

export type AppConfig = z.infer<typeof environment>;

export class ConfigurationError extends Error {}

export function loadConfig(source: Record<string, string | undefined> = process.env): AppConfig {
  const config = environment.safeParse(source);
  if (config.success) return config.data;

  const fields = [...new Set(config.error.issues.map((issue) => issue.path.join('.')))];
  throw new ConfigurationError('Invalid environment configuration for ' + fields.join(', ') + '.');
}
