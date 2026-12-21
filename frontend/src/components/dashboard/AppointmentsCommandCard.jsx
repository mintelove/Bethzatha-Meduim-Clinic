import { useState } from 'react';
import { CalendarClock, Plus } from 'lucide-react';
import { GlassButton } from '../glass';
import DashboardSection from './DashboardSection';

const STATUS_TONE = {
  SCHEDULED: { bg: 'var(--status-info-bg)', color: 'var(--status-info)' },
  UPCOMING: { bg: 'var(--status-info-bg)', color: 'var(--status-info)' },
  DUE_TODAY: { bg: 'var(--status-warning-bg)', color: 'var(--status-warning)' },
  OVERDUE: { bg: 'var(--status-danger-bg)', color: 'var(--status-danger)' },
  CONFIRMED: { bg: 'var(--status-success-bg)', color: 'var(--status-success)' },
  CHECKED_IN: { bg: 'var(--status-warning-bg)', color: 'var(--status-warning)' },
  IN_PROGRESS: { bg: 'var(--status-info-bg)', color: 'var(--accent-primary)' },
  RESCHEDULED: { bg: 'var(--status-warning-bg)', color: 'var(--status-warning)' },
  COMPLETED: { bg: 'var(--status-success-bg)', color: 'var(--status-success)' },
  CANCELLED: { bg: 'var(--status-danger-bg)', color: 'var(--status-danger)' },
  NO_SHOW: { bg: 'var(--status-danger-bg)', color: 'var(--status-danger)' },
};

export default function AppointmentsCommandCard({
  summary = {},
  canManage = false,
  onOpenAppointments = null,
  onSelectStatus = null,
  onSelectAppointment = null,
}) {
  const [viewMode, setViewMode] = useState('today');
  const todayTimeline = summary.todayTimeline || [];
  const recentAppointments = summary.recentAppointments || [];
  const timeline = viewMode === 'recent' ? recentAppointments : todayTimeline;

  const counters = [
    { key: 'DUE_TODAY', label: 'Due Today', value: summary.todayCount ?? 0, color: 'var(--accent-primary)' },
    { key: 'UPCOMING', label: 'Upcoming', value: summary.upcomingCount ?? 0, color: 'var(--status-info)' },
    { key: 'OVERDUE', label: 'Overdue', value: summary.overdueCount ?? 0, color: 'var(--status-danger)' },
    { key: 'COMPLETED', label: 'Completed', value: summary.completedCount ?? 0, color: 'var(--status-success)' },
    { key: 'CANCELLED', label: 'Cancelled', value: summary.cancelledCount ?? 0, color: 'var(--status-danger)' },
    { key: 'NO_SHOW', label: 'No-Show', value: summary.missedCount ?? 0, color: 'var(--status-warning)' },
  ];

  return (
    <DashboardSection
      title="Appointment Schedule"
      subtitle="Today's timeline & active clinic bookings"
      icon={CalendarClock}
      badge={`${summary.activeCount ?? 0} Active`}
      headerRight={
        canManage && onOpenAppointments ? (
          <GlassButton size="sm" leftIcon={<Plus size={14} />} onClick={onOpenAppointments}>
            Manage
          </GlassButton>
        ) : null
      }
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 84px), 1fr))',
          gap: '0.45rem',
          marginBottom: '0.9rem',
        }}
      >
        {counters.map((c) => {
          const clickable = Boolean(onSelectStatus || onOpenAppointments);
          const trigger = () => {
            if (onSelectStatus) onSelectStatus(c.key);
            else if (onOpenAppointments) onOpenAppointments();
          };
          return (
            <div
              key={c.label}
              className={`glass-surface ${clickable ? 'glass-card--interactive' : ''}`}
              style={{ padding: '0.5rem 0.6rem', borderRadius: 'var(--radius-md)', textAlign: 'center' }}
              role={clickable ? 'button' : undefined}
              tabIndex={clickable ? 0 : undefined}
              onClick={clickable ? trigger : undefined}
              onKeyDown={
                clickable
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        trigger();
                      }
                    }
                  : undefined
              }
            >
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                {c.label}
              </div>
              <div className="tabular-nums" style={{ fontSize: '1.1rem', fontWeight: 800, color: c.color }}>
                {c.value}
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.55rem' }}>
        <h4 style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', margin: 0 }}>
          {viewMode === 'recent' ? 'Recent Appointments' : "Today's Appointment Timeline"}
        </h4>
        <div className="cc-period-tabs" role="tablist" aria-label="Appointment view">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'today'}
            className={`cc-period-tab ${viewMode === 'today' ? 'is-active' : ''}`}
            onClick={() => setViewMode('today')}
          >
            Today ({todayTimeline.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'recent'}
            className={`cc-period-tab ${viewMode === 'recent' ? 'is-active' : ''}`}
            onClick={() => setViewMode('recent')}
          >
            Recent ({recentAppointments.length})
          </button>
        </div>
      </div>

      {timeline.length === 0 ? (
        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', padding: '0.65rem 0' }}>
          {viewMode === 'recent' ? 'No recent appointments recorded.' : 'No appointments scheduled for today.'}
        </p>
      ) : (
        <div className="cc-timeline">
          {timeline.map((apt) => {
            const displayState = apt.calculatedStatus || apt.status;
            const st = STATUS_TONE[displayState] || { bg: 'var(--glass-bg)', color: 'var(--text-secondary)' };
            const clickableAppt = Boolean(onSelectAppointment || onOpenAppointments);
            const openAppt = () => {
              if (onSelectAppointment) onSelectAppointment(apt);
              else if (onOpenAppointments) onOpenAppointments();
            };
            return (
              <div
                key={apt._id}
                className={`cc-timeline__item ${clickableAppt ? 'glass-card--interactive' : ''}`}
                role={clickableAppt ? 'button' : undefined}
                tabIndex={clickableAppt ? 0 : undefined}
                onClick={clickableAppt ? openAppt : undefined}
                onKeyDown={
                  clickableAppt
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openAppt();
                        }
                      }
                    : undefined
                }
              >
                <span className="cc-timeline__dot" style={{ background: st.color }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>
                    {apt.patientId?.fullName || 'Patient'}{' '}
                    <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      ({apt.patientId?.patientCode || '—'})
                    </span>
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {apt.appointmentDate} {apt.appointmentTime} · Dr. {apt.doctorId?.displayName || apt.doctorId?.username || 'Assigned'} · {apt.reason}
                  </div>
                </div>
                <span
                  className="glass-sidebar__badge"
                  style={{ background: st.bg, color: st.color, flexShrink: 0 }}
                  title={apt.calculatedStatus && apt.calculatedStatus !== apt.status ? `Stored: ${apt.status}` : undefined}
                >
                  {displayState}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </DashboardSection>
  );
}
