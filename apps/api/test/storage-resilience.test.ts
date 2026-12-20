import { apiSuccessSchema, incidentDetailSchema, serviceSchema } from '@opstrack/contracts';
import mongoose from 'mongoose';
import type { Response } from 'supertest';
import { expect, it, vi } from 'vitest';
import { incidentModel } from '../src/incidents/model.js';
import { serviceModel } from '../src/services/model.js';
import { coreClient, featureSession, incidentsPath, servicesPath } from './core-fixture.js';
import { openTestDatabase } from './test-database.js';

const deadline = 5000;
const dashboardPath = '/api/v1/dashboard';
const privateDetail = 'mongodb://example-user:example-password@127.0.0.1:27017/private-db';

function expectUnavailable(response: Response) {
  expect(response.status).toBe(503);
  expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.headers['set-cookie']).toBeUndefined();
  expect(response.headers.etag).toBeUndefined();
  expect(response.body).toEqual({
    error: {
      code: 'DATABASE_UNAVAILABLE',
      message: 'The database is temporarily unavailable.',
      requestId: response.headers['x-request-id'],
    },
  });
}

it('recovers authenticated core reads and a pre-commit conditional failure without changing the session or incident', async () => {
  const database = await openTestDatabase(process.env.MONGODB_TEST_URI);
  try {
    const client = await coreClient(database.connection);
    const session = await featureSession(client, database.connection, 'admin');
    const services = serviceModel(database.connection);
    const incidents = incidentModel(database.connection);
    const db = database.connection.db;
    if (!db) throw new Error('Expected the isolated test database.');
    const sessions = db.collection('sessions');
    const read = (path: string) => client.get(path).set('Cookie', session.cookie).timeout(deadline);
    const service = await client
      .post(servicesPath)
      .set(session.headers)
      .send({ name: 'Resilience service' })
      .expect(201);
    const { id: serviceId } = apiSuccessSchema(serviceSchema).parse(service.body).data;
    const report = await client
      .post(incidentsPath)
      .set(session.headers)
      .send({
        serviceId,
        title: 'Synthetic dependency interruption',
        description: 'Starting state for a controlled storage failure.',
        severity: 'SEV2',
        environment: 'staging',
      })
      .expect(201);
    const { id } = apiSuccessSchema(incidentDetailSchema).parse(report.body).data;
    const path = `${incidentsPath}/${id}`;
    const stored = () => incidents.findById(id).lean().orFail().exec();
    const patch = (etag: string) =>
      client
        .patch(path)
        .set(session.headers)
        .set('If-Match', etag)
        .send({ title: 'Reviewed dependency interruption' })
        .timeout(deadline);
    const initial = await stored();
    const originalSessions = await sessions.find().toArray();
    expect(originalSessions).toHaveLength(1);
    const [originalCatalog, originalSession] = await Promise.all([
      read(servicesPath).expect(200),
      read('/api/v1/auth/me').expect(200),
      read(path).expect(200),
      read(dashboardPath).expect(200),
    ]);

    // These instance-level faults leave the real session and user collections reachable.
    // In particular the write fault runs after validation, the incident read and If-Match.
    const fail = () => {
      throw new mongoose.mongo.MongoNetworkError(`Controlled driver failure: ${privateDetail}`);
    };
    const catalogFault = vi.spyOn(services.collection, 'find').mockImplementation(fail);
    const detailFault = vi.spyOn(incidents.collection, 'findOne').mockImplementation(fail);
    const metricsFault = vi.spyOn(incidents.collection, 'aggregate').mockImplementation(fail);
    try {
      expectUnavailable(await read(servicesPath));
      expectUnavailable(await read(path));
      expectUnavailable(await read(dashboardPath));
      expect(catalogFault).toHaveBeenCalledTimes(1);
      expect(detailFault).toHaveBeenCalledTimes(1);
      expect(metricsFault).toHaveBeenCalledTimes(2);
      const me = await read('/api/v1/auth/me').expect(200);
      expect(me.body).toEqual(originalSession.body);
      expect(me.headers['set-cookie']).toBeUndefined();
      await client.get('/api/v1/health/live').timeout(deadline).expect(200);
      // Readiness pings MongoDB, which stays reachable during a collection-scoped fault.
      await client.get('/api/v1/health/ready').timeout(deadline).expect(200);
    } finally {
      catalogFault.mockRestore();
      detailFault.mockRestore();
      metricsFault.mockRestore();
    }

    const etag = `"incident:${id}:v1"`;
    expect(report.headers.etag).toBe(etag);
    const writeFault = vi.spyOn(incidents.collection, 'findOneAndUpdate').mockImplementation(fail);
    try {
      expectUnavailable(await patch(etag));
      expect(writeFault).toHaveBeenCalledExactlyOnceWith(
        { _id: initial._id, deletedAt: null, version: 1 },
        expect.objectContaining({ $inc: { version: 1 }, $push: { timeline: expect.anything() } }),
        expect.anything(),
      );
      expect(await stored()).toEqual(initial);
      expect(await incidents.countDocuments()).toBe(1);
    } finally {
      writeFault.mockRestore();
    }

    const [catalog, detail, metrics, me] = await Promise.all([
      read(servicesPath).expect(200),
      read(path).expect(200),
      read(dashboardPath).expect(200),
      read('/api/v1/auth/me').expect(200),
    ]);
    expect(catalog.body).toEqual(originalCatalog.body);
    expect(detail.body).toEqual(report.body);
    expect(detail.headers.etag).toBe(etag);
    expect(metrics.body.data).toMatchObject({ activeCount: 1, activeBySeverity: { SEV2: 1 } });
    expect(me.body).toEqual(originalSession.body);
    expect(me.headers['set-cookie']).toBeUndefined();
    expect(await sessions.find().toArray()).toEqual(originalSessions);

    // An explicit new write from the verified version commits once after recovery.
    const saved = await patch(etag).expect(200);
    expect(saved.headers.etag).toBe(`"incident:${id}:v2"`);
    expect((await patch(etag).expect(412)).body.error.code).toBe('STALE_VERSION');
    const final = await stored();
    expect(final).toMatchObject({ title: 'Reviewed dependency interruption', version: 2 });
    expect(final.timeline).toEqual([
      ...initial.timeline,
      expect.objectContaining({
        version: 2,
        type: 'edited',
        actorId: new mongoose.Types.ObjectId(session.user.id),
        detail: { fields: ['title'] },
      }),
    ]);
  } finally {
    await database.cleanup();
  }
}, 20_000);
