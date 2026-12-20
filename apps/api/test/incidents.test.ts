import { Types } from 'mongoose';
import type { Response } from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  apiSuccessSchema,
  incidentDetailSchema,
  incidentSummarySchema,
  pageMetaSchema,
  serviceSchema,
} from '@opstrack/contracts';
import type { IncidentCreateBody } from '@opstrack/contracts';
import { z } from 'zod';
import { userModel } from '../src/auth/users.js';
import { connectDatabase } from '../src/database.js';
import { incidentModel } from '../src/incidents/model.js';
import { changeIncident } from '../src/incidents/store.js';
import { coreClient, featureSession, incidentsPath, servicesPath } from './core-fixture.js';
import { assertTestDatabase, openTestDatabase, requireTestUri } from './test-database.js';

type Database = Awaited<ReturnType<typeof openTestDatabase>>;
type Session = Awaited<ReturnType<typeof featureSession>>;
type Current = ReturnType<typeof detail>;

let database: Database | undefined;
let client: Awaited<ReturnType<typeof coreClient>>;
let member: Session;
let other: Session;
let admin: Session;
let primary: string;
let secondary: string;

function testDatabase(): Database {
  if (!database) throw new Error('Expected an isolated database.');
  assertTestDatabase(database.name, database.connection.name);
  return database;
}

beforeAll(async () => {
  database = await openTestDatabase(process.env.MONGODB_TEST_URI);
  client = await coreClient(database.connection);
  member = await featureSession(client, database.connection, 'member');
  other = await featureSession(client, database.connection, 'member', 'other');
  admin = await featureSession(client, database.connection, 'admin');
  const add = async (name: string) => {
    const result = await client.post(servicesPath).set(admin.headers).send({ name }).expect(201);
    return apiSuccessSchema(serviceSchema).parse(result.body).data.id;
  };
  primary = await add('Primary Gateway');
  secondary = await add('Secondary Gateway');
});

afterAll(async () => {
  await database?.cleanup();
});

function errorCode(code: string) {
  return ({ body, headers }: Response) => {
    expect(body.error).toMatchObject({ code, requestId: headers['x-request-id'] });
  };
}

function detail(result: Response) {
  const data = apiSuccessSchema(incidentDetailSchema).parse(result.body).data;
  const etag = `"incident:${data.id}:v${data.version}"`;
  expect(result.body).toEqual({ data });
  expect(result.headers.etag).toBe(etag);
  expect(result.headers['cache-control']).toBe('no-store');
  return { data, url: `${incidentsPath}/${data.id}`, etag };
}

function fields(values: Partial<IncidentCreateBody> = {}): IncidentCreateBody {
  return {
    serviceId: primary,
    title: ' Gateway latency ',
    description: ' Requests are taking longer ',
    severity: 'SEV2',
    environment: 'production',
    ...values,
  };
}

async function create(values?: Partial<IncidentCreateBody>) {
  const result = await client
    .post(incidentsPath)
    .set(member.headers)
    .send(fields(values))
    .expect(201);
  const current = detail(result);
  expect(result.headers.location).toBe(current.url);
  return current;
}

function assign(current: Current, session: Session, action: 'claim' | 'release') {
  return client
    .post(current.url + '/assignment')
    .set(session.headers)
    .set('If-Match', current.etag)
    .send({ action });
}

function transition(current: Current, session: Session, body: { to: string; notes?: string }) {
  return client
    .post(current.url + '/transitions')
    .set(session.headers)
    .set('If-Match', current.etag)
    .send(body);
}

function edit(current: Current, session: Session, body: Partial<IncidentCreateBody>) {
  return client.patch(current.url).set(session.headers).set('If-Match', current.etag).send(body);
}

function remove(current: Current, session: Session) {
  return client.delete(current.url).set(session.headers).set('If-Match', current.etag);
}

const pageSchema = z.object({ data: z.array(incidentSummarySchema), meta: pageMetaSchema });

async function list(query: Record<string, string>) {
  const result = await client
    .get(incidentsPath)
    .set('Cookie', member.cookie)
    .query(query)
    .expect(200);
  const parsed = pageSchema.parse(result.body);
  expect(result.body).toEqual(parsed);
  return parsed;
}

