import { useAuth } from '../../context/AuthContext';

const OFFICIAL_LOGO_SRC = '/assets/logo/official-clinic-logo.png';

const fmtNowClinic = () => {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date());
  } catch {
    return new Date().toLocaleString();
  }
};

/**
 * Dynamically configures @page A4 Portrait (12mm margins) or A4 Landscape (10mm margins)
 * before opening the browser print dialog so browser print matches PDF orientation 1:1.
 */
export function triggerA4BrowserPrint(orientation = 'portrait') {
  const mode = orientation === 'landscape' ? 'landscape' : 'portrait';
  const margin = mode === 'landscape' ? '10mm 10mm 14mm 10mm' : '12mm 12mm 15mm 12mm';
  let styleEl = document.getElementById('bmc-a4-page-orientation');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'bmc-a4-page-orientation';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `@media print { @page { size: A4 ${mode}; margin: ${margin}; } }`;
  window.print();
}

/**
 * Reusable A4 Portrait / Landscape Orientation Selector Pill
 */
export function A4OrientationSelector({ value = 'landscape', onChange }) {
  return (
    <div
      className="a4-orientation-toggle no-print"
      role="group"
      aria-label="A4 Print & PDF Orientation"
      title="Select A4 orientation for PDF export and browser printing"
    >
      <button
        type="button"
        className={`a4-orientation-toggle__btn ${value === 'portrait' ? 'a4-orientation-toggle__btn--active' : ''}`}
        onClick={() => onChange('portrait')}
      >
        A4 Portrait
      </button>
      <button
        type="button"
        className={`a4-orientation-toggle__btn ${value === 'landscape' ? 'a4-orientation-toggle__btn--active' : ''}`}
        onClick={() => onChange('landscape')}
      >
        A4 Landscape
      </button>
    </div>
  );
}

/**
 * Print-only official Bethzatha Medium Clinic A4 Header.
 * Uses the real clinic logo asset (never a placeholder), clinic name, report title,
 * selected period, branch, filters, generation timestamp, and preparer.
 */
export function A4FinancialPrintHeader({
  reportTitle = 'Financial Report',
  subtitle = '',
  period = '',
  branch = 'Main Clinic',
  filtersSummary = '',
  clinicName = 'Bethzatha Medium Clinic',
}) {
  const { user } = useAuth();
  const preparedBy = user?.displayName || user?.username || 'Administrator';
  const generatedStr = fmtNowClinic();

  return (
    <div className="a4-print-only a4-print-header" data-testid="a4-print-header">
      <div className="a4-print-header__row">
        <div className="a4-print-header__brand">
          <img
            src={OFFICIAL_LOGO_SRC}
            alt="Bethzatha Medium Clinic Official Logo"
            className="a4-print-header__logo"
          />
          <div>
            <h1 className="a4-print-header__clinic">{clinicName.toUpperCase()}</h1>
            <div className="a4-print-header__title">{reportTitle}</div>
            {subtitle && <div className="a4-print-header__sub">{subtitle}</div>}
          </div>
        </div>
        <div className="a4-print-header__meta">
          {period && (
            <div>
              <strong>Period:</strong> {period}
            </div>
          )}
          {branch && (
            <div>
              <strong>Branch:</strong> {branch}
            </div>
          )}
          {filtersSummary && (
            <div>
              <strong>Filters:</strong> {filtersSummary}
            </div>
          )}
          <div>
            <strong>Generated:</strong> {generatedStr}
          </div>
          <div>
            <strong>Prepared By:</strong> {preparedBy}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Print-only standardized A4 Financial Footer.
 */
export function A4FinancialPrintFooter({
  reportTitle = 'Financial Report',
  clinicName = 'Bethzatha Medium Clinic',
}) {
  const { user } = useAuth();
  const preparedBy = user?.displayName || user?.username || 'Administrator';
  return (
    <div className="a4-print-only a4-print-footer" data-testid="a4-print-footer">
      <span>
        {clinicName} | {reportTitle} | Prepared by: {preparedBy}
      </span>
      <span>Generated: {fmtNowClinic()} (Africa/Addis_Ababa)</span>
    </div>
  );
}
