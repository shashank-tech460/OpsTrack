import { authContextSchema, loginBodySchema } from '@opstrack/contracts';
import type { AuthContext } from '@opstrack/contracts';
import { apiRequest } from '../api/client';
import type { createSessionClient } from '../api/client';

export type LoginCredentials = ReturnType<typeof loginBodySchema.parse>;
export type Session = AuthContext & { deadline: number };

function asSession({ data, headers }: { data: AuthContext; headers: Headers }): Session {
  const now = Date.now();
  const serverTime = Date.parse(headers.get('Date') ?? '');
  const remaining = Date.parse(data.expiresAt) - (Number.isNaN(serverTime) ? now : serverTime);
  return { ...data, deadline: now + remaining };
}

export async function readSession(
  signal?: AbortSignal,
  client?: ReturnType<typeof createSessionClient>,
) {
  const request = client?.request ?? apiRequest;
  return asSession(await request('/auth/me', authContextSchema, signal ? { signal } : {}));
}

export async function signIn(credentials: LoginCredentials) {
  return asSession(
    await apiRequest('/auth/login', authContextSchema, {
      method: 'POST',
      headers: { 'X-OpsTrack-Intent': 'login' },
      body: credentials,
    }),
  );
}
