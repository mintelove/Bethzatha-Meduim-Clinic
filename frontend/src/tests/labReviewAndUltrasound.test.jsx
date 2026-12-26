import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import LabWorkspacePage from '../pages/lab/LabWorkspacePage';
import OpdDashboardShell from '../pages/dashboards/OpdDashboardShell';
import OpdUltrasoundPage from '../pages/opd/OpdUltrasoundPage';
import { labService } from '../services/lab.service';
import { opdService } from '../services/opd.service';
import { receptionService } from '../services/reception.service';

vi.mock('../context/AuthContext', () => ({
  ROLE_HOME_PATHS: { OPD_DOCTOR: '/opd', SYSTEM_ADMIN: '/admin' },
  useAuth: () => ({
    user: { _id: 'u-1', username: 'Doctor', displayName: 'Dr. Dawit', role: 'OPD_DOCTOR' },
    logout: vi.fn(),
  }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, unreadCount: 0, notifications: [] }),
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    getRequestDetails: vi.fn(),
    getOpdDoctors: vi.fn(),
    saveResult: vi.fn(),
    finalizeReport: vi.fn(),
    collectSample: vi.fn(),
    startTesting: vi.fn(),
    downloadReportPdf: vi.fn(),
  },
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getDashboard: vi.fn(),
    getQueue: vi.fn(),
    getPatientClinicalHistory: vi.fn(),
    getUltrasoundExamTypes: vi.fn(),
    getUltrasoundMeta: vi.fn(),
    listUltrasoundTemplates: vi.fn(),
    listUltrasoundReports: vi.fn(),
    createUltrasoundReport: vi.fn(),
    updateUltrasoundReport: vi.fn(),
    amendUltrasoundReport: vi.fn(),
    downloadUltrasoundPdf: vi.fn(),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    searchPatients: vi.fn(),
  },
}));

