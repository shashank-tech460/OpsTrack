import { normalizeKey } from '@opstrack/contracts';
import type {
  AssignmentBody,
  IncidentCreateBody,
  IncidentEditBody,
  TransitionBody,
} from '@opstrack/contracts';
import { Types } from 'mongoose';
import type { UserRole } from '@opstrack/contracts';
import { HttpError } from '../http.js';
import type { EventData, Incident, IncidentFields } from './model.js';

export type IncidentChange = {
  fields: Partial<
    Pick<
      IncidentFields,
      | keyof IncidentCreateBody
      | 'titleKey'
      | 'assigneeId'
      | 'status'
      | 'resolution'
      | 'previousResolution'
      | 'closedAt'
      | 'deletedAt'
      | 'deletedBy'
    >
  >;
  event: EventData;
};

function requireMutable(incident: Pick<Incident, 'status'>): void {
  if (incident.status === 'closed') {
    throw new HttpError({
      status: 409,
      code: 'INCIDENT_CLOSED',
      message: 'Closed incidents cannot be changed.',
    });
  }
}

export function editChange(incident: Incident, input: IncidentEditBody): IncidentChange {
  requireMutable(incident);
  const { serviceId, ...details } = input;
  const fields: IncidentChange['fields'] = {};
  const changed: (keyof IncidentCreateBody)[] = [];

  for (const key of ['title', 'description', 'severity', 'environment'] as const) {
    const value = details[key];
    if (value !== undefined && value !== incident[key]) {
      Object.assign(fields, { [key]: value });
      changed.push(key);
    }
  }
  if (fields.title !== undefined) fields.titleKey = normalizeKey(fields.title);
  if (serviceId !== undefined && !incident.serviceId.equals(serviceId)) {
    fields.serviceId = new Types.ObjectId(serviceId);
    changed.push('serviceId');
  }
  if (changed.length === 0) {
    throw new HttpError({ status: 422, code: 'NO_CHANGE', message: 'The incident is unchanged.' });
  }
  return { fields, event: { type: 'edited', detail: { fields: changed } } };
}

export function assignmentChange(
  incident: Pick<Incident, 'status' | 'assigneeId'>,
  { action }: AssignmentBody,
  actor: Types.ObjectId,
  role: UserRole,
): IncidentChange {
  requireMutable(incident);
  const from = incident.assigneeId;

  if (action === 'claim' ? from !== null : from === null) {
    throw new HttpError({
      status: 409,
      code: 'ASSIGNMENT_CONFLICT',
      message: 'The current assignment does not allow this action.',
    });
  }
  if (action === 'release' && role !== 'admin' && !from?.equals(actor)) {
    throw new HttpError({
      status: 403,
      code: 'FORBIDDEN',
      message: 'Only the assignee or an admin can release this assignment.',
    });
  }
  const to = action === 'claim' ? actor : null;
  return {
    fields: { assigneeId: to },
    event: { type: 'assignment_changed', detail: { fromAssigneeId: from, toAssigneeId: to } },
  };
}

export function transitionChange(
  incident: Pick<Incident, 'status' | 'resolution'>,
  body: TransitionBody,
  actor: Types.ObjectId,
  at: Date,
): IncidentChange {
  requireMutable(incident);
  const { status: from, resolution: current } = incident;
  const { to } = body;
  const invalidTransition = new HttpError({
    status: 409,
    code: 'INVALID_TRANSITION',
    message: 'This status transition is not allowed.',
  });

  const fields: IncidentChange['fields'] = { status: to };
  const detail: Extract<EventData, { type: 'status_changed' }>['detail'] = { from, to };
  switch (to) {
    case 'resolved': {
      if (from !== 'open' && from !== 'investigating') throw invalidTransition;
      const resolution = { notes: body.notes, resolvedAt: at, resolvedBy: actor };
      fields.resolution = resolution;
      detail.resolution = resolution;
      break;
    }
    case 'investigating':
      if (from !== 'open' && from !== 'resolved') throw invalidTransition;
      if (from === 'resolved') {
        if (!current) throw new Error('A resolved incident is missing its resolution.');
        fields.previousResolution = current;
        fields.resolution = null;
        detail.previousResolution = current;
      }
      break;
    case 'closed':
      if (from !== 'resolved') throw invalidTransition;
      fields.closedAt = at;
      break;
  }
  return { fields, event: { type: 'status_changed', detail } };
}
