import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import AdminDashboardPage from '../pages/admin/AdminDashboardPage';
import FinancialOperationalReportsPage from '../pages/admin/FinancialOperationalReportsPage';
import ClinicSettingsPage from '../pages/admin/ClinicSettingsPage';
import { adminService } from '../services/admin.service';

vi.mock('../services/admin.service', () => ({
  adminService: {
    getDashboard: vi.fn(),
    getFinancialReport: vi.fn(),
    getOperationalReport: vi.fn(),
    getSettings: vi.fn(),
  },
}));

describe('Phase 7 Frontend: Admin Dashboard, Charts, Reports & Settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders AdminDashboardPage with Patient/OPD/Lab/Finance/Inventory KPIs and 7 charts', async () => {
    adminService.getDashboard.mockResolvedValue({
      currency: 'ETB',
      patientStats: { totalPatients: 42, todaysRegistrations: 3, totalVisits: 65, waitingPatients: 4, completedVisits: 50 },
      opdStats: { totalConsultations: 52, todaysConsultations: 3, pendingConsultations: 4, investigationRequests: 19 },
      labStats: { totalTests: 28, pendingTests: 5, completedTests: 23, testsAwaitingPayment: 2, testsAwaitingResults: 3 },
      financialStats: {
        todaysCollectedRevenue: 1450,
        weeklyCollectedRevenue: 6200,
        monthlyCollectedRevenue: 24500,
        laboratoryRevenue: 9800,
        medicineRevenue: 7600,
        outstandingInvoicesCount: 2,
        outstandingInvoicesBalance: 600,
      },
      inventoryStats: { totalMedicineTypes: 18, lowStockItems: 3, expiringMedicines: 2, expiredMedicines: 1 },
      charts: {
        dailyRevenue: [{ label: '12-10', value: 1450 }],
        weeklyRevenue: [{ label: '12-07', value: 6200 }],
        monthlyRevenue: [{ label: '2026-12', value: 24500 }],
        patientRegistrationTrends: [{ label: '12-10', value: 3 }],
        laboratoryTestPopularity: [{ label: 'CBC', value: 12 }],
        medicineDispensingTrends: [{ label: '12-10', value: 30 }],
        revenueByCategory: [{ label: 'LABORATORY', value: 9800 }],
      },
    });

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('1450.00 ETB')).toBeInTheDocument();
    });
    expect(screen.getByText('Daily Collected Revenue (14 Days)')).toBeInTheDocument();
    expect(screen.getByText('Laboratory Test Popularity')).toBeInTheDocument();
  });

  it('renders FinancialOperationalReportsPage and ClinicSettingsPage cleanly', async () => {
    adminService.getFinancialReport.mockResolvedValue({
      currency: 'ETB',
      overall: { totalCollectedRevenue: 500, totalInvoicedAmount: 800, paidInvoicesCount: 2, unpaidInvoicesCount: 1, refundsCount: 0, refundsTotal: 0, cashierTransactions: [] },
      laboratory: { collectedRevenue: 350, invoicedAmount: 350, outstandingBalance: 0, revenueByTestType: [] },
      medicine: { collectedRevenue: 150, invoicedAmount: 150, outstandingBalance: 0, revenueByMedicine: [] },
    });
    adminService.getSettings.mockResolvedValue({
      clinicNameEn: 'Betezata Medium Clinic',
      clinicNameAm: 'ቤተዛታ መካከለኛ ክሊኒክ',
      address: 'Addis Ababa',
      currency: 'ETB',
      timezone: 'Africa/Addis_Ababa',
      defaultLanguage: 'en',
      defaultTheme: 'dark',
      patientIdPrefix: 'BMC',
      appointmentSlotMinutes: 30,
      registrationFee: 100,
      consultationFee: 200,
      expiryAlertDays: 60,
      enabledPaymentMethods: ['CASH', 'TELEBIRR'],
    });

    const { unmount } = render(
      <MemoryRouter>
        <FinancialOperationalReportsPage />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText('500.00 ETB')).toBeInTheDocument();
    });
    unmount();

    render(
      <MemoryRouter>
        <ClinicSettingsPage />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByDisplayValue('Betezata Medium Clinic')).toBeInTheDocument();
    });
  });
});
