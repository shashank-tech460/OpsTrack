import { incidentDetailSchema, incidentSummarySchema } from '@opstrack/contracts';
import type {
  AssignmentBody,
  IncidentCreateBody,
  IncidentDetail,
  IncidentEditBody,
  TransitionBody,
} from '@opstrack/contracts';
import { ApiClientError } from '../../api/client';
import type { SessionClient } from '../../api/client';

export function readIncidents(client: SessionClient, query: string, signal: AbortSignal) {
  return client.page(query ? `/incidents?${query}` : '/incidents', incidentSummarySchema, signal);
}

export type IncidentSnapshot = { incident: IncidentDetail; etag: string };

export type IncidentMutation =
  | { kind: 'edit'; body: IncidentEditBody }
  | { kind: 'assignment'; body: AssignmentBody }
  | { kind: 'transition'; body: TransitionBody }
  | { kind: 'remove' };

function snapshot(
  { data, headers }: { data: IncidentDetail; headers: Headers },
  expected: { status: number; id?: string; version?: number },
): IncidentSnapshot {
  const etag = headers.get('ETag');
  if (
    etag !== `"incident:${data.id}:v${data.version}"` ||
    (expected.id !== undefined && data.id !== expected.id) ||
    (expected.version !== undefined && data.version !== expected.version)
  ) {
    throw new ApiClientError(
      'The API returned an unexpected incident version.',
      'INVALID_RESPONSE',
      expected.status,
      headers.get('X-Request-Id'),
    );
  }
  return { incident: data, etag };
}

export async function createIncident(client: SessionClient, body: IncidentCreateBody) {
  const response = await client.request('/incidents', incidentDetailSchema, {
    method: 'POST',
    body,
  });
  return snapshot(response, { status: 201 }).incident;
}

export async function readIncident(client: SessionClient, id: string, signal: AbortSignal) {
  const response = await client.request(`/incidents/${id}`, incidentDetailSchema, { signal });
  return snapshot(response, { id, status: 200 });
}

export async function mutateIncident(
  client: SessionClient,
  { incident, etag }: IncidentSnapshot,
  mutation: IncidentMutation,
) {
  const path = `/incidents/${incident.id}` as const;
  const headers = { 'If-Match': etag };
  if (mutation.kind === 'remove') {
    await client.noContent(path, { method: 'DELETE', headers });
    return null;
  }
  const response = await client.request(
    mutation.kind === 'edit'
      ? path
      : `${path}/${mutation.kind === 'transition' ? 'transitions' : 'assignment'}`,
    incidentDetailSchema,
    { method: mutation.kind === 'edit' ? 'PATCH' : 'POST', body: mutation.body, headers },
  );
  return snapshot(response, { status: 200, id: incident.id, version: incident.version + 1 });
}
