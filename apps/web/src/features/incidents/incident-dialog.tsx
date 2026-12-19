import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '../../components/ui/button';

export function IncidentDialog({
  title,
  children,
  dirty = false,
  pending,
  busy,
  canSubmit,
  submitLabel,
  pendingLabel,
  destructive = false,
  onSubmit,
  onDismiss,
}: {
  title: string;
  children: ReactNode;
  dirty?: boolean;
  pending: boolean;
  busy: boolean;
  canSubmit: boolean;
  submitLabel: string;
  pendingLabel: string;
  destructive?: boolean;
  onSubmit: () => void;
  onDismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    if (confirmDiscard) {
      keep.current?.focus();
    } else if (
      !element.contains(document.activeElement) ||
      document.activeElement === keep.current
    ) {
      (
        element.querySelector<HTMLElement>('[data-dialog-focus]:not(:disabled)') ?? cancel.current
      )?.focus();
    }
  }, [canSubmit, confirmDiscard]);

  function dismiss() {
    dialog.current?.close();
    onDismiss();
  }

  function cancelOrConfirm() {
    if (busy) return;
    if (confirmDiscard) setConfirmDiscard(false);
    else if (dirty) setConfirmDiscard(true);
    else dismiss();
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="incident-dialog-title"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        cancelOrConfirm();
      }}
      onCancel={(event) => {
        event.preventDefault();
        cancelOrConfirm();
      }}
      className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-2xl overflow-y-auto rounded-xl border border-line bg-surface p-5 text-ink shadow-xl sm:p-6"
    >
      <h2 id="incident-dialog-title" className="text-xl font-semibold tracking-tight">
        {title}
      </h2>
      <form
        hidden={confirmDiscard}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit && !busy) onSubmit();
        }}
        className="mt-4 space-y-4"
      >
        {children}
        <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
          <Button ref={cancel} variant="secondary" disabled={busy} onClick={cancelOrConfirm}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={destructive ? 'danger' : 'primary'}
            disabled={busy || !canSubmit}
          >
            {pending ? pendingLabel : submitLabel}
          </Button>
        </div>
      </form>
      {confirmDiscard && (
        <div className="mt-4 space-y-4">
          <p className="text-sm text-muted">Discard your unsaved changes?</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button ref={keep} variant="secondary" onClick={() => setConfirmDiscard(false)}>
              Keep editing
            </Button>
            <Button variant="danger" onClick={dismiss}>
              Discard changes
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
