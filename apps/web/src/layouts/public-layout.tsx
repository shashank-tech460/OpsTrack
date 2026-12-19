import { ArrowRight } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router';
import { Brand } from '../components/brand';
import { paths } from '../routes/paths';

export function PublicLayout() {
  const statusPage = useLocation().pathname === paths.status;
  return (
    <div className="flex min-h-dvh flex-col">
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-3 px-5 sm:px-8">
          <Brand />
          <Link
            to={statusPage ? paths.dashboard : paths.status}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-muted hover:text-accent-strong"
          >
            {statusPage ? 'Workspace' : 'System status'}
            <ArrowRight aria-hidden="true" size={15} />
          </Link>
        </div>
      </header>
      <main id="content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col">
        <Outlet />
      </main>
    </div>
  );
}
