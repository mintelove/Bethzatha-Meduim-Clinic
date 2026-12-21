import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import ForceChangePasswordPage from '../pages/auth/ForceChangePasswordPage';
import UserManagementPage from '../pages/admin/UserManagementPage';
import AuditLogsPage from '../pages/admin/AuditLogsPage';
import { userService } from '../services/user.service';

const mockChangePassword = vi.fn();
const mockLogout = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      _id: '507f1f77bcf86cd799439011',
      username: 'Admin',
      displayName: 'System Administrator',
      role: 'SYSTEM_ADMIN',
    },
    isAuthenticated: true,
    mustChangePassword: true,
    changePassword: mockChangePassword,
    logout: mockLogout,
  }),
  ROLE_HOME_PATHS: {
    SYSTEM_ADMIN: '/admin',
    OPD_DOCTOR: '/opd',
    LABORATORY: '/lab',
    RECEPTIONIST: '/reception',
  },
}));

vi.mock('../services/user.service', () => ({
  userService: {
    listUsers: vi.fn(),
    getUserDetails: vi.fn(),
    createUser: vi.fn(),
    updateUser: vi.fn(),
    updateUserStatus: vi.fn(),
    resetPassword: vi.fn(),
    listAuditLogs: vi.fn(),
  },
}));

describe('Phase 2 Frontend: Forced Password Change, User Management & Audit Logs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders ForceChangePasswordPage with password strength feedback and visibility toggles', async () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <ForceChangePasswordPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    const newPwdInput = screen.getByLabelText('New Password');
    fireEvent.change(newPwdInput, { target: { value: 'ClinicStrong2026!' } });

    expect(screen.getByText('Password Strength')).toBeInTheDocument();
    expect(screen.getByText('Strong')).toBeInTheDocument();

    const showButtons = screen.getAllByLabelText('Show password');
    expect(showButtons.length).toBe(3);
    fireEvent.click(showButtons[1]);
    expect(newPwdInput).toHaveAttribute('type', 'text');
  });

  it('renders UserManagementPage with users table, create modal, and rename notice', async () => {
    userService.listUsers.mockResolvedValue({
      users: [
        {
          _id: '507f1f77bcf86cd799439011',
          username: 'Admin',
          displayName: 'System Administrator',
          role: 'SYSTEM_ADMIN',
          isActive: true,
          mustChangePassword: false,
          isInitialAccount: true,
          lastLoginAt: null,
        },
        {
          _id: '507f1f77bcf86cd799439012',
          username: 'OPD doctor',
          displayName: 'OPD Physician',
          role: 'OPD_DOCTOR',
          isActive: true,
          mustChangePassword: true,
          isInitialAccount: true,
          lastLoginAt: null,
        },
      ],
      summary: { totalAll: 2, activeCount: 2, inactiveCount: 0 },
      meta: { page: 1, totalPages: 1, total: 2 },
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <UserManagementPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('OPD doctor')).toBeInTheDocument();
    });

    // Open Edit & Rename Modal for OPD doctor
    fireEvent.click(screen.getByLabelText('Edit & Rename User OPD doctor'));
    expect(
      screen.getByText(/Renaming a username preserves the permanent user ID/i)
    ).toBeInTheDocument();
  });

  it('renders AuditLogsPage with real audit log rows', async () => {
    userService.listAuditLogs.mockResolvedValue({
      logs: [
        {
          _id: 'log1',
          timestamp: new Date().toISOString(),
          actorUsernameSnapshot: 'Admin',
          actorRole: 'SYSTEM_ADMIN',
          action: 'USER_RENAMED',
          entityType: 'User',
          status: 'SUCCESS',
          metadata: { oldUsername: 'OPD doctor', newUsername: 'Dr. Abebe' },
        },
      ],
      meta: { page: 1, totalPages: 1, total: 1 },
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <AuditLogsPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText('USER_RENAMED').length).toBeGreaterThanOrEqual(2);
      expect(screen.getByText(/Dr\. Abebe/)).toBeInTheDocument();
    });
  });
});
