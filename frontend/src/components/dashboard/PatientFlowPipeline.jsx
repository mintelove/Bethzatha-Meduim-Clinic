import { GitCommitHorizontal } from 'lucide-react';
import DashboardSection from './DashboardSection';

const TONE_COLOR = {
  primary: 'var(--accent-primary)',
  info: 'var(--status-info)',
  violet: 'var(--accent-violet)',
  warning: 'var(--status-warning)',
  cyan: 'var(--accent-secondary)',
  accent: '#ec4899',
  success: 'var(--status-success)',
};

/**
 * Interactive 7-Stage Clinical Patient Flow Monitor:
 * Registration -> OPD Waiting -> Consultation -> Investigation -> Results Ready -> Pharmacy -> Completed.
 */
export default function PatientFlowPipeline({
  flow = { totalRegistered: 0, stages: [] },
  onStageSelect = null,
}) {
  const stages = flow?.stages || [];
  const baseTotal = Math.max(1, Number(flow?.totalRegistered) || 0);

  return (
    <DashboardSection
      title="Clinical Patient Flow Monitor"
      subtitle="Live patient journey stages across clinic departments (click a stage to open its queue)"
      icon={GitCommitHorizontal}
      badge={`${flow?.totalRegistered || 0} Visits`}
    >
      <div className="cc-flow-track">
        {stages.map((st, idx) => {
          const pct = Math.min(100, Math.round(((Number(st.count) || 0) / baseTotal) * 100));
          const color = TONE_COLOR[st.tone] || 'var(--accent-primary)';
          return (
            <button
              key={st.key}
              type="button"
              className="cc-flow-node"
              onClick={() => onStageSelect && onStageSelect(st.key)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                  STAGE {idx + 1}
                </span>
                <span style={{ fontSize: '0.7rem', fontWeight: 700, color }}>{pct}%</span>
              </div>

              <div className="tabular-nums" style={{ fontSize: '1.55rem', fontWeight: 800, color }}>
                {st.count ?? 0}
              </div>

              <div style={{ fontSize: '0.8rem', fontWeight: 700 }}>{st.label}</div>

              <div className="cc-flow-bar">
                <div
                  className="cc-flow-bar__fill"
                  style={{ width: `${pct}%`, background: color }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </DashboardSection>
  );
}
