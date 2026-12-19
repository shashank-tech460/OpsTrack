import type { ReactNode } from 'react';

const styles = {
  loading: 'border-line bg-panel text-muted',
  error: 'border-negative-line bg-negative-wash text-negative',
  empty: 'border-line bg-panel text-muted',
};

export function Notice({ kind, children }: { kind: keyof typeof styles; children: ReactNode }) {
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={`rounded-lg border px-4 py-3 text-sm ${styles[kind]}`}
    >
      {children}
    </div>
  );
}
