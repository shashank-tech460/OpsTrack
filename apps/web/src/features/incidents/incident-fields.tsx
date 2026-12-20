import {
  incidentCreateBodySchema,
  incidentEnvironmentSchema,
  incidentSeveritySchema,
} from '@opstrack/contracts';
import type { IncidentCreateBody, Service } from '@opstrack/contracts';
import { useId } from 'react';
import { ApiClientError } from '../../api/client';
import { SelectField, TextAreaField } from '../../components/ui/native-fields';
import { TextField } from '../../components/ui/text-field';
import { textLength } from '../../components/ui/text-length';
import { ServiceOptions } from '../services/service-options';
import { incidentLabel } from './incident-query';

export type IncidentField = keyof IncidentCreateBody;
export type IncidentFieldValues = Record<IncidentField, string>;
export type IncidentFieldErrors = Partial<IncidentFieldValues>;

export const incidentFieldLabels = {
  title: 'Incident title',
  serviceId: 'Affected service',
  environment: 'Environment',
  severity: 'Severity',
  description: 'Description',
} satisfies Record<IncidentField, string>;

const titleLength = textLength(incidentCreateBodySchema.shape.title);
const descriptionLength = textLength(incidentCreateBodySchema.shape.description);

const fieldMessages = {
  title: `Enter an incident title of ${titleLength.instruction}`,
  serviceId: 'Select an affected service.',
  environment: 'Select an environment.',
  severity: 'Select a severity.',
  description: `Enter a description of ${descriptionLength.instruction}`,
};

function isIncidentField(value: unknown): value is IncidentField {
  return typeof value === 'string' && Object.hasOwn(fieldMessages, value);
}

export function incidentValidationErrors(issues: readonly { path: readonly PropertyKey[] }[]) {
  const errors: IncidentFieldErrors = {};
  for (const { path } of issues) {
    if (isIncidentField(path[0])) errors[path[0]] = fieldMessages[path[0]];
  }
  return errors;
}

export function incidentServerErrors(error: unknown) {
  const errors: IncidentFieldErrors = {};
  if (error instanceof ApiClientError) {
    for (const [field, messages] of Object.entries(error.fields ?? {})) {
      if (isIncidentField(field) && messages[0]) errors[field] = messages[0];
    }
    if (error.code === 'INVALID_SERVICE') errors.serviceId = error.message;
  }
  return errors;
}

export function IncidentFields({
  services,
  values,
  onChange,
  errors,
  revalidate,
  pending,
}: {
  services: readonly Service[];
  values: IncidentFieldValues;
  onChange: (field: IncidentField, value: string) => void;
  errors: IncidentFieldErrors;
  revalidate: (field: IncidentField, value: string, valid: () => boolean) => void;
  pending: boolean;
}) {
  const id = useId();
  const { serviceId } = values;

  function check(field: IncidentField, value: string) {
    revalidate(
      field,
      value.trim(),
      () =>
        incidentCreateBodySchema.shape[field].safeParse(value).success &&
        (field !== 'serviceId' || services.some((service) => service.id === value)),
    );
  }

  function select(field: IncidentField, value: string) {
    onChange(field, value);
    check(field, value);
  }
  return (
    <div className="space-y-5">
      <p className="text-xs text-muted">All fields are required.</p>
      <TextField
        data-dialog-focus
        id={`${id}-title`}
        name="title"
        label={incidentFieldLabels.title}
        hint={titleLength.hint}
        value={values.title}
        onChange={(event) => onChange('title', event.currentTarget.value)}
        onBlur={(event) => check('title', event.currentTarget.value)}
        error={errors.title}
        required
        readOnly={pending}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          id={`${id}-service`}
          name="serviceId"
          label={incidentFieldLabels.serviceId}
          value={serviceId}
          selectedLabel={services.find((service) => service.id === serviceId)?.name}
          onChange={(event) => select('serviceId', event.currentTarget.value)}
          error={errors.serviceId}
          required
          disabled={pending || services.length === 0}
        >
          <option value="">Select a service</option>
          {serviceId && !services.some(({ id }) => id === serviceId) && (
            <option value={serviceId}>Previously selected service</option>
          )}
          <ServiceOptions services={services} />
        </SelectField>
        <SelectField
          id={`${id}-environment`}
          name="environment"
          label={incidentFieldLabels.environment}
          value={values.environment}
          onChange={(event) => select('environment', event.currentTarget.value)}
          error={errors.environment}
          required
          disabled={pending}
        >
          <option value="">Select an environment</option>
          {incidentEnvironmentSchema.options.map((environment) => (
            <option key={environment} value={environment}>
              {incidentLabel(environment)}
            </option>
          ))}
        </SelectField>
      </div>
      <SelectField
        id={`${id}-severity`}
        name="severity"
        label={incidentFieldLabels.severity}
        value={values.severity}
        onChange={(event) => select('severity', event.currentTarget.value)}
        error={errors.severity}
        required
        disabled={pending}
      >
        <option value="">Select a severity</option>
        {incidentSeveritySchema.options.map((severity) => (
          <option key={severity} value={severity}>
            {severity}
          </option>
        ))}
      </SelectField>
      <TextAreaField
        id={`${id}-description`}
        name="description"
        label={incidentFieldLabels.description}
        hint={descriptionLength.hint}
        value={values.description}
        onChange={(event) => onChange('description', event.currentTarget.value)}
        rows={6}
        onBlur={(event) => check('description', event.currentTarget.value)}
        error={errors.description}
        required
        readOnly={pending}
      />
    </div>
  );
}
