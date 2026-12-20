import { normalizeKey } from '@opstrack/contracts';
import type {
  Dashboard,
  IncidentEnvironment,
  IncidentSeverity,
  UserRef,
} from '@opstrack/contracts';
import { Types } from 'mongoose';
import type { EventData, Incident, StoredEvent } from '../src/incidents/model.js';

const minute = 60_000;
const day = 24 * 60 * minute;
const lifecycle = [
  ['open', 300],
  ['investigating', 120],
  ['resolved', 120],
  ['closed', 60],
] as const;
const severities: IncidentSeverity[] = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];
const environments: IncidentEnvironment[] = ['production', 'staging', 'development'];
const serviceNames = [
  'Alder Dispatch',
  'Birch Queue',
  'Cedar Catalog',
  'Dogwood Alerts',
  'Elm Fulfillment',
  'Fir Billing',
  'Grove Search',
  'Hazel Events',
  'Iris Identity',
  'Juniper Archive',
  'Larch Routing',
  'Maple Reporting',
];
export const combinedPrefix = 'Queue [edge]';

function identifier(sequence: number) {
  return new Types.ObjectId(sequence.toString(16).padStart(24, '0'));
}

export function performanceFixture(asOf: Date, [firstUser, secondUser]: [UserRef, UserRef]) {
  const today = new Date(asOf).setUTCHours(0, 0, 0, 0);
  const actors = [new Types.ObjectId(firstUser.id), new Types.ObjectId(secondUser.id)] as const;
  const services = serviceNames.map((name, index) => ({
    _id: identifier(index + 1),
    name,
    nameKey: normalizeKey(name),
    createdBy: actors[0],
    createdAt: new Date(today - 60 * day),
    updatedAt: new Date(today - 60 * day),
  }));
  const combinedService = services[1]!;
  const incidents: Incident[] = [];
  for (const [status, count] of lifecycle) {
    for (let index = 0; index < count; index++) {
      const sequence = incidents.length + 1;
      const actor = actors[sequence % 2]!;
      const resolver = actors[(sequence + 1) % 2]!;
      const combined = status === 'open' && index < 60;
      const service = combined
        ? combinedService
        : services[(index + Math.floor(sequence / 7)) % 12]!;
      const title = `${combined ? combinedPrefix : service.name} incident ${String(sequence).padStart(3, '0')}`;
      const duration = (30 + (index % 9) * 17) * minute;
      const windowStart = today - 6 * day;
      // Include a resolution just before the window and one exactly at its start.
      const windowSample =
        [windowStart - 1, windowStart][index - 6] ??
        Math.min(
          today - (index % 7) * day + (8 + (index % 12)) * 60 * minute,
          asOf.getTime() - 60 * minute,
        );
      const resolution =
        status === 'resolved' || status === 'closed'
          ? {
              notes: 'Synthetic recovery confirmed by the service operator.',
              resolvedAt: new Date(windowSample),
              resolvedBy: resolver,
            }
          : null;
      const created = resolution
        ? windowSample - duration
        : today - 2 * day - Math.floor(index / 3) * 15 * minute;
      const createdAt = new Date(created);
      const timeline: StoredEvent[] = [];
      const append = (at: Date, actorId: Types.ObjectId, event: EventData) =>
        timeline.push({ ...event, at, actorId, version: timeline.length + 1 });
      append(createdAt, actor, { type: 'created', detail: {} });
      const assigneeId = sequence % 3 ? resolver : null;
      if (assigneeId)
        append(new Date(created + 5 * minute), assigneeId, {
          type: 'assignment_changed',
          detail: { fromAssigneeId: null, toAssigneeId: assigneeId },
        });
      if (status !== 'open')
        append(new Date(created + 10 * minute), resolver, {
          type: 'status_changed',
          detail: { from: 'open', to: 'investigating' },
        });
      if (resolution)
        append(resolution.resolvedAt, resolver, {
          type: 'status_changed',
          detail: { from: 'investigating', to: 'resolved', resolution },
        });
      const closedAt = status === 'closed' ? new Date(windowSample + 15 * minute) : null;
      if (closedAt)
        append(closedAt, actors[0], {
          type: 'status_changed',
          detail: { from: 'resolved', to: 'closed' },
        });
      const deletedAt = index < 6 ? new Date(timeline.at(-1)!.at.getTime() + minute) : null;
      if (deletedAt) append(deletedAt, actors[0], { type: 'soft_deleted', detail: {} });

      incidents.push({
        _id: identifier(1000 + sequence),
        serviceId: service._id,
        title,
        titleKey: normalizeKey(title),
        description: `Synthetic incident for ${service.name}. Operators investigated a degraded service dependency.`,
        severity: combined ? 'SEV2' : severities[(sequence + Math.floor(sequence / 6)) % 4]!,
        environment: combined
          ? 'production'
          : environments[(sequence + Math.floor(sequence / 7)) % 3]!,
        status,
        createdBy: actor,
        assigneeId,
        resolution,
        previousResolution: null,
        createdAt,
        updatedAt: timeline.at(-1)!.at,
        closedAt,
        deletedAt,
        deletedBy: deletedAt ? actors[0] : null,
        version: timeline.length,
        timeline,
      });
    }
  }
  return { services, incidents, combinedService, mutationTargets: incidents.slice(60, 74) };
}

export function expectedDashboard(incidents: Incident[], asOf: Date): Omit<Dashboard, 'asOf'> {
  const end = new Date(asOf);
  end.setUTCHours(24, 0, 0, 0);
  const dates = Array.from(
    { length: 7 },
    (_, index) => new Date(end.getTime() - (7 - index) * day),
  );
  const start = dates[0]!;
  const visible = incidents.filter((incident) => !incident.deletedAt);
  const active = visible.filter(({ status }) => status === 'open' || status === 'investigating');
  const completed = visible.flatMap(({ resolution, createdAt }) =>
    resolution && resolution.resolvedAt >= start && resolution.resolvedAt < end
      ? [
          {
            resolvedAt: resolution.resolvedAt,
            duration: resolution.resolvedAt.getTime() - createdAt.getTime(),
          },
        ]
      : [],
  );
  return {
    activeCount: active.length,
    activeBySeverity: {
      SEV1: active.filter(({ severity }) => severity === 'SEV1').length,
      SEV2: active.filter(({ severity }) => severity === 'SEV2').length,
      SEV3: active.filter(({ severity }) => severity === 'SEV3').length,
      SEV4: active.filter(({ severity }) => severity === 'SEV4').length,
    },
    resolvedCount: completed.length,
    meanResolutionMinutes: Number(
      (
        completed.reduce((total, row) => total + row.duration, 0) /
        completed.length /
        minute
      ).toFixed(1),
    ),
    resolvedByDay: dates.map((date) => ({
      date: date.toISOString().slice(0, 10),
      count: completed.filter(
        ({ resolvedAt }) =>
          resolvedAt.toISOString().slice(0, 10) === date.toISOString().slice(0, 10),
      ).length,
    })),
    windowStart: start.toISOString(),
    windowEnd: end.toISOString(),
  };
}
