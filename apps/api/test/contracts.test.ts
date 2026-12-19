import {
  environmentSchema,
  incidentSeveritySchema,
  incidentStatusSchema,
  pageMetaSchema,
  userRoleSchema,
} from '@opstrack/contracts';
import { expect, it } from 'vitest';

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
