import { CalendarClock, Search } from 'lucide-react';
import { GlassInput, GlassSelect } from '../glass';
import { formatOpdDoctorLabel, normalizeOpdDoctors } from '../../hooks/useOpdDoctors';

const PRESETS = [
  { key: 'ALL', label: 'All Dates' },
  { key: 'TODAY', label: 'Today' },
  { key: 'TOMORROW', label: 'Tomorrow' },
  { key: 'THIS_WEEK', label: 'This Week' },
  { key: 'NEXT_WEEK', label: 'Next Week' },
  { key: 'THIS_MONTH', label: 'This Month' },
  { key: 'CUSTOM_DATE', label: 'Single Date' },
  { key: 'CUSTOM_RANGE', label: 'Date Range' },
];

export default function AppointmentFilterBar({
  filters = {},
  onChange,
  doctors = [],
  counts = null,
}) {
  const activePreset = filters.preset || 'ALL';
  const update = (patch) => onChange({ ...filters, ...patch });

  return (
    <div className="appt-filter-shell" data-testid="appointment-filter-bar">
      <div className="appt-segmented" role="tablist" aria-label="Appointment date range preset">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            aria-selected={activePreset === p.key}
            className={`appt-seg-btn ${activePreset === p.key ? 'appt-seg-btn--active' : ''}`}
            onClick={() => update({ preset: p.key })}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
          gap: '0.65rem',
          alignItems: 'end',
        }}
      >
        <GlassInput
          placeholder="Search APT #, patient name, ID, phone, YYYY-MM-DD..."
          aria-label="Search appointments"
          value={filters.q || ''}
          onChange={(e) => update({ q: e.target.value })}
          leftIcon={<Search size={15} />}
        />

        {activePreset === 'CUSTOM_DATE' && (
          <GlassInput
            type="date"
            label="Custom Date"
            aria-label="Custom Date"
            value={filters.date || ''}
            onChange={(e) => update({ date: e.target.value })}
          />
        )}

        {activePreset === 'CUSTOM_RANGE' && (
          <>
            <GlassInput
              type="date"
              label="From Date"
              aria-label="From Date"
              value={filters.startDate || ''}
              onChange={(e) => update({ startDate: e.target.value })}
            />
            <GlassInput
              type="date"
              label="To Date"
              aria-label="To Date"
              value={filters.endDate || ''}
              onChange={(e) => update({ endDate: e.target.value })}
            />
          </>
        )}

        <GlassSelect
          aria-label="Filter status"
          value={filters.status || 'ALL'}
          onChange={(e) => update({ status: e.target.value })}
          options={[
            { value: 'ALL', label: `Status: All${counts ? ` (${counts.total ?? 0})` : ''}` },
            { value: 'UPCOMING', label: `Calculated: UPCOMING${counts ? ` (${counts.upcoming ?? 0})` : ''}` },
            { value: 'DUE_TODAY', label: `Calculated: DUE_TODAY${counts ? ` (${counts.dueToday ?? 0})` : ''}` },
            { value: 'OVERDUE', label: `Calculated: OVERDUE${counts ? ` (${counts.overdue ?? 0})` : ''}` },
            { value: 'SCHEDULED', label: `Stored: SCHEDULED${counts ? ` (${counts.scheduled ?? 0})` : ''}` },
            { value: 'CONFIRMED', label: `Stored: CONFIRMED${counts ? ` (${counts.confirmed ?? 0})` : ''}` },
            { value: 'RESCHEDULED', label: `Stored: RESCHEDULED${counts ? ` (${counts.rescheduled ?? 0})` : ''}` },
            { value: 'CHECKED_IN', label: `Stored: CHECKED_IN${counts ? ` (${counts.checkedIn ?? 0})` : ''}` },
            { value: 'IN_PROGRESS', label: `Stored: IN_PROGRESS${counts ? ` (${counts.inProgress ?? 0})` : ''}` },
            { value: 'COMPLETED', label: `Stored: COMPLETED${counts ? ` (${counts.completed ?? 0})` : ''}` },
            { value: 'CANCELLED', label: `Stored: CANCELLED${counts ? ` (${counts.cancelled ?? 0})` : ''}` },
            { value: 'NO_SHOW', label: `Stored: NO_SHOW${counts ? ` (${counts.missed ?? 0})` : ''}` },
          ]}
        />

        <GlassSelect
          aria-label="Filter OPD doctor"
          value={filters.doctorId || ''}
          onChange={(e) => update({ doctorId: e.target.value })}
          options={[
            { value: '', label: 'Doctor: All OPD Physicians' },
            ...normalizeOpdDoctors(doctors).map((d) => ({
              value: d._id,
              label: formatOpdDoctorLabel(d),
            })),
          ]}
        />
      </div>

      {counts && (
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center', fontSize: '0.75rem' }}>
          <span className="glass-sidebar__badge" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
            <CalendarClock size={12} />
            Matching: <strong>{counts.total ?? 0}</strong>
          </span>
          <span className="glass-sidebar__badge" style={{ background: 'var(--status-info-bg)', color: 'var(--status-info)' }}>
            Upcoming: {counts.upcoming ?? 0}
          </span>
          <span className="glass-sidebar__badge" style={{ background: 'var(--wf-new-bg)', color: 'var(--wf-new)' }}>
            Due Today: {counts.dueToday ?? counts.today ?? 0}
          </span>
          <span className="glass-sidebar__badge" style={{ background: 'var(--status-danger-bg)', color: 'var(--status-danger)' }}>
            Overdue: {counts.overdue ?? 0}
          </span>
          <span className="glass-sidebar__badge" style={{ background: 'var(--status-warning-bg)', color: 'var(--status-warning)' }}>
            Checked In: {counts.checkedIn ?? 0}
          </span>
          <span className="glass-sidebar__badge" style={{ background: 'var(--wf-active-bg, var(--wf-new-bg))', color: 'var(--accent-primary)' }}>
            In Progress: {counts.inProgress ?? 0}
          </span>
          <span className="glass-sidebar__badge" style={{ background: 'var(--wf-completed-bg)', color: 'var(--wf-completed)' }}>
            Completed: {counts.completed ?? 0}
          </span>
          <span className="glass-sidebar__badge" style={{ background: 'var(--wf-urgent-bg)', color: 'var(--wf-urgent)' }}>
            Cancelled/No-Show: {(counts.cancelled ?? 0) + (counts.missed ?? 0)}
          </span>
        </div>
      )}
    </div>
  );
}
