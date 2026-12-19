import { ApiClientError } from '../../api/client';
import { Button } from './button';
import { Notice } from './notice';

export function ApiError({ error, fallback }: { error: unknown; fallback: string }) {
  const apiError = error instanceof ApiClientError ? error : null;
  return (
    <Notice kind="error">
      <p>{apiError?.message ?? fallback}</p>
      {apiError?.requestId && <p className="mt-1 text-xs">Request ID {apiError.requestId}</p>}
    </Notice>
  );
}

export function ReadError({
  error,
  fallback,
  retry,
  label = 'Try again',
}: {
  error: unknown;
  fallback: string;
  retry: () => void;
  label?: string;
}) {
  return (
    <div className="space-y-3">
      <ApiError error={error} fallback={fallback} />
      <Button variant="secondary" onClick={retry}>
        {label}
      </Button>
    </div>
  );
}
