import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ReturningPatientsPage from '../pages/reception/ReturningPatientsPage';
import PatientHistoryModal from '../components/common/PatientHistoryModal';
import LabPreviousResultsPage from '../pages/lab/LabPreviousResultsPage';
import { receptionService } from '../services/reception.service';
import { advancedService } from '../services/advanced.service';
import { opdService } from '../services/opd.service';
import { labService } from '../services/lab.service';

const mockNavigate = vi.fn();
const mockShowTransferSuccess = vi.fn();
let mockRole = 'RECEPTIONIST';

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => opts?.defaultValue || key,
  }),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'u1', role: mockRole, displayName: 'Test Staff' } }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../context/TransferSuccessContext', () => ({
  useTransferSuccess: () => ({ showTransferSuccess: mockShowTransferSuccess }),
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    searchPatients: vi.fn(),
    getPatientProfile: vi.fn(),
    getPatientQrCard: vi.fn(),
    reactivatePatientCard: vi.fn(),
    createVisit: vi.fn(),
    updatePatientDemographics: vi.fn(),
    downloadPatientQrCardPdf: vi.fn(),
  },
}));

vi.mock('../services/advanced.service', () => ({
  advancedService: {
    getRolePatientHistory: vi.fn(),
    listAppointments: vi.fn().mockResolvedValue({ data: { appointments: [] } }),
    checkInAppointment: vi.fn(),
    lookupPatientByQr: vi.fn(),
  },
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    startConsultationForPatient: vi.fn(),
  },
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    getOpdDoctors: vi.fn().mockResolvedValue([{ _id: 'doc1', displayName: 'Dr. Dawit', username: 'opd1' }]),
    searchHistoryPatients: vi.fn(),
    listHistoricalReports: vi.fn(),
    getRequestDetails: vi.fn(),
    downloadReportPdf: vi.fn(),
  },
}));

