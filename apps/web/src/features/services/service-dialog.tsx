import { serviceNameBodySchema } from '@opstrack/contracts';
import type { Service } from '@opstrack/contracts';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiClientError, isUncertainMutation } from '../../api/client';
import { useSessionClient } from '../../auth/auth-provider';
import { ApiError } from '../../components/ui/api-error';
import { Button } from '../../components/ui/button';
import { Notice } from '../../components/ui/notice';
import { TextField } from '../../components/ui/text-field';
import { saveService } from './service-api';

export function ServiceDialog({
  service,
  onClose,
  onSaved,
}: {
  service: Service | null;
  onClose: (refresh: boolean) => void;
  onSaved: (service: Service) => void;
}) {
  const client = useSessionClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [fieldError, setFieldError] = useState<string>();
  const [failure, setFailure] = useState<{ error: unknown }>();
  const uncertain = failure && isUncertainMutation(failure.error);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    input.current?.focus();
  }, []);

  useEffect(() => {
    if (fieldError) input.current?.focus();
  }, [fieldError]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || uncertain) return;
    setFieldError(undefined);
    setFailure(undefined);
    const result = serviceNameBodySchema.safeParse({
      name: new FormData(event.currentTarget).get('name'),
    });
    if (!result.success) {
      setFieldError('Enter a service name of 1 to 80 characters.');
      input.current?.focus();
      return;
    }

    submitting.current = true;
    setPending(true);
    try {
      const saved = await saveService(client, result.data, service?.id);
      dialog.current?.close();
      onSaved(saved);
    } catch (error) {
      if (error instanceof ApiClientError && error.code === 'SERVICE_NAME_EXISTS') {
        setFieldError(error.message);
      } else {
        const nameError = error instanceof ApiClientError ? error.fields?.name?.[0] : undefined;
        setFieldError(nameError);
        setFailure({ error });
      }
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="service-dialog-title"
      onClose={() => onClose(Boolean(uncertain))}
      onCancel={(event) => {
        if (submitting.current) event.preventDefault();
      }}
      className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-xl border border-line bg-surface p-5 text-ink shadow-xl sm:p-6"
    >
      <h2 id="service-dialog-title" className="text-xl font-semibold tracking-tight">
        {service ? 'Rename service' : 'Create service'}
      </h2>
      <form noValidate onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
        {failure && <ApiError error={failure.error} fallback="Could not save the service." />}
        {uncertain && (
          <Notice kind="info">
            The service may have been saved. Close this dialog to refresh the catalog and verify the
            result.
          </Notice>
        )}
        <TextField
          ref={input}
          id="service-name"
          name="name"
          label="Service name"
          defaultValue={service?.name ?? ''}
          error={fieldError}
          required
          readOnly={pending}
        />
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="secondary" disabled={pending} onClick={() => dialog.current?.close()}>
            {uncertain ? 'Close and refresh' : 'Cancel'}
          </Button>
          <Button type="submit" disabled={pending || Boolean(uncertain)}>
            {pending ? 'Saving…' : service ? 'Save name' : 'Create service'}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
