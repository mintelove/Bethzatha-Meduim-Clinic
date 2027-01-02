import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import ConsultationWorkspacePage from '../pages/opd/ConsultationWorkspacePage';
import ReceptionDashboardPage from '../pages/reception/ReceptionDashboardPage';
import PrescriptionDispenseModal from '../components/reception/PrescriptionDispenseModal';
import { opdService } from '../services/opd.service';
import { receptionService } from '../services/reception.service';
import { storeService } from '../services/store.service';
import { transferService } from '../services/transfer.service';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u-1', username: 'Staff', displayName: 'Staff User', role: 'OPD_DOCTOR' },
    logout: vi.fn(),
  }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, unreadCount: 0, notifications: [] }),
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getQueue: vi.fn(),
    getLabCatalog: vi.fn(),
    getPatientClinicalHistory: vi.fn(),
    getVisitLabResults: vi.fn(),
    getPrescriptionDraft: vi.fn(),
    createPrescription: vi.fn(),
    acceptVisit: vi.fn(),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getDashboard: vi.fn(),
    getStockOverview: vi.fn(),
    confirmPayment: vi.fn(),
    downloadReceiptPdf: vi.fn(),
    searchPatients: vi.fn(),
  },
}));

vi.mock('../services/store.service', () => ({
  storeService: {
    getPrescriptionDetail: vi.fn(),
    dispensePrescription: vi.fn(),
    ensurePrescriptionInvoice: vi.fn(),
  },
}));

vi.mock('../services/transfer.service', () => ({
  transferService: {
    getIncomingArrivals: vi.fn().mockResolvedValue({ newArrivals: [], unacknowledgedCount: 0 }),
    acknowledgeArrivals: vi.fn().mockResolvedValue({}),
  },
}));

