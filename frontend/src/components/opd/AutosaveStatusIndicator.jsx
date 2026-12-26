import { AlertCircle, CheckCircle2, Cloud, Loader2, RefreshCw } from 'lucide-react';

const SECTION_LABELS = {
  vitals: 'Vital Signs',
  consultation: 'Consultation & Diagnosis',
  ultrasound: 'Ultrasound',
  investigations: 'Investigations',
  prescription: 'Prescription',
  admission: 'Admission',
  allergy: 'Allergy',
};

const fmtTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

/**
 * Compact, high-visibility draft autosave status indicator displayed inside
 * the OPD Consultation Workspace and Ultrasound Reporting Editor.
 *
 * Only displays "Draft saved" after backend confirms HTTP 200 persistence.
 */
export default function AutosaveStatusIndicator({
  status = 'idle',
  lastSavedAt = null,
  lastSavedSection = '',
  errorMessage = '',
  onRetry = null,
  compact = false,
}) {
  if (status === 'idle' && !lastSavedAt) {
    return (
      <span
        className={`bmc-autosave-pill bmc-autosave-pill--idle ${compact ? 'bmc-autosave-pill--compact' : ''}`}
        data-testid="autosave-status-indicator"
        data-status="idle"
        aria-live="polite"
      >
        <Cloud size={13} />
        <span>Autosave ready</span>
      </span>
    );
  }

  if (status === 'editing') {
    return (
      <span
        className={`bmc-autosave-pill bmc-autosave-pill--editing ${compact ? 'bmc-autosave-pill--compact' : ''}`}
        data-testid="autosave-status-indicator"
        data-status="editing"
        aria-live="polite"
      >
        <span className="bmc-autosave-dot" aria-hidden="true" />
        <span>Editing…</span>
      </span>
    );
  }

  if (status === 'saving') {
    return (
      <span
        className={`bmc-autosave-pill bmc-autosave-pill--saving ${compact ? 'bmc-autosave-pill--compact' : ''}`}
        data-testid="autosave-status-indicator"
        data-status="saving"
        aria-live="polite"
      >
        <Loader2 size={13} className="bmc-autosave-spin" />
        <span>Saving draft…</span>
      </span>
    );
  }

  if (status === 'error') {
    return (
      <button
        type="button"
        className={`bmc-autosave-pill bmc-autosave-pill--error ${compact ? 'bmc-autosave-pill--compact' : ''}`}
        data-testid="autosave-status-indicator"
        data-status="error"
        title={errorMessage || 'Draft save failed. Click to retry.'}
        onClick={onRetry || undefined}
      >
        <AlertCircle size={13} />
        <span>Save failed — Retry</span>
        <RefreshCw size={12} />
      </button>
    );
  }

  const timeStr = fmtTime(lastSavedAt);
  const secLabel = lastSavedSection ? SECTION_LABELS[lastSavedSection] || lastSavedSection : '';

  return (
    <span
      className={`bmc-autosave-pill bmc-autosave-pill--saved ${compact ? 'bmc-autosave-pill--compact' : ''}`}
      data-testid="autosave-status-indicator"
      data-status="saved"
      aria-live="polite"
      title={[secLabel ? `Last saved: ${secLabel}` : '', timeStr ? `at ${timeStr}` : ''].filter(Boolean).join(' ')}
    >
      <CheckCircle2 size={13} />
      <span>
        Draft saved
        {!compact && timeStr ? ` · ${timeStr}` : ''}
      </span>
    </span>
  );
}
