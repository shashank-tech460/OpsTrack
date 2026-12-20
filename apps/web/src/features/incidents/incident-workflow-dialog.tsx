import { resolutionSchema, transitionBodySchema } from '@opstrack/contracts';
import { useRef, useState } from 'react';
import { ApiClientError } from '../../api/client';
import { TextAreaField } from '../../components/ui/native-fields';
import { Notice } from '../../components/ui/notice';
import { textLength } from '../../components/ui/text-length';
import { useFieldErrors } from '../../hooks/use-field-errors';
import { actionLabels, mutations } from './incident-actions';
import type { DialogAction } from './incident-actions';
import { IncidentChangeFeedback } from './incident-change-feedback';
import { IncidentDialog } from './incident-dialog';
import type { ActionDialogProps } from './incident-edit-dialog';
import { ResolutionDetails } from './incident-overview';

const notesLength = textLength(resolutionSchema.shape.notes);

const descriptions = {
  release: 'Release this assignment and make the incident available to claim.',
  resolve: 'Record how the issue was resolved.',
  reopen:
    'Return this incident to Investigating. The current resolution will become the latest previous resolution.',
  close:
    'Close this incident. Closing prevents further edits, assignment changes, and lifecycle transitions.',
  remove:
    'Remove this incident from operational lists and detail views. The record is retained in storage.',
};

export function IncidentWorkflowDialog({
  action,
  incident,
  state,
  allowed,
  onSubmit,
  onDismiss,
  refresh,
  acknowledge,
}: ActionDialogProps & { action: Exclude<DialogAction, 'edit'> }) {
  const [notes, setNotes] = useState('');
  const notesField = useRef<HTMLTextAreaElement>(null);
  const { errors, setErrors, revalidate } = useFieldErrors<'notes'>(notesField);
  const pending = state.status === 'pending';
  const busy = pending || state.status === 'refreshing';
  const canSubmit = allowed && (state.status === 'idle' || state.status === 'failed');

  async function submit() {
    if (action !== 'resolve') {
      await onSubmit(mutations[action]);
      return;
    }
    const input = transitionBodySchema.safeParse({ to: 'resolved', notes });
    if (!input.success || input.data.to !== 'resolved') {
      setErrors({ notes: `Enter resolution notes of ${notesLength.instruction}` });
      return;
    }
    setErrors({});
    const result = await onSubmit({ kind: 'transition', body: input.data });
    if (result?.error instanceof ApiClientError) {
      const message = result.error.fields?.notes?.[0];
      if (message) setErrors({ notes: message }, { notes: input.data.notes });
    }
  }

  return (
    <IncidentDialog
      title={actionLabels[action]}
      dirty={Boolean(notes.trim())}
      pending={pending}
      busy={busy}
      canSubmit={canSubmit}
      submitLabel={actionLabels[action]}
      pendingLabel={action === 'remove' ? 'Removing incident…' : 'Applying change…'}
      destructive={action === 'remove'}
      onSubmit={() => void submit()}
      onDismiss={onDismiss}
    >
      <p className="wrap-anywhere text-sm font-semibold">{incident.title}</p>
      {action === 'remove' && (
        <p className="wrap-anywhere text-xs text-muted">Incident ID {incident.id}</p>
      )}
      <p className="text-sm text-muted">{descriptions[action]}</p>
      <IncidentChangeFeedback
        state={state}
        incident={incident}
        refresh={refresh}
        acknowledge={acknowledge}
      >
        {incident.resolution && (
          <div className="mt-2 space-y-1">
            <p className="font-semibold">Current resolution</p>
            <ResolutionDetails resolution={incident.resolution} />
          </div>
        )}
      </IncidentChangeFeedback>
      {!allowed && (
        <Notice kind="info">
          This action is unavailable for the current incident or your account.
        </Notice>
      )}
      {action === 'resolve' && (
        <TextAreaField
          ref={notesField}
          data-dialog-focus
          id="incident-resolution-notes"
          label="Resolution notes"
          hint={`Required · ${notesLength.hint}`}
          value={notes}
          onChange={(event) => setNotes(event.currentTarget.value)}
          onBlur={() =>
            revalidate(
              'notes',
              notes.trim(),
              () => transitionBodySchema.safeParse({ to: 'resolved', notes }).success,
            )
          }
          error={errors.notes}
          required
          rows={5}
          readOnly={busy || !allowed || state.status === 'review'}
        />
      )}
    </IncidentDialog>
  );
}
