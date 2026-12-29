import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute, { RouteSessionLoader } from './ProtectedRoute';
import { useAuth, ROLE_HOME_PATHS } from '../context/AuthContext';

// Route-based code splitting so /login and each role only load what they need.
const LoginPage = lazy(() => import('../pages/auth/LoginPage'));
const ForceChangePasswordPage = lazy(() => import('../pages/auth/ForceChangePasswordPage'));
const AdminDashboardShell = lazy(() => import('../pages/dashboards/AdminDashboardShell'));
const ReceptionDashboardShell = lazy(() => import('../pages/dashboards/ReceptionDashboardShell'));
const OpdDashboardShell = lazy(() => import('../pages/dashboards/OpdDashboardShell'));
const LabDashboardShell = lazy(() => import('../pages/dashboards/LabDashboardShell'));
const DeveloperDashboardShell = lazy(() => import('../pages/dashboards/DeveloperDashboardShell'));
const AccountSettingsPage = lazy(() => import('../pages/common/AccountSettingsPage'));
const AboutUsPage = lazy(() => import('../pages/common/AboutUsPage'));

function HomeRedirect() {
  const { isAuthenticated, mustChangePassword, user, initializing } = useAuth();
  if (initializing) return <RouteSessionLoader />;
  if (!isAuthenticated || !user) return <Navigate to="/login" replace />;
  if (mustChangePassword) return <Navigate to="/change-password" replace />;
  return <Navigate to={ROLE_HOME_PATHS[user.role] || '/login'} replace />;
}

export default function AppRoutes() {
  return (
    <Suspense fallback={<RouteSessionLoader label="Loading workspace module" />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/about" element={<AboutUsPage />} />

        <Route element={<ProtectedRoute allowPasswordChangePage />}>
          <Route path="/change-password" element={<ForceChangePasswordPage />} />
        </Route>

        <Route element={<ProtectedRoute allowedRoles={['SYSTEM_ADMIN', 'DEVELOPER']} />}>
          <Route path="/admin/*" element={<AdminDashboardShell />} />
        </Route>

        <Route element={<ProtectedRoute allowedRoles={['RECEPTIONIST', 'SYSTEM_ADMIN', 'DEVELOPER']} />}>
          <Route path="/reception/*" element={<ReceptionDashboardShell />} />
        </Route>

        <Route element={<ProtectedRoute allowedRoles={['OPD_DOCTOR', 'SYSTEM_ADMIN', 'DEVELOPER']} />}>
          <Route path="/opd/*" element={<OpdDashboardShell />} />
        </Route>

        <Route element={<ProtectedRoute allowedRoles={['LABORATORY', 'SYSTEM_ADMIN', 'DEVELOPER']} />}>
          <Route path="/lab/*" element={<LabDashboardShell />} />
        </Route>

        <Route element={<ProtectedRoute allowedRoles={['DEVELOPER']} />}>
          <Route path="/developer/*" element={<DeveloperDashboardShell />} />
        </Route>

        <Route
          element={
            <ProtectedRoute
              allowedRoles={['SYSTEM_ADMIN', 'OPD_DOCTOR', 'LABORATORY', 'RECEPTIONIST', 'DEVELOPER']}
            />
          }
        >
          <Route path="/account" element={<AccountSettingsPage />} />
        </Route>

        <Route path="*" element={<HomeRedirect />} />
      </Routes>
    </Suspense>
  );
}
