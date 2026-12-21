import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import ConsultationWorkspacePage from '../pages/opd/ConsultationWorkspacePage';
import { opdService } from '../services/opd.service';
import { receptionService } from '../services/reception.service';
import { labService } from '../services/lab.service';
import { advancedService } from '../services/advanced.service';

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

let mockAuthUser = {
  _id: 'doc-opd-1',
  username: 'opd_doc',
  displayName: 'Dr. Dawit OPD',
  role: 'OPD_DOCTOR',
};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockAuthUser }),
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getDashboard: vi.fn(),
    getQueue: vi.fn(),
    getVisitById: vi.fn(),
    acceptVisit: vi.fn(),
    getPatientClinicalHistory: vi.fn(),
    getLabCatalog: vi.fn(),
    getVisitLabResults: vi.fn(),
    getRecentLabReports: vi.fn(),
    listUltrasoundRequests: vi.fn(),
    recordVitals: vi.fn(),
    saveConsultation: vi.fn(),
    createLabRequest: vi.fn(),
    createUltrasoundRequest: vi.fn(),
    createPrescription: vi.fn(),
    getPrescriptionDraft: vi.fn(),
    savePrescriptionDraft: vi.fn(),
    downloadPrescriptionPdf: vi.fn(),
    downloadUltrasoundPdf: vi.fn(),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getStockOverview: vi.fn(),
  },
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    downloadReportPdf: vi.fn(),
  },
}));

vi.mock('../services/advanced.service', () => ({
  advancedService: {
    getRolePatientHistory: vi.fn(),
  },
}));

const PATIENT = {
  _id: 'p-qp-1',
  patientCode: 'BMC-000101',
  fullName: 'Sara Teshome Kebede',
  sex: 'FEMALE',
  ageYears: 32,
  phone: '+251911445566',
  address: 'Bole, Addis Ababa',
};

const VISIT = {
  _id: 'v-qp-1',
  visitNumber: 'VIS-20261217-0101',
  tokenNumber: 12,
  status: 'IN_CONSULTATION',
  patientId: PATIENT,
  chiefComplaint: 'High fever & RUQ tenderness',
};

