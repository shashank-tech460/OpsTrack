import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, rmdir } from 'node:fs/promises';
import { createServer, request as upstreamRequest } from 'node:http';
import type { IncomingHttpHeaders, Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { Server as HttpsServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { apiSuccessSchema, authContextSchema } from '@opstrack/contracts';
import { chromium, expect } from '@playwright/test';
import { provisionAccount, userModel } from '../../apps/api/src/auth/users.js';
import { connectDatabase } from '../../apps/api/src/database.js';
import { requireTestUri } from '../../apps/api/test/test-database.js';
import { seedIncident, seedService, signIn } from './workflow-helpers.js';

const host = '127.0.0.1';
const cookieName = '__Host-opstrack_sid';
const sessionSeconds = 8 * 60 * 60;

async function listen(server: Server | HttpsServer) {
  const listening = once(server, 'listening');
  server.listen(0, host);
  await listening;
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected a loopback listener.');
  return address.port;
}

async function close(server: Server | HttpsServer) {
  if (!server.listening) return;
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
}

async function dropSmokeDatabase(
  database: Awaited<ReturnType<typeof connectDatabase>>,
  allocatedName: string,
) {
  if (database.name !== allocatedName || !/^opstrack_https_[a-f0-9]{24}$/.test(allocatedName)) {
    throw new Error('Refusing cleanup outside the allocated production smoke namespace.');
  }
  await database.dropDatabase();
}

function proxyHeaders(incoming: IncomingHttpHeaders, address: string, authority: string) {
  const headers = { ...incoming };
  for (const name of Object.keys(headers)) {
    if (name === 'forwarded' || name.startsWith('x-forwarded-')) delete headers[name];
  }
  return {
    ...headers,
    host: authority,
    'x-forwarded-for': address,
    'x-forwarded-proto': 'https',
  };
}

async function startCompiledApi(env: NodeJS.ProcessEnv) {
  const entry = fileURLToPath(new URL('../../apps/api/dist/server.js', import.meta.url));
  const child = spawn(process.execPath, [entry], {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  const exited = once(child, 'close');
  const running = createInterface({ input: child.stdout });
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  };

  try {
    const [line] = (await Promise.race([
      once(running, 'line', { signal: AbortSignal.timeout(15_000) }),
      exited.then(() => {
        throw new Error('Compiled API exited before starting.');
      }),
    ])) as [string];
    const ready = JSON.parse(line) as { event?: string; host?: string; port?: number };
    if (ready.event !== 'listening' || ready.host !== host || ready.port !== Number(env.PORT)) {
      throw new Error('Compiled API did not announce the allocated listener.');
    }
    return stop;
  } catch (error) {
    await stop();
    throw error;
  } finally {
    running.close();
    child.stdout.resume();
  }
}

async function smoke() {
  const uri = requireTestUri(process.env.MONGODB_TEST_URI);
  // Production rejects the normal opstrack_test_ prefix. This namespace is allocated here only.
  const databaseName = 'opstrack_https_' + randomBytes(12).toString('hex');
  const certificateDirectory = await mkdtemp(join(tmpdir(), 'opstrack-https-'));
  const key = join(certificateDirectory, 'key.pem');
  const cert = join(certificateDirectory, 'cert.pem');

  try {
    execFileSync(
      process.env.OPSTRACK_SMOKE_OPENSSL ?? 'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=127.0.0.1',
        '-addext',
        'subjectAltName=IP:127.0.0.1',
        '-keyout',
        key,
        '-out',
        cert,
      ],
      { stdio: 'ignore', timeout: 10_000, windowsHide: true },
    );

    const reserved = createServer();
    const backendPort = await listen(reserved);
    await close(reserved);
    const proxy = createHttpsServer(
      { key: await readFile(key), cert: await readFile(cert) },
      (incoming, outgoing) => {
        const authority = new URL(origin).host;
        const address = incoming.socket.remoteAddress;
        if (!address || address !== host) {
          outgoing.writeHead(403).end();
          return;
        }
        const request = upstreamRequest(
          {
            hostname: host,
            port: backendPort,
            method: incoming.method,
            path: incoming.url,
            headers: proxyHeaders(incoming.headers, address, authority),
          },
          (response) => {
            outgoing.writeHead(response.statusCode ?? 502, response.headers);
            response.pipe(outgoing);
          },
        );
        request.once('error', () => {
          if (!outgoing.headersSent) outgoing.writeHead(502);
          outgoing.end();
        });
        incoming.pipe(request);
      },
    );
    const origin = 'https://' + host + ':' + (await listen(proxy));
    const env = {
      NODE_ENV: 'production',
      HOST: host,
      PORT: String(backendPort),
      APP_ORIGIN: origin,
      MONGODB_URI: uri,
      MONGODB_DB_NAME: databaseName,
      SESSION_SECRET: randomBytes(32).toString('base64url'),
      TRUSTED_PROXY_IP: host,
    };

    try {
      const database = await connectDatabase(env);
      try {
        if (!database.db || database.name !== databaseName) {
          throw new Error('Production smoke database differs from the allocated namespace.');
        }
        const account = {
          email: 'https-smoke@example.test',
          displayName: 'HTTPS Smoke Admin',
          role: 'admin',
          password: randomBytes(24).toString('base64url'),
        };
        const user = await provisionAccount(userModel(database), account);
        const sessions = database.db.collection('sessions');
        let stop = await startCompiledApi(env);

        try {
          const browser = await chromium.launch({
            channel: process.env.PLAYWRIGHT_CHANNEL ?? 'msedge',
          });
          try {
            const browserContext = await browser.newContext({
              baseURL: origin,
              ignoreHTTPSErrors: true,
            });
            let policyViolations = 0;
            await browserContext.exposeFunction(
              'recordSmokePolicyViolation',
              () => policyViolations++,
            );
            await browserContext.addInitScript(() => {
              window.addEventListener('securitypolicyviolation', () => {
                const report: unknown = Reflect.get(window, 'recordSmokePolicyViolation');
                if (typeof report === 'function') report();
              });
            });
            const page = await browserContext.newPage();
            const entry = await page.goto('/dashboard');
            expect(
              await page.evaluate(() => typeof Reflect.get(window, 'recordSmokePolicyViolation')),
            ).toBe('function');
            const securityHeaders = await entry?.allHeaders();
            expect(securityHeaders?.['strict-transport-security']).toMatch(/max-age=[1-9]\d*/i);
            expect(securityHeaders?.['content-security-policy']).toContain(
              "frame-ancestors 'none'",
            );
            await expect(page).toHaveURL(origin + '/login');
            for (const source of [1, 2]) {
              const boundary = await page.request.post('/api/v1/auth/login', {
                data: { email: account.email, password: 'Synthetic incorrect password' },
                headers: {
                  Origin: origin,
                  'X-OpsTrack-Intent': 'login',
                  'X-Forwarded-For': `192.0.2.${source}`,
                  Forwarded: `for=198.51.100.${source};proto=http`,
                },
              });
              expect(boundary.status()).toBe(401);
              expect(boundary.headers().ratelimit).toContain(`remaining=${10 - source},`);
            }
            const loginResponse = page.waitForResponse(
              (response) => response.url() === origin + '/api/v1/auth/login',
            );
            await signIn(page, account);
            expect((await loginResponse).status()).toBe(200);
            await expect(page).toHaveURL(origin + '/dashboard');
            const me = async () => {
              const response = await page.request.get('/api/v1/auth/me');
              expect(response.status()).toBe(200);
              expect(response.headers()['set-cookie'] === undefined).toBe(true);
              return apiSuccessSchema(authContextSchema).parse(await response.json()).data;
            };
            const before = await me();
            expect(before.user).toEqual(user);
            const cookie = (await browserContext.cookies()).find(({ name }) => name === cookieName);
            if (!cookie) throw new Error('The browser did not retain the production cookie.');
            expect(cookie.secure && cookie.httpOnly).toBe(true);
            expect(cookie.sameSite).toBe('Lax');
            expect(cookie.domain).toBe(host);
            expect(cookie.path).toBe('/');
            expect(Math.abs(cookie.expires - Date.parse(before.expiresAt) / 1000)).toBeLessThan(1);
            const storedSession = await sessions.findOne();
            if (
              !(storedSession?.createdAt instanceof Date) ||
              !(storedSession.expiresAt instanceof Date)
            ) {
              throw new Error('Expected a persisted session with fixed timestamps.');
            }
            expect(storedSession.expiresAt.getTime() - storedSession.createdAt.getTime()).toBe(
              sessionSeconds * 1000,
            );
            await page.reload();
            await expect(page).toHaveURL(origin + '/dashboard');

            await stop();
            stop = await startCompiledApi(env);
            await page.reload();
            await expect(
              page.getByRole('heading', { name: 'Dashboard', exact: true }),
            ).toBeVisible();
            const after = await me();
            expect(after.user).toEqual(user);
            expect(after.expiresAt).toBe(before.expiresAt);
            expect(after.csrfToken === before.csrfToken).toBe(true);
            expect(
              (await browserContext.cookies()).some(
                (entry) => entry.name === cookieName && entry.value === cookie.value,
              ),
            ).toBe(true);
            expect(await sessions.countDocuments()).toBe(1);
            expect((await page.request.get('/api/v1/incidents')).status()).toBe(200);
            const denied = await page.request.post('/api/v1/services', {
              headers: { Origin: origin },
              data: { name: 'HTTPS telemetry' },
            });
            expect(denied.status()).toBe(403);
            expect(((await denied.json()) as { error: { code: string } }).error.code).toBe(
              'CSRF_REJECTED',
            );

            const headers = { Origin: origin, 'X-CSRF-Token': before.csrfToken };
            const service = await seedService(page.request, headers, 'HTTPS telemetry');
            const { incident, etag } = await seedIncident(page.request, headers, {
              serviceId: service.id,
              title: 'Synthetic restart verification',
            });
            const resolved = await page.request.post(
              '/api/v1/incidents/' + incident.id + '/transitions',
              {
                headers: { ...headers, 'If-Match': etag },
                data: { to: 'resolved', notes: 'Synthetic restart check complete.' },
              },
            );
            expect(resolved.status()).toBe(200);
            await page.reload();
            await expect(page.locator('.recharts-bar-rectangle path').last()).toBeVisible();
            await page.getByText('View daily counts', { exact: true }).press('Enter');
            await expect(
              page
                .getByRole('table', { name: 'Daily resolution counts (UTC)' })
                .getByRole('cell', { name: '1', exact: true }),
            ).toBeVisible();

            const logoutResponse = page.waitForResponse(
              (response) => response.url() === origin + '/api/v1/auth/logout',
            );
            await page.getByRole('button', { name: 'Sign out' }).click();
            const logout = await logoutResponse;
            expect(logout.status()).toBe(204);
            const cleared = (await logout.headerValue('set-cookie')) ?? '';
            expect(cleared.startsWith(cookieName + '=;')).toBe(true);
            expect(/; Secure(?:;|$)/i.test(cleared) && /; HttpOnly(?:;|$)/i.test(cleared)).toBe(
              true,
            );
            expect(
              /; SameSite=Lax(?:;|$)/i.test(cleared) && /; Path=\/(?:;|$)/i.test(cleared),
            ).toBe(true);
            expect(/; Domain=/i.test(cleared)).toBe(false);
            await expect(page).toHaveURL(origin + '/login');
            expect((await browserContext.cookies()).some(({ name }) => name === cookieName)).toBe(
              false,
            );
            expect(await sessions.countDocuments()).toBe(0);
            const revoked = await page.request.get('/api/v1/auth/me', {
              headers: { Cookie: cookieName + '=' + cookie.value },
            });
            expect(revoked.status()).toBe(401);
            expect(policyViolations).toBe(0);
            console.log(
              'G04 PASS: compiled HTTPS restart, fixed session, CSRF, protected reads, logout and CSP.',
            );
          } finally {
            await browser.close();
          }
        } finally {
          await stop();
        }
      } finally {
        try {
          await dropSmokeDatabase(database, databaseName);
        } finally {
          await database.close();
        }
      }
    } finally {
      await close(proxy);
    }
  } finally {
    await rm(key, { force: true });
    await rm(cert, { force: true });
    await rmdir(certificateDirectory);
  }
}

smoke().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Production HTTPS smoke failed.');
  process.exitCode = 1;
});
