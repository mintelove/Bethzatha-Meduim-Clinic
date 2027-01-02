import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BellRing, Check, Clock, Sparkles, UserCheck } from 'lucide-react';
import { GlassButton, GlassPanel, GlassToast } from '../glass';
import TransferReasonHighlight from '../common/TransferReasonHighlight';
import { formatExactCurrency, resolveTransferDisplayInfo } from '../../utils/transferHighlight';
import { transferService } from '../../services/transfer.service';
import { useSocket } from '../../context/SocketContext';

const STATUS_META = {
  NEW_ARRIVAL: {
    label: 'Newly Arrived',
    color: 'var(--wf-new)',
    bg: 'var(--wf-new-bg)',
    border: 'var(--wf-new-border)',
    cardClass: '',
  },
  WAITING: {
    label: 'Waiting Attention',
    color: 'var(--wf-waiting)',
    bg: 'var(--wf-waiting-bg)',
    border: 'var(--wf-waiting-border)',
    cardClass: '',
  },
  PENDING_PAYMENT: {
    label: 'Pending Payment / Action',
    color: 'var(--wf-pending)',
    bg: 'var(--wf-pending-bg)',
    border: 'var(--wf-pending-border)',
    cardClass: 'arrival-card--pending',
  },
  IN_PROGRESS: {
    label: 'Investigation Processing',
    color: 'var(--wf-processing)',
    bg: 'var(--wf-processing-bg)',
    border: 'var(--wf-processing-border)',
    cardClass: 'arrival-card--results',
  },
  RESULTS_READY: {
    label: 'Results Ready',
    color: 'var(--wf-processing)',
    bg: 'var(--wf-processing-bg)',
    border: 'var(--wf-processing-border)',
    cardClass: 'arrival-card--results',
  },
  COMPLETED: {
    label: 'Completed',
    color: 'var(--wf-completed)',
    bg: 'var(--wf-completed-bg)',
    border: 'var(--wf-completed-border)',
    cardClass: '',
  },
  URGENT: {
    label: 'Urgent Attention',
    color: 'var(--wf-urgent)',
    bg: 'var(--wf-urgent-bg)',
    border: 'var(--wf-urgent-border)',
    cardClass: 'arrival-card--urgent',
  },
};

