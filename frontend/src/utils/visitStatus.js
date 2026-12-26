export const ACTIVE_OPD_STATUSES = [
  'OPD_WAITING',
  'IN_CONSULTATION',
  'ADMITTED',
  'ADMISSION_PAYMENT_PENDING',
  'LAB_RESULTS_READY',
  'LAB_PAYMENT_PENDING',
  'LAB_PAYMENT_CONFIRMED',
  'SAMPLE_COLLECTION',
  'IN_TESTING',
  'ULTRASOUND_PAYMENT_PENDING',
  'ULTRASOUND_READY',
];

export const VISIT_STATUS_META = {
  AWAITING_REGISTRATION_PAYMENT: {
    label: 'Awaiting Registration Payment',
    tone: 'amber',
    bg: 'var(--wf-pending-bg)',
    color: 'var(--wf-pending)',
  },
  OPD_WAITING: {
    label: 'Waiting for OPD',
    tone: 'blue',
    bg: 'var(--wf-waiting-bg)',
    color: 'var(--wf-waiting)',
  },
  IN_CONSULTATION: {
    label: 'Under Consultation',
    tone: 'cyan',
    bg: 'var(--wf-processing-bg)',
    color: 'var(--wf-processing)',
  },
  ADMITTED: {
    label: 'Admitted (Inpatient Bed)',
    shortLabel: 'Admitted',
    tone: 'teal',
    bg: 'rgba(13, 148, 136, 0.18)',
    color: '#2dd4bf',
  },
  ADMISSION_PAYMENT_PENDING: {
    label: 'Admission Payment Pending',
    shortLabel: 'Bed Pay Pending',
    tone: 'amber',
    bg: 'var(--wf-pending-bg)',
    color: 'var(--wf-pending)',
  },
  LAB_PAYMENT_PENDING: {
    label: 'Awaiting Lab Payment',
    tone: 'amber',
    bg: 'var(--wf-pending-bg)',
    color: 'var(--wf-pending)',
  },
  LAB_PAYMENT_CONFIRMED: {
    label: 'Lab Payment Confirmed',
    tone: 'teal',
    bg: 'var(--wf-new-bg)',
    color: 'var(--wf-new)',
  },
  SAMPLE_COLLECTION: {
    label: 'Sample Collection',
    tone: 'cyan',
    bg: 'var(--wf-processing-bg)',
    color: 'var(--wf-processing)',
  },
  IN_TESTING: {
    label: 'Testing in Progress',
    tone: 'cyan',
    bg: 'var(--wf-processing-bg)',
    color: 'var(--wf-processing)',
  },
  LAB_RESULTS_READY: {
    label: 'Lab Results Ready',
    tone: 'teal',
    bg: 'var(--wf-new-bg)',
    color: 'var(--wf-new)',
  },
  ULTRASOUND_PAYMENT_PENDING: {
    label: 'Awaiting Ultrasound Payment',
    tone: 'amber',
    bg: 'var(--wf-pending-bg)',
    color: 'var(--wf-pending)',
  },
  ULTRASOUND_READY: {
    label: 'Ultrasound Paid · Ready for Exam',
    shortLabel: 'Ultrasound Ready',
    tone: 'teal',
    bg: 'var(--wf-new-bg)',
    color: 'var(--wf-new)',
  },
  PHARMACY_PAYMENT_PENDING: {
    label: 'Prescription Sent to Reception · Awaiting Pharmacy Payment',
    shortLabel: 'Awaiting Pharmacy Payment',
    tone: 'amber',
    bg: 'var(--wf-pending-bg)',
    color: 'var(--wf-pending)',
  },
  PHARMACY_PAYMENT_CONFIRMED: {
    label: 'Pharmacy Payment Confirmed',
    shortLabel: 'Ready to Dispense',
    tone: 'teal',
    bg: 'rgba(20, 184, 166, 0.16)',
    color: '#2dd4bf',
  },
  DISPENSING: {
    label: 'Dispensed',
    tone: 'emerald',
    bg: 'var(--wf-completed-bg)',
    color: 'var(--wf-completed)',
  },
  COMPLETED: {
    label: 'Visit Completed',
    tone: 'emerald',
    bg: 'var(--wf-completed-bg)',
    color: 'var(--wf-completed)',
  },
  EXPIRED: {
    label: 'Queue Expired (Previous Day)',
    shortLabel: 'Expired',
    tone: 'muted',
    bg: 'rgba(148, 163, 184, 0.16)',
    color: '#cbd5e1',
  },
  CANCELLED: {
    label: 'Cancelled',
    tone: 'red',
    bg: 'var(--status-danger-bg)',
    color: 'var(--status-danger)',
  },
};

export const getVisitStatusMeta = (status, { short = false } = {}) => {
  const entry = VISIT_STATUS_META[status];
  if (!entry) {
    return {
      label: status || 'Unknown',
      tone: 'neutral',
      bg: 'var(--glass-bg)',
      color: 'var(--text-secondary)',
    };
  }
  return {
    ...entry,
    label: short && entry.shortLabel ? entry.shortLabel : entry.label,
  };
};

export const PATIENT_STATUS_TONES = {
  success: {
    className: 'patient-status-pill--success',
    dotColor: '#22c55e',
    labelColor: '#4ade80',
  },
  warning: {
    className: 'patient-status-pill--warning',
    dotColor: '#f59e0b',
    labelColor: '#fbbf24',
  },
  danger: {
    className: 'patient-status-pill--danger',
    dotColor: '#ef4444',
    labelColor: '#f87171',
  },
  info: {
    className: 'patient-status-pill--info',
    dotColor: '#06b6d4',
    labelColor: '#38bdf8',
  },
  purple: {
    className: 'patient-status-pill--purple',
    dotColor: '#a855f7',
    labelColor: '#c084fc',
  },
};

export const getPatientStatusToneMeta = (tone = 'info') =>
  PATIENT_STATUS_TONES[tone] || PATIENT_STATUS_TONES.info;

export const formatRelativeTime = (dateInput) => {
  if (!dateInput) return '—';
  const ts = new Date(dateInput).getTime();
  if (Number.isNaN(ts)) return '—';
  const diffMin = Math.round((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(dateInput).toLocaleDateString();
};

/**
 * Format pure calendar dates (e.g. batch manufactureDate / expiryDate) in UTC
 * so timezone offsets never shift 2026-01-01 to Dec 31, 2025.
 */
export const formatCalendarDate = (dateInput, locale = 'en-US') => {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
};

export const toUtcDateInput = (dateInput) => {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};
