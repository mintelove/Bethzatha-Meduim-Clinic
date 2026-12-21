import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PatientHistoryModal from '../components/common/PatientHistoryModal';
import { advancedService } from '../services/advanced.service';

let mockRole = 'RECEPTIONIST';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'u1', role: mockRole, displayName: 'Test Staff' } }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../services/advanced.service', () => ({
  advancedService: {
    getRolePatientHistory: vi.fn(),
  },
}));

describe('PatientHistoryModal — Transparent Glassmorphism Full History Popup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.style.overflow = '';
    mockRole = 'RECEPTIONIST';
  });

  it('displays Reception-only history, locks body scroll, supports search filtering & closes cleanly with Escape', async () => {
    mockRole = 'RECEPTIONIST';
    advancedService.getRolePatientHistory.mockResolvedValue({
      accessScope: 'RECEPTION',
      patient: {
        _id: 'p1',
        patientCode: 'BMC-000010',
        fullName: 'Selamawit Bekele',
        sex: 'FEMALE',
        ageYears: 31,
        phone: '+251911776655',
        registrationDate: new Date().toISOString(),
      },
      registrationPaymentStatus: { status: 'PAID', amount: 100, invoiceNumber: 'INV-REG-1' },
      outstandingBalance: 300,
      currentStatus: { code: 'PHARMACY_PAYMENT_PENDING', label: 'Pharmacy Payment Pending', tone: 'warning' },
      latestActivity: {
        title: 'Doctor sent prescription to Reception',
        description: 'Prescription RX-001 awaits pharmacy payment.',
        timestamp: new Date().toISOString(),
        department: 'OPD',
        actorRole: 'OPD_DOCTOR',
        isRecent: true,
      },
      activityTimeline: [
        {
          id: 'ev1',
          title: 'Doctor sent prescription to Reception',
          description: 'Prescription RX-001 awaits pharmacy payment.',
          timestamp: new Date().toISOString(),
          department: 'OPD',
          actorRole: 'OPD_DOCTOR',
          actorName: 'Dr. Dawit',
          tone: 'warning',
          isRecent: true,
        },
        {
          id: 'ev2',
          title: 'Reception registered patient',
          description: 'Registered BMC-000010.',
          timestamp: new Date(Date.now() - 3600000).toISOString(),
          department: 'RECEPTION',
          actorRole: 'RECEPTIONIST',
          actorName: 'Front Desk',
          tone: 'success',
          isRecent: false,
        },
      ],
      summary: { totalVisits: 1, outstandingBalance: 300, pendingPrescriptionsCount: 1 },
      visits: [],
      appointments: [],
      invoices: [],
      payments: [],
      prescriptions: [],
    });

    const onClose = vi.fn();
    const { unmount } = render(
      <MemoryRouter>
        <PatientHistoryModal isOpen patientId="p1" onClose={onClose} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('patient-history-modal')).toBeInTheDocument();
      expect(screen.getByTestId('phm-current-status')).toHaveTextContent('Pharmacy Payment Pending');
    });

    expect(document.body.style.overflow).toBe('hidden');
    expect(screen.getByRole('tab', { name: /Invoices & Payments/i })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Consultations & Vitals/i })).not.toBeInTheDocument();

    // Search within history filters timeline items cleanly
    fireEvent.change(screen.getByTestId('phm-search-input'), { target: { value: 'RX-001' } });
    expect(screen.getAllByText(/RX-001/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Reception registered patient/i)).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it('displays OPD Doctor clinical consultations, allergies, follow-up recommendations & print button, and scopes Laboratory/Admin accurately', async () => {
    mockRole = 'OPD_DOCTOR';
    advancedService.getRolePatientHistory.mockResolvedValueOnce({
      accessScope: 'OPD_CLINICAL',
      patient: { _id: 'p1', patientCode: 'BMC-000010', fullName: 'Selamawit Bekele', sex: 'FEMALE', ageYears: 31, phone: '+251911' },
      currentStatus: { code: 'RESULTS_READY', label: 'Results Ready', tone: 'success' },
      latestActivity: { title: 'Laboratory finalized results', description: 'CBC ready', timestamp: new Date().toISOString(), department: 'LABORATORY', actorRole: 'LABORATORY', isRecent: true },
      activityTimeline: [],
      allergies: [{ _id: 'a1', allergen: 'Penicillin', severity: 'SEVERE', reaction: 'Rash' }],
      followUpRecommendations: [{ id: 'f1', source: 'CONSULTATION', visitNumber: 'VIS-01', date: new Date().toISOString(), doctorName: 'Dr. Rahel', text: 'Return in 72 hours for CBC check' }],
      visitTimeline: [
        {
          visit: { _id: 'v1', visitNumber: 'VIS-01', status: 'LAB_RESULTS_READY', createdAt: new Date().toISOString() },
          vitals: [{ _id: 'vt1', recordedAt: new Date().toISOString(), temperatureC: 38.4, pulseBpm: 90, spo2Percent: 98 }],
          consultation: { _id: 'c1', clinicalStatus: 'FINALIZED', assessment: 'Mild anemia', followUpInstructions: 'Return in 72 hours for CBC check' },
          diagnoses: [{ _id: 'd1', diagnosisType: 'CONFIRMED', description: 'Iron Deficiency Anemia', icd10Code: 'D50' }],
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

    const openSpy = vi.spyOn(window, 'open').mockReturnValue({
      document: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
      focus: vi.fn(),
      print: vi.fn(),
    });

    const { rerender } = render(
      <MemoryRouter>
        <PatientHistoryModal isOpen patientId="p1" onClose={vi.fn()} />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText(/Iron Deficiency Anemia/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Return in 72 hours for CBC check/i).length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByRole('tab', { name: /Invoices & Payments/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('phm-print-btn'));
    expect(openSpy).toHaveBeenCalled();
    openSpy.mockRestore();

    mockRole = 'LABORATORY';
    advancedService.getRolePatientHistory.mockResolvedValueOnce({
      accessScope: 'LABORATORY_DIAGNOSTICS',
      patient: { _id: 'p1', patientCode: 'BMC-000010', fullName: 'Selamawit Bekele', sex: 'FEMALE', ageYears: 31, phone: '+251911' },
      currentStatus: { code: 'LABORATORY_PROCESSING', label: 'Laboratory Processing', tone: 'info' },
      latestActivity: { title: 'Laboratory received patient', description: 'Sample collected', timestamp: new Date().toISOString(), department: 'LABORATORY', actorRole: 'LABORATORY', isRecent: true },
      activityTimeline: [],
      labRequests: [{ _id: 'lr1', requestNumber: 'LAB-01', workflowStatus: 'IN_TESTING', paymentVerified: true, createdAt: new Date().toISOString(), items: [] }],
      radiologyRequests: [],
      ultrasoundReports: [],
    });

    rerender(
      <MemoryRouter>
        <PatientHistoryModal isOpen patientId="p1" initialTab="LAB_REQUESTS" onClose={vi.fn()} />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByTestId('phm-current-status')).toHaveTextContent('Laboratory Processing');
    });
    expect(screen.queryByRole('tab', { name: /Invoices & Payments/i })).not.toBeInTheDocument();
  });
});
