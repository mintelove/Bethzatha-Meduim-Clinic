import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import LabDashboardPage from '../pages/lab/LabDashboardPage';
import LabWorkspacePage from '../pages/lab/LabWorkspacePage';
import { labService } from '../services/lab.service';

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    getDashboard: vi.fn(),
    listRequests: vi.fn(),
    getRequestDetails: vi.fn(),
    collectSample: vi.fn(),
    startTesting: vi.fn(),
    saveResult: vi.fn(),
    finalizeReport: vi.fn(),
    amendResult: vi.fn(),
    getOpdDoctors: vi.fn().mockResolvedValue([]),
  },
}));

describe('Phase 5 Frontend: Laboratory & Radiology Dashboard and Workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders LabDashboardPage with all 8 KPI cards and request queue', async () => {
    labService.getDashboard.mockResolvedValue({
      newRequestsCount: 3,
      awaitingPaymentCount: 2,
      paymentConfirmedCount: 4,
      awaitingSampleCount: 1,
      sampleCollectedCount: 5,
      inTestingCount: 2,
      resultsPendingCount: 7,
      completedReportsCount: 11,
    });
    labService.listRequests.mockResolvedValue({
      requests: [
        {
          _id: 'req1',
          requestNumber: 'LAB-20261210-0001',
          paymentStatus: 'UNPAID',
          workflowStatus: 'REQUESTED',
          patientId: { patientCode: 'BMC-000001', fullName: 'Rahel Desta' },
          visitId: { visitNumber: 'VIS-20261210-0001' },
          orderedByDoctorId: { displayName: 'OPD Physician' },
          invoiceId: { invoiceNumber: 'INV-20261210-0002' },
          items: [{ testNameSnapshotEn: 'Complete Blood Count (CBC)' }],
        },
      ],
      filterOptions: { doctors: [], tests: [] },
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <LabDashboardPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('11')).toBeInTheDocument();
      expect(screen.getByText('Rahel Desta')).toBeInTheDocument();
      expect(screen.getByText('UNPAID')).toBeInTheDocument();
    });
  });

  it('renders LabWorkspacePage payment lock on unpaid request and unlocks Radiology + Lab inputs when paid', async () => {
    labService.getRequestDetails.mockResolvedValueOnce({
      _id: 'req1',
      requestNumber: 'LAB-20261210-0001',
      paymentStatus: 'UNPAID',
      workflowStatus: 'REQUESTED',
      patientId: { patientCode: 'BMC-000001', fullName: 'Rahel Desta' },
      visitId: { visitNumber: 'VIS-20261210-0001' },
      orderedByDoctorId: { displayName: 'OPD Physician' },
      invoiceId: { invoiceNumber: 'INV-20261210-0002', status: 'UNPAID' },
      items: [],
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/lab/requests/req1']}>
        <ThemeProvider>
          <Routes>
            <Route path="/lab/requests/:requestId" element={<LabWorkspacePage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Payment Verification Required/i).length).toBeGreaterThanOrEqual(1);
    });
    unmount();

    labService.getRequestDetails.mockResolvedValueOnce({
      _id: 'req2',
      requestNumber: 'LAB-20261210-0002',
      paymentStatus: 'PAID',
      workflowStatus: 'IN_TESTING',
      patientId: { patientCode: 'BMC-000001', fullName: 'Rahel Desta' },
      visitId: { visitNumber: 'VIS-20261210-0001' },
      orderedByDoctorId: { displayName: 'OPD Physician' },
      invoiceId: { invoiceNumber: 'INV-20261210-0003', status: 'PAID' },
      items: [
        {
          _id: 'it1',
          testCodeSnapshot: 'CBC',
          testNameSnapshotEn: 'Complete Blood Count (CBC)',
          departmentTypeSnapshot: 'LABORATORY',
          testTypeId: {
            parameterTemplates: [
              { key: 'wbc', labelEn: 'WBC', unit: '10^9/L', referenceRangeText: '4.0 - 11.0', inputType: 'NUMBER', minNormal: 4, maxNormal: 11 },
            ],
          },
          result: null,
        },
        {
          _id: 'it2',
          testCodeSnapshot: 'US-ABD',
          testNameSnapshotEn: 'Abdominal Ultrasound',
          departmentTypeSnapshot: 'RADIOLOGY',
          testTypeId: { parameterTemplates: [] },
          result: null,
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/lab/requests/req2']}>
        <ThemeProvider>
          <Routes>
            <Route path="/lab/requests/:requestId" element={<LabWorkspacePage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Payment Verified/i)).toBeInTheDocument();
      expect(screen.getByText('Complete Blood Count (CBC)')).toBeInTheDocument();
      expect(screen.getByText('Findings')).toBeInTheDocument();
      expect(screen.getByText('Impression')).toBeInTheDocument();
    });
  });

  it('restores saved Lab draft values cleanly and allows selecting specific OPD doctors before Finalize and Send Report', async () => {
    labService.getOpdDoctors.mockResolvedValueOnce([
      { _id: 'doc1', username: 'opd1', displayName: 'OPD 1' },
      { _id: 'doc2', username: 'opd2', displayName: 'OPD 2' },
    ]);
    labService.getRequestDetails.mockResolvedValue({
      _id: 'req-draft',
      requestNumber: 'LAB-20261214-0099',
      paymentStatus: 'PAID',
      workflowStatus: 'IN_TESTING',
      patientId: { patientCode: 'BMC-000010', fullName: 'Mekdes Alemu' },
      visitId: { visitNumber: 'VIS-20261214-0005' },
      orderedByDoctorId: { _id: 'doc1', displayName: 'OPD 1' },
      invoiceId: { invoiceNumber: 'INV-20261214-0010', status: 'PAID' },
      items: [
        {
          _id: 'it-cbc',
          testCodeSnapshot: 'CBC',
          testNameSnapshotEn: 'Complete Blood Count (CBC)',
          departmentTypeSnapshot: 'LABORATORY',
          testTypeId: {
            parameterTemplates: [
              { key: 'wbc', labelEn: 'WBC', unit: '10^9/L', referenceRangeText: '4.0 - 11.0', inputType: 'NUMBER', minNormal: 4, maxNormal: 11 },
            ],
          },
          result: {
            _id: 'res1',
            resultStatus: 'DRAFT',
            version: 2,
            lastSavedAt: new Date().toISOString(),
            enteredBy: { displayName: 'Lab Tech' },
            lastModifiedBy: { displayName: 'Lab Tech' },
            parameters: [
              { key: 'wbc', label: 'WBC', value: '11.8', unit: '10^9/L', referenceRange: '4.0 - 11.0', flag: 'HIGH', comment: '' },
            ],
            interpretation: 'Saved draft note',
          },
        },
      ],
    });
    labService.finalizeReport.mockResolvedValueOnce({
      labRequest: { _id: 'req-draft', workflowStatus: 'RESULTS_READY', deliverySummaryText: 'Final laboratory report successfully sent to OPD 1.' },
      message: 'Final laboratory report successfully sent to OPD 1.',
    });

    render(
      <MemoryRouter initialEntries={['/lab/requests/req-draft']}>
        <ThemeProvider>
          <Routes>
            <Route path="/lab/requests/:requestId" element={<LabWorkspacePage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Resume Saved Draft/i)).toBeInTheDocument();
      expect(screen.getByDisplayValue('11.8')).toBeInTheDocument();
      expect(screen.getByDisplayValue('Saved draft note')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Send Final Report To/i), { target: { value: 'SELECTED' } });
    expect(screen.getByText('OPD 1')).toBeInTheDocument();
    expect(screen.getByText('OPD 2')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('review-send-opd-btn'));
    fireEvent.click(screen.getByTestId('confirm-send-opd-btn'));
    await waitFor(() => {
      expect(labService.finalizeReport).toHaveBeenCalledWith('req-draft', {
        recipientMode: 'SELECTED',
        recipientDoctorIds: ['doc1'],
      });
      expect(screen.getByText(/Final laboratory report successfully sent to OPD 1/i)).toBeInTheDocument();
    });
  });
});
