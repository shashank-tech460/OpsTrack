import type { ComponentProps, ReactNode } from 'react';

export type FieldProps = {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
};
export const fieldClassName =
  'min-h-11 w-full min-w-0 rounded-lg border border-control bg-surface px-3 text-base placeholder:text-muted enabled:hover:border-muted aria-invalid:border-negative aria-invalid:hover:border-negative disabled:cursor-not-allowed disabled:bg-panel disabled:text-muted motion-safe:transition-colors motion-safe:duration-150';

export function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="text-sm text-negative">
      {children}
    </p>
  );
}

export function fieldAccessibility(
  id: string,
  error?: string,
  describedBy?: string,
  hint?: string,
) {
  return {
    'aria-invalid': error ? true : undefined,
    'aria-describedby':
      [error && `${id}-error`, describedBy, hint && `${id}-hint`].filter(Boolean).join(' ') ||
      undefined,
  };
}

export function Field({ id, label, error, hint, children }: FieldProps & { children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-2">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

export function TextField({
  id,
  label,
  error,
  hint,
  className = '',
  'aria-describedby': describedBy,
  ...props
}: ComponentProps<'input'> & FieldProps) {
  return (
    <Field id={id} label={label} error={error} hint={hint}>
      <input
        {...props}
        id={id}
        {...fieldAccessibility(id, error, describedBy, hint)}
        className={`${fieldClassName} ${className}`}
      />
    </Field>
  );
}
