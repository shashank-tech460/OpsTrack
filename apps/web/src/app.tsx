import { Activity } from 'lucide-react';
import { Link, Outlet, Route, Routes } from 'react-router';
import { Notice } from './components/notice';
import { StatusPage } from './status-page';

function Shell() {
  return (
    <>
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-4xl items-center px-5 py-4 sm:px-8">
          <Link
            to="/"
            className="inline-flex items-center gap-3 rounded-md font-semibold tracking-tight"
          >
            <span className="grid size-9 place-items-center rounded-lg bg-accent-strong text-white">
              <Activity aria-hidden="true" size={20} />
            </span>
            OpsTrack
          </Link>
        </div>
      </header>
      <main id="content" tabIndex={-1} className="mx-auto max-w-4xl px-5 py-14 sm:px-8 sm:py-20">
        <Outlet />
      </main>
    </>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<StatusPage />} />
        <Route
          path="*"
          element={
            <>
              <h1 className="mb-5 text-3xl font-semibold tracking-tight">Page not found</h1>
              <Notice kind="empty">This address has no page in OpsTrack.</Notice>
              <Link className="mt-5 inline-block text-accent-strong underline" to="/">
                Back to system status
              </Link>
            </>
          }
        />
      </Route>
    </Routes>
  );
}
