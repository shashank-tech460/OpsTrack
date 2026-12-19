import type { ComponentProps, ReactNode } from 'react';

const variants = {
  primary: 'border-transparent bg-accent-strong text-white hover:bg-accent-hover',
  secondary: 'border-control bg-surface text-ink hover:bg-panel',
  ghost: 'border-transparent text-muted hover:bg-panel hover:text-ink',
  danger: 'border-transparent bg-negative text-white hover:bg-negative/90',
};

export function buttonClassName(variant: keyof typeof variants = 'primary', className = '') {
  return `inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border px-3.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${variants[variant]} ${className}`;
}

export function Button({
  variant,
  className,
  type = 'button',
  children,
  ...props
}: ComponentProps<'button'> & {
  variant?: keyof typeof variants;
  children: ReactNode;
}) {
  return (
    <button type={type} className={buttonClassName(variant, className)} {...props}>
      {children}
    </button>
  );
}
