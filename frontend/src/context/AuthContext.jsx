import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authService } from '../services/auth.service';
import { registerUnauthorizedHandler, setAccessToken } from '../services/api';
import { persistLanguage } from '../i18n';
import { useTheme } from './ThemeContext';

const AuthContext = createContext(null);
const SESSION_HINT_KEY = 'bmc_has_session';

let inflightRestorePromise = null;

const runRestoreOnce = () => {
  if (!inflightRestorePromise) {
    inflightRestorePromise = authService.refresh().finally(() => {
      inflightRestorePromise = null;
    });
  }
  return inflightRestorePromise;
};

const setSessionHint = (active) => {
  try {
    if (active) window.localStorage.setItem(SESSION_HINT_KEY, '1');
    else window.localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // Ignore storage errors
  }
};

const hasSessionHint = () => {
  try {
    return window.localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
};

export const ROLE_HOME_PATHS = {
  SYSTEM_ADMIN: '/admin',
  OPD_DOCTOR: '/opd',
  LABORATORY: '/lab',
  RECEPTIONIST: '/reception',
  DEVELOPER: '/admin',
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const { setTheme } = useTheme();

  const applyUserPreferences = useCallback(
    (loggedInUser) => {
      if (loggedInUser?.preferredLanguage) {
        persistLanguage(loggedInUser.preferredLanguage);
      }
      if (loggedInUser?.preferredTheme) {
        setTheme(loggedInUser.preferredTheme);
      }
    },
    [setTheme]
  );

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setMustChangePassword(false);
    setSessionHint(false);
    setInitializing(false);
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(clearSession);
  }, [clearSession]);

  useEffect(() => {
    let mounted = true;
    if (!hasSessionHint()) {
      setInitializing(false);
      return () => {
        mounted = false;
      };
    }

    const restore = async () => {
      try {
        const data = await runRestoreOnce();
        if (!mounted) return;
        if (!data?.user || !data?.accessToken) {
          throw new Error('Invalid refresh response');
        }
        setAccessToken(data.accessToken);
        setUser(data.user);
        setMustChangePassword(Boolean(data.user?.mustChangePassword));
        applyUserPreferences(data.user);
      } catch {
        if (mounted) clearSession();
      } finally {
        if (mounted) setInitializing(false);
      }
    };
    restore();
    return () => {
      mounted = false;
    };
  }, [applyUserPreferences, clearSession]);

  const login = useCallback(async (credentials) => {
    const data = await authService.login(credentials);
    setAccessToken(data.accessToken);
    setUser(data.user);
    setMustChangePassword(Boolean(data.mustChangePassword));
    setSessionHint(!data.mustChangePassword);
    setInitializing(false);
    applyUserPreferences(data.user);
    return data;
  }, [applyUserPreferences]);

  const changePassword = useCallback(async (payload) => {
    const data = await authService.changePassword(payload);
    setAccessToken(data.accessToken);
    setUser(data.user);
    setMustChangePassword(false);
    setSessionHint(true);
    setInitializing(false);
    return data;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } catch {
      // Clear local session regardless of network response
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const authValue = useMemo(
    () => ({
      user,
      mustChangePassword,
      initializing,
      isAuthenticated: Boolean(user),
      login,
      changePassword,
      logout,
      setUser,
    }),
    [user, mustChangePassword, initializing, login, changePassword, logout]
  );

  return (
    <AuthContext.Provider value={authValue}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    return {
      user: null,
      isAuthenticated: false,
      mustChangePassword: false,
      initializing: false,
    };
  }
  return ctx;
};
