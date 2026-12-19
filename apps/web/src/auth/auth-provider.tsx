import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiClientError, createSessionClient, requiresSignIn } from '../api/client';
import type { SessionClient } from '../api/client';
import { readSession, signIn } from './session-api';
import type { LoginCredentials, Session } from './session-api';

type AuthState =
  | { status: 'checking' }
  | { status: 'unavailable'; error: unknown }
  | { status: 'anonymous'; reason?: 'expired' | 'signed-out' }
  | { status: 'active'; session: Session };

type Auth = {
  state: AuthState;
  client: SessionClient | null;
  retry: () => void;
  login: (credentials: LoginCredentials) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('AuthProvider is required.');
  return auth;
}

export function useSessionClient() {
  const { client } = useAuth();
  if (!client) throw new Error('An authenticated route is required.');
  return client;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'checking' });
  const [attempt, setAttempt] = useState(0);
  const session = state.status === 'active' ? state.session : null;
  const csrfToken = session?.csrfToken;

  const client = useMemo(
    () =>
      csrfToken
        ? createSessionClient(csrfToken, () => {
            setState((current) =>
              current.status === 'active' && current.session.csrfToken === csrfToken
                ? { status: 'anonymous', reason: 'expired' }
                : current,
            );
          })
        : null,
    [csrfToken],
  );

  useEffect(() => {
    const controller = new AbortController();
    void readSession(controller.signal).then(
      (restored) => {
        if (!controller.signal.aborted) setState({ status: 'active', session: restored });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState(
          requiresSignIn(error) ? { status: 'anonymous' } : { status: 'unavailable', error },
        );
      },
    );
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!session || !client) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      () => {
        setState((current) =>
          current.status === 'active' && current.session === session
            ? { status: 'anonymous', reason: 'expired' }
            : current,
        );
      },
      Math.max(0, session.deadline - Date.now()),
    );

    const refreshWhenVisible = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const refreshed = await readSession(controller.signal, client);
        if (controller.signal.aborted) return;
        setState((current) =>
          current.status === 'active' && current.session === session
            ? { status: 'active', session: refreshed }
            : current,
        );
      } catch {
        // The session client clears revoked sessions. Transient failures can be retried on visibility.
      }
    };

    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [session, client]);

  function retry() {
    setState({ status: 'checking' });
    setAttempt((previous) => previous + 1);
  }

  async function login(credentials: LoginCredentials) {
    try {
      setState({ status: 'active', session: await signIn(credentials) });
    } catch (error) {
      if (
        error instanceof ApiClientError &&
        ['ALREADY_AUTHENTICATED', 'NETWORK_ERROR', 'INVALID_RESPONSE'].includes(error.code)
      ) {
        const existing = await readSession().catch(() => undefined);
        if (existing) {
          setState({ status: 'active', session: existing });
          return;
        }
      }
      throw error;
    }
  }

  async function logout() {
    if (!client) return;
    try {
      await client.noContent('/auth/logout', { method: 'POST' });
    } catch (error) {
      if (!requiresSignIn(error)) throw error;
      return;
    }

    setState((current) =>
      current.status === 'active' && current.session.csrfToken === csrfToken
        ? { status: 'anonymous', reason: 'signed-out' }
        : current,
    );
  }

  return (
    <AuthContext.Provider value={{ state, client, retry, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
