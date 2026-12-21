import { ArrowRight, Clock, Sparkles } from 'lucide-react';
import { GlassButton } from '../glass';
import { getVisitStatusMeta } from '../../utils/visitStatus';

const PRIORITY_RANK = { EMERGENCY: 0, URGENT: 1, NORMAL: 2 };

const STATUS_STYLE = {
  AWAITING_REGISTRATION_PAYMENT: { bg: 'var(--wf-pending-bg)', color: 'var(--wf-pending)', rowCls: 'queue-row--pending' },
  OPD_WAITING: { bg: 'var(--wf-waiting-bg)', color: 'var(--wf-waiting)', rowCls: '' },
  IN_CONSULTATION: { bg: 'var(--wf-processing-bg)', color: 'var(--wf-processing)', rowCls: 'queue-row--progress' },
  LAB_PAYMENT_PENDING: { bg: 'var(--wf-pending-bg)', color: 'var(--wf-pending)', rowCls: 'queue-row--pending' },
  PHARMACY_PAYMENT_PENDING: { bg: 'var(--wf-pending-bg)', color: 'var(--wf-pending)', rowCls: 'queue-row--pending' },
  LAB_PAYMENT_CONFIRMED: { bg: 'var(--wf-new-bg)', color: 'var(--wf-new)', rowCls: 'queue-row--recent' },
  SAMPLE_COLLECTION: { bg: 'var(--wf-processing-bg)', color: 'var(--wf-processing)', rowCls: 'queue-row--progress' },
  IN_TESTING: { bg: 'var(--wf-processing-bg)', color: 'var(--wf-processing)', rowCls: 'queue-row--progress' },
  LAB_RESULTS_READY: { bg: 'var(--wf-new-bg)', color: 'var(--wf-new)', rowCls: 'queue-row--recent' },
  PHARMACY_PAYMENT_CONFIRMED: { bg: 'var(--wf-waiting-bg)', color: 'var(--wf-waiting)', rowCls: 'queue-row--pending' },
  DISPENSING: { bg: 'var(--wf-processing-bg)', color: 'var(--wf-processing)', rowCls: 'queue-row--progress' },
  COMPLETED: { bg: 'var(--wf-completed-bg)', color: 'var(--wf-completed)', rowCls: 'queue-row--completed' },
  EXPIRED: { bg: 'rgba(148, 163, 184, 0.16)', color: '#cbd5e1', rowCls: '' },
};

const formatTime = (iso) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';

