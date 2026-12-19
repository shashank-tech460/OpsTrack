import { incidentEditBodySchema } from '@opstrack/contracts';
import type { IncidentDetail, Service } from '@opstrack/contracts';
import { useEffect, useRef, useState } from 'react';
import { Notice } from '../../components/ui/notice';
import type { IncidentMutation } from './incident-api';
import { IncidentChangeFeedback } from './incident-change-feedback';
import { IncidentDialog } from './incident-dialog';
import {
  IncidentFields,
  incidentFieldLabels,
  incidentServerErrors,
  incidentValidationErrors,
} from './incident-fields';
import type { IncidentField, IncidentFieldErrors } from './incident-fields';
import { incidentLabel } from './incident-query';
import type { IncidentChangeState } from './use-incident-mutation';

export type ActionDialogProps = {
  incident: IncidentDetail;
  state: IncidentChangeState;
  allowed: boolean;
  onSubmit: (mutation: IncidentMutation) => Promise<{ error: unknown } | undefined>;
  onDismiss: () => void;
  refresh: () => void;
  acknowledge: () => void;
};

export function IncidentEditDialog({
  incident,
  state,
  allowed,
  onSubmit,
  onDismiss,
  refresh,
  acknowledge,
  services,
  refreshServices,
}: ActionDialogProps & { services: readonly Service[]; refreshServices: () => void }) {
  const [draft, setDraft] = useState<IncidentFieldErrors>({});
  const [errors, setErrors] = useState<IncidentFieldErrors>({});
  const [noChange, setNoChange] = useState(false);
  const fields = useRef<HTMLDivElement>(null);
  const pending = state.status === 'pending';
  const busy = pending || state.status === 'refreshing';
  const canSubmit = allowed && (state.status === 'idle' || state.status === 'failed');
  const changedFields = (Object.keys(draft) as IncidentField[]).filter(
    (field) => draft[field]?.trim() !== incident[field],
  );

  useEffect(() => {
    if (Object.keys(errors).length) {
      fields.current?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')?.focus();
    }
  }, [errors, services.length]);

  function change(field: IncidentField, value: string) {
    setNoChange(false);
    setDraft((previous) => {
      const next = { ...previous };
      if (value === incident[field]) delete next[field];
      else next[field] = value;
      return next;
    });
  }

  async function submit() {
    setErrors({});
    setNoChange(changedFields.length === 0);
    if (!changedFields.length) return;
    const input = incidentEditBodySchema.safeParse(
      Object.fromEntries(changedFields.map((field) => [field, draft[field]])),
    );
    if (!input.success) {
      setErrors(incidentValidationErrors(input.error.issues));
      return;
    }
    if (input.data.serviceId && !services.some(({ id }) => id === input.data.serviceId)) {
      setErrors({ serviceId: 'Select a service from the current catalog.' });
      return;
    }
    const result = await onSubmit({ kind: 'edit', body: input.data });
    if (result) {
      const serverErrors = incidentServerErrors(result.error);
      if (serverErrors.serviceId) refreshServices();
      setErrors(serverErrors);
    }
  }

  function currentValue(field: IncidentField) {
    if (field === 'serviceId')
      return services.find(({ id }) => id === incident.serviceId)?.name ?? incident.serviceId;
    if (field === 'environment') return incidentLabel(incident.environment);
    return incident[field];
  }

  return (
    <IncidentDialog
      title="Edit incident"
      dirty={Boolean(changedFields.length)}
      pending={pending}
      busy={busy}
      canSubmit={canSubmit}
      submitLabel="Save changes"
      pendingLabel="Saving changes…"
      onSubmit={() => void submit()}
      onDismiss={onDismiss}
    >
      <IncidentChangeFeedback
        state={state}
        incident={incident}
        refresh={refresh}
        acknowledge={() => {
          setDraft(Object.fromEntries(changedFields.map((field) => [field, draft[field]])));
          acknowledge();
        }}
      >
        {changedFields.length ? (
          <dl className="mt-2 space-y-2">
            {changedFields.map((field) => (
              <div key={field}>
                <dt className="font-semibold">
                  Current {incidentFieldLabels[field].toLowerCase()}
                </dt>
                <dd className="whitespace-pre-wrap">{currentValue(field)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-2">The current incident matches your draft.</p>
        )}
      </IncidentChangeFeedback>
      {!allowed && (
        <Notice kind="info">This incident is closed. You can review or copy your draft.</Notice>
      )}
      {noChange && <Notice kind="info">Change at least one field before saving.</Notice>}
      <div ref={fields}>
        <IncidentFields
          services={services}
          values={{ ...incident, ...draft }}
          onChange={change}
          errors={errors}
          pending={busy || !allowed || state.status === 'review'}
        />
      </div>
    </IncidentDialog>
  );
}
