import { useLayoutEffect, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { Field, fieldAccessibility, fieldClassName } from './text-field';
import type { FieldProps } from './text-field';

// Native selects render a single line. Echo only labels that need more room
// than the control has after padding and the native arrow.
function SelectedLabel({ label }: { label: string }) {
  const measure = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const text = measure.current;
    if (!text) return;
    const observer = new ResizeObserver(() => setClipped(text.scrollWidth > text.clientWidth));
    observer.observe(text);
    return () => observer.disconnect();
  }, [label]);

  return (
    <div aria-hidden="true" className="relative min-w-0">
      <span
        ref={measure}
        className="invisible absolute inset-x-0 block overflow-hidden px-3 pr-9 text-base whitespace-nowrap"
      >
        {label}
      </span>
      {clipped && <p className="mt-2 wrap-anywhere text-sm text-muted">{label}</p>}
    </div>
  );
}

export function SelectField({
  id,
  label,
  error,
  hint,
  className = '',
  children,
  selectedLabel,
  'aria-describedby': describedBy,
  ...props
}: ComponentProps<'select'> & FieldProps & { selectedLabel?: string | undefined }) {
  return (
    <Field id={id} label={label} error={error} hint={hint}>
      <div className="min-w-0">
        <select
          {...props}
          id={id}
          {...fieldAccessibility(id, error, describedBy, hint)}
          className={`${fieldClassName} text-ellipsis ${className}`}
        >
          {children}
        </select>
        {selectedLabel && <SelectedLabel label={selectedLabel} />}
      </div>
    </Field>
  );
}

export function TextAreaField({
  id,
  label,
  error,
  hint,
  className = '',
  'aria-describedby': describedBy,
  ...props
}: ComponentProps<'textarea'> & FieldProps) {
  return (
    <Field id={id} label={label} error={error} hint={hint}>
      <textarea
        {...props}
        id={id}
        {...fieldAccessibility(id, error, describedBy, hint)}
        className={`${fieldClassName} resize-y py-2.5 ${className}`}
      />
    </Field>
  );
}
