import { API_BASE_PATH, apiErrorSchema, apiSuccessSchema } from '@opstrack/contracts';
import type { ApiErrorResponse, ZodType } from '@opstrack/contracts';

export class ApiClientError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number | null,
    readonly requestId: string | null = null,
    readonly fields?: ApiErrorResponse['error']['fields'],
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export function requiresSignIn(error: unknown): boolean {
  return error instanceof ApiClientError && error.status === 401 && error.code === 'AUTH_REQUIRED';
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: HeadersInit;
  signal?: AbortSignal;
};

async function send(
  path: `/${string}`,
  options: RequestOptions,
): Promise<{ response: Response; body: unknown }> {
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  const timeout = AbortSignal.timeout(10000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  try {
    const response = await fetch(API_BASE_PATH + path, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      redirect: 'error',
      headers,
      signal,
      ...(body === undefined ? {} : { body }),
    });
    const payload: unknown = /^application\/json\b/i.test(
      response.headers.get('Content-Type') ?? '',
    )
      ? await response.json().catch((error: unknown) => {
          if (!(error instanceof SyntaxError)) throw error;
          return null;
        })
      : null;
    return { response, body: payload };
  } catch {
    options.signal?.throwIfAborted();
    throw new ApiClientError(
      timeout.aborted
        ? 'The request timed out. Try again.'
        : 'Could not reach OpsTrack. Check your connection and try again.',
      'NETWORK_ERROR',
      null,
    );
  }
}

function requireSuccess(response: Response, body: unknown): void {
  if (response.ok) return;
  const parsed = apiErrorSchema.safeParse(body);
  const error = parsed.success ? parsed.data.error : undefined;
  throw new ApiClientError(
    error?.message ?? 'The API could not complete the request.',
    error?.code ?? 'HTTP_ERROR',
    response.status,
    error?.requestId ?? response.headers.get('X-Request-Id'),
    error?.fields,
  );
}

function unexpectedResponse(response: Response) {
  return new ApiClientError(
    'The API returned an unexpected response.',
    'INVALID_RESPONSE',
    response.status,
    response.headers.get('X-Request-Id'),
  );
}

export async function apiRequest<T>(
  path: `/${string}`,
  schema: ZodType<T>,
  options: RequestOptions = {},
): Promise<{ data: T; headers: Headers }> {
  const { response, body } = await send(path, options);
  requireSuccess(response, body);
  const parsed = apiSuccessSchema(schema).safeParse(body);
  if (!parsed.success) throw unexpectedResponse(response);
  return { data: parsed.data.data, headers: response.headers };
}

export async function apiGet<T>(path: `/${string}`, schema: ZodType<T>, signal: AbortSignal) {
  return (await apiRequest(path, schema, { signal })).data;
}

export function createSessionClient(csrfToken: string, onExpired: () => void) {
  function sessionOptions(options: RequestOptions): RequestOptions {
    const headers = new Headers(options.headers);
    if (options.method && options.method !== 'GET') headers.set('X-CSRF-Token', csrfToken);
    return { ...options, headers };
  }

  function handleError(error: unknown): never {
    if (requiresSignIn(error)) onExpired();
    throw error;
  }

  return {
    request<T>(path: `/${string}`, schema: ZodType<T>, options: RequestOptions = {}) {
      return apiRequest(path, schema, sessionOptions(options)).catch(handleError);
    },
    async noContent(path: `/${string}`, options: RequestOptions) {
      try {
        const { response, body } = await send(path, sessionOptions(options));
        requireSuccess(response, body);
        if (response.status !== 204) throw unexpectedResponse(response);
      } catch (error) {
        handleError(error);
      }
    },
  };
}
