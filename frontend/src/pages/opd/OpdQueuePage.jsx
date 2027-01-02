import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, ArrowRight, LayoutList, Table2 } from 'lucide-react';
import {
  GlassPanel,
  GlassInput,
  GlassSelect,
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
import LiveQueueBoard from '../../components/dashboard/LiveQueueBoard';
import { opdService } from '../../services/opd.service';
import { transferService } from '../../services/transfer.service';
import { getVisitStatusMeta } from '../../utils/visitStatus';
import { useSocket } from '../../context/SocketContext';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import PatientHistoryModal from '../../components/common/PatientHistoryModal';

export default function OpdQueuePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const socketCtx = useSocket();
  const [searchParams, setSearchParams] = useSearchParams();

  const [visits, setVisits] = useState([]);
  const [newArrivalVisitIds, setNewArrivalVisitIds] = useState([]);
  const [viewMode, setViewMode] = useState('board');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [status, setStatus] = useState(() => searchParams.get('status') || 'ALL');
  const [assignedScope, setAssignedScope] = useState(() => searchParams.get('assignedScope') || 'ALL');
  const [dateFilter, setDateFilter] = useState(() =>
    parseDateFilterFromSearchParams(searchParams, 'TODAY')
  );
  const loadSeqRef = useRef(0);
  const [historyPatientId, setHistoryPatientId] = useState(null);

  useEffect(() => {
    const nextStatus = searchParams.get('status');
    const nextQ = searchParams.get('q');
    if (nextStatus) setStatus(nextStatus);
    if (nextQ !== null) setQ(nextQ);
  }, [searchParams]);

  const handleDateFilterChange = (nextFilter) => {
    setDateFilter(nextFilter);
    const params = new URLSearchParams(searchParams);
    ['preset', 'datePreset', 'date', 'singleDate', 'startDate', 'endDate', 'dateRanges'].forEach((k) =>
      params.delete(k)
    );
    applyDateFilterToSearchParams(params, nextFilter, 'TODAY');
    setSearchParams(params, { replace: true });
  };

  const loadQueue = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const [list, arrivals] = await Promise.all([
        opdService.getQueue({
          q: q.trim() || undefined,
          status,
          assignedScope,
          ...buildDateFilterQueryParams(dateFilter),
        }),
        typeof transferService?.getIncomingArrivals === 'function'
          ? transferService.getIncomingArrivals({ department: 'OPD', limit: 30 }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (seq !== loadSeqRef.current) return;
      setVisits(list || []);
      setNewArrivalVisitIds(
        (arrivals?.newArrivals || [])
          .map((tItem) => tItem.visitId?._id || tItem.visitId)
          .filter(Boolean)
      );
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err.response?.data?.message || 'Failed to load OPD queue.');
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [q, status, assignedScope, dateFilter]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadQueue();
    socket.on('queue:updated', refresh);
    socket.on('payment:confirmed', refresh);
    socket.on('pharmacy:prescription_created', refresh);
    socket.on('pharmacy:prescription_paid', refresh);
    socket.on('pharmacy:prescription_dispensed', refresh);
    return () => {
      socket.off('queue:updated', refresh);
      socket.off('payment:confirmed', refresh);
      socket.off('pharmacy:prescription_created', refresh);
      socket.off('pharmacy:prescription_paid', refresh);
      socket.off('pharmacy:prescription_dispensed', refresh);
    };
  }, [socketCtx?.socket, loadQueue]);

  const handleOpen = async (visit) => {
    try {
      if (['OPD_WAITING', 'LAB_RESULTS_READY'].includes(visit.status)) {
        await opdService.acceptVisit(visit._id);
      }
      navigate(`/opd/consultation/${visit._id}`);
    } catch (err) {
      setError(err.response?.data?.message || 'Cannot open visit.');
    }
  };

  const columns = [
    {
      key: 'tokenNumber',
      header: t('queue.token'),
      render: (r) => <span className="glass-sidebar__badge">#{r.tokenNumber}</span>,
    },
    {
      key: 'patientCode',
      header: t('patients.patientId'),
      render: (r) => <code>{r.patientId?.patientCode || '—'}</code>,
    },
    {
      key: 'fullName',
      header: t('patients.fullName'),
      render: (r) => r.patientId?.fullName || '—',
    },
    { key: 'visitNumber', header: t('queue.visitNumber') },
    {
      key: 'createdAt',
      header: t('queue.regTime'),
      render: (r) => new Date(r.createdAt).toLocaleTimeString(),
    },
    {
      key: 'waitingMinutes',
      header: t('queue.waitingDuration'),
      render: (r) => t('queue.minutes', { count: r.waitingMinutes ?? 0 }),
    },
    {
      key: 'queueStatus',
      header: 'Queue',
      render: (r) => {
        const qs = r.queueStatus || (r.status === 'EXPIRED' ? 'EXPIRED' : r.status === 'COMPLETED' ? 'COMPLETED' : 'ACTIVE');
        const style =
          qs === 'EXPIRED'
            ? { background: 'rgba(148,163,184,0.18)', color: '#cbd5e1' }
            : qs === 'COMPLETED'
              ? { background: 'var(--wf-completed-bg)', color: 'var(--wf-completed)' }
              : { background: 'rgba(16,185,129,0.16)', color: '#34d399' };
        return (
          <span className="glass-sidebar__badge" style={style}>
            {qs}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (r) => {
        const meta = getVisitStatusMeta(r.status, { short: true });
        return (
          <span className="glass-sidebar__badge" style={{ background: meta.bg, color: meta.color }}>
            {meta.label}
          </span>
        );
      },
    },
    {
      key: 'action',
      header: t('common.actions'),
      render: (r) => (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <GlassButton
            size="sm"
            variant={r.status === 'OPD_WAITING' ? 'primary' : 'secondary'}
            leftIcon={<ArrowRight size={14} />}
            onClick={() => handleOpen(r)}
          >
            {r.status === 'OPD_WAITING' ? t('opd.acceptAndExamine') : t('opd.openConsultation')}
          </GlassButton>
          {r.patientId?._id && (
            <GlassButton
              size="sm"
              variant="ghost"
              onClick={() => setHistoryPatientId(r.patientId._id)}
            >
              View History
            </GlassButton>
          )}
        </div>
      ),
    },
  ];

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.OPD_DOCTOR'), t('nav.opdQueue')]}
        title={t('nav.opdQueue')}
        description="Live outpatient waiting and active consultation queue ordered by registration token."
      />

      {error && (
        <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />
      )}

      <GlassPanel>
        <div style={{ marginBottom: '0.85rem' }}>
          <GlassDateFilterBar
            compact
            value={dateFilter}
            onChange={handleDateFilterChange}
            defaultPreset="TODAY"
            clearPreset="ALL"
            label="Encounter Date Filter"
          />
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '0.85rem',
            marginBottom: '1rem',
          }}
        >
          <GlassInput
            placeholder={t('patients.searchPlaceholder')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            leftIcon={<Search size={16} />}
          />
          <GlassSelect
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            options={[
              { value: 'ALL', label: `${t('common.status')}: ${t('common.all')}` },
              { value: 'OPD_WAITING', label: 'Waiting for OPD' },
              { value: 'IN_CONSULTATION', label: 'Under Consultation' },
              { value: 'LAB_PAYMENT_PENDING', label: 'Awaiting Lab Payment' },
              { value: 'LAB_RESULTS_READY', label: 'Lab Results Ready' },
              { value: 'PHARMACY_PAYMENT_PENDING', label: 'Prescription Sent · Awaiting Pharmacy Payment' },
              { value: 'PHARMACY_PAYMENT_CONFIRMED', label: 'Pharmacy Payment Confirmed' },
              { value: 'DISPENSING', label: 'Dispensed' },
              { value: 'COMPLETED', label: 'Visit Completed' },
              { value: 'EXPIRED', label: 'Expired (Previous Day)' },
            ]}
          />
          <GlassSelect
            aria-label="Filter by doctor scope"
            value={assignedScope}
            onChange={(e) => setAssignedScope(e.target.value)}
            options={[
              { value: 'ALL', label: 'Scope: All Clinic OPD Visits' },
              { value: 'MINE', label: 'Scope: My Assigned & Unassigned' },
            ]}
          />
          <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', justifyContent: 'flex-end' }}>
            <GlassButton
              size="sm"
              variant={viewMode === 'board' ? 'primary' : 'ghost'}
              leftIcon={<LayoutList size={14} />}
              onClick={() => setViewMode('board')}
            >
              Sectioned Queue
            </GlassButton>
            <GlassButton
              size="sm"
              variant={viewMode === 'table' ? 'primary' : 'ghost'}
              leftIcon={<Table2 size={14} />}
              onClick={() => setViewMode('table')}
            >
              Table View
            </GlassButton>
          </div>
        </div>

        {viewMode === 'board' ? (
          <LiveQueueBoard
            visits={visits}
            newArrivalVisitIds={newArrivalVisitIds}
            onSelectVisit={handleOpen}
            actionLabelBuilder={(r) =>
              r.status === 'OPD_WAITING' ? t('opd.acceptAndExamine') : t('opd.openConsultation')
            }
            emptyMessage={loading ? t('common.loading') : t('queue.noVisits')}
          />
        ) : (
          <GlassTable
            columns={columns}
            rows={visits}
            rowKey="_id"
            emptyMessage={loading ? t('common.loading') : t('queue.noVisits')}
          />
        )}
      </GlassPanel>

      <PatientHistoryModal
        isOpen={Boolean(historyPatientId)}
        patientId={historyPatientId}
        onClose={() => setHistoryPatientId(null)}
      />
    </PageContent>
  );
}
