import type { AuthContext, IncidentDetail, IncidentStatus } from '@opstrack/contracts';
import type { IncidentMutation } from './incident-api';

export const actionLabels = {
  edit: 'Edit incident',
  claim: 'Claim incident',
  release: 'Release assignment',
  investigate: 'Start investigation',
  resolve: 'Resolve incident',
  reopen: 'Reopen incident',
  close: 'Close incident',
  remove: 'Remove incident',
};

export type IncidentAction = keyof typeof actionLabels;
export type DialogAction = Exclude<IncidentAction, 'claim' | 'investigate'>;

const lifecycleActions: Record<IncidentStatus, readonly IncidentAction[]> = {
  open: ['investigate', 'resolve'],
  investigating: ['resolve'],
  resolved: ['reopen', 'close'],
  closed: [],
};

export function incidentActions(incident: IncidentDetail, user: AuthContext['user']) {
  const actions: IncidentAction[] = [];
  if (incident.status !== 'closed') {
    actions.push(...lifecycleActions[incident.status], 'edit');
    if (!incident.assignee) actions.push('claim');
    else if (user.role === 'admin' || incident.assignee.id === user.id) actions.push('release');
  }
  if (user.role === 'admin') actions.push('remove');
  return actions;
}

export const mutations = {
  claim: { kind: 'assignment', body: { action: 'claim' } },
  release: { kind: 'assignment', body: { action: 'release' } },
  investigate: { kind: 'transition', body: { to: 'investigating' } },
  reopen: { kind: 'transition', body: { to: 'investigating' } },
  close: { kind: 'transition', body: { to: 'closed' } },
  remove: { kind: 'remove' },
} satisfies Record<Exclude<IncidentAction, 'edit' | 'resolve'>, IncidentMutation>;

export const actionSuccess = {
  edit: 'Incident details saved.',
  claim: 'Incident assigned to you.',
  release: 'Assignment released.',
  investigate: 'Investigation started.',
  resolve: 'Incident resolved.',
  reopen: 'Incident reopened for investigation.',
  close: 'Incident closed.',
};
