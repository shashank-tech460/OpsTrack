import type { ComponentProps } from 'react';
import { Field, fieldAccessibility, fieldClassName } from './text-field';
import type { FieldProps } from './text-field';

export function SelectField({
  id,
  label,
  error,
  className = '',
  children,
  'aria-describedby': describedBy,
  ...props
}: ComponentProps<'select'> & FieldProps) {
  return (
    <Field id={id} label={label} error={error}>
      <select
        {...props}
        id={id}
        {...fieldAccessibility(id, error, describedBy)}
        className={`${fieldClassName} pr-7 ${className}`}
      >
        {children}
      </select>
    </Field>
  );
}

export function TextAreaField({
  id,
  label,
  error,
  className = '',
  'aria-describedby': describedBy,
  ...props
}: ComponentProps<'textarea'> & FieldProps) {
  return (
    <Field id={id} label={label} error={error}>
      <textarea
        {...props}
        id={id}
        {...fieldAccessibility(id, error, describedBy)}
        className={`${fieldClassName} resize-y py-2.5 ${className}`}
      />
    </Field>
  );
}