describe('Patient Reactivation, Full Medical History & Previous Lab Reports UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRole = 'RECEPTIONIST';
  });

  it('allows Receptionist to reactivate returning patient card at 0.00 ETB and triggers transfer success overlay', async () => {
    mockRole = 'RECEPTIONIST';
    const patientRow = {
      _id: 'p1',
      patientCode: 'BMC-000101',
      fullName: 'Almaz Returning',
      phone: '0911223344',
      sex: 'FEMALE',
      address: 'Bole',
      registrationDate: '2026-10-01T08:00:00.000Z',
      currentStatus: { code: 'COMPLETED', label: 'Completed', tone: 'success' },
      roleSummary: {
        totalVisits: 1,
        lastVisitDate: '2026-10-05T10:00:00.000Z',
        lastVisitNumber: 'VIS-20261005-0001',
        lastVisitStatus: 'COMPLETED',
        hasActiveVisit: false,
        hasUnpaidInitialRegistration: false,
        previousVisitSummary: '1 visit · Last: VIS-20261005-0001 (COMPLETED)',
      },
    };
    receptionService.searchPatients.mockResolvedValue({ patients: [patientRow] });
    receptionService.getPatientProfile.mockResolvedValue({ patient: patientRow, visits: [], invoices: [] });
    receptionService.getPatientQrCard.mockResolvedValue({ qrDataUrl: 'data:image/png;base64,abc' });
    receptionService.reactivatePatientCard.mockResolvedValue({
      patient: patientRow,
      visit: { _id: 'v2', visitNumber: 'VIS-20261219-0009', tokenNumber: 9, status: 'OPD_WAITING' },
      registrationFeeAmount: 0,
      reactivated: true,
    });

    render(
      <MemoryRouter>
        <ReturningPatientsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Almaz Returning')).toBeInTheDocument();
      expect(screen.getByText(/1 visit · Last: VIS-20261005-0001/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('reactivate-btn-BMC-000101'));

    await waitFor(() => {
      expect(screen.getByTestId('reactivate-card-modal')).toBeInTheDocument();
      expect(screen.getByText(/Registration Fee: 0.00 ETB/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Reactivate & Send to OPD/i }));

    await waitFor(() => {
      expect(receptionService.reactivatePatientCard).toHaveBeenCalledWith(
        'p1',
        expect.objectContaining({ visitType: 'FOLLOW_UP' })
      );
      expect(mockShowTransferSuccess).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'PATIENT CARD REACTIVATED & SENT TO OPD!',
          meta: expect.arrayContaining([
            { label: 'Patient ID', value: 'BMC-000101' },
            { label: 'New Visit', value: 'VIS-20261219-0009' },
            { label: 'Reg Fee', value: '0.00 ETB' },
          ]),
        })
      );
    });
  });

  it('shows Start New Consultation / Investigation button to OPD Doctor and navigates into consultation workspace', async () => {
    mockRole = 'OPD_DOCTOR';
    advancedService.getRolePatientHistory.mockResolvedValue({
      accessScope: 'OPD_CLINICAL',
      patient: {
        _id: 'p2',
        patientCode: 'BMC-000202',
        fullName: 'Kebede History',
        sex: 'MALE',
        ageYears: 45,
        phone: '0911887766',
      },
      currentStatus: { code: 'COMPLETED', label: 'Completed', tone: 'success' },
      activityTimeline: [],
      visitTimeline: [],
      labRequests: [],
      ultrasoundReports: [],
      prescriptions: [],
      appointments: [],
      allergies: [],
      followUpRecommendations: [],
    });
    opdService.startConsultationForPatient.mockResolvedValue({
      visit: { _id: 'v-new-77', visitNumber: 'VIS-20261219-0077' },
      reusedActiveVisit: false,
      registrationFeeAmount: 0,
    });

    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <PatientHistoryModal isOpen patientId="p2" onClose={onClose} />
      </MemoryRouter>
    );

    const startBtn = await screen.findByTestId('phm-start-consultation-btn');
    fireEvent.click(startBtn);

    await waitFor(() => {
      expect(opdService.startConsultationForPatient).toHaveBeenCalledWith('p2');
      expect(onClose).toHaveBeenCalled();
      expect(mockNavigate).toHaveBeenCalledWith('/opd/consultation/v-new-77');
    });
  });

  it('hides Start New Consultation / Investigation button from Receptionist in PatientHistoryModal', async () => {
    mockRole = 'RECEPTIONIST';
    advancedService.getRolePatientHistory.mockResolvedValue({
      accessScope: 'RECEPTION',
      patient: { _id: 'p3', patientCode: 'BMC-000303', fullName: 'Mimi Desk', sex: 'FEMALE', phone: '0911000111' },
      registrationPaymentStatus: { status: 'PAID', amount: 100 },
      outstandingBalance: 0,
      summary: { totalVisits: 1, pendingPrescriptionsCount: 0 },
      activityTimeline: [],
      visits: [],
      appointments: [],
      invoices: [],
      payments: [],
      prescriptions: [],
    });

    render(
      <MemoryRouter>
        <PatientHistoryModal isOpen patientId="p3" onClose={vi.fn()} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('patient-history-modal')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('phm-start-consultation-btn')).not.toBeInTheDocument();
  });

  it('supports phone number search and inline parameter preview in LabPreviousResultsPage (read-only)', async () => {
    mockRole = 'LABORATORY';
    labService.listHistoricalReports.mockResolvedValue({
      reports: [
        {
          _id: 'lr1',
          requestNumber: 'LAB-20261219-0001',
          createdAt: '2026-12-18T08:00:00.000Z',
          finalizedAt: '2026-12-18T10:30:00.000Z',
          reportStatusLabel: 'FINALIZED',
          departmentTypes: ['LABORATORY'],
          patientId: { _id: 'p1', fullName: 'Abebe Lab Phone', patientCode: 'BMC-000404', phone: '0911223344' },
          visitId: { _id: 'v1', visitNumber: 'VIS-20261218-0001' },
          resultSummaryText: 'Hemoglobin: 11.4 g/dL (LOW)',
          items: [
            {
              _id: 'it1',
              testNameSnapshotEn: 'Complete Blood Count',
              result: {
                parameters: [
                  { key: 'hgb', label: 'Hemoglobin', value: '11.4', unit: 'g/dL', referenceRange: '12 - 16', flag: 'LOW' },
                ],
                interpretation: 'Mild anemia',
              },
            },
          ],
        },
      ],
      filterOptions: { tests: [] },
      meta: { page: 1, totalPages: 1, total: 1 },
    });
    labService.searchHistoryPatients.mockResolvedValue({
      patients: [
        { _id: 'p1', fullName: 'Abebe Lab Phone', patientCode: 'BMC-000404', phone: '0911223344', finalizedReportsCount: 1 },
      ],
    });

    render(
      <MemoryRouter>
        <LabPreviousResultsPage />
      </MemoryRouter>
    );

    const searchInput = await screen.findByLabelText(/Search by patient name, phone number, or ID/i);
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: '0911223344' } });

    await waitFor(() => {
      expect(labService.searchHistoryPatients).toHaveBeenCalledWith(
        expect.objectContaining({ q: '0911223344' })
      );
      expect(screen.getByText(/Finalized Archive Only · Read-Only/i)).toBeInTheDocument();
      expect(screen.getAllByText(/0911223344/).length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole('button', { name: /Preview Parameters/i }));
    await waitFor(() => {
      expect(screen.getByText(/Mild anemia/)).toBeInTheDocument();
      expect(screen.getByText('LOW')).toBeInTheDocument();
    });
  });
});
