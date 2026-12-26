import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import { TransferSuccessProvider } from '../context/TransferSuccessContext';
import ConsultationWorkspacePage from '../pages/opd/ConsultationWorkspacePage';
import AutosaveStatusIndicator from '../components/opd/AutosaveStatusIndicator';
import { useConsultationAutosave } from '../hooks/useConsultationAutosave';
import { opdService } from '../services/opd.service';
import { receptionService } from '../services/reception.service';

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false, unreadCount: 0, notifications: [] }),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'doc-1', username: 'dr_selam', displayName: 'Dr. Selamawit', role: 'OPD_DOCTOR' },
    logout: vi.fn(),
  }),
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getStockOverview: vi.fn(),
  },
}));

vi.mock('../services/transfer.service', () => ({
  transferService: {
    getLatestTransferForVisit: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getQueue: vi.fn(),
    getLabCatalog: vi.fn(),
    getRecentLabReports: vi.fn(),
    getVisitById: vi.fn(),
    getPatientClinicalHistory: vi.fn(),
    getVisitLabResults: vi.fn(),
    listUltrasoundRequests: vi.fn(),
    getPrescriptionDraft: vi.fn(),
    getWorkspaceDraft: vi.fn(),
    saveWorkspaceDraft: vi.fn(),
    clearWorkspaceDraftSection: vi.fn(),
    recordVitals: vi.fn(),
    saveConsultation: vi.fn(),
    createLabRequest: vi.fn(),
    createPrescription: vi.fn(),
  },
}));

const VISIT_A = {
  _id: 'visit-auto-a',
  visitNumber: 'VIS-A1',
  tokenNumber: 1,
  status: 'OPD_WAITING',
  visitType: 'NEW',
  chiefComplaint: '',
  patientId: {
    _id: 'pat-auto-a',
    patientCode: 'PAT-A1',
    fullName: 'Abebe Kebede',
    sex: 'MALE',
    ageYears: 34,
    phone: '0911000001',
    address: 'Bole',
  },
};

function HookHarness({ visitId, patientId }) {
  const autosave = useConsultationAutosave({
    visitId,
    patientId,
    debounceMs: 60,
    enabled: true,
  });
  return (
    <div>
      <AutosaveStatusIndicator
        status={autosave.status}
        lastSavedAt={autosave.lastSavedAt}
        lastSavedSection={autosave.lastSavedSection}
        errorMessage={autosave.errorMessage}
        onRetry={autosave.retry}
      />
      <button
        type="button"
        onClick={() => autosave.queueSectionSave('vitals', { temperatureC: '38.1' })}
      >
        Edit Vitals
      </button>
      <button
        type="button"
        onClick={() => autosave.queueSectionSave('consultation', { chiefComplaint: 'Fever' })}
      >
        Edit Consult
      </button>
    </div>
  );
}

