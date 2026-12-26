import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import AdmissionsDashboardPage from '../pages/common/AdmissionsDashboardPage';
import { admissionService } from '../services/admission.service';

let mockUser = { _id: 'admin-1', role: 'SYSTEM_ADMIN', displayName: 'Clinic Admin', username: 'admin' };

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../services/admission.service', () => ({
  admissionService: {
    listAdmissions: vi.fn(),
    getAdmissionById: vi.fn(),
    extendAdmission: vi.fn(),
    recalculateCharges: vi.fn(),
    sendToReceptionForPayment: vi.fn(),
    confirmDischarge: vi.fn(),
    createRoom: vi.fn(),
    createBed: vi.fn(),
    updateBedStatus: vi.fn(),
  },
}));

const pendingAdmissionRow = {
  _id: 'adm-pending-1',
  admissionNumber: 'ADM-20261225-0001',
  patientId: { _id: 'pat-1', fullName: 'Abebe Kebede', patientCode: 'BMC-000010' },
  visitId: { _id: 'visit-1', visitNumber: 'VIS-0001' },
  invoiceId: { _id: 'inv-1', invoiceNumber: 'INV-BED-0001', balanceAmount: 400 },
  roomNumberSnapshot: 'R101',
  roomNameSnapshot: 'Observation Room 1',
  bedNumberSnapshot: 'B1',
  bedCodeSnapshot: 'R101-B1',
  admittedAt: '2026-12-25T08:00:00.000Z',
  expectedDischargeAt: '2026-12-26T08:00:00.000Z',
  actualDischargeAt: null,
  billableDays: 1,
  dailyRateSnapshot: 400,
  totalAdmissionFee: 400,
  amountPaid: 0,
  remainingBalance: 400,
  currencySnapshot: 'ETB',
  admissionStatus: 'ADMITTED',
  paymentStatus: 'PENDING',
  reasonForAdmission: 'Acute IV hydration',
  isOverdue: false,
};

const dashboardPayload = {
  admissions: [pendingAdmissionRow],
  summary: {
    currentlyAdmittedCount: 1,
    availableBedsCount: 5,
    occupiedBedsCount: 1,
    reservedBedsCount: 0,
    maintenanceBedsCount: 0,
    totalBedsCount: 6,
    pendingPaymentCount: 1,
    expectedDischargeTodayCount: 0,
    overdueDischargeCount: 0,
    totalPendingBalance: 400,
    dailyBedPrice: 400,
    currency: 'ETB',
  },
  rooms: [],
};