it('builds all six incident indexes before traffic and persists initial audit fields', async () => {
  const incidents = incidentModel(testDatabase().connection);
  const indexes = await incidents.listIndexes();
  expect(indexes.map((index) => index.key)).toEqual([
    { _id: 1 },
    { deletedAt: 1, updatedAt: -1, _id: -1 },
    { deletedAt: 1, createdAt: -1, _id: -1 },
    { deletedAt: 1, status: 1, updatedAt: -1, _id: -1 },
    { deletedAt: 1, serviceId: 1, updatedAt: -1, _id: -1 },
    { deletedAt: 1, titleKey: 1 },
    { deletedAt: 1, 'resolution.resolvedAt': 1 },
  ]);
  const created = await create();
  expect(created.data).toMatchObject({
    title: 'Gateway latency',
    description: 'Requests are taking longer',
    status: 'open',
    environment: 'production',
    version: 1,
    timelineTruncated: false,
    createdBy: member.user,
    assignee: null,
    previousResolution: null,
    resolution: null,
    closedAt: null,
    resolvedAt: null,
    timeline: [
      { version: 1, type: 'created', actor: member.user, detail: {}, at: created.data.createdAt },
    ],
  });
  const stored = await incidents.findById(created.data.id).lean().exec();
  expect(stored).toMatchObject({ titleKey: 'gateway latency', deletedAt: null, deletedBy: null });
  expect(stored).not.toHaveProperty('__v');
  expect(stored?.timeline[0]).not.toHaveProperty('_id');
  const fetched = await client.get(created.url).set('Cookie', other.cookie).expect(200);
  expect(detail(fetched)).toEqual(created);
});

it('rejects unauthenticated or untrusted requests before parsing incident input', async () => {
  const current = await create();
  await client.get(incidentsPath).expect(401).expect(errorCode('AUTH_REQUIRED'));
  await client.get(current.url).expect(401).expect(errorCode('AUTH_REQUIRED'));
  await client
    .patch(current.url)
    .type('json')
    .send('{')
    .expect(401)
    .expect(errorCode('AUTH_REQUIRED'));
  await client
    .patch(current.url)
    .set(member.headers)
    .set('Origin', 'https://outside.example')
    .type('json')
    .send('{')
    .expect(403)
    .expect(errorCode('ORIGIN_DENIED'));
  await client
    .post(incidentsPath)
    .set('Cookie', member.cookie)
    .set('Origin', member.headers.Origin)
    .send(fields())
    .expect(403)
    .expect(errorCode('CSRF_REJECTED'));
  await client
    .patch(current.url)
    .set(member.headers)
    .set('X-CSRF-Token', other.csrfToken)
    .type('json')
    .send('{')
    .expect(403)
    .expect(errorCode('CSRF_REJECTED'));
  await remove(current, member).expect(403).expect(errorCode('FORBIDDEN'));
});

it('rejects malformed transport, invalid reports, and invalid filters without a write', async () => {
  const model = incidentModel(testDatabase().connection);
  const before = await model.countDocuments();
  const post = () => client.post(incidentsPath).set(member.headers);
  await post().type('text').send('text').expect(415).expect(errorCode('UNSUPPORTED_MEDIA_TYPE'));
  await post().type('json').send('{').expect(400).expect(errorCode('INVALID_JSON'));
  await post()
    .send({ ...fields(), description: 'x'.repeat(33 * 1024) })
    .expect(413)
    .expect(errorCode('PAYLOAD_TOO_LARGE'));
  await post()
    .send({ ...fields(), environment: 'test' })
    .expect(422)
    .expect(errorCode('VALIDATION_FAILED'))
    .expect(({ body }) => expect(body.error.fields.environment).toEqual(expect.any(Array)));
  await post()
    .send({ ...fields(), status: 'closed' })
    .expect(422)
    .expect(errorCode('VALIDATION_FAILED'));
  await post()
    .send(fields({ serviceId: new Types.ObjectId().toHexString() }))
    .expect(422)
    .expect(errorCode('INVALID_SERVICE'));
  for (const query of [
    'page=1&page=2',
    'status[$ne]=open',
    'sort=deletedAt',
    'q=a',
    'environment=test',
  ]) {
    await client
      .get(incidentsPath + '?' + query)
      .set('Cookie', member.cookie)
      .expect(422)
      .expect(errorCode('VALIDATION_FAILED'));
  }
  expect(await model.countDocuments()).toBe(before);
});

