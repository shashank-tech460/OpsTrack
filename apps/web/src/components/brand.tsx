import { Activity } from 'lucide-react';
import { Link } from 'react-router';
import { paths } from '../routes/paths';

export function Brand({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      to={paths.dashboard}
      onClick={onNavigate}
      className="inline-flex w-fit items-center gap-2.5 rounded-md text-lg font-bold tracking-tight"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent-strong text-white">
        <Activity aria-hidden="true" size={20} strokeWidth={2.25} />
      </span>
      OpsTrack
    </Link>
  );
}
