import type { IncidentDetail, Resolution } from '@opstrack/contracts';
import type { ReactNode } from 'react';
import { Card } from '../../components/ui/card';
import { DateTime } from '../../components/ui/date-time';
import { incidentLabel } from './incident-query';

function DetailItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className="mt-1 wrap-anywhere font-medium">{children}</dd>
    </div>
  );
}

export function ResolutionDetails({ resolution }: { resolution: Resolution }) {
  return (
    <div className="space-y-2">
      <p className="wrap-anywhere whitespace-pre-wrap">{resolution.notes}</p>
      <p className="wrap-anywhere text-xs text-muted">
        {resolution.resolvedBy.displayName} · <DateTime value={resolution.resolvedAt} />
      </p>
    </div>
  );
}

export function IncidentOverview({
  incident,
  service,
}: {
  incident: IncidentDetail;
  service: string;
}) {
  return (
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card className="space-y-5 p-5 sm:p-6">
        <section aria-labelledby="incident-description">
          <h2 id="incident-description" className="text-lg font-semibold">
            Description
          </h2>
          <p className="mt-2 wrap-anywhere whitespace-pre-wrap text-sm leading-6 text-muted">
            {incident.description}
          </p>
        </section>
        <section
          aria-labelledby="incident-resolution"
          className="space-y-3 border-t border-line pt-4 text-sm"
        >
          <h2 id="incident-resolution" className="text-lg font-semibold">
            Resolution
          </h2>
          {incident.resolution ? (
            <ResolutionDetails resolution={incident.resolution} />
          ) : (
            <p className="text-muted">No current resolution.</p>
          )}
          {incident.previousResolution && (
            <section
              aria-labelledby="previous-resolution"
              className="space-y-2 rounded-lg bg-panel p-3.5"
            >
              <h3 id="previous-resolution" className="font-semibold">
                Latest previous resolution
              </h3>
              <ResolutionDetails resolution={incident.previousResolution} />
            </section>
          )}
        </section>
      </Card>
      <Card className="p-5 sm:p-6">
        <h2 className="text-lg font-semibold">Incident details</h2>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 text-sm">
          <DetailItem label="Service">{service}</DetailItem>
          <DetailItem label="Environment">{incidentLabel(incident.environment)}</DetailItem>
          <DetailItem label="Reported by">{incident.createdBy.displayName}</DetailItem>
          <DetailItem label="Assignee">{incident.assignee?.displayName ?? 'Unassigned'}</DetailItem>
          <DetailItem label="Created">
            <DateTime value={incident.createdAt} />
          </DetailItem>
          <DetailItem label="Updated">
            <DateTime value={incident.updatedAt} />
          </DetailItem>
          {incident.closedAt && (
            <DetailItem label="Closed">
              <DateTime value={incident.closedAt} />
            </DetailItem>
          )}
        </dl>
      </Card>
    </div>
  );
}