export default function LiveQueueBoard({
  visits = [],
  newArrivalVisitIds = [],
  onSelectVisit = null,
  actionLabelBuilder = null,
  emptyMessage = 'No patient visits in queue.',
}) {
  const newSet = new Set((newArrivalVisitIds || []).map((id) => String(id)));

  const sorted = [...visits].sort((a, b) => {
    const pa = PRIORITY_RANK[a.priority] ?? 2;
    const pb = PRIORITY_RANK[b.priority] ?? 2;
    if (pa !== pb) return pa - pb;
    return new Date(a.arrivedAt || a.createdAt).getTime() - new Date(b.arrivedAt || b.createdAt).getTime();
  });

  const waitingVisits = sorted.filter((v) => v.status === 'OPD_WAITING');
  const posById = new Map();
  let lastArrivalId = null;
  let maxTime = -1;
  waitingVisits.forEach((v, idx) => {
    const vid = String(v._id);
    posById.set(vid, v.queuePosition || idx + 1);
    const ts = new Date(v.arrivedAt || v.createdAt).getTime();
    if (ts >= maxTime) {
      maxTime = ts;
      lastArrivalId = vid;
    }
  });

  const nextPatient = waitingVisits[0] || null;
  const remainingWaiting = waitingVisits.slice(1);
  const recentlyReceived = sorted.filter(
    (v) => newSet.has(String(v._id)) && v._id !== nextPatient?._id
  );
  const inProgress = sorted.filter((v) =>
    ['IN_CONSULTATION', 'SAMPLE_COLLECTION', 'IN_TESTING', 'DISPENSING'].includes(v.status)
  );
  const pendingAction = sorted.filter((v) =>
    [
      'AWAITING_REGISTRATION_PAYMENT',
      'LAB_PAYMENT_PENDING',
      'PHARMACY_PAYMENT_PENDING',
      'LAB_PAYMENT_CONFIRMED',
      'LAB_RESULTS_READY',
      'PHARMACY_PAYMENT_CONFIRMED',
    ].includes(v.status)
  );
  const completedToday = sorted.filter((v) => v.status === 'COMPLETED');
  const expiredVisits = sorted.filter((v) => v.status === 'EXPIRED' || v.queueStatus === 'EXPIRED');

  if (sorted.length === 0) {
    return (
      <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', padding: '1rem 0' }}>
        {emptyMessage}
      </p>
    );
  }

  const renderRow = (v, { forcedLabel = null, isRecentHighlight = false } = {}) => {
    const vid = String(v._id);
    const pos = posById.get(vid);
    const isNext = pos === 1 || v.isNext;
    const isLast = (v.isLastReceived || (waitingVisits.length > 1 && vid === lastArrivalId));
    const st = STATUS_STYLE[v.status] || { bg: 'var(--glass-bg)', color: 'var(--text-secondary)', rowCls: '' };
    const urgentCls = v.priority === 'EMERGENCY' ? 'queue-row--urgent' : '';
    const rowCls = isNext ? 'queue-row--next' : isRecentHighlight ? 'queue-row--recent' : st.rowCls;
    const positionLabel =
      forcedLabel ||
      (isNext
        ? '#1 – NEXT'
        : pos
        ? `#${pos} – WAITING${isLast ? ' · LAST RECEIVED' : ''}`
        : isLast
        ? 'LAST RECEIVED'
        : `Token #${v.tokenNumber}`);

    const assignee = v.assignedDoctorId?.displayName || v.assignedDoctorId?.username || 'Department Queue';
    const buttonText = actionLabelBuilder
      ? actionLabelBuilder(v)
      : v.status === 'OPD_WAITING'
      ? 'Accept & Examine'
      : 'Open Visit';

    return (
      <div
        key={`${forcedLabel || 'grp'}-${vid}`}
        className={`queue-row ${rowCls} ${urgentCls}`.trim()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', minWidth: 0, flex: '1 1 280px' }}>
          <span
            className="queue-pos-pill"
            style={{
              background: isNext ? 'var(--wf-new-bg)' : st.bg,
              color: isNext ? 'var(--wf-new)' : st.color,
              border: `1px solid ${isNext ? 'var(--wf-new-border)' : 'var(--glass-border)'}`,
            }}
          >
            {positionLabel}
          </span>
          {(newSet.has(vid) || isRecentHighlight) && (
            <span className="arrival-new-badge" style={{ fontSize: '0.64rem', padding: '0.15rem 0.45rem' }}>
              <Sparkles size={10} />
              NEW
            </span>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
              {v.patientId?.fullName || 'Patient'}{' '}
              <code style={{ fontSize: '0.76rem' }}>{v.patientId?.patientCode || '—'}</code>
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              {v.visitNumber} · Token #{v.tokenNumber} · {v.assignedDepartment || 'OPD'} · {assignee}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <div style={{ textAlign: 'right', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              <Clock size={12} />
              Arrived {formatTime(v.arrivedAt || v.createdAt)}
            </div>
            <div style={{ color: 'var(--text-muted)' }}>{v.waitingMinutes ?? 0} min waiting</div>
          </div>

          <span className="glass-sidebar__badge" style={{ background: st.bg, color: st.color }}>
            {v.priority !== 'NORMAL' ? `${v.priority} · ` : ''}
            {getVisitStatusMeta(v.status, { short: true }).label}
          </span>

          {onSelectVisit && (
            <GlassButton
              size="sm"
              variant={isNext ? 'primary' : 'secondary'}
              rightIcon={<ArrowRight size={13} />}
              onClick={() => onSelectVisit(v)}
            >
              {buttonText}
            </GlassButton>
          )}
        </div>
      </div>
    );
  };

  const groups = [
    { key: 'next', title: '1. Current / Next Patient', items: nextPatient ? [nextPatient] : [], badgeColor: 'var(--wf-new)' },
    { key: 'waiting', title: '2. Waiting Patients (Ordered by Priority & Arrival)', items: remainingWaiting, badgeColor: 'var(--wf-waiting)' },
    { key: 'recent', title: '3. Recently Received', items: recentlyReceived, isRecentHighlight: true, badgeColor: 'var(--wf-new)' },
    { key: 'progress', title: '4. In Progress', items: inProgress, badgeColor: 'var(--wf-processing)' },
    { key: 'pending', title: '5. Pending Action / Results Ready', items: pendingAction, badgeColor: 'var(--wf-pending)' },
    { key: 'completed', title: '6. Completed', items: completedToday, badgeColor: 'var(--wf-completed)' },
    { key: 'expired', title: '7. Expired (Previous Day — Reactivation Required)', items: expiredVisits, badgeColor: '#94a3b8' },
  ];

  return (
    <div className="queue-board" data-testid="live-queue-board">
      {groups
        .filter((g) => g.items.length > 0)
        .map((g) => (
          <div key={g.key} className="queue-group">
            <div className="queue-group__title">
              <span style={{ color: g.badgeColor }}>{g.title}</span>
              <span className="glass-sidebar__badge">{g.items.length}</span>
            </div>
            {g.items.map((item) =>
              renderRow(item, {
                isRecentHighlight: Boolean(g.isRecentHighlight),
                forcedLabel:
                  g.key === 'next'
                    ? '#1 – NEXT'
                    : g.key === 'recent'
                    ? 'RECENTLY RECEIVED'
                    : null,
              })
            )}
          </div>
        ))}
    </div>
  );
}
