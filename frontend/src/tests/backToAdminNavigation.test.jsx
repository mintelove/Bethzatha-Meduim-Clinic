import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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

// Stub page content so tests exercise real AppRoutes + ProtectedRoute + DashboardLayout + GlassSidebar + NavLink routing
vi.mock('../pages/admin/AdminDashboardPage', () => ({
  default: () => <div data-testid="admin-home">ADMIN_HOME_VIEW</div>,
}));
vi.mock('../pages/reception/ReceptionDashboardPage', () => ({
  default: () => <div data-testid="reception-home">RECEPTION_HOME_VIEW</div>,
}));
vi.mock('../pages/reception/CashierPage', () => ({
  default: () => <div data-testid="reception-cashier">RECEPTION_CASHIER_VIEW</div>,
}));
vi.mock('../pages/lab/LabDashboardPage', () => ({
  default: () => <div data-testid="lab-home">LAB_HOME_VIEW</div>,
}));
vi.mock('../pages/lab/LabWorkspacePage', () => ({
  default: () => <div data-testid="lab-workspace">LAB_WORKSPACE_VIEW</div>,
}));
vi.mock('../pages/opd/OpdDashboardPage', () => ({
  default: () => <div data-testid="opd-home">OPD_HOME_VIEW</div>,
}));
vi.mock('../pages/opd/ConsultationWorkspacePage', () => ({
  default: () => <div data-testid="opd-consult">OPD_CONSULT_VIEW</div>,
}));

const CASES = [
  { role: 'SYSTEM_ADMIN', username: 'admin', label: 'Default Admin → Reception', start: '/reception/cashier', viewId: 'reception-cashier', deptText: /System Administrator/i },
  { role: 'SYSTEM_ADMIN', username: 'admin', label: 'Default Admin → Laboratory', start: '/lab/requests/661111111111111111111111', viewId: 'lab-workspace', deptText: /System Administrator/i },
  { role: 'SYSTEM_ADMIN', username: 'admin', label: 'Default Admin → OPD Doctor', start: '/opd/consultation/661111111111111111111111', viewId: 'opd-consult', deptText: /System Administrator/i },
  { role: 'DEVELOPER', username: 'Mintex', label: 'Developer Admin → Reception', start: '/reception', viewId: 'reception-home', deptText: /System Developer/i },
  { role: 'DEVELOPER', username: 'Mintex', label: 'Developer Admin → Laboratory', start: '/lab', viewId: 'lab-home', deptText: /System Developer/i },
  { role: 'DEVELOPER', username: 'Mintex', label: 'Developer Admin → OPD Doctor', start: '/opd/consultation/661111111111111111111111', viewId: 'opd-consult', deptText: /System Developer/i },
];

describe('Back to Admin sidebar navigation for both Admin accounts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  for (const c of CASES) {
    it(`returns to Admin dashboard from ${c.label} (${c.start})`, async () => {
      mockUser = { _id: 'u1', username: c.username, displayName: c.username, role: c.role };
      render(
        <MemoryRouter initialEntries={[c.start]}>
          <AppRoutes />
        </MemoryRouter>
      );

      expect(await screen.findByTestId(c.viewId, {}, { timeout: 5000 })).toBeTruthy();

      // Sidebar collapse/expand toggle continues working
      const toggleBtn = screen.getByTestId('sidebar-toggle-btn');
      fireEvent.click(toggleBtn);
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');

      const backLink = screen.getByRole('link', { name: /Back to Admin/i });
      expect(backLink.getAttribute('href')).toBe('/admin');
      fireEvent.click(backLink);

      expect(await screen.findByTestId('admin-home', {}, { timeout: 5000 })).toBeTruthy();
      await waitFor(() => {
        expect(screen.getAllByText(c.deptText).length).toBeGreaterThan(0);
      });
    });
  }

  it('never displays Back to Admin to ordinary non-Admin roles', async () => {
    for (const [role, path, viewId] of [
      ['RECEPTIONIST', '/reception', 'reception-home'],
      ['LABORATORY', '/lab', 'lab-home'],
      ['OPD_DOCTOR', '/opd', 'opd-home'],
    ]) {
      mockUser = { _id: 'u2', username: role.toLowerCase(), displayName: role, role };
      const { unmount } = render(
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      );
      expect(await screen.findByTestId(viewId, {}, { timeout: 5000 })).toBeTruthy();
      expect(screen.queryByRole('link', { name: /Back to Admin/i })).toBeNull();
      unmount();
    }
  });
});
