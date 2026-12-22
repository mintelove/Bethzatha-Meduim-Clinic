/**
 * Canonical payment-triggering transfer rules and authoritative amount resolution.
 *
 * Payment-triggering reasons:
 * - INVESTIGATION_PAYMENT  (OPD -> Reception for Laboratory/Radiology test payment)
 * - ULTRASOUND_PAYMENT     (OPD -> Reception for Ultrasound examination payment)
 * - PRESCRIPTION_PAYMENT   (OPD -> Reception for Clinic Pharmacy prescription payment)
 * - OPD_RETURN_PAYMENT     (OPD -> Reception return for unpaid balance/service payment)
 * - LAB_RETURN_PAYMENT     (Laboratory -> Reception return for unpaid lab balance)
 * - REGISTRATION_PAYMENT   (Registration fee payment gate)
 * - PAYMENT_REQUIRED       (Explicit payment-required transfer)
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

const PAYMENT_TRIGGER_TEXT_RE =
  /(pending\s+(?:laboratory|radiology|medicine|ultrasound|registration)?\s*payment|payment\s+required|awaiting\s+payment|payment\s+pending|return(?:ed)?\s+for\s+payment|for\s+payment|unpaid\b)/i;

const ALREADY_PAID_TEXT_RE =
  /(payment\s+confirmed|ultrasound\s+paid|\bpaid\s*\(|sample\s+collection\s+authorized|ready\s+for\s+examination|report\s+finalized|results\s+ready)/i;

const roundMoney = (val) => Math.round((Number(val) + Number.EPSILON) * 100) / 100;

export const isPaymentTriggerTransfer = (transfer) => {
  if (!transfer) return false;
  const status = String(transfer.workflowStatus || '').toUpperCase();
  const reason = String(transfer.reason || '');
  const meta = transfer.metadata || {};

  // Completed / paid / ready transfers never trigger payment alerts.
  if (['PAID', 'COMPLETED', 'RESULTS_READY'].includes(status)) {
    return false;
  }

  if (status === 'PENDING_PAYMENT') {
    return true;
  }

  if (meta.requiresPayment === true || meta.paymentLocked === true) {
    return true;
  }

  if (
    meta.reasonCode &&
    PAYMENT_TRIGGER_REASON_CODES.includes(String(meta.reasonCode).toUpperCase())
  ) {
    return true;
  }

  if (ALREADY_PAID_TEXT_RE.test(reason)) {
    return false;
  }

  return PAYMENT_TRIGGER_TEXT_RE.test(reason);
};

export const resolveAuthoritativePaymentAmount = (transfer, invoice = null) => {
  if (invoice && invoice.totalAmount != null) {
    const paid = Number(invoice.paidAmount || 0);
    const total = Number(invoice.totalAmount || 0);
    const balance =
      invoice.balanceAmount != null ? Number(invoice.balanceAmount) : total - paid;
    const resolved = roundMoney(Math.max(0, balance));
    return Number.isFinite(resolved) ? resolved : null;
  }

  const meta = transfer?.metadata || {};
  const candidate =
    meta.paymentAmount != null
      ? Number(meta.paymentAmount)
      : meta.amountDue != null
        ? Number(meta.amountDue)
        : null;

  if (candidate != null && Number.isFinite(candidate) && candidate > 0) {
    return roundMoney(candidate);
  }

  return null;
};

export const buildTransferPaymentContext = (transfer, invoice = null) => {
  const invoiceStatus = invoice?.status ? String(invoice.status).toUpperCase() : null;
  const isSettled = invoiceStatus === 'PAID' || invoiceStatus === 'REFUNDED' || invoiceStatus === 'VOIDED';
  const rawPaymentTrigger = isPaymentTriggerTransfer(transfer);
  const isPaymentRequired = rawPaymentTrigger && !isSettled;
  const authoritativeAmount = resolveAuthoritativePaymentAmount(transfer, invoice);
  const currency = transfer?.metadata?.currency || 'ETB';
  const isPaymentLocked = Boolean(
    isPaymentRequired && authoritativeAmount != null && authoritativeAmount > 0
  );

  return {
    isPaymentRequired,
    isPaymentLocked,
    authoritativeAmount,
    currency,
    invoiceSummary: invoice
      ? {
          _id: String(invoice._id),
          invoiceNumber: invoice.invoiceNumber,
          invoiceCategory: invoice.invoiceCategory,
          totalAmount: roundMoney(invoice.totalAmount || 0),
          paidAmount: roundMoney(invoice.paidAmount || 0),
          balanceAmount: roundMoney(
            invoice.balanceAmount != null
              ? invoice.balanceAmount
              : Math.max(0, Number(invoice.totalAmount || 0) - Number(invoice.paidAmount || 0))
          ),
          status: invoice.status,
        }
      : null,
  };
};