it('rejects non-object JSON as a schema error on core routes', async () => {
  const incidents = incidentModel(testDatabase().connection);
  const count = await incidents.countDocuments();
  for (const input of ['null', 'true', '42', '"text"', '[]']) {
    await client
      .post(incidentsPath)
      .set(member.headers)
      .type('json')
      .send(input)
      .expect(422)
      .expect(errorCode('VALIDATION_FAILED'))
      .expect(({ body }) => expect(body.error.fields.body).toEqual(expect.any(Array)));
  }
  expect(await incidents.countDocuments()).toBe(count);
});

it('maps malformed percent encoding in an incident ID to a sanitized client error', async () => {
  await client
    .get(incidentsPath + '/%')
    .set('Cookie', member.cookie)
    .expect(400)
    .expect(errorCode('INVALID_ID'))
    .expect(({ body }) => expect(body.error.message).toBe('The ID is invalid.'));
});

it('rejects ill-formed Unicode text and preserves well-formed text with the same ETag', async () => {
  const current = await create({ title: 'Gateway 🚦', description: 'Réponse en attente' });
  const stored = incidentModel(testDatabase().connection);
  const rejectedText = 'Truncated text \ud800';

  await edit(current, member, { title: rejectedText })
    .expect(422)
    .expect(errorCode('VALIDATION_FAILED'));
  await edit(current, member, { description: rejectedText })
    .expect(422)
    .expect(errorCode('VALIDATION_FAILED'));
  await transition(current, member, { to: 'resolved', notes: rejectedText })
    .expect(422)
    .expect(errorCode('VALIDATION_FAILED'));

  const fetched = await client.get(current.url).set('Cookie', member.cookie).expect(200);
  expect(detail(fetched)).toEqual(current);
  const row = await stored.findById(current.data.id).lean().exec();
  expect(row?.timeline.map((event) => event.version)).toEqual([1]);
});

it('persists incident text at Unicode limits across creation, editing and reopening', async () => {
  const title = '🧭'.repeat(120);
  const description = '🛰'.repeat(4000);
  const notes = '🚦'.repeat(2000);
  const initial = await create({ title: ` ${title} `, description });
  expect(initial.data).toMatchObject({ title, description });
  const changedTitle = '🚧'.repeat(120);
  const changed = detail(await edit(initial, member, { title: changedTitle }).expect(200));
  expect(changed.data.title).toBe(changedTitle);

  for (const patch of [{ title: `${title}x` }, { description: `${description}x` }]) {
    await edit(changed, member, patch).expect(422).expect(errorCode('VALIDATION_FAILED'));
  }
  await transition(changed, member, { to: 'resolved', notes: `${notes}x` })
    .expect(422)
    .expect(errorCode('VALIDATION_FAILED'));
  expect(detail(await client.get(changed.url).set('Cookie', member.cookie).expect(200))).toEqual(
    changed,
  );

  const resolved = detail(await transition(changed, member, { to: 'resolved', notes }).expect(200));
  expect(resolved.data.resolution?.notes).toBe(notes);
  const reopened = detail(await transition(resolved, member, { to: 'investigating' }).expect(200));
  expect(reopened.data.previousResolution).toEqual(resolved.data.resolution);
  expect(reopened.data.timeline.at(-1)?.detail).toMatchObject({
    previousResolution: { notes },
  });
});

