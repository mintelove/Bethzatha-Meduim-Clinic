import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ClipboardPlus,
  CreditCard,
  ShieldCheck,
  TestTube2,
  FlaskConical,
  Microscope,
  Hourglass,
  FileCheck2,
  Search,
  ArrowRight,
  Lock,
} from 'lucide-react';
import {
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassButton,
  GlassNotification,
  GlassStatCard,
  GlassDateFilterBar,
} from '../../components/glass';
import {
  buildDateFilterQueryParams,
  parseDateFilterFromSearchParams,
  applyDateFilterToSearchParams,
} from '../../utils/dateFilter';
import { GlassBarChart, GlassHorizontalBreakdown } from '../../components/glass/GlassCharts';
import CommandCenterHeader from '../../components/dashboard/CommandCenterHeader';
import DashboardSection from '../../components/dashboard/DashboardSection';
import NewPatientArrivalsSection from '../../components/dashboard/NewPatientArrivalsSection';
import { GlassDonutChart, CircularProgressRing } from '../../components/dashboard/InteractiveCharts';
import { SystemNotificationsPanel } from '../../components/dashboard/RecentActivityTables';
import { labService } from '../../services/lab.service';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import PatientHistoryModal from '../../components/common/PatientHistoryModal';

export default function LabDashboardPage({ defaultWorkflowStatus = 'ALL' }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const auth = useAuth();
  const socketCtx = useSocket();
  const user = auth?.user;

  const [compact, setCompact] = useState(false);
  const [metrics, setMetrics] = useState({
    newRequestsCount: 0,
    awaitingPaymentCount: 0,
    paymentConfirmedCount: 0,
    awaitingSampleCount: 0,
    sampleCollectedCount: 0,
    inTestingCount: 0,
    resultsPendingCount: 0,
    completedReportsCount: 0,
    savedDraftsCount: 0,
    returnedForCorrectionCount: 0,
    commandCenter: null,
  });
  const [requests, setRequests] = useState([]);
  const [filterOptions, setFilterOptions] = useState({ doctors: [], tests: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [dateFilter, setDateFilter] = useState(() =>
    parseDateFilterFromSearchParams(searchParams, 'ALL')
  );
  const [testTypeId, setTestTypeId] = useState(() => searchParams.get('testTypeId') || '');
  const [doctorId, setDoctorId] = useState(() => searchParams.get('doctorId') || '');
  const [workflowStatus, setWorkflowStatus] = useState(() => searchParams.get('workflowStatus') || defaultWorkflowStatus);
  const [paymentStatus, setPaymentStatus] = useState(() => searchParams.get('paymentStatus') || 'ALL');
  const [filterType, setFilterType] = useState(() => searchParams.get('filterType') || 'ALL');
  const [historyPatientId, setHistoryPatientId] = useState(null);

  useEffect(() => {
    const urlWf = searchParams.get('workflowStatus');
    const urlPay = searchParams.get('paymentStatus');
    const urlFt = searchParams.get('filterType');
    setWorkflowStatus(urlWf || defaultWorkflowStatus);
    if (urlPay) setPaymentStatus(urlPay);
    if (urlFt) setFilterType(urlFt);
  }, [defaultWorkflowStatus, searchParams]);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const [dash, list] = await Promise.all([
        labService.getDashboard(),
        labService.listRequests({
          q: q.trim() || undefined,
          ...buildDateFilterQueryParams(dateFilter),
          testTypeId: testTypeId || undefined,
          doctorId: doctorId || undefined,
          scope: workflowStatus === 'RESULTS_READY' ? 'HISTORICAL' : 'ACTIVE',
          workflowStatus,
          paymentStatus,
          filterType,
          limit: 30,
        }),
      ]);
      setMetrics(dash);
      setRequests(list.requests || []);
      setFilterOptions(list.filterOptions || { doctors: [], tests: [] });
    } catch (err) {
      if (!silent) {
        setError(err.response?.data?.message || 'Failed to load laboratory data.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [q, dateFilter, testTypeId, doctorId, workflowStatus, paymentStatus, filterType]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const silentRefresh = () => loadData({ silent: true });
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
      loadData({ silent: true });
    };
    socket.on('lab:request_created', silentRefresh);
    socket.on('payment:confirmed', handlePaymentConfirmed);
    socket.on('queue:updated', silentRefresh);
    return () => {
      socket.off('lab:request_created', silentRefresh);
      socket.off('payment:confirmed', handlePaymentConfirmed);
      socket.off('queue:updated', silentRefresh);
    };
  }, [socketCtx?.socket, loadData]);

  useEffect(() => {
    if ((socketCtx?.reconnectCount || 0) > 0) {
      loadData({ silent: true });
    }
  }, [socketCtx?.reconnectCount, loadData]);

  useEffect(() => {
    if (socketCtx?.connected) return undefined;
    const timer = window.setInterval(() => {
      loadData({ silent: true });
    }, 8000);
    return () => window.clearInterval(timer);
  }, [socketCtx?.connected, loadData]);

  const kpis = [
    { key: 'NEW', label: t('labModule.newRequests'), value: metrics.newRequestsCount, icon: ClipboardPlus, color: 'blue', variant: 'kpi', route: '/lab/requests?workflowStatus=REQUESTED', filter: { workflowStatus: 'REQUESTED', paymentStatus: 'ALL', filterType: 'ALL' } },
    { key: 'UNPAID', label: t('labModule.awaitingPayment'), value: metrics.awaitingPaymentCount, icon: CreditCard, color: 'coral', variant: 'floating', isAlert: (metrics.awaitingPaymentCount ?? 0) > 0, route: '/lab/requests?paymentStatus=UNPAID', filter: { workflowStatus: 'ALL', paymentStatus: 'UNPAID', filterType: 'ALL' } },
    { key: 'PAID', label: t('labModule.paymentConfirmed'), value: metrics.paymentConfirmedCount, icon: ShieldCheck, color: 'emerald', variant: 'kpi', route: '/lab/samples', filter: { workflowStatus: 'PAYMENT_CONFIRMED', paymentStatus: 'PAID', filterType: 'ALL' } },
    { key: 'AWAIT_SAMPLE', label: t('labModule.awaitingSample'), value: metrics.awaitingSampleCount, icon: TestTube2, color: 'cyan', variant: 'kpi', route: '/lab/samples', filter: { workflowStatus: 'PAYMENT_CONFIRMED', paymentStatus: 'PAID', filterType: 'ALL' } },
    { key: 'SAMPLE_COLLECTED', label: t('labModule.sampleCollected'), value: metrics.sampleCollectedCount, icon: FlaskConical, color: 'teal', variant: 'kpi', route: '/lab/results?tab=SAMPLE_COLLECTED', filter: { workflowStatus: 'SAMPLE_COLLECTED', paymentStatus: 'ALL', filterType: 'ALL' } },
    { key: 'IN_TESTING', label: t('labModule.inTesting'), value: metrics.inTestingCount, icon: Microscope, color: 'amber', variant: 'kpi', route: '/lab/results?tab=IN_TESTING', filter: { workflowStatus: 'IN_TESTING', paymentStatus: 'ALL', filterType: 'ALL' } },
    { key: 'RESULTS_PENDING', label: t('labModule.resultsPending'), value: metrics.resultsPendingCount, icon: Hourglass, color: 'indigo', variant: 'kpi', route: '/lab/results', filter: { workflowStatus: 'IN_TESTING', paymentStatus: 'ALL', filterType: 'ALL' } },
    { key: 'DRAFTS', label: 'Saved Drafts', value: metrics.savedDraftsCount ?? 0, icon: ClipboardPlus, color: 'violet', variant: 'floating', route: '/lab/results?tab=DRAFTS', filter: { workflowStatus: 'ALL', paymentStatus: 'ALL', filterType: 'DRAFTS' } },
    { key: 'COMPLETED', label: t('labModule.completedReports'), value: metrics.completedReportsCount, icon: FileCheck2, color: 'emerald', variant: 'feature', route: '/lab/reports', filter: { workflowStatus: 'RESULTS_READY', paymentStatus: 'ALL', filterType: 'ALL' } },
    { key: 'RETURNED', label: 'Returned / Amended', value: metrics.returnedForCorrectionCount ?? 0, icon: Microscope, color: 'coral', variant: 'kpi', isAlert: (metrics.returnedForCorrectionCount ?? 0) > 0, route: '/lab/reports?reportStatus=AMENDED', filter: { workflowStatus: 'ALL', paymentStatus: 'ALL', filterType: 'RETURNED' } },
  ];

  const applyKpiFilter = (f) => {
    setWorkflowStatus(f.workflowStatus);
    setPaymentStatus(f.paymentStatus);
    setFilterType(f.filterType);
    const params = new URLSearchParams();
    if (f.workflowStatus !== 'ALL') params.set('workflowStatus', f.workflowStatus);
    if (f.paymentStatus !== 'ALL') params.set('paymentStatus', f.paymentStatus);
    if (f.filterType !== 'ALL') params.set('filterType', f.filterType);
    setSearchParams(params);
  };

  const columns = [
    {
      key: 'requestNumber',
      header: t('labModule.requestNumber'),
      render: (r) => <code>{r.requestNumber}</code>,
    },
    {
      key: 'patient',
      header: t('patients.fullName'),
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{r.patientId?.fullName || '—'}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {r.patientId?.patientCode} · {r.visitId?.visitNumber}
          </div>
        </div>
      ),
    },
    {
      key: 'tests',
      header: 'Tests',
      render: (r) => r.items?.map((i) => i.testNameSnapshotEn).join(', '),
    },
    {
      key: 'doctor',
      header: t('labModule.doctor'),
      render: (r) => r.orderedByDoctorId?.displayName || r.orderedByDoctorId?.username || '—',
    },
    {
      key: 'payment',
      header: t('cashier.invoiceNumber'),
      render: (r) => (
        <div>
          <div style={{ fontSize: '0.78rem' }}>{r.invoiceId?.invoiceNumber || '—'}</div>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              fontSize: '0.72rem',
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
      header: t('common.status'),
      render: (r) => <span className="glass-sidebar__badge">{r.workflowStatus}</span>,
    },
    {
      key: 'action',
      header: t('common.actions'),
      render: (r) => (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <GlassButton
            size="sm"
            variant={r.paymentStatus === 'PAID' ? 'primary' : 'secondary'}
            leftIcon={<ArrowRight size={14} />}
            onClick={() => navigate(`/lab/requests/${r._id}`)}
          >
            {t('users.viewDetails')}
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

  const cc = metrics.commandCenter || {};

  const DONUT_STAGE_FILTERS = {
    'Awaiting Payment': '/lab/requests?paymentStatus=UNPAID',
    'Ready for Sample': '/lab/samples',
    'Sample Collected': '/lab/results?tab=SAMPLE_COLLECTED',
    'In Testing': '/lab/results?tab=IN_TESTING',
    'Completed Reports': '/lab/reports',
  };

  return (
    <div className={`cc-root ${compact ? 'cc-root--compact' : ''}`} data-loaded={String(!loading)}>
      <CommandCenterHeader
        workspaceTitle={t('dashboards.lab.welcome')}
        displayName={user?.displayName || user?.username || t('roles.LABORATORY')}
        roleLabel={t('roles.LABORATORY')}
        subtitle={t('dashboards.lab.description')}
        compact={compact}
        onToggleDensity={() => setCompact((v) => !v)}
        role="lab"
        quickActions={[
          {
            label: 'All Requests',
            icon: ClipboardPlus,
            variant: 'primary',
            onClick: () => navigate('/lab/requests'),
          },
          {
            label: 'Samples',
            icon: TestTube2,
            variant: 'secondary',
            onClick: () => navigate('/lab/samples'),
          },
          {
            label: 'Result Entry',
            icon: Microscope,
            variant: 'secondary',
            onClick: () => navigate('/lab/results'),
          },
          {
            label: 'Reports',
            icon: FileCheck2,
            variant: 'secondary',
            onClick: () => navigate('/lab/reports'),
          },
        ]}
        highlights={[
          {
            label: 'New Requests',
            value: `${metrics.newRequestsCount ?? 0} new`,
            tone: 'blue',
            icon: ClipboardPlus,
            onClick: () => navigate('/lab/requests?workflowStatus=REQUESTED'),
          },
          {
            label: 'Awaiting Payment',
            value: `${metrics.awaitingPaymentCount ?? 0} unpaid`,
            tone: (metrics.awaitingPaymentCount ?? 0) > 0 ? 'red' : 'cyan',
            icon: CreditCard,
            onClick: () => navigate('/lab/requests?paymentStatus=UNPAID'),
          },
          {
            label: 'Ready for Sample',
            value: `${metrics.awaitingSampleCount ?? 0} paid`,
            tone: 'cyan',
            icon: TestTube2,
            onClick: () => navigate('/lab/samples'),
          },
          {
            label: 'Saved Drafts',
            value: `${metrics.savedDraftsCount ?? 0} drafts`,
            tone: 'orange',
            icon: Hourglass,
            onClick: () => navigate('/lab/results?tab=DRAFTS'),
          },
          {
            label: 'Completed Reports',
            value: `${metrics.completedReportsCount ?? 0} finalized`,
            tone: 'green',
            icon: FileCheck2,
            onClick: () => navigate('/lab/reports'),
          },
        ]}
      />

      {error && (
        <GlassNotification
          type="danger"
          message={error}
          action={{ label: t('common.retry', { defaultValue: 'Retry' }), onClick: loadData }}
          onDismiss={() => setError('')}
        />
      )}

      <NewPatientArrivalsSection department="LABORATORY" fallbackRoute="/lab/requests" />

      <div className="cc-kpi-row">
        {kpis.map((k) => {
          const isActive =
            workflowStatus === k.filter.workflowStatus &&
            paymentStatus === k.filter.paymentStatus &&
            filterType === k.filter.filterType;
          return (
            <GlassStatCard
              key={k.key}
              title={k.label}
              value={loading ? '—' : k.value}
              icon={k.icon}
              color={k.color}
              variant={k.variant}
              isAlert={k.isAlert}
              badge={isActive ? 'ACTIVE FILTER' : null}
              subtitle={isActive ? 'Filter active' : 'Open queue'}
              actionLabel="Open →"
              onClick={() => (k.route ? navigate(k.route) : applyKpiFilter(k.filter))}
              style={isActive ? { boxShadow: '0 0 0 2px var(--hw-accent), 0 16px 34px var(--hw-glow)' } : undefined}
            />
          );
        })}
      </div>

      <div className="cc-two-col">
        <CircularProgressRing
          title="Report Finalization Progress"
          value={metrics.completedReportsCount || 0}
          max={Math.max(1, (metrics.completedReportsCount || 0) + (metrics.resultsPendingCount || 0) + (metrics.awaitingSampleCount || 0) + (metrics.sampleCollectedCount || 0))}
          subtitle={`${metrics.resultsPendingCount || 0} pending testing · ${metrics.savedDraftsCount || 0} draft(s)`}
          accent="var(--wf-completed)"
          onClick={() => navigate('/lab/reports')}
        />
        <GlassDonutChart
          title="Laboratory Processing Status Breakdown"
          subtitle="Current pipeline stages — click any stage to open queue"
          onSelectSegment={(seg) => {
            const targetRoute = DONUT_STAGE_FILTERS[seg?.label];
            if (targetRoute) navigate(targetRoute);
          }}
          data={[
            { label: 'Awaiting Payment', value: metrics.awaitingPaymentCount || 0 },
            { label: 'Ready for Sample', value: metrics.awaitingSampleCount || 0 },
            { label: 'Sample Collected', value: metrics.sampleCollectedCount || 0 },
            { label: 'In Testing', value: metrics.inTestingCount || 0 },
            { label: 'Completed Reports', value: metrics.completedReportsCount || 0 },
          ]}
        />
      </div>

      {cc.sevenDayTrend && (
        <div className="cc-two-col">
          <GlassBarChart
            title="7-Day Diagnostic Request Volume"
            subtitle="Daily requests across laboratory and radiology"
            data={cc.sevenDayTrend || []}
          />
          <GlassHorizontalBreakdown
            title="Top Ordered Diagnostic Tests"
            data={cc.testPopularity || []}
            valueSuffix="orders"
          />
        </div>
      )}

      <DashboardSection
        title="Active Laboratory & Radiology Pipeline"
        subtitle="Pending requests and tests in progress — finalized reports live under Previous Lab Results"
        icon={FlaskConical}
        badge={`${requests.length} Active`}
        headerRight={
          <GlassButton size="sm" variant="secondary" leftIcon={<FileCheck2 size={14} />} onClick={() => navigate('/lab/reports')}>
            Previous Lab Results →
          </GlassButton>
        }
      >
        <div style={{ marginBottom: '0.85rem' }}>
          <GlassDateFilterBar
            compact
            value={dateFilter}
            onChange={(next) => {
              setDateFilter(next);
              const params = new URLSearchParams(searchParams);
              ['preset', 'datePreset', 'date', 'singleDate', 'startDate', 'endDate', 'dateRanges'].forEach((k) =>
                params.delete(k)
              );
              applyDateFilterToSearchParams(params, next, 'ALL');
              setSearchParams(params, { replace: true });
            }}
            defaultPreset="ALL"
            clearPreset="ALL"
            label="Request Date Filter"
          />
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
            gap: '0.75rem',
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
            aria-label="Filter by test type"
            value={testTypeId}
            onChange={(e) => setTestTypeId(e.target.value)}
            options={[
              { value: '', label: `Test: ${t('common.all')}` },
              ...(filterOptions.tests || []).map((tst) => ({
                value: tst._id,
                label: tst.nameEn,
              })),
            ]}
          />
          <GlassSelect
            aria-label="Filter by doctor"
            value={doctorId}
            onChange={(e) => setDoctorId(e.target.value)}
            options={[
              { value: '', label: `${t('labModule.doctor')}: ${t('common.all')}` },
              ...(filterOptions.doctors || []).map((d) => ({
                value: d._id,
                label: d.displayName || d.username,
              })),
            ]}
          />
          <GlassSelect
            aria-label="Filter by processing status"
            value={workflowStatus}
            onChange={(e) => {
              setWorkflowStatus(e.target.value);
              setFilterType('ALL');
              setPaymentStatus('ALL');
            }}
            options={[
              { value: 'ALL', label: `${t('common.status')}: ${t('common.all')}` },
              { value: 'REQUESTED', label: 'REQUESTED' },
              { value: 'PAYMENT_CONFIRMED', label: 'PAYMENT_CONFIRMED' },
              { value: 'SAMPLE_COLLECTED', label: 'SAMPLE_COLLECTED' },
              { value: 'IN_TESTING', label: 'IN_TESTING' },
              { value: 'RESULTS_READY', label: 'RESULTS_READY' },
            ]}
          />
          {(workflowStatus !== 'ALL' || paymentStatus !== 'ALL' || filterType !== 'ALL') && (
            <GlassButton
              size="sm"
              variant="ghost"
              onClick={() => applyKpiFilter({ workflowStatus: 'ALL', paymentStatus: 'ALL', filterType: 'ALL' })}
            >
              Reset Filter
            </GlassButton>
          )}
        </div>

        <GlassTable
          columns={columns}
          rows={requests}
          rowKey="_id"
          emptyMessage={loading ? t('common.loading') : t('labModule.noRequests')}
        />
      </DashboardSection>

      <SystemNotificationsPanel
        notifications={cc.recentNotifications || []}
        onOpenRoute={(route) => navigate(route)}
      />

      <PatientHistoryModal
        isOpen={Boolean(historyPatientId)}
        patientId={historyPatientId}
        onClose={() => setHistoryPatientId(null)}
      />
    </div>
  );
}
