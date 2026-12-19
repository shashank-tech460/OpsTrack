import { objectIdSchema } from '@opstrack/contracts';

export const paths = {
  login: '/login',
  dashboard: '/dashboard',
  incidents: '/incidents',
  reportIncident: '/incidents/new',
  incidentDetail: '/incidents/:incidentId',
  services: '/services',
  status: '/status',
} as const;

const protectedPaths = new Set<string>([
  '/',
  paths.dashboard,
  paths.incidents,
  paths.reportIncident,
  paths.services,
]);

export function incidentDetailPath(id: string) {
  return `${paths.incidents}/${id}`;
}

export function signInDestination(state: unknown): string {
  if (!state || typeof state !== 'object' || !('returnTo' in state)) return paths.dashboard;
  const target = state.returnTo;
  if (
    typeof target !== 'string' ||
    !target.startsWith('/') ||
    target.startsWith('//') ||
    !URL.canParse(target, window.location.origin)
  ) {
    return paths.dashboard;
  }
  const url = new URL(target, window.location.origin);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const detailId = /^\/incidents\/([^/]+)$/.exec(pathname)?.[1];
  return url.origin === window.location.origin &&
    (protectedPaths.has(pathname) || objectIdSchema.safeParse(detailId).success)
    ? url.pathname + url.search + url.hash
    : paths.dashboard;
}
