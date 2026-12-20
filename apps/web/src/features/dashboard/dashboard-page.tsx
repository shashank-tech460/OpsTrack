import { RefreshCw } from 'lucide-react';
import { useCallback, useRef } from 'react';
import { useAuth, useSessionClient } from '../../auth/auth-provider';
import { PageHeader } from '../../components/page-header';
import { ReadError } from '../../components/ui/api-error';
import { Button } from '../../components/ui/button';
import { DateTime } from '../../components/ui/date-time';
import { useAsyncRead } from '../../hooks/use-async-read';
import { readDashboard, readRecentIncidents } from './dashboard-api';
import { ActiveSeverity, DashboardSummary } from './dashboard-summary';
import { RecentIncidents } from './recent-incidents';
import { ResolutionTrend } from './resolution-trend';

export function DashboardPage() {
  const { state } = useAuth();
  if (state.status !== 'active') return null;
  return <DashboardContent key={`${state.session.user.id}/${state.session.user.role}`} />;
}

function DashboardContent() {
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

  const dashboard = metrics.state.status === 'ready' ? metrics.state.data : metrics.previousData;
  const incidents = recent.state.status === 'ready' ? recent.state.data : recent.previousData;
  const pending = metrics.state.status === 'loading' || recent.state.status === 'loading';
  const refreshButton = useRef<HTMLButtonElement>(null);
  function retry(read: () => void) {
    refreshButton.current?.focus();
    read();
  }

  return (
    <section className="min-w-0 space-y-4">
      <PageHeader title="Dashboard">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p role="status" className="text-xs text-muted">
            {metrics.state.status === 'loading'
              ? 'Loading dashboard metrics…'
              : dashboard && (
                  <>
                    Metrics as of <DateTime value={dashboard.asOf} />
                  </>
                )}
          </p>
          <Button ref={refreshButton} variant="secondary" onClick={refresh}>
            <RefreshCw
              className={pending ? 'motion-safe:animate-spin' : undefined}
              aria-hidden="true"
              size={16}
            />{' '}
            Refresh dashboard
          </Button>
        </div>
      </PageHeader>

      {metrics.state.status !== 'error' && <DashboardSummary dashboard={dashboard} />}
      {metrics.state.status === 'error' && (
        <ReadError
          error={metrics.state.error}
          fallback="Could not load dashboard metrics."
          label="Retry metrics"
          retry={() => retry(metrics.refresh)}
        />
      )}
      {recent.state.status === 'loading' && !incidents && (
        <div className="rounded-xl border border-line bg-surface p-4 sm:p-5">
          <p role="status" className="text-sm text-muted">
            Loading recent incidents…
          </p>
          <div aria-hidden="true" className="mt-3 divide-y divide-line">
            {[1, 2, 3, 4, 5].map((row) => (
              <div key={row} className="flex h-20 items-center sm:h-14">
                <div className="h-3 w-2/3 rounded bg-panel" />
              </div>
            ))}
          </div>
        </div>
      )}
      {recent.state.status === 'error' && (
        <ReadError
          error={recent.state.error}
          fallback="Could not load recent incidents."
          label="Retry recent incidents"
          retry={() => retry(recent.refresh)}
        />
      )}
      {incidents && (
        <RecentIncidents incidents={incidents} refreshing={recent.state.status === 'loading'} />
      )}
      {dashboard && (
        <div className="grid min-w-0 items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          <ActiveSeverity dashboard={dashboard} />
          <ResolutionTrend dashboard={dashboard} />
        </div>
      )}
    </section>
  );
}
