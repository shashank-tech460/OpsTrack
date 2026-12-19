import {
  assignmentBodySchema,
  environmentSchema,
  incidentCreateBodySchema,
  incidentEditBodySchema,
  incidentEnvironmentSchema,
  incidentListQuerySchema,
  incidentSeveritySchema,
  incidentStatusSchema,
  normalizeKey,
  pageMetaSchema,
  serviceNameBodySchema,
  serviceSchema,
  transitionBodySchema,
  userRoleSchema,
} from '@opstrack/contracts';
import { expect, it } from 'vitest';

const serviceId = 'abcdefabcdefabcdefabcdef';
const report = {
  serviceId,
  title: ' Gateway outage ',
  description: ' Connection refused ',
  severity: 'SEV1',
  environment: 'production',
};

it('exports the shared architecture values and pagination bounds', () => {
  expect(environmentSchema.options).toEqual(['development', 'test', 'production']);
  expect(incidentSeveritySchema.options).toEqual(['SEV1', 'SEV2', 'SEV3', 'SEV4']);
  expect(incidentStatusSchema.options).toEqual(['open', 'investigating', 'resolved', 'closed']);
  expect(userRoleSchema.options).toEqual(['member', 'admin']);
  expect(pageMetaSchema.safeParse({ page: 1, limit: 20, total: 0, totalPages: 0 }).success).toBe(
    true,
  );
  expect(pageMetaSchema.safeParse({ page: 1, limit: 51, total: 0, totalPages: 0 }).success).toBe(
    false,
  );
});

it('preserves the service display name while normalizing the uniqueness key', () => {
  expect(serviceNameBodySchema.parse({ name: ' Ｇateway ' })).toEqual({ name: 'Ｇateway' });
  expect(normalizeKey(' Ｇateway ')).toBe('gateway');
  for (const name of ['', '   ', 'x'.repeat(81)]) {
    expect(serviceNameBodySchema.safeParse({ name }).success).toBe(false);
  }
  expect(serviceNameBodySchema.safeParse({ name: 'Gateway', createdBy: serviceId }).success).toBe(
    false,
  );
  expect(serviceSchema.safeParse({ id: serviceId.toUpperCase(), name: 'Gateway' }).success).toBe(
    false,
  );
});

it('requires the incident environment and rejects internal fields, invalid IDs and empty edits', () => {
  expect(incidentEnvironmentSchema.options).toEqual(['production', 'staging', 'development']);
  expect(incidentCreateBodySchema.parse(report)).toMatchObject({
    title: 'Gateway outage',
    description: 'Connection refused',
  });
  for (const environment of [undefined, 'test', 'Production']) {
    expect(incidentCreateBodySchema.safeParse({ ...report, environment }).success).toBe(false);
  }
  expect(
    incidentCreateBodySchema.safeParse({ ...report, serviceId: serviceId.toUpperCase() }).success,
  ).toBe(false);
  expect(incidentCreateBodySchema.safeParse({ ...report, status: 'closed' }).success).toBe(false);
  expect(incidentEditBodySchema.parse({ environment: 'staging' })).toEqual({
    environment: 'staging',
  });
  expect(incidentEditBodySchema.safeParse({}).success).toBe(false);
});

it('allows only declared assignment actions and transition notes', () => {
  expect(assignmentBodySchema.safeParse({ action: 'claim', assigneeId: serviceId }).success).toBe(
    false,
  );
  expect(transitionBodySchema.parse({ to: 'resolved', notes: ' Fixed ' })).toEqual({
    to: 'resolved',
    notes: 'Fixed',
  });
  for (const body of [
    { to: 'resolved' },
    { to: 'resolved', notes: '   ' },
    { to: 'resolved', notes: 'x'.repeat(2001) },
    { to: 'closed', notes: 'extra' },
    { to: 'open' },
  ]) {
    expect(transitionBodySchema.safeParse(body).success).toBe(false);
  }
});

it('parses bounded list values and keeps normalized punctuation literal', () => {
  expect(incidentListQuerySchema.parse({})).toEqual({ page: 1, limit: 20, sort: 'updated_desc' });
  expect(
    incidentListQuerySchema.parse({
      q: ' Ａ.[ ',
      environment: 'development',
      page: '2',
      limit: '50',
    }),
  ).toEqual({
    q: 'a.[',
    environment: 'development',
    page: 2,
    limit: 50,
    sort: 'updated_desc',
  });
  for (const query of [
    { page: ['1', '2'] },
    { q: ['x', 'y'] },
    { limit: '51' },
    { page: '1001' },
    { page: '1.0' },
    { limit: '1e1' },
    { page: '+1' },
    { page: '0' },
    { q: 'Ａ' },
    { q: '㍿'.repeat(21) },
    { sort: 'version' },
    { deletedAt: 'null' },
  ]) {
    expect(incidentListQuerySchema.safeParse(query).success).toBe(false);
  }
});
