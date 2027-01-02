import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Search,
  Users,
  Clock,
  Receipt,
  FlaskConical,
  Pill,
  Wallet,
  CreditCard,
  AlertTriangle,
  CheckCircle2,
  Printer,
  Download,
  Lock,
  UserPlus,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import {
  GlassCard,
  GlassButton,
  GlassInput,
  GlassModal,
  GlassTable,
  GlassNotification,
  GlassStatCard,
} from '../../components/glass';
import PrescriptionDispenseModal from '../../components/reception/PrescriptionDispenseModal';
import ManualPrescriptionPreviewModal from '../../components/reception/ManualPrescriptionPreviewModal';
import GlassDateFilterBar from '../../components/glass/GlassDateFilterBar';
import { buildDateFilterQueryParams, getClinicTodayYmd } from '../../utils/dateFilter';
import {
  InteractiveAreaRevenueChart,
  GlassDonutChart,
  CircularProgressRing,
} from '../../components/dashboard/InteractiveCharts';
import NewPatientArrivalsSection from '../../components/dashboard/NewPatientArrivalsSection';
import CommandCenterHeader from '../../components/dashboard/CommandCenterHeader';
import DashboardSection from '../../components/dashboard/DashboardSection';
import PatientFlowPipeline from '../../components/dashboard/PatientFlowPipeline';
import AppointmentsCommandCard from '../../components/dashboard/AppointmentsCommandCard';
import InventoryIntelligencePanel from '../../components/dashboard/InventoryIntelligencePanel';
import {
  RecentTransactionsTable,
  RecentPatientActivityTable,
  RecentRegistrationsTable,
  SystemNotificationsPanel,
} from '../../components/dashboard/RecentActivityTables';
import { BetezataLogo } from '../../components/common/BetezataLogo';
import { receptionService } from '../../services/reception.service';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';

const RECEPTION_DATE_FILTER_KEY = 'bmc_reception_dashboard_date_filter';

