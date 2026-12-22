import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import ResetDataPanel from '../components/admin/ResetDataPanel';
import DeveloperAccessPanel from '../components/admin/DeveloperAccessPanel';
import LabQuickAccessPanel from '../components/admin/LabQuickAccessPanel';
import AccountSettingsPage from '../pages/common/AccountSettingsPage';
import DeveloperDashboardShell from '../pages/dashboards/DeveloperDashboardShell';
import BackupsPage from '../pages/admin/BackupsPage';
import ClinicSettingsPage from '../pages/admin/ClinicSettingsPage';
import { adminService } from '../services/admin.service';
import { authService } from '../services/auth.service';

const mockNavigate = vi.fn();
const mockSetUser = vi.fn();
const mockChangePassword = vi.fn();
let mockCurrentUser = { _id: 'u1', username: 'admin', displayName: 'Clinic Admin', role: 'SYSTEM_ADMIN' };

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('../context/AuthContext', () => ({
  ROLE_HOME_PATHS: {
    SYSTEM_ADMIN: '/admin',
    OPD_DOCTOR: '/opd',
    LABORATORY: '/lab',
    RECEPTIONIST: '/reception',
    DEVELOPER: '/admin',
  },
  useAuth: () => ({
    user: mockCurrentUser,
    isAuthenticated: true,
    setUser: mockSetUser,
    changePassword: mockChangePassword,
    logout: vi.fn(),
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

vi.mock('../services/auth.service', () => ({
  authService: {
    changeUsername: vi.fn(),
  },
}));

vi.mock('../services/admin.service', () => ({
  adminService: {
    getResetSummary: vi.fn(),
    executeDataReset: vi.fn(),
    getDeveloperAccess: vi.fn(),
    toggleDeveloperAccess: vi.fn(),
    getDeveloperSystemStatus: vi.fn(),
    getDeveloperAuditLogs: vi.fn(),
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    listBackups: vi.fn(),
    createBackup: vi.fn(),
    previewBackupRestore: vi.fn(),
    executeBackupRestore: vi.fn(),
    downloadExcelBackup: vi.fn(),
    downloadPdfBackupReport: vi.fn(),
  },
}));

describe('Admin Settings, Reset, Developer, Account, Lab Access & Backup/Restore UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCurrentUser = { _id: 'u1', username: 'admin', displayName: 'Clinic Admin', role: 'SYSTEM_ADMIN' };
  });

  it('renders ResetDataPanel with live summary, double password verification, and confirmation modal', async () => {
    adminService.getResetSummary.mockResolvedValue({
      categories: [
        {
          key: 'FINANCIAL_TRANSACTIONS',
          label: 'All Financial Transactions',
          isPrimary: true,
          description: 'Clears money records only.',
          totalCount: 14,
        },
        {
          key: 'STOCK_QUANTITIES',
          label: 'Medical Stock Quantities',
          isPrimary: false,
          description: 'Resets batch quantities only.',
          totalCount: 45,
          supportsMode: true,
        },
      ],
    });
    adminService.executeDataReset.mockResolvedValue({
      safetyBackupNumber: 'BKP-20261222-0002',
      categories: ['FINANCIAL_TRANSACTIONS'],
      executedAt: new Date().toISOString(),
    });

    render(
      <MemoryRouter>
        <ResetDataPanel />
      </MemoryRouter>
    );

    expect(await screen.findByText('All Financial Transactions')).toBeTruthy();
    expect(screen.getByText('14 records')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Admin Password'), { target: { value: 'Secret!123' } });
    fireEvent.change(screen.getByLabelText('Confirm Admin Password'), { target: { value: 'Secret!123' } });
    fireEvent.click(screen.getByRole('button', { name: /Review & Execute Reset/i }));

    expect(await screen.findByText(/Final Confirmation/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Yes, Backup & Reset Selected Data/i }));

    await waitFor(() => {
      expect(adminService.executeDataReset).toHaveBeenCalledWith(
        expect.objectContaining({
          categories: ['FINANCIAL_TRANSACTIONS'],
          confirmedDestructive: true,
        })
      );
    });
    const matches = await screen.findAllByText(/BKP-20261222-0002/);
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });

  it('renders DeveloperAccessPanel without exposing credentials and allows revocation', async () => {
    adminService.getDeveloperAccess.mockResolvedValue({
      accounts: [
        {
          _id: 'dev1',
          username: 'Mintex',
          displayName: 'Mintex Developer',
          isActive: true,
          mustChangePassword: true,
          lastLoginAt: null,
        },
      ],
      recentEvents: [],
    });
    adminService.toggleDeveloperAccess.mockResolvedValue({ username: 'Mintex', isActive: false });

    render(
      <MemoryRouter>
        <DeveloperAccessPanel />
      </MemoryRouter>
    );

    expect(await screen.findByText('Mintex')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Disable & Revoke/i }));
    await waitFor(() => {
      expect(adminService.toggleDeveloperAccess).toHaveBeenCalledWith('dev1', false);
    });
  });

  it('renders LabQuickAccessPanel shortcuts and navigates directly to existing Lab routes', () => {
    render(
      <MemoryRouter>
        <LabQuickAccessPanel />
      </MemoryRouter>
    );

    expect(screen.getByText('Lab Dashboard')).toBeTruthy();
    expect(screen.getByText('Sample Collection')).toBeTruthy();
    expect(screen.getByText('Test Types & Ranges')).toBeTruthy();
    fireEvent.click(screen.getByText('Sample Collection'));
    expect(mockNavigate).toHaveBeenCalledWith('/lab/samples');
  });

  it('allows self-service username change in AccountSettingsPage', async () => {
    authService.changeUsername.mockResolvedValue({
      user: { _id: 'u1', username: 'clinicadmin', role: 'SYSTEM_ADMIN' },
    });

    render(
      <MemoryRouter>
        <AccountSettingsPage />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText('New Username'), { target: { value: 'clinicadmin' } });
    fireEvent.change(screen.getByLabelText('Current Password (Verification)'), { target: { value: 'Admin!123' } });
    fireEvent.click(screen.getByRole('button', { name: /Update Username/i }));

    await waitFor(() => {
      expect(authService.changeUsername).toHaveBeenCalledWith({
        currentPassword: 'Admin!123',
        newUsername: 'clinicadmin',
      });
    });
    expect(mockSetUser).toHaveBeenCalled();
  });

  it('renders DeveloperDashboardShell diagnostics and BackupsPage multi-format export & restore preview', async () => {
    adminService.getDeveloperSystemStatus.mockResolvedValue({
      nodeVersion: 'v22.0.0',
      platform: 'win32',
      uptimeSeconds: 3665,
      memoryMb: { rss: 120, heapUsed: 45 },
      database: { pingOk: true, databaseName: 'betezata_clinic', collections: [{ collection: 'users', count: 5 }] },
      latestBackup: { backupNumber: 'BKP-20261222-0001', status: 'VERIFIED_RESTORABLE' },
      dataScopeNotice: 'Isolated maintenance role.',
    });
    adminService.listBackups.mockResolvedValue({
      backups: [
        {
          _id: 'b1',
          backupNumber: 'BKP-20261222-0001',
          createdAt: new Date().toISOString(),
          totalDocuments: 2424,
          sizeBytes: 131226,
          sha256: 'ed40b8ada80b801f701367b13c1558a8d35df0eb',
          status: 'VERIFIED_RESTORABLE',
        },
      ],
      policy: { schedule: 'Daily', retentionCount: 30 },
    });
    adminService.previewBackupRestore.mockResolvedValue({
      sha256: 'ed40b8ada80b801f',
      totals: { collectionsCount: 1, totalIncoming: 5, totalExisting: 5, totalNew: 0, totalDuplicates: 5 },
      warnings: ['MERGE preview active'],
      collections: [
        { collection: 'users', preserved: false, incomingCount: 5, existingCount: 5, wouldInsert: 0, wouldUpdate: 0, wouldSkip: 5 },
      ],
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/developer']}>
        <DeveloperDashboardShell />
      </MemoryRouter>
    );
    expect(await screen.findByText('BKP-20261222-0001')).toBeTruthy();
    expect(screen.getByText('users')).toBeTruthy();
    unmount();

    render(
      <MemoryRouter>
        <BackupsPage />
      </MemoryRouter>
    );
    expect(await screen.findByRole('button', { name: /Export Excel/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Export PDF/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Restore$/i }));
    expect(await screen.findByText(/Duplicate Record Policy/i)).toBeTruthy();
    expect(await screen.findByText(/MERGE preview active/i)).toBeTruthy();
  });

  it('hides Developer Access tab from Default Admin and shows it to DEVELOPER in ClinicSettingsPage', async () => {
    adminService.getSettings.mockResolvedValue({
      clinicNameEn: 'Bethzatha Medium Clinic',
      clinicNameAm: 'ቤተዛታ',
      enabledPaymentMethods: ['CASH'],
      ultrasoundExamTypes: ['Abdominal Ultrasound'],
    });

    // Default Admin MUST NOT see Developer Access tab
    mockCurrentUser = { _id: 'u1', username: 'admin', displayName: 'Clinic Admin', role: 'SYSTEM_ADMIN' };
    const { unmount } = render(
      <MemoryRouter initialEntries={['/admin/settings']}>
        <ClinicSettingsPage />
      </MemoryRouter>
    );
    expect(await screen.findByRole('tab', { name: /Reset & Data Management/i })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Developer Access/i })).toBeNull();
    unmount();

    // DEVELOPER MUST see Developer Access tab
    mockCurrentUser = { _id: 'd1', username: 'Mintex', displayName: 'Mintex Developer', role: 'DEVELOPER' };
    render(
      <MemoryRouter initialEntries={['/admin/settings']}>
        <ClinicSettingsPage />
      </MemoryRouter>
    );
    expect(await screen.findByRole('tab', { name: /Developer Access/i })).toBeTruthy();
  });
});
