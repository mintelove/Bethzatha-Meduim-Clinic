import { Navigate, Route, Routes } from 'react-router-dom';
import LoginPage from '../pages/auth/LoginPage';
import ForceChangePasswordPage from '../pages/auth/ForceChangePasswordPage';
import AdminDashboardShell from '../pages/dashboards/AdminDashboardShell';
import ReceptionDashboardShell from '../pages/dashboards/ReceptionDashboardShell';
import OpdDashboardShell from '../pages/dashboards/OpdDashboardShell';
import LabDashboardShell from '../pages/dashboards/LabDashboardShell';
import ProtectedRoute, { RouteSessionLoader } from './ProtectedRoute';
import { useAuth, ROLE_HOME_PATHS } from '../context/AuthContext';

function HomeRedirect() {
  const { isAuthenticated, mustChangePassword, user, initializing } = useAuth();
  if (initializing) return <RouteSessionLoader />;
  if (!isAuthenticated || !user) return <Navigate to="/login" replace />;
  if (mustChangePassword) return <Navigate to="/change-password" replace />;
  return <Navigate to={ROLE_HOME_PATHS[user.role] || '/login'} replace />;
}

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<ProtectedRoute allowPasswordChangePage />}>
        <Route path="/change-password" element={<ForceChangePasswordPage />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['SYSTEM_ADMIN']} />}>
        <Route path="/admin/*" element={<AdminDashboardShell />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['RECEPTIONIST']} />}>
        <Route path="/reception/*" element={<ReceptionDashboardShell />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['OPD_DOCTOR', 'SYSTEM_ADMIN']} />}>
        <Route path="/opd/*" element={<OpdDashboardShell />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['LABORATORY']} />}>
        <Route path="/lab/*" element={<LabDashboardShell />} />
      </Route>

      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}
