import { Menu, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router';
import { useAuth } from '../auth/auth-provider';
import { Brand } from '../components/brand';
import { ApiError } from '../components/ui/api-error';
import { Button } from '../components/ui/button';
import { useRouteFocus } from '../hooks/use-route-focus';
import { WorkspaceNavigation } from './workspace-navigation';

export function WorkspaceLayout() {
  const { state, logout } = useAuth();
  const main = useRouteFocus();
  const menu = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 64rem)');
    function closeOnDesktop() {
      if (desktop.matches && menu.current?.open) {
        menu.current.close();
        main.current?.querySelector('h1')?.focus({ preventScroll: true });
      }
    }
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [main]);

  if (state.status !== 'active') return null;
  const { user } = state.session;

  function openMenu() {
    menu.current?.showModal();
    menu.current?.scrollTo(0, 0);
    closeButton.current?.focus();
    setMenuOpen(true);
  }

  function closeMenu() {
    menu.current?.close();
  }

  async function handleLogout() {
    if (signingOut) return;
    closeMenu();
    setSigningOut(true);
    setFailure(null);
    try {
      await logout();
    } catch (error) {
      setFailure({ error });
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh overflow-y-auto border-r border-line bg-surface lg:block">
        <WorkspaceNavigation
          user={user}
          header={<Brand />}
          signingOut={signingOut}
          onLogout={() => void handleLogout()}
        />
      </aside>
      <div className="min-w-0">
        <header className="flex min-h-16 items-center justify-between border-b border-line bg-surface px-4 sm:px-6 lg:hidden">
          <Brand />
          <Button
            variant="secondary"
            size="icon"
            aria-label="Open navigation"
            aria-controls="mobile-navigation"
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            onClick={openMenu}
          >
            <Menu aria-hidden="true" size={20} />
          </Button>
        </header>
        <main
          ref={main}
          id="content"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl space-y-6 px-5 py-7 sm:px-8 lg:px-10 lg:py-10"
        >
          {failure && <ApiError error={failure.error} fallback="Could not sign out. Try again." />}
          <Outlet />
        </main>
      </div>
      <dialog
        id="mobile-navigation"
        aria-label="Workspace navigation"
        ref={menu}
        onClose={() => setMenuOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeMenu();
        }}
        className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-[min(19rem,90vw)] max-w-none overflow-y-auto overscroll-contain border-r border-line bg-surface text-ink"
      >
        <WorkspaceNavigation
          user={user}
          header={
            <>
              <Brand onNavigate={closeMenu} />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close navigation"
                onClick={closeMenu}
                ref={closeButton}
              >
                <X aria-hidden="true" size={21} />
              </Button>
            </>
          }
          signingOut={signingOut}
          onNavigate={closeMenu}
          onLogout={() => void handleLogout()}
        />
      </dialog>
    </div>
  );
}
