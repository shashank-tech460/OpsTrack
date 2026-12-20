import type { AuthUser } from '@opstrack/contracts';
import { Blocks, LayoutDashboard, LogOut, Siren } from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { paths } from '../routes/paths';

const items = [
  { path: paths.dashboard, label: 'Dashboard', icon: LayoutDashboard },
  { path: paths.incidents, label: 'Incidents', icon: Siren },
  { path: paths.services, label: 'Services', icon: Blocks, adminOnly: true },
];

export function WorkspaceNavigation({
  user,
  header,
  signingOut,
  onNavigate,
  onLogout,
}: {
  user: AuthUser;
  header: ReactNode;
  signingOut: boolean;
  onNavigate?: () => void;
  onLogout: () => void;
}) {
  const initials = user.displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toLocaleUpperCase();

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex min-h-16 shrink-0 items-center justify-between gap-2 border-b border-line px-5">
        {header}
      </div>
      <nav
        aria-label="Workspace"
        className="flex-auto space-y-1 px-3 py-5 [@media(max-height:26rem)]:py-2"
      >
        {items
          .filter((item) => !item.adminOnly || user.role === 'admin')
          .map(({ path, label, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              end={path !== paths.incidents}
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm font-semibold focus-visible:outline-offset-0 ${isActive ? 'border-accent-line border-l-[4px] border-l-accent-strong pl-[9px] forced-colors:underline bg-accent-wash text-accent-strong' : 'border-transparent text-muted hover:bg-panel hover:text-ink'}`
              }
            >
              <Icon aria-hidden="true" size={18} />
              {label}
            </NavLink>
          ))}
      </nav>
      <div className="shrink-0 border-t border-line p-3">
        <div className="flex items-start gap-2.5 px-2 py-2">
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-panel text-xs font-bold text-accent-strong"
          >
            {initials}
          </span>
          <div className="min-w-0">
            <p className="wrap-anywhere text-sm font-semibold">{user.displayName}</p>
            <div className="mt-1">
              <Badge tone={user.role === 'admin' ? 'blue' : 'neutral'}>
                {user.role === 'admin' ? 'Administrator' : 'Member'}
              </Badge>
            </div>
          </div>
        </div>
        <Button
          variant="ghost"
          className="mt-2 w-full justify-start! px-2.5"
          disabled={signingOut}
          onClick={onLogout}
        >
          <LogOut aria-hidden="true" size={17} />
          {signingOut ? 'Signing out…' : 'Sign out'}
        </Button>
      </div>
    </div>
  );
}