describe('Color-Coded Lab Review Popup, OPD Sidebar Order & Ultrasound Module', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('auto-flags HIGH/LOW/NORMAL/CRITICAL_HIGH/PENDING, opens transparent review popup via Review & Send to OPD, and finalizes only upon confirmation', async () => {
    labService.getOpdDoctors.mockResolvedValue([
      { _id: 'doc-1', username: 'OPD doctor', displayName: 'OPD Physician' },
    ]);
    labService.getRequestDetails.mockResolvedValue({
      _id: 'req-1',
      requestNumber: 'LAB-20261217-0010',
      workflowStatus: 'IN_TESTING',
      paymentStatus: 'PAID',
      invoiceId: { status: 'PAID' },
      patientId: { _id: 'p-1', patientCode: 'BMC-000101', fullName: 'Mekdes Hailu', sex: 'FEMALE', ageYears: 29 },
      visitId: { _id: 'v-1', visitNumber: 'VIS-20261217-0010' },
      orderedByDoctorId: { _id: 'doc-1', username: 'OPD doctor', displayName: 'OPD Physician' },
      items: [
        {
          _id: 'item-1',
          testCodeSnapshot: 'CBC',
          testNameSnapshotEn: 'CBC (Complete Blood Count)',
          departmentTypeSnapshot: 'LABORATORY',
          unitPriceSnapshot: 300,
          isPackageSnapshot: true,
          includedComponentsSnapshot: ['Total WBC', 'Hemoglobin', 'Platelet Count'],
          testTypeId: {
            categoryId: { nameEn: 'CBC (Complete Blood Count)' },
            parameterTemplates: [
              { key: 'wbc', labelEn: 'Total WBC', unit: '10^9/L', referenceRangeText: '4.0 - 11.0', minNormal: 4, maxNormal: 11, criticalMin: 2, criticalMax: 30, inputType: 'NUMBER' },
              { key: 'hgb', labelEn: 'Hemoglobin', unit: 'g/dL', referenceRangeText: '12.0 - 16.0', minNormal: 12, maxNormal: 16, inputType: 'NUMBER' },
              { key: 'plt', labelEn: 'Platelet Count', unit: '10^9/L', referenceRangeText: '150 - 450', minNormal: 150, maxNormal: 450, inputType: 'NUMBER' },
            ],
          },
          result: null,
        },
      ],
    });
    labService.saveResult.mockResolvedValue({ version: 1, resultStatus: 'DRAFT', updatedAt: new Date().toISOString() });
    labService.finalizeReport.mockResolvedValue({ message: 'Report sent to OPD Physician' });

    render(
      <MemoryRouter initialEntries={['/lab/requests/req-1']}>
        <ThemeProvider>
          <Routes>
            <Route path="/lab/requests/:requestId" element={<LabWorkspacePage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText('CBC (Complete Blood Count)').length).toBeGreaterThan(0);
    });

    const inputs = screen.getAllByPlaceholderText('Enter value...');
    expect(screen.getAllByText('PENDING').length).toBeGreaterThanOrEqual(3);

    // Enter WBC 35 (CRITICAL_HIGH), Hemoglobin 10 (LOW), Platelet Count 250 (NORMAL)
    fireEvent.change(inputs[0], { target: { value: '35' } });
    fireEvent.change(inputs[1], { target: { value: '10' } });
    fireEvent.change(inputs[2], { target: { value: '250' } });

    expect(screen.getAllByText('CRITICAL HIGH').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('LOW').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('NORMAL').length).toBeGreaterThanOrEqual(2);

    // Clicking Review & Send to OPD opens modal without finalizing yet
    fireEvent.click(screen.getByTestId('review-send-opd-btn'));
    expect(screen.getByText(/Review Diagnostic Report — LAB-20261217-0010/i)).toBeInTheDocument();
    expect(labService.finalizeReport).not.toHaveBeenCalled();

    // Confirm & Send to OPD finalizes & notifies OPD
    fireEvent.click(screen.getByTestId('confirm-send-opd-btn'));
    await waitFor(() => {
      expect(labService.finalizeReport).toHaveBeenCalledWith('req-1', expect.any(Object));
    });
  });

  it('places Ultrasound Examination directly before Investigation Requests in OPD sidebar and creates/finalizes ultrasound reports', async () => {
    opdService.getDashboard.mockResolvedValue({
      waitingCount: 0,
      inConsultationCount: 0,
      awaitingInvestigationCount: 0,
      awaitingLabResultsCount: 0,
      completedConsultationsCount: 0,
      liveQueue: [],
      commandCenter: {},
    });
    opdService.getQueue.mockResolvedValue([
      { _id: 'v-1', visitNumber: 'VIS-1', tokenNumber: 1, status: 'IN_CONSULTATION', patientId: { _id: 'p-1', fullName: 'Hanna Tesfaye' } },
    ]);
    opdService.getUltrasoundExamTypes.mockResolvedValue(['Abdominal Ultrasound', 'Pelvic Ultrasound']);
    opdService.getUltrasoundMeta.mockResolvedValue({
      types: ['Abdominal Ultrasound', 'Pelvic Ultrasound'],
      clinicInfo: { clinicNameEn: 'Betezata Medium Clinic' },
    });
    opdService.listUltrasoundTemplates.mockResolvedValue([]);
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: { _id: 'p-1', fullName: 'Hanna Tesfaye', patientCode: 'BMC-000010', sex: 'FEMALE', ageYears: 28 },
      visitTimeline: [{ visit: { _id: 'v-1', visitNumber: 'VIS-1', status: 'IN_CONSULTATION', createdAt: new Date().toISOString() } }],
    });
    opdService.listUltrasoundReports.mockResolvedValue([]);
    opdService.createUltrasoundReport.mockResolvedValue({
      _id: 'us-1',
      reportNumber: 'US-20261217-0001',
      examinationType: 'Abdominal Ultrasound',
      reportStatus: 'FINALIZED',
      version: 1,
      findings: 'Normal liver and gallbladder.',
      impression: 'Normal study.',
      patientId: { _id: 'p-1', fullName: 'Hanna Tesfaye', patientCode: 'BMC-000010' },
      visitId: { _id: 'v-1', visitNumber: 'VIS-1' },
    });

    // Verify exact OPD sidebar item ordering
    render(
      <MemoryRouter initialEntries={['/opd']}>
        <ThemeProvider>
          <OpdDashboardShell />
        </ThemeProvider>
      </MemoryRouter>
    );

    const links = await waitFor(() => screen.getAllByRole('link'));
    const hrefs = links.map((l) => l.getAttribute('href') || '');
    const idxConsult = hrefs.indexOf('/opd/consultation');
    const idxUltra = hrefs.indexOf('/opd/ultrasound');
    const idxInv = hrefs.indexOf('/opd/investigations');
    const idxResults = hrefs.indexOf('/opd/lab-results');
    expect(idxConsult).toBeGreaterThanOrEqual(0);
    expect(idxUltra).toBe(idxConsult + 1);
    expect(idxInv).toBe(idxUltra + 1);
    expect(idxResults).toBe(idxInv + 1);

    // Render OpdUltrasoundPage & save finalized report
    render(
      <MemoryRouter initialEntries={['/opd/ultrasound?patientId=p-1&visitId=v-1']}>
        <ThemeProvider>
          <OpdUltrasoundPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Ultrasound Examination & Clinical Reporting/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText(/Document detailed anatomical & sonographic findings/i), {
      target: { value: 'Normal liver and gallbladder.' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Concise diagnostic impression/i), {
      target: { value: 'Normal study.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Finalize Ultrasound Report/i }));

    await waitFor(() => {
      expect(opdService.createUltrasoundReport).toHaveBeenCalledWith(
        expect.objectContaining({
          patientId: 'p-1',
          visitId: 'v-1',
          examinationType: 'Abdominal Ultrasound',
          findings: 'Normal liver and gallbladder.',
          impression: 'Normal study.',
          reportStatus: 'FINALIZED',
        })
      );
    });
  });
});