it('revalidates current roles and active status for existing core API sessions', async () => {
  const { connection } = testDatabase();
  const reviewer = await featureSession(client, connection, 'admin', 'review-fixture');
  const current = await create();
  const users = userModel(connection);
  await users.updateOne({ _id: reviewer.user.id }, { $set: { role: 'member' } });
  await remove(current, reviewer).expect(403).expect(errorCode('FORBIDDEN'));
  await client
    .post(servicesPath)
    .set(reviewer.headers)
    .send({ name: 'New route fixture' })
    .expect(403)
    .expect(errorCode('FORBIDDEN'));

  await users.updateOne({ _id: reviewer.user.id }, { $set: { active: false } });
  await edit(current, reviewer, { title: 'New title' })
    .expect(401)
    .expect(errorCode('AUTH_REQUIRED'));
  expect(detail(await client.get(current.url).set('Cookie', member.cookie).expect(200))).toEqual(
    current,
  );
});

it('validates visible targets and single strong tags before domain changes', async () => {
  const current = await create();
  const missing = new Types.ObjectId().toHexString();
  const patch = (url = current.url) => client.patch(url).set(member.headers);
  await patch(incidentsPath + '/bad')
    .send({ title: 'Changed' })
    .expect(400)
    .expect(errorCode('INVALID_ID'));
  await patch(`${incidentsPath}/${missing}`)
    .send({})
    .expect(422)
    .expect(errorCode('VALIDATION_FAILED'));
  await patch(`${incidentsPath}/${missing}`)
    .set('If-Match', '*')
    .send({ title: 'Changed' })
    .expect(404)
    .expect(errorCode('NOT_FOUND'));
  await patch().send({ title: 'Changed' }).expect(428).expect(errorCode('PRECONDITION_REQUIRED'));
  for (const tag of [
    '',
    '*',
    'W/' + current.etag,
    current.etag + ', ' + current.etag,
    '"bad"',
    current.etag.replace('v1', 'v0'),
  ]) {
    await patch()
      .set('If-Match', tag)
      .send({ title: 'Changed' })
      .expect(400)
      .expect(errorCode('INVALID_IF_MATCH'));
  }
  for (const tag of [`"incident:${missing}:v1"`, current.etag.replace('v1', 'v2')]) {
    await patch()
      .set('If-Match', tag)
      .send({ title: current.data.title })
      .expect(412)
      .expect(errorCode('STALE_VERSION'));
  }
  await edit(current, member, { title: ' ' + current.data.title + ' ' })
    .expect(422)
    .expect(errorCode('NO_CHANGE'));
  await edit(current, member, { serviceId: missing })
    .expect(422)
    .expect(errorCode('INVALID_SERVICE'));
  await remove(current, admin)
    .send({ ignored: true })
    .expect(422)
    .expect(errorCode('VALIDATION_FAILED'));
  expect(detail(await client.get(current.url).set('Cookie', member.cookie).expect(200))).toEqual(
    current,
  );
});

