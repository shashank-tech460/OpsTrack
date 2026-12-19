import { healthSchema } from '@opstrack/contracts';
import { CircleCheck, CircleX, Database, LoaderCircle, RefreshCw, Server } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiGet } from './api/client';
import { Notice } from './components/notice';

const statusStyles = {
  pending: { label: 'Checking', icon: LoaderCircle, classes: 'bg-panel text-muted' },
  ready: { label: 'Operational', icon: CircleCheck, classes: 'bg-positive-wash text-positive' },
  failed: { label: 'Unavailable', icon: CircleX, classes: 'bg-negative-wash text-negative' },
};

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
  const { label, icon: StateIcon, classes } = statusStyles[state];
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
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${classes}`}
      >
        <StateIcon aria-hidden="true" size={14} />
        {label}
      </span>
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
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    let mounted = true;

    void Promise.allSettled([
      apiGet('/health/live', healthSchema, controller.signal),
      apiGet('/health/ready', healthSchema, controller.signal),
    ]).then(([api, database]) => {
      window.clearTimeout(timeout);
      if (mounted) {
        setResult({
          attempt,
          api: api.status === 'fulfilled' ? 'ready' : 'failed',
          database: database.status === 'fulfilled' ? 'ready' : 'failed',
        });
      }
    });

    return () => {
      mounted = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  return (
    <section aria-labelledby="status-heading">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="status-heading" className="text-4xl font-semibold tracking-tight sm:text-5xl">
            System status
          </h1>
          <p className="mt-3 text-base text-muted">
            Check the OpsTrack API and its database connection.
          </p>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={() => setAttempt((previous) => previous + 1)}
          className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-semibold hover:border-accent-strong disabled:cursor-wait disabled:opacity-60"
        >
          <RefreshCw aria-hidden="true" size={16} />
          Refresh status
        </button>
      </div>

      <ul
        aria-label="Service status"
        aria-busy={pending}
        aria-live="polite"
        className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface"
      >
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

      <div className="mt-5">
        {pending && <Notice kind="loading">Checking both services…</Notice>}
        {failed && (
          <Notice kind="error">
            A service could not be reached. Refresh the status to try again.
          </Notice>
        )}
      </div>
    </section>
  );
}
