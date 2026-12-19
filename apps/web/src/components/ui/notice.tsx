import { CircleAlert, CircleCheck, Info, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';

const styles = {
  loading: { icon: LoaderCircle, classes: 'border-line bg-panel text-muted' },
  error: { icon: CircleAlert, classes: 'border-negative-line bg-negative-wash text-negative' },
  info: { icon: Info, classes: 'border-accent-line bg-accent-wash text-accent-strong' },
  success: { icon: CircleCheck, classes: 'border-positive-line bg-positive-wash text-positive' },
};

export function Notice({ kind, children }: { kind: keyof typeof styles; children: ReactNode }) {
  const { icon: Icon, classes } = styles[kind];
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm ${classes}`}
    >
      <Icon
        aria-hidden="true"
        size={17}
        className={`mt-0.5 shrink-0 ${kind === 'loading' ? 'motion-safe:animate-spin' : ''}`}
      />
      <div className="min-w-0 wrap-anywhere">{children}</div>
    </div>
  );
}