export default function ReceptionDashboardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const auth = useAuth();
  const socketCtx = useSocket();
  const user = auth?.user;

  const [dateFilter, setDateFilter] = useState(() => {
    const todayStr = getClinicTodayYmd();
    return {
      preset: 'TODAY',
      singleDate: todayStr,
      startDate: todayStr,
      endDate: todayStr,
    };
  });

  const [metrics, setMetrics] = useState({
    todayRegisteredPatients: 0,
    waitingForOpdCount: 0,
    awaitingPaymentCount: 0,
    pendingLabPaymentsCount: 0,
    recentTransactions: [],
    pendingPaymentAlerts: [],
    dailyTransactionTrends: [],
    financialStats: null,
    reportingPolicy: null,
    activeWindow: null,
    commandCenter: null,
  });
  const [compact, setCompact] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickResults, setQuickResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [activeDispenseRxId, setActiveDispenseRxId] = useState(null);
  const [activeManualRxId, setActiveManualRxId] = useState(null);
  const [catalogMedicines, setCatalogMedicines] = useState([]);
  const [arrivalRxIds, setArrivalRxIds] = useState([]);

  const handleArrivalsChange = useCallback(({ newArrivals = [] } = {}) => {
    const ids = newArrivals
      .filter((tr) => tr?.entityType === 'Prescription' && tr?.entityId)
      .map((tr) => String(tr.entityId));
    setArrivalRxIds(ids);
  }, []);

  const handleOpenPrescriptionById = (rxId, transferItem = null) => {
    if (!rxId) return;
    const matchFromDash = [
      ...(metrics.activePrescriptions || []),
      ...(metrics.prescriptionsAwaitingPayment || []),
    ].find((r) => String(r._id) === String(rxId));

    const isOptA =
      transferItem?.metadata?.workflowOption === 'OPTION_A_MANUAL' ||
      (matchFromDash && matchFromDash.prescriptionMethod === 'MANUAL_DIGITAL' && !matchFromDash.invoiceId);

    if (isOptA && !matchFromDash?.invoiceId) {
      setActiveManualRxId(rxId);
      if (catalogMedicines.length === 0) {
        receptionService
          .getStockOverview({ limit: 500 })
          .then((res) => setCatalogMedicines(res?.items || []))
          .catch(() => {});
      }
      return;
    }
    setActiveDispenseRxId(rxId);
  };

  const openPrescriptionCard = (rx) => {
    if (!rx?._id) return;
    if (rx.prescriptionMethod === 'MANUAL_DIGITAL' && !rx.invoiceId) {
      setActiveManualRxId(rx._id);
      if (catalogMedicines.length === 0) {
        receptionService
          .getStockOverview({ limit: 500 })
          .then((res) => setCatalogMedicines(res?.items || []))
          .catch(() => {});
      }
      return;
    }
    setActiveDispenseRxId(rx._id);
  };

  const loadDashboard = useCallback(async (activeFilter = dateFilter) => {
    setLoading(true);
    setError('');
    try {
      const data = await receptionService.getDashboard(buildDateFilterQueryParams(activeFilter));
      setMetrics(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load reception dashboard.');
    } finally {
      setLoading(false);
    }
  }, [dateFilter]);

  useEffect(() => {
    loadDashboard(dateFilter);
  }, [loadDashboard, dateFilter]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadDashboard(dateFilter);
    socket.on('queue:updated', refresh);
    socket.on('payment:confirmed', refresh);
    socket.on('stock:updated', refresh);
    socket.on('notification:new', refresh);
    socket.on('lab:request_created', refresh);
    socket.on('pharmacy:prescription_created', refresh);
    socket.on('pharmacy:prescription_paid', refresh);
    socket.on('pharmacy:prescription_dispensed', refresh);
    socket.on('pharmacy:prescription_oos', refresh);
    return () => {
      socket.off('queue:updated', refresh);
      socket.off('payment:confirmed', refresh);
      socket.off('stock:updated', refresh);
      socket.off('notification:new', refresh);
      socket.off('lab:request_created', refresh);
      socket.off('pharmacy:prescription_created', refresh);
      socket.off('pharmacy:prescription_paid', refresh);
      socket.off('pharmacy:prescription_dispensed', refresh);
      socket.off('pharmacy:prescription_oos', refresh);
    };
  }, [socketCtx?.socket, loadDashboard, dateFilter]);

  const handleQuickSearch = async (e) => {
    e.preventDefault();
    if (!quickQuery.trim()) {
      setQuickResults([]);
      return;
    }
    try {
      const data = await receptionService.searchPatients({ q: quickQuery.trim(), limit: 5 });
      setQuickResults(data.patients || []);
    } catch {
      setQuickResults([]);
    }
  };

  const openReceipt = async (receiptId) => {
    if (!receiptId) return;
    try {
      const rcp = await receptionService.getReceipt(receiptId);
      setReceipt(rcp);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load receipt details.');
    }
  };

  const handleDownloadPdf = async (receiptId, receiptNumber) => {
    try {
      const blob = await receptionService.downloadReceiptPdf(receiptId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${receiptNumber || 'receipt'}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to download PDF receipt.');
    }
  };

  const cc = metrics.commandCenter || {};
  const ps = cc.patientStats || {};
  const fs = metrics.financialStats || {};
  const policy = metrics.reportingPolicy || {};
  const currency = fs.currency || cc.currency || 'ETB';
  const pendingAlerts = metrics.pendingPaymentAlerts || [];

  const trendSeriesMap = useMemo(() => {
    const daily = (metrics.dailyTransactionTrends || []).map((d) => ({
      label: d.date?.slice(5) || d.date,
      value: Number(d.revenue || 0),
      transactions: Number(d.transactions || 0),
    }));
    return {
      daily,
      weekly: daily,
      monthly: daily,
      yearly: daily,
    };
  }, [metrics.dailyTransactionTrends]);

  const trendSpark = trendSeriesMap.daily.slice(-7).map((d) => Number(d.value) || 0);

  const primaryRxKpis = [
    {
      label: 'New Prescriptions',
      value: fs.newPrescriptionsCount ?? fs.pendingPrescriptionsCount ?? 0,
      sub: 'Awaiting payment & review',
      icon: Pill,
      color: 'amber',
      variant: 'floating',
      isAlert: (fs.newPrescriptionsCount ?? fs.pendingPrescriptionsCount ?? 0) > 0,
      actionLabel: 'Open New Rx →',
      to: '/reception/dispensing?paymentStatus=UNPAID&dispenseStatus=PENDING',
    },
    {
      label: 'Pending Payments',
      value: `${fs.pendingPaymentsCount ?? metrics.awaitingPaymentCount ?? 0}`,
      sub: `Open balance: ${Number(fs.pendingPaymentsAmount || 0).toFixed(2)} ${currency}`,
      icon: AlertTriangle,
      color: 'coral',
      variant: 'floating',
      isAlert: (fs.pendingPaymentsCount ?? metrics.awaitingPaymentCount ?? 0) > 0,
      actionLabel: 'Collect →',
      to: '/reception/cashier?status=UNPAID',
    },
    {
      label: 'Pending Dispensing',
      value: fs.pendingDispensingCount ?? fs.paidRxAwaitingDispenseCount ?? 0,
      sub: `Paid & awaiting FEFO issue`,
      icon: ShoppingBag,
      color: 'teal',
      variant: 'kpi',
      isAlert: (fs.pendingDispensingCount ?? fs.paidRxAwaitingDispenseCount ?? 0) > 0,
      actionLabel: 'Dispense →',
      to: '/reception/dispensing?paymentStatus=PAID&dispenseStatus=PENDING',
    },
    {
      label: 'Completed Visits',
      value: fs.completedVisitsToday ?? ps.completedTodayCount ?? 0,
      sub: `Dispensed today: ${fs.completedDispensingCount ?? 0}`,
      icon: CheckCircle2,
      color: 'emerald',
      variant: 'kpi',
      actionLabel: 'Completed →',
      to: '/reception/queue?status=COMPLETED',
    },
    {
      label: "Today's Pharmacy Sales",
      value: `${Number(fs.todayPharmacySalesTotal || 0).toFixed(2)} ${currency}`,
      sub: `${fs.todayPharmacySalesCount ?? 0} paid medicine order(s)`,
      icon: Wallet,
      color: 'cyan',
      variant: 'feature',
      actionLabel: 'Sales →',
      to: '/reception/cashier?category=PHARMACY&tab=payments',
    },
  ];

  const kpis = [
    {
      label: "Today's Collected Payments",
      value: `${Number(fs.todayCollectedPayments || 0).toFixed(2)} ${currency}`,
      sub: `${fs.todayTransactionsCount ?? 0} transactions today`,
      icon: Wallet,
      color: 'emerald',
      variant: 'analytical',
      sparkline: trendSpark.length >= 2 ? trendSpark : null,
      actionLabel: 'Cashier →',
      to: '/reception/cashier?tab=payments',
    },
    {
      label: policy.isRestricted ? `Collected (Last ${policy.maxDays || 7}d / Week)` : 'Weekly Collected Payments',
      value: `${Number(fs.weeklyCollectedPayments || 0).toFixed(2)} ${currency}`,
      sub: `Month window: ${Number(fs.monthlyCollectedPayments || 0).toFixed(2)} ${currency}`,
      icon: CreditCard,
      color: 'cyan',
      variant: 'kpi',
      actionLabel: 'Weekly →',
      to: '/reception/cashier?tab=payments',
    },
    {
      label: t('reception.todayRegistered'),
      value: metrics.todayRegisteredPatients,
      sub: `Yesterday: ${ps.yesterdayRegisteredPatients ?? 0} · Reg Fee: ${Number(policy.registrationFee ?? 100).toFixed(0)} ${currency}`,
      icon: Users,
      color: 'blue',
      variant: 'kpi',
      actionLabel: 'Patients →',
      to: '/reception/patients?registeredToday=true',
    },
    {
      label: "Today's Registration Payments",
      value: `${fs.todayRegistrationPaymentsCount ?? 0}`,
      sub: `${Number(fs.todayRegistrationPaymentsTotal || 0).toFixed(2)} ${currency} collected`,
      icon: Receipt,
      color: 'emerald',
      variant: 'kpi',
      actionLabel: 'Reg Fees →',
      to: '/reception/cashier?category=REGISTRATION_CONSULTATION&status=PAID',
    },
    {
      label: t('reception.waitingOpd'),
      value: metrics.waitingForOpdCount,
      sub: `Visits today: ${fs.todayVisitsCount ?? metrics.waitingForOpdCount ?? 0} · Returning: ${ps.returningVisitsToday ?? 0}`,
      icon: Clock,
      color: 'indigo',
      variant: 'kpi',
      actionLabel: 'Queue →',
      to: '/reception/queue?status=OPD_WAITING',
    },
    {
      label: t('reception.pendingLabPayments'),
      value: metrics.pendingLabPaymentsCount,
      sub: 'Lab payment gate queue',
      icon: FlaskConical,
      color: 'coral',
      variant: 'floating',
      isAlert: (metrics.pendingLabPaymentsCount ?? 0) > 0,
      actionLabel: 'Lab Pay →',
      to: '/reception/cashier?status=UNPAID&category=LABORATORY',
    },
  ];
  const pendingPrescriptions =
    metrics.activePrescriptions?.length > 0
      ? metrics.activePrescriptions
      : metrics.prescriptionsAwaitingPayment || [];

  const handleStageSelect = (stageKey) => {
    if (stageKey === 'PRESCRIPTION') navigate('/reception/dispensing');
    else if (stageKey === 'INVESTIGATION') navigate('/reception/cashier');
    else navigate('/reception/queue');
  };

  const receiptSnapshot = receipt?.printableSnapshot;

  return (
    <div className={`cc-root ${compact ? 'cc-root--compact' : ''}`} data-loaded={String(!loading)}>
      <CommandCenterHeader
        workspaceTitle={t('dashboards.reception.welcome')}
        displayName={user?.displayName || user?.username || t('roles.RECEPTIONIST')}
        roleLabel={t('roles.RECEPTIONIST')}
        subtitle={t('dashboards.reception.description')}
        compact={compact}
        onToggleDensity={() => setCompact((v) => !v)}
        role="reception"
        quickActions={[
          {
            label: 'Register Patient',
            icon: UserPlus,
            variant: 'primary',
            onClick: () => navigate('/reception/register'),
          },
          {
            label: 'Cashier',
            icon: CreditCard,
            variant: 'secondary',
            onClick: () => navigate('/reception/cashier'),
          },
          {
            label: 'Pharmacy POS',
            icon: ShoppingBag,
            variant: 'secondary',
            onClick: () => navigate('/reception/pharmacy-pos'),
          },
          {
            label: 'Queue',
            icon: Clock,
            variant: 'secondary',
            onClick: () => navigate('/reception/queue'),
          },
        ]}
        highlights={[
          {
            label: "Today's Collected",
            value: `${Number(fs.todayCollectedPayments || 0).toFixed(0)} ${currency}`,
            tone: 'green',
            icon: Wallet,
            onClick: () => navigate('/reception/cashier?tab=payments'),
          },
          {
            label: 'Pending Payments',
            value: `${fs.pendingPaymentsCount ?? metrics.awaitingPaymentCount ?? 0} unpaid`,
            tone: (fs.pendingPaymentsCount ?? metrics.awaitingPaymentCount ?? 0) > 0 ? 'red' : 'orange',
            icon: AlertTriangle,
            onClick: () => navigate('/reception/cashier?status=UNPAID'),
          },
          {
            label: 'Waiting OPD',
            value: `${metrics.waitingForOpdCount ?? 0} in queue`,
            tone: 'blue',
            icon: Clock,
            onClick: () => navigate('/reception/queue?status=OPD_WAITING'),
          },
          {
            label: 'Pending Rx',
            value: `${fs.pendingPrescriptionsCount ?? 0} orders`,
            tone: 'orange',
            icon: Pill,
            onClick: () => navigate('/reception/dispensing?paymentStatus=UNPAID&dispenseStatus=PENDING'),
          },
          {
            label: 'Lab Pay Gate',
            value: `${metrics.pendingLabPaymentsCount ?? 0} locked`,
            tone: (metrics.pendingLabPaymentsCount ?? 0) > 0 ? 'red' : 'cyan',
            icon: FlaskConical,
            onClick: () => navigate('/reception/cashier?status=UNPAID&category=LABORATORY'),
          },
        ]}
      />

      <NewPatientArrivalsSection
        department="RECEPTION"
        fallbackRoute="/reception/cashier"
        onArrivalsChange={handleArrivalsChange}
        onOpenPrescription={handleOpenPrescriptionById}
      />

      {/* Admin-Controlled Reporting Date Filter */}
      <GlassDateFilterBar
        value={dateFilter}
        onChange={setDateFilter}
        storageKey={RECEPTION_DATE_FILTER_KEY}
        defaultPreset="TODAY"
        reportingLimit={policy}
        rightActions={
          policy.isRestricted ? (
            <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
              <Lock size={12} />
              Allowed from {policy.minAllowedDate}
            </span>
          ) : null
        }
      />

      {error && (
        <GlassNotification
          type="danger"
          message={error}
          action={{ label: t('common.retry', { defaultValue: 'Retry' }), onClick: () => loadDashboard(dateFilter) }}
          onDismiss={() => setError('')}
        />
      )}

      {/* Pending Payment Notifications (OPD & Laboratory Returns) */}
      {pendingAlerts.length > 0 && (
        <DashboardSection
          title="⚠ Pending Payment – Returned Patients"
          subtitle="Patients returned from OPD or Laboratory requiring cashier settlement"
          icon={AlertTriangle}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {pendingAlerts.map((alert) => {
              const target = alert.targetRoute || '/reception/cashier';
              return (
                <div
                  key={alert._id}
                  className="glass-surface"
                  style={{
                    padding: '0.85rem 1rem',
                    borderRadius: 'var(--radius-md)',
                    borderLeft: '4px solid var(--status-warning)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.85rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 'min(240px, 100%)' }}>
                    <div style={{ fontWeight: 800, fontSize: '0.94rem', color: 'var(--status-warning)' }}>
                      {alert.titleEn}
                    </div>
                    <div style={{ fontSize: '0.84rem', marginTop: '0.2rem' }}>{alert.messageEn}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                      {alert.relatedPatientId?.fullName && (
                        <>
                          <strong>{alert.relatedPatientId.fullName}</strong> ({alert.relatedPatientId.patientCode}) ·{' '}
                        </>
                      )}
                      {alert.relatedVisitId?.visitNumber && <span>{alert.relatedVisitId.visitNumber} · </span>}
                      <span>{new Date(alert.createdAt).toLocaleString()}</span>
                    </div>
                  </div>
                  <GlassButton
                    size="sm"
                    leftIcon={<CreditCard size={15} />}
                    onClick={() => navigate(target)}
                  >
                    {t('cashier.collectPayment')}
                  </GlassButton>
                </div>
              );
            })}
          </div>
        </DashboardSection>
      )}

      {/* Prominent Top Glowing NEW PRESCRIPTION Notifications (excludes prescriptions already integrated into Incoming Requests above) */}
      {pendingPrescriptions.filter((rx) => !arrivalRxIds.includes(String(rx._id))).length > 0 && (
        <DashboardSection
          title="Incoming OPD Prescriptions — Payment & Dispensing"
          subtitle="Click any prescription notification to review medicines, collect payment, and dispense with one click"
          icon={Pill}
          badge={`${pendingPrescriptions.filter((rx) => !arrivalRxIds.includes(String(rx._id))).length} Active`}
          headerRight={
            <GlassButton size="sm" variant="secondary" onClick={() => navigate('/reception/dispensing')}>
              Open Dispensing Queue
            </GlassButton>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            {pendingPrescriptions
              .filter((rx) => !arrivalRxIds.includes(String(rx._id)))
              .map((rx) => {
              const rxPaid = rx.invoiceId?.status === 'PAID' || rx.paymentStatus === 'PAID';
              const isManualOptionA = rx.prescriptionMethod === 'MANUAL_DIGITAL' && !rx.invoiceId;
              const statusLabel = rxPaid
                ? 'READY TO DISPENSE'
                : isManualOptionA
                  ? `OPTION A · ${String(rx.workflowStatus || 'SENT_TO_RECEPTION').replace(/_/g, ' ')}`
                  : 'NEW PRESCRIPTION';
              const summaryText = (rx.items || []).length > 0
                ? (rx.items || [])
                    .map((it) => `${it.medicineName} × ${it.quantity}${it.unitPrice || it.medicineId?.sellingPrice ? ` (${Number(it.unitPrice ?? it.medicineId?.sellingPrice ?? 0).toFixed(0)} ${currency})` : ''}`)
                    .join(' · ')
                : Array.isArray(rx.selectedMedicines) && rx.selectedMedicines.length > 0
                  ? rx.selectedMedicines
                      .map((sm) => `${sm.medicineName} × ${sm.requestedQty || 1} (${Number(sm.sellingPriceAtCheck || 0).toFixed(0)} ${currency})`)
                      .join(' · ')
                  : rx.manualText
                    ? rx.manualText.replace(/\s+/g, ' ').slice(0, 120)
                    : 'Open to review doctor instructions';
              return (
                <div
                  key={rx._id}
                  onClick={() => openPrescriptionCard(rx)}
                  className={`rx-glow-banner ${rxPaid ? 'rx-glow-banner--paid' : ''}`.trim()}
                >
                  <div style={{ flex: 1, minWidth: 'min(240px, 100%)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span className={`rx-new-tag ${rxPaid ? 'rx-new-tag--paid' : ''}`.trim()}>
                        <Sparkles size={11} />
                        {statusLabel}
                      </span>
                      <strong style={{ fontSize: '0.96rem' }}>
                        {rx.patientId?.fullName || 'Patient'} ({rx.patientId?.patientCode || '—'})
                      </strong>
                      <code>{rx.prescriptionNumber}</code>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                      Visit {rx.visitId?.visitNumber || '—'} · Dr. {rx.doctorId?.displayName || rx.doctorId?.username || rx.prescribingDoctorName || 'OPD'} ·{' '}
                      {new Date(rx.issuedAt || rx.createdAt).toLocaleString()}
                    </div>
                    <div style={{ fontSize: '0.8rem', marginTop: '0.3rem' }}>
                      {summaryText}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <span className="tabular-nums" style={{ fontWeight: 900, fontSize: '0.98rem', color: rxPaid ? 'var(--status-success)' : 'var(--status-warning)' }}>
                      {isManualOptionA && Number(rx.totalAmount || 0) === 0
                        ? 'POS Checkout'
                        : `${Number(rx.totalAmount || 0).toFixed(2)} ${currency}`}
                    </span>
                    <GlassButton
                      type="button"
                      size="sm"
                      className={rxPaid ? 'rx-dispense-cta' : ''}
                      leftIcon={rxPaid ? <Pill size={14} /> : isManualOptionA ? <ShoppingBag size={14} /> : <CreditCard size={14} />}
                      onClick={(e) => {
                        e.stopPropagation();
                        openPrescriptionCard(rx);
                      }}
                    >
                      {rxPaid
                        ? 'Dispense Medicines'
                        : isManualOptionA
                          ? 'Review & Open Pharmacy POS'
                          : 'Review, Pay & Dispense'}
                    </GlassButton>
                  </div>
                </div>
              );
            })}
          </div>
        </DashboardSection>
      )}

      {/* Primary 5 Clickable Reception Pharmacy & Visit Cards */}
      <div className="rx-five-kpi-grid">
        {primaryRxKpis.map((kpi) => (
          <GlassStatCard
            key={kpi.label}
            title={kpi.label}
            value={loading && !metrics.financialStats ? '—' : kpi.value}
            subtitle={kpi.sub}
            icon={kpi.icon}
            color={kpi.color}
            variant={kpi.variant}
            isAlert={kpi.isAlert}
            actionLabel={kpi.actionLabel}
            onClick={() => navigate(kpi.to)}
          />
        ))}
      </div>

      {/* Additional Front-Office Metrics */}
      <div className="cc-kpi-row">
        {kpis.map((kpi) => (
          <GlassStatCard
            key={kpi.label}
            title={kpi.label}
            value={loading && !metrics ? '—' : kpi.value}
            subtitle={kpi.sub}
            icon={kpi.icon}
            color={kpi.color}
            variant={kpi.variant}
            sparkline={kpi.sparkline}
            isAlert={kpi.isAlert}
            actionLabel={kpi.actionLabel}
            onClick={() => navigate(kpi.to)}
          />
        ))}
      </div>

      {/* Daily Transaction Trends + Payment Distribution & Settlement Progress */}
      <div className="cc-main-split">
        <InteractiveAreaRevenueChart
          title="Reception Daily Transaction Trends"
          currency={currency}
          seriesMap={trendSeriesMap}
          initialPeriod="daily"
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <CircularProgressRing
            title="Cashier Settlement Ratio"
            value={fs.completedPaymentsCount ?? 0}
            max={Math.max(1, (fs.completedPaymentsCount ?? 0) + (fs.pendingPaymentsCount ?? metrics.awaitingPaymentCount ?? 0))}
            subtitle={`${fs.pendingPaymentsCount ?? metrics.awaitingPaymentCount ?? 0} unpaid invoice(s) remaining`}
            accent="var(--wf-completed)"
            onClick={() => navigate('/reception/cashier?status=UNPAID')}
          />
          <GlassDonutChart
            title="Payment Status Split"
            subtitle="Collected payments vs open balance"
            valueSuffix={currency}
            data={[
              { label: 'Collected Period', value: Number(fs.periodCollectedPayments || fs.todayCollectedPayments || 0) },
              { label: 'Pending Balance', value: Number(fs.pendingPaymentsAmount || 0) },
            ]}
          />
        </div>
      </div>

      {/* 7-Stage Live Clinical Workflow Progress */}
      {cc.patientFlowStages && (
        <PatientFlowPipeline
          flow={cc.patientFlowStages}
          onStageSelect={handleStageSelect}
        />
      )}

      {/* Quick Returning Patient Lookup */}
      <DashboardSection
        title={t('reception.openPatientSearch')}
        subtitle="Instant lookup by Patient ID (BMC-...), full name, or phone before creating duplicate records"
        icon={Search}
      >
        <form
          onSubmit={handleQuickSearch}
          style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}
        >
          <div style={{ flex: 1, minWidth: 'min(240px, 100%)' }}>
            <GlassInput
              placeholder={t('reception.quickSearchPlaceholder')}
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              leftIcon={<Search size={16} />}
            />
          </div>
          <GlassButton type="submit">{t('common.search')}</GlassButton>
        </form>

        {quickResults.length > 0 && (
          <div style={{ marginTop: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {quickResults.map((p) => (
              <div
                key={p._id}
                className="glass-surface"
                style={{
                  padding: '0.7rem 0.9rem',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.75rem',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <span style={{ fontWeight: 700 }}>{p.fullName}</span>{' '}
                  <span className="glass-sidebar__badge">{p.patientCode}</span>
                  {p.currentStatus && (
                    <span className="glass-sidebar__badge" style={{ marginLeft: '0.35rem' }}>
                      {p.currentStatus.label}
                    </span>
                  )}
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {p.phone} · Registered: {new Date(p.registrationDate || p.createdAt).toLocaleDateString()} · Last Visit:{' '}
                    {p.roleSummary?.lastVisitDate ? new Date(p.roleSummary.lastVisitDate).toLocaleDateString() : 'None'}
                  </div>
                  {p.roleSummary?.previousVisitSummary && (
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                      {p.roleSummary.previousVisitSummary}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <GlassButton
                    size="sm"
                    variant="primary"
                    disabled={Boolean(p.roleSummary?.hasActiveVisit) || Boolean(p.roleSummary?.hasUnpaidInitialRegistration)}
                    onClick={() => navigate(`/reception/patients?selected=${p._id}&reactivate=true`)}
                  >
                    {p.roleSummary?.hasActiveVisit ? 'Active Visit' : 'Reactivate Patient Card'}
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    variant="secondary"
                    onClick={() => navigate(`/reception/patients?selected=${p._id}`)}
                  >
                    {t('patients.openProfile')}
                  </GlassButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </DashboardSection>

      {/* Main Split: Left Transactions & Visits | Right Appointments Timeline */}
      <div className="cc-main-split">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <RecentTransactionsTable
            transactions={metrics.recentTransactions || []}
            currency={currency}
            onViewReceipt={(receiptId) => openReceipt(receiptId)}
          />

          <RecentPatientActivityTable
            visits={cc.recentPatientActivity || []}
            onOpenPatient={(visit) => {
              if (visit.patientId?._id) {
                navigate(`/reception/patients?selected=${visit.patientId._id}`);
              }
            }}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <AppointmentsCommandCard
            summary={cc.appointmentsSummary || {}}
            canManage={false}
            onOpenAppointments={() => navigate('/reception/appointments')}
            onSelectStatus={(status) => navigate(`/reception/appointments?status=${status}`)}
            onSelectAppointment={(apt) =>
              navigate(`/reception/appointments?q=${encodeURIComponent(apt.appointmentNumber || '')}`)
            }
          />

          {cc.clinicalOperations && (
            <DashboardSection
              title="Dispensary & Queue Status"
              subtitle="Live medicine collection and OPD throughput"
              icon={Pill}
              collapsible={false}
            >
              <div className="cc-two-col">
                <div
                  className="glass-surface glass-card--interactive"
                  style={{ padding: '0.65rem', borderRadius: 'var(--radius-md)' }}
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate('/reception/dispensing?paymentStatus=PAID&dispenseStatus=PENDING')}
                >
                  <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Paid Rx Awaiting Dispensing</div>
                  <div className="tabular-nums" style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--accent-secondary)' }}>
                    {cc.clinicalOperations.pharmacy?.awaitingCollection ?? 0}
                  </div>
                </div>
                <div
                  className="glass-surface glass-card--interactive"
                  style={{ padding: '0.65rem', borderRadius: 'var(--radius-md)' }}
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate('/reception/dispensing?dispenseStatus=DISPENSED')}
                >
                  <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Dispensed Prescriptions</div>
                  <div className="tabular-nums" style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--status-success)' }}>
                    {cc.clinicalOperations.pharmacy?.dispensedPrescriptions ?? 0}
                  </div>
                </div>
              </div>
            </DashboardSection>
          )}
        </div>
      </div>

      {/* Permitted Read-Only Drug Stock Availability (expiry alerts restricted to Admin Dashboard) */}
      {cc.inventoryAlerts && (
        <InventoryIntelligencePanel
          inventory={cc.inventoryAlerts}
          canAddStock={false}
          showExpiry={false}
          onViewStock={() => navigate('/reception/stock')}
          onMetricSelect={(avail) => navigate(`/reception/stock?availability=${avail}`)}
        />
      )}

      {/* Recent Registrations & Front-Desk Notifications */}
      <div className="cc-two-col">
        <RecentRegistrationsTable
          registrations={cc.recentRegistrations || []}
          onOpenPatient={(pt) => navigate(`/reception/patients?selected=${pt._id}`)}
        />
        <SystemNotificationsPanel
          notifications={cc.recentNotifications || []}
          onOpenRoute={(route) => navigate(route)}
        />
      </div>

      {/* Receipt Preview Modal directly from Transaction Table */}
      <GlassModal
        isOpen={Boolean(receipt)}
        onClose={() => setReceipt(null)}
        title={t('cashier.receiptTitle')}
        closeLabel={t('common.close')}
      >
        {receiptSnapshot && (
          <div className="printable-receipt" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', borderBottom: '1px solid var(--glass-border)', paddingBottom: '0.75rem' }}>
              <BetezataLogo variant="icon" size="print" alt={receiptSnapshot.clinicNameEn} />
              <div>
                <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>{receiptSnapshot.clinicNameEn}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {t('cashier.receiptNumber')}: {receiptSnapshot.receiptNumber} · {t('cashier.invoiceNumber')}: {receiptSnapshot.invoiceNumber}
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '0.45rem', fontSize: '0.84rem' }}>
              <div><strong>{t('patients.patientId')}:</strong> {receiptSnapshot.patientCode}</div>
              <div><strong>{t('patients.fullName')}:</strong> {receiptSnapshot.patientName}</div>
              <div><strong>{t('cashier.paymentMethod')}:</strong> {receiptSnapshot.paymentMethod}</div>
              <div><strong>{t('cashier.cashierName')}:</strong> {receiptSnapshot.cashierName}</div>
              <div style={{ gridColumn: '1 / -1' }}>
                <strong>{t('cashier.paymentDate')}:</strong> {new Date(receiptSnapshot.paymentDate).toLocaleString()}
              </div>
            </div>

            <GlassTable
              columns={[
                { key: 'descriptionEn', header: 'Item' },
                { key: 'quantity', header: 'Qty' },
                {
                  key: 'lineTotal',
                  header: t('cashier.total'),
                  render: (i) => `${Number(i.lineTotal).toFixed(2)} ${receiptSnapshot.currency}`,
                },
              ]}
              rows={receiptSnapshot.items || []}
              rowKey="descriptionEn"
            />

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.25rem', fontSize: '0.88rem' }}>
              <div>{t('cashier.total')}: <strong>{Number(receiptSnapshot.totalAmount).toFixed(2)} {receiptSnapshot.currency}</strong></div>
              <div>{t('cashier.paidAmount')}: <strong>{Number(receiptSnapshot.amountPaidNow).toFixed(2)} {receiptSnapshot.currency}</strong></div>
              <div>{t('cashier.balance')}: <strong>{Number(receiptSnapshot.balanceRemaining).toFixed(2)} {receiptSnapshot.currency}</strong></div>
            </div>

            <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.4rem' }}>
              <GlassButton
                variant="secondary"
                size="sm"
                leftIcon={<Printer size={15} />}
                onClick={() => window.print()}
              >
                {t('cashier.printReceipt')}
              </GlassButton>
              <GlassButton
                size="sm"
                leftIcon={<Download size={15} />}
                onClick={() => handleDownloadPdf(receipt._id, receiptSnapshot.receiptNumber)}
              >
                {t('cashier.downloadPdf')}
              </GlassButton>
            </div>
          </div>
        )}
      </GlassModal>

      {/* Transparent Glassmorphism Option A Manual Prescription Review & Open Pharmacy POS Popup */}
      <ManualPrescriptionPreviewModal
        isOpen={Boolean(activeManualRxId)}
        prescriptionId={activeManualRxId}
        catalogMedicines={catalogMedicines}
        onClose={() => setActiveManualRxId(null)}
        onInvoiceReady={(rxId) => {
          setActiveManualRxId(null);
          setActiveDispenseRxId(rxId);
          loadDashboard(dateFilter);
        }}
        onRefresh={() => loadDashboard(dateFilter)}
      />

      {/* Transparent Glassmorphism One-Click Payment & Dispensing Popup */}
      <PrescriptionDispenseModal
        isOpen={Boolean(activeDispenseRxId)}
        prescriptionId={activeDispenseRxId}
        onClose={() => setActiveDispenseRxId(null)}
        onSuccess={() => loadDashboard(dateFilter)}
      />
    </div>
  );
}
