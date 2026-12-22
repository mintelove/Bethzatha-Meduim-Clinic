import { Navigate, Outlet } from 'react-router-dom';
import { useAuth, ROLE_HOME_PATHS } from '../context/AuthContext';
import { ClinicLoadingAnimation } from '../components/common/ClinicLoadingAnimation';

export function RouteSessionLoader({ label = 'Preparing your workspace' }) {
  return (
    <ClinicLoadingAnimation
      variant="full"
      label={label}
      subtitle="Bethzatha Medium Clinic"
      showBrandSubtitle
    />
  );
}

export default function ProtectedRoute({ allowedRoles = null, allowPasswordChangePage = false }) {
  const { user, isAuthenticated, mustChangePassword, initializing } = useAuth();

  if (initializing) {
    return <RouteSessionLoader />;
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  if (mustChangePassword && !allowPasswordChangePage) {
    return <Navigate to="/change-password" replace />;
  }

  if (!mustChangePassword && allowPasswordChangePage) {
    return <Navigate to={ROLE_HOME_PATHS[user.role] || '/'} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={ROLE_HOME_PATHS[user.role] || '/login'} replace />;
  }

  return <Outlet />;
}
