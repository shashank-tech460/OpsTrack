import { useLayoutEffect } from 'react';
import type { ReactNode } from 'react';

// Only use screen names. Keep record data and filters out of browser history titles.
export function PageTitle({ name, children }: { name: string; children?: ReactNode }) {
  useLayoutEffect(() => {
    document.title = `${name} · OpsTrack`;
  }, [name]);

  return children;
}
