import { Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from './auth/auth-provider';
import { LoginPage } from './auth/login-page';
import { RequireAdmin, RequireSession } from './auth/session-gates';
import { StatusPage } from './features/status/status-page';
import { DevelopmentPage, NotFoundPage } from './features/workspace/workspace-pages';
import { PublicLayout } from './layouts/public-layout';
import { WorkspaceLayout } from './layouts/workspace-layout';
import { paths } from './routes/paths';

export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path={paths.login} element={<LoginPage />} />
          <Route path={paths.status} element={<StatusPage />} />
        </Route>
        <Route element={<RequireSession />}>
          <Route element={<WorkspaceLayout />}>
            <Route index element={<Navigate to={paths.dashboard} replace />} />
            <Route path={paths.dashboard} element={<DevelopmentPage section="dashboard" />} />
            <Route path={paths.incidents} element={<DevelopmentPage section="incidents" />} />
            <Route element={<RequireAdmin />}>
              <Route path={paths.services} element={<DevelopmentPage section="services" />} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
    </AuthProvider>
  );
}
