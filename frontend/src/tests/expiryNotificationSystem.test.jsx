import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../context/ThemeContext';
import { SocketProvider } from '../context/SocketContext';
import ExpirySettingsPanel from '../components/admin/ExpirySettingsPanel';
import ExpiryAlertsSection from '../components/admin/ExpiryAlertsSection';
import { adminService } from '../services/admin.service';

vi.mock('../services/admin.service', () => ({
  adminService: {
    getExpirySettings: vi.fn(),
    updateExpirySettings: vi.fn(),
    resetExpirySettings: vi.fn(),
    getExpiryAlerts: vi.fn(),
  },
}));

const MOCK_SETTINGS = {
  enabled: true,
  leadTime: 2,
  unit: 'MONTHS',
  equivalentDays: 60,
  timezone: 'Africa/Addis_Ababa',
  todayYmd: '2026-12-24',
  thresholdYmd: '2027-02-24',
};

describe('Admin Expiry Notification UI (Hana-inspired upgrade)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminService.getExpirySettings.mockResolvedValue(MOCK_SETTINGS);
    adminService.updateExpirySettings.mockResolvedValue({ ...MOCK_SETTINGS, leadTime: 30, unit: 'DAYS', equivalentDays: 30 });
    adminService.resetExpirySettings.mockResolvedValue(MOCK_SETTINGS);
  });

  it('loads ExpirySettingsPanel with quick-select chips, live preview, toggle switch, save & reset', async () => {
    const onSaved = vi.fn();
    render(
      <MemoryRouter>
        <ThemeProvider>
          <ExpirySettingsPanel onSaved={onSaved} />
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Drug Expiry Notification')).toBeInTheDocument();
    expect(screen.getByText(/2 months Before Expiry/i)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /Enable Expiry Notifications/i })).toHaveAttribute('aria-checked', 'true');

    // Quick-select chip immediately updates live preview
    fireEvent.click(screen.getByRole('button', { name: '30 days' }));
    expect(screen.getByText(/Unsaved changes/i)).toBeInTheDocument();
    expect(screen.getByText(/reaches/i).textContent).toMatch(/30 days/i);

    fireEvent.click(screen.getByRole('button', { name: /Save Settings/i }));
    await waitFor(() => {
      expect(adminService.updateExpirySettings).toHaveBeenCalledWith({
        enabled: true,
        leadTime: 30,
        unit: 'DAYS',
      });
      expect(onSaved).toHaveBeenCalledTimes(1);
    });

    // Custom period & toggle pause preview
    fireEvent.click(screen.getByRole('button', { name: 'Custom period' }));
    fireEvent.click(screen.getByRole('switch', { name: /Enable Expiry Notifications/i }));
    expect(screen.getByText(/Upcoming alerts paused/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Reset to Default/i }));
    await waitFor(() => {
      expect(adminService.resetExpirySettings).toHaveBeenCalledTimes(1);
    });
  });

  it('shows clean zero-alert state when no batch has reached the threshold', async () => {
    adminService.getExpiryAlerts.mockResolvedValue({
      settings: MOCK_SETTINGS,
      hasActiveAlerts: false,
      summary: {
        expiredBatchesCount: 0,
        criticalBatchesCount: 0,
        urgentBatchesCount: 0,
        expiringSoonBatchesCount: 0,
        totalAlertBatchesCount: 0,
        totalQuantityAtRisk: 0,
        totalPurchaseValueAtRisk: 0,
        currency: 'ETB',
      },
      items: [],
      filters: { categories: [], branches: [] },
      meta: { page: 1, limit: 15, total: 0, totalPages: 1 },
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <SocketProvider>
            <ExpiryAlertsSection />
          </SocketProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('No Drug Expiry Alerts')).toBeInTheDocument();
    expect(screen.queryByTestId('admin-expiry-alerts-section')).not.toBeInTheDocument();
  });

  it('renders Hana-style expandable alert cards, count badges, KPIs, and switches to Table View', async () => {
    adminService.getExpiryAlerts.mockResolvedValue({
      settings: MOCK_SETTINGS,
      hasActiveAlerts: true,
      summary: {
        expiredBatchesCount: 1,
        criticalBatchesCount: 1,
        urgentBatchesCount: 0,
        expiringSoonBatchesCount: 0,
        totalAlertBatchesCount: 2,
        totalQuantityAtRisk: 15,
        totalPurchaseValueAtRisk: 1500,
        currency: 'ETB',
      },
      items: [
        {
          _id: 'b1',
          medicineName: 'Amoxicillin 500 mg',
          genericName: 'Amoxicillin',
          category: 'Antibiotics',
          branch: 'Main Clinic Store',
          supplierName: 'EPSS Pharma',
          batchNumber: 'B-EXP-01',
          expiryYmd: '2026-12-10',
          daysRemaining: -14,
          availableQuantity: 5,
          unit: 'CAP',
          purchasePrice: 200,
          purchaseValueAtRisk: 1000,
          expiryStatus: 'EXPIRED',
        },
        {
          _id: 'b2',
          medicineName: 'Ibuprofen 400 mg',
          genericName: 'Ibuprofen',
          category: 'Analgesics',
          branch: 'Main Clinic Store',
          supplierName: '',
          batchNumber: 'B-CRIT-02',
          expiryYmd: '2026-12-28',
          daysRemaining: 4,
          availableQuantity: 10,
          unit: 'TAB',
          purchasePrice: 50,
          purchaseValueAtRisk: 500,
          expiryStatus: 'CRITICAL',
        },
      ],
      filters: { categories: ['Antibiotics', 'Analgesics'], branches: ['Main Clinic Store'] },
      meta: { page: 1, limit: 15, total: 2, totalPages: 1 },
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <SocketProvider>
            <ExpiryAlertsSection />
          </SocketProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(await screen.findByTestId('admin-expiry-alerts-section')).toBeInTheDocument();
    expect(screen.getByText('Expired Drugs (1)')).toBeInTheDocument();
    expect(screen.getByText('Expiring Drugs (1)')).toBeInTheDocument();
    expect(screen.getByText('1,500.00 ETB')).toBeInTheDocument();
    expect(screen.getByText(/Count Definitions:/i)).toBeInTheDocument();

    // Verify View Details action is available on each batch card and Quick Info expands inline metadata
    expect(screen.getAllByRole('button', { name: /View Details/i }).length).toBeGreaterThanOrEqual(2);
    const detailBtns = screen.getAllByRole('button', { name: 'Quick Info' });
    fireEvent.click(detailBtns[0]);
    expect(screen.getByText('EPSS Pharma')).toBeInTheDocument();
    expect(screen.getAllByText('Antibiotics').length).toBeGreaterThanOrEqual(2);

    // Switch to Table View
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('B-EXP-01')).toBeInTheDocument();
  });
});
