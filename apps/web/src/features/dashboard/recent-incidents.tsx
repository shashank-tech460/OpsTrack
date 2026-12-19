import type { IncidentSummary } from '@opstrack/contracts';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { SeverityBadge, StatusBadge } from '../../components/ui/badge';
import { buttonClassName } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { DateTime } from '../../components/ui/date-time';
import { incidentDetailPath, paths } from '../../routes/paths';

const newest = '?sort=created_desc';

export function RecentIncidents({ incidents }: { incidents: IncidentSummary[] }) {
  return (
    <Card role="region" aria-labelledby="recent-incidents" className="min-w-0 p-4 sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="recent-incidents" className="text-lg font-semibold tracking-tight">
          Recent incidents
        </h2>
        {incidents.length > 0 && (
          <Link to={paths.incidents + newest} className={buttonClassName('secondary')}>
            Browse incidents <ArrowRight aria-hidden="true" size={16} />
          </Link>
        )}
      </header>
      {incidents.length === 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted">No incidents have been reported.</p>
          <Link to={paths.reportIncident} className={buttonClassName('secondary')}>
            Report incident
          </Link>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {incidents.map((incident) => (
            <li
              key={incident.id}
              className="grid gap-2 py-3 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
            >
              <Link
                to={{ pathname: incidentDetailPath(incident.id), search: newest }}
                className="w-fit min-w-0 wrap-anywhere rounded-sm text-sm font-semibold text-accent-strong underline-offset-4 hover:underline"
              >
                {incident.title}
              </Link>
              <div className="flex flex-wrap items-center gap-2">
                <SeverityBadge severity={incident.severity} />
                <StatusBadge status={incident.status} />
                <span className="text-xs text-muted">
                  <DateTime value={incident.createdAt} />
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
