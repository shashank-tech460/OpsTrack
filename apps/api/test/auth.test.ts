import { randomBytes, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { Router } from 'express';
import supertest from 'supertest';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiErrorSchema, apiSuccessSchema, authContextSchema } from '@opstrack/contracts';
import { createApp } from '../src/app.js';
import { createAuthRouter } from '../src/auth/router.js';
import { requireAuthenticated, requireRole } from '../src/auth/guards.js';
import { configureSessions, sessionLifetimeMs } from '../src/auth/sessions.js';
import {
  AccountExistsError,
  InvalidAccountError,
  provisionAccount,
  userModel,
} from '../src/auth/users.js';
import { connectDatabase, isDatabaseReady } from '../src/database.js';
import * as passwords from '../src/password.js';
import { assertTestDatabase, openTestDatabase, requireTestUri } from './test-database.js';

const origin = 'http://127.0.0.1:5173';
const secureOrigin = 'https://opstrack.example';
const path = '/api/v1/auth';
const memberEmail = 'member@example.test';
const adminEmail = 'admin@example.test';
const password = randomBytes(24).toString('base64url');
const secret = randomBytes(32).toString('base64url');
type Client = ReturnType<typeof supertest>;
type TestDatabase = Awaited<ReturnType<typeof openTestDatabase>>;

function cookieHeader(response: Response): string {
  const cookies: unknown = response.headers['set-cookie'];
  const cookie = Array.isArray(cookies) ? cookies[0] : undefined;
  if (typeof cookie !== 'string') throw new Error('Expected a session cookie.');
  return cookie;
}

function sessionCookie(response: Response): string {
  return cookieHeader(response).split(';')[0] ?? '';
}

function digest(cookie: string): string {
  const value = decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1));
  const id = /^s:([A-Za-z0-9_-]{43})\./.exec(value)?.[1];
  if (!id) throw new Error('Expected a signed opaque session identifier.');
  return createHash('sha256').update(id).digest('hex');
}

function login(client: Client, email = memberEmail, candidate = password) {
  return client
    .post(path + '/login')
    .set('Origin', origin)
    .set('X-OpsTrack-Intent', 'login')
    .send({ email, password: candidate });
}

function context(response: Response) {
  const parsed = apiSuccessSchema(authContextSchema).safeParse(response.body);
  if (!parsed.success) throw new Error('Expected an authentication context.');
  return parsed.data.data;
}

function logout(client: Client, cookie: string, csrfToken?: string) {
  const request = client
    .post(path + '/logout')
    .set('Origin', origin)
    .set('Cookie', cookie);
  return csrfToken ? request.set('X-CSRF-Token', csrfToken) : request;
}

function expectThrottled(response: Response, retryAfter: number) {
  const { error } = apiErrorSchema.parse(response.body);
  expect(error).toEqual({
    code: 'LOGIN_THROTTLED',
    message: 'Try signing in again later.',
    requestId: response.headers['x-request-id'],
  });
  expect(response.headers['retry-after']).toBe(String(retryAfter));
  expect(response.headers['set-cookie']).toBeUndefined();
}