describe('OPD Post-Prescription Auto-Advance & Reception Glowing One-Click Dispensing Workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    transferService.getIncomingArrivals.mockResolvedValue({ newArrivals: [], unacknowledgedCount: 0 });
  });

  it('clears OPD consultation after Send Prescription to Reception and prepares Ready for Next Consultation with Start New Consultation', async () => {
    const queueVisits = [
      {
        _id: 'v-1',
        visitNumber: 'VIS-01',
        tokenNumber: 1,
        status: 'IN_CONSULTATION',
        patientId: { _id: 'p-1', patientCode: 'BMC-001', fullName: 'Patient One', sex: 'FEMALE', ageYears: 27 },
      },
      {
        _id: 'v-2',
        visitNumber: 'VIS-02',
        tokenNumber: 2,
        status: 'OPD_WAITING',
        patientId: { _id: 'p-2', patientCode: 'BMC-002', fullName: 'Patient Two Next', sex: 'MALE', ageYears: 35 },
      },
    ];

    opdService.getQueue.mockResolvedValueOnce(queueVisits).mockResolvedValue([queueVisits[1]]);
    opdService.getLabCatalog.mockResolvedValue({ categories: [], tests: [] });
    opdService.getPrescriptionDraft.mockResolvedValue(null);
    opdService.getVisitLabResults.mockResolvedValue([]);
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: queueVisits[0].patientId,
      allergies: [],
      visitTimeline: [{ visit: queueVisits[0], vitals: [], consultation: null, diagnoses: [], labRequests: [], prescriptions: [] }],
    });
    receptionService.getStockOverview.mockResolvedValue({
      items: [
        { _id: 'm-1', medicineName: 'Amoxicillin 500 mg', genericName: 'Amoxicillin', strength: '500 mg', dosageForm: 'CAPSULE', sellingPrice: 300, availableQuantity: 20, isActive: true },
      ],
    });
    opdService.createPrescription.mockResolvedValue({
      prescription: { _id: 'rx-1', prescriptionNumber: 'RX-20261217-0001' },
      invoice: { _id: 'inv-1', invoiceNumber: 'INV-20261217-0001', totalAmount: 3000 },
    });

    render(
      <MemoryRouter initialEntries={['/opd/consultation/v-1?tab=prescription']}>
        <ThemeProvider>
          <Routes>
            <Route path="/opd/consultation" element={<ConsultationWorkspacePage />} />
            <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Patient One')).toBeInTheDocument());

    // Option A is selected by default; switch to Option B to verify existing workflow is preserved
    expect(screen.getByTestId('rx-option-a-tab')).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByTestId('rx-option-b-tab'));

    fireEvent.click(screen.getByRole('button', { name: /\+ Select/i }));
    fireEvent.change(screen.getByLabelText(/Dosage/i), { target: { value: '1 capsule' } });
    fireEvent.change(screen.getByLabelText(/Frequency/i), { target: { value: 'Three times daily' } });

    fireEvent.click(screen.getByRole('button', { name: /Review Prescription & Send/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Send Prescription to Reception/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Send Prescription to Reception/i }));

    await waitFor(() => {
      expect(screen.getByText('Ready for Next Consultation')).toBeInTheDocument();
      expect(screen.getByText(/Prescription Sent to Reception \(RX-20261217-0001\)/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Patient Two Next/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByRole('button', { name: /Start New Consultation/i }).length).toBeGreaterThan(0);
    });
  });

  it('displays glowing NEW PRESCRIPTION banner & 5 clickable cards on Reception dashboard and completes payment + FEFO dispensing popup', async () => {
    receptionService.getDashboard.mockResolvedValue({
      todayRegisteredPatients: 2,
      waitingForOpdCount: 1,
      awaitingPaymentCount: 1,
      pendingLabPaymentsCount: 0,
      recentTransactions: [],
      pendingPaymentAlerts: [],
      dailyTransactionTrends: [],
      reportingPolicy: { currency: 'ETB', maxDays: 7, isRestricted: false },
      financialStats: {
        currency: 'ETB',
        newPrescriptionsCount: 1,
        pendingPaymentsCount: 1,
        pendingPaymentsAmount: 3000,
        pendingDispensingCount: 0,
        completedVisitsToday: 3,
        todayPharmacySalesTotal: 450,
        todayPharmacySalesCount: 1,
      },
      activePrescriptions: [
        {
          _id: 'rx-1',
          prescriptionNumber: 'RX-20261217-0001',
          paymentStatus: 'UNPAID',
          dispenseStatus: 'PENDING',
          issuedAt: new Date().toISOString(),
          patientId: { _id: 'p-1', fullName: 'Patient One', patientCode: 'BMC-001' },
          visitId: { _id: 'v-1', visitNumber: 'VIS-01' },
          doctorId: { displayName: 'Dr. Selamawi' },
          invoiceId: { _id: 'inv-1', status: 'UNPAID', totalAmount: 3000, balanceAmount: 3000 },
          totalAmount: 3000,
          items: [{ _id: 'it-1', medicineName: 'Amoxicillin 500 mg', quantity: 10, unitPrice: 300 }],
        },
      ],
      commandCenter: { patientStats: {}, clinicalOperations: {} },
    });

    const unpaidRx = {
      _id: 'rx-1',
      prescriptionNumber: 'RX-20261217-0001',
      currency: 'ETB',
      enabledPaymentMethods: ['CASH', 'TELEBIRR'],
      paymentStatus: 'UNPAID',
      dispenseStatus: 'PENDING',
      totalAmount: 3000,
      patientId: { fullName: 'Patient One', patientCode: 'BMC-001', sex: 'FEMALE', ageYears: 27 },
      visitId: { visitNumber: 'VIS-01', status: 'PHARMACY_PAYMENT_PENDING' },
      doctorId: { displayName: 'Dr. Selamawi' },
      invoiceId: { _id: 'inv-1', invoiceNumber: 'INV-001', status: 'UNPAID', totalAmount: 3000, balanceAmount: 3000 },
      items: [
        {
          _id: 'it-1',
          medicineId: { _id: 'm-1' },
          medicineName: 'Amoxicillin',
          strength: '500 mg',
          dosage: '1 capsule',
          route: 'ORAL',
          frequency: 'Three times daily',
          durationDays: 5,
          quantity: 10,
          dispensedQuantity: 0,
          unitPrice: 300,
          lineTotal: 3000,
          availableNonExpired: 20,
          fefoBatches: [{ batchNumber: 'BATCH-01', expiryDate: new Date(Date.now() + 90 * 86400000).toISOString(), remainingQuantity: 20 }],
        },
      ],
    };

    const paidRx = {
      ...unpaidRx,
      paymentStatus: 'PAID',
      invoiceId: { ...unpaidRx.invoiceId, status: 'PAID', balanceAmount: 0 },
      receipt: { _id: 'rcp-1', receiptNumber: 'RCP-001' },
    };

    const dispensedRx = {
      ...paidRx,
      dispenseStatus: 'DISPENSED',
      visitId: { ...paidRx.visitId, status: 'COMPLETED' },
      items: [{ ...paidRx.items[0], dispensedQuantity: 10, itemStatus: 'DISPENSED' }],
    };

    storeService.getPrescriptionDetail
      .mockResolvedValueOnce(unpaidRx)
      .mockResolvedValueOnce(paidRx)
      .mockResolvedValueOnce(dispensedRx);

    receptionService.confirmPayment.mockResolvedValue({
      payment: { paymentNumber: 'PAY-001' },
      receipt: { _id: 'rcp-1', receiptNumber: 'RCP-001' },
    });
    storeService.dispensePrescription.mockResolvedValue({
      prescription: { _id: 'rx-1', dispenseStatus: 'DISPENSED' },
      dispensedBatches: [{ medicineName: 'Amoxicillin', batchNumber: 'BATCH-01', quantity: 10 }],
      receipt: { _id: 'rcp-1', receiptNumber: 'RCP-001' },
      visitCompleted: true,
    });

    render(
      <MemoryRouter initialEntries={['/reception']}>
        <ThemeProvider>
          <ReceptionDashboardPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('NEW PRESCRIPTION')).toBeInTheDocument();
      expect(screen.getByText('New Prescriptions')).toBeInTheDocument();
      expect(screen.getAllByText('Pending Payments').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('Pending Dispensing')).toBeInTheDocument();
      expect(screen.getByText('Completed Visits')).toBeInTheDocument();
      expect(screen.getByText("Today's Pharmacy Sales")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Review, Pay & Dispense/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Collect & Confirm Payment/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Collect & Confirm Payment/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /PAYMENT CONFIRMED & DISPENSE MEDICINES/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /PAYMENT CONFIRMED & DISPENSE MEDICINES/i }));
    await waitFor(() => {
      expect(screen.getByText(/Visit Completed & Medicines Dispensed/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Print Receipt/i })).toBeInTheDocument();
    });
  });

  it('preserves prescription state and renders clear error when payment or dispensing fails', async () => {
    storeService.getPrescriptionDetail.mockResolvedValue({
      _id: 'rx-err',
      prescriptionNumber: 'RX-ERR-1',
      currency: 'ETB',
      enabledPaymentMethods: ['CASH'],
      paymentStatus: 'UNPAID',
      dispenseStatus: 'PENDING',
      totalAmount: 300,
      patientId: { fullName: 'Error Case Patient', patientCode: 'BMC-ERR' },
      visitId: { visitNumber: 'VIS-ERR' },
      invoiceId: { _id: 'inv-err', invoiceNumber: 'INV-ERR', status: 'UNPAID', totalAmount: 300, balanceAmount: 300 },
      items: [{ _id: 'i1', medicineId: { _id: 'm1' }, medicineName: 'Test Med', quantity: 1, dispensedQuantity: 0, unitPrice: 300, lineTotal: 300, availableNonExpired: 5, fefoBatches: [] }],
    });
    receptionService.confirmPayment.mockRejectedValue({
      response: { data: { message: 'Cashier drawer closed or duplicate payment blocked.' } },
    });

    render(
      <MemoryRouter>
        <PrescriptionDispenseModal isOpen prescriptionId="rx-err" onClose={vi.fn()} onSuccess={vi.fn()} />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByRole('button', { name: /Collect & Confirm Payment/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Collect & Confirm Payment/i }));

    await waitFor(() => {
      expect(screen.getByText('Cashier drawer closed or duplicate payment blocked.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Collect & Confirm Payment/i })).toBeInTheDocument();
    });
  });
});
