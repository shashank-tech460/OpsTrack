import { useCallback } from 'react';
import { useSessionClient } from '../../auth/auth-provider';
import { useAsyncRead } from '../../hooks/use-async-read';
import { readCatalog } from './service-api';

export function useServiceCatalog() {
  const client = useSessionClient();
  const read = useCallback((signal: AbortSignal) => readCatalog(client, signal), [client]);
  return useAsyncRead(read);
}
