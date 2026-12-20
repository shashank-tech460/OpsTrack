import type { Dashboard } from '@opstrack/contracts';
import { Component, lazy, Suspense } from 'react';
import type { ReactNode } from 'react';
import { Card } from '../../components/ui/card';
import { Notice } from '../../components/ui/notice';

const ResolutionChart = lazy(() => import('./resolution-chart'));
const chartDate = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });

class ChartErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (this.state.failed) {
      return (
        <div className="mt-3">
          <Notice kind="error">Chart unavailable. View daily counts below.</Notice>
        </div>
      );
    }
    return this.props.children;
  }
}

export function ResolutionTrend({ dashboard }: { dashboard: Dashboard }) {
  const rows = dashboard.resolvedByDay.map(({ date, count }) => {
    const utc = new Date(`${date}T00:00:00Z`);
    return { date, count, label: chartDate.format(utc), fullLabel: fullDate.format(utc) };
  });

  return (
    <Card role="region" aria-labelledby="resolutions-by-day" className="min-w-0 p-4 sm:p-5">
      <h2 id="resolutions-by-day" className="text-lg font-semibold tracking-tight">
        Resolutions by day
      </h2>
      <p className="mt-1 text-sm text-muted">
        {fullDate.formatRange(
          new Date(dashboard.windowStart),
          new Date(dashboard.windowEnd).getTime() - 1,
        )}{' '}
        · UTC
      </p>
      {dashboard.resolvedCount === 0 && (
        <p className="mt-2 text-sm text-muted">No resolutions in these seven UTC dates.</p>
      )}
      <ChartErrorBoundary>
        <div aria-hidden="true" className="mt-3 h-36 min-w-0 sm:h-44">
          <Suspense fallback={<div className="h-full rounded-lg bg-panel" />}>
            <ResolutionChart data={rows} />
          </Suspense>
        </div>
      </ChartErrorBoundary>
      <details className="mt-3 border-t border-line pt-1">
        <summary className="w-fit min-h-10 cursor-pointer content-center rounded-sm text-sm font-semibold text-accent-strong">
          View daily counts
        </summary>
        <table className="mt-2 w-full text-left text-sm">
          <caption className="sr-only">Daily resolution counts (UTC)</caption>
          <thead className="border-b border-line text-xs font-semibold text-muted">
            <tr>
              <th scope="col" className="py-2">
                UTC date
              </th>
              <th scope="col" className="py-2 text-right">
                Resolved incidents
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map(({ date, fullLabel, count }) => (
              <tr key={date}>
                <th scope="row" className="py-2 font-medium">
                  <time dateTime={date}>{fullLabel}</time>
                </th>
                <td className="py-2 text-right tabular-nums">{count.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  );
}
