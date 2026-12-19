import type { QueryFilter, Types } from 'mongoose';
import { incidentTimelineLimit, normalizeKey } from '@opstrack/contracts';
import type { IncidentCreateBody, IncidentListQuery, PageMeta } from '@opstrack/contracts';
import { HttpError, resourceNotFound } from '../http.js';
import type { Services } from '../services/model.js';
import { visibleIncident } from './model.js';
import type { Incident, IncidentFields, Incidents } from './model.js';
import type { IncidentChange } from './rules.js';

const sorts = {
  updated_desc: { updatedAt: -1, _id: -1 },
  created_desc: { createdAt: -1, _id: -1 },
  created_asc: { createdAt: 1, _id: 1 },
} as const;

export function incidentTag(incident: Pick<Incident, '_id' | 'version'>): string {
  return `"incident:${incident._id.toHexString()}:v${incident.version}"`;
}

function staleVersion(): HttpError {
  return new HttpError({
    status: 412,
    code: 'STALE_VERSION',
    message: 'The incident changed. Reload it before trying again.',
  });
}

function checkIfMatch(tag: string | undefined, incident: Incident): void {
  if (tag === undefined) {
    throw new HttpError({
      status: 428,
      code: 'PRECONDITION_REQUIRED',
      message: 'Send the current incident ETag in If-Match.',
    });
  }
  if (!/^"incident:[a-f0-9]{24}:v[1-9]\d*"$/.test(tag)) {
    throw new HttpError({
      status: 400,
      code: 'INVALID_IF_MATCH',
      message: 'Send exactly one strong OpsTrack incident tag.',
    });
  }
  if (tag !== incidentTag(incident)) throw staleVersion();
}

export async function requireService(
  services: Services,
  id: string | Types.ObjectId,
): Promise<void> {
  if (!(await services.exists({ _id: id }))) {
    throw new HttpError({
      status: 422,
      code: 'INVALID_SERVICE',
      message: 'Select an existing service.',
    });
  }
}

export async function createIncident(
  incidents: Incidents,
  input: IncidentCreateBody,
  actor: Types.ObjectId,
): Promise<Incident> {
  const at = new Date();
  const incident = await incidents.create({
    ...input,
    titleKey: normalizeKey(input.title),
    status: 'open',
    createdBy: actor,
    createdAt: at,
    updatedAt: at,
    version: 1,
    timeline: [{ version: 1, at, actorId: actor, type: 'created', detail: {} }],
  });
  return incident.toObject();
}

export async function readIncident(incidents: Incidents, id: Types.ObjectId): Promise<Incident> {
  const incident = await incidents
    .findOne({ _id: id, ...visibleIncident })
    .lean()
    .exec();
  if (!incident) throw resourceNotFound();
  return incident;
}

export async function changeIncident(
  incidents: Incidents,
  id: Types.ObjectId,
  tag: string | undefined,
  actor: Types.ObjectId,
  plan: (current: Incident, at: Date) => IncidentChange | Promise<IncidentChange>,
): Promise<Incident> {
  const current = await readIncident(incidents, id);
  checkIfMatch(tag, current);
  const at = new Date();
  const { fields, event } = await plan(current, at);

  const updated = await incidents
    .findOneAndUpdate(
      { _id: id, ...visibleIncident, version: current.version },
      {
        $set: { ...fields, updatedAt: at },
        $inc: { version: 1 },
        $push: {
          timeline: {
            $each: [{ ...event, version: current.version + 1, at, actorId: actor }],
            $slice: -incidentTimelineLimit,
          },
        },
      },
      { returnDocument: 'after', runValidators: true },
    )
    .lean()
    .exec();

  if (updated) return updated;
  if (!(await incidents.exists({ _id: id, ...visibleIncident }))) throw resourceNotFound();
  throw staleVersion();
}

export async function listIncidents(incidents: Incidents, query: IncidentListQuery) {
  const { page, limit, status, severity, serviceId, environment, q, sort } = query;
  const filter: QueryFilter<IncidentFields> = { ...visibleIncident };
  if (status) filter.status = status;
  if (severity) filter.severity = severity;
  if (serviceId) filter.serviceId = serviceId;
  if (environment) filter.environment = environment;
  if (q) {
    const prefix = q.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&').replaceAll('\0', '\\x00');
    filter.titleKey = new RegExp('^' + prefix);
  }

  const [rows, total] = await Promise.all([
    incidents
      .find(filter)
      .select('-description -previousResolution -timeline')
      .collation({ locale: 'simple' })
      .sort(sorts[sort])
      .skip((page - 1) * limit)
      .limit(limit)
      .lean()
      .exec(),
    incidents.countDocuments(filter).collation({ locale: 'simple' }).exec(),
  ]);
  const meta: PageMeta = { page, limit, total, totalPages: Math.ceil(total / limit) };
  return { rows, meta };
}
