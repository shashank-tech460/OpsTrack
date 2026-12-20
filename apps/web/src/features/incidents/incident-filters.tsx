import {
  incidentEnvironmentSchema,
  incidentListQuerySchema,
  incidentSeveritySchema,
  incidentSortSchema,
  incidentStatusSchema,
} from '@opstrack/contracts';
import type { IncidentListQuery, Service } from '@opstrack/contracts';
import { Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { SelectField } from '../../components/ui/native-fields';
import { TextField } from '../../components/ui/text-field';
import { ServiceOptions } from '../services/service-options';
import { incidentLabel, sortLabels } from './incident-query';
import type { IncidentFilter } from './incident-query';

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
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (search.current) search.current.value = searchText;
    setError(undefined);
  }, [searchText]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = search.current?.value.trim() ?? '';
    if (value && !incidentListQuerySchema.shape.q.safeParse(value).success) {
      setError('Enter a title prefix of 2 to 80 characters.');
      search.current?.focus();
      return;
    }
    setError(undefined);
    onChange('q', value);
  }

  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="incident-filters" className="text-sm font-semibold">
          Search and filters
        </h2>
        <Button
          variant="ghost"
          disabled={!filtered}
          onClick={() => {
            if (search.current) search.current.value = '';
            setError(undefined);
            onClear();
          }}
        >
          Clear filters
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,13rem)]">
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
            defaultValue={searchText}
            onBlur={(event) => {
              const value = event.currentTarget.value.trim();
              if (error && (!value || incidentListQuerySchema.shape.q.safeParse(value).success))
                setError(undefined);
            }}
            error={error}
          />
          <Button type="submit" variant="secondary" size="field" className="mt-7">
            <Search aria-hidden="true" size={16} />
            Search
          </Button>
        </form>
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
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-x-2 gap-y-4 min-[22.5rem]:grid-cols-[1.15fr_1fr] sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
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
    </Card>
  );
}
