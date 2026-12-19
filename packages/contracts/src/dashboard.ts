import { z } from 'zod';
import { incidentSeveritySchema } from './incidents.js';

export const dashboardWindowDays = 7;
export const dashboardQuerySchema = z.strictObject({});

const count = z.int().nonnegative();
const resolutionDaySchema = z.strictObject({ date: z.iso.date(), count });

export const dashboardSchema = z.strictObject({
  asOf: z.iso.datetime(),
  windowStart: z.iso.datetime(),
  windowEnd: z.iso.datetime(),
  activeCount: count,
  activeBySeverity: z.record(incidentSeveritySchema, count),
  resolvedCount: count,
  meanResolutionMinutes: z.number().nullable(),
  resolvedByDay: z.array(resolutionDaySchema).length(dashboardWindowDays),
});

export type Dashboard = z.infer<typeof dashboardSchema>;
