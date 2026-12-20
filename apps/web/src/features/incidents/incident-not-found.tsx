import { Siren } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { PageHeader } from '../../components/page-header';
import { EmptyState } from '../../components/ui/empty-state';
import { PageTitle } from '../../routes/page-title';

export function IncidentNotFound() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="space-y-4">
      <PageTitle name="Incident not found" />
      <PageHeader title="Incident not found" titleRef={heading} />
      <EmptyState
        icon={Siren}
        title="This incident is unavailable"
        description="The incident may have been removed. Return to incidents to browse available reports."
      />
    </div>
  );
}
