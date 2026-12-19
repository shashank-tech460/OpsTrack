import { API_BASE_PATH, apiErrorSchema, apiSuccessSchema } from '@opstrack/contracts';
import type { ZodType } from '@opstrack/contracts';

export class ApiClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly requestId: string | null,
  ) {
    super(message);
  }
}

export async function apiGet<T>(
  path: `/${string}`,
  schema: ZodType<T>,
  signal: AbortSignal,
): Promise<T> {
  const response = await fetch(API_BASE_PATH + path, {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
    signal,
  });
  const body: unknown = await response.json().catch(() => null);
  const requestId = response.headers.get('X-Request-Id');

  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(body);
    throw new ApiClientError(
      parsed.success ? parsed.data.error.message : 'The API could not complete the request.',
      response.status,
      parsed.success ? parsed.data.error.requestId : requestId,
    );
  }

  const parsed = apiSuccessSchema(schema).safeParse(body);
  if (!parsed.success) {
    throw new ApiClientError(
      'The API returned an unexpected response.',
      response.status,
      requestId,
    );
  }

  return parsed.data.data;
}