it('tracks lifecycle, ownership and changed public fields through the HTTP APIs', async () => {
  const initial = await create({ environment: 'development' });
  let current = detail(
    await edit(initial, other, {
      title: ' Ｇateway timeout ',
      serviceId: secondary,
      environment: 'staging',
      severity: initial.data.severity,
    }).expect(200),
  );
  expect(current.data).toMatchObject({
    serviceId: secondary,
    title: 'Ｇateway timeout',
    environment: 'staging',
    version: 2,
    timeline: [
      initial.data.timeline[0],
      {
        type: 'edited',
        version: 2,
        at: current.data.updatedAt,
        actor: other.user,
        detail: { fields: ['title', 'environment', 'serviceId'] },
      },
    ],
  });
  await assign(current, member, 'release').expect(409).expect(errorCode('ASSIGNMENT_CONFLICT'));
  current = detail(await assign(current, member, 'claim').expect(200));
  expect(current.data.assignee).toEqual(member.user);
  expect(current.data.timeline.at(-1)).toMatchObject({
    type: 'assignment_changed',
    actor: member.user,
    detail: { fromAssigneeId: null, toAssigneeId: member.user.id },
  });
  await assign(current, admin, 'claim').expect(409).expect(errorCode('ASSIGNMENT_CONFLICT'));
  await assign(current, other, 'release').expect(403).expect(errorCode('FORBIDDEN'));
  current = detail(await assign(current, admin, 'release').expect(200));
  expect(current.data.assignee).toBeNull();
  current = detail(await assign(current, other, 'claim').expect(200));
  current = detail(await assign(current, other, 'release').expect(200));

  await transition(current, member, { to: 'closed' })
    .expect(409)
    .expect(errorCode('INVALID_TRANSITION'));
  current = detail(await transition(current, member, { to: 'investigating' }).expect(200));
  await transition(current, member, { to: 'resolved', notes: '   ' })
    .expect(422)
    .expect(errorCode('VALIDATION_FAILED'));
  current = detail(
    await transition(current, other, { to: 'resolved', notes: ' Rolled back ' }).expect(200),
  );
  const firstResolution = {
    notes: 'Rolled back',
    resolvedAt: current.data.updatedAt,
    resolvedBy: other.user,
  };
  expect(current.data.resolution).toEqual(firstResolution);
  expect(current.data.timeline.at(-1)).toMatchObject({
    type: 'status_changed',
    at: current.data.updatedAt,
    detail: { resolution: firstResolution },
  });
  current = detail(await transition(current, member, { to: 'investigating' }).expect(200));
  expect(current.data).toMatchObject({
    resolution: null,
    resolvedAt: null,
    previousResolution: firstResolution,
  });
  expect(current.data.timeline.at(-1)).toMatchObject({
    detail: { previousResolution: firstResolution },
  });
  current = detail(
    await transition(current, member, { to: 'resolved', notes: 'Permanent fix' }).expect(200),
  );
  const finalResolution = current.data.resolution;
  current = detail(await transition(current, member, { to: 'closed' }).expect(200));
  expect(current.data).toMatchObject({
    status: 'closed',
    closedAt: current.data.updatedAt,
    resolution: finalResolution,
    previousResolution: firstResolution,
    version: 11,
  });
  await edit(current, member, { title: 'Second edit' })
    .expect(409)
    .expect(errorCode('INCIDENT_CLOSED'));
  await assign(current, admin, 'claim').expect(409).expect(errorCode('INCIDENT_CLOSED'));
  await transition(current, admin, { to: 'investigating' })
    .expect(409)
    .expect(errorCode('INCIDENT_CLOSED'));
  expect(detail(await client.get(current.url).set('Cookie', member.cookie).expect(200))).toEqual(
    current,
  );
  await remove(current, admin).expect(204);
});

it('lets only one concurrent edit commit with one version increment and one event', async () => {
  const current = await create();
  const outcomes = await Promise.all([
    edit(current, member, { title: 'First concurrent edit' }),
    edit(current, other, { title: 'Second concurrent edit' }),
  ]);
  expect(outcomes.map((result) => result.status).sort()).toEqual([200, 412]);
  const winner = outcomes.find((result) => result.status === 200);
  const loser = outcomes.find((result) => result.status === 412);
  if (!winner || !loser) throw new Error('Expected one committed edit.');
  errorCode('STALE_VERSION')(loser);
  const committed = detail(winner);
  const stored = await incidentModel(testDatabase().connection)
    .findById(current.data.id)
    .lean()
    .exec();
  expect(stored).toMatchObject({
    version: 2,
    title: committed.data.title,
    timeline: [
      { version: 1, type: 'created' },
      { version: 2, type: 'edited', detail: { fields: ['title'] } },
    ],
  });
});

it('lets only one concurrent claim commit and stores the winning actor', async () => {
  const current = await create();
  const results = await Promise.all([
    assign(current, member, 'claim'),
    assign(current, other, 'claim'),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 412]);
  const stored = detail(await client.get(current.url).set('Cookie', admin.cookie).expect(200)).data;
  expect(stored.version).toBe(2);
  expect(stored.timeline).toHaveLength(2);
  expect(stored.timeline.at(-1)).toMatchObject({
    type: 'assignment_changed',
    actor: stored.assignee,
    detail: { fromAssigneeId: null, toAssigneeId: stored.assignee?.id },
  });
});

