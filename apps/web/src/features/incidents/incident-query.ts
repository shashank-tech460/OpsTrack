import { incidentListQuerySchema } from '@opstrack/contracts';
import { paths } from '../../routes/paths';

export type IncidentFilter = Exclude<keyof typeof incidentListQuerySchema.shape, 'page' | 'limit'>;

export function supportedIncidentParams(search: string) {
  const from = new URLSearchParams(search);
  const params = new URLSearchParams();
  for (const [key, schema] of Object.entries(incidentListQuerySchema.shape)) {
    const values = from.getAll(key);
    const value = values[0];
    if (values.length === 1 && value !== undefined && schema.safeParse(value).success) {
      params.set(key, value);
    }
  }
  return params;
}

export const sortLabels = {
  updated_desc: 'Recently updated',
  created_desc: 'Newest reported',
  created_asc: 'Oldest reported',
};

export function incidentListPath(search: string) {
  const query = supportedIncidentParams(search).toString();
  return query ? `${paths.incidents}?${query}` : paths.incidents;
}

export function incidentLabel(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
