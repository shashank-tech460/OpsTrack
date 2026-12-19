import { randomBytes } from 'node:crypto';
import type { Connection } from 'mongoose';
import supertest from 'supertest';
import { apiSuccessSchema, authContextSchema } from '@opstrack/contracts';
import type { UserRole } from '@opstrack/contracts';
import { createApp, initializeApiRoutes } from '../src/app.js';
import { provisionAccount, userModel } from '../src/auth/users.js';
import { isDatabaseReady } from '../src/database.js';

export const origin = 'http://127.0.0.1:5173';
export const servicesPath = '/api/v1/services';
export const incidentsPath = '/api/v1/incidents';

export const featureConfig = {
  NODE_ENV: 'test',
  APP_ORIGIN: origin,
  SESSION_SECRET: randomBytes(32).toString('base64url'),
} as const;

export async function coreClient(connection: Connection) {
  return supertest(
    createApp({
      config: featureConfig,
      checkDatabase: () => isDatabaseReady(connection),
      ...(await initializeApiRoutes(connection, featureConfig)),
      logger: { info() {}, error() {} },
    }),
  );
}

type Client = Awaited<ReturnType<typeof coreClient>>;

export async function featureSession(
  client: Client,
  connection: Connection,
  role: UserRole,
  label: string = role,
) {
  const password = randomBytes(18).toString('base64url');
  const email = `${label}@example.test`;
  await provisionAccount(userModel(connection), { email, password, role, displayName: label });
  const response = await client
    .post('/api/v1/auth/login')
    .set('Origin', origin)
    .set('X-OpsTrack-Intent', 'login')
    .send({ email, password })
    .expect(200);
  const { user, csrfToken } = apiSuccessSchema(authContextSchema).parse(response.body).data;
  const cookies: unknown = response.headers['set-cookie'];
  const cookie = Array.isArray(cookies) ? cookies[0] : undefined;
  if (typeof cookie !== 'string') throw new Error('Expected a session cookie.');
  const sessionCookie = cookie.split(';', 1)[0] ?? '';
  return {
    user: { id: user.id, displayName: user.displayName },
    cookie: sessionCookie,
    csrfToken,
    headers: { Cookie: sessionCookie, Origin: origin, 'X-CSRF-Token': csrfToken },
  };
}