export default function NewPatientArrivalsSection({
  department = 'ALL',
  fallbackRoute = '/',
  onArrivalsChange = null,
  onOpenPrescription = null,
}) {
  const navigate = useNavigate();
  const socketCtx = useSocket();
  const [newArrivals, setNewArrivals] = useState([]);
  const [recentMovements, setRecentMovements] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [ackingId, setAckingId] = useState(null);
  const [liveToast, setLiveToast] = useState(null);

  const loadArrivals = useCallback(async () => {
    if (typeof transferService?.getIncomingArrivals !== 'function') return;
    try {
      const data = await transferService.getIncomingArrivals({ department, limit: 20 });
      const nextNew = [...(data?.newArrivals || [])].sort(
        (a, b) => new Date(b.transferredAt || b.createdAt || 0) - new Date(a.transferredAt || a.createdAt || 0)
      );
      const nextRecent = [...(data?.recentMovements || [])].sort(
        (a, b) => new Date(b.transferredAt || b.createdAt || 0) - new Date(a.transferredAt || a.createdAt || 0)
      );
      setNewArrivals(nextNew);
      setRecentMovements(nextRecent);
      if (onArrivalsChange) {
        onArrivalsChange({
          newArrivals: nextNew,
          recentMovements: nextRecent,
          unacknowledgedCount: data?.unacknowledgedCount ?? nextNew.length,
        });
      }
    } catch {
      // Keep dashboard functional if transfer feed temporarily unavailable
    }
  }, [department, onArrivalsChange]);

  useEffect(() => {
    loadArrivals();
  }, [loadArrivals]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;

    const handleArrived = (payload) => {
      const tr = payload?.transfer;
      if (tr) {
        const info = resolveTransferDisplayInfo(tr);
        const toastDetails = [];
        if (info.isPaymentRequired && info.exactAmount != null && info.exactAmount > 0) {
          toastDetails.push({
            label: 'PAYMENT REQUIRED',
            value: formatExactCurrency(info.exactAmount, info.currency),
          });
        }
        setLiveToast({
          title: info.isPaymentRequired
            ? 'PAYMENT TRANSFER – JUST ARRIVED'
            : 'NEW PATIENT – JUST ARRIVED',
          message: `${tr.patientId?.fullName || 'Patient'} (${tr.patientId?.patientCode || ''}) · ${tr.fromDepartment} → ${tr.toDepartment} · ${tr.reason}`,
          details: toastDetails,
          type: info.isPaymentRequired ? 'warning' : 'info',
          transfer: tr,
        });
      }
      loadArrivals();
    };
    const handleRefresh = () => loadArrivals();

    socket.on('transfer:arrived', handleArrived);
    socket.on('transfer:acknowledged', handleRefresh);
    socket.on('queue:updated', handleRefresh);
    socket.on('connect', handleRefresh);
    return () => {
      socket.off('transfer:arrived', handleArrived);
      socket.off('transfer:acknowledged', handleRefresh);
      socket.off('queue:updated', handleRefresh);
      socket.off('connect', handleRefresh);
    };
  }, [socketCtx?.socket, loadArrivals]);

  const handleAcknowledge = async (transfer, e = null) => {
    if (e) e.stopPropagation();
    if (!transfer?._id || ackingId) return;
    setAckingId(transfer._id);
    try {
      await transferService.acknowledgeTransfer(transfer._id);
      setNewArrivals((prev) => prev.filter((item) => item._id !== transfer._id));
      setRecentMovements((prev) =>
        prev.map((item) =>
          item._id === transfer._id ? { ...item, isNewArrival: false, acknowledgedAt: new Date().toISOString() } : item
        )
      );
      if (liveToast?.transfer?._id === transfer._id) setLiveToast(null);
      loadArrivals();
    } catch {
      // Ignore transient error
    } finally {
      setAckingId(null);
    }
  };

  const handleOpenArrival = async (transfer) => {
    if (transfer?.entityType === 'Prescription' && transfer?.entityId && typeof onOpenPrescription === 'function') {
      onOpenPrescription(String(transfer.entityId), transfer);
      return;
    }
    if (transfer?.isNewArrival && typeof transferService?.acknowledgeTransfer === 'function') {
      transferService.acknowledgeTransfer(transfer._id).catch(() => {});
    }
    navigate(transfer?.targetRoute || fallbackRoute);
  };

  return (
    <>
      <GlassToast
        isOpen={Boolean(liveToast)}
        type={liveToast?.type || 'info'}
        title={liveToast?.title}
        message={liveToast?.message}
        details={liveToast?.details || []}
        onClose={() => setLiveToast(null)}
        action={
          liveToast?.transfer
            ? {
                label: 'Open Record',
                onClick: () => {
                  const target = liveToast.transfer;
                  setLiveToast(null);
                  handleOpenArrival(target);
                },
              }
            : null
        }
      />

      <GlassPanel elevated className="arrival-section" data-testid="new-patient-arrivals-section">
        <div className="cc-section__header" style={{ marginBottom: newArrivals.length > 0 || showHistory ? '0.85rem' : 0 }}>
          <div className="cc-section__title-wrap">
            <div
              className="cc-section__icon"
              style={{
                background: newArrivals.length > 0 ? 'var(--status-warning-bg)' : 'var(--wf-new-bg)',
                color: newArrivals.length > 0 ? 'var(--accent-orange-bright)' : 'var(--wf-new)',
              }}
            >
              <BellRing size={18} className={newArrivals.length > 0 ? 'glass-bell-icon--ringing' : ''} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: '0.96rem', fontWeight: 800, letterSpacing: '0.02em', margin: 0 }}>
                  NEW PATIENT ARRIVALS
                </h3>
                {newArrivals.length > 0 ? (
                  <span className="arrival-new-badge">
                    <span className="arrival-dot" />
                    {newArrivals.length} NEW
                  </span>
                ) : (
                  <span className="glass-sidebar__badge">All Acknowledged</span>
                )}
              </div>
              <p style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.12rem' }}>
                Real-time patient transfers into your department — persisted until acknowledged
              </p>
            </div>
          </div>

          {recentMovements.length > 0 && (
            <GlassButton
              size="sm"
              variant="ghost"
              onClick={() => setShowHistory((v) => !v)}
            >
              {showHistory ? 'Hide Transfer History' : `Recent Movements (${recentMovements.length})`}
            </GlassButton>
          )}
        </div>

        {newArrivals.length > 0 && (
          <div className="arrival-grid">
            {newArrivals.map((item) => {
              const statusKey = item.priority === 'EMERGENCY' ? 'URGENT' : item.workflowStatus || 'NEW_ARRIVAL';
              const tone = STATUS_META[statusKey] || STATUS_META.NEW_ARRIVAL;
              const patient = item.patientId || {};
              const visit = item.visitId || {};
              const assignee = item.toUserId?.displayName || item.toUserId?.username || `${item.toDepartment} Queue`;
              const arrivalTime = item.transferredAt
                ? new Date(item.transferredAt).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '—';

              return (
                <div
                  key={item._id}
                  className={`arrival-card ${tone.cardClass}`.trim()}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleOpenArrival(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenArrival(item);
                    }
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <span className="arrival-new-badge">
                      <Sparkles size={11} />
                      {item.entityType === 'Prescription' ? 'PRESCRIPTION REQUEST' : 'NEW PATIENT – JUST ARRIVED'}
                    </span>
                    <span
                      className="glass-sidebar__badge"
                      style={{
                        background: tone.bg,
                        color: tone.color,
                        borderColor: tone.border,
                        fontWeight: 700,
                      }}
                    >
                      {item.metadata?.prescriptionNumber || tone.label}
                    </span>
                  </div>

                  <div>
                    <div style={{ fontWeight: 800, fontSize: '1.02rem' }}>
                      {patient.fullName || 'Patient'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                      <code>{patient.patientCode || '—'}</code> · Visit <code>{visit.visitNumber || '—'}</code>
                      {visit.tokenNumber ? ` · Token #${visit.tokenNumber}` : ''}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.35rem 0.65rem', fontSize: '0.76rem' }}>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Transfer: </span>
                      <strong>{item.fromDepartment} → {item.toDepartment}</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Arrived: </span>
                      <strong>{arrivalTime}</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Assigned: </span>
                      <strong>{assignee}</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>Status: </span>
                      <strong style={{ color: tone.color }}>{visit.status || item.workflowStatus}</strong>
                    </div>
                  </div>

                  <TransferReasonHighlight
                    transfer={item}
                    compact
                    showRoute={false}
                    showStatus={false}
                    showLockedHint={Boolean(item.isPaymentLocked || (item.workflowStatus === 'PENDING_PAYMENT' && item.authoritativeAmount > 0))}
                  />

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.15rem' }}>
                    <GlassButton
                      size="sm"
                      variant="ghost"
                      loading={ackingId === item._id}
                      leftIcon={<Check size={14} />}
                      onClick={(e) => handleAcknowledge(item, e)}
                    >
                      Acknowledge
                    </GlassButton>
                    <GlassButton
                      size="sm"
                      leftIcon={<ArrowRight size={14} />}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenArrival(item);
                      }}
                    >
                      Open Patient
                    </GlassButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {showHistory && recentMovements.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: newArrivals.length > 0 ? '0.85rem' : 0 }}>
            {recentMovements.slice(0, 8).map((mv) => (
              <div
                key={`hist-${mv._id}`}
                className="glass-surface glass-card--interactive"
                style={{
                  padding: '0.55rem 0.8rem',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.6rem',
                  flexWrap: 'wrap',
                  fontSize: '0.78rem',
                }}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenArrival(mv)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleOpenArrival(mv);
                  }
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <UserCheck size={14} style={{ color: mv.isNewArrival ? 'var(--wf-new)' : 'var(--wf-completed)' }} />
                  <strong>{mv.patientId?.fullName || 'Patient'}</strong>
                  <code>{mv.patientId?.patientCode}</code>
                  <span style={{ color: 'var(--text-muted)' }}>
                    {mv.fromDepartment} → {mv.toDepartment} ·
                  </span>
                  <span
                    style={{
                      fontWeight: 800,
                      color:
                        mv.isPaymentRequired || mv.workflowStatus === 'PENDING_PAYMENT'
                          ? 'var(--transfer-pay-color)'
                          : 'var(--text-primary)',
                    }}
                  >
                    {mv.reason}
                  </span>
                  {mv.isPaymentRequired && mv.authoritativeAmount > 0 && (
                    <span
                      className="transfer-payment-required tabular-nums"
                      style={{ fontSize: '0.74rem' }}
                    >
                      PAYMENT REQUIRED: {formatExactCurrency(mv.authoritativeAmount, mv.currency || 'ETB')}
                    </span>
                  )}
                </div>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-muted)' }}>
                  <Clock size={12} />
                  {new Date(mv.transferredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  <span className="glass-sidebar__badge">
                    {mv.isNewArrival ? 'NEW' : 'Acknowledged'}
                  </span>
                </span>
              </div>
            ))}
          </div>
        )}
      </GlassPanel>
    </>
  );
}
