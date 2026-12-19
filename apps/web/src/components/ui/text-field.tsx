import type { ComponentProps } from 'react';

export function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="text-sm text-negative">
      {children}
    </p>
  );
}

export function TextField({
  id,
  label,
  error,
  className = '',
  'aria-describedby': describedBy,
  ...props
}: ComponentProps<'input'> & { id: string; label: string; error?: string | undefined }) {
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <input
        {...props}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={[describedBy, errorId].filter(Boolean).join(' ') || undefined}
        className={`min-h-11 w-full min-w-0 rounded-lg border border-control bg-surface px-3 text-base placeholder:text-muted aria-invalid:border-negative ${className}`}
      />
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}