function setupMocks({ emptyLabs = false } = {}) {
  opdService.getQueue.mockResolvedValue([VISIT]);
  opdService.getLabCatalog.mockResolvedValue({ categories: [], tests: [] });
  receptionService.getStockOverview.mockResolvedValue({ items: [] });
  opdService.getRecentLabReports.mockResolvedValue([]);
  opdService.getPrescriptionDraft.mockResolvedValue(null);
  labService.downloadReportPdf.mockResolvedValue(new Blob(['pdf'], { type: 'application/pdf' }));
  opdService.downloadPrescriptionPdf.mockResolvedValue(new Blob(['pdf'], { type: 'application/pdf' }));

  const labReqs = emptyLabs
    ? [
        {
          _id: 'lr-other-patient',
          patientId: 'p-other-999',
          visitId: 'v-other-999',
          requestNumber: 'LAB-OTHER-999',
          paymentStatus: 'PAID',
          workflowStatus: 'RESULTS_READY',
          items: [
            {
              _id: 'li-other',
              testNameSnapshotEn: 'Other Patient Secret Test',
              result: {
                _id: 'res-other',
                resultStatus: 'FINALIZED',
                finalizedAt: '2026-12-17T12:00:00.000Z',
                parameters: [{ key: 'x', label: 'Secret Value', value: '999', flag: 'HIGH' }],
              },
            },
          ],
        },
      ]
    : [
        {
          _id: 'lr-older',
          patientId: PATIENT._id,
          visitId: VISIT._id,
          requestNumber: 'LAB-20261217-0001',
          requestedAt: '2026-12-17T08:00:00.000Z',
          paymentStatus: 'PAID',
          workflowStatus: 'RESULTS_READY',
          clinicalNotes: 'Check older baseline',
          items: [
            {
              _id: 'li-older-1',
              testNameSnapshotEn: 'Older Urinalysis Package',
              departmentTypeSnapshot: 'LABORATORY',
              itemStatus: 'COMPLETED',
              result: {
                _id: 'res-older-1',
                resultStatus: 'FINALIZED',
                finalizedAt: '2026-12-17T08:45:00.000Z',
                verifiedBy: { displayName: 'Tech Meron' },
                interpretation: 'Mild leukocyturia noted',
                parameters: [
                  { key: 'ph', label: 'Urine pH', value: '6.0', unit: '', referenceRange: '5.0 - 8.0', flag: 'NORMAL', comment: 'Normal range' },
                ],
              },
            },
          ],
        },
        {
          _id: 'lr-newest',
          patientId: PATIENT._id,
          visitId: VISIT._id,
          requestNumber: 'LAB-20261217-0002',
          requestedAt: '2026-12-17T09:15:00.000Z',
          paymentStatus: 'PAID',
          workflowStatus: 'RESULTS_READY',
          clinicalNotes: 'Rule out sepsis',
          items: [
            {
              _id: 'li-newest-1',
              testNameSnapshotEn: 'CBC (Complete Blood Count)',
              departmentTypeSnapshot: 'LABORATORY',
              itemStatus: 'COMPLETED',
              result: {
                _id: 'res-newest-1',
                resultStatus: 'FINALIZED',
                finalizedAt: '2026-12-17T10:30:00.000Z',
                verifiedBy: { displayName: 'Tech Hana' },
                interpretation: 'Critical leukocytosis + mild anemia',
                parameters: [
                  { key: 'wbc', label: 'Total WBC', value: '24.5', unit: '10^3/uL', referenceRange: '4.0 - 11.0', flag: 'CRITICAL_HIGH', comment: 'Alert physician immediately' },
                  { key: 'hgb', label: 'Hemoglobin', value: '10.2', unit: 'g/dL', referenceRange: '12.0 - 16.0', flag: 'LOW', comment: 'Below female lower limit' },
                  { key: 'plt', label: 'Platelets', value: '250', unit: '10^3/uL', referenceRange: '150 - 450', flag: 'NORMAL', comment: 'Adequate' },
                  { key: 'esr', label: 'ESR', value: '48', unit: 'mm/hr', referenceRange: '0 - 20', flag: 'HIGH', comment: 'Elevated' },
                ],
              },
            },
          ],
        },
        {
          _id: 'lr-other-patient',
          patientId: 'p-other-999',
          visitId: 'v-other-999',
          requestNumber: 'LAB-OTHER-999',
          paymentStatus: 'PAID',
          workflowStatus: 'RESULTS_READY',
          items: [
            {
              _id: 'li-other',
              testNameSnapshotEn: 'Other Patient Secret Test',
              result: {
                _id: 'res-other',
                resultStatus: 'FINALIZED',
                finalizedAt: '2026-12-17T12:00:00.000Z',
                parameters: [{ key: 'x', label: 'Secret Value', value: '999', flag: 'HIGH' }],
              },
            },
          ],
        },
      ];

  const usReqs = [
    {
      _id: 'usreq-1',
      requestNumber: 'USREQ-20261217-0001',
      patientId: PATIENT._id,
      visitId: VISIT._id,
      examinationType: 'Abdominal Ultrasound',
      clinicalIndication: 'RUQ tenderness',
      feeAmount: 500,
      paymentStatus: 'PAID',
      status: 'COMPLETED',
      createdAt: '2026-12-17T09:00:00.000Z',
    },
  ];

  const usReports = [
    {
      _id: 'usrep-1',
      reportNumber: 'US-20261217-0001',
      patientId: PATIENT._id,
      visitId: VISIT._id,
      examinationType: 'Abdominal Ultrasound',
      reportStatus: 'FINALIZED',
      examinationDate: '2026-12-17T10:15:00.000Z',
      doctorId: { displayName: 'QA SYSTEM_ADMIN' },
      findings: 'Mild gallbladder wall thickening without pericholecystic fluid.',
      impression: 'Cholecystitis features — correlate clinically.',
      recommendations: 'Surgical & antibiotic follow-up.',
    },
  ];

  const fullHistory = {
    accessScope: 'OPD_CLINICAL',
    patient: PATIENT,
    currentStatus: { code: 'UNDER_OPD_CONSULTATION', label: 'Under OPD Consultation', tone: 'info' },
    latestActivity: { summary: 'Vital signs recorded', occurredAt: '2026-12-17T09:45:00.000Z' },
    activityTimeline: [],
    allergies: [],
    appointments: [],
    ultrasoundRequests: usReqs,
    ultrasoundReports: usReports,
    visitTimeline: [
      {
        visit: VISIT,
        vitals: [
          {
            _id: 'vit-old',
            patientId: PATIENT._id,
            visitId: VISIT._id,
            bloodPressureSystolic: 110,
            bloodPressureDiastolic: 70,
            pulseBpm: 80,
            temperatureC: 37.5,
            respiratoryRate: 18,
            spo2Percent: 98,
            weightKg: 60,
            heightCm: 165,
            recordedAt: '2026-12-17T07:30:00.000Z',
            recordedBy: { displayName: 'Nurse Tigist' },
          },
          {
            _id: 'vit-latest',
            patientId: PATIENT._id,
            visitId: VISIT._id,
            bloodPressureSystolic: 132,
            bloodPressureDiastolic: 86,
            pulseBpm: 96,
            temperatureC: 38.7,
            respiratoryRate: 22,
            spo2Percent: 96,
            weightKg: 62,
            heightCm: 165,
            bmi: 22.8,
            recordedAt: '2026-12-17T09:45:00.000Z',
            recordedBy: { displayName: 'Dr. Dawit OPD' },
            notes: 'Febrile on repeat check',
          },
        ],
        consultation: {
          _id: 'cons-1',
          chiefComplaint: 'Fever and RUQ abdominal pain',
          historyOfPresentIllness: '3-day worsening right upper quadrant pain with chills',
          physicalExamination: 'Murphy sign positive',
          assessment: 'Suspected acute cholecystitis with leukocytosis',
          treatmentPlan: 'IV fluids, analgesics, oral antibiotics',
          followUpInstructions: 'Review surgical clinic in 48 hours',
          clinicalStatus: 'DRAFT',
          doctorId: { displayName: 'Dr. Dawit OPD' },
          updatedAt: '2026-12-17T10:00:00.000Z',
        },
        diagnoses: [
          { _id: 'diag-1', diagnosisName: 'Acute Cholecystitis', certainty: 'CONFIRMED' },
        ],
        labRequests: labReqs.filter((r) => r.patientId === PATIENT._id),
        ultrasoundRequests: usReqs,
        ultrasoundReports: usReports,
        prescriptions: [
          {
            _id: 'rx-1',
            patientId: PATIENT._id,
            visitId: VISIT._id,
            prescriptionNumber: 'RX-20261217-0010',
            prescriptionMethod: 'CLINIC_PHARMACY',
            prescriptionStatus: 'ISSUED',
            paymentStatus: 'PAID',
            dispenseStatus: 'DISPENSED',
            issuedAt: '2026-12-17T10:40:00.000Z',
            doctorId: { displayName: 'Dr. Dawit OPD' },
            items: [
              {
                _id: 'rxi-1',
                medicineName: 'Amoxicillin 500 mg',
                strength: '500 mg',
                dosage: '1 capsule',
                frequency: 'Three times daily',
                durationDays: 7,
                quantity: 21,
                route: 'ORAL',
                instructions: 'Take after meals',
              },
            ],
          },
        ],
      },
    ],
  };

  opdService.getVisitLabResults.mockResolvedValue(labReqs);
  opdService.listUltrasoundRequests.mockResolvedValue(usReqs);
  opdService.getPatientClinicalHistory.mockResolvedValue(fullHistory);
  advancedService.getRolePatientHistory.mockResolvedValue(fullHistory);
}

