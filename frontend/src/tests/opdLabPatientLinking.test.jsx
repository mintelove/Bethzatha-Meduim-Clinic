import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import ConsultationWorkspacePage from '../pages/opd/ConsultationWorkspacePage';
import OpdDashboardShell from '../pages/dashboards/OpdDashboardShell';
import { opdService } from '../services/opd.service';
import { receptionService } from '../services/reception.service';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => opts?.defaultValue || key,
    i18n: { language: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'doc-1', role: 'OPD_DOCTOR', displayName: 'Dr. Test', username: 'opd' },
    logout: vi.fn(),
  }),
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'dark', toggleTheme: vi.fn() }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../context/TransferSuccessContext', () => ({
  useTransferSuccess: () => ({ showTransferSuccess: vi.fn() }),
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getStockOverview: vi.fn().mockResolvedValue({ items: [] }),
  },
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    listNotifications: vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0 }),
    getOpdDoctors: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getQueue: vi.fn(),
    getVisitById: vi.fn(),
    getLabCatalog: vi.fn(),
    getPatientClinicalHistory: vi.fn(),
    getVisitLabResults: vi.fn(),
    getRecentLabReports: vi.fn(),
    listUltrasoundRequests: vi.fn().mockResolvedValue([]),
    getPrescriptionDraft: vi.fn().mockResolvedValue(null),
    createLabRequest: vi.fn(),
  },
}));

const patA = { _id: '6b00000000000000000000a1', patientCode: 'BMC-00000A', fullName: 'Alpha Patient', sex: 'FEMALE', ageYears: 29, phone: '0911000001' };
const patB = { _id: '6b00000000000000000000b2', patientCode: 'BMC-00000B', fullName: 'Beta Patient', sex: 'MALE', ageYears: 44, phone: '0911000002' };
const visitA = { _id: '6b11111111111111111111a1', visitNumber: 'VIS-A-0001', tokenNumber: 1, status: 'IN_CONSULTATION', patientId: patA };
const visitB = { _id: '6b22222222222222222222b2', visitNumber: 'VIS-B-0002', tokenNumber: 2, status: 'IN_CONSULTATION', patientId: patB };

const catalogMock = {
  categories: [{ _id: 'cat1', nameEn: 'Hematology', departmentType: 'LABORATORY', isActive: true }],
  tests: [{ _id: 'test-cbc', code: 'CBC', nameEn: 'Complete Blood Count', categoryId: 'cat1', price: 300, isActive: true, individuallySelectable: true }],
};

describe('OPD Consultation Workspace — Strict Patient/Visit Isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    opdService.getLabCatalog.mockResolvedValue(catalogMock);
    opdService.getQueue.mockResolvedValue([visitA, visitB]);
    opdService.getVisitLabResults.mockResolvedValue([]);
    opdService.getRecentLabReports.mockResolvedValue([
      {
        _id: 'other-req',
        requestNumber: 'LAB-OTHER-9999',
        patientId: { _id: '6b9999999999999999999999', patientCode: 'BMC-OTHER', fullName: 'Unrelated Other Patient' },
        visitId: { _id: '6b9999999999999999999998', visitNumber: 'VIS-OTHER-99' },
        items: [
          {
            _id: 'other-item',
            testNameSnapshotEn: 'Unrelated Test',
            result: { parameters: [{ key: 'p1', label: 'Marker', value: '5', unit: '', referenceRange: '', flag: 'NORMAL' }] },
          },
        ],
      },
    ]);
  });

  it('never renders other patients recentLabReports inside an active consultation Lab & Radiology Results tab', async () => {
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: patA,
      allergies: [],
      visitTimeline: [{ visit: visitA, vitals: [], diagnoses: [], labRequests: [], prescriptions: [] }],
      labRequests: [],
    });

    render(
      <MemoryRouter initialEntries={[`/opd/consultation/${visitA._id}?tab=results`]}>
        <Routes>
          <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Alpha Patient')).toBeInTheDocument();
    });

    expect(screen.queryByText('Unrelated Other Patient')).not.toBeInTheDocument();
    expect(screen.queryByText('LAB-OTHER-9999')).not.toBeInTheDocument();
  });

  it('sends explicit authoritative patientId and visitId for Patient B and displays ordering banner', async () => {
    opdService.getPatientClinicalHistory.mockImplementation(async (pid) => ({
      patient: pid === patB._id ? patB : patA,
      allergies: [],
      visitTimeline: [{ visit: pid === patB._id ? visitB : visitA, vitals: [], diagnoses: [], labRequests: [], prescriptions: [] }],
      labRequests: [],
    }));
    opdService.createLabRequest.mockResolvedValue({
      labRequest: { _id: 'lr-b', requestNumber: 'LAB-B-0001' },
      invoice: { _id: 'inv-b', invoiceNumber: 'INV-B-0001' },
    });

    render(
      <MemoryRouter initialEntries={[`/opd/consultation/${visitB._id}?tab=investigations`]}>
        <Routes>
          <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage />} />
        </Routes>
      </MemoryRouter>
    );

    const banner = await screen.findByTestId('lab-order-patient-banner');
    expect(banner).toHaveTextContent('Beta Patient');
    expect(banner).toHaveTextContent('BMC-00000B');
    expect(banner).toHaveTextContent('VIS-B-0002');

    // Expand category & select CBC test
    fireEvent.click(screen.getByText(/Hematology/i));
    const testCheckbox = await screen.findByText('Complete Blood Count');
    fireEvent.click(testCheckbox);

    const submitBtn = screen.getByRole('button', { name: /Send Investigation|Submit/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(opdService.createLabRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          patientId: patB._id,
          visitId: visitB._id,
          testTypeIds: ['test-cbc'],
        })
      );
    });
  });

  it('preserves active visitId in sidebar links when clicking Investigation Requests inside an active consultation', async () => {
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: patA,
      allergies: [],
      visitTimeline: [{ visit: visitA, vitals: [], diagnoses: [], labRequests: [], prescriptions: [] }],
      labRequests: [],
    });

    const LocationProbe = () => {
      const loc = useLocation();
      return <div data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</div>;
    };

    render(
      <MemoryRouter initialEntries={[`/opd/consultation/${visitA._id}`]}>
        <LocationProbe />
        <Routes>
          <Route path="/opd/*" element={<OpdDashboardShell />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loc-probe')).toHaveTextContent(`/opd/consultation/${visitA._id}`);
    });

    const invLink = document.querySelector(`a[href*="/opd/consultation/${visitA._id}?tab=investigations"]`);
    expect(invLink).toBeTruthy();
    expect(invLink.getAttribute('href')).toBe(`/opd/consultation/${visitA._id}?tab=investigations`);
  });
});
