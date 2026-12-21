import { Navigate, Outlet } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth, ROLE_HOME_PATHS } from '../context/AuthContext';
import { BetezataLogo } from '../components/common/BetezataLogo';

export function RouteSessionLoader() {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.9rem',
        color: 'var(--text-secondary)',
      }}
      role="status"
      aria-live="polite"
    >
      <BetezataLogo variant="icon" size="loader" animated />
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
        <Loader2 size={20} className="spin" style={{ color: 'var(--accent-primary)' }} />
        <span style={{ fontSize: '0.88rem', fontWeight: 600 }}>Loading Bethzatha Medium Clinic workspace...</span>
      </div>
    </div>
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