it('keeps edits and soft deletion mutually exclusive in a same-version race', async () => {
  const current = await create({ title: 'Delete race verification' });
  const [edited, deleted] = await Promise.all([
    edit(current, member, { description: 'Concurrent change' }),
    remove(current, admin),
  ]);
  const row = await incidentModel(testDatabase().connection)
    .findById(current.data.id)
    .lean()
    .exec();
  expect(row?.version).toBe(2);
  expect(row?.timeline.map((event) => event.version)).toEqual([1, 2]);
  if (deleted.status === 204) {
    expect(edited.status).toBe(404);
    errorCode('NOT_FOUND')(edited);
    expect(row?.timeline.at(-1)?.type).toBe('soft_deleted');
  } else {
    expect(edited.status).toBe(200);
    expect(deleted.status).toBe(412);
    errorCode('STALE_VERSION')(deleted);
    expect(row?.timeline.at(-1)?.type).toBe('edited');
    expect(row?.deletedAt).toBeNull();
  }
});

it('rechecks visibility when a delete commits after an edit reads the old version', async () => {
  const current = await create();
  const incidents = incidentModel(testDatabase().connection);
  let markRead: () => void = () => {};
  let resumeEdit: () => void = () => {};
  const hasRead = new Promise<void>((resolve) => {
    markRead = resolve;
  });
  const canWrite = new Promise<void>((resolve) => {
    resumeEdit = resolve;
  });
  const staleEdit = changeIncident(
    incidents,
    new Types.ObjectId(current.data.id),
    current.etag,
    new Types.ObjectId(member.user.id),
    async () => {
      markRead();
      await canWrite;
      return {
        fields: { description: 'Stale edit' },
        event: { type: 'edited', detail: { fields: ['description'] } },
      };
    },
  );
  try {
    await Promise.race([hasRead, staleEdit]);
    await remove(current, admin).expect(204);
  } finally {
    resumeEdit();
  }
  await expect(staleEdit).rejects.toMatchObject({ details: { status: 404, code: 'NOT_FOUND' } });
  const row = await incidents.findById(current.data.id).lean().exec();
  expect(row).toMatchObject({ description: current.data.description, version: 2 });
  expect(row?.timeline.map((event) => event.type)).toEqual(['created', 'soft_deleted']);
});

it('hides soft-deleted records from reads, writes and totals while retaining their audit event', async () => {
  const current = await create({ title: 'Unique retirement record', environment: 'staging' });
  expect((await list({ q: 'Unique retirement' })).meta.total).toBe(1);
  const deleted = await remove(current, admin).expect(204);
  expect(deleted.text).toBe('');
  await client
    .get(current.url)
    .set('Cookie', member.cookie)
    .expect(404)
    .expect(errorCode('NOT_FOUND'));
  await edit(current, member, { title: 'Changed after removal' })
    .expect(404)
    .expect(errorCode('NOT_FOUND'));
  await remove(current, admin).expect(404).expect(errorCode('NOT_FOUND'));
  expect(await list({ q: 'Unique retirement', environment: 'staging' })).toEqual({
    data: [],
    meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
  });
  const row = await incidentModel(testDatabase().connection)
    .findById(current.data.id)
    .lean()
    .exec();
  expect(row?.deletedBy?.toHexString()).toBe(admin.user.id);
  expect(row?.deletedAt).toEqual(row?.updatedAt);
  expect(row?.timeline.at(-1)).toEqual({
    actorId: row?.deletedBy,
    at: row?.deletedAt,
    type: 'soft_deleted',
    version: 2,
    detail: {},
  });
});

