import { AlertTriangle, FileText, ShieldCheck } from 'lucide-react';
import { CLINICAL_INTERPRETATION_DISCLAIMER } from '../../utils/labInterpretationDefaults';

const SECTION_DEFINITIONS = [
  ['resultSummary', 'Result Summary'],
  ['abnormalFindings', 'Abnormal Findings'],
  ['clinicalSignificance', 'Clinical Significance'],
  ['possibleClinicalAssociations', 'Possible Clinical Associations'],
  ['previousResultComparison', 'Previous Result Comparison'],
  ['correlationWithClinicalFindings', 'Correlation With Clinical Findings'],
  ['recommendationsForReview', 'Recommendations for Clinical Review'],
  ['limitations', 'Limitations of Interpretation'],
];

export default function StructuredInterpretationCard({
  structured,
  title = 'Structured Clinical Interpretation',
  compact = false,
}) {
  if (!structured || !structured.sections) return null;

  const visibleSections = SECTION_DEFINITIONS.filter(
    ([key]) => structured.sections[key] && String(structured.sections[key]).trim().length > 0
  );
  const warnings = Array.isArray(structured.warnings) ? structured.warnings.filter(Boolean) : [];

  if (visibleSections.length === 0 && warnings.length === 0) return null;

  return (
    <div
      className="glass-surface"
      style={{
        borderRadius: '10px',
        border: '1px solid rgba(13, 148, 136, 0.35)',
        borderLeft: '3px solid var(--accent-primary)',
        padding: compact ? '0.55rem 0.7rem' : '0.75rem 0.9rem',
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? '0.35rem' : '0.5rem',
        fontSize: compact ? '0.78rem' : '0.82rem',
      }}
      data-testid="structured-interpretation-card"
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.38rem', fontWeight: 800, color: 'var(--accent-primary)' }}>
          <FileText size={14} />
          <span>{title}</span>
        </div>
        <div style={{ display: 'inline-flex', gap: '0.3rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {structured.mode && (
            <span className="glass-sidebar__badge" style={{ fontSize: '0.66rem' }}>
              {structured.mode === 'WHOLE_TEST' ? 'WHOLE-TEST' : 'PER-PARAMETER'}
            </span>
          )}
          <span className="glass-sidebar__badge" style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>
            <ShieldCheck size={11} /> Clinician Review Required
          </span>
        </div>
      </div>

      {warnings.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.2rem',
            padding: '0.45rem 0.6rem',
            borderRadius: '8px',
            background: 'rgba(245, 158, 11, 0.14)',
            border: '1px solid rgba(245, 158, 11, 0.4)',
            fontSize: '0.75rem',
          }}
        >
          {warnings.map((w, idx) => (
            <div key={idx} style={{ display: 'inline-flex', alignItems: 'flex-start', gap: '0.35rem' }}>
              <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: '0.1rem', color: '#f59e0b' }} />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '0.28rem' : '0.4rem' }}>
        {visibleSections.map(([key, heading]) => {
          const isAbnormal = key === 'abnormalFindings';
          return (
            <div
              key={key}
              style={{
                color: isAbnormal ? 'var(--status-danger, #ef4444)' : 'var(--text-secondary)',
                lineHeight: 1.45,
              }}
            >
              <strong style={{ color: isAbnormal ? 'var(--status-danger, #ef4444)' : 'var(--text-primary)' }}>
                {heading}:
              </strong>{' '}
              {structured.sections[key]}
            </div>
          );
        })}
      </div>

      <div style={{ fontSize: '0.69rem', color: 'var(--text-muted)', paddingTop: '0.25rem', borderTop: '1px solid var(--glass-border)' }}>
        {structured.disclaimer || CLINICAL_INTERPRETATION_DISCLAIMER}
      </div>
    </div>
  );
}
