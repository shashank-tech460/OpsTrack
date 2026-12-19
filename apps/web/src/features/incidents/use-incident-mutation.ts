import { useEffect, useRef, useState } from 'react';
import { ApiClientError, isUncertainMutation, requiresSignIn } from '../../api/client';
import { useSessionClient } from '../../auth/auth-provider';
import { mutateIncident, readIncident } from './incident-api';
import type { IncidentMutation, IncidentSnapshot } from './incident-api';

type RefreshReason = 'stale' | 'uncertain' | 'rejected';

type Recovery = {
  reason: RefreshReason;
  error: unknown;
  refreshError?: { error: unknown };
};

export type IncidentChangeState =
  | { status: 'idle' | 'pending' | 'missing' }
  | { status: 'failed'; error: unknown }
  | { status: 'refresh-required' | 'refreshing' | 'review'; recovery: Recovery };

function recoveryReason(error: unknown): RefreshReason | undefined {
  if (isUncertainMutation(error)) return 'uncertain';
  if (error instanceof ApiClientError) {
    if (error.status === 412) return 'stale';
    if (error.status === 409 || error.status === 403) return 'rejected';
  }
}

export function isIncidentMissing(error: unknown) {
  return error instanceof ApiClientError && error.status === 404;
}

export function useIncidentMutation(initial: IncidentSnapshot) {
  const client = useSessionClient();
  const [current, setCurrent] = useState(initial);
  const [state, setState] = useState<IncidentChangeState>({ status: 'idle' });
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const refreshRead = useRef<AbortController | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      refreshRead.current?.abort();
    };
  }, []);

  async function run(mutation: IncidentMutation) {
    if (inFlight.current || (state.status !== 'idle' && state.status !== 'failed')) return;
    inFlight.current = true;
    setState({ status: 'pending' });
    try {
      const saved = await mutateIncident(client, current, mutation);
      if (!mounted.current) return;
      if (saved) setCurrent(saved);
      setState({ status: 'idle' });
      return { status: 'saved' as const, saved };
    } catch (error) {
      if (!mounted.current) return;
      const reason = recoveryReason(error);
      if (isIncidentMissing(error)) setState({ status: 'missing' });
      else if (reason) setState({ status: 'refresh-required', recovery: { reason, error } });
      else if (!requiresSignIn(error)) setState({ status: 'failed', error });
      return { status: 'failed' as const, error };
    } finally {
      inFlight.current = false;
    }
  }

  async function refresh() {
    if (inFlight.current || state.status !== 'refresh-required') return;
    const { reason, error } = state.recovery;
    const controller = new AbortController();
    refreshRead.current = controller;
    inFlight.current = true;
    setState({ status: 'refreshing', recovery: { reason, error } });
    try {
      const latest = await readIncident(client, current.incident.id, controller.signal);
      if (controller.signal.aborted) return;
      setCurrent(latest);
      setState({ status: 'review', recovery: { reason, error } });
    } catch (refreshError) {
      if (controller.signal.aborted || requiresSignIn(refreshError)) return;
      setState(
        isIncidentMissing(refreshError)
          ? { status: 'missing' }
          : {
              status: 'refresh-required',
              recovery: { reason, error, refreshError: { error: refreshError } },
            },
      );
    } finally {
      inFlight.current = false;
      refreshRead.current = null;
    }
  }

  function clearFailure() {
    if (state.status === 'failed') setState({ status: 'idle' });
  }

  function acknowledgeReview() {
    if (state.status === 'review') setState({ status: 'idle' });
  }

  return { incident: current.incident, state, run, refresh, clearFailure, acknowledgeReview };
}
