/**
 * Client-side mirror of backend/src/utils/transferHighlight.js.
 * Defines payment-triggering reasons, transfer status presentation,
 * and blinking animation timings (applied only to reason/amount text).
 */

export const PAYMENT_TRIGGER_REASON_CODES = Object.freeze([
  'INVESTIGATION_PAYMENT',
  'ULTRASOUND_PAYMENT',
  'PRESCRIPTION_PAYMENT',
  'OPD_RETURN_PAYMENT',
  'LAB_RETURN_PAYMENT',
  'REGISTRATION_PAYMENT',
  'PAYMENT_REQUIRED',
]);

export const TRANSFER_ANIMATION_TIMINGS = Object.freeze({
  STANDARD_REASON_PULSE: '1.8s ease-in-out infinite',
  PAYMENT_AMOUNT_BLINK: '1.35s ease-in-out infinite',
  URGENT_REASON_BLINK: '1.15s ease-in-out infinite',
});

export const TRANSFER_STATUS_CONFIG = Object.freeze({
  PENDING_PAYMENT: {
    label: 'Pending Payment',
    variant: 'payment',
    shouldBlink: true,
    color: 'var(--transfer-pay-color)',
    bg: 'var(--transfer-pay-bg)',
    border: 'var(--transfer-pay-border)',
  },
  URGENT: {
    label: 'Urgent Attention',
    variant: 'urgent',
    shouldBlink: true,
    color: 'var(--transfer-urgent-color)',
    bg: 'var(--transfer-urgent-bg)',
    border: 'var(--transfer-urgent-border)',
  },
  NEW_ARRIVAL: {
    label: 'Newly Arrived',
    variant: 'new',
    shouldBlink: true,
    color: 'var(--transfer-new-color)',
    bg: 'var(--transfer-new-bg)',
    border: 'var(--transfer-new-border)',
  },
  WAITING: {
    label: 'Waiting Attention',
    variant: 'waiting',
    shouldBlink: true,
    color: 'var(--transfer-waiting-color)',
    bg: 'var(--transfer-waiting-bg)',
    border: 'var(--transfer-waiting-border)',
  },
  RESULTS_READY: {
    label: 'Results Ready',
    variant: 'results',
    shouldBlink: true,
    color: 'var(--transfer-results-color)',
    bg: 'var(--transfer-results-bg)',
    border: 'var(--transfer-results-border)',
  },
  IN_PROGRESS: {
    label: 'In Progress',
    variant: 'progress',
    shouldBlink: false,
    color: 'var(--wf-processing)',
    bg: 'var(--wf-processing-bg)',
    border: 'var(--wf-processing-border)',
  },
  PAID: {
    label: 'Paid',
    variant: 'paid',
    shouldBlink: false,
    color: 'var(--transfer-paid-color)',
    bg: 'var(--transfer-paid-bg)',
    border: 'var(--transfer-paid-border)',
  },
  COMPLETED: {
    label: 'Completed',
    variant: 'completed',
    shouldBlink: false,
    color: 'var(--wf-completed)',
    bg: 'var(--wf-completed-bg)',
    border: 'var(--wf-completed-border)',
  },
});

const PAYMENT_TRIGGER_TEXT_RE =
  /(pending\s+(?:laboratory|radiology|medicine|ultrasound|registration)?\s*payment|payment\s+required|awaiting\s+payment|payment\s+pending|return(?:ed)?\s+for\s+payment|for\s+payment|unpaid\b)/i;

const ALREADY_PAID_TEXT_RE =
  /(payment\s+confirmed|ultrasound\s+paid|\bpaid\s*\(|sample\s+collection\s+authorized|ready\s+for\s+examination|report\s+finalized|results\s+ready)/i;

export function formatExactCurrency(amount, currency = 'ETB') {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '';
  const hasDecimals = Math.abs(num - Math.round(num)) > 0.0001;
  const formatted = hasDecimals
    ? num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : num.toLocaleString(undefined, { maximumFractionDigits: 0 });
  return `${formatted} ${currency}`;
}

export function resolveTransferDisplayInfo(transfer, fallbackInvoice = null) {
  const rawStatus =
    transfer?.priority === 'EMERGENCY'
      ? 'URGENT'
      : String(transfer?.workflowStatus || 'NEW_ARRIVAL').toUpperCase();

  const invoiceStatus = String(
    fallbackInvoice?.status || transfer?.invoiceSummary?.status || ''
  ).toUpperCase();
  const isSettled = ['PAID', 'REFUNDED', 'VOIDED'].includes(invoiceStatus);

  const meta = transfer?.metadata || {};
  const reason = String(transfer?.reason || '').trim();

  const triggerByFlag =
    transfer?.isPaymentRequired === true ||
    rawStatus === 'PENDING_PAYMENT' ||
    meta.requiresPayment === true ||
    meta.paymentLocked === true ||
    (meta.reasonCode &&
      PAYMENT_TRIGGER_REASON_CODES.includes(String(meta.reasonCode).toUpperCase()));

  const triggerByText =
    !ALREADY_PAID_TEXT_RE.test(reason) && PAYMENT_TRIGGER_TEXT_RE.test(reason);

  const isPaymentRequired = Boolean(
    !isSettled &&
      !['PAID', 'COMPLETED', 'RESULTS_READY'].includes(rawStatus) &&
      (triggerByFlag || triggerByText)
  );

  // Use ONLY exact stored DB amount — never invent or recalculate.
  let exactAmount = null;
  if (fallbackInvoice && fallbackInvoice.totalAmount != null) {
    const bal =
      fallbackInvoice.balanceAmount != null
        ? Number(fallbackInvoice.balanceAmount)
        : Number(fallbackInvoice.totalAmount) - Number(fallbackInvoice.paidAmount || 0);
    if (Number.isFinite(bal) && bal > 0) exactAmount = bal;
  } else if (transfer?.authoritativeAmount != null && Number(transfer.authoritativeAmount) > 0) {
    exactAmount = Number(transfer.authoritativeAmount);
  } else if (
    transfer?.invoiceSummary?.balanceAmount != null &&
    Number(transfer.invoiceSummary.balanceAmount) > 0
  ) {
    exactAmount = Number(transfer.invoiceSummary.balanceAmount);
  } else if (meta.paymentAmount != null && Number(meta.paymentAmount) > 0) {
    exactAmount = Number(meta.paymentAmount);
  } else if (meta.amountDue != null && Number(meta.amountDue) > 0) {
    exactAmount = Number(meta.amountDue);
  }

  const effectiveStatus = isPaymentRequired
    ? 'PENDING_PAYMENT'
    : isSettled && rawStatus === 'PENDING_PAYMENT'
      ? 'PAID'
      : rawStatus;

  const statusConfig =
    TRANSFER_STATUS_CONFIG[effectiveStatus] || TRANSFER_STATUS_CONFIG.NEW_ARRIVAL;

  return {
    reason,
    effectiveStatus,
    statusConfig,
    isPaymentRequired,
    exactAmount,
    currency: meta.currency || transfer?.currency || 'ETB',
    shouldBlink: Boolean(statusConfig.shouldBlink),
    fromDepartment: transfer?.fromDepartment || '',
    toDepartment: transfer?.toDepartment || '',
  };
}