describe('AdmissionsDashboardPage — Pending Payments Visibility & Role Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'admin-1', role: 'SYSTEM_ADMIN', displayName: 'Clinic Admin', username: 'admin' };
    admissionService.listAdmissions.mockResolvedValue(dashboardPayload);
    admissionService.getAdmissionById.mockResolvedValue({
      admission: pendingAdmissionRow,
      payments: [],
      prescriptions: [],
    });
    admissionService.extendAdmission.mockResolvedValue({
      admission: { ...pendingAdmissionRow, billableDays: 3, totalAdmissionFee: 1200, remainingBalance: 1200 },
    });
    admissionService.recalculateCharges.mockResolvedValue({
      admission: pendingAdmissionRow,
    });
    admissionService.sendToReceptionForPayment.mockResolvedValue({
      admission: { ...pendingAdmissionRow, admissionStatus: 'PAYMENT_PENDING' },
    });
    admissionService.confirmDischarge.mockResolvedValue({
      admission: { ...pendingAdmissionRow, admissionStatus: 'DISCHARGED' },
    });
  });

  it('loads Pending Payments tab directly from ?status=PAYMENT_PENDING, displays admitted unpaid patient, and matches KPI summary', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/admissions?status=PAYMENT_PENDING']}>
        <AdmissionsDashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(admissionService.listAdmissions).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'PAYMENT_PENDING' })
      );
    });

    // KPI counts & amounts match table data
    expect(screen.getByTestId('kpi-currently-admitted')).toHaveTextContent('1');
    expect(screen.getByTestId('kpi-pending-count')).toHaveTextContent('1');
    expect(screen.getByTestId('kpi-pending-balance')).toHaveTextContent('400.00 ETB');

    // Patient admission record is visible in Pending Payments table
    expect(screen.getByText('ADM-20261225-0001')).toBeInTheDocument();
    expect(screen.getByText('Abebe Kebede')).toBeInTheDocument();
    expect(screen.getByText('BMC-000010')).toBeInTheDocument();
    expect(screen.getByText(/R101 \/ B1/)).toBeInTheDocument();
    expect(screen.getByText(/Balance: 400\.00 ETB/)).toBeInTheDocument();
    expect(screen.getByText('ADMITTED')).toBeInTheDocument();
    expect(screen.getByText('PENDING')).toBeInTheDocument();

    // Admin sees all operational actions
    expect(screen.getByRole('button', { name: /^View$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Extend Stay/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Recalculate/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send to Reception/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Process Payment/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Discharge \(Override\)/i })).toBeInTheDocument();
  });

  it('supports View Details modal, Extend Stay modal, Recalculate, Send to Reception, and Admin Override Discharge', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/admissions?status=PAYMENT_PENDING']}>
        <AdmissionsDashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Abebe Kebede')).toBeInTheDocument();
    });

    // 1. View Details modal
    fireEvent.click(screen.getByRole('button', { name: /^View$/i }));
    await waitFor(() => {
      expect(admissionService.getAdmissionById).toHaveBeenCalledWith('adm-pending-1');
    });
    expect(screen.getByText(/Admission Details — ADM-20261225-0001/i)).toBeInTheDocument();

    // 2. Recalculate Bed Charges
    fireEvent.click(screen.getByRole('button', { name: /Recalculate/i }));
    await waitFor(() => {
      expect(admissionService.recalculateCharges).toHaveBeenCalledWith('adm-pending-1');
    });

    // 3. Send to Reception
    fireEvent.click(screen.getByRole('button', { name: /Send to Reception/i }));
    await waitFor(() => {
      expect(admissionService.sendToReceptionForPayment).toHaveBeenCalledWith('adm-pending-1', {});
    });

    // 4. Extend Stay modal (+2 days -> projected 3 days = 1200.00 ETB)
    fireEvent.click(screen.getByRole('button', { name: /Extend Stay/i }));
    const daysInput = screen.getByLabelText(/Additional Days/i);
    fireEvent.change(daysInput, { target: { value: '2' } });
    expect(screen.getByText(/Projected Total: 3 day\(s\) = 1200\.00 ETB/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Confirm Stay Extension/i }));
    await waitFor(() => {
      expect(admissionService.extendAdmission).toHaveBeenCalledWith('adm-pending-1', {
        additionalDays: 2,
        reason: 'Continued clinical observation',
      });
    });

    // 5. Admin Override Discharge modal
    fireEvent.click(screen.getByRole('button', { name: /Discharge \(Override\)/i }));
    fireEvent.change(screen.getByLabelText(/Override Reason/i), {
      target: { value: 'Approved deferred settlement by clinic director' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Discharge with Admin Override/i }));
    await waitFor(() => {
      expect(admissionService.confirmDischarge).toHaveBeenCalledWith('adm-pending-1', {
        dischargeNotes: undefined,
        adminOverride: true,
        overrideReason: 'Approved deferred settlement by clinic director',
      });
    });
  });

  it('enforces Receptionist RBAC: shows Process Payment & View but hides clinical/admin actions', async () => {
    mockUser = { _id: 'rec-1', role: 'RECEPTIONIST', displayName: 'Receptionist', username: 'rec1' };

    render(
      <MemoryRouter initialEntries={['/reception/admissions?status=PAYMENT_PENDING']}>
        <AdmissionsDashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Abebe Kebede')).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /^View$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Process Payment/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Extend Stay/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Recalculate/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send to Reception/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Discharge(\s*\(Override\))?$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Bed Pricing/i })).not.toBeInTheDocument();
  });
});
