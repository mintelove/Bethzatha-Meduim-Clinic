import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import ReceptionDashboardPage from '../pages/reception/ReceptionDashboardPage';
import PatientRegistrationPage from '../pages/reception/PatientRegistrationPage';
import CashierPage from '../pages/reception/CashierPage';
import { receptionService } from '../services/reception.service';
import { labService } from '../services/lab.service';

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    getOpdDoctors: vi.fn(),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getDashboard: vi.fn(),
    searchPatients: vi.fn(),
    registerPatient: vi.fn(),
    getBillingPolicy: vi.fn(),
    listInvoices: vi.fn(),
    listPayments: vi.fn(),
    getInvoiceDetails: vi.fn(),
    confirmPayment: vi.fn(),
    getReceipt: vi.fn(),
  },
}));

describe('Phase 3 Frontend: Reception Dashboard, Registration & Cashier', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders ReceptionDashboardPage with live database metrics', async () => {
    receptionService.getDashboard.mockResolvedValue({
      todayRegisteredPatients: 7,
      waitingForOpdCount: 3,
      awaitingPaymentCount: 2,
      pendingLabPaymentsCount: 1,
      recentTransactions: [],
      pendingPaymentAlerts: [
        {
          _id: 'n1',
          titleEn: '⚠ Pending Payment – Patient Returned (OPD)',
          messageEn: 'Sara Kebede (BMC-000001) · Returned from OPD (150.00 ETB)',
          createdAt: new Date().toISOString(),
          targetRoute: '/reception/cashier?invoiceId=inv1',
          relatedPatientId: { fullName: 'Sara Kebede', patientCode: 'BMC-000001' },
        },
      ],
      financialStats: {
        currency: 'ETB',
        todayCollectedPayments: 450,
        todayTransactionsCount: 4,
        weeklyCollectedPayments: 1200,
        monthlyCollectedPayments: 1200,
        periodCollectedPayments: 450,
        completedPaymentsCount: 4,
        pendingPaymentsCount: 2,
        pendingPaymentsAmount: 250,
      },
      reportingPolicy: {
        maxDays: 7,
        isRestricted: true,
        minAllowedDate: '2026-12-08',
        maxAllowedDate: '2026-12-14',
        registrationFee: 100,
        currency: 'ETB',
      },
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <ReceptionDashboardPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('7')).toBeInTheDocument();
      expect(screen.getByText('3')).toBeInTheDocument();
      expect(screen.getByText('450.00 ETB')).toBeInTheDocument();
      expect(screen.getByText(/Pending Payment – Patient Returned/i)).toBeInTheDocument();
    });
  });

  it('opens Confirm Registration Payment popup on submit, supports Back/Cancel preservation, retains on error, and confirms atomically with Idempotency-Key', async () => {
    receptionService.getBillingPolicy.mockResolvedValue({
      registrationFee: 100,
      consultationFee: 0,
      currency: 'ETB',
      enabledPaymentMethods: ['CASH', 'TELEBIRR'],
    });
    labService.getOpdDoctors.mockResolvedValue([
      { _id: 'doc1', username: 'opd1', displayName: 'OPD 1' },
      { _id: 'doc2', username: 'opd2', displayName: 'OPD 2' },
    ]);
    receptionService.registerPatient.mockResolvedValueOnce({
      patient: {
        _id: 'pat1',
        patientCode: 'BMC-000001',
        fullName: 'Sara Kebede',
      },
      visit: {
        _id: 'vis1',
        visitNumber: 'VIS-20261210-0001',
        tokenNumber: 1,
        status: 'OPD_WAITING',
        assignedDoctorId: { _id: 'doc1', displayName: 'OPD 1' },
      },
      invoice: {
        _id: 'inv1',
        invoiceNumber: 'INV-20261210-0001',
        status: 'PAID',
        totalAmount: 100,
        paidAmount: 100,
        balanceAmount: 0,
      },
      payment: {
        _id: 'pay1',
        paymentNumber: 'PAY-20261210-0001',
        amount: 100,
        paymentMethod: 'CASH',
      },
      receipt: {
        _id: 'rcp1',
        receiptNumber: 'RCP-20261210-0001',
      },
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <PatientRegistrationPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(screen.queryByLabelText(/First Name/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Last Name/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Date of Birth/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Emergency Contact/i)).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'OPD 1' })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Sara Kebede' } });
    fireEvent.change(screen.getByLabelText(/Age \(Years\)/i), { target: { value: '27' } });
    fireEvent.change(screen.getByLabelText(/Phone Number/i), { target: { value: '0911001122' } });
    fireEvent.change(screen.getByLabelText(/Address/i), { target: { value: 'Bole, Addis Ababa' } });

    // Clicking Register New Patient opens the Confirm Registration Payment modal without registering yet
    fireEvent.click(screen.getByRole('button', { name: /Register New Patient/i }));

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /Confirm Registration Payment/i })).toBeInTheDocument();
    });
    expect(receptionService.registerPatient).not.toHaveBeenCalled();
    expect(screen.getByText('Sara Kebede')).toBeInTheDocument();
    expect(screen.getByText('New Patient Registration Fee')).toBeInTheDocument();
    expect(screen.getAllByText(/100\.00 ETB/).length).toBeGreaterThanOrEqual(2);

    // Clicking Back to Registration closes modal and preserves form fields
    fireEvent.click(screen.getByRole('button', { name: /Back to Registration/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Confirm Registration Payment/i })).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText(/Full Name/i)).toHaveValue('Sara Kebede');
    expect(receptionService.registerPatient).not.toHaveBeenCalled();

    // Re-open and confirm payment & registration atomically
    fireEvent.click(screen.getByRole('button', { name: /Register New Patient/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Confirm Payment & Register Patient/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Payment & Register Patient/i }));

    await waitFor(() => {
      expect(screen.getAllByText('BMC-000001').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('#1')).toBeInTheDocument();
      expect(screen.getByText(/Paid \(RCP-20261210-0001\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Sent to OPD 1 \(Status: OPD_WAITING\)/i)).toBeInTheDocument();
    });

    expect(receptionService.registerPatient).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: 'Sara Kebede',
        ageYears: 27,
        phone: '0911001122',
        collectRegistrationPayment: expect.objectContaining({
          paymentMethod: 'CASH',
          amount: 100,
        }),
      }),
      expect.stringMatching(/^reg_popup_/)
    );
  });

  it('retains form inputs and shows modal error when registration payment fails', async () => {
    receptionService.getBillingPolicy.mockResolvedValue({
      registrationFee: 100,
      consultationFee: 0,
      currency: 'ETB',
      enabledPaymentMethods: ['CASH'],
    });
    labService.getOpdDoctors.mockResolvedValue([{ _id: 'doc1', username: 'opd1', displayName: 'OPD 1' }]);
    receptionService.registerPatient.mockRejectedValueOnce({
      response: { data: { message: 'Simulated payment decline' } },
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <PatientRegistrationPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Failed Pay Patient' } });
    fireEvent.change(screen.getByLabelText(/Age \(Years\)/i), { target: { value: '31' } });
    fireEvent.change(screen.getByLabelText(/Phone Number/i), { target: { value: '+251911776655' } });
    fireEvent.change(screen.getByLabelText(/Address/i), { target: { value: 'Merkato' } });

    fireEvent.click(screen.getByRole('button', { name: /Register New Patient/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Confirm Payment & Register Patient/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Payment & Register Patient/i }));

    await waitFor(() => {
      expect(screen.getByText(/Simulated payment decline/i)).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/Full Name/i)).toHaveValue('Failed Pay Patient');
    expect(screen.queryByText(/Sent to OPD/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText(/Full Name/i)).toHaveValue('Failed Pay Patient');
  });

  it('renders CashierPage, collects payment, and shows printable official receipt', async () => {
    receptionService.getBillingPolicy.mockResolvedValue({
      currency: 'ETB',
      allowPartialPayments: false,
      enabledPaymentMethods: ['CASH', 'TELEBIRR'],
    });
    receptionService.listInvoices.mockResolvedValue({
      invoices: [
        {
          _id: 'inv1',
          invoiceNumber: 'INV-20261210-0001',
          invoiceCategory: 'REGISTRATION_CONSULTATION',
          totalAmount: 300,
          balanceAmount: 300,
          status: 'UNPAID',
          patientId: { patientCode: 'BMC-000001', fullName: 'Sara Kebede' },
        },
      ],
    });
    receptionService.listPayments.mockResolvedValue({ payments: [] });
    receptionService.getInvoiceDetails.mockResolvedValue({
      invoice: {
        _id: 'inv1',
        invoiceNumber: 'INV-20261210-0001',
        totalAmount: 300,
        paidAmount: 0,
        balanceAmount: 300,
        status: 'UNPAID',
        patientId: { patientCode: 'BMC-000001', fullName: 'Sara Kebede' },
      },
      items: [
        { _id: 'it1', descriptionEn: 'OPD Consultation Fee', quantity: 1, lineTotal: 300 },
      ],
      payments: [],
    });
    receptionService.confirmPayment.mockResolvedValue({
      payment: { paymentNumber: 'PAY-20261210-0001' },
      receipt: {
        _id: 'rcp1',
        snapshotData: {
          clinicNameEn: 'Betezata Medium Clinic',
          currency: 'ETB',
          receiptNumber: 'RCP-20261210-0001',
          invoiceNumber: 'INV-20261210-0001',
          patientCode: 'BMC-000001',
          patientName: 'Sara Kebede',
          paymentMethod: 'CASH',
          cashierName: 'Reception',
          paymentDate: new Date().toISOString(),
          items: [{ descriptionEn: 'OPD Consultation Fee', quantity: 1, lineTotal: 300 }],
          totalAmount: 300,
          amountPaidNow: 300,
          balanceRemaining: 0,
        },
      },
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <CashierPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('INV-20261210-0001')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Collect Payment/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Confirm Payment/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm Payment/i }));

    await waitFor(() => {
      expect(screen.getByText('Official Payment Receipt')).toBeInTheDocument();
      expect(screen.getByText(/RCP-20261210-0001/)).toBeInTheDocument();
    });
  });

  it('allows searching/selecting OPD doctor in registration form and displays selected doctor in payment confirmation popup', async () => {
    labService.getOpdDoctors.mockResolvedValue([
      { _id: 'doc1', displayName: 'OPD 1', username: 'OPD doctor' },
      { _id: 'doc2', displayName: 'OPD 2', username: 'opd2' },
    ]);

    receptionService.getBillingPolicy.mockResolvedValue({
      currency: 'ETB',
      registrationFee: 100,
      consultationFee: 0,
      enabledPaymentMethods: ['CASH', 'TELEBIRR'],
    });
    receptionService.registerPatient.mockResolvedValue({
      patient: { _id: 'p10', patientCode: 'BMC-000010', fullName: 'Mekdes Hailu' },
      visit: { _id: 'v10', visitNumber: 'VIS-0010', status: 'OPD_WAITING', tokenNumber: 5, assignedDoctorId: 'doc2' },
      invoice: { _id: 'inv10', invoiceNumber: 'INV-0010', totalAmount: 100, paidAmount: 100, balanceAmount: 0, status: 'PAID' },
      payment: { _id: 'pay10', paymentNumber: 'PAY-10', amount: 100, paymentMethod: 'TELEBIRR' },
      receipt: { _id: 'rcp10', receiptNumber: 'RCP-10' },
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <PatientRegistrationPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'OPD 2' })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Mekdes Hailu' } });
    fireEvent.change(screen.getByLabelText(/Age \(Years\)/i), { target: { value: '25' } });
    fireEvent.change(screen.getByLabelText(/Phone Number/i), { target: { value: '0911998877' } });
    fireEvent.change(screen.getByLabelText(/Address/i), { target: { value: 'Bole, Addis Ababa' } });
    fireEvent.change(screen.getByLabelText(/Search OPD Doctor/i), { target: { value: 'OPD 2' } });
    fireEvent.change(screen.getByLabelText(/Select OPD Doctor/i), { target: { value: 'doc2' } });

    fireEvent.click(screen.getByRole('button', { name: /Register New Patient/i }));

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /Confirm Registration Payment/i })).toBeInTheDocument();
    });
    expect(screen.getAllByText('OPD 2').length).toBeGreaterThanOrEqual(1);

    fireEvent.change(screen.getByLabelText(/Payment Method/i), { target: { value: 'TELEBIRR' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Payment & Register Patient/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/BMC-000010/).length).toBeGreaterThan(0);
      expect(screen.getByText(/Paid \(RCP-10\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Sent to OPD 2 \(Status: OPD_WAITING\)/i)).toBeInTheDocument();
    });
  });
});
