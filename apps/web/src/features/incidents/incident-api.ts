import { incidentDetailSchema, incidentSummarySchema } from '@opstrack/contracts';
import type { IncidentCreateBody } from '@opstrack/contracts';
import { ApiClientError } from '../../api/client';
import type { SessionClient } from '../../api/client';

export function readIncidents(client: SessionClient, query: string, signal: AbortSignal) {
  return client.page(query ? `/incidents?${query}` : '/incidents', incidentSummarySchema, signal);
}

export async function createIncident(client: SessionClient, body: IncidentCreateBody) {
  const { data, headers } = await client.request('/incidents', incidentDetailSchema, {
    method: 'POST',
    body,
  });
  if (headers.get('ETag') !== `"incident:${data.id}:v${data.version}"`) {
    throw new ApiClientError(
      'The API returned an unexpected incident version.',
      'INVALID_RESPONSE',
      201,
      headers.get('X-Request-Id'),
    );
  }
  return data;
}
