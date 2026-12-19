import { incidentCreateBodySchema } from '@opstrack/contracts';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { ApiClientError, isUncertainMutation } from '../../api/client';
import { useSessionClient } from '../../auth/auth-provider';
import { PageHeader } from '../../components/page-header';
import { ApiError, ReadError } from '../../components/ui/api-error';
import { Button, buttonClassName } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Notice } from '../../components/ui/notice';
import { paths } from '../../routes/paths';
import { useServiceCatalog } from '../services/use-service-catalog';
import { createIncident } from './incident-api';
import { ReportFields } from './report-fields';
import type { ReportErrors } from './report-fields';

const fieldMessages = {
  title: 'Enter an incident title of 3 to 120 characters.',
  serviceId: 'Select an affected service.',
  environment: 'Select an environment.',
  severity: 'Select a severity.',
  description: 'Enter a description of 1 to 4,000 characters.',
};
const recentIncidents = `${paths.incidents}?sort=created_desc`;

function isReportField(value: unknown): value is keyof typeof fieldMessages {
  return typeof value === 'string' && Object.hasOwn(fieldMessages, value);
}

export function ReportIncidentPage() {
  const client = useSessionClient();
  const navigate = useNavigate();
  const catalog = useServiceCatalog();
  const services = catalog.state.status === 'ready' ? catalog.state.data : [];
  const form = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const [serviceId, setServiceId] = useState('');
  const [errors, setErrors] = useState<ReportErrors>({});
  const [failure, setFailure] = useState<{ error: unknown }>();
  const [pending, setPending] = useState(false);
  const uncertain = failure && isUncertainMutation(failure.error);

  useEffect(() => {
    if (Object.keys(errors).length) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')?.focus();
    }
  }, [errors, catalog.state.status]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || uncertain || !services.length) return;
    setFailure(undefined);
    const input = incidentCreateBodySchema.safeParse(
      Object.fromEntries(new FormData(event.currentTarget)),
    );
    if (!input.success) {
      const next: ReportErrors = {};
      for (const { path } of input.error.issues) {
        if (isReportField(path[0])) next[path[0]] = fieldMessages[path[0]];
      }
      setErrors(next);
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
      void navigate(recentIncidents, { replace: true, state: { reported: incident.title } });
    } catch (error) {
      if (error instanceof ApiClientError) {
        const fields: ReportErrors = {};
        for (const [key, messages] of Object.entries(error.fields ?? {})) {
          if (isReportField(key) && messages[0]) fields[key] = messages[0];
        }
        if (error.code === 'INVALID_SERVICE') {
          fields.serviceId = error.message;
          catalog.refresh();
        }
        setErrors(fields);
      }
      setFailure({ error });
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <section className="max-w-3xl space-y-6">
      <PageHeader
        title="Report incident"
        description="Record the affected service, environment, and observed impact."
      >
        <Link to={paths.incidents} className={buttonClassName('secondary')}>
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
          <ReportFields
            services={services}
            serviceId={serviceId}
            onServiceChange={setServiceId}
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
