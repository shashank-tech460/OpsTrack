import { TextDecoder } from 'node:util';
import { z } from 'zod';
import { userRoleSchema } from '@opstrack/contracts';
import {
  AccountExistsError,
  InvalidAccountError,
  provisionAccount,
  userModel,
} from '../src/auth/users.js';
import { ConfigurationError, isTestMongoUri, loadConfig } from '../src/config.js';
import { connectDatabase } from '../src/database.js';

const inputSchema = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('account'),
    email: z.string(),
    displayName: z.string(),
    role: userRoleSchema,
    password: z.string(),
  }),
  z.strictObject({ mode: z.literal('demo'), role: userRoleSchema, password: z.string() }),
]);

async function readInput() {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > 8192) throw new InvalidAccountError('Account input is too large.');
    chunks.push(bytes);
  }
  try {
    const value: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
    );
    const parsed = inputSchema.safeParse(value);
    if (!parsed.success) throw new InvalidAccountError('Invalid account input.');
    return parsed.data;
  } catch {
    throw new InvalidAccountError('Invalid account input.');
  }
}

async function main() {
  if (process.stdin.isTTY)
    throw new InvalidAccountError(
      'Use scripts/Provision-OpsTrackUser.ps1 for a masked password prompt.',
    );
  const input = await readInput();
  const config = loadConfig();

  if (
    input.mode === 'demo' &&
    (config.NODE_ENV === 'production' || !isTestMongoUri(config.MONGODB_URI))
  ) {
    throw new InvalidAccountError(
      'Demo accounts require a local development or isolated test database.',
    );
  }

  const account =
    input.mode === 'demo'
      ? {
          email: 'demo.' + input.role + '@example.test',
          displayName: 'Demo ' + input.role,
          role: input.role,
          password: input.password,
        }
      : {
          email: input.email,
          displayName: input.displayName,
          role: input.role,
          password: input.password,
        };

  const database = await connectDatabase(config);
  try {
    const users = userModel(database);
    await users.createIndexes();
    const user = await provisionAccount(users, account);
    console.info('Created OpsTrack ' + user.role + ' account.');
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof InvalidAccountError ||
      error instanceof AccountExistsError ||
      error instanceof ConfigurationError
      ? error.message
      : 'Account provisioning failed. Check the OpsTrack database and settings.',
  );
  process.exitCode = 1;
});
