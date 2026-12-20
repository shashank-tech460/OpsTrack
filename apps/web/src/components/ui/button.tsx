import type { ComponentProps, ReactNode } from 'react';

const sizes = {
  default: 'min-h-10 px-3.5',
  field: 'min-h-11 px-3.5',
  icon: 'size-11 shrink-0',
};

const variants = {
  primary:
    'border-transparent bg-accent-strong text-white interactive:hover:bg-accent-hover interactive:active:bg-ink',
  secondary:
    'border-control bg-surface text-ink interactive:hover:bg-panel interactive:active:bg-accent-wash',
  ghost:
    'border-transparent text-muted interactive:hover:bg-panel interactive:hover:text-ink interactive:active:bg-accent-wash',
  danger:
    'border-transparent bg-negative text-white interactive:hover:bg-negative/90 interactive:active:bg-negative',
};

export function buttonClassName(
  variant: keyof typeof variants = 'primary',
  className = '',
  size: keyof typeof sizes = 'default',
) {
  return `inline-flex items-center justify-center gap-2 rounded-lg border text-sm font-semibold motion-safe:transition-colors motion-safe:duration-150 disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 ${sizes[size]} ${variants[variant]} ${className}`;
}

export function Button({
  variant,
  size,
  className,
  type = 'button',
  children,
  ...props
}: ComponentProps<'button'> & {
  size?: keyof typeof sizes;
  variant?: keyof typeof variants;
  children: ReactNode;
}) {
  return (
    <button type={type} className={buttonClassName(variant, className, size)} {...props}>
      {children}
    </button>
  );
}
