import { Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from './auth/auth-provider';
import { LoginPage } from './auth/login-page';
import { RequireAdmin, RequireSession } from './auth/session-gates';
import { DashboardPage } from './features/dashboard/dashboard-page';
import { IncidentDetailPage } from './features/incidents/incident-detail-page';
import { IncidentsPage } from './features/incidents/incidents-page';
import { IncidentRoutes } from './features/incidents/incident-routes';
import { ReportIncidentPage } from './features/incidents/report-incident-page';
import { ServicesPage } from './features/services/services-page';
import { StatusPage } from './features/status/status-page';
import { NotFoundPage } from './features/workspace/workspace-pages';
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
            <Route path={paths.dashboard} element={<DashboardPage />} />
            <Route element={<IncidentRoutes />}>
              <Route path={paths.incidents} element={<IncidentsPage />} />
              <Route path={paths.reportIncident} element={<ReportIncidentPage />} />
              <Route path={paths.incidentDetail} element={<IncidentDetailPage />} />
            </Route>
            <Route element={<RequireAdmin />}>
              <Route path={paths.services} element={<ServicesPage />} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
    </AuthProvider>
  );
}
