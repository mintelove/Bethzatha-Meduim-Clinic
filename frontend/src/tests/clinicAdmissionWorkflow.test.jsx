import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import ClinicAdmissionTab from '../components/opd/ClinicAdmissionTab';
import { admissionService } from '../services/admission.service';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'opd-1', role: 'OPD_DOCTOR', displayName: 'Dr. Dawit', username: 'opd1' },
  }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../context/TransferSuccessContext', () => ({
  useTransferSuccess: () => ({ showTransferSuccess: vi.fn() }),
}));

vi.mock('../services/admission.service', () => ({
  admissionService: {
    listRoomsAndBeds: vi.fn(),
    getVisitAdmissions: vi.fn(),
    admitPatient: vi.fn(),
    extendAdmission: vi.fn(),
    sendToReceptionForPayment: vi.fn(),
    confirmDischarge: vi.fn(),
  },
}));

describe('ClinicAdmissionTab UI Workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    admissionService.listRoomsAndBeds.mockResolvedValue({
      rooms: [
        {
          _id: 'room-1',
          roomNumber: 'R101',
          name: 'Observation Room 1',
          wardType: 'OBSERVATION',
          floor: 'Ground Floor',
          beds: [
            { _id: 'bed-1', bedNumber: 'B1', code: 'R101-B1', status: 'AVAILABLE' },
            { _id: 'bed-2', bedNumber: 'B2', code: 'R101-B2', status: 'OCCUPIED', currentAdmissionId: { patientId: { fullName: 'Other Patient' } } },
          ],
        },
      ],
      summary: { totalBeds: 2, availableBeds: 1, occupiedBeds: 1, reservedBeds: 0, maintenanceBeds: 0 },
      pricing: { dailyBedPrice: 400, lateGraceMinutes: 60, currency: 'ETB' },
    });
    admissionService.getVisitAdmissions.mockResolvedValue({
      activeAdmission: null,
      visitAdmissions: [],
      patientHistory: [],
      linkedPrescriptions: [],
      invoicePayments: [],
      pricing: { dailyBedPrice: 400, lateGraceMinutes: 60, currency: 'ETB' },
    });
  });

  it('displays available beds, calculates 1-day (400 ETB) and 3-day (1,200 ETB) fees, and submits admission', async () => {
    admissionService.admitPatient.mockResolvedValue({
      admission: {
        _id: 'adm-1',
        admissionNumber: 'ADM-20261225-0001',
        roomNumberSnapshot: 'R101',
        bedNumberSnapshot: 'B1',
        billableDays: 3,
        dailyRateSnapshot: 400,
        totalAdmissionFee: 1200,
        remainingBalance: 1200,
        currencySnapshot: 'ETB',
        admissionStatus: 'ADMITTED',
        paymentStatus: 'PENDING',
      },
    });

    render(
      <MemoryRouter>
        <ClinicAdmissionTab
          activeVisit={{ _id: 'visit-1', patientId: { _id: 'pat-1', fullName: 'Abebe' } }}
          patient={{ _id: 'pat-1', fullName: 'Abebe', patientCode: 'BMC-000001' }}
          onOpenPrescriptionTab={vi.fn()}
        />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Clinic Admission & Bed Assignment/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Daily Rate: 400\.00 ETB\/day/i)).toBeInTheDocument();
    expect(screen.getAllByText('400.00 ETB', { exact: false }).length).toBeGreaterThanOrEqual(2);

    // Select 3 Days preset -> 1,200.00 ETB
    fireEvent.click(screen.getByRole('button', { name: /3 Days/i }));
    expect(screen.getAllByText('1200.00 ETB', { exact: false }).length).toBeGreaterThanOrEqual(1);

    // Occupied bed R101 / B2 is hidden from assignable list; available bed R101 / B1 is selectable
    expect(screen.queryByRole('button', { name: /R101 \/ B2/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /R101 \/ B1/i }));

    fireEvent.change(screen.getByLabelText(/Reason for Admission/i), {
      target: { value: 'Severe dehydration needing IV fluids' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm Patient Admission/i }));

    await waitFor(() => {
      expect(admissionService.admitPatient).toHaveBeenCalledTimes(1);
    });
    expect(admissionService.admitPatient.mock.calls[0][0]).toMatchObject({
      visitId: 'visit-1',
      bedId: 'bed-1',
      durationPreset: '3_DAYS',
      durationDays: 3,
    });
  });

  it('renders active admission actions: Extend Admission, Send to Reception for Bed Admission Payment, and Add Prescription', async () => {
    const onOpenRx = vi.fn();
    admissionService.getVisitAdmissions.mockResolvedValue({
      activeAdmission: {
        _id: 'adm-9',
        admissionNumber: 'ADM-20261225-0009',
        roomNumberSnapshot: 'R101',
        bedNumberSnapshot: 'B1',
        bedCodeSnapshot: 'R101-B1',
        admittedAt: '2026-12-25T08:00:00.000Z',
        expectedDischargeAt: '2026-12-26T08:00:00.000Z',
        billableDays: 1,
        lateDischargeDays: 0,
        dailyRateSnapshot: 400,
        currencySnapshot: 'ETB',
        totalAdmissionFee: 400,
        amountPaid: 0,
        remainingBalance: 400,
        admissionStatus: 'ADMITTED',
        paymentStatus: 'PENDING',
        reasonForAdmission: 'IV Hydration',
        extensionHistory: [],
        invoiceId: { invoiceNumber: 'INV-20261225-0009', status: 'UNPAID' },
      },
      visitAdmissions: [],
      patientHistory: [],
      linkedPrescriptions: [],
      invoicePayments: [],
      pricing: { dailyBedPrice: 400, lateGraceMinutes: 60, currency: 'ETB' },
    });

    render(
      <MemoryRouter>
        <ClinicAdmissionTab
          activeVisit={{ _id: 'visit-1', patientId: { _id: 'pat-1' } }}
          patient={{ _id: 'pat-1', fullName: 'Abebe' }}
          onOpenPrescriptionTab={onOpenRx}
        />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('ADM-20261225-0009')).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /Extend Admission/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send to Reception for Bed Admission Payment/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirm Discharge & Release Bed/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Add Prescription During Admission/i }));
    expect(onOpenRx).toHaveBeenCalledTimes(1);
  });
});
