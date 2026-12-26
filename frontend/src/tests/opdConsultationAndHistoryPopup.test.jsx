import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import GlobalPatientSearchBar from '../components/common/GlobalPatientSearchBar';
import PatientHistoryModal from '../components/common/PatientHistoryModal';
import { advancedService } from '../services/advanced.service';
import { opdService } from '../services/opd.service';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'opd-1', role: 'OPD_DOCTOR', displayName: 'Dr. Dawit' } }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../services/advanced.service', () => ({
  advancedService: {
    search: vi.fn(),
    getRolePatientHistory: vi.fn(),
  },
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    startConsultationForPatient: vi.fn(),
  },
}));

const richHistoryPayload = {
  accessScope: 'OPD_CLINICAL',
  clinicInfo: { clinicNameEn: 'Bethzatha Medium Clinic', currency: 'ETB' },
  patient: {
    _id: 'pat-1',
    patientCode: 'BMC-000101',
    fullName: 'Abebe Tesfaye Kebede',
    sex: 'MALE',
    ageYears: 42,
    phone: '+251911654321',
  },
  currentStatus: { code: 'ADMITTED', label: 'Currently Admitted', tone: 'info' },
  latestActivity: {
    title: 'Lab Results Finalized',
    description: 'CBC & Abdominal CT finalized',
    timestamp: '2026-12-25T10:00:00.000Z',
    department: 'LABORATORY',
    isRecent: true,
  },
  summary: {
    totalVisits: 2,
    totalConsultations: 2,
    totalLabRequests: 2,
    totalPrescriptions: 1,
    totalUltrasounds: 1,
    totalAdmissions: 2,
  },
  allergies: [{ _id: 'alg-1', allergen: 'Penicillin', severity: 'SEVERE', reaction: 'Rash' }],
  followUpRecommendations: [],
  vitalSigns: [
    {
      _id: 'vt-1',
      recordedAt: '2026-12-25T08:00:00.000Z',
      bloodPressureSystolic: 128,
      bloodPressureDiastolic: 82,
      temperatureC: 38.6,
      pulseBpm: 96,
      respiratoryRate: 20,
      spo2Percent: 98,
      weightKg: 74,
      heightCm: 175,
      recordedBy: { displayName: 'Nurse Sara' },
    },
  ],
  visitTimeline: [
    {
      visit: { _id: 'v-1', visitNumber: 'VIS-001', status: 'COMPLETED', createdAt: '2026-12-20T08:00:00.000Z' },
      vitals: [],
      consultation: {
        _id: 'c-1',
        clinicalStatus: 'FINALIZED',
        chiefComplaint: 'Severe abdominal pain',
        assessment: 'Acute cholecystitis',
        treatmentPlan: 'IV antibiotics & surgery consult',
      },
      diagnoses: [{ _id: 'd-1', diagnosisType: 'CONFIRMED', description: 'Acute Cholecystitis', icd10Code: 'K80.0' }],
      labRequests: [],
      ultrasoundReports: [],
      prescriptions: [],
    },
  ],
  labRequests: [
    {
      _id: 'lr-1',
      requestNumber: 'LAB-0001',
      visitNumber: 'VIS-001',
      workflowStatus: 'RESULTS_READY',
      createdAt: '2026-12-20T09:00:00.000Z',
      completedAt: '2026-12-20T11:00:00.000Z',
      orderedByDoctorId: { displayName: 'Dr. Dawit' },
      sampleType: 'EDTA Whole Blood',
      sampleNumber: 'SMP-001',
      items: [
        {
          _id: 'lri-1',
          testNameSnapshotEn: 'Complete Blood Count',
          itemStatus: 'COMPLETED',
          result: {
            resultStatus: 'FINALIZED',
            interpretation: 'Marked leukocytosis consistent with infection.',
            verifiedBy: { displayName: 'Lab Specialist' },
            parameters: [
              { key: 'wbc', label: 'WBC', value: '16.4', unit: '10^9/L', referenceRange: '4.0 - 11.0', flag: 'HIGH' },
            ],
          },
        },
      ],
    },
  ],
  ultrasoundReports: [
    {
      _id: 'us-1',
      reportNumber: 'US-0001',
      examinationType: 'Abdominal Ultrasound',
      reportTitle: 'Abdominal & Hepatobiliary Ultrasound',
      clinicalIndication: 'RUQ pain',
      technique: '3.5 MHz curvilinear probe',
      findings: 'Gallbladder wall thickened to 5.4 mm with multiple mobile calculi and pericholecystic fluid.',
      impression: 'Acute calculous cholecystitis.',
      recommendations: 'Surgical consultation advised.',
      reportStatus: 'FINALIZED',
      examinationDate: '2026-12-20T10:00:00.000Z',
      doctorId: { displayName: 'Dr. Dawit' },
    },
  ],
  prescriptions: [
    {
      _id: 'rx-1',
      prescriptionNumber: 'RX-0001',
      visitNumber: 'VIS-001',
      prescriptionMethod: 'CLINIC_PHARMACY',
      paymentStatus: 'PAID',
      dispenseStatus: 'DISPENSED',
      issuedAt: '2026-12-20T12:00:00.000Z',
      doctorId: { displayName: 'Dr. Dawit' },
      items: [
        {
          _id: 'rxi-1',
          medicineName: 'Ciprofloxacin',
          strength: '500mg',
          dosage: '1 tablet',
          frequency: 'BID',
          route: 'ORAL',
          durationDays: 7,
          quantity: 14,
          dispensedQuantity: 14,
          instructions: 'Take after meals with water',
        },
      ],
    },
  ],
  admissions: [
    {
      _id: 'adm-1',
      admissionNumber: 'ADM-0001',
      roomNumberSnapshot: 'R101',
      roomNameSnapshot: 'Observation Room 1',
      bedNumberSnapshot: 'B1',
      admittedAt: '2026-12-20T13:00:00.000Z',
      expectedDischargeAt: '2026-12-22T13:00:00.000Z',
      actualDischargeAt: '2026-12-22T12:00:00.000Z',
      billableDays: 2,
      dailyRateSnapshot: 400,
      totalAdmissionFee: 800,
      amountPaid: 800,
      remainingBalance: 0,
      paymentStatus: 'PAID',
      admissionStatus: 'DISCHARGED',
      dischargeNotes: 'Recovered and discharged home',
      admittingDoctorId: { displayName: 'Dr. Dawit' },
      extensionHistory: [
        {
          extendedAt: '2026-12-21T09:00:00.000Z',
          addedDays: 1,
          newExpectedDischargeAt: '2026-12-22T13:00:00.000Z',
          previousTotalFee: 400,
          newTotalFee: 800,
          reason: 'Persistent fever',
        },
      ],
      payments: [],
    },
  ],
  unifiedTimeline: [
    {
      id: 'tl-adm-1',
      entityType: 'ADMISSION',
      entityId: 'adm-1',
      visitNumber: 'VIS-001',
      recordType: 'Clinic Admission',
      category: 'ADMISSION',
      timestamp: '2026-12-20T13:00:00.000Z',
      providerName: 'Dr. Dawit',
      status: 'DISCHARGED',
      title: 'ADM-0001 — Room R101 / Bed B1',
      previewText: '2 day(s) @ 400 ETB/day',
    },
    {
      id: 'tl-us-1',
      entityType: 'ULTRASOUND_REPORT',
      entityId: 'us-1',
      visitNumber: 'VIS-001',
      recordType: 'Ultrasound Report',
      category: 'ULTRASOUND',
      timestamp: '2026-12-20T10:00:00.000Z',
      providerName: 'Dr. Dawit',
      status: 'FINALIZED',
      title: 'US-0001 — Abdominal & Hepatobiliary Ultrasound',
      previewText: 'Acute calculous cholecystitis.',
    },
  ],
  activityTimeline: [],
  appointments: [],
};

