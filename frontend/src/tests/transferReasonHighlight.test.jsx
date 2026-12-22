import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import TransferReasonHighlight from '../components/common/TransferReasonHighlight';
import CashierPage from '../pages/reception/CashierPage';
import { receptionService } from '../services/reception.service';

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../context/TransferSuccessContext', () => ({
  useTransferSuccess: () => ({ showTransferSuccess: vi.fn() }),
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    getOpdDoctors: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getBillingPolicy: vi.fn(),
    listInvoices: vi.fn(),
    listPayments: vi.fn(),
    getInvoiceDetails: vi.fn(),
    confirmPayment: vi.fn(),
  },
}));

describe('TransferReasonHighlight & Locked Cashier Payment Amount', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('highlights payment transfer reason with bold blinking text and exact DB amount', () => {
    render(
      <TransferReasonHighlight
        transfer={{
          reason: 'Ultrasound payment required (500.00 ETB · Abdominal Ultrasound)',
          workflowStatus: 'PENDING_PAYMENT',
          fromDepartment: 'OPD',
          toDepartment: 'RECEPTION',
          authoritativeAmount: 500,
          isPaymentRequired: true,
          isPaymentLocked: true,
          currency: 'ETB',
        }}
        showLockedHint
      />
    );

    const reasonEl = screen.getByTestId('transfer-reason-text');
    expect(reasonEl).toHaveClass('transfer-reason-text--blink-payment');
    const payEl = screen.getByTestId('transfer-payment-required');
    expect(payEl).toHaveTextContent('PAYMENT REQUIRED: 500 ETB');
    expect(screen.getByText('Locked')).toBeInTheDocument();
  });

  it('does not blink settled/paid transfer notices', () => {
    render(
      <TransferReasonHighlight
        transfer={{
          reason: 'Ultrasound Paid (500.00 ETB): Abdominal Ultrasound',
          workflowStatus: 'PAID',
          fromDepartment: 'RECEPTION',
          toDepartment: 'ULTRASOUND',
          currency: 'ETB',
        }}
      />
    );

    const reasonEl = screen.getByTestId('transfer-reason-text');
    expect(reasonEl).not.toHaveClass('transfer-reason-text--blink-payment');
    expect(reasonEl).not.toHaveClass('transfer-reason-text--blink');
    expect(screen.queryByTestId('transfer-payment-required')).not.toBeInTheDocument();
  });

  it('locks Receptionist payment amount input even when allowPartialPayments is enabled', async () => {
    receptionService.getBillingPolicy.mockResolvedValue({
      currency: 'ETB',
      allowPartialPayments: true,
      enabledPaymentMethods: ['CASH'],
    });
    const inv = {
      _id: 'inv-1',
      invoiceNumber: 'INV-2026-0001',
      invoiceCategory: 'ULTRASOUND',
      totalAmount: 500,
      paidAmount: 0,
      balanceAmount: 500,
      status: 'UNPAID',
      patientId: { fullName: 'Sara Kebede', patientCode: 'BMC-0001' },
      visitId: { _id: 'visit-1', visitNumber: 'VST-0001' },
    };
    receptionService.listInvoices.mockResolvedValue({ invoices: [inv] });
    receptionService.listPayments.mockResolvedValue({ payments: [] });
    receptionService.getInvoiceDetails.mockResolvedValue({
      invoice: inv,
      items: [{ _id: 'i1', descriptionEn: 'Abdominal Ultrasound', quantity: 1, lineTotal: 500 }],
      payments: [],
      refunds: [],
      isAmountLocked: true,
      authoritativeAmount: 500,
      paymentTransfer: {
        _id: 'tr-1',
        reason: 'Ultrasound payment required (500 ETB · Abdominal Ultrasound)',
        workflowStatus: 'PENDING_PAYMENT',
        fromDepartment: 'OPD',
        toDepartment: 'RECEPTION',
        isPaymentRequired: true,
        isPaymentLocked: true,
        authoritativeAmount: 500,
        currency: 'ETB',
      },
    });

    render(
      <MemoryRouter initialEntries={['/reception/cashier?invoiceId=inv-1']}>
        <CashierPage />
      </MemoryRouter>
    );

    const amtInput = await screen.findByTestId('cashier-payment-amount-input');
    expect(amtInput).toBeDisabled();
    expect(amtInput).toHaveAttribute('readonly');
    expect(amtInput).toHaveValue(500);
    expect(screen.getByTestId('transfer-payment-required')).toHaveTextContent(
      'PAYMENT REQUIRED: 500 ETB'
    );
    expect(screen.getByTestId('cashier-amount-locked-hint')).toBeInTheDocument();

    // Attempt programmatic change -> stays locked at 500
    fireEvent.change(amtInput, { target: { value: '100' } });
    await waitFor(() => {
      expect(amtInput).toHaveValue(500);
    });
  });
});