function signal() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('authentication and authorization with isolated MongoDB', () => {
  let database: TestDatabase | undefined;
  let client: Client;
  const authConfig = { NODE_ENV: 'test', SESSION_SECRET: secret } as const;

  function requireDatabase(): TestDatabase {
    if (!database) throw new Error('Expected an allocated test database.');
    assertTestDatabase(database.name, database.connection.name);
    return database;
  }

  function sessionRows() {
    const db = requireDatabase().connection.db;
    if (!db) throw new Error('The test MongoDB connection is absent.');
    return db.collection('sessions');
  }

  async function productionClient(proxyIp: string) {
    const { connection } = requireDatabase();
    return supertest(
      createApp({
        config: { NODE_ENV: 'production', APP_ORIGIN: secureOrigin, TRUSTED_PROXY_IP: proxyIp },
        checkDatabase: () => isDatabaseReady(connection),
        authRouter: await createAuthRouter(connection, {
          NODE_ENV: 'production',
          SESSION_SECRET: secret,
        }),
        logger: { info() {}, error() {} },
      }),
    );
  }

  beforeAll(async () => {
    database = await openTestDatabase(process.env.MONGODB_TEST_URI);
    const users = userModel(database.connection);
    await users.createIndexes();
    await provisionAccount(users, {
      email: memberEmail,
      displayName: 'Synthetic Member',
      role: 'member',
      password,
    });
    await provisionAccount(users, {
      email: adminEmail,
      displayName: 'Synthetic Admin',
      role: 'admin',
      password,
    });
  });

  beforeEach(async () => {
    const { connection } = requireDatabase();
    const authRouter = await createAuthRouter(connection, authConfig);
    client = supertest(
      createApp({
        config: { NODE_ENV: 'test', APP_ORIGIN: origin },
        checkDatabase: () => isDatabaseReady(connection),
        authRouter,
        logger: { info() {}, error() {} },
      }),
    );
  });

  afterAll(async () => {
    await database?.cleanup();
  });

  it('provisions normalized users, enforces uniqueness atomically, and excludes password hashes', async () => {
    const users = userModel(requireDatabase().connection);
    const input = {
      email: '   Operator@Example.Test ',
      displayName: ' Test Operator ',
      role: 'member',
      password,
    };
    const outcomes = await Promise.allSettled([
      provisionAccount(users, input),
      provisionAccount(users, { ...input, email: 'operator@example.test', role: 'admin' }),
    ]);
    expect(outcomes.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = outcomes.find((result) => result.status === 'rejected');
    expect(rejected?.reason).toBeInstanceOf(AccountExistsError);

    const normal = await users.findOne({ email: 'operator@example.test' }).exec();
    const withHash = await users
      .findOne({ email: 'operator@example.test' })
      .select('+passwordHash')
      .exec();
    expect(normal?.displayName).toBe('Test Operator');
    expect(normal?.active).toBe(true);
    expect(normal?.createdAt instanceof Date).toBe(true);
    expect(normal?.passwordHash === undefined).toBe(true);
    expect(withHash?.passwordHash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
    expect(withHash ? Object.hasOwn(withHash.toJSON(), 'passwordHash') : true).toBe(false);
    expect(await users.countDocuments({ email: 'operator@example.test' })).toBe(1);
  });

  it('provisions and authenticates a display name at the Unicode code-point limit', async () => {
    const email = 'unicode-display@example.test';
    const displayName = '🧑'.repeat(80);
    const users = userModel(requireDatabase().connection);
    const account = { email, displayName, password, role: 'member' };
    await expect(
      provisionAccount(users, { ...account, displayName: `${displayName}x` }),
    ).rejects.toBeInstanceOf(InvalidAccountError);
    const created = await provisionAccount(users, account);
    const authenticated = context(await login(client, email).expect(200)).user;
    expect(authenticated).toEqual(created);
    expect(authenticated.displayName).toBe(displayName);
  });

  it('rejects malformed operator input without creating an account', async () => {
    const users = userModel(requireDatabase().connection);
    const input = {
      email: 'invalid-provision@example.test',
      displayName: 'Synthetic',
      role: 'member',
    };
    await expect(provisionAccount(users, { ...input, password: 'short' })).rejects.toBeInstanceOf(
      InvalidAccountError,
    );
    await expect(
      provisionAccount(users, { ...input, password: '🙂'.repeat(33) }),
    ).rejects.toBeInstanceOf(InvalidAccountError);
    await expect(
      provisionAccount(users, { ...input, password, role: 'owner' }),
    ).rejects.toBeInstanceOf(InvalidAccountError);
    expect(await users.exists({ email: input.email })).toBeNull();
  });

  it('provisions a synthetic demo account through the operator CLI without returning secrets', async () => {
    const { name } = requireDatabase();
    const result = spawnSync(
      process.execPath,
      ['--import=tsx', 'apps/api/scripts/provision-user.ts'],
      {
        input: JSON.stringify({ mode: 'demo', role: 'member', password }),
        encoding: 'utf8',
        timeout: 10_000,
        windowsHide: true,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          MONGODB_URI: requireTestUri(process.env.MONGODB_TEST_URI),
          MONGODB_DB_NAME: name,
          SESSION_SECRET: secret,
        },
      },
    );
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('Created OpsTrack member account.');
    expect((result.stdout + result.stderr).includes(password)).toBe(false);
    const response = await login(client, 'demo.member@example.test').expect(200);
    expect(context(response).user.role).toBe('member');
  });

  it.runIf(process.platform === 'win32')(
    'passes a masked Unicode password through the PowerShell operator command',
    async () => {
      const { name } = requireDatabase();
      const candidate = randomBytes(18).toString('base64url') + '\u00e9';
      const command = [
        'function Read-Host {',
        '  $value = $env:OPSTRACK_SYNTHETIC_PROMPT',
        "  [Environment]::SetEnvironmentVariable('OPSTRACK_SYNTHETIC_PROMPT', $null, 'Process')",
        '  ConvertTo-SecureString -String $value -AsPlainText -Force',
        '}',
        '& .\\scripts\\Provision-OpsTrackUser.ps1 -Demo -Role admin',
      ].join('\n');
      const result = spawnSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', command],
        {
          encoding: 'utf8',
          timeout: 10_000,
          windowsHide: true,
          env: {
            ...process.env,
            NODE_ENV: 'test',
            MONGODB_URI: requireTestUri(process.env.MONGODB_TEST_URI),
            MONGODB_DB_NAME: name,
            SESSION_SECRET: secret,
            OPSTRACK_SYNTHETIC_PROMPT: candidate,
          },
        },
      );
      expect(result.status).toBe(0);
      expect(result.stdout.trim()).toBe('Created OpsTrack admin account.');
      expect((result.stdout + result.stderr).includes(candidate)).toBe(false);
      const response = await login(client, 'demo.admin@example.test', candidate).expect(200);
      expect(context(response).user.role).toBe('admin');
    },
  );

  it('signs in normalized email, issues a scoped cookie, and stores only a digest of the identifier', async () => {
    const response = await login(client, '  MEMBER@EXAMPLE.TEST  ').expect(200);
    expect(context(response).user).toMatchObject({
      displayName: 'Synthetic Member',
      email: memberEmail,
      role: 'member',
    });
    expect(/passwordHash|\$argon2id/.test(response.text) || response.text.includes(password)).toBe(
      false,
    );
    expect(response.headers['cache-control']).toBe('no-store');
    const cookie = cookieHeader(response);
    expect(/^opstrack_sid=/.test(cookie)).toBe(true);
    expect(
      /HttpOnly/i.test(cookie) && /SameSite=Lax/i.test(cookie) && /Path=\//i.test(cookie),
    ).toBe(true);
    expect(/; (?:Secure|Domain=)/i.test(cookie)).toBe(false);

    const tokenDigest = digest(sessionCookie(response));
    const session = await sessionRows().findOne({ tokenDigest });
    expect(Boolean(session)).toBe(true);
    expect(Object.keys(session ?? {}).sort()).toEqual([
      '_id',
      'createdAt',
      'csrfToken',
      'expiresAt',
      'tokenDigest',
      'userId',
    ]);
    expect(session?.expiresAt.getTime() - session?.createdAt.getTime()).toBe(sessionLifetimeMs);
    expect(session?.expiresAt.toISOString()).toBe(context(response).expiresAt);
    expect(
      (await sessionRows().listIndexes().toArray()).some((index) => index.expireAfterSeconds === 0),
    ).toBe(true);
  });

  it('gives identical safe errors for wrong, missing, and inactive credentials', async () => {
    const users = userModel(requireDatabase().connection);
    await provisionAccount(users, {
      email: 'inactive@example.test',
      displayName: 'Inactive',
      role: 'member',
      password,
    });
    await users.updateOne({ email: 'inactive@example.test' }, { active: false });

    for (const [email, candidate] of [
      [memberEmail, 'wrong'],
      ['absent@example.test', password],
      ['inactive@example.test', password],
    ] as const) {
      const response = await login(client, email, candidate).expect(401);
      expect(response.body.error).toMatchObject({
        code: 'INVALID_CREDENTIALS',
        message: 'Email or password is incorrect.',
      });
      expect(Object.keys(response.body.error).sort()).toEqual(['code', 'message', 'requestId']);
      expect(response.headers['set-cookie']).toBeUndefined();
    }
  });

  it('loads authentication after creating a fresh app and MongoDB connection without renewing the expiry', async () => {
    const response = await login(client).expect(200);
    const cookie = sessionCookie(response);
    const { name } = requireDatabase();
    const newConnection = await connectDatabase({
      MONGODB_URI: requireTestUri(process.env.MONGODB_TEST_URI),
      MONGODB_DB_NAME: name,
    });
    try {
      assertTestDatabase(name, newConnection.name);
      const newClient = supertest(
        createApp({
          config: { NODE_ENV: 'test', APP_ORIGIN: origin },
          checkDatabase: () => isDatabaseReady(newConnection),
          authRouter: await createAuthRouter(newConnection, authConfig),
          logger: { info() {}, error() {} },
        }),
      );
      const reply = await newClient
        .get(path + '/me')
        .set('Cookie', cookie)
        .expect(200);
      expect(context(reply).expiresAt).toBe(context(response).expiresAt);
      expect(context(reply).csrfToken === context(response).csrfToken).toBe(true);
      expect(reply.headers['set-cookie']).toBeUndefined();
      const stored = await sessionRows().findOne({ tokenDigest: digest(cookie) });
      expect(stored?.expiresAt.toISOString()).toBe(context(response).expiresAt);
    } finally {
      await newConnection.close();
    }
  });

  it('rejects expired sessions regardless of cookie lifetime', async () => {
    const response = await login(client).expect(200);
    const cookie = sessionCookie(response);
    await sessionRows().updateOne(
      { tokenDigest: digest(cookie) },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );
    const reply = await client
      .get(path + '/me')
      .set('Cookie', cookie)
      .expect(401);
    expect(reply.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('expires a persisted session at equality without renewing it immediately before', async () => {
    const response = await login(client).expect(200);
    const cookie = sessionCookie(response);
    const expiresAt = Date.parse(context(response).expiresAt);
    const me = () => client.get(path + '/me').set('Cookie', cookie);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(expiresAt - 1);
      const before = await me().expect(200);
      expect(Date.parse(context(before).expiresAt)).toBe(expiresAt);
      expect(before.headers['set-cookie']).toBeUndefined();
      vi.setSystemTime(expiresAt);
      const expired = await me().expect(401);
      expect(expired.body.error.code).toBe('AUTH_REQUIRED');
      const row = await sessionRows().findOne({ tokenDigest: digest(cookie) });
      expect(row?.expiresAt).toEqual(new Date(expiresAt));
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns a safe 503 on session store outages and leaves the browser cookie intact', async () => {
    const cookie = sessionCookie(await login(client).expect(200));
    const { name } = requireDatabase();
    const connection = await connectDatabase({
      MONGODB_URI: requireTestUri(process.env.MONGODB_TEST_URI),
      MONGODB_DB_NAME: name,
    });
    try {
      assertTestDatabase(name, connection.name);
      const unavailable = supertest(
        createApp({
          config: { NODE_ENV: 'test', APP_ORIGIN: origin },
          checkDatabase: () => isDatabaseReady(connection),
          authRouter: await createAuthRouter(connection, authConfig),
          logger: { info() {}, error() {} },
        }),
      );
      await connection.close();
      const result = await unavailable
        .get(path + '/me')
        .set('Cookie', cookie)
        .expect(503);
      expect(result.body.error.code).toBe('DATABASE_UNAVAILABLE');
      expect(result.headers['set-cookie']).toBeUndefined();
    } finally {
      await connection.close();
    }
    await client
      .get(path + '/me')
      .set('Cookie', cookie)
      .expect(200);
  });

  it('rotates the identifier and CSRF token when an invalidated identity signs in as another user', async () => {
    const first = await login(client).expect(200);
    const cookie = sessionCookie(first);
    const users = userModel(requireDatabase().connection);
    await users.updateOne({ email: memberEmail }, { active: false });
    try {
      const blocked = await client
        .get(path + '/me')
        .set('Cookie', cookie)
        .expect(401);
      expect(blocked.body.error.code).toBe('AUTH_REQUIRED');
      const fresh = await login(client, adminEmail).set('Cookie', cookie).expect(200);
      expect(sessionCookie(fresh) !== cookie).toBe(true);
      expect(context(fresh).csrfToken !== context(first).csrfToken).toBe(true);
      expect(context(fresh).user.role).toBe('admin');
      expect(await sessionRows().findOne({ tokenDigest: digest(cookie) })).toBeNull();
    } finally {
      await users.updateOne({ email: memberEmail }, { active: true });
    }
    await client
      .get(path + '/me')
      .set('Cookie', cookie)
      .expect(401);
  });

  it('rejects a second login while a valid session is in use', async () => {
    const first = await login(client).expect(200);
    const denied = await login(client, adminEmail).set('Cookie', sessionCookie(first)).expect(409);
    expect(denied.body.error.code).toBe('ALREADY_AUTHENTICATED');
    expect(denied.headers['set-cookie']).toBeUndefined();
  });

  it('destroys only the current session and clears its cookie on logout', async () => {
    const first = await login(client).expect(200);
    const independent = await login(client, adminEmail).expect(200);
    const cookie = sessionCookie(first);
    const removed = await logout(client, cookie, context(first).csrfToken).expect(204);
    expect(/^opstrack_sid=;/.test(cookieHeader(removed))).toBe(true);
    expect(await sessionRows().findOne({ tokenDigest: digest(cookie) })).toBeNull();
    await client
      .get(path + '/me')
      .set('Cookie', cookie)
      .expect(401);
    const survivor = await client
      .get(path + '/me')
      .set('Cookie', sessionCookie(independent))
      .expect(200);
    expect(context(survivor).user.role).toBe('admin');
  });

  it('rejects absent sessions on /me and /logout without creating a cookie', async () => {
    const me = await client.get(path + '/me').expect(401);
    const out = await client
      .post(path + '/logout')
      .set('Origin', origin)
      .expect(401);
    expect(me.body.error.code).toBe('AUTH_REQUIRED');
    expect(out.body.error.code).toBe('AUTH_REQUIRED');
    expect(me.headers['set-cookie']).toBeUndefined();
    expect(out.headers['set-cookie']).toBeUndefined();
  });

  it('rejects a session cookie with an altered signature', async () => {
    const cookie = sessionCookie(await login(client).expect(200));
    const separator = cookie.indexOf('.') + 1;
    const replacement = cookie[separator] === 'a' ? 'b' : 'a';
    const altered = cookie.slice(0, separator) + replacement + cookie.slice(separator + 1);
    const result = await client
      .get(path + '/me')
      .set('Cookie', altered)
      .expect(401);
    expect(result.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('rejects missing, invalid, and cross-session CSRF tokens on logout', async () => {
    const first = await login(client).expect(200);
    const second = await login(client, adminEmail).expect(200);
    const cookie = sessionCookie(first);
    for (const token of [undefined, 'invalid', context(second).csrfToken]) {
      const denied = await logout(client, cookie, token).expect(403);
      expect(denied.body.error.code).toBe('CSRF_REJECTED');
    }
    await client
      .get(path + '/me')
      .set('Cookie', cookie)
      .expect(200);
  });

  it('requires the origin and login intent headers and checks the origin on logout', async () => {
    const missingOrigin = await client
      .post(path + '/login')
      .set('X-OpsTrack-Intent', 'login')
      .send({ email: memberEmail, password })
      .expect(403);
    const wrongOrigin = await login(client).set('Origin', 'https://other.example').expect(403);
    const missingIntent = await client
      .post(path + '/login')
      .set('Origin', origin)
      .send({ email: memberEmail, password })
      .expect(403);
    expect(missingOrigin.body.error.code).toBe('ORIGIN_DENIED');
    expect(wrongOrigin.body.error.code).toBe('ORIGIN_DENIED');
    expect(missingIntent.body.error.code).toBe('CSRF_REJECTED');
    const first = await login(client).expect(200);
    const out = await logout(client, sessionCookie(first), context(first).csrfToken)
      .set('Origin', 'https://other.example')
      .expect(403);
    expect(out.body.error.code).toBe('ORIGIN_DENIED');
  });

  it('rejects unrecognized fields, invalid credential shapes, and public registration', async () => {
    const activeSessions = { expiresAt: { $gt: new Date() } };
    const originalCount = await sessionRows().countDocuments(activeSessions);
    const candidates = [
      { email: memberEmail, password, role: 'admin' },
      { email: { $ne: null }, password },
      { email: '   ', password },
      { email: memberEmail, password: '' },
      { email: memberEmail, password: '🙂'.repeat(33) },
      { email: memberEmail },
    ];
    for (const body of candidates) {
      const response = await client
        .post(path + '/login')
        .set('Origin', origin)
        .set('X-OpsTrack-Intent', 'login')
        .send(body)
        .expect(422);
      expect(response.body.error.code).toBe('VALIDATION_FAILED');
      expect(response.headers['set-cookie']).toBeUndefined();
    }
    await client
      .post(path + '/register')
      .set('Origin', origin)
      .send({ email: 'new-admin@example.test', password, role: 'admin' })
      .expect(404);
    expect(
      await userModel(requireDatabase().connection).exists({ email: 'new-admin@example.test' }),
    ).toBeNull();
    expect(await sessionRows().countDocuments(activeSessions)).toBe(originalCount);
  });

  it('authenticates a 128-byte password without trimming and rejects a 129th byte', async () => {
    const email = 'byte-limit@example.test';
    const candidate = ` ${'🙂'.repeat(31)} x `;
    await provisionAccount(userModel(requireDatabase().connection), {
      email,
      displayName: 'Byte Limit',
      role: 'member',
      password: candidate,
    });
    await login(client, email, candidate).expect(200);
    await login(client, email, candidate.trim()).expect(401);
    const denied = await login(client, email, candidate + 'x').expect(422);
    expect(apiErrorSchema.parse(denied.body).error.code).toBe('VALIDATION_FAILED');
    expect(denied.headers['set-cookie']).toBeUndefined();
  });

  it('enforces member/admin roles from the current user record and returns 401 or 403 correctly', async () => {
    const { connection } = requireDatabase();
    const users = userModel(connection);
    const authRouter = await createAuthRouter(connection, authConfig);
    const sessions = await configureSessions(connection, authConfig);
    const testOnly = Router();
    testOnly.get(
      '/admin-probe',
      sessions.middleware,
      requireAuthenticated(users),
      requireRole('admin'),
      (_request, response) => {
        response.status(204).end();
      },
    );
    authRouter.use(testOnly);
    const guarded = supertest(
      createApp({
        config: { NODE_ENV: 'test', APP_ORIGIN: origin },
        checkDatabase: () => isDatabaseReady(connection),
        authRouter,
        logger: { info() {}, error() {} },
      }),
    );
    const member = sessionCookie(await login(guarded).expect(200));
    const admin = sessionCookie(await login(guarded, adminEmail).expect(200));
    const probe = () => guarded.get(path + '/admin-probe');
    const unauthenticated = await probe().expect(401);
    const forbidden = await probe().set('Cookie', member).set('X-Role', 'admin').expect(403);
    expect(unauthenticated.body.error.code).toBe('AUTH_REQUIRED');
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
    await probe().set('Cookie', admin).expect(204);

    await users.updateOne({ email: adminEmail }, { role: 'member' });
    try {
      await probe().set('Cookie', admin).expect(403);
    } finally {
      await users.updateOne({ email: adminEmail }, { role: 'admin' });
    }
  });

  it('counts successful and failed logins through the exact window boundary', async () => {
    const beginning = Date.now();
    const windowMs = 15 * 60 * 1000;
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(beginning);
      for (let attempt = 1; attempt <= 10; attempt++) {
        const valid = attempt === 1 || attempt === 5 || attempt === 10;
        const reply = await login(client, memberEmail, valid ? password : 'incorrect').expect(
          valid ? 200 : 401,
        );
        expect(reply.headers.ratelimit).toBe(`limit=10, remaining=${10 - attempt}, reset=900`);
        expect(reply.headers['ratelimit-policy']).toBe('10;w=900');
        expect(reply.headers['retry-after']).toBeUndefined();
        expect(reply.headers['x-ratelimit-limit']).toBeUndefined();
      }
      expectThrottled(await login(client).expect(429), 900);
      vi.setSystemTime(beginning + windowMs - 1);
      expectThrottled(await login(client, memberEmail, 'incorrect').expect(429), 1);
      vi.setSystemTime(beginning + windowMs);
      const fresh = await login(client).expect(200);
      expect(fresh.headers.ratelimit).toBe('limit=10, remaining=9, reset=900');
      expect(fresh.headers['retry-after']).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('caps credential checks at two and releases slots on success, failure and verifier errors', async () => {
    const gate = () => ({ entered: signal(), release: signal() });
    const gates = Array.from({ length: 5 }, gate);
    const realVerify = passwords.verifyPassword;
    const requests: Promise<Response>[] = [];
    const before = await sessionRows().countDocuments();
    let active = 0;
    let peak = 0;
    const verify = vi.spyOn(passwords, 'verifyPassword').mockImplementation(realVerify);

    async function start(index: number, candidate: string, fails = false) {
      const current = gates[index];
      if (!current) throw new Error('No gate for this verification.');
      verify.mockImplementationOnce(async (hash, value) => {
        peak = Math.max(peak, ++active);
        current.entered.resolve();
        await current.release.promise;
        try {
          if (fails) throw new Error('Synthetic verifier failure.');
          return await realVerify(hash, value);
        } finally {
          active--;
        }
      });
      const pending = login(client, memberEmail, candidate).then((response) => response);
      requests.push(pending);
      await Promise.race([
        current.entered.promise,
        pending.then(() => {
          throw new Error('Authentication returned before entering the verification gate.');
        }),
      ]);
      return {
        finish: async (status: number) => {
          current.release.resolve();
          const response = await pending;
          expect(response.status).toBe(status);
          return response;
        },
      };
    }

    try {
      const successful = await start(0, password);
      const rejected = await start(1, 'incorrect');
      expectThrottled(await login(client).expect(429), 1);
      expect(verify).toHaveBeenCalledTimes(2);
      expect(await sessionRows().countDocuments()).toBe(before);

      await successful.finish(200);
      const broken = await start(2, password, true);
      await rejected.finish(401);
      const afterInvalid = await start(3, password);
      const error = await broken.finish(500);
      expect(apiErrorSchema.parse(error.body).error.code).toBe('INTERNAL_ERROR');
      expect(error.text.includes('Synthetic verifier failure.')).toBe(false);
      expect(error.headers['set-cookie']).toBeUndefined();
      const afterError = await start(4, password);
      await afterInvalid.finish(200);
      await afterError.finish(200);
      expect(peak).toBe(2);
      expect(active).toBe(0);
      expect(await sessionRows().countDocuments()).toBe(before + 3);
    } finally {
      for (const { release } of gates) release.resolve();
      await Promise.allSettled(requests);
      verify.mockRestore();
    }
  });

  it('keeps untrusted forwarding metadata outside the direct-peer login counter', async () => {
    const withMetadata = (client: Client, attempt: number) =>
      login(client, memberEmail, 'incorrect')
        .set('X-Forwarded-For', `198.51.100.${attempt}`)
        .set('Forwarded', `for=192.0.2.${attempt};proto=https`)
        .set('X-Forwarded-Proto', 'https');

    for (let attempt = 1; attempt <= 10; attempt++) {
      const reply = await withMetadata(client, attempt).expect(401);
      expect(reply.headers.ratelimit).toContain(`remaining=${10 - attempt},`);
    }
    const blocked = await withMetadata(client, 11).expect(429);
    expect(blocked.body.error.code).toBe('LOGIN_THROTTLED');
    const untrusted = await productionClient('127.0.0.2');
    await withMetadata(untrusted, 1)
      .set('Origin', secureOrigin)
      .expect(403)
      .expect(({ headers }) => expect(headers['set-cookie']).toBeUndefined());
  });

  it('isolates login counters for sources asserted by the configured production proxy', async () => {
    const trusted = await productionClient('127.0.0.1');
    // These addresses stand in for values set by the trusted proxy after replacing client headers.
    const firstSource = '192.0.2.1';
    const secondSource = '192.0.2.2';
    const throughProxy = (source: string, candidate: string) =>
      login(trusted, memberEmail, candidate)
        .set('Origin', secureOrigin)
        .set('X-Forwarded-Proto', 'https')
        .set('X-Forwarded-For', source);

    for (let attempt = 1; attempt <= 10; attempt++) {
      await throughProxy(firstSource, 'incorrect').expect(401);
    }
    const blocked = await throughProxy(firstSource, password).expect(429);
    expect(blocked.body.error.code).toBe('LOGIN_THROTTLED');
    expect(blocked.headers['set-cookie']).toBeUndefined();
    const independent = await throughProxy(secondSource, password).expect(200);
    expect(independent.headers.ratelimit).toContain('remaining=9,');
    await throughProxy(firstSource, password).expect(429);
  });

  it('issues a secure host-only production cookie only over trusted HTTPS forwarding', async () => {
    const post = (proxy: Client) =>
      login(proxy).set('Origin', secureOrigin).set('X-Forwarded-Proto', 'https');
    const trusted = await productionClient('127.0.0.1');
    const secure = cookieHeader(await post(trusted).expect(200));
    expect(/^__Host-opstrack_sid=/.test(secure)).toBe(true);
    expect(
      /; Secure/i.test(secure) && !/; Domain=/i.test(secure) && /; Path=\//i.test(secure),
    ).toBe(true);
    const untrusted = await productionClient('127.0.0.2');
    const denied = await post(untrusted).expect(403);
    expect(denied.headers['set-cookie']).toBeUndefined();
  });
});
