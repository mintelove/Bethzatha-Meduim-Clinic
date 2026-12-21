import { Stethoscope, FlaskConical, Pill } from 'lucide-react';
import { GlassCard } from '../glass';
import DashboardSection from './DashboardSection';

export default function ClinicalOperationsPanel({
  operations = {},
  onNavigate = null,
  onMetricSelect = null,
}) {
  const opd = operations.opd || {};
  const lab = operations.lab || {};
  const pharmacy = operations.pharmacy || {};

  const groups = [
    {
      key: 'opd',
      title: 'Outpatient Department (OPD)',
      icon: Stethoscope,
      color: 'var(--accent-primary)',
      metrics: [
        { metricKey: 'OPD_WAITING', label: 'Waiting Patients', value: opd.waiting ?? 0, tone: 'var(--status-info)' },
        { metricKey: 'IN_CONSULTATION', label: 'In Consultation', value: opd.inConsultation ?? 0, tone: 'var(--accent-primary)' },
        { metricKey: 'OPD_COMPLETED', label: 'Completed Today', value: opd.completedToday ?? 0, tone: 'var(--status-success)' },
        { metricKey: 'OPD_DOCTORS', label: 'Active Doctors', value: opd.activeDoctorsCount ?? 0, tone: 'var(--accent-violet)' },
      ],
    },
    {
      key: 'lab',
      title: 'Laboratory & Radiology',
      icon: FlaskConical,
      color: 'var(--accent-secondary)',
      metrics: [
        { metricKey: 'LAB_PENDING', label: 'Pending Requests', value: lab.pendingRequests ?? 0, tone: 'var(--status-warning)' },
        { metricKey: 'LAB_SAMPLE', label: 'Samples Collected', value: lab.sampleCollected ?? 0, tone: 'var(--accent-secondary)' },
        { metricKey: 'LAB_TESTING', label: 'Tests in Progress', value: lab.inTesting ?? 0, tone: 'var(--status-info)' },
        { metricKey: 'LAB_FINALIZED', label: 'Finalized Reports', value: lab.finalizedReports ?? 0, tone: 'var(--status-success)' },
      ],
    },
    {
      key: 'pharmacy',
      title: 'Medicine Store & Dispensing',
      icon: Pill,
      color: 'var(--accent-violet)',
      metrics: [
        { metricKey: 'RX_PENDING', label: 'Pending Prescriptions', value: pharmacy.pendingPrescriptions ?? 0, tone: 'var(--status-warning)' },
        { metricKey: 'RX_AWAITING_DISPENSE', label: 'Awaiting Collection', value: pharmacy.awaitingCollection ?? 0, tone: 'var(--accent-secondary)' },
        { metricKey: 'RX_DISPENSED', label: 'Dispensed Prescriptions', value: pharmacy.dispensedPrescriptions ?? 0, tone: 'var(--status-success)' },
      ],
    },
  ];

  return (
    <DashboardSection
      title="Clinical Operations Command"
      subtitle="Synchronized workload across OPD, Diagnostic Laboratory/Radiology, and Dispensary"
      icon={Stethoscope}
    >
      <div className="cc-three-col">
        {groups.map((grp) => {
          const Icon = grp.icon;
          return (
            <GlassCard
              key={grp.key}
              interactive={Boolean(onNavigate) && !onMetricSelect}
              onClick={onNavigate && !onMetricSelect ? () => onNavigate(grp.key) : undefined}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.65rem' }}>
                <Icon size={16} style={{ color: grp.color }} />
                <strong style={{ fontSize: '0.88rem' }}>{grp.title}</strong>
              </div>
              <div className="glass-stat-strip" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                {grp.metrics.map((m) => {
                  const metricClickable = Boolean(onMetricSelect || onNavigate);
                  const handleMetricClick = (e) => {
                    if (onMetricSelect) {
                      e.stopPropagation();
                      onMetricSelect(m.metricKey, grp.key);
                    } else if (onNavigate) {
                      e.stopPropagation();
                      onNavigate(grp.key);
                    }
                  };
                  return (
                    <div
                      key={m.label}
                      className={`glass-stat-cell ${metricClickable ? 'glass-stat-cell--interactive' : ''}`}
                      style={{ padding: '0.5rem 0.65rem' }}
                      role={metricClickable ? 'button' : undefined}
                      tabIndex={metricClickable ? 0 : undefined}
                      onClick={metricClickable ? handleMetricClick : undefined}
                      onKeyDown={
                        metricClickable
                          ? (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleMetricClick(e);
                              }
                            }
                          : undefined
                      }
                    >
                      <div style={{ fontSize: '0.69rem', color: 'var(--text-muted)' }}>{m.label}</div>
                      <div className="tabular-nums" style={{ fontSize: '1.15rem', fontWeight: 800, color: m.tone }}>
                        {m.value}
                      </div>
                    </div>
                  );
                })}
              </div>
            </GlassCard>
          );
        })}
      </div>
    </DashboardSection>
  );
}
