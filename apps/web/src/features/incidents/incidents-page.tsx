import { incidentListQuerySchema } from '@opstrack/contracts';
import { Plus, Siren } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, RefObject } from 'react';
import { Link, useLocation, useOutletContext, useSearchParams } from 'react-router';
import { useSessionClient } from '../../auth/auth-provider';
import { PageHeader } from '../../components/page-header';
import { ReadError } from '../../components/ui/api-error';
import { buttonClassName } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import { Notice } from '../../components/ui/notice';
import { useAsyncRead } from '../../hooks/use-async-read';
import { paths } from '../../routes/paths';
import { useServiceCatalog } from '../services/use-service-catalog';
import { readIncidents } from './incident-api';
import { IncidentFilters } from './incident-filters';
import { supportedIncidentParams } from './incident-query';
import type { IncidentFilter } from './incident-query';
import { IncidentPagination, IncidentResults, resultRange } from './incident-results';

function RemovalNotice() {
  const pending = useOutletContext<RefObject<boolean>>();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!pending.current) return;
    pending.current = false;
    setVisible(true);
  }, [pending]);

  return visible && <Notice kind="success">Incident removed from operational lists.</Notice>;
}

export function IncidentsPage() {
  const client = useSessionClient();
  const { search, key } = useLocation();
  const results = useRef<HTMLHeadingElement>(null);
  const [, setSearchParams] = useSearchParams();
  const params = useMemo(() => supportedIncidentParams(search), [search]);
  const query = incidentListQuerySchema.parse(Object.fromEntries(params));
  const requestQuery = params.toString();
  const read = useCallback(
    (signal: AbortSignal) => readIncidents(client, requestQuery, signal),
    [client, requestQuery],
  );
  const { state, refresh } = useAsyncRead(read);
  const catalog = useServiceCatalog();
  const services = catalog.state.status === 'ready' ? catalog.state.data : [];
  const serviceNames = new Map(services.map(({ id, name }) => [id, name]));
  const hasFilters = Boolean(
    query.q || query.status || query.severity || query.environment || query.serviceId,
  );
  function changeFilter(key: IncidentFilter, value: string) {
    const next = new URLSearchParams(params);
    if (value && !(key === 'sort' && value === 'updated_desc')) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    if (next.toString() !== requestQuery) setSearchParams(next);
  }

  function clear() {
    const next = new URLSearchParams();
    const limit = params.get('limit');
    if (limit) next.set('limit', limit);
    setSearchParams(next);
  }

  function pageLink(page: number) {
    const next = new URLSearchParams(params);
    if (page === 1) next.delete('page');
    else next.set('page', String(page));
    const suffix = next.toString();
    return suffix ? `?${suffix}` : paths.incidents;
  }

  function focusResults(event: MouseEvent<HTMLAnchorElement>) {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      results.current?.focus({ preventScroll: true });
      results.current?.scrollIntoView({ block: 'start' });
    }
  }

  return (
    <section className="space-y-4">
      <PageHeader title="Incidents">
        <Link
          to={{ pathname: paths.reportIncident, search: requestQuery }}
          className={buttonClassName()}
        >
          <Plus aria-hidden="true" size={17} /> Report incident
        </Link>
      </PageHeader>
      <RemovalNotice key={key} />
      <IncidentFilters
        query={query}
        searchText={params.get('q') ?? ''}
        services={services}
        filtered={hasFilters || query.sort !== 'updated_desc' || query.page > 1}
        onChange={changeFilter}
        onClear={clear}
      />
      {catalog.state.status === 'error' && (
        <ReadError
          error={catalog.state.error}
          fallback="Could not load service names."
          retry={catalog.refresh}
          label="Retry services"
        />
      )}
      <section aria-label="Incident results" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-1">
          <h2 ref={results} tabIndex={-1} className="scroll-mt-3 text-lg font-semibold">
            Incident results
          </h2>
          <p role="status" className="text-sm tabular-nums text-muted">
            {state.status === 'ready'
              ? resultRange(state.data.meta, state.data.data.length)
              : state.status === 'loading'
                ? 'Loading incidents…'
                : ''}
          </p>
        </div>
        {state.status === 'loading' && (
          <div
            aria-hidden="true"
            className="space-y-3 rounded-xl border border-line bg-surface p-4"
          >
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-5 w-2/3 rounded bg-panel" />
            ))}
          </div>
        )}
        {state.status === 'error' && (
          <ReadError
            error={state.error}
            fallback="Could not load incidents."
            retry={refresh}
            label="Retry incidents"
          />
        )}
        {state.status === 'ready' && (
          <>
            {state.data.data.length ? (
              <IncidentResults
                incidents={state.data.data}
                serviceNames={serviceNames}
                loadingCatalog={catalog.state.status === 'loading'}
                detailSearch={requestQuery}
              />
            ) : state.data.meta.page > 1 && state.data.meta.total > 0 ? (
              <EmptyState
                icon={Siren}
                title="No incidents on this page"
                description="The available pages may have changed."
              >
                <Link
                  to={pageLink(1)}
                  onClick={focusResults}
                  className={buttonClassName('secondary')}
                >
                  Go to first page
                </Link>
              </EmptyState>
            ) : (
              <EmptyState
                icon={Siren}
                title={hasFilters ? 'No matching incidents' : 'No incidents yet'}
                description={
                  hasFilters
                    ? 'Clear the filters or try a different title prefix.'
                    : 'Report an incident to start tracking it.'
                }
              >
                {!hasFilters && (
                  <Link to={paths.reportIncident} className={buttonClassName('secondary')}>
                    Report an incident
                  </Link>
                )}
              </EmptyState>
            )}
            {(state.data.meta.total > 0 || state.data.meta.page > 1) && (
              <IncidentPagination
                meta={state.data.meta}
                pageLink={pageLink}
                onPageClick={focusResults}
              />
            )}
          </>
        )}
      </section>
    </section>
  );
}
