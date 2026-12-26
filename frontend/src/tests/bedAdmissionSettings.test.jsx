import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import ClinicSettingsPage from '../pages/admin/ClinicSettingsPage';
import ClinicAdmissionTab from '../components/opd/ClinicAdmissionTab';
import AdminBedAdmissionOverview from '../components/admin/AdminBedAdmissionOverview';
import { adminService } from '../services/admin.service';
import { admissionService } from '../services/admission.service';

vi.mock('../context/AuthContext', () => ({
  ROLE_HOME_PATHS: { SYSTEM_ADMIN: '/admin', OPD_DOCTOR: '/opd' },
  useAuth: () => ({
    user: { _id: 'adm-1', username: 'Admin', displayName: 'System Admin', role: 'SYSTEM_ADMIN' },
    logout: vi.fn(),
  }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false, unreadCount: 0, notifications: [] }),
}));

vi.mock('../context/TransferSuccessContext', () => ({
  useTransferSuccess: () => ({ showTransferSuccess: vi.fn() }),
}));

vi.mock('../services/admin.service', () => ({
  adminService: {
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
  },
}));

vi.mock('../services/admission.service', () => ({
  admissionService: {
    getOverview: vi.fn(),
    listRoomsAndBeds: vi.fn(),
    updatePricingSettings: vi.fn(),
    createRoom: vi.fn(),
    updateRoom: vi.fn(),
    deleteRoom: vi.fn(),
    createBed: vi.fn(),
    updateBed: vi.fn(),
    deleteBed: vi.fn(),
    getVisitAdmissions: vi.fn(),
    admitPatient: vi.fn(),
  },
}));

const MOCK_ROOMS_DATA = {
  rooms: [
    {
      _id: 'r1',
      roomNumber: 'ROOM-01',
      name: 'General Room 01',
      wardType: 'GENERAL',
      floor: 'Ground Floor',
      dailyPrice: null,
      effectiveRoomPrice: 400,
      priceSource: 'GLOBAL',
      roomStatus: 'AVAILABLE',
      isActive: true,
      totalBedsCount: 2,
      availableBedsCount: 2,
      occupiedBedsCount: 0,
      beds: [
        { _id: 'b1', roomId: 'r1', bedNumber: 'B1', code: 'ROOM-01-B1', status: 'AVAILABLE', isActive: true, isAssignable: true, dailyPrice: null, effectiveDailyPrice: 400, priceSource: 'GLOBAL' },
        { _id: 'b2', roomId: 'r1', bedNumber: 'B2', code: 'ROOM-01-B2', status: 'MAINTENANCE', isActive: true, isAssignable: false, dailyPrice: null, effectiveDailyPrice: 400, priceSource: 'GLOBAL' },
      ],
    },
    {
      _id: 'r2',
      roomNumber: 'ROOM-02',
      name: 'Private Suite 02',
      wardType: 'PRIVATE',
      floor: '1st Floor',
      dailyPrice: 500,
      effectiveRoomPrice: 500,
      priceSource: 'ROOM',
      roomStatus: 'AVAILABLE',
      isActive: true,
      totalBedsCount: 2,
      availableBedsCount: 2,
      occupiedBedsCount: 0,
      beds: [
        { _id: 'b3', roomId: 'r2', bedNumber: 'B1', code: 'ROOM-02-B1', status: 'AVAILABLE', isActive: true, isAssignable: true, dailyPrice: null, effectiveDailyPrice: 500, priceSource: 'ROOM' },
        { _id: 'b4', roomId: 'r2', bedNumber: 'B2', code: 'ROOM-02-B2', status: 'AVAILABLE', isActive: true, isAssignable: true, dailyPrice: 650, effectiveDailyPrice: 650, priceSource: 'BED' },
      ],
    },
    {
      _id: 'r3',
      roomNumber: 'ROOM-03',
      name: 'Disabled Ward',
      wardType: 'GENERAL',
      floor: 'Ground Floor',
      dailyPrice: null,
      effectiveRoomPrice: 400,
      priceSource: 'GLOBAL',
      roomStatus: 'INACTIVE',
      isActive: false,
      totalBedsCount: 1,
      availableBedsCount: 0,
      occupiedBedsCount: 0,
      beds: [
        { _id: 'b5', roomId: 'r3', bedNumber: 'B1', code: 'ROOM-03-B1', status: 'AVAILABLE', isActive: true, isAssignable: false, dailyPrice: null, effectiveDailyPrice: 400, priceSource: 'GLOBAL' },
      ],
    },
  ],
  summary: {
    totalRooms: 3,
    activeRooms: 2,
    totalBeds: 4,
    availableBeds: 3,
    occupiedBeds: 0,
    reservedBeds: 0,
    maintenanceBeds: 1,
  },
  pricing: { dailyBedPrice: 400, lateGraceMinutes: 60, currency: 'ETB' },
};

