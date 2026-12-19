import { MapPinOff } from 'lucide-react';
import { Link } from 'react-router';
import { PageHeader } from '../../components/page-header';
import { buttonClassName } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import { paths } from '../../routes/paths';

export function NotFoundPage() {
  return (
    <section className="space-y-6">
      <PageHeader title="Page not found" />
      <EmptyState
        icon={MapPinOff}
        title="This address has no page in OpsTrack"
        description="Open the dashboard to return to your workspace."
      >
        <Link to={paths.dashboard} className={buttonClassName('secondary')}>
          Go to dashboard
        </Link>
      </EmptyState>
    </section>
  );
}