describe('OPD Consultation Automatic Draft Saving — All Tabs, Error Retry & Restoration', () => {
  const savedStore = new Map();

  beforeEach(() => {
    vi.clearAllMocks();
    savedStore.clear();
    opdService.getQueue.mockResolvedValue([VISIT_A]);
    opdService.getLabCatalog.mockResolvedValue({ categories: [], tests: [] });
    opdService.getRecentLabReports.mockResolvedValue([]);
    receptionService.getStockOverview.mockResolvedValue({ items: [] });
    opdService.getVisitById.mockResolvedValue(VISIT_A);
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: VISIT_A.patientId,
      allergies: [],
      visitTimeline: [{ visit: VISIT_A, vitals: [], consultation: null, diagnoses: [], prescriptions: [] }],
      appointments: [],
    });
    opdService.getVisitLabResults.mockResolvedValue([]);
    opdService.listUltrasoundRequests.mockResolvedValue([]);
    opdService.getPrescriptionDraft.mockResolvedValue(null);
    opdService.clearWorkspaceDraftSection.mockResolvedValue(null);

    opdService.getWorkspaceDraft.mockImplementation(async (vid) => savedStore.get(vid) || null);
    opdService.saveWorkspaceDraft.mockImplementation(async (vid, payload) => {
      const existing = savedStore.get(vid) || {
        visitId: vid,
        patientId: payload.patientId,
        sectionUpdatedAt: {},
        sectionSeq: {},
      };
      const now = new Date().toISOString();
      const next = {
        ...existing,
        sectionUpdatedAt: { ...(existing.sectionUpdatedAt || {}) },
        sectionSeq: { ...(existing.sectionSeq || {}) },
        lastSavedAt: now,
      };
      if (payload.sections) {
        for (const [sec, data] of Object.entries(payload.sections)) {
          next[sec] = data;
          next.sectionUpdatedAt[sec] = now;
        }
      } else if (payload.section) {
        next[payload.section] = payload.data;
        next.sectionUpdatedAt[payload.section] = now;
      }
      savedStore.set(vid, next);
      return { draft: next, appliedSections: Object.keys(payload.sections || {}), stale: false };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('transitions Editing… -> Saving draft… -> Draft saved, handles network failure with Save failed — Retry, and recovers on retry', async () => {
    let failOnce = true;
    opdService.saveWorkspaceDraft.mockImplementation(async (vid, payload) => {
      if (failOnce) {
        failOnce = false;
        throw new Error('Network disconnected');
      }
      return { draft: { visitId: vid, lastSavedAt: new Date().toISOString(), ...payload.sections } };
    });

    render(<HookHarness visitId="v-1" patientId="p-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Vitals' }));

    // Immediately indicates Editing… before server responds
    expect(screen.getByTestId('autosave-status-indicator')).toHaveAttribute('data-status', 'editing');
    expect(screen.getByText(/Editing…/i)).toBeInTheDocument();

    // First save fails -> displays Save failed — Retry (NEVER false Draft saved)
    await waitFor(() => {
      expect(screen.getByTestId('autosave-status-indicator')).toHaveAttribute('data-status', 'error');
    });
    expect(screen.getByText(/Save failed — Retry/i)).toBeInTheDocument();
    expect(screen.queryByText(/Draft saved/i)).not.toBeInTheDocument();

    // Clicking Retry succeeds and transitions to Draft saved
    fireEvent.click(screen.getByTestId('autosave-status-indicator'));
    await waitFor(() => {
      expect(screen.getByTestId('autosave-status-indicator')).toHaveAttribute('data-status', 'saved');
    });
    expect(screen.getByText(/Draft saved/i)).toBeInTheDocument();
  });

  it('autosaves Vital Signs and Consultation & Diagnosis without clicking Save Draft, never finalizes records, and restores all entered fields on reopen/refresh', async () => {
    const renderWorkspace = () =>
      render(
        <MemoryRouter initialEntries={[`/opd/consultation/${VISIT_A._id}`]}>
          <ThemeProvider>
            <TransferSuccessProvider>
              <Routes>
                <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage />} />
              </Routes>
            </TransferSuccessProvider>
          </ThemeProvider>
        </MemoryRouter>
      );

    const first = renderWorkspace();

    // Wait for patient workspace hydration
    expect(await screen.findByText('Abebe Kebede')).toBeInTheDocument();

    // 1. Enter Vital Signs WITHOUT clicking Save Draft / Record Vital Signs
    const tempInput = screen.getByLabelText(/Temp|Temperature/i);
    fireEvent.change(tempInput, { target: { value: '38.4' } });

    // 2. Switch to Consultation & Diagnosis tab (flushes pending vitals autosave immediately)
    const consultTabBtn = first.container.querySelector('[data-opd-tab="consultation"]');
    await act(async () => {
      fireEvent.click(consultTabBtn);
    });

    await waitFor(() => {
      expect(savedStore.get(VISIT_A._id)?.vitals?.temperatureC).toBe('38.4');
    });

    // 3. Enter Chief Complaint on Consultation & Diagnosis tab
    const complaintInput = screen.getByLabelText(/Chief Complaint/i);
    fireEvent.change(complaintInput, { target: { value: 'Severe headache for 3 days' } });

    // 4. Switch to Digital Prescription tab (flushes consultation draft immediately)
    const rxTabBtn = first.container.querySelector('[data-opd-tab="prescription"]');
    await act(async () => {
      fireEvent.click(rxTabBtn);
    });

    await waitFor(() => {
      expect(savedStore.get(VISIT_A._id)?.consultation?.chiefComplaint).toBe('Severe headache for 3 days');
    });

    // 5. Verify NO finalizing / submission API was ever called by autosave
    expect(opdService.recordVitals).not.toHaveBeenCalled();
    expect(opdService.saveConsultation).not.toHaveBeenCalled();
    expect(opdService.createLabRequest).not.toHaveBeenCalled();
    expect(opdService.createPrescription).not.toHaveBeenCalled();

    // 6. Unmount and reopen (simulating navigation away & browser refresh)
    first.unmount();

    const reopened = renderWorkspace();
    expect(await screen.findByText('Abebe Kebede')).toBeInTheDocument();

    // Vital Signs restored from backend ConsultationDraft!
    await waitFor(() => {
      expect(screen.getByLabelText(/Temp|Temperature/i)).toHaveValue(38.4);
    });

    // Consultation & Diagnosis restored from backend ConsultationDraft!
    await act(async () => {
      fireEvent.click(reopened.container.querySelector('[data-opd-tab="consultation"]'));
    });
    expect(screen.getByLabelText(/Chief Complaint/i)).toHaveValue('Severe headache for 3 days');
  });
});