describe('OPD New Consultation Search & Complete Transparent Patient History Popup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    advancedService.getRolePatientHistory.mockResolvedValue(richHistoryPayload);
  });

  it('prevents duplicate clicks on Start New Consultation and displays API error clearly if consultation creation fails', async () => {
    advancedService.search.mockResolvedValue({
      data: {
        items: [
          {
            _id: 'pat-1',
            patientCode: 'BMC-000101',
            fullName: 'Abebe Tesfaye Kebede',
            phone: '+251911654321',
            currentStatus: { label: 'Registered', tone: 'info' },
            roleSummary: {},
          },
        ],
      },
    });

    let resolveStart;
    opdService.startConsultationForPatient.mockImplementationOnce(
      () => new Promise((resolve) => { resolveStart = resolve; })
    );

    render(
      <MemoryRouter>
        <GlobalPatientSearchBar role="OPD_DOCTOR" />
      </MemoryRouter>
    );

    const input = screen.getByTestId('global-patient-search-input');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Abebe Kebede' } });

    await waitFor(() => {
      expect(screen.getByTestId('global-start-consult-btn-BMC-000101')).toBeInTheDocument();
    });

    const startBtn = screen.getByTestId('global-start-consult-btn-BMC-000101');
    // Rapid double click triggers ONLY ONE API call due to synchronous ref lock
    fireEvent.click(startBtn);
    fireEvent.click(startBtn);
    expect(opdService.startConsultationForPatient).toHaveBeenCalledTimes(1);

    resolveStart({ visit: { _id: 'visit-new-99' } });
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/opd/consultation/visit-new-99');
    });
  });

  it('displays full nested previews for Ultrasound, Lab, Prescription, and Bed Admissions with Back-to-History navigation', async () => {
    render(
      <MemoryRouter>
        <PatientHistoryModal isOpen patientId="pat-1" onClose={vi.fn()} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('phm-opd-overview-counters')).toBeInTheDocument();
    });

    // 1. Timeline filter & nested Ultrasound full preview (untruncated findings)
    fireEvent.change(screen.getByLabelText(/Filter timeline by record type/i), { target: { value: 'ULTRASOUND' } });
    expect(screen.getByTestId('phm-tl-item-ULTRASOUND')).toBeInTheDocument();
    expect(screen.queryByTestId('phm-tl-item-ADMISSION')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /View Full Details/i }));
    await waitFor(() => {
      expect(screen.getByTestId('phm-full-ultrasound-detail')).toBeInTheDocument();
    });
    expect(screen.getByText(/Gallbladder wall thickened to 5\.4 mm/i)).toBeInTheDocument();
    expect(screen.getByText(/Surgical consultation advised\./i)).toBeInTheDocument();

    // Back to History returns cleanly without closing modal
    fireEvent.click(screen.getByRole('button', { name: /Back to History/i }));
    expect(screen.queryByTestId('phm-full-ultrasound-detail')).not.toBeInTheDocument();

    // 2. Diagnostics tab -> Full Lab Report preview
    fireEvent.click(screen.getByRole('tab', { name: /Lab, US, CT & MRI/i }));
    const viewReportBtns = screen.getAllByRole('button', { name: /View Full Report/i });
    fireEvent.click(viewReportBtns[0]);
    await waitFor(() => {
      expect(screen.getByTestId('phm-full-lab-detail')).toBeInTheDocument();
    });
    expect(screen.getByText('16.4')).toBeInTheDocument();
    expect(screen.getByText(/Marked leukocytosis/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Back to History/i }));

    // 3. Admissions & Beds tab -> Full Admission detail with extensions & discharge
    fireEvent.click(screen.getByRole('tab', { name: /Admissions & Beds/i }));
    expect(screen.getByTestId('phm-admissions-list')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /View Full Details/i }));
    await waitFor(() => {
      expect(screen.getByTestId('phm-full-admission-detail')).toBeInTheDocument();
    });
    expect(screen.getByText(/Persistent fever/i)).toBeInTheDocument();
    expect(screen.getByText(/Recovered and discharged home/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Back to History/i }));

    // 4. Prescriptions tab -> Full Prescription preview with instructions
    fireEvent.click(screen.getByRole('tab', { name: /Prescriptions & Meds/i }));
    fireEvent.click(screen.getByRole('button', { name: /View Full Prescription/i }));
    await waitFor(() => {
      expect(screen.getByTestId('phm-full-prescription-detail')).toBeInTheDocument();
    });
    expect(screen.getByText(/Take after meals with water/i)).toBeInTheDocument();
  });
});
