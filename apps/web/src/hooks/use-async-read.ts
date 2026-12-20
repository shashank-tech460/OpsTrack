import { useEffect, useState } from 'react';

type Outcome<T> = { status: 'ready'; data: T } | { status: 'error'; error: unknown };
type Read<T> = (signal: AbortSignal) => Promise<T>;

export function useAsyncRead<T>(read: Read<T>) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ read: Read<T>; attempt: number; outcome: Outcome<T> }>();

  useEffect(() => {
    const controller = new AbortController();
    function finish(outcome: Outcome<T>) {
      if (!controller.signal.aborted) setResult({ read, attempt, outcome });
    }
    void read(controller.signal).then(
      (data) => finish({ status: 'ready', data }),
      (error: unknown) => finish({ status: 'error', error }),
    );
    return () => controller.abort();
  }, [read, attempt]);

  return {
    previousData:
      result?.read === read && result.attempt !== attempt && result.outcome.status === 'ready'
        ? result.outcome.data
        : undefined,
    state:
      result?.read === read && result.attempt === attempt
        ? result.outcome
        : { status: 'loading' as const },
    refresh: () => setAttempt((previous) => previous + 1),
  };
}
