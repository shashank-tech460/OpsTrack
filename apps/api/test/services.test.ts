import { Types } from 'mongoose';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { apiSuccessSchema, incidentDetailSchema, serviceSchema } from '@opstrack/contracts';
import { z } from 'zod';
import { serviceModel } from '../src/services/model.js';
import { coreClient, featureSession, incidentsPath, servicesPath } from './core-fixture.js';
import { openTestDatabase } from './test-database.js';

let database: Awaited<ReturnType<typeof openTestDatabase>> | undefined;
let client: Awaited<ReturnType<typeof coreClient>>;
let member: Awaited<ReturnType<typeof featureSession>>;
let admin: Awaited<ReturnType<typeof featureSession>>;

beforeAll(async () => {
  database = await openTestDatabase(process.env.MONGODB_TEST_URI);
  client = await coreClient(database.connection);
  member = await featureSession(client, database.connection, 'member');
  admin = await featureSession(client, database.connection, 'admin');
});

afterAll(async () => {
  await database?.cleanup();
});

async function addService(name: string) {
  const result = await client.post(servicesPath).set(admin.headers).send({ name }).expect(201);
  return apiSuccessSchema(serviceSchema).parse(result.body).data;
}

it('requires authentication and admin role for both catalog mutations', async () => {
  const missing = new Types.ObjectId().toHexString();
  await client.get(servicesPath).expect(401);
  await client.post(servicesPath).send({ name: 'anonymous' }).expect(401);
  await client
    .post(servicesPath)
    .set(member.headers)
    .send({ name: 'member' })
    .expect(403)
    .expect(({ body }) => expect(body.error.code).toBe('FORBIDDEN'));
  await client
    .patch(`${servicesPath}/${missing}`)
    .set(member.headers)
    .send({ name: 'member' })
    .expect(403);
});

it('enforces the exact origin and CSRF token bound to the admin session', async () => {
  await client
    .post(servicesPath)
    .set(admin.headers)
    .set('Origin', 'https://outside.example')
    .send({ name: 'bad' })
    .expect(403)
    .expect(({ body }) => expect(body.error.code).toBe('ORIGIN_DENIED'));
  await client
    .post(servicesPath)
    .set(admin.headers)
    .set('X-CSRF-Token', member.csrfToken)
    .send({ name: 'bad' })
    .expect(403)
    .expect(({ body }) => expect(body.error.code).toBe('CSRF_REJECTED'));
});

it('validates names and IDs and returns field-level validation errors', async () => {
  await client
    .post(servicesPath)
    .set(admin.headers)
    .send({ name: '  ' })
    .expect(422)
    .expect(({ body }) => expect(body.error.fields.name).toEqual(expect.any(Array)));
  await client
    .post(servicesPath)
    .set(admin.headers)
    .send({ name: 'okay', nameKey: 'override' })
    .expect(422);
  await client
    .patch(servicesPath + '/invalid')
    .set(admin.headers)
    .send({ name: 'valid' })
    .expect(400)
    .expect(({ body }) => expect(body.error.code).toBe('INVALID_ID'));
  await client
    .patch(`${servicesPath}/${new Types.ObjectId()}`)
    .set(admin.headers)
    .send({ name: 'valid' })
    .expect(404);
});

it('rejects ill-formed Unicode in catalog names before storage', async () => {
  if (!database) throw new Error('Expected an isolated database.');
  const services = serviceModel(database.connection);
  const count = await services.countDocuments();
  await client
    .post(servicesPath)
    .set(admin.headers)
    .send({ name: 'Gateway \ud800' })
    .expect(422)
    .expect(({ body }) => expect(body.error.fields.name).toEqual(expect.any(Array)));
  expect(await services.countDocuments()).toBe(count);
});

it('creates and renames service names at the Unicode code-point limit', async () => {
  const name = '🧭'.repeat(80);
  const service = await addService(` ${name} `);
  expect(service.name).toBe(name);
  const renamed = '🛰'.repeat(80);
  const patch = (name: string) =>
    client.patch(`${servicesPath}/${service.id}`).set(admin.headers).send({ name });

  await patch(renamed)
    .expect(200)
    .expect(({ body }) => expect(body.data).toMatchObject({ id: service.id, name: renamed }));
  await patch(`${renamed}x`)
    .expect(422)
    .expect(({ body }) => expect(body.error.fields.name).toEqual(expect.any(Array)));

  const catalog = await client.get(servicesPath).set('Cookie', member.cookie).expect(200);
  expect(catalog.body.data).toContainEqual(
    expect.objectContaining({ id: service.id, name: renamed }),
  );
});

it('uses a unique normalized index for competing creates and duplicate renames', async () => {
  if (!database) throw new Error('Expected an isolated database.');
  const indexes = await serviceModel(database.connection).listIndexes();
  expect(indexes).toContainEqual(expect.objectContaining({ key: { nameKey: 1 }, unique: true }));

  const [one, two] = await Promise.all([
    client.post(servicesPath).set(admin.headers).send({ name: ' Ｇateway ' }),
    client.post(servicesPath).set(admin.headers).send({ name: 'gateway' }),
  ]);
  expect([one.status, two.status].sort()).toEqual([201, 409]);
  expect((one.status === 409 ? one : two).body.error.code).toBe('SERVICE_NAME_EXISTS');
  expect(await serviceModel(database.connection).countDocuments({ nameKey: 'gateway' })).toBe(1);

  const other = await addService('Billing');
  await client
    .patch(`${servicesPath}/${other.id}`)
    .set(admin.headers)
    .send({ name: ' GATEWAY ' })
    .expect(409)
    .expect(({ body }) => expect(body.error.code).toBe('SERVICE_NAME_EXISTS'));
});

it('sorts the catalog by normalized name and returns only the public service DTO', async () => {
  await addService(' Ａuditor ');
  await addService('zebra');
  const result = await client
    .get(servicesPath)
    .set('Cookie', member.cookie)
    .expect(200)
    .expect('Cache-Control', 'no-store');
  const data = apiSuccessSchema(z.array(serviceSchema)).parse(result.body).data;
  expect(result.body.data).toEqual(data);
  const keys = data.map((service) => service.name.normalize('NFKC').toLowerCase());
  expect(keys).toEqual([...keys].sort());
  expect(keys).toEqual(expect.arrayContaining(['auditor', 'zebra']));
});

it('keeps an incident reference and version stable during a service rename', async () => {
  const service = await addService('Telemetry');
  const report = await client
    .post(incidentsPath)
    .set(member.headers)
    .send({
      serviceId: service.id,
      title: 'Telemetry stopped',
      description: 'No incoming metrics',
      severity: 'SEV2',
      environment: 'development',
    })
    .expect(201);
  const { id } = apiSuccessSchema(incidentDetailSchema).parse(report.body).data;
  const changed = await client
    .patch(`${servicesPath}/${service.id}`)
    .set(admin.headers)
    .send({ name: ' Metrics Gateway ' })
    .expect(200);
  expect(changed.body.data).toEqual({
    ...service,
    name: 'Metrics Gateway',
    updatedAt: expect.any(String),
  });

  const detail = await client
    .get(`${incidentsPath}/${id}`)
    .set('Cookie', member.cookie)
    .expect(200);
  expect(detail.headers.etag).toBe(report.headers.etag);
  expect(detail.body).toEqual(report.body);
  const list = await client.get(servicesPath).set('Cookie', member.cookie).expect(200);
  expect(list.body.data).toContainEqual(changed.body.data);
});
