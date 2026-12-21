import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import GlobalPatientSearchBar from '../components/common/GlobalPatientSearchBar';
import { advancedService } from '../services/advanced.service';
import { receptionService } from '../services/reception.service';
import { opdService } from '../services/opd.service';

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

vi.mock('../services/advanced.service', () => ({
  advancedService: {
    search: vi.fn(),
    getRolePatientHistory: vi.fn(),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    reactivatePatientCard: vi.fn(),
    createVisit: vi.fn(),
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
  },
}));

const idlePatient = {
  _id: 'p-idle',
  patientCode: 'BMC-000501',
  fullName: 'Tigist Returning',
  phone: '0911554433',
  sex: 'FEMALE',
  ageYears: 32,
  registrationDate: '2026-09-01T08:00:00.000Z',
  currentStatus: { code: 'COMPLETED', label: 'Completed', tone: 'success' },
  roleSummary: {
    totalVisits: 2,
    lastVisitDate: '2026-11-10T09:00:00.000Z',
    lastVisitNumber: 'VIS-20261110-0003',
    hasActiveVisit: false,
    hasUnpaidInitialRegistration: false,
    previousVisitSummary: '2 visits · Last: VIS-20261110-0003 (COMPLETED)',
  },
};

const activePatient = {
  _id: 'p-active',
  patientCode: 'BMC-000502',
  fullName: 'Dawit Active',
  phone: '0911667788',
  sex: 'MALE',
  ageYears: 40,
  registrationDate: '2026-10-01T08:00:00.000Z',
  currentStatus: { code: 'OPD_WAITING', label: 'Waiting for OPD', tone: 'info' },
  roleSummary: {
    totalVisits: 1,
    lastVisitDate: '2026-12-19T09:00:00.000Z',
    lastVisitNumber: 'VIS-20261219-0001',
    hasActiveVisit: true,
    activeVisitNumber: 'VIS-20261219-0001',
    hasUnpaidInitialRegistration: false,
    previousVisitSummary: '1 visit · Last: VIS-20261219-0001 (OPD_WAITING)',
  },
};

describe('GlobalPatientSearchBar — Persistent Header Search & Direct Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRole = 'RECEPTIONIST';
  });

  it('allows Receptionist to search globally, deduplicates rows, blocks active-visit reactivation, and reactivates idle patient at 0.00 ETB', async () => {
    mockRole = 'RECEPTIONIST';
    advancedService.search.mockResolvedValue({
      data: {
        items: [idlePatient, idlePatient, activePatient],
      },
    });
    receptionService.reactivatePatientCard.mockResolvedValue({
      patient: idlePatient,
      visit: { _id: 'v-new-501', visitNumber: 'VIS-20261219-0501', tokenNumber: 5, status: 'OPD_WAITING' },
      registrationFeeAmount: 0,
      reactivated: true,
    });

    render(
      <MemoryRouter initialEntries={['/reception/cashier']}>
        <GlobalPatientSearchBar role="RECEPTIONIST" fullSearchRoute="/reception/search" />
      </MemoryRouter>
    );

    const input = screen.getByTestId('global-patient-search-input');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '0911' } });

    await waitFor(() => {
      expect(advancedService.search).toHaveBeenCalledWith({
        q: '0911',
        entity: 'PATIENTS',
        page: 1,
        limit: 8,
      });
      expect(screen.getAllByTestId('global-search-item-BMC-000501')).toHaveLength(1);
    });

    // Active visit button is disabled
    expect(screen.getByTestId('global-reactivate-btn-BMC-000502')).toBeDisabled();
    // OPD button is hidden for Receptionist
    expect(screen.queryByTestId('global-start-consult-btn-BMC-000501')).not.toBeInTheDocument();

    // Reactivate idle patient directly from global search dropdown
    fireEvent.click(screen.getByTestId('global-reactivate-btn-BMC-000501'));

    await waitFor(() => {
      expect(screen.getByTestId('reactivate-card-modal')).toBeInTheDocument();
      expect(screen.getByText(/Registration Fee: 0.00 ETB/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Reactivate & Send to OPD/i }));

    await waitFor(() => {
      expect(receptionService.reactivatePatientCard).toHaveBeenCalledWith(
        'p-idle',
        expect.objectContaining({ visitType: 'FOLLOW_UP' })
      );
      expect(mockShowTransferSuccess).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'PATIENT CARD REACTIVATED & SENT TO OPD!',
          meta: expect.arrayContaining([
            { label: 'Patient ID', value: 'BMC-000501' },
            { label: 'New Visit', value: 'VIS-20261219-0501' },
            { label: 'Reg Fee', value: '0.00 ETB' },
          ]),
        })
      );
    });
  });

  it('allows OPD Doctor on another consultation page to find non-queued patient and launch Start New Consultation directly', async () => {
    mockRole = 'OPD_DOCTOR';
    advancedService.search.mockResolvedValue({
      data: { items: [idlePatient] },
    });
    opdService.startConsultationForPatient.mockResolvedValue({
      visit: { _id: 'v-opd-99', visitNumber: 'VIS-20261219-0099' },
      reusedActiveVisit: false,
      registrationFeeAmount: 0,
    });

    render(
      <MemoryRouter initialEntries={['/opd/consultation/other-visit-id']}>
        <GlobalPatientSearchBar role="OPD_DOCTOR" fullSearchRoute="/opd/search" />
      </MemoryRouter>
    );

    const input = screen.getByTestId('global-patient-search-input');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Tig' } });

    const startBtn = await screen.findByTestId('global-start-consult-btn-BMC-000501');
    expect(screen.queryByTestId('global-reactivate-btn-BMC-000501')).not.toBeInTheDocument();

    fireEvent.click(startBtn);

    await waitFor(() => {
      expect(opdService.startConsultationForPatient).toHaveBeenCalledWith('p-idle');
      expect(mockNavigate).toHaveBeenCalledWith('/opd/consultation/v-opd-99');
    });
  });

  it('shows BOTH Reactivate Patient Card and Start New Consultation to System Admin', async () => {
    mockRole = 'SYSTEM_ADMIN';
    advancedService.search.mockResolvedValue({
      data: { items: [idlePatient] },
    });

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <GlobalPatientSearchBar role="SYSTEM_ADMIN" fullSearchRoute="/admin/search" />
      </MemoryRouter>
    );

    const input = screen.getByTestId('global-patient-search-input');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'BMC-000501' } });

    await waitFor(() => {
      expect(screen.getByTestId('global-reactivate-btn-BMC-000501')).toBeInTheDocument();
      expect(screen.getByTestId('global-start-consult-btn-BMC-000501')).toBeInTheDocument();
      expect(screen.getByTestId('global-history-btn-BMC-000501')).toBeInTheDocument();
    });
  });

  it('renders clear empty and error states with Retry button', async () => {
    mockRole = 'RECEPTIONIST';
    advancedService.search
      .mockRejectedValueOnce({ response: { data: { message: 'Temporary Atlas timeout' } } })
      .mockResolvedValueOnce({ data: { items: [] } });

    render(
      <MemoryRouter>
        <GlobalPatientSearchBar role="RECEPTIONIST" fullSearchRoute="/reception/search" />
      </MemoryRouter>
    );

    const input = screen.getByTestId('global-patient-search-input');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'NonExistent' } });

    await waitFor(() => {
      expect(screen.getByText(/Temporary Atlas timeout/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    await waitFor(() => {
      expect(screen.getByText(/No matching existing patients found/i)).toBeInTheDocument();
    });
  });
});
