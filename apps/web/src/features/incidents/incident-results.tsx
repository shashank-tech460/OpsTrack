import { paginationLimits } from '@opstrack/contracts';
import type { IncidentSummary, PageMeta } from '@opstrack/contracts';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { MouseEvent } from 'react';
import { Link } from 'react-router';
import { SeverityBadge, StatusBadge } from '../../components/ui/badge';
import { Button, buttonClassName } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { DateTime } from '../../components/ui/date-time';
import { incidentDetailPath } from '../../routes/paths';
import { incidentLabel } from './incident-query';

function IncidentIdentity({
  incident,
  service,
  detailSearch,
}: {
  incident: IncidentSummary;
  service: string;
  detailSearch: string;
}) {
  return (
    <>
      <Link
        to={{ pathname: incidentDetailPath(incident.id), search: detailSearch }}
        className="inline-flex min-h-10 w-fit items-center wrap-anywhere rounded-sm font-semibold text-accent-strong underline-offset-4 hover:underline"
      >
        {incident.title}
      </Link>
      <span className="mt-1 block wrap-anywhere text-sm font-normal text-muted">{service}</span>
    </>
  );
}

export function IncidentResults({
  incidents,
  serviceNames,
  loadingCatalog,
  detailSearch,
}: {
  incidents: readonly IncidentSummary[];
  serviceNames: ReadonlyMap<string, string>;
  loadingCatalog: boolean;
  detailSearch: string;
}) {
  const serviceFallback = loadingCatalog ? 'Loading service…' : 'Service unavailable';
  return (
    <Card>
      <table className="records-table hidden xl:table">
        <caption className="sr-only">Incidents</caption>
        <thead>
          <tr>
            <th scope="col" className="w-[31%] px-5">
              Incident / service
            </th>
            <th scope="col" className="w-[10%] px-2">
              Severity
            </th>
            <th scope="col" className="w-[13%] px-2">
              Status
            </th>
            <th scope="col" className="w-[13%] px-2">
              Environment
            </th>
            <th scope="col" className="w-[14%] px-2">
              Assignee
            </th>
            <th scope="col" className="px-3">
              Updated
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {incidents.map((incident) => (
            <tr key={incident.id}>
              <th scope="row" className="px-5">
                <IncidentIdentity
                  incident={incident}
                  service={serviceNames.get(incident.serviceId) ?? serviceFallback}
                  detailSearch={detailSearch}
                />
              </th>
              <td className="px-2">
                <SeverityBadge severity={incident.severity} />
              </td>
              <td className="px-2">
                <StatusBadge status={incident.status} />
              </td>
              <td className="wrap-anywhere px-2 text-muted">
                {incidentLabel(incident.environment)}
              </td>
              <td className="wrap-anywhere px-2 text-muted">
                {incident.assignee?.displayName ?? 'Unassigned'}
              </td>
              <td className="px-3 text-xs text-muted">
                <DateTime value={incident.updatedAt} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul aria-label="Incidents" className="divide-y divide-line xl:hidden">
        {incidents.map((incident) => (
          <li key={incident.id} className="px-4 py-3 text-sm focus-within:bg-canvas sm:px-5">
            <IncidentIdentity
              incident={incident}
              service={serviceNames.get(incident.serviceId) ?? serviceFallback}
              detailSearch={detailSearch}
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <SeverityBadge severity={incident.severity} />
              <StatusBadge status={incident.status} />
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-xs text-muted sm:grid-cols-3">
              <div>
                <dt className="font-semibold text-ink">Environment</dt>
                <dd>{incidentLabel(incident.environment)}</dd>
              </div>
              <div className="wrap-anywhere">
                <dt className="font-semibold text-ink">Assignee</dt>
                <dd>{incident.assignee?.displayName ?? 'Unassigned'}</dd>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <dt className="font-semibold text-ink">Updated</dt>
                <dd>
                  <DateTime value={incident.updatedAt} />
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function resultRange(meta: PageMeta, count: number) {
  const first = (meta.page - 1) * meta.limit + 1;
  const range = count === 1 ? first : `${first}–${first + count - 1}`;
  const total = `${meta.total} ${meta.total === 1 ? 'incident' : 'incidents'}`;
  return count ? `${range} of ${total}` : meta.total ? `Page ${meta.page} · ${total}` : total;
}

export function IncidentPagination({
  meta,
  pageLink,
  onPageClick,
}: {
  meta: PageMeta;
  pageLink: (page: number) => string;
  onPageClick: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const lastPage = Math.min(meta.totalPages, paginationLimits.maxPage);
  return (
    <nav
      aria-label="Incident pagination"
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        {meta.page > 1 ? (
          <Link
            to={pageLink(meta.page - 1)}
            onClick={onPageClick}
            className={buttonClassName('secondary')}
          >
            <ChevronLeft aria-hidden="true" size={16} /> Previous
          </Link>
        ) : (
          <Button variant="secondary" disabled>
            <ChevronLeft aria-hidden="true" size={16} /> Previous
          </Button>
        )}
        {meta.page < lastPage ? (
          <Link
            to={pageLink(meta.page + 1)}
            onClick={onPageClick}
            className={buttonClassName('secondary')}
          >
            Next <ChevronRight aria-hidden="true" size={16} />
          </Link>
        ) : (
          <Button variant="secondary" disabled>
            Next <ChevronRight aria-hidden="true" size={16} />
          </Button>
        )}
      </div>
    </nav>
  );
}
