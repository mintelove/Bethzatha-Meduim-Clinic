import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import GlassDateFilterBar from '../components/glass/GlassDateFilterBar';
import MainLayout from '../layouts/DashboardLayout';
import ConsultationWorkspacePage from '../pages/opd/ConsultationWorkspacePage';
import { labService } from '../services/lab.service';
import { opdService } from '../services/opd.service';
import { receptionService } from '../services/reception.service';

let currentUser = { _id: 'lab-1', role: 'LABORATORY', displayName: 'Lab Tech', username: 'lab' };
let mockSocketCtx = { socket: null, connected: false, reconnectCount: 0 };

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => opts?.defaultValue || key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: currentUser, logout: vi.fn() }),
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'dark', toggleTheme: vi.fn() }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => mockSocketCtx,
}));

vi.mock('../context/TransferSuccessContext', () => ({
  useTransferSuccess: () => ({ showTransferSuccess: vi.fn() }),
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    listNotifications: vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0 }),
    markAllNotificationsRead: vi.fn().mockResolvedValue({}),
    getOpdDoctors: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../services/advanced.service', () => ({
  advancedService: { markNotificationRead: vi.fn().mockResolvedValue({}) },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getStockOverview: vi.fn().mockResolvedValue({ items: [] }),
    searchPatients: vi.fn().mockResolvedValue({ patients: [] }),
  },
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getQueue: vi.fn(),
    getVisitById: vi.fn(),
    getLabCatalog: vi.fn().mockResolvedValue({ categories: [], tests: [] }),
    getPatientClinicalHistory: vi.fn(),
    getVisitLabResults: vi.fn().mockResolvedValue([]),
    getRecentLabReports: vi.fn().mockResolvedValue([]),
    listUltrasoundRequests: vi.fn().mockResolvedValue([]),
    getPrescriptionDraft: vi.fn().mockResolvedValue(null),
  },
}));

