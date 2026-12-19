import { dashboardSchema } from '@opstrack/contracts';
import type { SessionClient } from '../../api/client';
import { readIncidents } from '../incidents/incident-api';

export async function readDashboard(client: SessionClient, signal: AbortSignal) {
  const { data } = await client.request('/dashboard', dashboardSchema, { signal });
  return data;
}

export async function readRecentIncidents(client: SessionClient, signal: AbortSignal) {
  const { data } = await readIncidents(client, 'sort=created_desc&limit=5', signal);
  return data;
}
