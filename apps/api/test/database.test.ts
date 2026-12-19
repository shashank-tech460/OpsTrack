import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { isDatabaseReady } from '../src/database.js';
import { assertTestDatabase, openTestDatabase, requireTestUri } from './test-database.js';

describe('test database safety', () => {
  it.each([
    undefined,
    'mongodb://remote.example:27017',
    'mongodb://127.0.0.1:27017/opstrack_dev',
    'mongodb://127.0.0.1:27017/opstrack_prod',
    'mongodb://127.0.0.1:27017/?replicaSet=sample',
    'mongodb://127.0.0.1:99999',
  ])('rejects unsafe test URI %s before connecting', (uri) => {
    expect(() => requireTestUri(uri)).toThrow(/database-free loopback/);
  });

  it('requires the exact generated test namespace before data changes or cleanup', () => {
    const name = 'opstrack_test_0123456789abcdef01234567';
    expect(() => assertTestDatabase(name, name)).not.toThrow();
    expect(() => assertTestDatabase(name, 'opstrack_dev')).toThrow();
    expect(() => assertTestDatabase(name, 'opstrack_test_1123456789abcdef01234567')).toThrow();
    expect(() => assertTestDatabase('opstrack_prod', 'opstrack_prod')).toThrow();
  });

  it('does not ping when the connection is closed', async () => {
    const disconnected = mongoose.createConnection();
    try {
      await expect(isDatabaseReady(disconnected)).resolves.toBe(false);
    } finally {
      await disconnected.close();
    }
  });
});

describe('standalone MongoDB integration', () => {
  let database: Awaited<ReturnType<typeof openTestDatabase>> | undefined;

  beforeAll(async () => {
    database = await openTestDatabase(process.env.MONGODB_TEST_URI);
  });

  afterAll(async () => {
    await database?.cleanup();
  });

  it('pings through the app and writes and reads only in an allocated test database', async () => {
    if (!database?.connection.db) throw new Error('The test database connection is missing.');
    const { connection, name } = database;
    assertTestDatabase(name, connection.name);
    const fixtures = database.connection.db.collection<{ label: string }>('foundation_fixtures');
    const result = await fixtures.insertOne({ label: 'synthetic-readiness-record' });
    await expect(fixtures.findOne({ _id: result.insertedId })).resolves.toMatchObject({
      label: 'synthetic-readiness-record',
    });
    const app = createApp({
      config: { NODE_ENV: 'test', APP_ORIGIN: 'http://127.0.0.1:5173' },
      checkDatabase: () => isDatabaseReady(connection),
      logger: { info() {}, error() {} },
    });
    await supertest(app)
      .get('/api/v1/health/ready')
      .expect(200, { data: { status: 'ok' } });
  });
});
