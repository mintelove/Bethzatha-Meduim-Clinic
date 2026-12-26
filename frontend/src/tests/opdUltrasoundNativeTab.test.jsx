import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import ConsultationWorkspacePage from '../pages/opd/ConsultationWorkspacePage';
import { opdService } from '../services/opd.service';
import { receptionService } from '../services/reception.service';
import { ETU_ULTRASOUND_TEMPLATES } from '../constants/etuUltrasoundTemplates';

vi.mock('../context/AuthContext', () => ({
  ROLE_HOME_PATHS: { OPD_DOCTOR: '/opd', SYSTEM_ADMIN: '/admin' },
  useAuth: () => ({
    user: { _id: 'doc-1', username: 'Doctor', displayName: 'Dr. Dawit', role: 'OPD_DOCTOR' },
    logout: vi.fn(),
  }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false, unreadCount: 0, notifications: [] }),
}));

vi.mock('../context/TransferSuccessContext', () => ({
  useTransferSuccess: () => ({ showTransferSuccess: vi.fn() }),
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getQueue: vi.fn(),
    getVisitById: vi.fn(),
    getLabCatalog: vi.fn(),
    getRecentLabReports: vi.fn(),
    getPatientClinicalHistory: vi.fn(),
    getVisitLabResults: vi.fn(),
    getPrescriptionDraft: vi.fn(),
    listUltrasoundRequests: vi.fn(),
    getUltrasoundMeta: vi.fn(),
    listUltrasoundTemplates: vi.fn(),
    listUltrasoundReports: vi.fn(),
    createUltrasoundReport: vi.fn(),
    updateUltrasoundReport: vi.fn(),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getStockOverview: vi.fn(),
    searchPatients: vi.fn().mockResolvedValue({ patients: [] }),
  },
}));

vi.mock('../services/transfer.service', () => ({
  transferService: {
    getRecipients: vi.fn().mockResolvedValue([]),
    getVisitLatestTransfer: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock('../services/admission.service', () => ({
  admissionService: {
    listRoomsAndBeds: vi.fn().mockResolvedValue({ rooms: [], beds: [], settings: {} }),
    getVisitAdmission: vi.fn().mockResolvedValue({ activeAdmission: null, admissions: [] }),
  },
}));

describe('Native OPD Consultation Ultrasound Tab & State Preservation Across Tab Switching', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();

    const visitObj = {
      _id: 'v-100',
      visitNumber: 'VIS-2026-100',
      tokenNumber: 4,
      status: 'IN_CONSULTATION',
      createdAt: new Date().toISOString(),
      patientId: {
        _id: 'p-100',
        patientCode: 'BMC-000100',
        fullName: 'Tigist Alemu',
        sex: 'FEMALE',
        ageYears: 32,
        phone: '0911001122',
        address: 'Bole, Addis Ababa',
      },
    };

    opdService.getQueue.mockResolvedValue([visitObj]);
    opdService.getVisitById.mockResolvedValue(visitObj);
    opdService.getLabCatalog.mockResolvedValue({ categories: [], tests: [] });
    opdService.getRecentLabReports.mockResolvedValue([]);
    opdService.getVisitLabResults.mockResolvedValue([]);
    opdService.getPrescriptionDraft.mockResolvedValue(null);
    opdService.listUltrasoundRequests.mockResolvedValue([]);
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: visitObj.patientId,
      allergies: [],
      visitTimeline: [
        {
          visit: visitObj,
          vitals: [],
          consultation: null,
          diagnoses: [],
          labRequests: [],
          prescriptions: [],
          ultrasoundReports: [],
        },
      ],
    });
    opdService.getUltrasoundMeta.mockResolvedValue({
      types: ['Abdominal Ultrasound', 'Pelvic Ultrasound'],
      standardTemplates: ETU_ULTRASOUND_TEMPLATES,
      clinicInfo: { clinicNameEn: 'Bethzatha Medium Clinic', address: 'Addis Ababa' },
    });
    opdService.listUltrasoundTemplates.mockResolvedValue([]);
    opdService.listUltrasoundReports.mockResolvedValue([]);
    receptionService.getStockOverview.mockResolvedValue({ items: [] });
  });

  it('opens Ultrasound directly inside OPD Consultation without a Back button and preserves edited template & findings across tab switches', async () => {
    render(
      <MemoryRouter initialEntries={['/opd/consultation/v-100']}>
        <ThemeProvider>
          <Routes>
            <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage />} />
            <Route path="/opd/ultrasound" element={<div data-testid="wrong-separate-route">Separate Route</div>} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    // Wait for consultation workspace & patient header to render
    await waitFor(() => {
      expect(screen.getByText('Tigist Alemu')).toBeInTheDocument();
    });

    // Click Ultrasound Examination native tab
    const usTabBtn = document.querySelector('[data-opd-tab="ultrasound"]');
    expect(usTabBtn).toBeTruthy();
    fireEvent.click(usTabBtn);

    // Confirm we did NOT navigate away to a separate route
    expect(screen.queryByTestId('wrong-separate-route')).not.toBeInTheDocument();

    // Embedded Ultrasound tab loads with Option A default & NO standalone Back button
    const embeddedTab = await screen.findByTestId('opd-embedded-ultrasound-tab', {}, { timeout: 6000 });
    expect(embeddedTab).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Back to previous clinical page/i })).not.toBeInTheDocument();

    // Select ETU Abdominal Ultrasound template and customize findings
    const tplSelect = screen.getByLabelText(/Choose Standard Ultrasound Template/i);
    fireEvent.change(tplSelect, { target: { value: 'abdominal_us' } });
    expect(await screen.findByTestId('loaded-standard-template-indicator')).toHaveTextContent('Abdominal Ultrasound');

    const findingsTextarea = screen.getByLabelText(/Anatomical & Clinical Findings/i);
    fireEvent.change(findingsTextarea, {
      target: { value: 'LIVER:\nPatient-verified hepatomegaly 16.2 cm.' },
    });

    // Switch directly to Vital Signs -> Consultation & Diagnosis -> Digital Prescription -> back to Ultrasound
    fireEvent.click(document.querySelector('[data-opd-tab="vitals"]'));
    fireEvent.click(document.querySelector('[data-opd-tab="consultation"]'));
    fireEvent.click(document.querySelector('[data-opd-tab="prescription"]'));
    fireEvent.click(document.querySelector('[data-opd-tab="ultrasound"]'));

    // Verify 100% of ultrasound reporting state is preserved instantaneously without refetching
    expect(screen.getByTestId('loaded-standard-template-indicator')).toHaveTextContent('Abdominal Ultrasound');
    expect(screen.getByLabelText(/Anatomical & Clinical Findings/i).value).toBe(
      'LIVER:\nPatient-verified hepatomegaly 16.2 cm.'
    );
    expect(opdService.getUltrasoundMeta).toHaveBeenCalledTimes(1);

    // Verify mobile dropdown selector also supports direct Ultrasound tab switching
    const mobileSelect = screen.getByLabelText('Select OPD Consultation Section');
    fireEvent.change(mobileSelect, { target: { value: 'vitals' } });
    fireEvent.change(mobileSelect, { target: { value: 'ultrasound' } });
    expect(screen.getByLabelText(/Anatomical & Clinical Findings/i).value).toBe(
      'LIVER:\nPatient-verified hepatomegaly 16.2 cm.'
    );
  });
});
