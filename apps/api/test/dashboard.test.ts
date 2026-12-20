import {
  apiErrorSchema,
  apiPageSchema,
  apiSuccessSchema,
  dashboardSchema,
  incidentDetailSchema,
  incidentSummarySchema,
  serviceSchema,
} from '@opstrack/contracts';
import { Types } from 'mongoose';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readDashboard } from '../src/dashboard/metrics.js';
import { incidentModel } from '../src/incidents/model.js';
import type { Incident, IncidentFields, StoredResolution } from '../src/incidents/model.js';
import { coreClient, featureSession, incidentsPath, servicesPath } from './core-fixture.js';
import { openTestDatabase } from './test-database.js';

const dashboardPath = '/api/v1/dashboard';
const envelope = apiSuccessSchema(dashboardSchema);
let database: Awaited<ReturnType<typeof openTestDatabase>> | undefined;

async function setup() {
  if (!database) throw new Error('Expected an isolated test database.');
  const { connection } = database;
  const client = await coreClient(connection);
  const member = await featureSession(client, connection, 'member');
  const admin = await featureSession(client, connection, 'admin');
  const service = await client
    .post(servicesPath)
    .set(admin.headers)
    .send({ name: 'Synthetic dashboard service' })
    .expect(201);
  const serviceId = apiSuccessSchema(serviceSchema).parse(service.body).data.id;
  const incidents = incidentModel(connection);
  const userId = new Types.ObjectId(member.user.id);

  function resolution(at: string): StoredResolution {
    return { notes: 'Synthetic resolution', resolvedBy: userId, resolvedAt: new Date(at) };
  }

  function fixture(
    title: string,
    fields: Partial<IncidentFields> & { _id?: Types.ObjectId } = {},
  ): Omit<Incident, '_id'> & { _id?: Types.ObjectId } {
    const createdAt = fields.createdAt ?? new Date('2024-02-01T00:00:00.000Z');
    return {
      serviceId: new Types.ObjectId(serviceId),
      title,
      titleKey: title.toLowerCase(),
      description: 'Synthetic analytics fixture',
      severity: 'SEV2',
      environment: 'production',
      status: 'open',
      createdBy: userId,
      assigneeId: null,
      resolution: null,
      previousResolution: null,
      createdAt,
      updatedAt: createdAt,
      closedAt: null,
      deletedAt: null,
      deletedBy: null,
      version: 1,
      timeline: [{ type: 'created', detail: {}, version: 1, at: createdAt, actorId: userId }],
      ...fields,
    };
  }

  async function metrics(cookie = member.cookie) {
    const response = await client.get(dashboardPath).set('Cookie', cookie).expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const result = envelope.parse(response.body);
    expect(response.body).toEqual(result);
    return result.data;
  }

  return { client, member, admin, serviceId, incidents, fixture, resolution, metrics };
}

beforeEach(async () => {
  database = await openTestDatabase(process.env.MONGODB_TEST_URI);
});

afterEach(async () => {
  await database?.cleanup();
  database = undefined;
});

it('requires a current signed-in user and rejects unsupported dashboard query parameters', async () => {
  const { client, member, admin, metrics } = await setup();
  const anonymous = await client.get(dashboardPath).expect(401);
  expect(apiErrorSchema.parse(anonymous.body).error).toMatchObject({
    code: 'AUTH_REQUIRED',
    requestId: anonymous.headers['x-request-id'],
  });
  await metrics(member.cookie);
  await metrics(admin.cookie);
  const query = await client
    .get(dashboardPath)
    .set('Cookie', member.cookie)
    .query({ days: '30' })
    .expect(422);
  expect(apiErrorSchema.parse(query.body).error).toMatchObject({
    code: 'VALIDATION_FAILED',
    fields: { query: expect.any(Array) },
  });
  await client.post('/api/v1/auth/logout').set(member.headers).expect(204);
  await client.get(dashboardPath).set('Cookie', member.cookie).expect(401);
});

