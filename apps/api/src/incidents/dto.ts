import type { Types } from 'mongoose';
import { incidentTimelineLimit } from '@opstrack/contracts';
import type {
  IncidentDetail,
  IncidentEvent,
  IncidentSummary,
  Resolution,
  UserRef,
} from '@opstrack/contracts';
import type { Users } from '../auth/users.js';
import type { Incident, StoredEvent, StoredResolution } from './model.js';

export type SummaryRow = Omit<Incident, 'description' | 'previousResolution' | 'timeline'>;
type UserLookup = (id: Types.ObjectId) => UserRef;

export async function lookupUsers(users: Users, incidents: SummaryRow[], detail?: Incident) {
  const ids = new Set<string>();
  const add = (id: Types.ObjectId | undefined | null) => {
    if (id) ids.add(id.toHexString());
  };
  for (const incident of incidents) {
    add(incident.createdBy);
    add(incident.assigneeId);
  }
  if (detail) {
    add(detail.resolution?.resolvedBy);
    add(detail.previousResolution?.resolvedBy);
    for (const event of detail.timeline) {
      add(event.actorId);
      if (event.type === 'status_changed') {
        add(event.detail.resolution?.resolvedBy);
        add(event.detail.previousResolution?.resolvedBy);
      }
    }
  }

  const rows = ids.size
    ? await users
        .find({ _id: { $in: [...ids] } })
        .select('_id displayName')
        .lean()
        .exec()
    : [];
  const refs = new Map(rows.map((row) => [row._id.toHexString(), row.displayName]));
  return (objectId: Types.ObjectId): UserRef => {
    const id = objectId.toHexString();
    const displayName = refs.get(id);
    if (displayName === undefined) throw new Error('An incident references a missing user.');
    return { id, displayName };
  };
}

export function summaryDto(incident: SummaryRow, user: UserLookup): IncidentSummary {
  return {
    id: incident._id.toHexString(),
    serviceId: incident.serviceId.toHexString(),
    title: incident.title,
    severity: incident.severity,
    environment: incident.environment,
    status: incident.status,
    createdBy: user(incident.createdBy),
    assignee: incident.assigneeId ? user(incident.assigneeId) : null,
    createdAt: incident.createdAt.toISOString(),
    updatedAt: incident.updatedAt.toISOString(),
    closedAt: incident.closedAt?.toISOString() ?? null,
    resolvedAt: incident.resolution?.resolvedAt.toISOString() ?? null,
    version: incident.version,
  };
}

function resolutionDto(resolution: StoredResolution, user: UserLookup): Resolution {
  return {
    notes: resolution.notes,
    resolvedAt: resolution.resolvedAt.toISOString(),
    resolvedBy: user(resolution.resolvedBy),
  };
}

function eventDto(event: StoredEvent, user: UserLookup): IncidentEvent {
  const base = { version: event.version, at: event.at.toISOString(), actor: user(event.actorId) };
  switch (event.type) {
    case 'created':
    case 'soft_deleted':
      return { ...base, type: event.type, detail: {} };
    case 'edited':
      return { ...base, type: event.type, detail: { fields: event.detail.fields } };
    case 'assignment_changed':
      return {
        ...base,
        type: event.type,
        detail: {
          fromAssigneeId: event.detail.fromAssigneeId?.toHexString() ?? null,
          toAssigneeId: event.detail.toAssigneeId?.toHexString() ?? null,
        },
      };
    case 'status_changed': {
      const { from, to, resolution, previousResolution } = event.detail;
      return {
        ...base,
        type: event.type,
        detail: {
          from,
          to,
          ...(resolution ? { resolution: resolutionDto(resolution, user) } : {}),
          ...(previousResolution
            ? { previousResolution: resolutionDto(previousResolution, user) }
            : {}),
        },
      };
    }
  }
}

export async function detailDto(incident: Incident, users: Users): Promise<IncidentDetail> {
  const user = await lookupUsers(users, [incident], incident);
  return {
    ...summaryDto(incident, user),
    description: incident.description,
    resolution: incident.resolution ? resolutionDto(incident.resolution, user) : null,
    previousResolution: incident.previousResolution
      ? resolutionDto(incident.previousResolution, user)
      : null,
    timeline: incident.timeline.map((event) => eventDto(event, user)),
    timelineTruncated: incident.version > incidentTimelineLimit,
  };
}
