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
import { PageTitle } from './routes/page-title';
import { paths } from './routes/paths';

export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path={paths.login} element={<LoginPage />} />
          <Route
            path={paths.status}
            element={
              <PageTitle name="System status">
                <StatusPage />
              </PageTitle>
            }
          />
        </Route>
        <Route element={<RequireSession />}>
          <Route element={<WorkspaceLayout />}>
            <Route index element={<Navigate to={paths.dashboard} replace />} />
            <Route
              path={paths.dashboard}
              element={
                <PageTitle name="Dashboard">
                  <DashboardPage />
                </PageTitle>
              }
            />
            <Route element={<IncidentRoutes />}>
              <Route
                path={paths.incidents}
                element={
                  <PageTitle name="Incidents">
                    <IncidentsPage />
                  </PageTitle>
                }
              />
              <Route
                path={paths.reportIncident}
                element={
                  <PageTitle name="Report incident">
                    <ReportIncidentPage />
                  </PageTitle>
                }
              />
              <Route path={paths.incidentDetail} element={<IncidentDetailPage />} />
            </Route>
            <Route element={<RequireAdmin />}>
              <Route
                path={paths.services}
                element={
                  <PageTitle name="Services">
                    <ServicesPage />
                  </PageTitle>
                }
              />
            </Route>
            <Route
              path="*"
              element={
                <PageTitle name="Page not found">
                  <NotFoundPage />
                </PageTitle>
              }
            />
          </Route>
        </Route>
      </Routes>
    </AuthProvider>
  );
}
