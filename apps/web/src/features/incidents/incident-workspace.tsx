import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useNavigate, useOutletContext } from 'react-router';
import { useAuth } from '../../auth/auth-provider';
import { PageHeader } from '../../components/page-header';
import { ReadError } from '../../components/ui/api-error';
import { SeverityBadge, StatusBadge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Notice } from '../../components/ui/notice';
import { PageTitle } from '../../routes/page-title';
import { useServiceCatalog } from '../services/use-service-catalog';
import { actionLabels, actionSuccess, incidentActions, mutations } from './incident-actions';
import type { DialogAction, IncidentAction } from './incident-actions';
import type { IncidentMutation, IncidentSnapshot } from './incident-api';
import { IncidentChangeFeedback } from './incident-change-feedback';
import { IncidentEditDialog } from './incident-edit-dialog';
import { IncidentNotFound } from './incident-not-found';
import { IncidentOverview } from './incident-overview';
import { IncidentTimeline } from './incident-timeline';
import { IncidentWorkflowDialog } from './incident-workflow-dialog';
import { useIncidentMutation } from './use-incident-mutation';

export function IncidentWorkspace({
  initial,
  listPath,
  reported,
}: {
  initial: IncidentSnapshot;
  listPath: string;
  reported: boolean;
}) {
  const navigate = useNavigate();
  const removalNotice = useOutletContext<RefObject<boolean>>();
  const { state: auth } = useAuth();
  const catalog = useServiceCatalog();
  const change = useIncidentMutation(initial);
  const { incident, state } = change;
  const actions = auth.status === 'active' ? incidentActions(incident, auth.session.user) : [];
  const services = catalog.state.status === 'ready' ? catalog.state.data : [];
  const service =
    services.find(({ id }) => id === incident.serviceId)?.name ??
    (catalog.state.status === 'loading' ? 'Loading service…' : 'Service unavailable');
  const [dialog, setDialog] = useState<DialogAction>();
  const [success, setSuccess] = useState(reported ? 'Incident reported.' : '');
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const blocked = state.status !== 'idle' && state.status !== 'failed';

  useEffect(() => heading.current?.focus(), []);

  function restoreFocus() {
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected && !trigger.current.disabled) trigger.current.focus();
      else if (!document.activeElement?.closest('[data-incident-recovery]'))
        heading.current?.focus();
    });
  }

  function dismiss() {
    setDialog(undefined);
    change.clearFailure();
    restoreFocus();
  }

  async function submit(action: IncidentAction, mutation: IncidentMutation) {
    if (!actions.includes(action)) return;
    setSuccess('');
    const outcome = await change.run(mutation);
    if (!outcome) return;
    if (outcome.status === 'failed') return { error: outcome.error };
    if (!outcome.saved) {
      removalNotice.current = true;
      void navigate(listPath, { replace: true });
    } else if (action !== 'remove') {
      setSuccess(actionSuccess[action]);
      setDialog(undefined);
      restoreFocus();
    }
  }

  function start(action: IncidentAction, button: HTMLButtonElement) {
    trigger.current = button;
    if (action === 'claim' || action === 'investigate') void submit(action, mutations[action]);
    else {
      change.clearFailure();
      setDialog(action);
    }
  }

  if (state.status === 'missing') return <IncidentNotFound />;

  const dialogProps = dialog && {
    incident,
    state,
    allowed: actions.includes(dialog),
    onDismiss: dismiss,
    refresh: () => void change.refresh(),
    acknowledge: change.acknowledgeReview,
    onSubmit: (mutation: IncidentMutation) => submit(dialog, mutation),
  };

  return (
    <div className="space-y-5">
      <PageTitle name="Incident details" />
      <PageHeader title={incident.title} titleRef={heading}>
        <div
          role="group"
          className="flex flex-wrap gap-2"
          aria-label="Incident status and severity"
        >
          <StatusBadge status={incident.status} />
          <SeverityBadge severity={incident.severity} />
        </div>
      </PageHeader>
      {success && <Notice kind="success">{success}</Notice>}
      {!dialog && (
        <div data-incident-recovery className="empty:hidden">
          <IncidentChangeFeedback
            state={state}
            incident={incident}
            refresh={() => void change.refresh()}
            acknowledge={() => {
              change.acknowledgeReview();
              restoreFocus();
            }}
          />
          {state.status === 'pending' && <Notice kind="loading">Applying change…</Notice>}
        </div>
      )}
      {incident.status === 'closed' && (
        <Notice kind="info">
          Closed incidents have a final status. Editing and assignment changes are unavailable.
        </Notice>
      )}
      {actions.length > 0 && (
        <div
          role="group"
          aria-label="Incident actions"
          className="flex flex-wrap gap-2 border-b border-line pb-5"
        >
          {actions.map((action, index) => (
            <Button
              key={action}
              variant={action === 'remove' ? 'danger' : index === 0 ? 'primary' : 'secondary'}
              disabled={blocked}
              onClick={(event) => start(action, event.currentTarget)}
            >
              {actionLabels[action]}
            </Button>
          ))}
        </div>
      )}
      {catalog.state.status === 'error' && (
        <ReadError
          error={catalog.state.error}
          fallback="Could not load service names."
          retry={catalog.refresh}
          label="Retry services"
        />
      )}
      <IncidentOverview incident={incident} service={service} />
      <IncidentTimeline incident={incident} />
      {dialogProps &&
        (dialog === 'edit' ? (
          <IncidentEditDialog
            {...dialogProps}
            services={services}
            refreshServices={catalog.refresh}
          />
        ) : (
          <IncidentWorkflowDialog {...dialogProps} action={dialog} />
        ))}
    </div>
  );
}
