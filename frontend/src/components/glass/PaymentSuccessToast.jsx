import { createPortal } from 'react-dom';
import { CheckCircle2, X, ArrowUpRight } from 'lucide-react';
import './PaymentSuccessToast.css';

const formatInvestigationSummary = (names = []) => {
  const clean = Array.isArray(names)
    ? names.map((n) => String(n || '').trim()).filter(Boolean)
    : [];
  if (clean.length === 0) return 'Laboratory Investigation';
  if (clean.length <= 3) return clean.join(', ');
  return `${clean.slice(0, 3).join(', ')} (+${clean.length - 3} more)`;
};

const getInvestigationTypeLabel = (departmentTypes = [], invoiceCategory = '') => {
  if (String(invoiceCategory || '').toUpperCase() === 'ULTRASOUND') {
    return 'ultrasound examination';
  }
  const list = Array.isArray(departmentTypes)
    ? departmentTypes.map((d) => String(d || '').toUpperCase())
    : [];
  const hasLab = list.includes('LABORATORY');
  const hasRad = list.includes('RADIOLOGY');
  if (hasLab && hasRad) return 'laboratory & radiology investigation';
  if (hasRad) return 'radiology investigation';
  return 'laboratory investigation';
};

export default function PaymentSuccessToast({
  toasts = [],
  onDismiss,
  onNavigate,
  currentPathname = '',
}) {
  if (!Array.isArray(toasts) || toasts.length === 0) return null;
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="payment-toast-container"
      aria-label="Payment confirmation notifications"
      data-testid="payment-toast-container"
    >
      {toasts.slice(0, 3).map((toast) => {
        const investigationSummary = formatInvestigationSummary(toast.investigationNames);
        const investigationTypeLabel = getInvestigationTypeLabel(
          toast.departmentTypes,
          toast.invoiceCategory
        );
        const amountFormatted = `${Number(toast.amountPaid || 0).toFixed(2)} ${toast.currency || 'ETB'}`;
        const durationMs = Math.max(2000, Number(toast.durationMs) || 5200);
        const targetRoute = toast.targetRoute || '';
        const targetPathOnly = targetRoute.split('?')[0];
        const showAction =
          Boolean(targetRoute) &&
          typeof onNavigate === 'function' &&
          (!targetPathOnly || currentPathname !== targetPathOnly);

        return (
          <div
            key={toast.id}
            className={`payment-toast-card ${toast.isClosing ? 'is-closing' : ''}`}
            role="status"
            aria-live="polite"
            data-testid="payment-success-toast"
            data-payment-id={toast.paymentId || ''}
            data-patient-code={toast.patientCode || ''}
          >
            <div className="payment-toast-accent-glow" aria-hidden="true" />

            <div className="payment-toast-header">
              <div className="payment-toast-icon-wrap" aria-hidden="true">
                <CheckCircle2 size={22} strokeWidth={2.5} />
              </div>

              <div className="payment-toast-heading">
                <span className="payment-toast-title">
                  PAYMENT COMPLETED SUCCESSFULLY!
                </span>
                <p className="payment-toast-summary">
                  Patient <strong>{toast.patientName || 'Patient'}</strong> has completed payment for the requested {investigationTypeLabel}.
                </p>
              </div>

              <button
                type="button"
                className="payment-toast-close"
                aria-label="Close payment notification"
                onClick={() => onDismiss?.(toast.id)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="payment-toast-details">
              <div className="payment-toast-detail">
                <span className="payment-toast-label">Patient Name</span>
                <span className="payment-toast-value">{toast.patientName || '—'}</span>
              </div>
              <div className="payment-toast-detail">
                <span className="payment-toast-label">Patient ID</span>
                <span className="payment-toast-value payment-toast-mono">
                  {toast.patientCode || '—'}
                </span>
              </div>
              <div className="payment-toast-detail payment-toast-detail-full">
                <span className="payment-toast-label">Investigation</span>
                <span className="payment-toast-value">{investigationSummary}</span>
              </div>
              <div className="payment-toast-detail">
                <span className="payment-toast-label">Amount Paid</span>
                <span className="payment-toast-value payment-toast-amount">
                  {amountFormatted}
                </span>
              </div>
              <div className="payment-toast-detail">
                <span className="payment-toast-label">Payment Status</span>
                <span className="payment-toast-status-pill">
                  <span className="payment-toast-status-dot" aria-hidden="true" />
                  {toast.paymentStatus || 'PAID'}
                </span>
              </div>
            </div>

            {showAction && (
              <div className="payment-toast-footer">
                <button
                  type="button"
                  className="payment-toast-action-btn"
                  onClick={() => {
                    onNavigate(targetRoute);
                    onDismiss?.(toast.id);
                  }}
                >
                  <span>{toast.actionLabel || 'Open Record'}</span>
                  <ArrowUpRight size={14} />
                </button>
              </div>
            )}

            <div
              className="payment-toast-progress"
              style={{ animationDuration: `${durationMs}ms` }}
              aria-hidden="true"
            />
          </div>
        );
      })}
    </div>,
    document.body
  );
}