describe('Digital Prescription Default Quantity, Fallback Payment Toast & Multi-Interval Date Filter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    currentUser = { _id: 'lab-1', role: 'LABORATORY', displayName: 'Lab Tech', username: 'lab' };
    mockSocketCtx = { socket: null, connected: false, reconnectCount: 0 };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('defaults newly added Digital Prescription quantity to 1 (not 10) and allows manual editing', async () => {
    currentUser = { _id: 'doc-1', role: 'OPD_DOCTOR', displayName: 'Dr One', username: 'opd' };
    const pat = { _id: 'pat-rx', patientCode: 'BMC-RX1', fullName: 'Rx Test Patient', sex: 'MALE', ageYears: 30, phone: '0911000011' };
    const visit = { _id: 'vis-rx', visitNumber: 'VIS-RX1', tokenNumber: 1, status: 'IN_CONSULTATION', patientId: pat };

    opdService.getQueue.mockResolvedValue([visit]);
    opdService.getVisitById.mockResolvedValue(visit);
    opdService.getPatientClinicalHistory.mockResolvedValue({ patient: pat, visitTimeline: [] });
    receptionService.getStockOverview.mockResolvedValue({
      items: [
        {
          _id: 'med-1',
          medicineName: 'Amoxicillin 500 mg',
          genericName: 'Amoxicillin',
          strength: '500 mg',
          dosageForm: 'CAPSULE',
          availableQuantity: 25,
          sellingPrice: 300,
          isActive: true,
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/opd/consultation/vis-rx?tab=prescription']}>
        <Routes>
          <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage initialTab="prescription" />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Rx Test Patient/i).length).toBeGreaterThan(0);
    });

    // Option A is selected by default; switch to Option B to verify existing default quantity = 1
    expect(screen.getByTestId('rx-option-a-tab')).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByTestId('rx-option-b-tab'));

    // Check default quantity input starts at 1
    const qtyInputs = screen.getAllByLabelText(/opd\.rx\.quantity|Quantity/i);
    expect(qtyInputs.length).toBeGreaterThan(0);
    expect(qtyInputs[0].value).toBe('1');

    // Doctor can manually change quantity to 12
    fireEvent.change(qtyInputs[0], { target: { value: '12' } });
    expect(qtyInputs[0].value).toBe('12');
  });

  it('GlassDateFilterBar supports Multiple Date Intervals, validates invalid ranges, and clears to ALL', () => {
    const onChange = vi.fn();
    render(
      <GlassDateFilterBar
        defaultPreset="ALL"
        clearPreset="ALL"
        value={{ preset: 'ALL', singleDate: '2026-12-19', startDate: '2026-12-19', endDate: '2026-12-19', dateRanges: [{ startDate: '2026-12-19', endDate: '2026-12-19' }] }}
        onChange={onChange}
      />
    );

    // Select MULTIPLE_RANGES
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'MULTIPLE_RANGES' } });

    // Add second interval
    fireEvent.click(screen.getByRole('button', { name: /Add Interval/i }));
    expect(screen.getByLabelText('Interval 2 Start')).toBeTruthy();

    // Set invalid interval 1 (start > end) -> validation error blocks onChange
    fireEvent.change(screen.getByLabelText('Interval 1 Start'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Interval 1 End'), { target: { value: '2026-12-05' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Filter/i }));
    expect(screen.getByRole('alert').textContent).toMatch(/cannot be after end date/i);
    expect(onChange).not.toHaveBeenCalled();

    // Fix interval 1 and set interval 2
    fireEvent.change(screen.getByLabelText('Interval 1 Start'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Interval 1 End'), { target: { value: '2026-12-03' } });
    fireEvent.change(screen.getByLabelText('Interval 2 Start'), { target: { value: '2026-12-12' } });
    fireEvent.change(screen.getByLabelText('Interval 2 End'), { target: { value: '2026-12-14' } });

    fireEvent.click(screen.getByRole('button', { name: /Apply Filter/i }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].preset).toBe('MULTIPLE_RANGES');
    expect(onChange.mock.calls[0][0].dateRanges).toEqual([
      { startDate: '2026-12-01', endDate: '2026-12-03' },
      { startDate: '2026-12-12', endDate: '2026-12-14' },
    ]);

    // Clear filter resets to ALL
    fireEvent.click(screen.getByRole('button', { name: /Clear Filter/i }));
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1][0].preset).toBe('ALL');
  });

  it('MainLayout fallback polling delivers deduplicated top-right payment toast when Socket.IO is disconnected', async () => {
    vi.useFakeTimers();
    const freshTs = new Date().toISOString();
    labService.listNotifications
      .mockResolvedValueOnce({ notifications: [], unreadCount: 0 })
      .mockResolvedValue({
        notifications: [
          {
            _id: 'n-pay-1',
            type: 'PAYMENT',
            isRead: false,
            createdAt: freshTs,
            metadata: {
              eventId: 'pay:fallback-001',
              paymentId: 'fallback-001',
              invoiceCategory: 'LABORATORY',
              status: 'PAID',
              paymentStatus: 'PAID',
              patientName: 'Fallback Patient',
              patientCode: 'BMC-FB-01',
              investigationNames: ['Blood Film'],
              amountPaid: 60,
              currency: 'ETB',
            },
          },
        ],
        unreadCount: 1,
      });

    render(
      <MemoryRouter initialEntries={['/lab/requests']}>
        <MainLayout departmentLabel="Lab" navItems={[]}>
          <div>Lab Content</div>
        </MainLayout>
      </MemoryRouter>
    );

    // Advance 10.5s for fallback poll while socket is disconnected
    await act(async () => {
      vi.advanceTimersByTime(10500);
      await Promise.resolve();
    });

    const toasts = screen.getAllByTestId('payment-success-toast');
    expect(toasts).toHaveLength(1);
    expect(toasts[0].textContent).toContain('Fallback Patient');
    expect(toasts[0].textContent).toContain('60.00 ETB');

    // Subsequent poll with the SAME eventId must NOT create a duplicate toast
    await act(async () => {
      vi.advanceTimersByTime(10500);
      await Promise.resolve();
    });
    expect(screen.queryAllByTestId('payment-success-toast').length).toBeLessThanOrEqual(1);
  });
});
