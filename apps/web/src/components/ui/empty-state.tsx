import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card } from './card';

export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <Card className="grid min-h-60 place-items-center p-6 text-center sm:min-h-72 sm:p-10">
      <div className="max-w-md">
        <div className="mx-auto mb-4 grid size-12 place-items-center rounded-xl bg-accent-wash text-accent-strong">
          <Icon aria-hidden="true" size={22} />
        </div>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <p className="mt-1.5 text-sm leading-6 text-muted">{description}</p>
        {children && <div className="mt-5">{children}</div>}
      </div>
    </Card>
  );
}
