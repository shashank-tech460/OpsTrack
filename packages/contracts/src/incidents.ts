import { z } from 'zod';
import { normalizeKey, objectIdSchema } from './services.js';
import { paginationLimits } from './pagination.js';
import { unicodeTextSchema } from './text.js';

export const incidentEnvironmentSchema = z.enum(['production', 'staging', 'development']);
export const incidentSeveritySchema = z.enum(['SEV1', 'SEV2', 'SEV3', 'SEV4']);
export const incidentStatusSchema = z.enum(['open', 'investigating', 'resolved', 'closed']);
export const incidentSortSchema = z.enum(['updated_desc', 'created_desc', 'created_asc']);
export const incidentTimelineLimit = 100;

const titleSchema = unicodeTextSchema.trim().min(3).max(120);
const descriptionSchema = unicodeTextSchema.trim().min(1).max(4000);
const notesSchema = unicodeTextSchema.trim().min(1).max(2000);

export const incidentCreateBodySchema = z.strictObject({
  serviceId: objectIdSchema,
  title: titleSchema,
  description: descriptionSchema,
  severity: incidentSeveritySchema,
  environment: incidentEnvironmentSchema,
});

export const incidentEditBodySchema = incidentCreateBodySchema
  .partial()
  .refine((input) => Object.keys(input).length > 0, 'Provide at least one field to edit.');

export const assignmentBodySchema = z.strictObject({ action: z.enum(['claim', 'release']) });

export const transitionBodySchema = z.discriminatedUnion('to', [
  z.strictObject({ to: z.literal('resolved'), notes: notesSchema }),
  z.strictObject({ to: z.enum(['investigating', 'closed']) }),
]);

function positiveQueryInteger(max: number, fallback: number) {
  return z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.int().min(1).max(max))
    .default(fallback);
}

export const incidentListQuerySchema = z.strictObject({
  page: positiveQueryInteger(paginationLimits.maxPage, paginationLimits.defaultPage),
  limit: positiveQueryInteger(paginationLimits.maxLimit, paginationLimits.defaultLimit),
  status: incidentStatusSchema.optional(),
  severity: incidentSeveritySchema.optional(),
  environment: incidentEnvironmentSchema.optional(),
  serviceId: objectIdSchema.optional(),
  q: unicodeTextSchema.transform(normalizeKey).pipe(z.string().min(2).max(80)).optional(),
  sort: incidentSortSchema.default('updated_desc'),
});

export const userRefSchema = z.object({
  id: objectIdSchema,
  displayName: z.string().min(1).max(80),
});

export const resolutionSchema = z.object({
  notes: notesSchema,
  resolvedAt: z.iso.datetime(),
  resolvedBy: userRefSchema,
});

const eventBase = {
  version: z.int().positive(),
  at: z.iso.datetime(),
  actor: userRefSchema,
};

export const incidentEventSchema = z.discriminatedUnion('type', [
  z.object({ ...eventBase, type: z.enum(['created', 'soft_deleted']), detail: z.strictObject({}) }),
  z.object({
    ...eventBase,
    type: z.literal('edited'),
    detail: z.object({ fields: z.array(incidentCreateBodySchema.keyof()).min(1) }),
  }),
  z.object({
    ...eventBase,
    type: z.literal('assignment_changed'),
    detail: z.object({
      fromAssigneeId: objectIdSchema.nullable(),
      toAssigneeId: objectIdSchema.nullable(),
    }),
  }),
  z.object({
    ...eventBase,
    type: z.literal('status_changed'),
    detail: z.object({
      from: incidentStatusSchema,
      to: incidentStatusSchema,
      resolution: resolutionSchema.optional(),
      previousResolution: resolutionSchema.optional(),
    }),
  }),
]);

export const incidentSummarySchema = z.object({
  id: objectIdSchema,
  serviceId: objectIdSchema,
  title: titleSchema,
  severity: incidentSeveritySchema,
  environment: incidentEnvironmentSchema,
  status: incidentStatusSchema,
  createdBy: userRefSchema,
  assignee: userRefSchema.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  closedAt: z.iso.datetime().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
  version: z.int().positive(),
});

export const incidentDetailSchema = incidentSummarySchema.extend({
  description: descriptionSchema,
  resolution: resolutionSchema.nullable(),
  previousResolution: resolutionSchema.nullable(),
  timeline: z.array(incidentEventSchema).max(incidentTimelineLimit),
  timelineTruncated: z.boolean(),
});

export type IncidentEnvironment = z.infer<typeof incidentEnvironmentSchema>;
export type IncidentSeverity = z.infer<typeof incidentSeveritySchema>;
export type IncidentStatus = z.infer<typeof incidentStatusSchema>;
export type IncidentCreateBody = z.infer<typeof incidentCreateBodySchema>;
export type IncidentEditBody = z.infer<typeof incidentEditBodySchema>;
export type AssignmentBody = z.infer<typeof assignmentBodySchema>;
export type TransitionBody = z.infer<typeof transitionBodySchema>;
export type IncidentListQuery = z.infer<typeof incidentListQuerySchema>;
export type UserRef = z.infer<typeof userRefSchema>;
export type Resolution = z.infer<typeof resolutionSchema>;
export type IncidentEvent = z.infer<typeof incidentEventSchema>;
export type IncidentSummary = z.infer<typeof incidentSummarySchema>;
export type IncidentDetail = z.infer<typeof incidentDetailSchema>;