// This case performs 105 serial HTTP writes to exercise real versioning and retention.
it('caps the timeline at 100 contiguous events and keeps the last resolution before reopening', async () => {
  let current = await create();
  current = detail(
    await transition(current, member, { to: 'resolved', notes: 'Earlier resolution' }).expect(200),
  );
  current = detail(await transition(current, member, { to: 'investigating' }).expect(200));
  current = detail(
    await transition(current, other, { to: 'resolved', notes: 'Saved resolution' }).expect(200),
  );
  const resolution = current.data.resolution;
  current = detail(await transition(current, member, { to: 'investigating' }).expect(200));
  for (let change = 1; change <= 100; change++) {
    current = detail(
      await edit(current, member, { description: 'Retention edit ' + change }).expect(200),
    );
    if (change === 95) {
      expect(current.data.version).toBe(100);
      expect(current.data.timelineTruncated).toBe(false);
      expect(current.data.timeline[0]?.type).toBe('created');
    }
    if (change === 96) {
      expect(current.data.version).toBe(101);
      expect(current.data.timelineTruncated).toBe(true);
      expect(current.data.timeline).toHaveLength(100);
      expect(current.data.timeline[0]?.version).toBe(2);
      expect(current.data.timeline.at(-1)?.version).toBe(101);
    }
  }
  expect(current.data).toMatchObject({
    version: 105,
    timelineTruncated: true,
    resolution: null,
    previousResolution: resolution,
  });
  const versions = Array.from({ length: 100 }, (_, offset) => offset + 6);
  expect(current.data.timeline.map((event) => event.version)).toEqual(versions);
  const row = await incidentModel(testDatabase().connection)
    .findById(current.data.id)
    .lean()
    .exec();
  expect(row?.timeline.map((event) => event.version)).toEqual(versions);
}, 15_000);

it('combines filters, escapes a normalized literal prefix and keeps tie ordering across pages', async () => {
  const a = await create({
    title: ' Ａ.[ routing alpha ',
    environment: 'development',
    severity: 'SEV3',
    serviceId: secondary,
  });
  const b = await create({
    title: 'a.[ routing beta',
    environment: 'development',
    severity: 'SEV3',
    serviceId: secondary,
  });
  await create({
    title: 'ab routing wildcard',
    environment: 'development',
    severity: 'SEV3',
    serviceId: secondary,
  });
  await create({
    title: 'a.[ staging',
    environment: 'staging',
    severity: 'SEV3',
    serviceId: secondary,
  });
  await create({
    title: 'a.[ wrong severity',
    environment: 'development',
    severity: 'SEV4',
    serviceId: secondary,
  });
  await create({ title: 'a.[ wrong service', environment: 'development', severity: 'SEV3' });
  const resolved = await create({
    title: 'a.[ wrong status',
    environment: 'development',
    severity: 'SEV3',
    serviceId: secondary,
  });
  await transition(resolved, member, { to: 'resolved', notes: 'Fixed' }).expect(200);

  const when = new Date('2026-12-19T06:00:00Z');
  const model = incidentModel(testDatabase().connection);
  await model.updateMany(
    { _id: { $in: [a.data.id, b.data.id] } },
    { $set: { createdAt: when, updatedAt: when } },
  );
  const [low, high] = [a.data.id, b.data.id].sort();
  const filters = {
    q: ' Ａ.[ ',
    environment: 'development',
    status: 'open',
    severity: 'SEV3',
    serviceId: secondary,
    limit: '1',
  };
  const first = await list(filters);
  expect(first.data.map((row) => row.id)).toEqual([high]);
  expect(first.meta).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
  expect((await list({ ...filters, page: '2' })).data.map((row) => row.id)).toEqual([low]);
  expect((await list({ ...filters, page: '3' })).data).toEqual([]);
  expect((await list({ ...filters, sort: 'created_asc' })).data.map((row) => row.id)).toEqual([
    low,
  ]);
  expect((await list({ ...filters, sort: 'created_desc' })).data.map((row) => row.id)).toEqual([
    high,
  ]);

  const control = await create({ title: 'nul\0prefix report' });
  expect((await list({ q: 'nul\0prefix' })).data.map((row) => row.id)).toEqual([control.data.id]);
});

it('reads the persisted incident, its changes and its authenticated session on a new API connection', async () => {
  const created = await create();
  const current = detail(
    await transition(created, member, { to: 'resolved', notes: 'Restart fixture' }).expect(200),
  );
  const { name } = testDatabase();
  const restarted = await connectDatabase({
    MONGODB_URI: requireTestUri(process.env.MONGODB_TEST_URI),
    MONGODB_DB_NAME: name,
  });
  try {
    assertTestDatabase(name, restarted.name);
    const restoredClient = await coreClient(restarted);
    const response = await restoredClient.get(current.url).set('Cookie', member.cookie).expect(200);
    expect(detail(response)).toEqual(current);
  } finally {
    await restarted.close();
  }
});
