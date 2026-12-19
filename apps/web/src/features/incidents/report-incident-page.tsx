import { incidentCreateBodySchema } from '@opstrack/contracts';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { isUncertainMutation } from '../../api/client';
import { useSessionClient } from '../../auth/auth-provider';
import { PageHeader } from '../../components/page-header';
import { ApiError, ReadError } from '../../components/ui/api-error';
import { Button, buttonClassName } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Notice } from '../../components/ui/notice';
import { incidentDetailPath, paths } from '../../routes/paths';
import { useServiceCatalog } from '../services/use-service-catalog';
import { createIncident } from './incident-api';
import { IncidentFields, incidentServerErrors, incidentValidationErrors } from './incident-fields';
import type { IncidentFieldErrors, IncidentFieldValues } from './incident-fields';
import { incidentListPath, supportedIncidentParams } from './incident-query';

const recentIncidents = `${paths.incidents}?sort=created_desc`;

export function ReportIncidentPage() {
  const client = useSessionClient();
  const navigate = useNavigate();
  const { search } = useLocation();
  const listSearch = supportedIncidentParams(search).toString();
  const catalog = useServiceCatalog();
  const services = catalog.state.status === 'ready' ? catalog.state.data : [];
  const form = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const mounted = useRef(false);
  const [values, setValues] = useState<IncidentFieldValues>({
    title: '',
    serviceId: '',
    environment: '',
    severity: '',
    description: '',
  });
  const [errors, setErrors] = useState<IncidentFieldErrors>({});
  const [failure, setFailure] = useState<{ error: unknown }>();
  const [pending, setPending] = useState(false);
  const uncertain = failure && isUncertainMutation(failure.error);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (Object.keys(errors).length) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')?.focus();
    }
  }, [errors, catalog.state.status]);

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
      setErrors(fields);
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
        <Link to={incidentListPath(search)} className={buttonClassName('secondary')}>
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
          Ask an administrator to add a service before reporting an incident.
        </Notice>
      )}
      <Card className="p-5 sm:p-6">
        <form ref={form} noValidate onSubmit={(event) => void submit(event)} className="space-y-5">
          {failure && <ApiError error={failure.error} fallback="Could not report the incident." />}
          {uncertain && (
            <Notice kind="info">
              <p>
                OpsTrack could not confirm the result. Check the incident list for this report
                before submitting again.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Link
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
            </Notice>
          )}
          <IncidentFields
            services={services}
            values={values}
            onChange={(field, value) => setValues((current) => ({ ...current, [field]: value }))}
            errors={errors}
            pending={pending}
          />
          <div className="flex justify-end border-t border-line pt-5">
            <Button type="submit" disabled={pending || Boolean(uncertain) || !services.length}>
              {pending ? 'Reporting…' : 'Submit incident'}
            </Button>
          </div>
        </form>
      </Card>
    </section>
  );
}
