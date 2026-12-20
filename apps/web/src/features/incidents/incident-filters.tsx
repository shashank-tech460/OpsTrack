import {
  incidentEnvironmentSchema,
  incidentListQuerySchema,
  incidentSeveritySchema,
  incidentSortSchema,
  incidentStatusSchema,
} from '@opstrack/contracts';
import type { IncidentListQuery, Service } from '@opstrack/contracts';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { SelectField } from '../../components/ui/native-fields';
import { TextField } from '../../components/ui/text-field';
import { textLength } from '../../components/ui/text-length';
import { ServiceOptions } from '../services/service-options';
import { incidentLabel, sortLabels } from './incident-query';
import type { IncidentFilter } from './incident-query';

const prefixSchema = incidentListQuerySchema.shape.q.unwrap();
const prefixLength = textLength(prefixSchema.out);

export function IncidentFilters({
  query,
  searchText,
  services,
  filtered,
  onChange,
  onClear,
}: {
  query: IncidentListQuery;
  searchText: string;
  services: readonly Service[];
  filtered: boolean;
  onChange: (key: IncidentFilter, value: string) => void;
  onClear: () => void;
}) {
  const search = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(false);
  const applied: [IncidentFilter, string, string | undefined][] = [
    ['q', 'Title starts with', searchText],
    ['status', 'Status', query.status && incidentLabel(query.status)],
    ['severity', 'Severity', query.severity],
    ['environment', 'Environment', query.environment && incidentLabel(query.environment)],
    [
      'serviceId',
      'Service',
      query.serviceId &&
        (services.find((service) => service.id === query.serviceId)?.name ?? 'Selected service'),
    ],
  ];
  const active = applied.filter(([, , value]) => value);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (search.current) search.current.value = searchText;
    setError(undefined);
  }, [searchText]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = search.current?.value.trim() ?? '';
    if (value && !prefixSchema.safeParse(value).success) {
      setError(`Enter a title prefix of ${prefixLength.instruction}`);
      search.current?.focus();
      return;
    }
    setError(undefined);
    onChange('q', value);
  }

  return (
    <Card className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,13rem)] sm:gap-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
        <h2 id="incident-filters" className="text-sm font-semibold">
          Search and filters
        </h2>
        <Button
          variant="ghost"
          disabled={!filtered}
          onClick={() => {
            if (search.current) search.current.value = '';
            search.current?.focus();
            setError(undefined);
            onClear();
          }}
        >
          Clear filters
        </Button>
      </div>
      <div className="grid gap-3 sm:contents">
        <form
          aria-label="Search incidents"
          onSubmit={submit}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2"
        >
          <TextField
            ref={search}
            id="incident-search"
            type="search"
            label="Title starts with"
            hint={prefixLength.hint}
            defaultValue={searchText}
            onBlur={(event) => {
              const value = event.currentTarget.value.trim();
              if (error && (!value || prefixSchema.safeParse(value).success)) setError(undefined);
            }}
            error={error}
          />
          <Button type="submit" variant="secondary" size="field" className="mt-7">
            <Search aria-hidden="true" size={16} />
            Search
          </Button>
        </form>
        <Button
          variant="secondary"
          aria-expanded={expanded}
          aria-controls="incident-options"
          className="sm:hidden"
          onClick={() => setExpanded((open) => !open)}
        >
          <SlidersHorizontal size={16} aria-hidden="true" /> Filters and sort
          {active.length > 0 ? ` (${active.length})` : ''}
        </Button>
      </div>
      <div id="incident-options" className={`${expanded ? 'grid' : 'hidden'} gap-4 sm:contents`}>
        <SelectField
          id="incident-sort"
          label="Sort by"
          value={query.sort}
          onChange={(event) => onChange('sort', event.currentTarget.value)}
        >
          {incidentSortSchema.options.map((sort) => (
            <option key={sort} value={sort}>
              {sortLabels[sort]}
            </option>
          ))}
        </SelectField>
        <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-x-2 gap-y-4 min-[22.5rem]:grid-cols-[1.15fr_1fr] sm:col-span-2 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
          <SelectField
            id="filter-status"
            label="Status"
            value={query.status ?? ''}
            onChange={(event) => onChange('status', event.currentTarget.value)}
          >
            <option value="">Any</option>
            {incidentStatusSchema.options.map((status) => (
              <option key={status} value={status}>
                {incidentLabel(status)}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="filter-severity"
            label="Severity"
            value={query.severity ?? ''}
            onChange={(event) => onChange('severity', event.currentTarget.value)}
          >
            <option value="">Any</option>
            {incidentSeveritySchema.options.map((severity) => (
              <option key={severity} value={severity}>
                {severity}
              </option>
            ))}
          </SelectField>
          <div className="col-span-2 min-w-0 min-[22.5rem]:col-span-1">
            <SelectField
              id="filter-environment"
              label="Environment"
              value={query.environment ?? ''}
              onChange={(event) => onChange('environment', event.currentTarget.value)}
            >
              <option value="">Any</option>
              {incidentEnvironmentSchema.options.map((environment) => (
                <option key={environment} value={environment}>
                  {incidentLabel(environment)}
                </option>
              ))}
            </SelectField>
          </div>
          <div className="col-span-2 min-w-0 min-[22.5rem]:col-span-1">
            <SelectField
              id="filter-service"
              selectedLabel={services.find((service) => service.id === query.serviceId)?.name}
              label="Service"
              value={query.serviceId ?? ''}
              onChange={(event) => onChange('serviceId', event.currentTarget.value)}
            >
              <option value="">Any</option>
              {query.serviceId && !services.some(({ id }) => id === query.serviceId) && (
                <option value={query.serviceId}>Selected service</option>
              )}
              <ServiceOptions services={services} />
            </SelectField>
          </div>
        </div>
      </div>
      {active.length > 0 && (
        <ul aria-label="Applied filters" className="flex flex-wrap gap-2 sm:col-span-2">
          {active.map(([key, label, value]) => (
            <li key={key} className="max-w-full">
              <Button
                variant="secondary"
                aria-label={`Remove ${label.toLowerCase()} ${value}`}
                onClick={() => {
                  search.current?.focus();
                  onChange(key, '');
                }}
                className="max-w-full text-left"
              >
                <span className="min-w-0 wrap-anywhere">
                  {label} · {value}
                </span>
                <X aria-hidden="true" size={14} className="shrink-0" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {query.sort !== 'updated_desc' && !expanded && (
        <p className="text-sm text-muted sm:hidden">
          Sorted by {sortLabels[query.sort].toLowerCase()}
        </p>
      )}
    </Card>
  );
}
