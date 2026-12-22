import {
  AlertCircle,
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  FileCheck2,
  Lock,
} from 'lucide-react';
import {
  formatExactCurrency,
  resolveTransferDisplayInfo,
} from '../../utils/transferHighlight';

const ICON_MAP = {
  payment: CreditCard,
  urgent: AlertTriangle,
  results: FileCheck2,
  paid: CheckCircle2,
  completed: CheckCircle2,
  waiting: Clock,
  progress: Clock,
  new: AlertCircle,
};

/**
 * Displays the main patient transfer reason prominently in bold blinking/pulsing text
 * (animating ONLY the reason text and payment amount — never the surrounding card/page).
 * When the transfer reason requires payment, displays the exact stored DB amount as
 * bold blinking text: "PAYMENT REQUIRED: <exact amount> ETB".
 */
export default function TransferReasonHighlight({
  transfer = null,
  reason = '',
  workflowStatus = 'NEW_ARRIVAL',
  priority = 'NORMAL',
  paymentAmount = null,
  currency = 'ETB',
  invoice = null,
  fromDepartment = '',
  toDepartment = '',
  compact = false,
  showRoute = true,
  showStatus = true,
  showLockedHint = false,
  label = 'Transfer Reason',
  className = '',
}) {
  const effectiveTransfer = transfer || {
    reason,
    workflowStatus,
    priority,
    fromDepartment,
    toDepartment,
    authoritativeAmount: paymentAmount,
    currency,
    metadata:
      paymentAmount != null && Number(paymentAmount) > 0
        ? { paymentAmount: Number(paymentAmount), currency, requiresPayment: workflowStatus === 'PENDING_PAYMENT' }
        : { currency },
  };

  const info = resolveTransferDisplayInfo(effectiveTransfer, invoice);
  if (!info.reason && !info.isPaymentRequired) return null;

  const Icon = ICON_MAP[info.statusConfig.variant] || AlertCircle;
  const variant = info.statusConfig.variant;
  const textBlinkClass = info.shouldBlink
    ? variant === 'payment'
      ? 'transfer-reason-text--blink-payment'
      : variant === 'urgent'
        ? 'transfer-reason-text--blink-urgent'
        : 'transfer-reason-text--blink'
    : '';

  const formattedAmount =
    info.isPaymentRequired && info.exactAmount != null && info.exactAmount > 0
      ? formatExactCurrency(info.exactAmount, info.currency)
      : '';

  return (
    <div
      className={`transfer-reason-box transfer-reason-box--${variant} ${compact ? 'transfer-reason-box--compact' : ''} ${className}`.trim()}
      data-testid="transfer-reason-highlight"
      data-transfer-status={info.effectiveStatus}
      data-payment-required={info.isPaymentRequired ? 'true' : 'false'}
    >
      <div className="transfer-reason-box__top">
        <span className="transfer-reason-box__label">
          <Icon size={compact ? 13 : 15} aria-hidden="true" />
          <span>{label}</span>
          {showRoute && info.fromDepartment && info.toDepartment && (
            <span className="transfer-reason-box__route">
              <ArrowRightLeft size={11} aria-hidden="true" />
              {info.fromDepartment} → {info.toDepartment}
            </span>
          )}
        </span>
        {showStatus && (
          <span
            className="transfer-reason-box__status"
            style={{
              color: info.statusConfig.color,
              background: info.statusConfig.bg,
              borderColor: info.statusConfig.border,
            }}
          >
            {info.statusConfig.label}
          </span>
        )}
      </div>

      {info.reason && (
        <div
          className={`transfer-reason-text ${textBlinkClass}`.trim()}
          data-testid="transfer-reason-text"
        >
          {info.reason}
        </div>
      )}

      {formattedAmount && (
        <div className="transfer-payment-required-row">
          <span
            className="transfer-payment-required tabular-nums"
            data-testid="transfer-payment-required"
            role="alert"
            aria-live="polite"
          >
            <CreditCard size={compact ? 14 : 16} aria-hidden="true" />
            <span>PAYMENT REQUIRED: {formattedAmount}</span>
          </span>
          {showLockedHint && (
            <span className="transfer-payment-lock-pill">
              <Lock size={12} aria-hidden="true" />
              Locked
            </span>
          )}
        </div>
      )}
    </div>
  );
}
