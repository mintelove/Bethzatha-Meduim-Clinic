import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  Users,
  Stethoscope,
  FlaskConical,
  Wallet,
  Pill,
  BarChart3,
  Settings,
  ShieldAlert,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react';
import {
  GlassCard,
  GlassButton,
  GlassNotification,
  GlassStatCard,
} from '../../components/glass';
import GlassDateFilterBar from '../../components/glass/GlassDateFilterBar';
import { buildDateFilterQueryParams, getClinicTodayYmd } from '../../utils/dateFilter';
import { GlassBarChart, GlassHorizontalBreakdown } from '../../components/glass/GlassCharts';
import CommandCenterHeader from '../../components/dashboard/CommandCenterHeader';
import DashboardSection from '../../components/dashboard/DashboardSection';
import {
  InteractiveAreaRevenueChart,
  PatientActivityChart,
  GlassDonutChart,
  CircularProgressRing,
} from '../../components/dashboard/InteractiveCharts';
import NewPatientArrivalsSection from '../../components/dashboard/NewPatientArrivalsSection';
import PatientFlowPipeline from '../../components/dashboard/PatientFlowPipeline';
import AppointmentsCommandCard from '../../components/dashboard/AppointmentsCommandCard';
import ClinicalOperationsPanel from '../../components/dashboard/ClinicalOperationsPanel';
import InventoryIntelligencePanel from '../../components/dashboard/InventoryIntelligencePanel';
import LabQuickAccessPanel from '../../components/admin/LabQuickAccessPanel';
import ReceptionQuickAccessPanel from '../../components/admin/ReceptionQuickAccessPanel';
import ExpiryAlertsSection from '../../components/admin/ExpiryAlertsSection';
import AdminTopPriorityAlerts from '../../components/admin/AdminTopPriorityAlerts';
import AdminBedAdmissionOverview from '../../components/admin/AdminBedAdmissionOverview';
import {
  RecentTransactionsTable,
  RecentPatientActivityTable,
  RecentRegistrationsTable,
  SystemNotificationsPanel,
} from '../../components/dashboard/RecentActivityTables';
import { adminService } from '../../services/admin.service';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';

const ADMIN_DATE_FILTER_KEY = 'bmc_admin_dashboard_date_filter';

function DeltaBadge({ pct }) {
  if (pct === undefined || pct === null) return null;
  const num = Number(pct);
  const cls =
    num > 0 ? 'cc-delta-pill cc-delta-pill--up' : num < 0 ? 'cc-delta-pill cc-delta-pill--down' : 'cc-delta-pill cc-delta-pill--flat';
  const Icon = num > 0 ? TrendingUp : num < 0 ? TrendingDown : Minus;
  return (
    <span className={cls}>
      <Icon size={11} />
      {num > 0 ? `+${num}%` : `${num}%`}
    </span>
  );
}

