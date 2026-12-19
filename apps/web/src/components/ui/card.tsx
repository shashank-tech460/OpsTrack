import type { ComponentProps } from 'react';

export function Card({ className = '', ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={`rounded-xl border border-line bg-surface shadow-[0_1px_2px_#172b4d08] ${className}`}
      {...props}
    />
  );
}