it('returns the exact empty dashboard, a null mean and seven chronological UTC dates', async () => {
  const { metrics } = await setup();
  const began = Date.now();
  const data = await metrics();
  expect(Date.parse(data.asOf)).toBeGreaterThanOrEqual(began);
  expect(Date.parse(data.asOf)).toBeLessThanOrEqual(Date.now());
  const start = new Date(`${data.asOf.slice(0, 10)}T00:00:00.000Z`);
  start.setUTCDate(start.getUTCDate() - 6);
  const date = new Date(start);
  const resolvedByDay = Array.from({ length: 7 }, () => {
    const bucket = { date: date.toISOString().slice(0, 10), count: 0 };
    date.setUTCDate(date.getUTCDate() + 1);
    return bucket;
  });
  expect(data).toEqual({
    asOf: data.asOf,
    windowStart: start.toISOString(),
    windowEnd: date.toISOString(),
    activeCount: 0,
    activeBySeverity: { SEV1: 0, SEV2: 0, SEV3: 0, SEV4: 0 },
    resolvedCount: 0,
    meanResolutionMinutes: null,
    resolvedByDay,
  });
});

it('groups only eligible records across UTC boundaries and weights the mean by incident count', async () => {
  const { incidents, fixture, resolution } = await setup();
  await incidents.insertMany([
    fixture('Older active report', { severity: 'SEV1' }),
    fixture('Another active report', { severity: 'SEV1' }),
    fixture('Investigating report', { status: 'investigating', severity: 'SEV3' }),
    fixture('Removed active report', { severity: 'SEV4', deletedAt: new Date('2024-02-27') }),
    fixture('One ms before window', {
      status: 'resolved',
      resolution: resolution('2024-02-23T23:59:59.999Z'),
    }),
    fixture('At first midnight', {
      status: 'resolved',
      createdAt: new Date('2024-02-23T23:45:00.000Z'),
      resolution: resolution('2024-02-24T00:00:00.000Z'),
    }),
    fixture('Closed after resolution', {
      status: 'closed',
      createdAt: new Date('2024-02-24T12:00:00.000Z'),
      resolution: resolution('2024-02-24T12:21:00.000Z'),
      closedAt: new Date('2024-02-26T00:00:00.000Z'),
    }),
    fixture('Reopened with prior resolution', {
      status: 'investigating',
      previousResolution: resolution('2024-02-27T00:00:00.000Z'),
    }),
    fixture('Removed resolved report', {
      status: 'resolved',
      resolution: resolution('2024-02-28T00:00:00.000Z'),
      deletedAt: new Date('2024-02-29T00:00:00.000Z'),
    }),
    fixture('One ms before the final midnight', {
      status: 'resolved',
      createdAt: new Date('2024-03-01T22:52:53.399Z'),
      resolution: resolution('2024-03-01T23:59:59.999Z'),
    }),
    fixture('Exactly at the final midnight', {
      status: 'resolved',
      resolution: resolution('2024-03-02T00:00:00.000Z'),
    }),
  ]);
  const data = dashboardSchema.parse(
    await readDashboard(incidents, new Date('2024-03-01T09:15:00+05:30')),
  );
  expect(data).toEqual({
    asOf: '2024-03-01T03:45:00.000Z',
    windowStart: '2024-02-24T00:00:00.000Z',
    windowEnd: '2024-03-02T00:00:00.000Z',
    activeCount: 4,
    activeBySeverity: { SEV1: 2, SEV2: 1, SEV3: 1, SEV4: 0 },
    resolvedCount: 3,
    meanResolutionMinutes: 34.4,
    resolvedByDay: [
      { date: '2024-02-24', count: 2 },
      { date: '2024-02-25', count: 0 },
      { date: '2024-02-26', count: 0 },
      { date: '2024-02-27', count: 0 },
      { date: '2024-02-28', count: 0 },
      { date: '2024-02-29', count: 0 },
      { date: '2024-03-01', count: 1 },
    ],
  });
});

it('counts a qualifying resolution with zero elapsed minutes as a measured mean', async () => {
  const { incidents, fixture, resolution } = await setup();
  const instant = new Date('2024-02-29T00:00:00.000Z');
  await incidents.create(
    fixture('Immediate recovery', {
      status: 'resolved',
      createdAt: instant,
      resolution: resolution(instant.toISOString()),
    }),
  );
  const metrics = await readDashboard(incidents, new Date('2024-03-01T09:15:00+05:30'));
  expect(metrics).toMatchObject({
    resolvedCount: 1,
    meanResolutionMinutes: 0,
  });
  expect(metrics.resolvedByDay.filter(({ count }) => count > 0)).toEqual([
    { date: '2024-02-29', count: 1 },
  ]);
});

