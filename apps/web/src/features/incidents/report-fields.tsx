import { incidentEnvironmentSchema, incidentSeveritySchema } from '@opstrack/contracts';
import type { IncidentCreateBody, Service } from '@opstrack/contracts';
import { SelectField, TextAreaField } from '../../components/ui/native-fields';
import { TextField } from '../../components/ui/text-field';
import { ServiceOptions } from '../services/service-options';
import { incidentLabel } from './incident-query';

export type ReportErrors = Partial<Record<keyof IncidentCreateBody, string>>;

export function ReportFields({
  services,
  serviceId,
  onServiceChange,
  errors,
  pending,
}: {
  services: readonly Service[];
  serviceId: string;
  onServiceChange: (id: string) => void;
  errors: ReportErrors;
  pending: boolean;
}) {
  return (
    <div className="space-y-5">
      <TextField
        id="report-title"
        name="title"
        label="Incident title"
        error={errors.title}
        required
        readOnly={pending}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          id="report-service"
          name="serviceId"
          label="Affected service"
          value={serviceId}
          onChange={(event) => onServiceChange(event.currentTarget.value)}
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
          id="report-environment"
          name="environment"
          label="Environment"
          defaultValue=""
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
        id="report-severity"
        name="severity"
        label="Severity"
        defaultValue=""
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
        id="report-description"
        name="description"
        label="Description"
        rows={6}
        error={errors.description}
        required
        readOnly={pending}
      />
    </div>
  );
}