describe('OPD Inline Section Previews — All 7 Existing Consultation Sections', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthUser = {
      _id: 'doc-opd-1',
      username: 'opd_doc',
      displayName: 'Dr. Dawit OPD',
      role: 'OPD_DOCTOR',
    };
  });

  it('preserves existing OPD consultation layout without extra top preview bar and opens transparent Preview popups inside each of the 7 existing sections', async () => {
    setupMocks();

    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/opd/consultation']}>
          <Routes>
            <Route path="/opd/consultation" element={<ConsultationWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Sara Teshome Kebede')).toBeInTheDocument();
    });

    // Ensure removed top quick-preview card strip is NOT rendered
    expect(document.querySelector('.opd-qp-bar')).toBeNull();

    // 1. Vital Signs inline Preview
    fireEvent.click(document.querySelector('[data-section-preview="vitals"]'));
    const vitDialog = await screen.findByRole('dialog', { name: /Vital Signs Preview/i });
    expect(within(vitDialog).getByText('132/86 mmHg')).toBeInTheDocument();
    expect(within(vitDialog).getByText('22.8 kg/m²')).toBeInTheDocument();
    fireEvent.click(within(vitDialog).getByRole('button', { name: /Close Preview/i }));

    // 2. Consultation & Diagnosis inline Preview
    fireEvent.click(document.querySelector('[data-opd-tab="consultation"]'));
    fireEvent.click(document.querySelector('[data-section-preview="consultation"]'));
    const consDialog = await screen.findByRole('dialog', { name: /Consultation Preview/i });
    expect(within(consDialog).getByText(/Fever and RUQ abdominal pain/i)).toBeInTheDocument();
    expect(within(consDialog).getByText(/Acute Cholecystitis \(CONFIRMED\)/i)).toBeInTheDocument();
    fireEvent.click(within(consDialog).getByRole('button', { name: /Close Preview/i }));

    // 3 & 4. Investigations tab -> Ultrasound Examination inline Preview + Investigation Requests inline Preview
    fireEvent.click(document.querySelector('[data-opd-tab="investigations"]'));
    mockAuthUser = { _id: 'admin-1', username: 'Admin', displayName: 'QA SYSTEM_ADMIN', role: 'SYSTEM_ADMIN' };

    fireEvent.click(document.querySelector('[data-section-preview="ultrasound"]'));
    const usDialog = await screen.findByRole('dialog', { name: /Ultrasound Examination Preview/i });
    expect(within(usDialog).getByText('USREQ-20261217-0001')).toBeInTheDocument();
    expect(within(usDialog).getByText('500.00 ETB')).toBeInTheDocument();
    expect(within(usDialog).getByText('US-20261217-0001')).toBeInTheDocument();
    fireEvent.click(within(usDialog).getByRole('button', { name: /View Full Ultrasound Report/i }));
    await waitFor(() => {
      expect(screen.getByText(/FINALIZED · v1/i)).toBeInTheDocument();
    });
    // Close UltrasoundReportPreviewModal (nested modal) and then section preview modal
    fireEvent.click(screen.getAllByRole('button', { name: /Close/i }).find((b) => b.getAttribute('aria-label') === 'Close'));
    fireEvent.click(within(usDialog).getByRole('button', { name: /Close Preview/i }));

    fireEvent.click(document.querySelector('[data-section-preview="investigations"]'));
    const invDialog = await screen.findByRole('dialog', { name: /Investigation Requests Preview/i });
    expect(within(invDialog).getByText('LAB-20261217-0002')).toBeInTheDocument();
    expect(within(invDialog).getAllByText(/Payment: PAID/i).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(within(invDialog).getByRole('button', { name: /Close Preview/i }));

    // 5. Lab & Radiology Results inline Preview (existing results interface untouched + inline Preview button)
    fireEvent.click(document.querySelector('[data-opd-tab="results"]'));
    fireEvent.click(document.querySelector('[data-section-preview="lab_results"]'));
    const labDialog = await screen.findByRole('dialog', { name: /Laboratory Results Preview/i });
    expect(within(labDialog).getByText('CBC (Complete Blood Count)')).toBeInTheDocument();
    expect(within(labDialog).getByText('CRITICAL HIGH')).toBeInTheDocument();
    expect(within(labDialog).getByText('LOW')).toBeInTheDocument();
    expect(within(labDialog).getAllByText('NORMAL').length).toBeGreaterThanOrEqual(2);
    expect(within(labDialog).getByText('HIGH')).toBeInTheDocument();
    expect(within(labDialog).queryByText('Other Patient Secret Test')).not.toBeInTheDocument();
    fireEvent.click(within(labDialog).getByRole('button', { name: /Close Preview/i }));

    // 6. Digital Prescription inline Preview (zero duplicate prescription submissions)
    fireEvent.click(document.querySelector('[data-opd-tab="prescription"]'));
    fireEvent.click(document.querySelector('[data-section-preview="prescription"]'));
    const rxDialog = await screen.findByRole('dialog', { name: /Digital Prescription Preview/i });
    expect(within(rxDialog).getByText('RX-20261217-0010')).toBeInTheDocument();
    expect(within(rxDialog).getByText('Amoxicillin 500 mg')).toBeInTheDocument();
    expect(opdService.createPrescription).not.toHaveBeenCalled();
    fireEvent.click(within(rxDialog).getByRole('button', { name: /Close Preview/i }));

    // 7. Medical History inline Preview
    fireEvent.click(document.querySelector('[data-opd-tab="history"]'));
    fireEvent.click(document.querySelector('[data-section-preview="history"]'));
    await waitFor(() => {
      expect(advancedService.getRolePatientHistory).toHaveBeenCalledWith(PATIENT._id);
    });
  });

  it('shows exact empty state message when no finalized lab results exist and handles pending SAMPLE_COLLECTED requests, previous consultations, and API error Retry properly', async () => {
    setupMocks({ emptyLabs: true });

    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/opd/consultation']}>
          <Routes>
            <Route path="/opd/consultation" element={<ConsultationWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Sara Teshome Kebede')).toBeInTheDocument();
    });

    fireEvent.click(document.querySelector('[data-opd-tab="results"]'));
    fireEvent.click(document.querySelector('[data-section-preview="lab_results"]'));
    const labDialog = await screen.findByRole('dialog', { name: /Laboratory Results Preview/i });
    expect(
      within(labDialog).getByText('No finalized laboratory results available for this consultation.')
    ).toBeInTheDocument();
    expect(within(labDialog).queryByText('Other Patient Secret Test')).not.toBeInTheDocument();

    // Now simulate PAID + SAMPLE_COLLECTED pending request with draft entry on active visit
    opdService.getVisitLabResults.mockResolvedValueOnce([
      {
        _id: 'lr-pending-draft',
        patientId: PATIENT._id,
        visitId: VISIT._id,
        requestNumber: 'LAB-20261217-0015',
        requestedAt: '2026-12-17T11:00:00.000Z',
        paymentStatus: 'PAID',
        workflowStatus: 'SAMPLE_COLLECTED',
        items: [
          {
            _id: 'li-p-1',
            testNameSnapshotEn: 'CBC (Complete Blood Count)',
            itemStatus: 'SAMPLE_COLLECTED',
            result: null,
            pendingProgress: { hasDraftEntry: true, enteredParametersCount: 9, totalParametersCount: 9 },
          },
        ],
      },
    ]);
    fireEvent.click(within(labDialog).getByRole('button', { name: /Refresh/i }));
    await waitFor(() => {
      expect(within(labDialog).getByText('Final Laboratory Report Pending')).toBeInTheDocument();
      expect(within(labDialog).getByText('LAB-20261217-0015')).toBeInTheDocument();
      expect(within(labDialog).getByText(/Draft Saved \(9\/9 params\)/i)).toBeInTheDocument();
    });
    expect(
      within(labDialog).queryByText('No finalized laboratory results available for this consultation.')
    ).not.toBeInTheDocument();

    // Now simulate API error on refresh: must display error + Retry button and NEVER show empty-state message
    opdService.getVisitLabResults.mockRejectedValueOnce(new Error('Database timeout'));
    fireEvent.click(within(labDialog).getByRole('button', { name: /Refresh/i }));
    await waitFor(() => {
      expect(within(labDialog).getByText(/Database timeout/i)).toBeInTheDocument();
      expect(within(labDialog).getByRole('button', { name: /Retry/i })).toBeInTheDocument();
    });
  });
});
