import { healthSchema } from '@opstrack/contracts';
import { CircleCheck, CircleX, Database, LoaderCircle, RefreshCw, Server } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiGet } from '../../api/client';
import { PageHeader } from '../../components/page-header';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Notice } from '../../components/ui/notice';

const statusStyles = {
  pending: { label: 'Checking', icon: LoaderCircle, tone: 'neutral' },
  ready: { label: 'Operational', icon: CircleCheck, tone: 'green' },
  failed: { label: 'Unavailable', icon: CircleX, tone: 'red' },
} as const;

type ServiceStatus = keyof typeof statusStyles;
type StatusResult = { attempt: number; api: ServiceStatus; database: ServiceStatus };

function StatusRow({
  title,
  description,
  icon: ServiceIcon,
  state,
}: {
  title: string;
  description: string;
  icon: LucideIcon;
  state: ServiceStatus;
}) {
  const { label, icon: StateIcon, tone } = statusStyles[state];
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-6">
      <div className="flex items-center gap-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-panel text-accent-strong">
          <ServiceIcon aria-hidden={true} size={19} />
        </span>
        <div>
          <p className="font-semibold">{title}</p>
          <p className="mt-0.5 text-sm text-muted">{description}</p>
        </div>
      </div>
      <Badge tone={tone}>
        <StateIcon aria-hidden="true" size={14} />
        {label}
      </Badge>
    </li>
  );
}

export function StatusPage() {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<StatusResult>();
  const current = result?.attempt === attempt ? result : undefined;
  const pending = current === undefined;
  const failed = current?.api === 'failed' || current?.database === 'failed';

  useEffect(() => {
    const controller = new AbortController();
    void Promise.allSettled([
      apiGet('/health/live', healthSchema, controller.signal),
      apiGet('/health/ready', healthSchema, controller.signal),
    ]).then(([api, database]) => {
      if (!controller.signal.aborted) {
        setResult({
          attempt,
          api: api.status === 'fulfilled' ? 'ready' : 'failed',
          database: database.status === 'fulfilled' ? 'ready' : 'failed',
        });
      }
    });

    return () => controller.abort();
  }, [attempt]);

  return (
    <section className="mx-auto w-full max-w-3xl space-y-6 px-5 py-10 sm:px-8 sm:py-16">
      <PageHeader
        title="System status"
        description="Check the OpsTrack API and its database connection."
      >
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => setAttempt((previous) => previous + 1)}
        >
          <RefreshCw aria-hidden="true" size={16} />
          Refresh status
        </Button>
      </PageHeader>

      <Card>
        <ul aria-label="Service status" aria-busy={pending} className="divide-y divide-line">
          <StatusRow
            title="API server"
            description="Express liveness"
            icon={Server}
            state={current?.api ?? 'pending'}
          />
          <StatusRow
            title="MongoDB"
            description="Database readiness"
            icon={Database}
            state={current?.database ?? 'pending'}
          />
        </ul>
      </Card>

      {pending && <Notice kind="loading">Checking both services…</Notice>}
      {failed && (
        <Notice kind="error">
          A service could not be reached. Refresh the status to try again.
        </Notice>
      )}
    </section>
  );
}
