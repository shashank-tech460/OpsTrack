import { ApiClientError } from '../../api/client';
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
