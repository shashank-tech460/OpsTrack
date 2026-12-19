import { serviceListSchema, serviceNameBodySchema, serviceSchema } from '@opstrack/contracts';
import type { SessionClient } from '../../api/client';

type ServiceName = ReturnType<typeof serviceNameBodySchema.parse>;

export async function readCatalog(client: SessionClient, signal: AbortSignal) {
  return (await client.request('/services', serviceListSchema, { signal })).data;
}

export async function saveService(client: SessionClient, body: ServiceName, id?: string) {
  return (
    await client.request(id ? `/services/${id}` : '/services', serviceSchema, {
      method: id ? 'PATCH' : 'POST',
      body,
    })
  ).data;
}
