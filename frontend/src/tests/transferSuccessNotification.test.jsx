import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import { TransferSuccessProvider, useTransferSuccess } from '../context/TransferSuccessContext';
import PatientRegistrationPage from '../pages/reception/PatientRegistrationPage';
import CashierPage from '../pages/reception/CashierPage';
import ConsultationWorkspacePage from '../pages/opd/ConsultationWorkspacePage';
import LabWorkspacePage from '../pages/lab/LabWorkspacePage';
import PrescriptionDispenseModal from '../components/reception/PrescriptionDispenseModal';
import { receptionService } from '../services/reception.service';
import { opdService } from '../services/opd.service';
import { labService } from '../services/lab.service';
import { storeService } from '../services/store.service';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u-1', username: 'Staff', displayName: 'Staff Physician', role: 'OPD_DOCTOR' },
    logout: vi.fn(),
  }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false, unreadCount: 0, notifications: [] }),
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getBillingPolicy: vi.fn(),
    registerPatient: vi.fn(),
    listInvoices: vi.fn(),
    listPayments: vi.fn(),
    getInvoiceDetails: vi.fn(),
    confirmPayment: vi.fn(),
    getStockOverview: vi.fn(),
    sendVisitToOpd: vi.fn(),
    downloadReceiptPdf: vi.fn(),
  },
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getQueue: vi.fn(),
    getLabCatalog: vi.fn(),
    getPatientClinicalHistory: vi.fn(),
    getVisitLabResults: vi.fn(),
    getRecentLabReports: vi.fn(),
    getPrescriptionDraft: vi.fn(),
    listUltrasoundRequests: vi.fn(),
    createLabRequest: vi.fn(),
    createUltrasoundRequest: vi.fn(),
    createPrescription: vi.fn(),
    acceptVisit: vi.fn(),
  },
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    getOpdDoctors: vi.fn(),
    getRequestDetails: vi.fn(),
    saveResult: vi.fn(),
    finalizeReport: vi.fn(),
    returnForPayment: vi.fn(),
  },
}));

vi.mock('../services/store.service', () => ({
  storeService: {
    getPrescriptionDetail: vi.fn(),
    dispensePrescription: vi.fn(),
    ensurePrescriptionInvoice: vi.fn(),
  },
}));

function TransferTriggerHarness({ payload }) {
  const { showTransferSuccess } = useTransferSuccess();
  return (
    <button type="button" onClick={() => showTransferSuccess(payload)}>
      Trigger Transfer
    </button>
  );
}

