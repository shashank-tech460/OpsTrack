import { ShieldAlert } from 'lucide-react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { PageHeader } from '../components/page-header';
import { ApiError } from '../components/ui/api-error';
import { Button, buttonClassName } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { EmptyState } from '../components/ui/empty-state';
import { Notice } from '../components/ui/notice';
import { PageTitle } from '../routes/page-title';
import { paths } from '../routes/paths';
import { useAuth } from './auth-provider';

export function SessionCheck() {
  const { state, retry } = useAuth();
  return (
    <Card className="mx-auto w-full max-w-md p-6 sm:p-8">
      <PageTitle
        name={state.status === 'unavailable' ? 'Session unavailable' : 'Checking session'}
      />
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">
        {state.status === 'unavailable' ? 'Could not check your session' : 'Checking your session'}
      </h1>
      {state.status === 'unavailable' ? (
        <>
          <ApiError error={state.error} fallback="Could not verify your session. Try again." />
          <Button onClick={retry} variant="secondary" className="mt-4">
            Try again
          </Button>
        </>
      ) : (
        <Notice kind="loading">Connecting to OpsTrack…</Notice>
      )}
    </Card>
  );
}

export function RequireSession() {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'checking' || state.status === 'unavailable') {
    return (
      <main id="content" className="px-5 py-16">
        <SessionCheck />
      </main>
    );
  }
  if (state.status === 'anonymous') {
    const returnTo = location.pathname + location.search + location.hash;
    return (
      <Navigate
        to={paths.login}
        replace
        state={state.reason === 'signed-out' ? undefined : { returnTo }}
      />
    );
  }
  return <Outlet />;
}

export function RequireAdmin() {
  const { state } = useAuth();
  if (state.status === 'active' && state.session.user.role === 'admin') return <Outlet />;

  return (
    <section className="space-y-6">
      <PageTitle name="Access denied" />
      <PageHeader title="Access denied" />
      <EmptyState
        icon={ShieldAlert}
        title="Administrator access required"
        description="Services is available to OpsTrack administrators."
      >
        <Link to={paths.dashboard} className={buttonClassName('secondary')}>
          Go to dashboard
        </Link>
      </EmptyState>
    </section>
  );
}
