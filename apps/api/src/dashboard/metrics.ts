import { dashboardWindowDays } from '@opstrack/contracts';
import type { Dashboard, IncidentSeverity } from '@opstrack/contracts';
import { visibleIncident } from '../incidents/model.js';
import type { Incidents } from '../incidents/model.js';

const dayMs = 86_400_000;
const minuteMs = 60_000;

type SeverityGroup = { _id: IncidentSeverity; count: number };
type ResolutionGroup = { _id: string; count: number; durationMs: number };

export async function readDashboard(incidents: Incidents, asOf: Date): Promise<Dashboard> {
  const today = new Date(asOf).setUTCHours(0, 0, 0, 0);
  const windowStart = new Date(today - (dashboardWindowDays - 1) * dayMs);
  const windowEnd = new Date(today + dayMs);

  const [active, resolutions] = await Promise.all([
    incidents
      .aggregate<SeverityGroup>([
        { $match: { ...visibleIncident, status: { $in: ['open', 'investigating'] } } },
        { $group: { _id: '$severity', count: { $sum: 1 } } },
      ])
      .exec(),
    incidents
      .aggregate<ResolutionGroup>([
        {
          $match: {
            ...visibleIncident,
            status: { $in: ['resolved', 'closed'] },
            'resolution.resolvedAt': { $gte: windowStart, $lt: windowEnd },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                date: '$resolution.resolvedAt',
                format: '%Y-%m-%d',
                timezone: 'UTC',
              },
            },
            count: { $sum: 1 },
            durationMs: { $sum: { $subtract: ['$resolution.resolvedAt', '$createdAt'] } },
          },
        },
      ])
      .exec(),
  ]);

  const activeBySeverity: Dashboard['activeBySeverity'] = { SEV1: 0, SEV2: 0, SEV3: 0, SEV4: 0 };
  for (const { _id, count } of active) activeBySeverity[_id] = count;
  const byDate = new Map(resolutions.map((group) => [group._id, group.count]));
  const resolvedByDay = Array.from({ length: dashboardWindowDays }, (_, index) => {
    const date = new Date(windowStart.getTime() + index * dayMs).toISOString().slice(0, 10);
    return { date, count: byDate.get(date) ?? 0 };
  });
  const resolvedCount = resolutions.reduce((total, { count }) => total + count, 0);
  const totalDurationMs = resolutions.reduce((total, { durationMs }) => total + durationMs, 0);

  return {
    asOf: asOf.toISOString(),
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
    activeCount: active.reduce((total, { count }) => total + count, 0),
    activeBySeverity,
    resolvedCount,
    meanResolutionMinutes: resolvedCount
      ? Math.round((totalDurationMs / resolvedCount / minuteMs) * 10) / 10
      : null,
    resolvedByDay,
  };
}
