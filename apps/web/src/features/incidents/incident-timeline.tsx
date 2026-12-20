import { incidentTimelineLimit } from '@opstrack/contracts';
import type { IncidentDetail, IncidentEvent } from '@opstrack/contracts';
import { Card } from '../../components/ui/card';
import { DateTime } from '../../components/ui/date-time';
import { incidentFieldLabels } from './incident-fields';
import { ResolutionDetails } from './incident-overview';
import { incidentLabel } from './incident-query';

const eventLabels = {
  created: 'Incident reported',
  edited: 'Incident edited',
  assignment_changed: 'Assignment changed',
  status_changed: 'Status changed',
  soft_deleted: 'Incident removed',
};

function EventDetails({
  event,
  names,
}: {
  event: IncidentEvent;
  names: ReadonlyMap<string, string>;
}) {
  switch (event.type) {
    case 'edited':
      return (
        <p>
          Updated fields ·{' '}
          {event.detail.fields.map((field) => incidentFieldLabels[field]).join(', ')}
        </p>
      );
    case 'assignment_changed': {
      const assignee = (id: string | null) => (id ? (names.get(id) ?? `User ${id}`) : 'Unassigned');
      return (
        <p>
          From {assignee(event.detail.fromAssigneeId)} to {assignee(event.detail.toAssigneeId)}
        </p>
      );
    }
    case 'status_changed':
      return (
        <div className="space-y-2">
          {event.detail.resolution &&
            (event.detail.resolution.resolvedBy.id === event.actor.id &&
            event.detail.resolution.resolvedBy.displayName === event.actor.displayName &&
            event.detail.resolution.resolvedAt === event.at ? (
              <p className="wrap-anywhere whitespace-pre-wrap">{event.detail.resolution.notes}</p>
            ) : (
              <ResolutionDetails resolution={event.detail.resolution} />
            ))}
          {event.detail.previousResolution && (
            <div className="space-y-1">
              <p className="font-medium text-ink">Previous resolution</p>
              <ResolutionDetails resolution={event.detail.previousResolution} />
            </div>
          )}
        </div>
      );
    default:
      return null;
  }
}

export function IncidentTimeline({ incident }: { incident: IncidentDetail }) {
  const names = new Map<string, string>();
  for (const user of [
    incident.createdBy,
    incident.assignee,
    ...incident.timeline.map((event) => event.actor),
  ]) {
    if (user) names.set(user.id, user.displayName);
  }

  return (
    <Card className="p-4 sm:p-5">
      <section aria-labelledby="incident-activity">
        <h2 id="incident-activity" className="text-lg font-semibold">
          Activity timeline
        </h2>
        <p className="mt-1 text-sm text-muted">
          {incident.timelineTruncated
            ? `Showing the latest ${incidentTimelineLimit} events. Older events are no longer available.`
            : `OpsTrack retains up to ${incidentTimelineLimit} events per incident.`}
        </p>
        {incident.timeline.length ? (
          <ol className="mt-4 divide-y divide-line">
            {[...incident.timeline].reverse().map((event) => (
              <li key={event.version} className="grid gap-1 wrap-anywhere py-3 last:pb-0">
                <p className="text-sm font-semibold">
                  {event.type === 'status_changed' ? (
                    <>
                      <span className="sr-only">{eventLabels[event.type]}. </span>From{' '}
                      {incidentLabel(event.detail.from)} to {incidentLabel(event.detail.to)}
                    </>
                  ) : (
                    eventLabels[event.type]
                  )}
                </p>
                <p className="text-xs text-muted">
                  {event.actor.displayName} · <DateTime value={event.at} />
                </p>
                <div className="text-sm text-muted empty:hidden">
                  <EventDetails event={event} names={names} />
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-4 text-sm text-muted">No activity recorded.</p>
        )}
      </section>
    </Card>
  );
}