export default function AdminDashboardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const auth = useAuth();
  const socketCtx = useSocket();
  const user = auth?.user;

  const todayStr = getClinicTodayYmd();
  const [dateFilter, setDateFilter] = useState(() => {
    try {
      const saved = window.localStorage.getItem(ADMIN_DATE_FILTER_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // Ignore invalid localStorage
    }
    return {
      preset: 'THIS_MONTH',
      singleDate: todayStr,
      startDate: todayStr,
      endDate: todayStr,
    };
  });

  const [compact, setCompact] = useState(false);
  const [data, setData] = useState(null);
  const [expiryPreview, setExpiryPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, expRes] = await Promise.all([
        adminService.getDashboard(buildDateFilterQueryParams(dateFilter)),
        adminService.getExpiryAlerts({ limit: 5, sortBy: 'expiryDate', sortDir: 'asc' }).catch(() => null),
      ]);
      setData(res);
      if (expRes) setExpiryPreview(expRes);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load admin analytics.');
    } finally {
      setLoading(false);
    }
  }, [dateFilter]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadDashboard();
    socket.on('queue:updated', refresh);
    socket.on('payment:confirmed', refresh);
    socket.on('lab:result_ready', refresh);
    socket.on('stock:updated', refresh);
    return () => {
      socket.off('queue:updated', refresh);
      socket.off('payment:confirmed', refresh);
      socket.off('lab:result_ready', refresh);
      socket.off('stock:updated', refresh);
    };
  }, [socketCtx?.socket, loadDashboard]);

  const c = data?.currency || 'ETB';
  const ps = data?.patientStats || {};
  const os = data?.opdStats || {};
  const ls = data?.labStats || {};
  const fs = data?.financialStats || {};
  const invStats = data?.inventoryStats || {};
  const charts = data?.charts || {};
  const cmp = fs.comparisons || {};

  const toTrend = (pct, title) => {
    if (pct === undefined || pct === null) return null;
    const num = Number(pct);
    return {
      label: `${num > 0 ? `+${num}` : num}%`,
      direction: num > 0 ? 'up' : num < 0 ? 'down' : 'neutral',
      title,
    };
  };

  const dailyRevSpark = (charts.dailyRevenue || []).slice(-7).map((d) => Number(d.value) || 0);
  const dailyPtSpark = (charts.patientRegistrationTrends || [])
    .slice(-7)
    .map((d) => Number(d.totalVisits ?? d.value) || 0);

  const revenueSummaryCards = [
    {
      label: "Today's Revenue",
      value: `${Number(fs.todaysCollectedRevenue || 0).toFixed(2)} ${c}`,
      sub: `Yesterday: ${Number(fs.yesterdayCollectedRevenue || 0).toFixed(2)} ${c}`,
      trend: toTrend(cmp.dailyPct, 'Compared to yesterday'),
      color: 'emerald',
      variant: 'feature',
      icon: Wallet,
      actionLabel: 'Transactions →',
      to: '/admin/reports?tab=FINANCE&preset=TODAY',
    },
    {
      label: 'Weekly Revenue',
      value: `${Number(fs.weeklyCollectedRevenue || 0).toFixed(2)} ${c}`,
      sub: `Last Week: ${Number(fs.lastWeekCollectedRevenue || 0).toFixed(2)} ${c}`,
      trend: toTrend(cmp.weeklyPct, 'Compared to last week'),
      sparkline: dailyRevSpark.length >= 2 ? dailyRevSpark : null,
      color: 'cyan',
      variant: 'analytical',
      icon: TrendingUp,
      actionLabel: 'Weekly Report →',
      to: '/admin/reports?tab=FINANCE&preset=THIS_WEEK',
    },
    {
      label: 'Monthly Revenue',
      value: `${Number(fs.monthlyCollectedRevenue || 0).toFixed(2)} ${c}`,
      sub: `Last Month: ${Number(fs.lastMonthCollectedRevenue || 0).toFixed(2)} ${c}`,
      trend: toTrend(cmp.monthlyPct, 'Compared to last month'),
      color: 'blue',
      variant: 'kpi',
      icon: BarChart3,
      actionLabel: 'Monthly →',
      to: '/admin/reports?tab=FINANCE&preset=THIS_MONTH',
    },
    {
      label: 'Collected (Period)',
      value: `${Number(fs.rangeCollectedRevenue ?? fs.monthlyCollectedRevenue ?? 0).toFixed(2)} ${c}`,
      sub: `${fs.transactionCountPeriod ?? 0} verified payments`,
      color: 'teal',
      variant: 'floating',
      icon: Wallet,
      actionLabel: 'Breakdown →',
      to: `/admin/reports?tab=FINANCE&preset=${encodeURIComponent(dateFilter.preset || 'THIS_MONTH')}`,
    },
    {
      label: 'Outstanding Unpaid Invoices',
      value: `${fs.outstandingInvoicesCount ?? 0} (${Number(fs.outstandingInvoicesBalance || 0).toFixed(2)} ${c})`,
      sub: `Refunds: ${fs.refundsCount ?? 0} (${Number(fs.refundsTotal || 0).toFixed(2)} ${c})`,
      color: 'coral',
      variant: 'floating',
      isAlert: (fs.outstandingInvoicesCount ?? 0) > 0,
      icon: ShieldAlert,
      actionLabel: 'Receivables →',
      to: '/admin/reports?tab=FINANCE&section=OVERALL',
    },
    {
      label: 'Lab & Medicine Revenue',
      value: `${Number(fs.laboratoryRevenue || 0).toFixed(2)} / ${Number(fs.medicineRevenue || 0).toFixed(2)} ${c}`,
      sub: 'Lab / Pharmacy split (Period)',
      color: 'violet',
      variant: 'kpi',
      icon: FlaskConical,
      actionLabel: 'Category Split →',
      to: '/admin/reports?tab=FINANCE&section=MEDICINE',
    },
  ];

  const handleStageSelect = (stageKey) => {
    if (stageKey === 'WAITING') navigate('/opd/queue?status=OPD_WAITING');
    else if (stageKey === 'CONSULTATION') navigate('/opd/queue?status=IN_CONSULTATION');
    else if (stageKey === 'INVESTIGATION') navigate('/admin/reports?tab=OPERATIONAL&type=LABORATORY');
    else if (stageKey === 'RESULTS') navigate('/opd/lab-results');
    else if (stageKey === 'PRESCRIPTION') navigate('/admin/reports?tab=OPERATIONAL&type=MEDICINE_DISPENSING');
    else if (stageKey === 'COMPLETED') navigate('/opd/queue?status=COMPLETED');
    else navigate('/admin/search');
  };

  return (
    <div className={`cc-root ${compact ? 'cc-root--compact' : ''}`} data-loaded={String(!loading)}>
      {/* HIGHEST PRIORITY: Separate Red-Glowing Expiry & Stock Alert Banners */}
      <AdminTopPriorityAlerts
        expiryData={expiryPreview}
        inventory={data?.inventoryIntelligence || null}
        currency={c}
      />

      <CommandCenterHeader
        workspaceTitle={t('dashboards.admin.welcome')}
        displayName={user?.displayName || user?.username || t('roles.SYSTEM_ADMIN')}
        roleLabel={t('roles.SYSTEM_ADMIN')}
        subtitle={t('dashboards.admin.description')}
        compact={compact}
        onToggleDensity={() => setCompact((v) => !v)}
        role="admin"
        quickActions={[
          {
            label: 'Financial Reports',
            icon: BarChart3,
            variant: 'primary',
            onClick: () => navigate('/admin/reports'),
          },
          {
            label: 'Medicine Store',
            icon: Pill,
            variant: 'secondary',
            onClick: () => navigate('/admin/store'),
          },
          {
            label: 'Users',
            icon: Users,
            variant: 'secondary',
            onClick: () => navigate('/admin/users'),
          },
        ]}
        highlights={[
          {
            label: "Today's Collected",
            value: `${Number(fs.todaysCollectedRevenue || 0).toFixed(0)} ${c}`,
            tone: 'green',
            icon: Wallet,
            onClick: () => navigate('/admin/reports?tab=FINANCE&preset=TODAY'),
          },
          {
            label: 'Waiting for OPD',
            value: `${ps.waitingPatients ?? 0} waiting`,
            tone: 'orange',
            icon: Users,
            onClick: () => navigate('/opd/queue?status=OPD_WAITING'),
          },
          {
            label: 'Pending Lab Tests',
            value: `${ls.pendingTests ?? 0} pending`,
            tone: 'violet',
            icon: FlaskConical,
            onClick: () => navigate('/admin/reports?tab=OPERATIONAL&type=LABORATORY'),
          },
          {
            label: 'Unpaid Invoices',
            value: `${fs.outstandingInvoicesCount ?? 0} unpaid`,
            tone: (fs.outstandingInvoicesCount ?? 0) > 0 ? 'red' : 'cyan',
            icon: ShieldAlert,
            onClick: () => navigate('/admin/reports?tab=FINANCE&section=OVERALL'),
          },
          {
            label: 'Low-Stock Medicines',
            value: `${invStats.lowStockItems ?? 0} low`,
            tone: (invStats.lowStockItems ?? 0) > 0 ? 'red' : 'teal',
            icon: Pill,
            onClick: () => navigate('/admin/store/catalog?availability=STOCK_ALERTS'),
          },
        ]}
      />

      <NewPatientArrivalsSection department="ALL" fallbackRoute="/admin/search" />

      <GlassDateFilterBar
        value={dateFilter}
        onChange={setDateFilter}
        storageKey={ADMIN_DATE_FILTER_KEY}
      />

      {error && (
        <GlassNotification
          type="danger"
          message={error}
          action={{ label: t('common.retry', { defaultValue: 'Retry' }), onClick: loadDashboard }}
          onDismiss={() => setError('')}
        />
      )}

      {loading && !data ? (
        <GlassCard>
          <ClinicLoadingAnimation
            variant="page"
            label="Loading admin analytics dashboard"
            subtitle="Bethzatha Medium Clinic · Command Center"
          />
        </GlassCard>
      ) : null}

      {/* SECTION 1: FINANCIAL ANALYTICS COMMAND */}
      <DashboardSection
        title="Financial Overview & Revenue Intelligence"
        subtitle="Strict collected-payment basis — unpaid invoices are tracked separately as outstanding receivables"
        icon={Wallet}
        badge={`${c}`}
      >
        <div className="cc-kpi-row" style={{ marginBottom: '1rem' }}>
          {revenueSummaryCards.map((card) => (
            <GlassStatCard
              key={card.label}
              title={card.label}
              value={loading && !data ? '—' : card.value}
              subtitle={card.sub}
              icon={card.icon}
              color={card.color}
              variant={card.variant}
              trend={card.trend}
              sparkline={card.sparkline}
              isAlert={card.isAlert}
              actionLabel={card.actionLabel}
              onClick={() => navigate(card.to)}
            />
          ))}
        </div>

        <div className="cc-three-col" style={{ marginBottom: '1rem' }}>
          <CircularProgressRing
            title="Visit Completion Rate"
            value={ps.completedVisits ?? 0}
            max={Math.max(1, ps.totalVisits ?? 0)}
            subtitle="Completed out of total clinic visits"
            accent="var(--wf-completed)"
            onClick={() => navigate('/opd/queue?status=COMPLETED')}
          />
          <CircularProgressRing
            title="Active Stock Health"
            value={Math.max(0, (invStats.totalMedicineTypes ?? 0) - (invStats.lowStockItems ?? 0))}
            max={Math.max(1, invStats.totalMedicineTypes ?? 0)}
            subtitle={`${invStats.lowStockItems ?? 0} low-stock item(s)`}
            accent="var(--wf-new)"
            onClick={() => navigate('/admin/store/catalog')}
          />
          <CircularProgressRing
            title="Lab Turnaround Completion"
            value={ls.completedTests ?? 0}
            max={Math.max(1, ls.totalTests ?? 0)}
            subtitle={`${ls.testsAwaitingResults ?? 0} awaiting results`}
            accent="var(--wf-processing)"
            onClick={() => navigate('/admin/reports?tab=OPERATIONAL&type=LABORATORY')}
          />
        </div>

        <div className="cc-main-split">
          <InteractiveAreaRevenueChart
            title="Daily Collected Revenue (14 Days)"
            currency={c}
            seriesMap={{
              daily: charts.dailyRevenue || [],
              weekly: charts.weeklyRevenue || [],
              monthly: charts.monthlyRevenue || [],
              yearly: charts.yearlyRevenue || [],
            }}
          />
          <GlassDonutChart
            title="Collected Revenue by Category (Period)"
            subtitle="Verified completed transactions only"
            data={charts.revenueByCategory || []}
            valueSuffix={c}
          />
        </div>
      </DashboardSection>

      {/* SECTION 2: CLINIC ADMISSION & BED OVERVIEW */}
      <AdminBedAdmissionOverview />

      {/* SECTION 3: 7-STAGE CLINICAL PATIENT FLOW MONITOR */}
      <PatientFlowPipeline
        flow={data?.patientFlowStages || {
          totalRegistered: ps.totalVisits ?? 0,
          stages: [
            { key: 'REGISTRATION', label: 'Registered', count: ps.totalVisits ?? 0, tone: 'primary' },
            { key: 'WAITING', label: 'OPD Waiting', count: ps.waitingPatients ?? 0, tone: 'info' },
            { key: 'CONSULTATION', label: 'Consultation', count: ps.inConsultationCount ?? 0, tone: 'violet' },
            { key: 'INVESTIGATION', label: 'Investigation', count: ls.pendingTests ?? 0, tone: 'warning' },
            { key: 'RESULTS', label: 'Results Ready', count: ls.testsAwaitingResults ?? 0, tone: 'cyan' },
            { key: 'PRESCRIPTION', label: 'Pharmacy / Rx', count: data?.clinicalOperations?.pharmacy?.pendingPrescriptions ?? 0, tone: 'accent' },
            { key: 'COMPLETED', label: 'Completed', count: ps.completedVisits ?? 0, tone: 'success' },
          ],
        }}
        onStageSelect={handleStageSelect}
      />

      {/* SECTION 3: MAIN COMMAND SPLIT (LEFT: PATIENT ANALYTICS & CHARTS | RIGHT: APPOINTMENTS) */}
      <div className="cc-main-split">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <DashboardSection
            title="Patient Analytics & Intake Trends"
            subtitle="New registrations, returning patients, active waiting queue & consultation completions"
            icon={Users}
            badge={`${ps.totalPatients ?? 0} Registered`}
            headerRight={
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                <GlassButton size="sm" variant="secondary" onClick={() => navigate('/admin/reports?tab=OPERATIONAL&type=PATIENT_REGISTRATION')}>
                  Total Patients ({ps.totalPatients ?? 0})
                </GlassButton>
                <GlassButton size="sm" variant="ghost" onClick={() => navigate('/admin/audit-logs')}>
                  User Activity
                </GlassButton>
              </div>
            }
          >
            <div className="cc-kpi-row" style={{ marginBottom: '0.9rem' }}>
              {[
                { label: 'Today / Yesterday', value: `${ps.todaysRegistrations ?? 0} / ${ps.yesterdayPatients ?? 0}`, color: 'blue', variant: 'kpi', icon: Users, to: '/admin/reports?tab=OPERATIONAL&type=PATIENT_REGISTRATION&preset=TODAY' },
                { label: 'This Week / Month', value: `${ps.thisWeekPatients ?? 0} / ${ps.thisMonthPatients ?? 0}`, color: 'cyan', variant: 'analytical', sparkline: dailyPtSpark.length >= 2 ? dailyPtSpark : null, icon: TrendingUp, to: '/admin/reports?tab=OPERATIONAL&type=PATIENT_REGISTRATION&preset=THIS_WEEK' },
                { label: 'New / Returning (Period)', value: `${ps.newPatientsPeriod ?? 0} / ${ps.returningPatientsPeriod ?? 0}`, color: 'violet', variant: 'floating', icon: Users, to: '/admin/reports?tab=OPERATIONAL&type=PATIENT_VISIT' },
                { label: 'Waiting / In Consult', value: `${ps.waitingPatients ?? 0} / ${ps.inConsultationCount ?? 0}`, color: 'amber', variant: 'kpi', icon: Stethoscope, to: '/opd/queue?status=OPD_WAITING' },
                { label: 'Completed Visits', value: ps.completedVisits ?? 0, color: 'emerald', variant: 'kpi', icon: Pill, to: '/opd/queue?status=COMPLETED' },
              ].map((m) => (
                <GlassStatCard
                  key={m.label}
                  title={m.label}
                  value={loading && !data ? '—' : m.value}
                  icon={m.icon}
                  color={m.color}
                  variant={m.variant}
                  sparkline={m.sparkline}
                  actionLabel="View details →"
                  onClick={() => navigate(m.to)}
                />
              ))}
            </div>

            <PatientActivityChart
              title="Patient Registration & Visit Trends"
              data={charts.patientRegistrationTrends || []}
            />
          </DashboardSection>

          <ClinicalOperationsPanel
            operations={data?.clinicalOperations || {
              opd: {
                waiting: ps.waitingPatients ?? 0,
                inConsultation: ps.inConsultationCount ?? 0,
                completedToday: os.todaysConsultations ?? 0,
                activeDoctorsCount: 0,
              },
              lab: {
                pendingRequests: ls.testsAwaitingPayment ?? 0,
                sampleCollected: 0,
                inTesting: ls.testsAwaitingResults ?? 0,
                finalizedReports: ls.completedTests ?? 0,
              },
              pharmacy: {
                pendingPrescriptions: 0,
                awaitingCollection: 0,
                dispensedPrescriptions: 0,
              },
            }}
            onMetricSelect={(metricKey) => {
              if (metricKey === 'OPD_WAITING') navigate('/opd/queue?status=OPD_WAITING');
              else if (metricKey === 'IN_CONSULTATION') navigate('/opd/queue?status=IN_CONSULTATION');
              else if (metricKey === 'OPD_COMPLETED') navigate('/opd/queue?status=COMPLETED');
              else if (metricKey === 'OPD_DOCTORS') navigate('/admin/users');
              else if (metricKey.startsWith('LAB_')) navigate('/admin/reports?tab=OPERATIONAL&type=LABORATORY');
              else if (metricKey === 'RX_DISPENSED') navigate('/admin/reports?tab=OPERATIONAL&type=MEDICINE_DISPENSING');
              else navigate('/admin/store/profit');
            }}
          />

          <div className="cc-two-col">
            <GlassHorizontalBreakdown
              title="Laboratory Test Popularity"
              data={charts.laboratoryTestPopularity || []}
              valueSuffix="orders"
            />
            <GlassBarChart
              title="Medicine Dispensing Trends (Units / Day)"
              data={charts.medicineDispensingTrends || []}
            />
          </div>
        </div>

        {/* Right Side Panel: Appointments & Operational Mix */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <AppointmentsCommandCard
            summary={data?.appointmentsSummary || {}}
            canManage={false}
            onOpenAppointments={() => navigate('/opd/appointments')}
            onSelectStatus={(status) => navigate(`/opd/appointments?status=${status}`)}
            onSelectAppointment={(apt) =>
              navigate(`/opd/appointments?q=${encodeURIComponent(apt.appointmentNumber || '')}`)
            }
          />
          <GlassDonutChart
            title="Payment & Collection Distribution"
            subtitle="Collected revenue vs outstanding balance"
            valueSuffix={c}
            data={[
              { label: 'Collected Revenue', value: Number(fs.rangeCollectedRevenue ?? fs.monthlyCollectedRevenue ?? 0) },
              { label: 'Outstanding Unpaid', value: Number(fs.outstandingInvoicesBalance || 0) },
            ]}
          />
          <GlassDonutChart
            title="Test Volume Breakdown"
            subtitle="Most requested investigations"
            data={charts.laboratoryTestPopularity || []}
          />
        </div>
      </div>

      {/* SECTION 4: DRUG EXPIRY NOTIFICATIONS (ADMIN ONLY — threshold-gated) */}
      <ExpiryAlertsSection hideWhenEmpty={false} />

      {/* SECTION 4.1: LOW-STOCK & EXPIRY INTELLIGENCE */}
      <InventoryIntelligencePanel
        inventory={data?.inventoryIntelligence || {
          totalMedicineTypes: invStats.totalMedicineTypes ?? 0,
          lowStockCount: invStats.lowStockItems ?? 0,
          outOfStockCount: 0,
          nearExpiryCount: invStats.expiringMedicines ?? 0,
          expiredBatchCount: invStats.expiredMedicines ?? 0,
          lowStockList: [],
          nearExpiryList: [],
          recentMovements: [],
        }}
        canAddStock
        onViewStock={() => navigate('/admin/store/catalog')}
        onAddStock={() => navigate('/admin/store/catalog')}
        onViewExpiring={() => navigate('/admin/expiry-alerts')}
        onMetricSelect={(avail) =>
          avail === 'NEAR_EXPIRY'
            ? navigate('/admin/expiry-alerts')
            : navigate(`/admin/store/catalog?availability=${avail}`)
        }
        onSelectBatch={(b) => {
          const bid = b?.batchId || b?._id;
          const mid = typeof b?.medicineId === 'object' ? b.medicineId?._id : b?.medicineId;
          if (!bid) return;
          navigate(
            `/admin/store/purchases?tab=BATCHES&batchId=${encodeURIComponent(bid)}${
              mid ? `&medicineId=${encodeURIComponent(mid)}` : ''
            }`
          );
        }}
      />

      {/* SECTION 4.5: DIRECT RECEPTION, LABORATORY & STOCK ACCESS */}
      <ReceptionQuickAccessPanel />
      <LabQuickAccessPanel />

      {/* SECTION 4.6: PROTECTED RESET & DATA MANAGEMENT QUICK ACCESS */}
      <GlassCard
        style={{
          border: '1px solid rgba(239, 68, 68, 0.38)',
          background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.08) 0%, rgba(245, 158, 11, 0.05) 100%)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.9rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.7rem', minWidth: 'min(100%, 240px)', flex: '1 1 320px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'rgba(239, 68, 68, 0.16)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: 'var(--status-danger)',
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={20} />
            </div>
            <div>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                Reset &amp; Data Management
              </h3>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.2rem', lineHeight: 1.45 }}>
                Reset financial transactions, patient records, medical history, laboratory history, medical stock quantities, or login activity. Protected by automatic MongoDB EJSON safety backup and double Admin password confirmation.
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <GlassButton
              size="sm"
              variant="danger"
              leftIcon={<AlertTriangle size={14} />}
              onClick={() => navigate('/admin/reset-data')}
            >
              Open Reset &amp; Data Management
            </GlassButton>
          </div>
        </div>
      </GlassCard>

      {/* SECTION 5: RECENT TRANSACTIONS & RECENT PATIENT ACTIVITY */}
      <div className="cc-two-col">
        <RecentTransactionsTable
          transactions={data?.recentTransactions || []}
          currency={c}
        />
        <RecentPatientActivityTable
          visits={data?.recentPatientActivity || []}
          onOpenPatient={(v) => navigate(v?.patientId?._id ? `/opd/history?patientId=${v.patientId._id}` : '/admin/search')}
        />
      </div>

      {/* SECTION 6: RECENT PATIENT REGISTRATIONS & SYSTEM NOTIFICATIONS */}
      <div className="cc-two-col">
        <RecentRegistrationsTable
          registrations={data?.recentRegistrations || []}
          onOpenPatient={(pt) => navigate(pt?._id ? `/opd/history?patientId=${pt._id}` : '/admin/search')}
        />
        <SystemNotificationsPanel
          notifications={data?.recentNotifications || []}
          onOpenRoute={(route) => navigate(route)}
        />
      </div>
    </div>
  );
}
