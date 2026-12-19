import type { IncidentDetail } from '@opstrack/contracts';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { ApiError } from '../../components/ui/api-error';
import { Button } from '../../components/ui/button';
import { DateTime } from '../../components/ui/date-time';
import { Notice } from '../../components/ui/notice';
import { incidentLabel } from './incident-query';
import type { IncidentChangeState } from './use-incident-mutation';

const recoveryMessages = {
  stale: 'This incident changed while you were working. Your request was rejected.',
  uncertain: 'OpsTrack could not confirm the result of your request.',
  rejected:
    'OpsTrack rejected the change. Check the current incident before taking another action.',
};

export function IncidentChangeFeedback({
  state,
  incident,
  refresh,
  acknowledge,
  children,
}: {
  state: IncidentChangeState;
  incident: IncidentDetail;
  refresh: () => void;
  acknowledge: () => void;
  children?: ReactNode;
}) {
  const reviewButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (state.status === 'review') reviewButton.current?.focus();
    if (state.status === 'refresh-required') refreshButton.current?.focus();
  }, [state]);

  if (state.status === 'failed')
    return <ApiError error={state.error} fallback="Could not change the incident." />;
  if (state.status === 'refreshing') return <Notice kind="loading">Refreshing incident…</Notice>;
  if (state.status === 'refresh-required') {
    return (
      <div className="space-y-3">
        <ApiError error={state.recovery.error} fallback={recoveryMessages[state.recovery.reason]} />
        {state.recovery.refreshError && (
          <ApiError
            error={state.recovery.refreshError.error}
            fallback="Could not refresh the incident."
          />
        )}
        <Notice kind="info">
          <p>
            {recoveryMessages[state.recovery.reason]} Refresh the incident and review the server
            state before trying again.
          </p>
          <Button ref={refreshButton} className="mt-2" variant="secondary" onClick={refresh}>
            Refresh incident
          </Button>
        </Notice>
      </div>
    );
  }
  if (state.status === 'review') {
    return (
      <Notice kind="info">
        <p className="font-semibold">Review the current incident</p>
        <p className="mt-1">
          {incident.title} · {incidentLabel(incident.status)} ·{' '}
          {incident.assignee?.displayName ?? 'Unassigned'}
        </p>
        <p className="mt-1">
          Updated <DateTime value={incident.updatedAt} />
        </p>
        {children}
        <Button ref={reviewButton} className="mt-3" variant="secondary" onClick={acknowledge}>
          I reviewed the changes
        </Button>
      </Notice>
    );
  }
  return null;
}
