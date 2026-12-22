import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  FileSearch,
  Clock,
  CheckCircle2,
  Search,
  Eye,
  ExternalLink,
  X,
  FlaskConical,
  ScanLine,
  RefreshCw,
  Bell,
} from 'lucide-react';
import {
  GlassPanel,
  GlassCard,
  GlassInput,
  GlassTable,
  GlassButton,
  GlassNotification,
  GlassDateFilterBar,
} from '../../components/glass';
import {
  buildDateFilterQueryParams,
  parseDateFilterFromSearchParams,
  applyDateFilterToSearchParams,
} from '../../utils/dateFilter';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import LabReportPreviewModal from '../../components/lab/LabReportPreviewModal';
import { opdService } from '../../services/opd.service';
import { useSocket } from '../../context/SocketContext';
import { formatCalendarDate } from '../../utils/visitStatus';

const STAGE_STYLE_MAP = {
  'Awaiting Payment': { color: 'var(--status-danger)', bg: 'var(--status-danger-bg)' },
  'Awaiting Sample Collection': { color: 'var(--status-warning)', bg: 'var(--status-warning-bg)' },
  'Sample Collected': { color: 'var(--accent-primary)', bg: 'var(--accent-soft)' },
  Processing: { color: 'var(--accent-violet)', bg: 'rgba(139, 92, 246, 0.16)' },
  'Pending Results': { color: 'var(--accent-orange-bright)', bg: 'rgba(249, 115, 22, 0.18)' },
  Requested: { color: 'var(--status-info)', bg: 'var(--status-info-bg)' },
};

const formatSampleLabel = (status) => {
  if (status === 'COLLECTED') return 'Collected';
  if (status === 'AWAITING_PAYMENT') return 'Awaiting Payment';
  if (status === 'AWAITING_COLLECTION') return 'Awaiting Collection';
  return 'Not Collected';
};

