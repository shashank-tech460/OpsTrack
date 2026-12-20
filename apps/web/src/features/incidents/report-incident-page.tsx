import { incidentCreateBodySchema } from '@opstrack/contracts';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ApiClientError, isUncertainMutation } from '../../api/client';
import { useAuth, useSessionClient } from '../../auth/auth-provider';
import { PageHeader } from '../../components/page-header';
import { ApiError, ReadError } from '../../components/ui/api-error';
import { Button, buttonClassName } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Notice } from '../../components/ui/notice';
import { useFieldErrors } from '../../hooks/use-field-errors';
import { incidentDetailPath, paths } from '../../routes/paths';
import { useServiceCatalog } from '../services/use-service-catalog';
import { createIncident } from './incident-api';
import { IncidentFields, incidentServerErrors, incidentValidationErrors } from './incident-fields';
import type { IncidentField, IncidentFieldValues } from './incident-fields';
import { incidentListPath, supportedIncidentParams } from './incident-query';

const recentIncidents = `${paths.incidents}?sort=created_desc`;

export function ReportIncidentPage() {
  const { state: auth } = useAuth();
  const client = useSessionClient();
  const navigate = useNavigate();
  const { search } = useLocation();
  const listSearch = supportedIncidentParams(search).toString();
  const listPath = incidentListPath(search);
  const catalog = useServiceCatalog();
  const services = catalog.state.status === 'ready' ? catalog.state.data : [];
  const form = useRef<HTMLFormElement>(null);
  const backLink = useRef<HTMLAnchorElement>(null);
  const discardDialog = useRef<HTMLDialogElement>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const mounted = useRef(false);
  const [values, setValues] = useState<IncidentFieldValues>({
    title: '',
    serviceId: '',
    environment: '',
    severity: '',
    description: '',
  });
  const { errors, setErrors, revalidate } = useFieldErrors<IncidentField>(
    form,
    catalog.state.status !== 'loading',
  );
  const guidance = useRef<HTMLParagraphElement>(null);
  const recovery = useRef<HTMLAnchorElement>(null);
  const [failure, setFailure] = useState<{ error: unknown }>();
  const [pending, setPending] = useState(false);
  const uncertain = failure && isUncertainMutation(failure.error);
  const dirty = Object.values(values).some((value) => value.trim() !== '');
  const canManageServices = auth.status === 'active' && auth.session.user.role === 'admin';

  function goBack(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    if (submitting.current || dirty) event.preventDefault();
    if (submitting.current || !dirty) return;
    discardDialog.current?.showModal();
    keepEditing.current?.focus();
  }

  function continueEditing() {
    discardDialog.current?.close();
    backLink.current?.focus();
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!uncertain) return;
    recovery.current?.focus({ preventScroll: true });
    guidance.current?.scrollIntoView({ block: 'start' });
  }, [uncertain]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || uncertain || !services.length) return;
    setFailure(undefined);
    const input = incidentCreateBodySchema.safeParse(values);
    if (!input.success) {
      setErrors(incidentValidationErrors(input.error.issues));
      return;
    }
    if (!services.some(({ id }) => id === input.data.serviceId)) {
      setErrors({ serviceId: 'Select a service from the current catalog.' });
      return;
    }

    setErrors({});
    submitting.current = true;
    setPending(true);
    try {
      const incident = await createIncident(client, input.data);
      if (!mounted.current) return;
      void navigate(
        { pathname: incidentDetailPath(incident.id), search: listSearch || 'sort=created_desc' },
        { replace: true, state: { reported: true } },
      );
    } catch (error) {
      if (!mounted.current) return;
      const fields = incidentServerErrors(error);
      if (fields.serviceId) catalog.refresh();
      setErrors(fields, input.data);
      setFailure({ error });
    } finally {
      submitting.current = false;
      if (mounted.current) setPending(false);
    }
  }

  return (
    <section className="max-w-3xl space-y-6">
      <PageHeader
        title="Report incident"
        description="Record the affected service, environment, and observed impact."
      >
        <Link
          ref={backLink}
          to={listPath}
          className={buttonClassName('secondary')}
          aria-disabled={pending || undefined}
          onClick={goBack}
        >
          <ArrowLeft aria-hidden="true" size={16} /> Back to incidents
        </Link>
      </PageHeader>
      {catalog.state.status === 'loading' && (
        <Notice kind="loading">Loading service catalog…</Notice>
      )}
      {catalog.state.status === 'error' && (
        <ReadError
          error={catalog.state.error}
          fallback="Could not load the service catalog."
          retry={catalog.refresh}
          label="Retry services"
        />
      )}
      {catalog.state.status === 'ready' && catalog.state.data.length === 0 && (
        <Notice kind="info">
          <p>
            {canManageServices
              ? 'Add a service to the catalog before reporting an incident.'
              : 'Ask an administrator to add a service before reporting an incident.'}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {canManageServices && (
              <Link
                to={paths.services}
                target={dirty ? '_blank' : undefined}
                rel={dirty ? 'noopener' : undefined}
                className={buttonClassName('secondary')}
              >
                {dirty ? 'Manage services (opens in a new tab)' : 'Manage services'}
              </Link>
            )}
            <Button variant="secondary" onClick={catalog.refresh}>
              Refresh services
            </Button>
          </div>
        </Notice>
      )}
      <Card className="p-5 sm:p-6">
        <form ref={form} noValidate onSubmit={(event) => void submit(event)} className="space-y-5">
          {failure && !uncertain && (
            <ApiError error={failure.error} fallback="Could not report the incident." />
          )}
          {uncertain && (
            <Notice kind="info">
              <p ref={guidance} id="report-recovery" className="scroll-mt-4">
                OpsTrack could not confirm the result. Check the incident list before submitting
                again.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Link
                  ref={recovery}
                  aria-describedby="report-recovery"
                  to={recentIncidents}
                  target="_blank"
                  rel="noopener"
                  className={buttonClassName('secondary')}
                  aria-label="Check incident list (opens in a new tab)"
                >
                  Check incident list
                </Link>
                <Button variant="secondary" onClick={() => setFailure(undefined)}>
                  I checked. Enable submission
                </Button>
              </div>
              {failure.error instanceof ApiClientError && failure.error.requestId && (
                <p className="mt-2 text-xs">Request ID {failure.error.requestId}</p>
              )}
            </Notice>
          )}
          <IncidentFields
            services={services}
            values={values}
            onChange={(field, value) => setValues((current) => ({ ...current, [field]: value }))}
            errors={errors}
            revalidate={revalidate}
            pending={pending}
          />
          <div className="flex justify-end border-t border-line pt-5">
            <Button type="submit" disabled={pending || Boolean(uncertain) || !services.length}>
              {pending ? 'Reporting…' : 'Submit incident'}
            </Button>
          </div>
        </form>
      </Card>
      <dialog
        ref={discardDialog}
        aria-labelledby="discard-report-title"
        aria-describedby="discard-report-description"
        onCancel={(event) => {
          event.preventDefault();
          continueEditing();
        }}
        className="dialog-panel max-w-md"
      >
        <h2 id="discard-report-title" className="text-xl font-semibold tracking-tight">
          Discard incident report?
        </h2>
        <p id="discard-report-description" className="mt-4 text-sm text-muted">
          Your unsaved report will be lost.
        </p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button ref={keepEditing} variant="secondary" onClick={continueEditing}>
            Keep editing
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              discardDialog.current?.close();
              void navigate(listPath);
            }}
          >
            Discard changes
          </Button>
        </div>
      </dialog>
    </section>
  );
}
