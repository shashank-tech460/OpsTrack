import { dashboardWindowDays, incidentSeveritySchema } from '@opstrack/contracts';
import type { Dashboard } from '@opstrack/contracts';
import { CircleCheck, Clock, Siren } from 'lucide-react';
import { SeverityBadge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';

const decimal = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function DashboardSummary({ dashboard }: { dashboard: Dashboard }) {
  const { activeCount, resolvedCount, meanResolutionMinutes } = dashboard;
  const cards = [
    {
      label: 'Active incidents',
      value: activeCount.toLocaleString(),
      detail: 'Open and investigating',
      icon: Siren,
    },
    {
      label: 'Resolved in window',
      value: resolvedCount.toLocaleString(),
      detail: `Resolved and closed · ${dashboardWindowDays} UTC dates`,
      icon: CircleCheck,
    },
    {
      label: 'Mean resolution time',
      value: meanResolutionMinutes === null ? '—' : `${decimal.format(meanResolutionMinutes)} min`,
      detail:
        meanResolutionMinutes === null
          ? 'No resolutions in this window'
          : 'From original report to current resolution',
      icon: Clock,
    },
  ];

  return (
    <section aria-label="Incident summary">
      <dl className="grid min-w-0 gap-3 sm:grid-cols-3 sm:gap-5">
        {cards.map(({ label, value, detail, icon: Icon }) => (
          <Card className="min-w-0 p-4 sm:p-5" key={label}>
            <dt className="flex items-center gap-2 text-sm font-semibold text-muted">
              <Icon aria-hidden="true" size={17} className="shrink-0 text-accent-strong" />
              {label}
            </dt>
            <dd className="mt-2 wrap-anywhere text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
              {value}
            </dd>
            <dd className="mt-1 text-xs leading-5 text-muted">{detail}</dd>
          </Card>
        ))}
      </dl>
    </section>
  );
}

const severityColors = {
  SEV1: 'text-negative',
  SEV2: 'text-warning',
  SEV3: 'text-accent-strong',
  SEV4: 'text-muted',
};

export function ActiveSeverity({ dashboard }: { dashboard: Dashboard }) {
  return (
    <Card role="region" aria-labelledby="active-severity" className="min-w-0 p-4 sm:p-5">
      <h2 id="active-severity" className="text-lg font-semibold tracking-tight">
        Active incidents by severity
      </h2>
      <p className="mt-1 text-sm text-muted">Open and investigating incidents</p>
      <dl className="mt-4 divide-y divide-line">
        {incidentSeveritySchema.options.map((severity) => {
          const count = dashboard.activeBySeverity[severity];
          return (
            <div
              key={severity}
              className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 py-3"
            >
              <dt>
                <SeverityBadge severity={severity} />
              </dt>
              <dd className="flex min-w-0 items-center justify-end gap-3 text-sm font-semibold tabular-nums">
                <progress
                  aria-hidden="true"
                  value={count}
                  max={Math.max(1, dashboard.activeCount)}
                  className={`h-1.5 w-full min-w-0 appearance-none overflow-hidden rounded-full bg-panel [&::-moz-progress-bar]:bg-current [&::-webkit-progress-bar]:bg-panel [&::-webkit-progress-value]:bg-current ${severityColors[severity]}`}
                />
                <span className="min-w-7">{count.toLocaleString()}</span>
              </dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}
