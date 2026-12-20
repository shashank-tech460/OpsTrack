import { objectIdSchema } from '@opstrack/contracts';
import { ArrowLeft } from 'lucide-react';
import { useCallback } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { useSessionClient } from '../../auth/auth-provider';
import { PageHeader } from '../../components/page-header';
import { ReadError } from '../../components/ui/api-error';
import { buttonClassName } from '../../components/ui/button';
import { Notice } from '../../components/ui/notice';
import { useAsyncRead } from '../../hooks/use-async-read';
import { PageTitle } from '../../routes/page-title';
import { readIncident } from './incident-api';
import { IncidentNotFound } from './incident-not-found';
import { incidentListPath } from './incident-query';
import { IncidentWorkspace } from './incident-workspace';
import { isIncidentMissing } from './use-incident-mutation';

export function IncidentDetailPage() {
  const { incidentId } = useParams();
  const { search, state } = useLocation();
  const locationState: unknown = state;
  const listPath = incidentListPath(search);
  const reported = Boolean(
    locationState &&
    typeof locationState === 'object' &&
    'reported' in locationState &&
    locationState.reported === true,
  );
  return (
    <section className="min-w-0 space-y-5">
      <Link to={listPath} className={buttonClassName('secondary')}>
        <ArrowLeft aria-hidden="true" size={16} /> Back to incidents
      </Link>
      {objectIdSchema.safeParse(incidentId).success && incidentId ? (
        <IncidentDetailRead
          key={incidentId}
          id={incidentId}
          listPath={listPath}
          reported={reported}
        />
      ) : (
        <IncidentNotFound />
      )}
    </section>
  );
}

function IncidentDetailRead({
  id,
  listPath,
  reported,
}: {
  id: string;
  listPath: string;
  reported: boolean;
}) {
  const client = useSessionClient();
  const read = useCallback((signal: AbortSignal) => readIncident(client, id, signal), [client, id]);
  const { state, refresh } = useAsyncRead(read);
  if (state.status === 'ready') {
    return <IncidentWorkspace initial={state.data} listPath={listPath} reported={reported} />;
  }
  if (state.status === 'error' && isIncidentMissing(state.error)) return <IncidentNotFound />;
  return (
    <div className="space-y-4">
      <PageTitle name={state.status === 'error' ? 'Incident unavailable' : 'Loading incident'} />
      <PageHeader title="Incident details" />
      {state.status === 'error' ? (
        <ReadError
          error={state.error}
          fallback="Could not load the incident."
          retry={refresh}
          label="Retry incident"
        />
      ) : (
        <Notice kind="loading">Loading incident…</Notice>
      )}
    </div>
  );
}
