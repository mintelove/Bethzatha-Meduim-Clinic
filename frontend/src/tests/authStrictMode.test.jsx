import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import { AuthProvider } from '../context/AuthContext';
import AppRoutes from '../routes/AppRoutes';
import { authService } from '../services/auth.service';

vi.mock('../services/auth.service', () => ({
  authService: {
    login: vi.fn(),
    refresh: vi.fn(),
    changePassword: vi.fn(),
    logout: vi.fn(),
    getMe: vi.fn(),
    updatePreferences: vi.fn(),
    getHealth: vi.fn().mockResolvedValue({ database: { connected: true } }),
  },
}));

vi.mock('../services/admin.service', () => ({
  clearExpiryAlertsCache: vi.fn(),
  adminService: {
    getDashboard: vi.fn().mockResolvedValue({}),
    getExpiryAlerts: vi.fn().mockResolvedValue({ hasActiveAlerts: false, summary: { totalAlertBatchesCount: 0 }, items: [] }),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getDashboard: vi.fn().mockResolvedValue({
      todayRegisteredPatients: 0,
      waitingForOpdCount: 0,
      awaitingPaymentCount: 0,
      pendingLabPaymentsCount: 0,
      recentTransactions: [],
    }),
  },
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getDashboard: vi.fn().mockResolvedValue({
      waitingCount: 0,
      inConsultationCount: 0,
      awaitingInvestigationCount: 0,
      awaitingLabResultsCount: 0,
      completedConsultationsCount: 0,
      liveQueue: [],
    }),
  },
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    getDashboard: vi.fn().mockResolvedValue({}),
    listRequests: vi.fn().mockResolvedValue({ requests: [], filterOptions: { doctors: [], tests: [] } }),
    listNotifications: vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0 }),
  },
}));

describe('AuthProvider StrictMode Session Restore & Infinite Loader Prevention', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it.each([
    { role: 'SYSTEM_ADMIN', route: '/admin', expectedText: /System Administration Workspace/i },
    { role: 'OPD_DOCTOR', route: '/opd', expectedText: /OPD Consultation Shell/i },
    { role: 'LABORATORY', route: '/lab', expectedText: /Laboratory & Radiology Shell/i },
    { role: 'RECEPTIONIST', route: '/reception', expectedText: /Reception & Cashier Shell/i },
  ])(
    'restores session inside StrictMode for $role without hanging on spinner',
    async ({ role, route, expectedText }) => {
      window.localStorage.setItem('bmc_has_session', '1');
      authService.refresh.mockResolvedValue({
        accessToken: `tok-${role}`,
        user: {
          _id: `uid-${role}`,
          username: role.toLowerCase(),
          displayName: `QA ${role}`,
          role,
          mustChangePassword: false,
        },
      });

      render(
        <StrictMode>
          <MemoryRouter initialEntries={[route]}>
            <ThemeProvider>
              <AuthProvider>
                <AppRoutes />
              </AuthProvider>
            </ThemeProvider>
          </MemoryRouter>
        </StrictMode>
      );

      await waitFor(
        () => {
          expect(screen.getByText(expectedText)).toBeInTheDocument();
        },
        { timeout: 10000 }
      );

      expect(authService.refresh).toHaveBeenCalledTimes(1);
    },
    15000
  );

  it('clears initializing and redirects to /login when refresh fails inside StrictMode', async () => {
    window.localStorage.setItem('bmc_has_session', '1');
    authService.refresh.mockRejectedValue(new Error('Expired refresh token'));

    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/lab']}>
          <ThemeProvider>
            <AuthProvider>
              <AppRoutes />
            </AuthProvider>
          </ThemeProvider>
        </MemoryRouter>
      </StrictMode>
    );

    await waitFor(
      () => {
        expect(screen.getByRole('button', { name: /Sign In/i })).toBeInTheDocument();
      },
      { timeout: 5000 }
    );

    expect(window.localStorage.getItem('bmc_has_session')).toBeNull();
  });
});
