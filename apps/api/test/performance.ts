import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { freemem, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import {
  apiErrorSchema,
  apiPageSchema,
  apiSuccessSchema,
  authContextSchema,
  dashboardSchema,
  incidentDetailSchema,
  incidentSummarySchema,
} from '@opstrack/contracts';
import { Types } from 'mongoose';
import type { Incident } from '../src/incidents/model.js';
import { combinedPrefix, expectedDashboard, performanceFixture } from './performance-fixture.js';
import { openTestDatabase } from './test-database.js';

const listPath = '/api/v1/incidents';
const dashboardPath = '/api/v1/dashboard';
const loginPath = '/api/v1/auth/login';
const clientDeadline = 5000;
const workloadDeadline = 45_000;
const gib = 1024 ** 3;
const mib = 1024 ** 2;
const pageSchema = apiPageSchema(incidentSummarySchema);
const detailSchema = apiSuccessSchema(incidentDetailSchema);
const metricsSchema = apiSuccessSchema(dashboardSchema);
type Sample = { ms: number; status: number; expected: boolean; operation: string };

function summarize(samples: Sample[]) {
  const sorted = samples.map(({ ms }) => ms).sort((first, second) => first - second);
  const rounded = (ms: number) => Number(ms.toFixed(2));
  const middle = Math.floor(sorted.length / 2);
  const median = (sorted[middle]! + sorted[Math.floor((sorted.length - 1) / 2)]!) / 2;
  return {
    requests: samples.length,
    medianMs: rounded(median),
    p95Ms: rounded(sorted[Math.ceil(0.95 * sorted.length) - 1]!),
    maxMs: rounded(sorted.at(-1)!),
    statuses: Object.fromEntries(
      [...new Set(samples.map(({ status }) => status))]
        .sort()
        .map((status) => [
          status || 'transport-error',
          samples.filter((sample) => sample.status === status).length,
        ]),
    ),
    unexpectedErrorRate: samples.filter(({ expected }) => !expected).length / samples.length,
  };
}

async function finishBatch<T>(requests: Promise<T>[]) {
  assert.ok(requests.length <= 4);
  const completed = await Promise.allSettled(requests);
  return completed.map((result) => {
    if (result.status === 'rejected')
      throw new Error('A request in the batch failed.', { cause: result.reason });
    return result.value;
  });
}

function compareIds(first: Incident, second: Incident) {
  return first._id.toHexString().localeCompare(second._id.toHexString());
}

function assertPage(body: unknown, ordered: Incident[], page: number) {
  const parsed = pageSchema.parse(body);
  const limit = 20;
  assert.deepEqual(parsed.meta, {
    page,
    limit,
    total: ordered.length,
    totalPages: Math.ceil(ordered.length / limit),
  });
  const ids = parsed.data.map(({ id }) => id);
  assert.deepEqual(
    ids,
    ordered.slice((page - 1) * limit, page * limit).map(({ _id }) => _id.toHexString()),
  );
  return ids;
}

function tag(id: string, version: number) {
  return `"incident:${id}:v${version}"`;
}

function resources() {
  return {
    freeRamGiB: Number((freemem() / gib).toFixed(2)),
    nodeRssMiB: Math.round(process.memoryUsage.rss() / mib),
  };
}

async function run() {
  assert.ok(freemem() >= 2 * gib, 'The bounded probe requires 2 GiB of available RAM.');
  // The URL resolves the runnable production-build artifacts. Source types track the same API.
  const { createApp, initializeApiRoutes }: typeof import('../src/app.js') = await import(
    new URL('../dist/app.js', import.meta.url).href
  );
  const { provisionAccount, userModel }: typeof import('../src/auth/users.js') = await import(
    new URL('../dist/auth/users.js', import.meta.url).href
  );
  const database = await openTestDatabase(process.env.MONGODB_TEST_URI);
  const server = createServer();
  try {
    const db = database.connection.db;
    if (!db) throw new Error('Expected an isolated performance database.');
    const incidentRows = db.collection<Incident>('incidents');
    const serviceRows = db.collection('services');
    const sessionRows = db.collection('sessions');
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a loopback TCP server.');
    const origin = `http://127.0.0.1:${address.port}`;
    const config = {
      NODE_ENV: 'test',
      APP_ORIGIN: origin,
      SESSION_SECRET: randomBytes(32).toString('base64url'),
    } as const;
    const setupApp = async () =>
      createApp({
        config,
        ...(await initializeApiRoutes(database.connection, config)),
        checkDatabase: async () => (await db.command({ ping: 1 })).ok === 1,
        logger: { info() {}, error() {} },
      });
    server.on('request', await setupApp());

    let workloadSignal = AbortSignal.timeout(workloadDeadline);
    let measured: Sample[] | undefined;
    async function send(
      path: string,
      operation: string,
      statuses: number[],
      options?: RequestInit,
    ) {
      const began = performance.now();
      let response: Response;
      let text: string;
      try {
        response = await fetch(origin + path, {
          ...options,
          signal: AbortSignal.any([workloadSignal, AbortSignal.timeout(clientDeadline)]),
        });
        text = await response.text();
      } catch (error) {
        measured?.push({ operation, ms: performance.now() - began, status: 0, expected: false });
        throw error;
      }
      const expected = statuses.includes(response.status);
      measured?.push({
        operation,
        ms: performance.now() - began,
        status: response.status,
        expected,
      });
      assert.ok(expected, `${operation} returned unexpected HTTP ${response.status}.`);
      const body: unknown = JSON.parse(text);
      return { response, body };
    }

    async function login(user: { email: string; password: string }, statuses: number[]) {
      return send(loginPath, 'login', statuses, {
        method: 'POST',
        headers: {
          Origin: origin,
          'X-OpsTrack-Intent': 'login',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(user),
      });
    }

    const accounts = [];
    for (const label of ['first', 'second']) {
      const credentials = {
        email: `${label}@performance.example.test`,
        password: randomBytes(18).toString('base64url'),
      };
      const user = await provisionAccount(userModel(database.connection), {
        ...credentials,
        displayName: `Synthetic ${label} operator`,
        role: label === 'first' ? 'admin' : 'member',
      });
      const { response, body } = await login(credentials, [200]);
      const context = apiSuccessSchema(authContextSchema).parse(body).data;
      assert.deepEqual(context.user, user);
      const cookie = response.headers.getSetCookie()[0]?.split(';', 1)[0];
      assert.ok(cookie);
      accounts.push({
        user,
        credentials,
        headers: { Cookie: cookie, Origin: origin, 'X-CSRF-Token': context.csrfToken },
      });
    }
    const [first, second] = accounts;
    assert.ok(first && second);
    assert.notEqual(first.headers.Cookie, second.headers.Cookie);

    const asOf = new Date();
    const fixture = performanceFixture(asOf, [first.user, second.user]);
    await serviceRows.insertMany(fixture.services);
    await incidentRows.insertMany(fixture.incidents);
    const { version: mongoVersion } = await db.command({ buildInfo: 1 });
    const mongoRss = async () => {
      const { mem } = await db.command({ serverStatus: 1 });
      return Number(mem.resident);
    };
    const before = { ...resources(), mongoRssMiB: await mongoRss() };
    assert.ok(freemem() >= 2 * gib, 'Available RAM fell below the probe guard during setup.');
    const cpuStart = process.cpuUsage();
    const timeStart = performance.now();
    const visible = fixture.incidents.filter(({ deletedAt }) => !deletedAt);
    const defaultOrder = [...visible].sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || compareIds(b, a),
    );
    const combinedOrder = visible
      .filter(
        (row) =>
          row.title.startsWith(combinedPrefix) &&
          row.status === 'open' &&
          row.severity === 'SEV2' &&
          row.environment === 'production' &&
          row.serviceId.equals(fixture.combinedService._id),
      )
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || compareIds(a, b));
    assert.equal(fixture.services.length, 12);
    assert.equal(fixture.incidents.length, 600);
    assert.equal(visible.length, 576);
    assert.equal(combinedOrder.length, 54);
    const params = new URLSearchParams({
      sort: 'created_asc',
      limit: '20',
      q: combinedPrefix.toUpperCase(),
      status: 'open',
      severity: 'SEV2',
      environment: 'production',
      serviceId: fixture.combinedService._id.toHexString(),
    });
    const expectedMetrics = expectedDashboard(fixture.incidents, asOf);

    async function list(headers: HeadersInit, page = 1) {
      const path = page === 1 ? listPath : `${listPath}?page=2&limit=20`;
      const { body } = await send(path, 'default list', [200], { headers });
      return assertPage(body, defaultOrder, page);
    }

    async function combined(headers: HeadersInit, page: number) {
      params.set('page', String(page));
      const { body } = await send(`${listPath}?${params}`, 'combined list', [200], { headers });
      return assertPage(body, combinedOrder, page);
    }

    async function metrics(headers: HeadersInit) {
      const { body } = await send(dashboardPath, 'dashboard', [200], { headers });
      const { asOf: responseTime, ...counts } = metricsSchema.parse(body).data;
      assert.equal(
        responseTime.slice(0, 10),
        asOf.toISOString().slice(0, 10),
        'UTC date changed during the probe. Rerun the workload.',
      );
      assert.deepEqual(counts, expectedMetrics);
    }

    async function workload(
      name: string,
      warmup: () => Promise<void>,
      measure: () => Promise<void>,
    ) {
      workloadSignal = AbortSignal.timeout(workloadDeadline);
      await warmup();
      const samples: Sample[] = [];
      measured = samples;
      try {
        await measure();
      } finally {
        measured = undefined;
        if (samples.length) {
          console.log(JSON.stringify({ workload: name, ...summarize(samples) }));
          if (name === 'concurrent reads') {
            for (const operation of ['default list', 'dashboard']) {
              const subset = samples.filter((sample) => sample.operation === operation);
              if (subset.length)
                console.log(
                  JSON.stringify({ workload: `${name}: ${operation}`, ...summarize(subset) }),
                );
            }
          }
        }
      }
    }

    async function repeat(count: number, request: (index: number) => Promise<unknown>) {
      for (let index = 0; index < count; index++) await request(index);
    }

    const defaultPair = async () => {
      const firstPage = await list(first.headers, 1);
      const secondPage = await list(first.headers, 2);
      assert.equal(new Set([...firstPage, ...secondPage]).size, 40);
    };
    await workload(
      'default list',
      () => repeat(5, defaultPair),
      () => repeat(20, defaultPair),
    );
    const combinedPair = async () => {
      const firstPage = await combined(first.headers, 1);
      const secondPage = await combined(first.headers, 2);
      assert.equal(new Set([...firstPage, ...secondPage]).size, 40);
    };
    await workload(
      'combined filters, prefix and pagination',
      () => repeat(5, combinedPair),
      () => repeat(20, combinedPair),
    );
    await workload(
      'dashboard',
      () => repeat(10, () => metrics(first.headers)),
      () => repeat(40, () => metrics(first.headers)),
    );
    const readBatch = () =>
      finishBatch<unknown>([
        list(first.headers),
        metrics(second.headers),
        list(second.headers),
        metrics(first.headers),
      ]);
    await workload(
      'concurrent reads',
      () => repeat(2, readBatch),
      () => repeat(12, readBatch),
    );

    const winners = new Map<string, Incident>();
    const writePair = async (target: Incident) => {
      const id = target._id.toHexString();
      const path = `${listPath}/${id}`;
      const edit = (account: typeof first, title: string) =>
        send(path, 'conditional edit', [200, 412], {
          method: 'PATCH',
          headers: {
            ...account.headers,
            'Content-Type': 'application/json',
            'If-Match': tag(id, target.version),
          },
          body: JSON.stringify({ title }),
        });
      const proposals = [
        'First operator confirmed the delay',
        'Second operator confirmed the delay',
      ];
      const pair = await finishBatch([edit(first, proposals[0]!), edit(second, proposals[1]!)]);
      assert.deepEqual(pair.map(({ response }) => response.status).sort(), [200, 412]);
      const winnerIndex = pair.findIndex(({ response }) => response.status === 200);
      const winner = pair[winnerIndex]!;
      const loser = pair[1 - winnerIndex]!;
      const title = proposals[winnerIndex]!;
      const actor = winnerIndex === 0 ? first.user : second.user;
      const saved = detailSchema.parse(winner.body).data;
      assert.equal(apiErrorSchema.parse(loser.body).error.code, 'STALE_VERSION');
      assert.equal(winner.response.headers.get('etag'), tag(id, target.version + 1));
      assert.equal(saved.id, id);
      assert.equal(saved.title, title);
      assert.equal(saved.version, target.version + 1);
      assert.equal(saved.timeline.length, target.timeline.length + 1);
      const last = saved.timeline.at(-1);
      assert.equal(last?.type, 'edited');
      assert.deepEqual(last.actor, { id: actor.id, displayName: actor.displayName });
      const row = await incidentRows.findOne({ _id: target._id });
      assert.ok(row);
      assert.deepEqual(
        {
          ...row,
          updatedAt: target.updatedAt,
          title: target.title,
          titleKey: target.titleKey,
          version: target.version,
          timeline: row.timeline.slice(0, -1),
        },
        target,
      );
      assert.equal(row.updatedAt.toISOString(), saved.updatedAt);
      assert.equal(row.title, title);
      assert.equal(row.titleKey, title.toLowerCase());
      assert.equal(row.version, target.version + 1);
      assert.deepEqual(row.timeline.at(-1), {
        version: target.version + 1,
        type: 'edited',
        at: row.updatedAt,
        actorId: new Types.ObjectId(actor.id),
        detail: { fields: ['title'] },
      });
      winners.set(id, row);
    };
    await workload(
      'conditional edits',
      () => repeat(2, (index) => writePair(fixture.mutationTargets[index]!)),
      () => repeat(12, (index) => writePair(fixture.mutationTargets[index + 2]!)),
    );

    // Use a fresh real limiter with the same DB and loopback listener. The login warm-ups count.
    const freshApp = await setupApp();
    server.removeAllListeners('request');
    server.on('request', freshApp);
    const sessionsBefore = await sessionRows.find().sort({ _id: 1 }).toArray();
    const invalid = {
      email: first.credentials.email,
      password: randomBytes(18).toString('base64url'),
    };
    async function rejectLogin(status: 401 | 429) {
      const { body, response } = await login(invalid, [status]);
      const { error } = apiErrorSchema.parse(body);
      if (status === 401) {
        assert.equal(error.code, 'INVALID_CREDENTIALS');
        assert.equal(error.message, 'Email or password is incorrect.');
      } else {
        assert.equal(error.code, 'LOGIN_THROTTLED');
        assert.ok(Number(response.headers.get('retry-after')) > 0);
      }
      assert.deepEqual(response.headers.getSetCookie(), []);
    }
    await workload(
      'invalid authentication',
      () => repeat(2, () => rejectLogin(401)),
      () => repeat(10, (index) => rejectLogin(index < 8 ? 401 : 429)),
    );

    assert.equal(winners.size, 14);
    assert.deepEqual(
      await incidentRows.find().sort({ _id: 1 }).toArray(),
      fixture.incidents.map((incident) => winners.get(incident._id.toHexString()) ?? incident),
    );
    assert.deepEqual(await serviceRows.find().sort({ _id: 1 }).toArray(), fixture.services);
    assert.equal(sessionsBefore.length, 2);
    assert.deepEqual(await sessionRows.find().sort({ _id: 1 }).toArray(), sessionsBefore);
    const cpu = process.cpuUsage(cpuStart);
    console.log(
      JSON.stringify({
        integrity: 'pass',
        incidents: fixture.incidents.length,
        services: fixture.services.length,
        deleted: fixture.incidents.length - visible.length,
        mutationWinners: winners.size,
        sessions: sessionsBefore.length,
        dashboard: expectedMetrics,
        nodeVersion: process.version,
        mongoVersion,
        totalRamGiB: Number((totalmem() / gib).toFixed(2)),
        before,
        after: { ...resources(), mongoRssMiB: await mongoRss() },
        nodeCpuMs: Math.round((cpu.user + cpu.system) / 1000),
        elapsedMs: Math.round(performance.now() - timeStart),
      }),
    );
  } finally {
    try {
      if (server.listening) {
        const closed = once(server, 'close');
        server.close();
        server.closeAllConnections();
        await closed;
      }
    } finally {
      await database.cleanup();
    }
  }
}

try {
  await run();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
