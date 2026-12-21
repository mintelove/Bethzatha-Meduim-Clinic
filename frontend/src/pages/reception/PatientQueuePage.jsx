import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, XCircle, CreditCard, LayoutList, Table2 } from 'lucide-react';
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
import { receptionService } from '../../services/reception.service';
import { transferService } from '../../services/transfer.service';
import { useSocket } from '../../context/SocketContext';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import PatientHistoryModal from '../../components/common/PatientHistoryModal';

const QUEUE_STAGE_LABELS = {
  AWAITING_REGISTRATION_PAYMENT: 'Awaiting Reg Payment',
  OPD_WAITING: 'Waiting',
  IN_CONSULTATION: 'With Doctor',
  LAB_PAYMENT_PENDING: 'Awaiting Payment',
  PHARMACY_PAYMENT_PENDING: 'Awaiting Payment',
  LAB_PAYMENT_CONFIRMED: 'In Lab',
  SAMPLE_COLLECTION: 'In Lab',
  IN_TESTING: 'Testing',
  LAB_RESULTS_READY: 'Results Ready',
  PHARMACY_PAYMENT_CONFIRMED: 'Pharmacy Ready',
  DISPENSING: 'Dispensing',
  COMPLETED: 'Completed',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
};

export default function PatientQueuePage() {
  const { t } = useTranslation();
  const socketCtx = useSocket();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [visits, setVisits] = useState([]);
  const [newArrivalVisitIds, setNewArrivalVisitIds] = useState([]);
  const [viewMode, setViewMode] = useState('board');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);

  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [status, setStatus] = useState(() => searchParams.get('status') || 'ALL');
  const [dateFilter, setDateFilter] = useState(() =>
    parseDateFilterFromSearchParams(searchParams, 'TODAY')
  );
  const loadSeqRef = useRef(0);
  const [sortBy, setSortBy] = useState('tokenNumber');
  const [sortDir, setSortDir] = useState('asc');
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
      const [data, arrivals] = await Promise.all([
        receptionService.listQueue({
          q: q.trim() || undefined,
          status,
          sortBy,
          sortDir,
          limit: 50,
          ...buildDateFilterQueryParams(dateFilter),
        }),
        typeof transferService?.getIncomingArrivals === 'function'
          ? transferService.getIncomingArrivals({ department: 'RECEPTION', limit: 30 }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (seq !== loadSeqRef.current) return;
      setVisits(data.visits || []);
      setNewArrivalVisitIds(
        (arrivals?.newArrivals || [])
          .map((tItem) => tItem.visitId?._id || tItem.visitId)
          .filter(Boolean)
      );
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load queue.',
      });
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [q, status, sortBy, sortDir, dateFilter]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadQueue();
    socket.on('queue:updated', refresh);
    return () => socket.off('queue:updated', refresh);
  }, [socketCtx?.socket, loadQueue]);

  const handleCancel = async (visit) => {
    try {
      await receptionService.updateVisitStatus(visit._id, {
        status: 'CANCELLED',
        note: 'Cancelled at Reception',
      });
      setFeedback({ type: 'success', message: `Visit ${visit.visitNumber} cancelled.` });
      loadQueue();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Cannot cancel visit.',
      });
    }
  };

  const columns = [
    {
      key: 'tokenNumber',
      header: t('queue.token'),
      render: (row) => (
        <span className="glass-sidebar__badge" style={{ fontWeight: 800 }}>
          #{row.tokenNumber}
        </span>
      ),
    },
    {
      key: 'patientCode',
      header: t('patients.patientId'),
      render: (row) => <code>{row.patientId?.patientCode || '—'}</code>,
    },
    {
      key: 'patientName',
      header: t('patients.fullName'),
      render: (row) => row.patientId?.fullName || '—',
    },
    {
      key: 'createdAt',
      header: t('queue.regTime'),
      render: (row) => new Date(row.createdAt).toLocaleTimeString(),
    },
    {
      key: 'waitingMinutes',
      header: t('queue.waitingDuration'),
      render: (row) => t('queue.minutes', { count: row.waitingMinutes ?? 0 }),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (row) => (
        <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="glass-sidebar__badge" style={{ fontWeight: 700 }}>
            {QUEUE_STAGE_LABELS[row.status] || row.status}
          </span>
          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>({row.status})</span>
        </div>
      ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      render: (row) => (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {row.status === 'AWAITING_REGISTRATION_PAYMENT' ? (
            <GlassButton
              size="sm"
              leftIcon={<CreditCard size={14} />}
              onClick={() => navigate(`/reception/cashier?status=UNPAID&q=${encodeURIComponent(row.patientId?.patientCode || '')}`)}
            >
              Collect Reg Fee
            </GlassButton>
          ) : row.status === 'OPD_WAITING' ? (
            <GlassButton
              size="sm"
              variant="danger"
              leftIcon={<XCircle size={14} />}
              onClick={() => handleCancel(row)}
            >
              {t('queue.cancelVisit')}
            </GlassButton>
          ) : null}
          {row.patientId?._id && (
            <GlassButton
              size="sm"
              variant="secondary"
              onClick={() => setHistoryPatientId(row.patientId._id)}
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
        breadcrumb={[t('roles.RECEPTIONIST'), t('nav.queue')]}
        title={t('queue.title')}
        description={t('queue.subtitle')}
      />

      {feedback && (
        <GlassNotification
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <GlassPanel>
        <div style={{ marginBottom: '0.85rem' }}>
          <GlassDateFilterBar
            compact
            value={dateFilter}
            onChange={handleDateFilterChange}
            defaultPreset="TODAY"
            clearPreset="ALL"
            label="Visit Date Filter"
          />
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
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
              { value: 'AWAITING_REGISTRATION_PAYMENT', label: 'AWAITING_REGISTRATION_PAYMENT' },
              { value: 'OPD_WAITING', label: 'OPD_WAITING' },
              { value: 'IN_CONSULTATION', label: 'IN_CONSULTATION' },
              { value: 'LAB_PAYMENT_PENDING', label: 'LAB_PAYMENT_PENDING' },
              { value: 'COMPLETED', label: 'COMPLETED' },
              { value: 'EXPIRED', label: 'EXPIRED (Previous Day)' },
              { value: 'CANCELLED', label: 'CANCELLED' },
            ]}
          />
          <GlassSelect
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [sb, sd] = e.target.value.split(':');
              setSortBy(sb);
              setSortDir(sd);
            }}
            options={[
              { value: 'tokenNumber:asc', label: 'Token # (Asc)' },
              { value: 'tokenNumber:desc', label: 'Token # (Desc)' },
              { value: 'createdAt:asc', label: 'Longest Waiting First' },
              { value: 'createdAt:desc', label: 'Newest First' },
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
            onSelectVisit={(row) => {
              if (row.status === 'AWAITING_REGISTRATION_PAYMENT' || row.status === 'LAB_PAYMENT_PENDING' || row.status === 'PHARMACY_PAYMENT_PENDING') {
                navigate(`/reception/cashier?status=UNPAID&q=${encodeURIComponent(row.patientId?.patientCode || '')}`);
              } else if (row.patientId?._id) {
                navigate(`/reception/patients?selected=${row.patientId._id}`);
              }
            }}
            actionLabelBuilder={(row) =>
              row.status === 'AWAITING_REGISTRATION_PAYMENT' || row.status === 'LAB_PAYMENT_PENDING' || row.status === 'PHARMACY_PAYMENT_PENDING'
                ? 'Collect Payment'
                : 'Open Patient'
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
