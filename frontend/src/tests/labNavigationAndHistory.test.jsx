import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import { TransferSuccessProvider } from '../context/TransferSuccessContext';
import LabDashboardShell from '../pages/dashboards/LabDashboardShell';
import LabPreviousResultsPage from '../pages/lab/LabPreviousResultsPage';
import { labService } from '../services/lab.service';
import { advancedService } from '../services/advanced.service';
import { transferService } from '../services/transfer.service';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'lab-1', username: 'Laboratory', displayName: 'Lab Technician', role: 'LABORATORY' },
    logout: vi.fn(),
  }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    getDashboard: vi.fn(),
    listRequests: vi.fn(),
    listHistoricalReports: vi.fn(),
    searchHistoryPatients: vi.fn(),
    getRequestDetails: vi.fn(),
    collectSample: vi.fn(),
    startTesting: vi.fn(),
    saveResult: vi.fn(),
    finalizeReport: vi.fn(),
    amendResult: vi.fn(),
    returnForPayment: vi.fn(),
    downloadReportPdf: vi.fn(),
    getOpdDoctors: vi.fn().mockResolvedValue([]),
    listNotifications: vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0 }),
    markAllNotificationsRead: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock('../services/advanced.service', () => ({
  advancedService: {
    search: vi.fn().mockResolvedValue({ data: { items: [], allowedEntities: ['PATIENTS'] }, meta: { page: 1, totalPages: 1, total: 0 } }),
    markNotificationRead: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock('../services/transfer.service', () => ({
  transferService: {
    getIncomingArrivals: vi.fn().mockResolvedValue({ newArrivals: [], unacknowledgedCount: 0 }),
    acknowledgeTransfer: vi.fn().mockResolvedValue({}),
  },
}));

describe('Laboratory/Radiology Navigation & Previous Results Search', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    labService.getDashboard.mockResolvedValue({
      newRequestsCount: 2,
      awaitingPaymentCount: 1,
      paymentConfirmedCount: 3,
      awaitingSampleCount: 1,
      sampleCollectedCount: 1,
      inTestingCount: 1,
      resultsPendingCount: 2,
      completedReportsCount: 5,
      savedDraftsCount: 1,
      returnedForCorrectionCount: 0,
      commandCenter: null,
    });
    labService.listRequests.mockResolvedValue({
      requests: [],
      filterOptions: { doctors: [], tests: [] },
    });
    labService.listHistoricalReports.mockResolvedValue({
      reports: [],
      filterOptions: { tests: [] },
      meta: { page: 1, totalPages: 1, total: 0 },
    });
    labService.searchHistoryPatients.mockResolvedValue({ patients: [] });
  });

  it('renders a distinct dedicated page and accurate active highlight for every Lab sidebar item', async () => {
    render(
      <MemoryRouter initialEntries={['/lab']}>
        <ThemeProvider>
          <TransferSuccessProvider>
            <Routes>
              <Route path="/lab/*" element={<LabDashboardShell />} />
            </Routes>
          </TransferSuccessProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    // 1. Overview (/lab)
    await waitFor(() => {
      expect(screen.getByText(/Active Laboratory & Radiology Pipeline/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');

    // 2. Test Requests (/lab/requests)
    fireEvent.click(screen.getByRole('link', { name: 'Test Requests' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Active Test Requests Queue' })).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Test Requests' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current', 'page');

    // 3. Sample Collection (/lab/samples)
    fireEvent.click(screen.getByRole('link', { name: 'Sample Collection' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Sample Collection & Imaging Intake' })).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Sample Collection' })).toHaveAttribute('aria-current', 'page');

    // 4. Result Entry (/lab/results)
    fireEvent.click(screen.getByRole('link', { name: 'Result Entry' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Result Entry & Pending Finalization' })).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Result Entry' })).toHaveAttribute('aria-current', 'page');

    // 5. Previous Lab Results (/lab/reports)
    fireEvent.click(screen.getByRole('link', { name: 'Previous Lab Results' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Previous Laboratory & Radiology Results' })).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Previous Lab Results' })).toHaveAttribute('aria-current', 'page');

    // 6. Search (/lab/search)
    fireEvent.click(screen.getByRole('link', { name: 'Search' }));
    await waitFor(() => {
      expect(screen.getByText(/Laboratory & Radiology View:/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('aria-current', 'page');
  });

  it('supports direct route reload on /lab/reports without falling back to Overview', async () => {
    render(
      <MemoryRouter initialEntries={['/lab/reports?date=2026-12-10']}>
        <ThemeProvider>
          <TransferSuccessProvider>
            <Routes>
              <Route path="/lab/*" element={<LabDashboardShell />} />
            </Routes>
          </TransferSuccessProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Previous Laboratory & Radiology Results' })).toBeInTheDocument();
      expect(labService.listHistoricalReports).toHaveBeenCalledWith(
        expect.objectContaining({ date: '2026-12-10' })
      );
    });
  });

  it('searches by patient name autocomplete & date range, and opens full Lab + Radiology report modal', async () => {
    labService.searchHistoryPatients.mockResolvedValue({
      patients: [
        { _id: 'pat-1', patientCode: 'BMC-000056', fullName: 'Bereket Dawit', sex: 'MALE', ageYears: 34, finalizedReportsCount: 2 },
      ],
    });
    labService.listHistoricalReports
      .mockResolvedValueOnce({
        reports: [
          {
            _id: 'req-cbc',
            requestNumber: 'LAB-20261210-0001',
            createdAt: '2026-12-10T08:00:00.000Z',
            finalizedAt: '2026-12-10T10:15:00.000Z',
            departmentTypes: ['LABORATORY'],
            reportStatusLabel: 'FINALIZED',
            patientId: { _id: 'pat-1', fullName: 'Bereket Dawit', patientCode: 'BMC-000056' },
            visitId: { visitNumber: 'VIS-20261210-0001' },
            items: [{ _id: 'it-1', testNameSnapshotEn: 'CBC (Complete Blood Count)', departmentTypeSnapshot: 'LABORATORY' }],
            resultSummaryText: 'CBC: Total WBC: 6.8 10^9/L (NORMAL)',
          },
          {
            _id: 'req-rad',
            requestNumber: 'RAD-20261215-0002',
            createdAt: '2026-12-15T09:00:00.000Z',
            finalizedAt: '2026-12-15T11:30:00.000Z',
            departmentTypes: ['RADIOLOGY'],
            reportStatusLabel: 'AMENDED',
            hasAmendments: true,
            patientId: { _id: 'pat-2', fullName: 'Selamawit Bekele', patientCode: 'BMC-000077' },
            visitId: { visitNumber: 'VIS-20261215-0002' },
            items: [{ _id: 'it-2', testNameSnapshotEn: 'Chest X-Ray PA', departmentTypeSnapshot: 'RADIOLOGY' }],
            resultSummaryText: 'Chest X-Ray PA: Normal Chest Radiograph',
          },
        ],
        filterOptions: { tests: [{ _id: 't-1', nameEn: 'CBC (Complete Blood Count)' }] },
        meta: { page: 1, totalPages: 1, total: 2 },
      })
      .mockResolvedValue({
        reports: [
          {
            _id: 'req-cbc',
            requestNumber: 'LAB-20261210-0001',
            createdAt: '2026-12-10T08:00:00.000Z',
            finalizedAt: '2026-12-10T10:15:00.000Z',
            departmentTypes: ['LABORATORY'],
            reportStatusLabel: 'FINALIZED',
            patientId: { _id: 'pat-1', fullName: 'Bereket Dawit', patientCode: 'BMC-000056' },
            visitId: { visitNumber: 'VIS-20261210-0001' },
            items: [{ _id: 'it-1', testNameSnapshotEn: 'CBC (Complete Blood Count)', departmentTypeSnapshot: 'LABORATORY' }],
            resultSummaryText: 'CBC: Total WBC: 6.8 10^9/L (NORMAL)',
          },
        ],
        filterOptions: { tests: [{ _id: 't-1', nameEn: 'CBC (Complete Blood Count)' }] },
        meta: { page: 1, totalPages: 1, total: 1 },
      });

    labService.getRequestDetails.mockResolvedValue({
      _id: 'req-cbc',
      requestNumber: 'LAB-20261210-0001',
      createdAt: '2026-12-10T08:00:00.000Z',
      completedAt: '2026-12-10T10:15:00.000Z',
      patientId: { _id: 'pat-1', fullName: 'Bereket Dawit', patientCode: 'BMC-000056', sex: 'MALE', ageYears: 34 },
      visitId: { visitNumber: 'VIS-20261210-0001' },
      orderedByDoctorId: { displayName: 'OPD Physician' },
      items: [
        {
          _id: 'it-1',
          testNameSnapshotEn: 'CBC (Complete Blood Count)',
          departmentTypeSnapshot: 'LABORATORY',
          result: {
            resultStatus: 'FINALIZED',
            finalizedAt: '2026-12-10T10:15:00.000Z',
            parameters: [{ key: 'wbc', label: 'Total WBC', value: '6.8', unit: '10^9/L', referenceRange: '4.0 - 11.0', flag: 'NORMAL' }],
            interpretation: 'Within normal limits',
          },
        },
      ],
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <LabPreviousResultsPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Bereket Dawit')).toBeInTheDocument();
      expect(screen.getByText('Selamawit Bekele')).toBeInTheDocument();
    });

    // Type partial patient name and pick from dropdown
    const searchInput = screen.getByLabelText(/Search by patient name/i);
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: 'Berek' } });

    await waitFor(() => {
      expect(screen.getByRole('option', { name: /Bereket Dawit/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('option', { name: /Bereket Dawit/i }));

    await waitFor(() => {
      expect(labService.listHistoricalReports).toHaveBeenCalledWith(
        expect.objectContaining({ patientId: 'pat-1' })
      );
      expect(screen.queryByText('Selamawit Bekele')).not.toBeInTheDocument();
    });

    // Test Date Range filtering
    fireEvent.click(screen.getByRole('button', { name: 'Date Range' }));
    fireEvent.change(screen.getByLabelText('Report start date'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Report end date'), { target: { value: '2026-12-17' } });

    await waitFor(() => {
      expect(labService.listHistoricalReports).toHaveBeenCalledWith(
        expect.objectContaining({
          patientId: 'pat-1',
          startDate: '2026-12-01',
          endDate: '2026-12-17',
        })
      );
    });

    // Open Read-Only Full Report Preview modal
    fireEvent.click(screen.getByRole('button', { name: /View Full Report/i }));
    await waitFor(() => {
      expect(screen.getByText(/Finalized Diagnostic Report — LAB-20261210-0001/i)).toBeInTheDocument();
      expect(screen.getByText(/Read-Only Historical Record/i)).toBeInTheDocument();
      expect(screen.getByText('Within normal limits')).toBeInTheDocument();
    });
  });
});
