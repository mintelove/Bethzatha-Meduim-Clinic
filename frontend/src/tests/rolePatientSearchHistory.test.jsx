import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import AdvancedSearchPage from '../pages/common/AdvancedSearchPage';
import RolePatientDetailPage from '../pages/common/RolePatientDetailPage';
import { advancedService } from '../services/advanced.service';

const mockNavigate = vi.fn();
let mockRole = 'RECEPTIONIST';

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'u1', role: mockRole, displayName: 'Test Staff' } }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../services/advanced.service', () => ({
  advancedService: {
    search: vi.fn(),
    getRolePatientHistory: vi.fn(),
    listAppointments: vi.fn(),
    markNotificationRead: vi.fn(),
  },
}));

describe('Role-Based Patient Search, Status Badges & Chronological Timeline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRole = 'RECEPTIONIST';
  });

  it('renders green-lemon search bar, clickable compact patient card, colored status badge & animated NEW tag on AdvancedSearchPage', async () => {
    advancedService.search.mockResolvedValue({
      data: {
        entity: 'PATIENTS',
        allowedEntities: ['PATIENTS', 'VISITS', 'INVOICES'],
        items: [
          {
            _id: 'pat10',
            patientCode: 'BMC-000010',
            fullName: 'Selamawit Bekele',
            sex: 'FEMALE',
            ageYears: 31,
            phone: '+251911776655',
            currentStatus: {
              code: 'WAITING_FOR_OPD',
              label: 'Waiting for OPD',
              tone: 'info',
              department: 'OPD',
            },
            latestActivity: {
              title: 'Patient sent to OPD Doctor',
              description: 'Visit VIS-20261217-0001 queued to OPD.',
              timestamp: new Date().toISOString(),
              department: 'RECEPTION',
              actorRole: 'RECEPTIONIST',
              isRecent: true,
            },
            roleSummary: {
              totalVisits: 2,
              outstandingBalance: 300,
              pendingPrescriptionsCount: 1,
            },
          },
        ],
      },
      meta: { page: 1, totalPages: 1, total: 1 },
    });

    render(
      <MemoryRouter>
        <AdvancedSearchPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('lemon-patient-search-bar')).toBeInTheDocument();
      expect(screen.getByTestId('patient-card-BMC-000010')).toBeInTheDocument();
    });

    expect(screen.getByText('Selamawit Bekele')).toBeInTheDocument();
    expect(screen.getByText('Waiting for OPD')).toBeInTheDocument();
    expect(screen.getByText('NEW')).toBeInTheDocument();
    expect(screen.getByText(/Balance: 300\.00 ETB/i)).toBeInTheDocument();

    advancedService.getRolePatientHistory.mockResolvedValue({
      accessScope: 'RECEPTION',
      patient: { _id: 'pat10', patientCode: 'BMC-000010', fullName: 'Selamawit Bekele', sex: 'FEMALE', ageYears: 31, phone: '+251911776655' },
      currentStatus: { code: 'WAITING_FOR_OPD', label: 'Waiting for OPD', tone: 'info' },
      latestActivity: { title: 'Patient sent to OPD Doctor', description: 'Visit VIS-20261217-0001 queued to OPD.', timestamp: new Date().toISOString(), department: 'RECEPTION', actorRole: 'RECEPTIONIST', isRecent: true },
      activityTimeline: [],
      summary: { totalVisits: 2, outstandingBalance: 300, pendingPrescriptionsCount: 1 },
      visits: [],
      appointments: [],
      invoices: [],
      payments: [],
      prescriptions: [],
    });

    fireEvent.click(screen.getByTestId('patient-card-BMC-000010'));
    await waitFor(() => {
      expect(screen.getByTestId('patient-history-modal')).toBeInTheDocument();
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('renders RECEPTIONIST RolePatientDetailPage with invoices/payments/dispensing and ZERO clinical tabs', async () => {
    mockRole = 'RECEPTIONIST';
    advancedService.getRolePatientHistory.mockResolvedValue({
      accessScope: 'RECEPTION',
      patient: {
        _id: 'pat10',
        patientCode: 'BMC-000010',
        fullName: 'Selamawit Bekele',
        sex: 'FEMALE',
        ageYears: 31,
        phone: '+251911776655',
        registrationDate: new Date().toISOString(),
      },
      registrationPaymentStatus: { status: 'PAID', amount: 100, invoiceNumber: 'INV-REG-1' },
      outstandingBalance: 150,
      currentStatus: { code: 'PHARMACY_PAYMENT_PENDING', label: 'Pharmacy Payment Pending', tone: 'warning' },
      latestActivity: {
        title: 'Doctor sent prescription to Reception',
        description: 'Rx RX-001 sent to Reception.',
        timestamp: new Date().toISOString(),
        department: 'OPD',
        actorRole: 'OPD_DOCTOR',
        isRecent: true,
      },
      activityTimeline: [
        {
          id: 'ev1',
          title: 'Doctor sent prescription to Reception',
          description: 'Rx RX-001 sent to Reception.',
          timestamp: new Date().toISOString(),
          department: 'OPD',
          actorRole: 'OPD_DOCTOR',
          actorName: 'Dr. Dawit',
          tone: 'warning',
          isRecent: true,
        },
      ],
      summary: { totalVisits: 1, outstandingBalance: 150, pendingPrescriptionsCount: 1 },
      visits: [],
      appointments: [],
      invoices: [],
      payments: [],
      prescriptions: [],
    });

    render(
      <MemoryRouter initialEntries={['/reception/search/pat10']}>
        <Routes>
          <Route path="/reception/search/:patientId" element={<RolePatientDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('detail-current-status')).toHaveTextContent('Pharmacy Payment Pending');
    });

    expect(screen.getByRole('tab', { name: /Invoices & Payments/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Rx Payment & Dispensing/i })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Consultations & Vitals/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Audit Trail/i })).not.toBeInTheDocument();
  });

  it('renders OPD_DOCTOR complete chronological visits and LABORATORY investigation history strictly scoped', async () => {
    mockRole = 'OPD_DOCTOR';
    advancedService.getRolePatientHistory.mockResolvedValueOnce({
      accessScope: 'OPD_CLINICAL',
      patient: { _id: 'pat10', patientCode: 'BMC-000010', fullName: 'Selamawit Bekele', sex: 'FEMALE', ageYears: 31, phone: '+251911' },
      currentStatus: { code: 'RESULTS_READY', label: 'Results Ready', tone: 'success' },
      latestActivity: { title: 'Laboratory finalized results', description: 'CBC completed', timestamp: new Date().toISOString(), department: 'LABORATORY', actorRole: 'LABORATORY', isRecent: true },
      activityTimeline: [],
      allergies: [{ _id: 'al1', allergen: 'Penicillin', severity: 'SEVERE', reaction: 'Rash' }],
      visitTimeline: [
        {
          visit: { _id: 'v1', visitNumber: 'VIS-20261217-0001', status: 'LAB_RESULTS_READY', createdAt: new Date().toISOString() },
          vitals: [{ _id: 'vt1', recordedAt: new Date().toISOString(), temperatureC: 38.2 }],
          consultation: { _id: 'c1', clinicalStatus: 'FINALIZED', chiefComplaint: 'Fever', assessment: 'Enteric fever suspect' },
          diagnoses: [{ _id: 'd1', diagnosisType: 'CONFIRMED', description: 'Enteric Fever', icd10Code: 'A01' }],
          labRequests: [],
          ultrasoundReports: [],
          prescriptions: [],
        },
      ],
      labRequests: [],
      ultrasoundReports: [],
      prescriptions: [],
      appointments: [],
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/opd/search/pat10']}>
        <Routes>
          <Route path="/opd/search/:patientId" element={<RolePatientDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Penicillin/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Enteric Fever/i).length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByRole('tab', { name: /Invoices & Payments/i })).not.toBeInTheDocument();
    unmount();

    mockRole = 'LABORATORY';
    advancedService.getRolePatientHistory.mockResolvedValueOnce({
      accessScope: 'LABORATORY_DIAGNOSTICS',
      patient: { _id: 'pat10', patientCode: 'BMC-000010', fullName: 'Selamawit Bekele', sex: 'FEMALE', ageYears: 31, phone: '+251911' },
      currentStatus: { code: 'LABORATORY_PROCESSING', label: 'Laboratory Processing', tone: 'info' },
      latestActivity: { title: 'Laboratory received patient', description: 'CBC sample collected', timestamp: new Date().toISOString(), department: 'LABORATORY', actorRole: 'LABORATORY', isRecent: true },
      activityTimeline: [],
      labRequests: [
        {
          _id: 'lr1',
          requestNumber: 'LAB-20261217-0001',
          workflowStatus: 'IN_TESTING',
          paymentVerified: true,
          sampleNumber: 'SMP-01',
          sampleType: 'Blood',
          createdAt: new Date().toISOString(),
          items: [],
        },
      ],
      radiologyRequests: [],
      ultrasoundReports: [],
    });

    render(
      <MemoryRouter initialEntries={['/lab/search/pat10']}>
        <Routes>
          <Route path="/lab/search/:patientId" element={<RolePatientDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('detail-current-status')).toHaveTextContent('Laboratory Processing');
    });
    expect(screen.getByRole('tab', { name: /Laboratory Requests & Results/i })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Invoices & Payments/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Consultations & Vitals/i })).not.toBeInTheDocument();
  });
});
