import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import AppRoutes from '../routes/AppRoutes';

let mockUser = { _id: 'a1', username: 'admin', displayName: 'Default Admin', role: 'SYSTEM_ADMIN' };

vi.mock('../context/AuthContext', () => ({
  ROLE_HOME_PATHS: {
    SYSTEM_ADMIN: '/admin',
    OPD_DOCTOR: '/opd',
    LABORATORY: '/lab',
    RECEPTIONIST: '/reception',
    DEVELOPER: '/admin',
  },
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: true,
    mustChangePassword: false,
    initializing: false,
    logout: vi.fn(),
    setUser: vi.fn(),
    changePassword: vi.fn(),
  }),
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'dark', toggleTheme: vi.fn(), setTheme: vi.fn() }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false, reconnectCount: 0 }),
}));

vi.mock('../context/TransferSuccessContext', () => ({
  useTransferSuccess: () => ({ showTransferSuccess: vi.fn() }),
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    listNotifications: vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0 }),
    markAllNotificationsRead: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock('../services/admin.service', () => ({
  adminService: {
    getDashboard: vi.fn().mockResolvedValue({
      currency: 'ETB',
      patientStats: { totalPatients: 0, waitingPatients: 0 },
      opdStats: {},
      labStats: {},
      financialStats: {},
      inventoryStats: {},
      charts: {},
    }),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    listArrivals: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../components/dashboard/NewPatientArrivalsSection', () => ({
  default: () => null,
}));

vi.mock('../pages/reception/ReceptionDashboardPage', () => ({
  default: () => <div data-testid="reception-home">RECEPTION_HOME_VIEW</div>,
}));
vi.mock('../pages/reception/PatientRegistrationPage', () => ({
  default: () => <div data-testid="reception-register">RECEPTION_REGISTER_VIEW</div>,
}));
vi.mock('../pages/reception/CashierPage', () => ({
  default: () => <div data-testid="reception-cashier">RECEPTION_CASHIER_VIEW</div>,
}));

describe('Default Admin Reception Access & Isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it('shows Reception sidebar group and dashboard quick-access panel to Default Admin, while hiding Developer Diagnostics', async () => {
    mockUser = { _id: 'a1', username: 'admin', displayName: 'Default Admin', role: 'SYSTEM_ADMIN' };
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AppRoutes />
      </MemoryRouter>
    );

    // Quick-access panel visible on Default Admin dashboard
    const panelHeading = await screen.findByText(/Direct Reception & Cashier Access/i);
    const panel = panelHeading.closest('.glass-panel') || panelHeading.parentElement.parentElement.parentElement;
    expect(within(panel).getByRole('button', { name: /Patient Registration/i })).toBeTruthy();
    expect(within(panel).getByRole('button', { name: /Cashier & Receipts/i })).toBeTruthy();

    // Expand sidebar and verify Reception & Cashier Access is visible while Developer Diagnostics stays hidden
    const toggleBtn = screen.getByTestId('sidebar-toggle-btn');
    fireEvent.click(toggleBtn);
    const receptionToggle = await screen.findByRole('button', { name: /Reception & Cashier Access/i });
    expect(receptionToggle).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Developer Diagnostics/i })).toBeNull();

    // Expand Reception submenu and navigate to Patient Registration
    fireEvent.click(receptionToggle);
    const regLink = await screen.findByRole('link', { name: /Patient Registration/i });
    expect(regLink.getAttribute('href')).toBe('/reception/register');
    fireEvent.click(regLink);
    expect(await screen.findByTestId('reception-register')).toBeTruthy();

    // Return to Default Admin dashboard via Back to Admin
    const backLink = screen.getByRole('link', { name: /Back to Admin/i });
    expect(backLink.getAttribute('href')).toBe('/admin');
    fireEvent.click(backLink);
    expect(await screen.findByText(/Direct Reception & Cashier Access/i)).toBeTruthy();
    await waitFor(() => {
      expect(screen.getAllByText(/System Administrator/i).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/System Developer/i)).toBeNull();
  });

  it('retains both Reception & Cashier Access and Developer Diagnostics for Developer Admin', async () => {
    mockUser = { _id: 'd1', username: 'Mintex', displayName: 'Mintex Developer', role: 'DEVELOPER' };
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AppRoutes />
      </MemoryRouter>
    );

    const toggleBtn = await screen.findByTestId('sidebar-toggle-btn');
    fireEvent.click(toggleBtn);
    expect(await screen.findByRole('button', { name: /Reception & Cashier Access/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Developer Diagnostics/i })).toBeTruthy();
  });

  it('navigates from Admin quick-access card directly to Reception Cashier', async () => {
    mockUser = { _id: 'a1', username: 'admin', displayName: 'Default Admin', role: 'SYSTEM_ADMIN' };
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AppRoutes />
      </MemoryRouter>
    );

    const cashierBtn = await screen.findByRole('button', { name: /Cashier & Receipts/i });
    fireEvent.click(cashierBtn);
    expect(await screen.findByTestId('reception-cashier')).toBeTruthy();
  });
});