const MOCK_OVERVIEW = {
  totalRooms: 3,
  activeRooms: 2,
  totalBeds: 4,
  availableBeds: 3,
  occupiedBeds: 0,
  reservedBeds: 0,
  maintenanceBeds: 1,
  activeAdmissions: 2,
  pendingAdmissionPayments: 2,
  pendingAdmissionBalance: 2300,
  defaultDailyPrice: 400,
  currency: 'ETB',
};

describe('Clinic Admission & Bed Assignment Settings UI, OPD 3-Tier Effective Pricing & Admin Overview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminService.getSettings.mockResolvedValue({
      clinicNameEn: 'Bethzatha Medium Clinic',
      currency: 'ETB',
      bedAdmissionDailyFee: 400,
      bedAdmissionLateGraceMinutes: 60,
    });
    admissionService.listRoomsAndBeds.mockResolvedValue(MOCK_ROOMS_DATA);
    admissionService.getOverview.mockResolvedValue(MOCK_OVERVIEW);
    admissionService.updatePricingSettings.mockResolvedValue({
      dailyBedPrice: 450,
      lateGraceMinutes: 60,
      currency: 'ETB',
    });
  });

  it('renders Clinic Admission & Bed Assignment tab in Admin Settings with Global/Room/Bed prices and saves global pricing', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/settings?tab=admissions']}>
        <ThemeProvider>
          <Routes>
            <Route path="/admin/settings" element={<ClinicSettingsPage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(await screen.findByTestId('admin-bed-admission-settings')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Clinic Admission & Bed Assignment/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/ROOM-01 — General Room 01/i)).toBeInTheDocument();
    expect(screen.getByText(/ROOM-02 — Private Suite 02/i)).toBeInTheDocument();
    expect(screen.getByText(/650\.00 ETB\/day/i)).toBeInTheDocument();

    // Update global price
    const priceInput = screen.getByLabelText(/Global Default Daily Bed Price/i);
    fireEvent.change(priceInput, { target: { value: '450' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Global Pricing/i }));

    await waitFor(() => {
      expect(admissionService.updatePricingSettings).toHaveBeenCalledWith({
        dailyBedPrice: 450,
        lateGraceMinutes: 60,
      });
    });
  });

  it('shows only available rooms & beds in OPD ClinicAdmissionTab and recalculates estimated cost dynamically using Bed/Room/Global pricing', async () => {
    admissionService.getVisitAdmissions.mockResolvedValue({
      activeAdmission: null,
      visitAdmissions: [],
      patientHistory: [],
      linkedPrescriptions: [],
      invoicePayments: [],
      pricing: { dailyBedPrice: 400, lateGraceMinutes: 60, currency: 'ETB' },
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <ClinicAdmissionTab
            activeVisit={{ _id: 'v-1', visitNumber: 'VIS-1', patientId: 'p-1' }}
            patient={{ _id: 'p-1', fullName: 'Hanna Tesfaye' }}
          />
        </ThemeProvider>
      </MemoryRouter>
    );

    // Wait for available rooms to load; inactive ROOM-03 is hidden from dropdown
    const roomSelect = await screen.findByLabelText(/Available Clinic Room/i);
    expect(roomSelect.textContent).toContain('ROOM-01');
    expect(roomSelect.textContent).toContain('ROOM-02');
    expect(roomSelect.textContent).not.toContain('ROOM-03');

    // Switch to ROOM-02 (500 ETB/day) -> Bed B1 (500) & Bed B2 (650) shown
    fireEvent.change(roomSelect, { target: { value: 'r2' } });
    expect(screen.getByText(/500 ETB\/day \(Room\)/i)).toBeInTheDocument();
    expect(screen.getByText(/650 ETB\/day \(Bed\)/i)).toBeInTheDocument();

    // Click Bed B2 (650 ETB/day) and 2 Days -> Estimated Total becomes 1,300.00 ETB
    fireEvent.click(screen.getByRole('button', { name: /ROOM-02 \/ B2/i }));
    fireEvent.click(screen.getByRole('button', { name: /2 Days/i }));
    expect(screen.getAllByText(/1300\.00 ETB/i).length).toBeGreaterThanOrEqual(1);
  });

  it('renders clickable Admin Dashboard Bed Admission Overview with all 7 required metrics', async () => {
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <ThemeProvider>
          <Routes>
            <Route path="/admin" element={<AdminBedAdmissionOverview />} />
            <Route path="/admin/settings" element={<div>Admin Settings Target</div>} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    const overview = await screen.findByTestId('admin-bed-admission-overview');
    expect(overview).toHaveTextContent('Total Rooms');
    expect(overview).toHaveTextContent('Total Beds');
    expect(overview).toHaveTextContent('Available Beds');
    expect(overview).toHaveTextContent('Occupied Beds');
    expect(overview).toHaveTextContent('Beds Under Maintenance');
    expect(overview).toHaveTextContent('Active Admissions');
    expect(overview).toHaveTextContent('Pending Bed Payments');
    expect(overview).toHaveTextContent('2300.00 ETB pending');

    fireEvent.click(screen.getByRole('button', { name: /Room & Price Settings/i }));
    expect(await screen.findByText('Admin Settings Target')).toBeInTheDocument();
  });
});