export default function OpdLabReportsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const socketCtx = useSocket();

  const [tab, setTab] = useState(() =>
    searchParams.get('tab') === 'COMPLETED' ? 'COMPLETED' : 'PENDING'
  );
  const [searchInput, setSearchInput] = useState(() => searchParams.get('q') || '');
  const [debouncedQ, setDebouncedQ] = useState(() => searchParams.get('q') || '');
  const [dateFilter, setDateFilter] = useState(() =>
    parseDateFilterFromSearchParams(searchParams, 'ALL')
  );
  const [page, setPage] = useState(1);

  const [reports, setReports] = useState([]);
  const [counts, setCounts] = useState({ pendingCount: 0, completedCount: 0 });
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [previewRequestId, setPreviewRequestId] = useState(null);

  // Deduplicated top-right real-time toast queue
  const [toasts, setToasts] = useState([]);
  const seenEventKeysRef = useRef(new Set());
  const loadSeqRef = useRef(0);

  const pushToast = useCallback(({ key, title, message, type = 'info' }) => {
    if (key) {
      if (seenEventKeysRef.current.has(key)) return;
      seenEventKeysRef.current.add(key);
      if (seenEventKeysRef.current.size > 120) {
        const first = seenEventKeysRef.current.values().next().value;
        seenEventKeysRef.current.delete(first);
      }
    }
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6500);
  }, []);

  // Debounce free-text search
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(searchInput.trim());
      setPage(1);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Keep URL synced
  useEffect(() => {
    const params = new URLSearchParams();
    if (tab !== 'PENDING') params.set('tab', tab);
    if (debouncedQ) params.set('q', debouncedQ);
    applyDateFilterToSearchParams(params, dateFilter, 'ALL');
    setSearchParams(params, { replace: true });
  }, [tab, debouncedQ, dateFilter, setSearchParams]);

  const loadReports = useCallback(async ({ silent = false } = {}) => {
    const seq = ++loadSeqRef.current;
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await opdService.getLabReports({
        tab,
        q: debouncedQ || undefined,
        ...buildDateFilterQueryParams(dateFilter),
        page,
        limit: 25,
      });
      if (seq !== loadSeqRef.current) return;
      setReports(res?.reports || []);
      setCounts(res?.counts || { pendingCount: 0, completedCount: 0 });
      setMeta(res?.meta || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      if (!silent) {
        setError(err.response?.data?.message || 'Failed to load laboratory reports.');
      }
    } finally {
      if (seq === loadSeqRef.current && !silent) setLoading(false);
    }
  }, [tab, debouncedQ, dateFilter, page]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  // Real-time Socket.IO sync + deduplicated top-right popup notifications
  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;

    const onPaymentConfirmed = (payload = {}) => {
      const cat = String(payload?.serviceCategory || payload?.category || '').toUpperCase();
      if (!cat || cat === 'LABORATORY') {
        const ref = payload?.labRequestNumber || payload?.invoiceNumber || payload?.labRequestId || '';
        pushToast({
          key: `opd-lr-pay:${payload?.invoiceId || ref}:${payload?.status || 'PAID'}`,
          type: 'success',
          title: 'Payment Confirmed',
          message: ref
            ? `Investigation payment confirmed (${ref}). Ready for sample collection.`
            : 'Laboratory payment confirmed. Ready for sample collection.',
        });
        loadReports({ silent: true });
      }
    };

    const onQueueUpdated = (payload = {}) => {
      const action = String(payload?.action || '').toUpperCase();
      if (action === 'SAMPLE_COLLECTED') {
        pushToast({
          key: `opd-lr-smp:${payload?.labRequestId || Date.now()}`,
          type: 'info',
          title: 'Sample Collected',
          message: 'Laboratory sample has been collected and queued for testing.',
        });
        loadReports({ silent: true });
      } else if (action === 'IN_TESTING') {
        loadReports({ silent: true });
      } else if (action === 'LAB_RESULTS_READY') {
        pushToast({
          key: `opd-lr-rdy:${payload?.labRequestId || Date.now()}`,
          type: 'success',
          title: 'Laboratory Report Completed',
          message: 'A finalized diagnostic report is now ready under Completed Reports.',
        });
        loadReports({ silent: true });
      } else if (action === 'LAB_REQUESTED') {
        loadReports({ silent: true });
      }
    };

    const onLabRequestCreated = () => loadReports({ silent: true });
    const onLabResultsReady = (payload = {}) => {
      pushToast({
        key: `opd-lr-rdy:${payload?.labRequestId || payload?.requestNumber || Date.now()}`,
        type: 'success',
        title: 'Laboratory Report Completed',
        message: payload?.requestNumber
          ? `Report ${payload.requestNumber} is finalized and ready to review.`
          : 'A finalized laboratory report is now ready to review.',
      });
      loadReports({ silent: true });
    };

    socket.on('payment:confirmed', onPaymentConfirmed);
    socket.on('queue:updated', onQueueUpdated);
    socket.on('lab:request_created', onLabRequestCreated);
    socket.on('lab:results_ready', onLabResultsReady);
    return () => {
      socket.off('payment:confirmed', onPaymentConfirmed);
      socket.off('queue:updated', onQueueUpdated);
      socket.off('lab:request_created', onLabRequestCreated);
      socket.off('lab:results_ready', onLabResultsReady);
    };
  }, [socketCtx?.socket, loadReports, pushToast]);

  // Reconnect refresh
  useEffect(() => {
    if ((socketCtx?.reconnectCount || 0) > 0) {
      loadReports({ silent: true });
    }
  }, [socketCtx?.reconnectCount, loadReports]);

  // Reliable polling fallback when Socket.IO is disconnected
  useEffect(() => {
    if (socketCtx?.connected) return undefined;
    const timer = window.setInterval(() => {
      loadReports({ silent: true });
    }, 10000);
    return () => window.clearInterval(timer);
  }, [socketCtx?.connected, loadReports]);

  const handleTabChange = (nextTab) => {
    if (nextTab === tab) return;
    setTab(nextTab);
    setPage(1);
  };

  const renderTestsList = (r) => {
    const items = r.items || [];
    if (items.length === 0) return '—';
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem', minWidth: 0 }}>
        {items.map((it) => {
          const isRad = it.departmentTypeSnapshot === 'RADIOLOGY';
          const isPkg = Boolean(it.isPackageSnapshot);
          return (
            <div
              key={it._id || it.testCodeSnapshot}
              style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap', fontSize: '0.82rem' }}
            >
              {isRad ? (
                <ScanLine size={12} style={{ color: 'var(--accent-violet)', flexShrink: 0 }} />
              ) : (
                <FlaskConical size={12} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
              )}
              <span style={{ fontWeight: 600 }}>{it.testNameSnapshotEn}</span>
              {isPkg && (
                <span className="glass-sidebar__badge" style={{ fontSize: '0.62rem', color: 'var(--accent-primary)', fontWeight: 800 }}>
                  PKG
                </span>
              )}
              {it.effectiveSampleType && (
                <span className="glass-sidebar__badge" style={{ fontSize: '0.62rem' }}>
                  {it.effectiveSampleType}
                </span>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const pendingColumns = [
    {
      key: 'requestNumber',
      header: 'Request / Visit ID',
      render: (r) => (
        <div style={{ fontSize: '0.8rem' }}>
          <div><code>{r.requestNumber}</code></div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.73rem' }}>
            {r.visitId?.visitNumber || '—'}
          </div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>
            Req: {formatCalendarDate(r.createdAt)}
          </div>
        </div>
      ),
    },
    {
      key: 'patient',
      header: 'Patient',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{r.patientId?.fullName || '—'}</div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            <code>{r.patientId?.patientCode || '—'}</code>
          </div>
        </div>
      ),
    },
    {
      key: 'tests',
      header: 'Requested Tests',
      render: renderTestsList,
    },
    {
      key: 'paymentStatus',
      header: 'Payment',
      render: (r) => (
        <span
          className="glass-sidebar__badge"
          style={{
            color: r.paymentStatus === 'PAID' ? 'var(--status-success)' : 'var(--status-danger)',
            background: r.paymentStatus === 'PAID' ? 'var(--status-success-bg)' : 'var(--status-danger-bg)',
            fontWeight: 700,
          }}
        >
          {r.paymentStatus}
        </span>
      ),
    },
    {
      key: 'sampleStatus',
      header: 'Sample Collection',
      render: (r) => (
        <span className="glass-sidebar__badge" style={{ fontSize: '0.74rem' }}>
          {formatSampleLabel(r.sampleCollectionStatus)}
        </span>
      ),
    },
    {
      key: 'stage',
      header: 'Processing Stage / Reason',
      render: (r) => {
        const st = STAGE_STYLE_MAP[r.displayStage] || STAGE_STYLE_MAP.Requested;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', maxWidth: '240px' }}>
            <span
              className="glass-sidebar__badge"
              style={{ color: st.color, background: st.bg, fontWeight: 700, alignSelf: 'flex-start' }}
            >
              {r.displayStage}
            </span>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', lineHeight: 1.3 }}>
              {r.pendingReason || r.workflowStatus}
            </span>
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        r.visitId?._id ? (
          <GlassButton
            size="sm"
            variant="secondary"
            leftIcon={<ExternalLink size={13} />}
            onClick={() => navigate(`/opd/consultation/${r.visitId._id}?tab=results`)}
          >
            Open Visit
          </GlassButton>
        ) : '—'
      ),
    },
  ];

  const completedColumns = [
    {
      key: 'requestNumber',
      header: 'Request / Visit ID',
      render: (r) => (
        <div style={{ fontSize: '0.8rem' }}>
          <div><code>{r.requestNumber}</code></div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.73rem' }}>
            {r.visitId?.visitNumber || '—'}
          </div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>
            Done: {formatCalendarDate(r.finalizedAt || r.completedAt || r.updatedAt)}
          </div>
        </div>
      ),
    },
    {
      key: 'patient',
      header: 'Patient',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{r.patientId?.fullName || '—'}</div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            <code>{r.patientId?.patientCode || '—'}</code>
          </div>
        </div>
      ),
    },
    {
      key: 'tests',
      header: 'Requested Tests',
      render: renderTestsList,
    },
    {
      key: 'status',
      header: 'Report Status',
      render: (r) => {
        const isAmended = r.reportStatusLabel === 'AMENDED' || r.hasAmendments;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
            <span
              className="glass-sidebar__badge"
              style={{
                color: isAmended ? 'var(--status-warning)' : 'var(--status-success)',
                background: isAmended ? 'var(--status-warning-bg)' : 'var(--status-success-bg)',
                fontWeight: 700,
                alignSelf: 'flex-start',
              }}
            >
              {isAmended ? 'AMENDED' : 'FINALIZED'}
            </span>
            {r.reportingTech && (
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                By: {r.reportingTech}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'summary',
      header: 'Result Summary',
      render: (r) => (
        <div style={{ fontSize: '0.79rem', maxWidth: '280px', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
          {r.resultSummaryText || 'Finalized report ready for clinical review'}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      render: (r) => (
        <GlassButton
          size="sm"
          variant="primary"
          leftIcon={<Eye size={14} />}
          onClick={() => setPreviewRequestId(r._id)}
        >
          View Report
        </GlassButton>
      ),
    },
  ];

  const isEmpty = !loading && reports.length === 0;

  return (
    <PageContent>
      {/* Top-right deduplicated real-time popup notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          style={{
            position: 'fixed',
            top: '4.5rem',
            right: '1rem',
            zIndex: 95,
            display: 'flex',
            flexDirection: 'column',
            gap: '0.55rem',
            maxWidth: 'min(360px, calc(100vw - 2rem))',
          }}
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              data-testid="opd-lab-toast"
              className="glass-surface-elevated"
              style={{
                padding: '0.72rem 0.9rem',
                borderRadius: '12px',
                border:
                  toast.type === 'success'
                    ? '1px solid rgba(34, 197, 94, 0.55)'
                    : '1px solid rgba(0, 217, 255, 0.5)',
                boxShadow: '0 14px 36px rgba(2, 6, 23, 0.45)',
                display: 'flex',
                gap: '0.6rem',
                alignItems: 'flex-start',
              }}
            >
              <Bell
                size={16}
                style={{
                  color: toast.type === 'success' ? 'var(--status-success)' : 'var(--accent-primary)',
                  flexShrink: 0,
                  marginTop: '0.12rem',
                }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: '0.84rem' }}>{toast.title}</div>
                <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', marginTop: '0.12rem' }}>
                  {toast.message}
                </div>
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== toast.id))}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <PageHeader
        title="Lab Reports"
        subtitle="Track pending laboratory investigation requests and review finalized diagnostic reports"
        icon={<FileSearch size={20} />}
        actions={
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <GlassButton
              size="sm"
              variant="ghost"
              leftIcon={<RefreshCw size={14} />}
              onClick={() => loadReports()}
            >
              Refresh
            </GlassButton>
          </div>
        }
      />

      {error && (
        <GlassNotification
          type="danger"
          message={error}
          action={{ label: 'Retry', onClick: () => loadReports() }}
          onDismiss={() => setError('')}
        />
      )}

      {/* Status Tabs */}
      <div
        role="tablist"
        aria-label="Laboratory report status tabs"
        style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}
      >
        <GlassButton
          type="button"
          role="tab"
          aria-selected={tab === 'PENDING'}
          data-testid="opd-lab-tab-pending"
          variant={tab === 'PENDING' ? 'primary' : 'secondary'}
          leftIcon={<Clock size={15} />}
          onClick={() => handleTabChange('PENDING')}
        >
          Pending Requests ({counts.pendingCount})
        </GlassButton>
        <GlassButton
          type="button"
          role="tab"
          aria-selected={tab === 'COMPLETED'}
          data-testid="opd-lab-tab-completed"
          variant={tab === 'COMPLETED' ? 'primary' : 'secondary'}
          leftIcon={<CheckCircle2 size={15} />}
          onClick={() => handleTabChange('COMPLETED')}
        >
          Completed Reports ({counts.completedCount})
        </GlassButton>
      </div>

      <GlassPanel>
        {/* Date Filter Bar */}
        <div style={{ marginBottom: '0.85rem' }}>
          <GlassDateFilterBar
            compact
            value={dateFilter}
            onChange={(next) => {
              setDateFilter(next);
              setPage(1);
            }}
            defaultPreset="ALL"
            clearPreset="ALL"
            clearLabel="Reset Filter"
            label={
              tab === 'COMPLETED'
                ? 'Report Completion Date Filter'
                : 'Investigation Request Date Filter'
            }
          />
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
            {tab === 'COMPLETED'
              ? 'Filtering finalized reports by Report Completion Date (Africa/Addis_Ababa).'
              : 'Filtering uncompleted requests by Investigation Request Date (Africa/Addis_Ababa).'}
            {!socketCtx?.connected ? ' · Live sync fallback active (auto-refresh every 10s).' : ' · Live Socket.IO sync active.'}
          </div>
        </div>

        {/* Search Input */}
        <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <GlassInput
              aria-label="Search patient name, patient ID, visit ID, or request ID"
              placeholder="Search patient name, Patient ID, Visit ID, Request ID, or test..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              leftIcon={<Search size={15} />}
            />
          </div>
          {searchInput && (
            <GlassButton
              type="button"
              size="sm"
              variant="ghost"
              leftIcon={<X size={14} />}
              onClick={() => {
                setSearchInput('');
                setDebouncedQ('');
                setPage(1);
              }}
            >
              Clear Search
            </GlassButton>
          )}
        </div>

        {/* Desktop / Tablet Table */}
        <div className="opd-lr-desktop-table">
          <GlassTable
            columns={tab === 'COMPLETED' ? completedColumns : pendingColumns}
            rows={reports}
            rowKey="_id"
            emptyMessage={
              loading
                ? 'Loading laboratory records...'
                : tab === 'COMPLETED'
                  ? 'No completed laboratory reports match the selected date filter and search.'
                  : 'No pending laboratory requests match the selected date filter and search.'
            }
          />
        </div>

        {/* Compact Mobile Cards (<= 767px) */}
        <div className="opd-lr-mobile-cards" data-testid="opd-lab-mobile-cards">
          {loading ? (
            <GlassCard style={{ padding: '0.75rem' }}>
              <ClinicLoadingAnimation variant="modal" label="Loading laboratory records" />
            </GlassCard>
          ) : isEmpty ? (
            <GlassCard style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1rem' }}>
              {tab === 'COMPLETED'
                ? 'No completed laboratory reports match the selected date filter and search.'
                : 'No pending laboratory requests match the selected date filter and search.'}
            </GlassCard>
          ) : (
            reports.map((r) => {
              const st = STAGE_STYLE_MAP[r.displayStage] || STAGE_STYLE_MAP.Requested;
              const isAmended = r.reportStatusLabel === 'AMENDED' || r.hasAmendments;
              return (
                <GlassCard
                  key={r._id}
                  style={{ padding: '0.8rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>{r.patientId?.fullName || '—'}</div>
                      <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                        <code>{r.patientId?.patientCode || '—'}</code> · <code>{r.visitId?.visitNumber || '—'}</code>
                      </div>
                    </div>
                    <span
                      className="glass-sidebar__badge"
                      style={
                        tab === 'COMPLETED'
                          ? {
                              color: isAmended ? 'var(--status-warning)' : 'var(--status-success)',
                              background: isAmended ? 'var(--status-warning-bg)' : 'var(--status-success-bg)',
                              fontWeight: 700,
                            }
                          : { color: st.color, background: st.bg, fontWeight: 700 }
                      }
                    >
                      {tab === 'COMPLETED' ? (isAmended ? 'AMENDED' : 'FINALIZED') : r.displayStage}
                    </span>
                  </div>

                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    Request: <code>{r.requestNumber}</code> ·{' '}
                    {tab === 'COMPLETED'
                      ? `Completed: ${formatCalendarDate(r.finalizedAt || r.completedAt || r.updatedAt)}`
                      : `Requested: ${formatCalendarDate(r.createdAt)}`}
                  </div>

                  {renderTestsList(r)}

                  {tab === 'PENDING' ? (
                    <>
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', fontSize: '0.72rem' }}>
                        <span
                          className="glass-sidebar__badge"
                          style={{
                            color: r.paymentStatus === 'PAID' ? 'var(--status-success)' : 'var(--status-danger)',
                          }}
                        >
                          Pay: {r.paymentStatus}
                        </span>
                        <span className="glass-sidebar__badge">
                          Sample: {formatSampleLabel(r.sampleCollectionStatus)}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {r.pendingReason || r.workflowStatus}
                      </div>
                      {r.visitId?._id && (
                        <GlassButton
                          size="sm"
                          variant="secondary"
                          leftIcon={<ExternalLink size={13} />}
                          onClick={() => navigate(`/opd/consultation/${r.visitId._id}?tab=results`)}
                        >
                          Open Visit
                        </GlassButton>
                      )}
                    </>
                  ) : (
                    <>
                      {r.resultSummaryText && (
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                          {r.resultSummaryText}
                        </div>
                      )}
                      <GlassButton
                        size="sm"
                        variant="primary"
                        leftIcon={<Eye size={14} />}
                        onClick={() => setPreviewRequestId(r._id)}
                      >
                        View Report
                      </GlassButton>
                    </>
                  )}
                </GlassCard>
              );
            })
          )}
        </div>

        {/* Pagination */}
        {meta.totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.9rem', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Page {meta.page} of {meta.totalPages} ({meta.total} total)
            </span>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <GlassButton
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </GlassButton>
              <GlassButton
                size="sm"
                variant="secondary"
                disabled={page >= meta.totalPages}
                onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
              >
                Next
              </GlassButton>
            </div>
          </div>
        )}
      </GlassPanel>

      <LabReportPreviewModal
        isOpen={Boolean(previewRequestId)}
        requestId={previewRequestId}
        onClose={() => setPreviewRequestId(null)}
      />
    </PageContent>
  );
}
