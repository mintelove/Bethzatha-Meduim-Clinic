import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ClipboardCheck,
  Search,
  Lock,
  ArrowRight,
  AlertTriangle,
  ScanLine,
  FlaskConical,
  FileCheck2,
} from 'lucide-react';
import {
  GlassPanel,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassButton,
  GlassNotification,
  GlassCard,
  GlassDateFilterBar,
} from '../../components/glass';
import {
  buildDateFilterQueryParams,
  parseDateFilterFromSearchParams,
  applyDateFilterToSearchParams,
} from '../../utils/dateFilter';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import PatientHistoryModal from '../../components/common/PatientHistoryModal';
import { labService } from '../../services/lab.service';
import { useSocket } from '../../context/SocketContext';
import { useTransferSuccess } from '../../context/TransferSuccessContext';
import { formatCalendarDate } from '../../utils/visitStatus';

export default function LabRequestsQueuePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const socketCtx = useSocket();
  const { showTransferSuccess } = useTransferSuccess();

  const [requests, setRequests] = useState([]);
  const [filterOptions, setFilterOptions] = useState({ doctors: [], tests: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [returningId, setReturningId] = useState(null);
  const [historyPatientId, setHistoryPatientId] = useState(null);

  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [dateFilter, setDateFilter] = useState(() =>
    parseDateFilterFromSearchParams(searchParams, 'ALL')
  );
  const loadSeqRef = useRef(0);
  const [departmentType, setDepartmentType] = useState(() => searchParams.get('departmentType') || 'ALL');
  const [paymentStatus, setPaymentStatus] = useState(() => searchParams.get('paymentStatus') || 'ALL');
  const [workflowStatus, setWorkflowStatus] = useState(() => searchParams.get('workflowStatus') || 'ALL');
  const [testTypeId, setTestTypeId] = useState(() => searchParams.get('testTypeId') || '');
  const [doctorId, setDoctorId] = useState(() => searchParams.get('doctorId') || '');

  useEffect(() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    applyDateFilterToSearchParams(params, dateFilter, 'ALL');
    if (departmentType !== 'ALL') params.set('departmentType', departmentType);
    if (paymentStatus !== 'ALL') params.set('paymentStatus', paymentStatus);
    if (workflowStatus !== 'ALL') params.set('workflowStatus', workflowStatus);
    if (testTypeId) params.set('testTypeId', testTypeId);
    if (doctorId) params.set('doctorId', doctorId);
    setSearchParams(params, { replace: true });
  }, [q, dateFilter, departmentType, paymentStatus, workflowStatus, testTypeId, doctorId, setSearchParams]);

  const loadRequests = useCallback(async ({ silent = false } = {}) => {
    const seq = ++loadSeqRef.current;
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await labService.listRequests({
        scope: 'ACTIVE',
        q: q.trim() || undefined,
        ...buildDateFilterQueryParams(dateFilter),
        departmentType,
        paymentStatus,
        workflowStatus,
        testTypeId: testTypeId || undefined,
        doctorId: doctorId || undefined,
        limit: 50,
      });
      if (seq !== loadSeqRef.current) return;
      setRequests(res.requests || []);
      setFilterOptions(res.filterOptions || { doctors: [], tests: [] });
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      if (!silent) {
        setError(err.response?.data?.message || 'Failed to load active investigation requests.');
      }
    } finally {
      if (seq === loadSeqRef.current && !silent) setLoading(false);
    }
  }, [q, dateFilter, departmentType, paymentStatus, workflowStatus, testTypeId, doctorId]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const silentRefresh = () => loadRequests({ silent: true });
    const handlePaymentConfirmed = (payload = {}) => {
      const status = String(payload?.status || payload?.paymentStatus || '').toUpperCase();
      if (status === 'PAID' && (payload?.labRequestId || payload?.invoiceId)) {
        setRequests((prev) =>
          prev.map((row) => {
            const rowInvoiceId = row?.invoiceId?._id || row?.invoiceId;
            const matches =
              (payload.labRequestId && String(row._id) === String(payload.labRequestId)) ||
              (payload.invoiceId && rowInvoiceId && String(rowInvoiceId) === String(payload.invoiceId));
            if (!matches) return row;
            return {
              ...row,
              paymentStatus: 'PAID',
              workflowStatus: ['REQUESTED', 'AWAITING_PAYMENT'].includes(row.workflowStatus)
                ? 'PAYMENT_CONFIRMED'
                : row.workflowStatus,
              invoiceId:
                row.invoiceId && typeof row.invoiceId === 'object'
                  ? { ...row.invoiceId, status: 'PAID', balanceAmount: 0 }
                  : row.invoiceId,
            };
          })
        );
      }
      loadRequests({ silent: true });
    };
    socket.on('lab:request_created', silentRefresh);
    socket.on('payment:confirmed', handlePaymentConfirmed);
    socket.on('queue:updated', silentRefresh);
    return () => {
      socket.off('lab:request_created', silentRefresh);
      socket.off('payment:confirmed', handlePaymentConfirmed);
      socket.off('queue:updated', silentRefresh);
    };
  }, [socketCtx?.socket, loadRequests]);

  useEffect(() => {
    if ((socketCtx?.reconnectCount || 0) > 0) {
      loadRequests({ silent: true });
    }
  }, [socketCtx?.reconnectCount, loadRequests]);

  useEffect(() => {
    if (socketCtx?.connected) return undefined;
    const timer = window.setInterval(() => {
      loadRequests({ silent: true });
    }, 8000);
    return () => window.clearInterval(timer);
  }, [socketCtx?.connected, loadRequests]);

  const handleReturnForPayment = async (req) => {
    if (returningId) return;
    setReturningId(req._id);
    setFeedback(null);
    try {
      const res = await labService.returnForPayment(req._id, {
        reason: `Unpaid investigation request ${req.requestNumber}`,
      });
      setFeedback({
        type: 'warning',
        message: `Reception notified for ${req.requestNumber}: ${res.notification?.titleEn || 'Payment alert sent.'}`,
      });
      showTransferSuccess({
        title: 'PATIENT TRANSFERRED SUCCESSFULLY!',
        description: 'Successfully transferred pending payment alert to Reception Cashier.',
        meta: [
          { label: 'Request', value: req.requestNumber },
          ...(req.patientId?.fullName ? [{ label: 'Patient', value: req.patientId.fullName }] : []),
        ],
        dedupeKey: `queue-ret-pay:${req._id}`,
      });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to notify Reception for payment.',
      });
    } finally {
      setReturningId(null);
    }
  };

  const unpaidCount = requests.filter((r) => r.paymentStatus !== 'PAID').length;
  const paidReadyCount = requests.filter((r) => r.paymentStatus === 'PAID').length;
  const radiologyCount = requests.filter((r) => r.hasRadiologyItems).length;

  const columns = [
    {
      key: 'requestNumber',
      header: 'Request # & Date',
      render: (r) => (
        <div>
          <code>{r.requestNumber}</code>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            {formatCalendarDate(r.createdAt)}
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
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {r.patientId?.patientCode} · {r.visitId?.visitNumber || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'department',
      header: 'Modality',
      render: (r) => (
        <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
          {(r.departmentTypes || ['LABORATORY']).map((dept) => (
            <span
              key={dept}
              className="glass-sidebar__badge"
              style={{
                color: dept === 'RADIOLOGY' ? 'var(--accent-violet)' : 'var(--accent-primary)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.2rem',
              }}
            >
              {dept === 'RADIOLOGY' ? <ScanLine size={11} /> : <FlaskConical size={11} />}
              {dept}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'tests',
      header: 'Requested Tests / Imaging',
      render: (r) => (r.items || []).map((i) => i.testNameSnapshotEn).join(', '),
    },
    {
      key: 'doctor',
      header: 'Ordering Doctor',
      render: (r) => r.orderedByDoctorId?.displayName || r.orderedByDoctorId?.username || '—',
    },
    {
      key: 'paymentStatus',
      header: 'Payment Gate',
      render: (r) => (
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {r.invoiceId?.invoiceNumber || '—'}
          </div>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              fontSize: '0.75rem',
              fontWeight: 700,
              color: r.paymentStatus === 'PAID' ? 'var(--status-success)' : 'var(--status-danger)',
            }}
          >
            {r.paymentStatus !== 'PAID' && <Lock size={11} />}
            {r.paymentStatus}
          </span>
        </div>
      ),
    },
    {
      key: 'workflowStatus',
      header: 'Stage',
      render: (r) => <span className="glass-sidebar__badge">{r.workflowStatus}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <GlassButton
            size="sm"
            variant={r.paymentStatus === 'PAID' ? 'primary' : 'secondary'}
            leftIcon={<ArrowRight size={14} />}
            onClick={() => navigate(`/lab/requests/${r._id}`)}
          >
            Open Workspace
          </GlassButton>
          {r.paymentStatus !== 'PAID' && (
            <GlassButton
              size="sm"
              variant="ghost"
              loading={returningId === r._id}
              leftIcon={<AlertTriangle size={13} />}
              onClick={() => handleReturnForPayment(r)}
            >
              Return for Payment
            </GlassButton>
          )}
          {r.patientId?._id && (
            <GlassButton size="sm" variant="ghost" onClick={() => setHistoryPatientId(r.patientId._id)}>
              History
            </GlassButton>
          )}
        </div>
      ),
    },
  ];

  return (
    <PageContent>
      <PageHeader
        title="Active Test Requests Queue"
        subtitle="Pending Laboratory & Radiology orders separated from completed historical reports"
        icon={<ClipboardCheck size={20} />}
        actions={
          <GlassButton
            size="sm"
            variant="secondary"
            leftIcon={<FileCheck2 size={14} />}
            onClick={() => navigate('/lab/reports')}
          >
            Previous Lab Results
          </GlassButton>
        }
      />

      {error && (
        <GlassNotification
          type="danger"
          message={error}
          action={{ label: 'Retry', onClick: loadRequests }}
          onDismiss={() => setError('')}
        />
      )}

      {feedback && (
        <GlassNotification
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.75rem' }}>
        <GlassCard padding="0.85rem">
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Active Requests</div>
          <div style={{ fontSize: '1.4rem', fontWeight: 800 }}>{requests.length}</div>
        </GlassCard>
        <GlassCard padding="0.85rem">
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Unpaid / Locked</div>
          <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--status-danger)' }}>
            {unpaidCount}
          </div>
        </GlassCard>
        <GlassCard padding="0.85rem">
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Paid & Unlocked</div>
          <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--status-success)' }}>
            {paidReadyCount}
          </div>
        </GlassCard>
        <GlassCard padding="0.85rem">
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Includes Radiology</div>
          <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--accent-violet)' }}>
            {radiologyCount}
          </div>
        </GlassCard>
      </div>

      <GlassPanel>
        <div style={{ marginBottom: '0.85rem' }}>
          <GlassDateFilterBar
            compact
            value={dateFilter}
            onChange={setDateFilter}
            defaultPreset="ALL"
            clearPreset="ALL"
            label="Request Date Filter"
          />
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
            gap: '0.75rem',
            marginBottom: '1rem',
          }}
        >
          <GlassInput
            placeholder="Search patient name, ID, request #..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            leftIcon={<Search size={16} />}
          />
          <GlassSelect
            aria-label="Filter by department"
            value={departmentType}
            onChange={(e) => setDepartmentType(e.target.value)}
            options={[
              { value: 'ALL', label: 'Modality: All' },
              { value: 'LABORATORY', label: 'Laboratory Only' },
              { value: 'RADIOLOGY', label: 'Radiology Only' },
            ]}
          />
          <GlassSelect
            aria-label="Filter by payment status"
            value={paymentStatus}
            onChange={(e) => setPaymentStatus(e.target.value)}
            options={[
              { value: 'ALL', label: 'Payment: All' },
              { value: 'PAID', label: 'PAID (Unlocked)' },
              { value: 'UNPAID', label: 'UNPAID (Locked)' },
            ]}
          />
          <GlassSelect
            aria-label="Filter by workflow stage"
            value={workflowStatus}
            onChange={(e) => setWorkflowStatus(e.target.value)}
            options={[
              { value: 'ALL', label: 'Stage: All Active' },
              { value: 'REQUESTED', label: 'REQUESTED' },
              { value: 'PAYMENT_CONFIRMED', label: 'PAYMENT_CONFIRMED' },
              { value: 'SAMPLE_COLLECTED', label: 'SAMPLE_COLLECTED' },
              { value: 'IN_TESTING', label: 'IN_TESTING' },
            ]}
          />
          <GlassSelect
            aria-label="Filter by test type"
            value={testTypeId}
            onChange={(e) => setTestTypeId(e.target.value)}
            options={[
              { value: '', label: 'Test: All' },
              ...(filterOptions.tests || []).map((t) => ({ value: t._id, label: t.nameEn })),
            ]}
          />
          <GlassSelect
            aria-label="Filter by doctor"
            value={doctorId}
            onChange={(e) => setDoctorId(e.target.value)}
            options={[
              { value: '', label: 'Doctor: All' },
              ...(filterOptions.doctors || []).map((d) => ({
                value: d._id,
                label: d.displayName || d.username,
              })),
            ]}
          />
        </div>

        <GlassTable
          columns={columns}
          rows={requests}
          rowKey="_id"
          emptyMessage={loading ? 'Loading active investigation requests...' : 'No active investigation requests match your filters.'}
        />
      </GlassPanel>

      <PatientHistoryModal
        isOpen={Boolean(historyPatientId)}
        patientId={historyPatientId}
        onClose={() => setHistoryPatientId(null)}
      />
    </PageContent>
  );
}
