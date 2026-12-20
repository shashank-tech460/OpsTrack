import { dashboardWindowDays, incidentSeveritySchema } from '@opstrack/contracts';
import type { Dashboard } from '@opstrack/contracts';
import { severityToneClass, SeverityBadge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';

const decimal = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function DashboardSummary({ dashboard }: { dashboard: Dashboard | undefined }) {
  const cards = [
    {
      label: 'Active incidents',
      value: dashboard?.activeCount.toLocaleString(),
      detail: 'Open and investigating',
    },
    {
      label: 'Resolved in window',
      value: dashboard?.resolvedCount.toLocaleString(),
      detail: `Resolved and closed · ${dashboardWindowDays} UTC dates`,
    },
    {
      label: 'Mean resolution time',
      value:
        dashboard?.meanResolutionMinutes == null
          ? '—'
          : `${decimal.format(dashboard.meanResolutionMinutes)} min`,
      detail:
        dashboard?.meanResolutionMinutes === null
          ? 'No resolutions in this window'
          : 'Report to current resolution · 7 UTC dates',
    },
  ];

  return (
    <section aria-label="Incident summary">
      <dl className="grid min-w-0 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {cards.map(({ label, value, detail }) => (
          <div
            className="grid min-w-0 grid-cols-[1fr_auto] items-baseline gap-x-2 px-4 py-2.5 sm:block sm:py-3"
            key={label}
          >
            <dt className="flex items-center gap-2 text-sm font-semibold text-muted">{label}</dt>
            <dd className="min-w-0 wrap-anywhere text-xl sm:mt-1 font-semibold tracking-tight tabular-nums sm:text-3xl">
              {dashboard ? (
                value
              ) : (
                <span aria-hidden="true" className="inline-block h-4 w-12 rounded bg-panel" />
              )}
            </dd>
            <dd className="col-span-2 text-xs leading-5 text-muted">{detail}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function ActiveSeverity({ dashboard }: { dashboard: Dashboard }) {
  return (
    <Card role="region" aria-labelledby="active-severity" className="min-w-0 p-4 sm:p-5">
      <h2 id="active-severity" className="text-lg font-semibold tracking-tight">
        Active incidents by severity
      </h2>
      <p className="mt-1 text-sm text-muted">Open and investigating incidents</p>
      <dl className="mt-2 divide-y divide-line">
        {incidentSeveritySchema.options.map((severity) => {
          const count = dashboard.activeBySeverity[severity];
          return (
            <div
              key={severity}
              className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 py-2"
            >
              <dt>
                <SeverityBadge severity={severity} />
              </dt>
              <dd className="flex min-w-0 items-center justify-end gap-3 text-sm font-semibold tabular-nums">
                <progress
                  aria-hidden="true"
                  value={count}
                  max={Math.max(1, dashboard.activeCount)}
                  className={`h-1.5 w-full min-w-0 appearance-none overflow-hidden rounded-full bg-panel [&::-moz-progress-bar]:bg-current [&::-webkit-progress-bar]:bg-panel [&::-webkit-progress-value]:bg-current ${severityToneClass(severity)}`}
                />
                <span className="min-w-7 text-right">{count.toLocaleString()}</span>
              </dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}
