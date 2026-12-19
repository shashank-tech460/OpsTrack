import { RefreshCw } from 'lucide-react';
import { useCallback } from 'react';
import { useSessionClient } from '../../auth/auth-provider';
import { PageHeader } from '../../components/page-header';
import { ReadError } from '../../components/ui/api-error';
import { Button } from '../../components/ui/button';
import { DateTime } from '../../components/ui/date-time';
import { Notice } from '../../components/ui/notice';
import { useAsyncRead } from '../../hooks/use-async-read';
import { readDashboard, readRecentIncidents } from './dashboard-api';
import { ActiveSeverity, DashboardSummary } from './dashboard-summary';
import { RecentIncidents } from './recent-incidents';
import { ResolutionTrend } from './resolution-trend';

export function DashboardPage() {
  const client = useSessionClient();
  const metrics = useAsyncRead(
    useCallback((signal: AbortSignal) => readDashboard(client, signal), [client]),
  );
  const recent = useAsyncRead(
    useCallback((signal: AbortSignal) => readRecentIncidents(client, signal), [client]),
  );

  function refresh() {
    metrics.refresh();
    recent.refresh();
  }

  return (
    <section className="min-w-0 space-y-6">
      <PageHeader title="Dashboard" description="Incident workload and resolution activity.">
        <Button variant="secondary" onClick={refresh}>
          <RefreshCw aria-hidden="true" size={16} /> Refresh dashboard
        </Button>
      </PageHeader>

      {metrics.state.status === 'loading' && (
        <Notice kind="loading">Loading dashboard metrics…</Notice>
      )}
      {metrics.state.status === 'error' && (
        <ReadError
          error={metrics.state.error}
          fallback="Could not load dashboard metrics."
          label="Retry metrics"
          retry={metrics.refresh}
        />
      )}
      {metrics.state.status === 'ready' && (
        <>
          <p className="text-xs text-muted">
            Metrics as of <DateTime value={metrics.state.data.asOf} />
          </p>
          <DashboardSummary dashboard={metrics.state.data} />
          <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
            <ResolutionTrend dashboard={metrics.state.data} />
            <ActiveSeverity dashboard={metrics.state.data} />
          </div>
        </>
      )}

      {recent.state.status === 'loading' && (
        <Notice kind="loading">Loading recent incidents…</Notice>
      )}
      {recent.state.status === 'error' && (
        <ReadError
          error={recent.state.error}
          fallback="Could not load recent incidents."
          label="Retry recent incidents"
          retry={recent.refresh}
        />
      )}
      {recent.state.status === 'ready' && <RecentIncidents incidents={recent.state.data} />}
    </section>
  );
}