it('recalculates after real resolve, reopen, re-resolve, close and soft-delete writes', async () => {
  const { client, member, admin, incidents, serviceId, metrics } = await setup();
  const response = await client
    .post(incidentsPath)
    .set(member.headers)
    .send({
      title: 'Recurring synthetic fault',
      serviceId,
      description: 'Synthetic incident',
      severity: 'SEV4',
      environment: 'staging',
    })
    .expect(201);
  const detailSchema = apiSuccessSchema(incidentDetailSchema);
  const created = detailSchema.parse(response.body).data;
  const createdAt = new Date(Date.parse(created.createdAt) - 95 * 60_000);
  await incidents
    .updateOne({ _id: new Types.ObjectId(created.id) }, { $set: { createdAt } })
    .exec();
  const path = `${incidentsPath}/${created.id}`;
  let etag = response.headers.etag as string;

  async function transition(to: 'resolved' | 'investigating' | 'closed', notes?: string) {
    const next = await client
      .post(`${path}/transitions`)
      .set(member.headers)
      .set('If-Match', etag)
      .send({ to, ...(notes && { notes }) })
      .expect(200);
    etag = next.headers.etag as string;
    return detailSchema.parse(next.body).data;
  }

  const first = await transition('resolved', 'Initial recovery');
  const reportedToResolution = (resolvedAt: string | null) => {
    if (!resolvedAt) throw new Error('Expected a current resolution.');
    return Math.round((Date.parse(resolvedAt) - createdAt.getTime()) / 6000) / 10;
  };
  expect(await metrics()).toMatchObject({
    activeCount: 0,
    resolvedCount: 1,
    meanResolutionMinutes: reportedToResolution(first.resolvedAt),
  });
  const reopened = await transition('investigating');
  expect(reopened.previousResolution).toEqual(first.resolution);
  expect(await metrics()).toMatchObject({
    activeCount: 1,
    activeBySeverity: { SEV4: 1 },
    resolvedCount: 0,
    meanResolutionMinutes: null,
  });
  const recovered = await transition('resolved', 'Corrected the recurring fault');
  const closed = await transition('closed');
  expect(closed.resolution).toEqual(recovered.resolution);
  const date = recovered.resolvedAt?.slice(0, 10);
  expect(await metrics()).toMatchObject({
    activeCount: 0,
    resolvedCount: 1,
    meanResolutionMinutes: reportedToResolution(recovered.resolvedAt),
    resolvedByDay: expect.arrayContaining([{ date, count: 1 }]),
  });
  await client.delete(path).set(admin.headers).set('If-Match', etag).expect(204);
  expect(await metrics()).toMatchObject({
    activeCount: 0,
    resolvedCount: 0,
    meanResolutionMinutes: null,
  });
});

it('uses a bounded recent list with a stable descending ID tie break and no removed rows', async () => {
  const { client, member, incidents, fixture } = await setup();
  const date = new Date('2024-02-24T01:00:00.000Z');
  await incidents.insertMany(
    Array.from({ length: 8 }, (_, index) =>
      fixture(`Report ${index}`, {
        _id: new Types.ObjectId(index.toString(16).padStart(24, '0')),
        createdAt: date,
        deletedAt: index === 7 ? date : null,
      }),
    ),
  );
  const result = await client
    .get(incidentsPath)
    .query({ sort: 'created_desc', limit: 5 })
    .set('Cookie', member.cookie)
    .expect(200);
  const { data, meta } = apiPageSchema(incidentSummarySchema).parse(result.body);
  expect(meta).toEqual({ total: 7, page: 1, limit: 5, totalPages: 2 });
  expect(data.map(({ title }) => title)).toEqual([
    'Report 6',
    'Report 5',
    'Report 4',
    'Report 3',
    'Report 2',
  ]);
});