describe('ETU-Style Large Animated Transfer Success Notification System', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.setAttribute('data-theme', 'dark');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('displays animated DATA SENT SUCCESSFULLY! overlay, closes on button click, auto-dismisses cleanly, deduplicates identical triggers, and renders in dark & light themes', () => {
    vi.useFakeTimers();

    const { rerender } = render(
      <TransferSuccessProvider>
        <TransferTriggerHarness
          payload={{
            title: 'INVESTIGATION REQUEST SENT SUCCESSFULLY!',
            description: 'Successfully transferred to Laboratory/Radiology.',
            meta: [{ label: 'Request', value: 'LAB-20261217-0100' }],
            durationMs: 2500,
            dedupeKey: 'test-dedupe-1',
          }}
        />
      </TransferSuccessProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Transfer' }));

    const overlay = screen.getByTestId('transfer-success-overlay');
    expect(overlay).toBeInTheDocument();
    expect(screen.getByText('DATA SENT SUCCESSFULLY!')).toBeInTheDocument();
    expect(screen.getByText('INVESTIGATION REQUEST SENT SUCCESSFULLY!')).toBeInTheDocument();
    expect(screen.getByText('Successfully transferred to Laboratory/Radiology.')).toBeInTheDocument();
    expect(screen.getByText('LAB-20261217-0100')).toBeInTheDocument();
    expect(overlay.querySelector('.transfer-success-check-svg')).not.toBeNull();

    // Switch theme attribute to light and verify overlay remains rendered
    document.documentElement.setAttribute('data-theme', 'light');
    expect(screen.getByTestId('transfer-success-overlay')).toBeInTheDocument();

    // Clicking Close button starts closing transition and removes overlay
    fireEvent.click(screen.getByRole('button', { name: 'Close success notification' }));
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.queryByTestId('transfer-success-overlay')).not.toBeInTheDocument();

    // Clicking Trigger again within 2.5s dedupe window should NOT re-open identical popup
    fireEvent.click(screen.getByRole('button', { name: 'Trigger Transfer' }));
    expect(screen.queryByTestId('transfer-success-overlay')).not.toBeInTheDocument();

    // Triggering a distinct transfer opens and then auto-dismisses after durationMs + exit transition
    rerender(
      <TransferSuccessProvider>
        <TransferTriggerHarness
          payload={{
            title: 'PATIENT SENT TO OPD SUCCESSFULLY!',
            description: 'Successfully transferred to OPD Doctor.',
            durationMs: 2400,
            dedupeKey: 'test-dedupe-2',
          }}
        />
      </TransferSuccessProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Trigger Transfer' }));
    expect(screen.getByText('PATIENT SENT TO OPD SUCCESSFULLY!')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2400);
    });
    expect(screen.getByTestId('transfer-success-overlay')).toHaveClass('is-closing');

    act(() => {
      vi.advanceTimersByTime(280);
    });
    expect(screen.queryByTestId('transfer-success-overlay')).not.toBeInTheDocument();
  });

  it('triggers PATIENT SENT TO OPD SUCCESSFULLY! on PatientRegistrationPage only when backend succeeds and never on failure', async () => {
    receptionService.getBillingPolicy.mockResolvedValue({
      registrationFee: 100,
      consultationFee: 0,
      currency: 'ETB',
      enabledPaymentMethods: ['CASH'],
    });
    labService.getOpdDoctors.mockResolvedValue([
      { _id: 'doc-1', username: 'OPD doctor', displayName: 'Dr. Selamawi' },
    ]);

    render(
      <MemoryRouter>
        <ThemeProvider>
          <TransferSuccessProvider>
            <PatientRegistrationPage />
          </TransferSuccessProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Full Name/i)).toBeInTheDocument();
    });

    // Validation failure should not open popup
    fireEvent.click(screen.getByRole('button', { name: /Register New Patient/i }));
    expect(screen.queryByTestId('transfer-success-overlay')).not.toBeInTheDocument();

    // Fill required fields
    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Abebe Bekele' } });
    fireEvent.change(screen.getByLabelText(/Age \(Years\)/i), { target: { value: '32' } });
    fireEvent.change(screen.getByLabelText(/Phone Number/i), { target: { value: '+251911223344' } });
    fireEvent.change(screen.getByLabelText(/Address/i), { target: { value: 'Bole, Addis Ababa' } });

    // Failed registration payment should NEVER show transfer success overlay
    receptionService.registerPatient.mockRejectedValueOnce({
      response: { data: { message: 'Simulated payment decline' } },
    });

    fireEvent.click(screen.getByRole('button', { name: /Register New Patient/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Confirm Payment & Register Patient/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Payment & Register Patient/i }));

    await waitFor(() => {
      expect(screen.getByText(/Simulated payment decline/i)).toBeInTheDocument();
    });
    expect(screen.queryByTestId('transfer-success-overlay')).not.toBeInTheDocument();

    // Successful registration + OPD queue confirmation shows animated overlay
    receptionService.registerPatient.mockResolvedValueOnce({
      patient: { _id: 'pat-1', patientCode: 'BMC-000900', fullName: 'Abebe Bekele' },
      visit: { _id: 'vis-1', visitNumber: 'VIS-20261217-0900', status: 'OPD_WAITING', assignedDoctorId: { displayName: 'Dr. Selamawi' } },
      invoice: { _id: 'inv-1', invoiceNumber: 'INV-20261217-0900', status: 'PAID' },
      payment: { _id: 'pay-1', amount: 100 },
      receipt: { _id: 'rcp-1', receiptNumber: 'RCP-20261217-0900' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm Payment & Register Patient/i }));

    await waitFor(() => {
      expect(screen.getByTestId('transfer-success-overlay')).toBeInTheDocument();
      expect(screen.getByText('PATIENT SENT TO OPD SUCCESSFULLY!')).toBeInTheDocument();
      expect(screen.getByText(/Successfully transferred to Dr\. Selamawi/i)).toBeInTheDocument();
    });
  });

  it('triggers Investigation, Ultrasound & Prescription animations in ConsultationWorkspacePage and blocks false popups on rejection', async () => {
    opdService.getQueue.mockResolvedValue([
      {
        _id: 'vis-opd-1',
        visitNumber: 'VIS-20261217-0500',
        tokenNumber: 5,
        status: 'IN_CONSULTATION',
        patientId: { _id: 'pat-opd-1', patientCode: 'BMC-000500', fullName: 'Almaz Tadesse', sex: 'FEMALE', ageYears: 30 },
      },
    ]);
    opdService.getLabCatalog.mockResolvedValue({
      categories: [{ _id: 'cat-1', nameEn: 'CBC (Complete Blood Count)', departmentType: 'LABORATORY' }],
      tests: [
        {
          _id: 'test-1',
          categoryId: { _id: 'cat-1', nameEn: 'CBC (Complete Blood Count)' },
          nameEn: 'CBC (Complete Blood Count)',
          price: 300,
          departmentType: 'LABORATORY',
          individuallySelectable: true,
          isActive: true,
        },
      ],
    });
    opdService.getVisitLabResults.mockResolvedValue([]);
    opdService.getRecentLabReports.mockResolvedValue([]);
    opdService.listUltrasoundRequests.mockResolvedValue([]);
    opdService.getPrescriptionDraft.mockResolvedValue(null);
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: { _id: 'pat-opd-1', patientCode: 'BMC-000500', fullName: 'Almaz Tadesse', sex: 'FEMALE', ageYears: 30 },
      allergies: [],
      visitTimeline: [
        { visit: { _id: 'vis-opd-1', visitNumber: 'VIS-20261217-0500', status: 'IN_CONSULTATION' }, vitals: [], diagnoses: [], labRequests: [], prescriptions: [] },
      ],
    });
    receptionService.getStockOverview.mockResolvedValue({
      items: [
        { _id: 'med-1', medicineName: 'Amoxicillin 500 mg', genericName: 'Amoxicillin', strength: '500 mg', dosageForm: 'CAPSULE', sellingPrice: 300, availableQuantity: 25, isActive: true },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/opd/consultation/vis-opd-1?tab=investigations']}>
        <ThemeProvider>
          <TransferSuccessProvider>
            <Routes>
              <Route path="/opd/consultation" element={<ConsultationWorkspacePage />} />
              <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage />} />
            </Routes>
          </TransferSuccessProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Almaz Tadesse')).toBeInTheDocument());

    // 1. Investigation request rejection must NOT show success overlay
    fireEvent.click(screen.getByRole('button', { name: /CBC \(Complete Blood Count\)/i }));
    await waitFor(() => expect(screen.getByRole('checkbox')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('checkbox'));

    opdService.createLabRequest.mockRejectedValueOnce({
      response: { data: { message: 'Lab request backend failure' } },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Investigation Request/i }));

    await waitFor(() => expect(screen.getByText(/Lab request backend failure/i)).toBeInTheDocument());
    expect(screen.queryByTestId('transfer-success-overlay')).not.toBeInTheDocument();

    // 2. Investigation request success shows INVESTIGATION REQUEST SENT SUCCESSFULLY!
    opdService.createLabRequest.mockResolvedValueOnce({
      labRequest: { _id: 'lr-500', requestNumber: 'LAB-20261217-0500' },
      invoice: { _id: 'inv-500', invoiceNumber: 'INV-20261217-0500' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Investigation Request/i }));

    await waitFor(() => {
      expect(screen.getByText('INVESTIGATION REQUEST SENT SUCCESSFULLY!')).toBeInTheDocument();
      expect(screen.getByText(/Successfully transferred to Laboratory\/Radiology/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close success notification' }));

    // 3. Ultrasound payment request success shows PATIENT SENT TO RECEPTION FOR ULTRASOUND PAYMENT SUCCESSFULLY!
    opdService.createUltrasoundRequest.mockResolvedValueOnce({
      ultrasoundRequest: { _id: 'usr-500', requestNumber: 'US-20261217-0500' },
      invoice: { _id: 'inv-us-500', invoiceNumber: 'INV-20261217-0501' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Patient to Reception for Ultrasound Payment/i }));

    await waitFor(() => {
      expect(screen.getByText('PATIENT SENT TO RECEPTION FOR ULTRASOUND PAYMENT SUCCESSFULLY!')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close success notification' }));

    // 4. Switch to Prescription tab and send prescription -> PRESCRIPTION SENT TO PHARMACY SUCCESSFULLY!
    fireEvent.click(screen.getByRole('button', { name: /Digital Prescription/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /\+ Select/i })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /\+ Select/i }));
    fireEvent.change(screen.getByLabelText(/Dosage/i), { target: { value: '1 capsule' } });
    fireEvent.change(screen.getByLabelText(/Frequency/i), { target: { value: 'Three times daily' } });

    fireEvent.click(screen.getByRole('button', { name: /Review Prescription & Send/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Send Prescription to Reception/i })).toBeInTheDocument());

    opdService.createPrescription.mockResolvedValueOnce({
      prescription: { _id: 'rx-500', prescriptionNumber: 'RX-20261217-0500' },
      invoice: { _id: 'inv-rx-500', invoiceNumber: 'INV-20261217-0502', totalAmount: 3000 },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Prescription to Reception/i }));

    await waitFor(() => {
      expect(screen.getByText('PRESCRIPTION SENT TO PHARMACY SUCCESSFULLY!')).toBeInTheDocument();
    });
  });

  it('triggers LABORATORY REPORT SENT TO OPD SUCCESSFULLY! on LabWorkspacePage finalization and not on failure', async () => {
    labService.getOpdDoctors.mockResolvedValue([{ _id: 'doc-1', username: 'OPD doctor', displayName: 'OPD Physician' }]);
    labService.getRequestDetails.mockResolvedValue({
      _id: 'req-77',
      requestNumber: 'LAB-20261217-0077',
      workflowStatus: 'IN_TESTING',
      paymentStatus: 'PAID',
      invoiceId: { status: 'PAID' },
      patientId: { _id: 'p-77', patientCode: 'BMC-000777', fullName: 'Mekdes Hailu', sex: 'FEMALE', ageYears: 29 },
      visitId: { _id: 'v-77', visitNumber: 'VIS-20261217-0077' },
      orderedByDoctorId: { _id: 'doc-1', username: 'OPD doctor', displayName: 'OPD Physician' },
      items: [
        {
          _id: 'item-77',
          testCodeSnapshot: 'CBC',
          testNameSnapshotEn: 'CBC (Complete Blood Count)',
          departmentTypeSnapshot: 'LABORATORY',
          unitPriceSnapshot: 300,
          testTypeId: {
            categoryId: { nameEn: 'CBC (Complete Blood Count)' },
            parameterTemplates: [
              { key: 'wbc', labelEn: 'Total WBC', unit: '10^9/L', referenceRangeText: '4.0 - 11.0', minNormal: 4, maxNormal: 11, inputType: 'NUMBER' },
            ],
          },
          result: null,
        },
      ],
    });
    labService.saveResult.mockResolvedValue({ version: 1, resultStatus: 'DRAFT', updatedAt: new Date().toISOString() });

    render(
      <MemoryRouter initialEntries={['/lab/requests/req-77']}>
        <ThemeProvider>
          <TransferSuccessProvider>
            <Routes>
              <Route path="/lab/requests/:requestId" element={<LabWorkspacePage />} />
            </Routes>
          </TransferSuccessProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByPlaceholderText('Enter value...')).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText('Enter value...'), { target: { value: '7.2' } });

    // Failure first -> must NOT display success animation
    labService.finalizeReport.mockRejectedValueOnce({ response: { data: { message: 'Finalization failed' } } });
    fireEvent.click(screen.getByTestId('review-send-opd-btn'));
    fireEvent.click(screen.getByTestId('confirm-send-opd-btn'));
    await waitFor(() => expect(screen.getByText(/Finalization failed/i)).toBeInTheDocument());
    expect(screen.queryByTestId('transfer-success-overlay')).not.toBeInTheDocument();

    // Success -> shows LABORATORY REPORT SENT TO OPD SUCCESSFULLY!
    labService.finalizeReport.mockResolvedValueOnce({
      message: 'Report sent to OPD Physician',
      labRequest: { deliverySummaryText: 'Delivered finalized report to OPD Physician.' },
    });
    fireEvent.click(screen.getByTestId('review-send-opd-btn'));
    fireEvent.click(screen.getByTestId('confirm-send-opd-btn'));

    await waitFor(() => {
      expect(screen.getByText('LABORATORY REPORT SENT TO OPD SUCCESSFULLY!')).toBeInTheDocument();
      expect(screen.getByText('Delivered finalized report to OPD Physician.')).toBeInTheDocument();
    });
  });

  it('triggers PAYMENT CONFIRMED SUCCESSFULLY! on CashierPage and MEDICINES DISPENSED SUCCESSFULLY! on PrescriptionDispenseModal', async () => {
    receptionService.getBillingPolicy.mockResolvedValue({
      currency: 'ETB',
      allowPartialPayments: false,
      enabledPaymentMethods: ['CASH', 'TELEBIRR'],
    });
    receptionService.listInvoices.mockResolvedValue({
      invoices: [
        {
          _id: 'inv-lab-1',
          invoiceNumber: 'INV-20261217-0800',
          invoiceCategory: 'LABORATORY',
          totalAmount: 300,
          balanceAmount: 300,
          status: 'UNPAID',
          patientId: { patientCode: 'BMC-000800', fullName: 'Dawit Tesfaye' },
        },
      ],
    });
    receptionService.listPayments.mockResolvedValue({ payments: [] });
    receptionService.getInvoiceDetails.mockResolvedValue({
      invoice: {
        _id: 'inv-lab-1',
        invoiceNumber: 'INV-20261217-0800',
        invoiceCategory: 'LABORATORY',
        totalAmount: 300,
        paidAmount: 0,
        balanceAmount: 300,
        status: 'UNPAID',
        patientId: { patientCode: 'BMC-000800', fullName: 'Dawit Tesfaye' },
      },
      items: [{ _id: 'it-1', descriptionEn: 'CBC', quantity: 1, lineTotal: 300 }],
      payments: [],
    });

    const { unmount } = render(
      <MemoryRouter>
        <ThemeProvider>
          <TransferSuccessProvider>
            <CashierPage />
          </TransferSuccessProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('INV-20261217-0800')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Collect/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Confirm Payment/i })).toBeInTheDocument());

    receptionService.confirmPayment.mockResolvedValueOnce({
      payment: { _id: 'pay-lab-1', paymentNumber: 'PAY-0800', amount: 300 },
      receipt: {
        _id: 'rcp-lab-1',
        snapshotData: {
          clinicNameEn: 'Betezata Medium Clinic',
          currency: 'ETB',
          receiptNumber: 'RCP-0800',
          invoiceNumber: 'INV-20261217-0800',
          patientCode: 'BMC-000800',
          patientName: 'Dawit Tesfaye',
          paymentMethod: 'CASH',
          cashierName: 'Reception',
          paymentDate: new Date().toISOString(),
          items: [{ descriptionEn: 'CBC', quantity: 1, lineTotal: 300 }],
          totalAmount: 300,
          amountPaidNow: 300,
          balanceRemaining: 0,
        },
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Payment/i }));

    await waitFor(() => {
      expect(screen.getByText('PAYMENT CONFIRMED SUCCESSFULLY!')).toBeInTheDocument();
      expect(screen.getByText('Payment confirmed and paid request sent to Laboratory/Radiology.')).toBeInTheDocument();
    });
    unmount();

    // Now test PrescriptionDispenseModal
    storeService.getPrescriptionDetail.mockResolvedValue({
      _id: 'rx-disp-1',
      prescriptionNumber: 'RX-20261217-0801',
      currency: 'ETB',
      paymentStatus: 'PAID',
      dispenseStatus: 'PENDING',
      totalAmount: 300,
      patientId: { fullName: 'Dawit Tesfaye', patientCode: 'BMC-000800' },
      visitId: { visitNumber: 'VIS-0800', status: 'PHARMACY_PAYMENT_PENDING' },
      doctorId: { displayName: 'Dr. Selamawi' },
      invoiceId: { _id: 'inv-rx-800', invoiceNumber: 'INV-RX-800', status: 'PAID', totalAmount: 300, balanceAmount: 0 },
      items: [
        {
          _id: 'it-rx-1',
          medicineId: { _id: 'm-1' },
          medicineName: 'Amoxicillin',
          strength: '500 mg',
          dosage: '1 cap',
          route: 'ORAL',
          frequency: 'TID',
          durationDays: 5,
          quantity: 1,
          dispensedQuantity: 0,
          unitPrice: 300,
          lineTotal: 300,
          availableNonExpired: 10,
          fefoBatches: [{ batchNumber: 'B1', expiryDate: new Date(Date.now() + 90 * 86400000).toISOString(), remainingQuantity: 10 }],
        },
      ],
    });
    storeService.dispensePrescription.mockResolvedValueOnce({
      prescription: { _id: 'rx-disp-1', dispenseStatus: 'DISPENSED' },
      dispensedBatches: [{ medicineName: 'Amoxicillin', batchNumber: 'B1', quantity: 1 }],
      visitCompleted: true,
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <TransferSuccessProvider>
            <PrescriptionDispenseModal isOpen prescriptionId="rx-disp-1" onClose={() => {}} onSuccess={() => {}} />
          </TransferSuccessProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /PAYMENT CONFIRMED & DISPENSE MEDICINES/i })).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole('button', { name: /PAYMENT CONFIRMED & DISPENSE MEDICINES/i }));

    await waitFor(() => {
      expect(screen.getByText('MEDICINES DISPENSED SUCCESSFULLY!')).toBeInTheDocument();
    });
  });
});
