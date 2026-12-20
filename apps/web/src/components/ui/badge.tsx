import type { IncidentSeverity, IncidentStatus } from '@opstrack/contracts';
import type { ReactNode } from 'react';

const tones = {
  neutral: 'bg-panel text-muted',
  blue: 'bg-accent-wash text-accent-strong',
  green: 'bg-positive-wash text-positive',
  amber: 'bg-warning-wash text-warning',
  red: 'bg-negative-wash text-negative',
};

export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: keyof typeof tones;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

const statuses = {
  open: { label: 'Open', tone: 'blue' },
  investigating: { label: 'Investigating', tone: 'amber' },
  resolved: { label: 'Resolved', tone: 'green' },
  closed: { label: 'Closed', tone: 'neutral' },
} satisfies Record<IncidentStatus, { label: string; tone: keyof typeof tones }>;

const severities = {
  SEV1: 'red',
  SEV2: 'amber',
  SEV3: 'blue',
  SEV4: 'neutral',
} satisfies Record<IncidentSeverity, keyof typeof tones>;

export function StatusBadge({ status }: { status: IncidentStatus }) {
  const { label, tone } = statuses[status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function severityToneClass(severity: IncidentSeverity) {
  return tones[severities[severity]];
}

export function SeverityBadge({ severity }: { severity: IncidentSeverity }) {
  return <Badge tone={severities[severity]}>{severity}</Badge>;
}
