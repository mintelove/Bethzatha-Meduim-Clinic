import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  FileDown,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  Users,
  Wallet,
  CreditCard,
  TrendingUp,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Filter,
} from 'lucide-react';
import {
  GlassPanel,
  GlassCard,
  GlassButton,
  GlassSelect,
  GlassTable,
  GlassNotification,
} from '../../components/glass';
import GlassDateFilterBar from '../../components/glass/GlassDateFilterBar';
import { buildDateFilterQueryParams, getClinicTodayYmd } from '../../utils/dateFilter';
import { adminService } from '../../services/admin.service';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import {
  A4FinancialPrintHeader,
  A4FinancialPrintFooter,
  A4OrientationSelector,
  triggerA4BrowserPrint,
} from '../../components/print/A4FinancialPrintHeader';

const OPS_TYPES = [
  { value: 'PATIENT_REGISTRATION', label: 'Patient Registration Report' },
  { value: 'PATIENT_VISIT', label: 'Patient Visit Report' },
  { value: 'OPD_CONSULTATION', label: 'OPD Consultation Report' },
  { value: 'LABORATORY', label: 'Laboratory Report' },
  { value: 'RADIOLOGY', label: 'Radiology Report' },
  { value: 'MEDICINE_DISPENSING', label: 'Medicine Dispensing Report' },
  { value: 'INVENTORY', label: 'Inventory Batch Report' },
  { value: 'USER_ACTIVITY', label: 'User Activity Report' },
];

const CATEGORY_LABELS = {
  REGISTRATION_CONSULTATION: 'Registration & Consultation',
  LABORATORY: 'Laboratory',
  ULTRASOUND: 'Ultrasound',
  PHARMACY: 'Clinic Pharmacy',
  PHARMACY_WALK_IN: 'Walk-In Pharmacy',
  MIXED: 'Mixed Services',
};

const BAR_COLORS = [
  'linear-gradient(90deg, #00D9FF 0%, #39FF88 100%)',
  'linear-gradient(90deg, #168BFF 0%, #00D9FF 100%)',
  'linear-gradient(90deg, #39FF88 0%, #FACC15 100%)',
  'linear-gradient(90deg, #8B5CF6 0%, #00D9FF 100%)',
  'linear-gradient(90deg, #FF8C24 0%, #FACC15 100%)',
];

const fmtMoney = (val, c = 'ETB') =>
  `${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${c}`;

const fmtDateTime = (d) => {
  if (!d) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(d));
  } catch {
    return new Date(d).toISOString().slice(0, 16).replace('T', ' ');
  }
};

const slugify = (s) =>
  String(s || 'all')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'all';

export default function FinancialOperationalReportsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const defaultDateFilter = useCallback(() => {
    const todayStr = getClinicTodayYmd();
    return {
      preset: 'THIS_MONTH',
      singleDate: todayStr,
      startDate: todayStr,
      endDate: todayStr,
    };
  }, []);

  const [mode, setMode] = useState(() => searchParams.get('tab') || 'FINANCE');
  const [finSection, setFinSection] = useState(() => searchParams.get('section') || 'ALL');
  const [receptionistId, setReceptionistId] = useState(() => searchParams.get('receptionistId') || 'ALL');
  const [paymentMethod, setPaymentMethod] = useState(() => searchParams.get('paymentMethod') || 'ALL');
  const [txStatus, setTxStatus] = useState(() => searchParams.get('status') || 'ALL');
  const [opsType, setOpsType] = useState(() => searchParams.get('type') || 'PATIENT_REGISTRATION');
  const [dateFilter, setDateFilter] = useState(() => {
    const todayStr = getClinicTodayYmd();
    return {
      preset: searchParams.get('preset') || 'THIS_MONTH',
      singleDate: todayStr,
      startDate: todayStr,
      endDate: todayStr,
    };
  });

  useEffect(() => {
    const nextTab = searchParams.get('tab');
    const nextSection = searchParams.get('section');
    const nextType = searchParams.get('type');
    const nextPreset = searchParams.get('preset');
    const nextRec = searchParams.get('receptionistId');
    if (nextTab) setMode(nextTab);
    if (nextSection) setFinSection(nextSection);
    if (nextType) setOpsType(nextType);
    if (nextPreset) setDateFilter((prev) => ({ ...prev, preset: nextPreset }));
    if (nextRec) setReceptionistId(nextRec);
  }, [searchParams]);

  const [finReport, setFinReport] = useState(null);
  const [opsReport, setOpsReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState('');
  const [printOrientation, setPrintOrientation] = useState('landscape');
  const [error, setError] = useState('');

  const buildFinanceQuery = useCallback(
    () => ({
      ...buildDateFilterQueryParams(dateFilter),
      section: finSection,
      receptionistId,
      paymentMethod,
      status: txStatus,
    }),
    [dateFilter, finSection, receptionistId, paymentMethod, txStatus]
  );

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (mode === 'FINANCE') {
        const res = await adminService.getFinancialReport(buildFinanceQuery());
        setFinReport(res);
      } else {
        const res = await adminService.getOperationalReport({
          ...buildDateFilterQueryParams(dateFilter),
          type: opsType,
        });
        setOpsReport(res);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load report.');
    } finally {
      setLoading(false);
    }
  }, [mode, buildFinanceQuery, dateFilter, opsType]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleResetFilters = () => {
    setReceptionistId('ALL');
    setPaymentMethod('ALL');
    setTxStatus('ALL');
    setFinSection('ALL');
    setDateFilter(defaultDateFilter());
  };

  const handleExport = async (format) => {
    setExporting(format);
    setError('');
    try {
      const orientationParam = format === 'pdf' ? { orientation: printOrientation } : {};
      const blob =
        mode === 'FINANCE'
          ? await adminService.downloadFinancialReport({ ...buildFinanceQuery(), ...orientationParam }, format)
          : await adminService.downloadOperationalReport(
              { ...buildDateFilterQueryParams(dateFilter), type: opsType, ...orientationParam },
              format
            );

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      if (mode === 'FINANCE') {
        const recSlug =
          receptionistId === 'ALL'
            ? 'all-receptionists'
            : slugify(
                finReport?.selectedReceptionist?.username ||
                  finReport?.selectedReceptionist?.name ||
                  receptionistId
              );
        const start = finReport?.dateWindow?.startDate || 'start';
        const end = finReport?.dateWindow?.endDate || 'present';
        a.download = `bethzatha-financial-report-${recSlug}-${start}_to_${end}.${format}`;
      } else {
        a.download = `${opsType.toLowerCase()}.${format}`;
      }
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.response?.data?.message || `Export failed (${format}).`);
    } finally {
      setExporting('');
    }
  };

  const c = finReport?.currency || 'ETB';
  const ov = finReport?.overall || {};
  const lab = finReport?.laboratory || {};
  const ultra = finReport?.ultrasound || {};
  const med = finReport?.medicine || {};
  const transactions = ov.cashierTransactions || [];
  const methods = ov.summaryByMethod || [];
  const categories = ov.revenueByCategory || [];
  const receptionists = ov.breakdownByReceptionist || [];
  const dailyTrend = ov.dailyTrend || [];

  const receptionistSelectOptions = useMemo(() => {
    const base = [{ value: 'ALL', label: 'All Receptionists (Default)' }];
    const opts = (finReport?.receptionistOptions || []).map((u) => ({
      value: u.id,
      label: `${u.displayName} (@${u.username} · #${u.shortId}) — ${u.txCount} tx`,
    }));
    return [...base, ...opts];
  }, [finReport?.receptionistOptions]);

  const methodSelectOptions = useMemo(() => {
    const base = [{ value: 'ALL', label: 'All Payment Methods' }];
    const list = finReport?.availablePaymentMethods || [
      'CASH',
      'TELEBIRR',
      'CBE_BIRR',
      'BANK_TRANSFER',
      'POS_CARD',
      'INSURANCE',
    ];
    return [...base, ...list.map((m) => ({ value: m, label: m }))];
  }, [finReport?.availablePaymentMethods]);

  const statusSelectOptions = [
    { value: 'ALL', label: 'All Statuses' },
    { value: 'COMPLETED', label: 'Completed / Paid' },
    { value: 'REVERSED', label: 'Reversed' },
  ];

  const hasActiveFilters =
    receptionistId !== 'ALL' ||
    paymentMethod !== 'ALL' ||
    txStatus !== 'ALL' ||
    finSection !== 'ALL';

  const maxDailyValue = useMemo(
    () => Math.max(1, ...dailyTrend.map((d) => Number(d.value || 0))),
    [dailyTrend]
  );

  const txCols = [
    {
      key: 'paymentNumber',
      header: 'Transaction ID',
      render: (r) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
          <code style={{ fontWeight: 700, fontSize: '0.78rem' }}>{r.paymentNumber}</code>
          <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{r.invoiceNumber || '—'}</span>
        </div>
      ),
    },
    {
      key: 'collectedAt',
      header: 'Date & Time',
      render: (r) => <span style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>{fmtDateTime(r.collectedAt)}</span>,
    },
    {
      key: 'patient',
      header: 'Patient',
      render: (r) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
          <strong style={{ fontSize: '0.82rem' }}>{r.patient || '—'}</strong>
          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{r.patientCode || '—'}</span>
        </div>
      ),
    },
    {
      key: 'cashier',
      header: 'Receptionist / Cashier',
      render: (r) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
          <span style={{ fontWeight: 700, fontSize: '0.8rem' }}>{r.cashier || '—'}</span>
          <span style={{ fontSize: '0.68rem', color: 'var(--accent-primary)' }}>
            {r.receptionistUsername ? `@${r.receptionistUsername}` : ''}
            {r.receptionistId ? ` · #${r.receptionistId.slice(-6).toUpperCase()}` : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Payment Type',
      render: (r) => (
        <span className="glass-sidebar__badge" style={{ fontSize: '0.68rem' }}>
          {CATEGORY_LABELS[r.category] || r.category || '—'}
        </span>
      ),
    },
    {
      key: 'paymentMethod',
      header: 'Method',
      render: (r) => <span style={{ fontWeight: 600, fontSize: '0.78rem' }}>{r.paymentMethod}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <span
          className="glass-sidebar__badge"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.25rem',
            color: r.status === 'REVERSED' ? 'var(--status-danger)' : 'var(--status-success)',
            borderColor: r.status === 'REVERSED' ? 'rgba(244,63,94,0.4)' : 'rgba(16,185,129,0.4)',
          }}
        >
          {r.status === 'REVERSED' ? <XCircle size={12} /> : <CheckCircle2 size={12} />}
          {r.status}
        </span>
      ),
    },
    {
      key: 'amount',
      header: `Amount (${c})`,
      render: (r) => (
        <strong
          className="tabular-nums"
          style={{
            color: r.status === 'REVERSED' ? 'var(--status-danger)' : 'var(--status-success)',
            whiteSpace: 'nowrap',
          }}
        >
          {Number(r.amount || 0).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
        </strong>
      ),
    },
  ];

  const receptionistCols = [
    {
      key: 'receptionistName',
      header: 'Receptionist / Cashier',
      render: (r) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
          <strong>{r.receptionistName}</strong>
          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
            @{r.username || 'staff'} · #{String(r.receptionistId || '').slice(-6).toUpperCase()}
          </span>
        </div>
      ),
    },
    { key: 'totalTransactions', header: 'Total Tx' },
    { key: 'completedCount', header: 'Paid Tx' },
    { key: 'reversedCount', header: 'Reversed' },
    {
      key: 'totalRevenue',
      header: `Collected (${c})`,
      render: (r) => (
        <strong className="tabular-nums" style={{ color: 'var(--status-success)' }}>
          {fmtMoney(r.totalRevenue, c)}
        </strong>
      ),
    },
    {
      key: 'sharePct',
      header: 'Share',
      render: (r) => (
        <span className="tabular-nums" style={{ fontWeight: 700 }}>
          {Number(r.sharePct || 0).toFixed(1)}%
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Filter',
      render: (r) => (
        <GlassButton
          size="sm"
          variant={receptionistId === r.receptionistId ? 'primary' : 'ghost'}
          onClick={() =>
            setReceptionistId((prev) => (prev === r.receptionistId ? 'ALL' : r.receptionistId))
          }
        >
          {receptionistId === r.receptionistId ? 'Showing' : 'View Only'}
        </GlassButton>
      ),
    },
  ];

  const labBreakdownCols = [
    { key: 'testName', header: 'Laboratory / Radiology Test' },
    { key: 'quantity', header: 'Quantity' },
    {
      key: 'collectedRevenue',
      header: `Collected Revenue (${c})`,
      render: (r) => fmtMoney(r.collectedRevenue, c),
    },
  ];

  const medBreakdownCols = [
    { key: 'medicineName', header: 'Medicine' },
    { key: 'quantity', header: 'Units Paid' },
    {
      key: 'collectedRevenue',
      header: `Collected Revenue (${c})`,
      render: (r) => fmtMoney(r.collectedRevenue, c),
    },
  ];

  const opsCols = (opsReport?.columns || []).map((col) => ({
    key: col.key,
    header: col.label,
    render: (r) => String(r[col.key] ?? '—'),
  }));

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.SYSTEM_ADMIN'), t('nav.financialReports')]}
        title="Financial & Operational Reports"
        description="Receptionist-attributed collected payments reconciled strictly from backend transactions — exports match active filters."
        actions={
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <GlassButton
              size="sm"
              variant={mode === 'FINANCE' ? 'primary' : 'secondary'}
              onClick={() => setMode('FINANCE')}
            >
              Financial Reports
            </GlassButton>
            <GlassButton
              size="sm"
              variant={mode === 'OPERATIONAL' ? 'primary' : 'secondary'}
              onClick={() => setMode('OPERATIONAL')}
            >
              Operational Reports
            </GlassButton>
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<TrendingUp size={14} />}
              onClick={() => navigate('/admin/reports/drug-stock-profit')}
            >
              Profit Gain from Drug Stock
            </GlassButton>
          </div>
        }
      />

      <div className="a4-no-print">
      <GlassDateFilterBar
        value={dateFilter}
        onChange={setDateFilter}
        rightActions={
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <A4OrientationSelector value={printOrientation} onChange={setPrintOrientation} />
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<Printer size={15} />}
              onClick={() => triggerA4BrowserPrint(printOrientation)}
            >
              Print
            </GlassButton>
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<FileDown size={15} />}
              disabled={exporting === 'pdf'}
              onClick={() => handleExport('pdf')}
            >
              {exporting === 'pdf' ? 'Exporting PDF...' : 'PDF'}
            </GlassButton>
            <GlassButton
              size="sm"
              leftIcon={<FileSpreadsheet size={15} />}
              disabled={exporting === 'xlsx'}
              onClick={() => handleExport('xlsx')}
            >
              {exporting === 'xlsx' ? 'Exporting Excel...' : 'Excel (.xlsx)'}
            </GlassButton>
          </div>
        }
      />
      </div>

      {error && <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />}

      <div className="a4-print-report">
        <A4FinancialPrintHeader
          reportTitle={
            mode === 'FINANCE'
              ? `Clinic Financial & Revenue Report (${finSection})`
              : opsReport?.title || 'Operational Report'
          }
          subtitle={
            mode === 'FINANCE'
              ? `Receptionist Scope: ${finReport?.selectedReceptionist?.label || 'All Receptionists'}`
              : 'Operational Analytics Report'
          }
          period={`${(mode === 'FINANCE' ? finReport?.dateWindow?.startDate : opsReport?.dateWindow?.startDate) || 'All'} to ${(mode === 'FINANCE' ? finReport?.dateWindow?.endDate : opsReport?.dateWindow?.endDate) || 'Present'} (Africa/Addis_Ababa)`}
          branch="Main Clinic"
          filtersSummary={mode === 'FINANCE' ? `${paymentMethod} · ${txStatus}` : opsType}
        />

      {mode === 'FINANCE' && (
        <>
          {/* Receptionist, Payment Method, Status & Section Filter Panel */}
          <div className="a4-no-print">
          <GlassPanel>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                flexWrap: 'wrap',
                marginBottom: '0.75rem',
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontWeight: 800, fontSize: '0.9rem' }}>
                <Filter size={15} style={{ color: 'var(--accent-primary)' }} />
                <span>Report Attribution &amp; Filters</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span
                  className="glass-sidebar__badge"
                  data-testid="active-receptionist-badge"
                  style={{
                    color: receptionistId === 'ALL' ? 'var(--accent-primary)' : 'var(--status-success)',
                    borderColor: 'var(--glass-border-strong)',
                    fontWeight: 700,
                  }}
                >
                  <Users size={12} style={{ marginRight: '0.3rem', verticalAlign: '-1px' }} />
                  {finReport?.selectedReceptionist?.label || 'All Receptionists'}
                </span>
                {hasActiveFilters && (
                  <GlassButton
                    size="sm"
                    variant="ghost"
                    leftIcon={<RotateCcw size={14} />}
                    onClick={handleResetFilters}
                  >
                    Reset Filters
                  </GlassButton>
                )}
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))',
                gap: '0.75rem',
                alignItems: 'end',
              }}
            >
              <GlassSelect
                label="Receptionist / Cashier"
                value={receptionistId}
                onChange={(e) => setReceptionistId(e.target.value)}
                options={receptionistSelectOptions}
                data-testid="receptionist-filter-select"
              />
              <GlassSelect
                label="Payment Method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                options={methodSelectOptions}
                data-testid="payment-method-filter-select"
              />
              <GlassSelect
                label="Transaction Status"
                value={txStatus}
                onChange={(e) => setTxStatus(e.target.value)}
                options={statusSelectOptions}
                data-testid="tx-status-filter-select"
              />
            </div>

            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.85rem' }}>
              {['ALL', 'OVERALL', 'LABORATORY', 'ULTRASOUND', 'MEDICINE'].map((sec) => (
                <GlassButton
                  key={sec}
                  size="sm"
                  variant={finSection === sec ? 'primary' : 'ghost'}
                  onClick={() => setFinSection(sec)}
                >
                  {sec}
                </GlassButton>
              ))}
            </div>
          </GlassPanel>
          </div>

          {/* Primary KPI Summary Cards */}
          <div className="dashboard-grid">
            <GlassCard>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Total Collected Revenue</span>
                <Wallet size={16} style={{ color: 'var(--status-success)' }} />
              </div>
              <div
                className="tabular-nums"
                data-testid="kpi-total-revenue"
                style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--status-success)' }}
              >
                {loading ? '—' : fmtMoney(ov.totalCollectedRevenue, c)}
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                Invoiced Total: {fmtMoney(ov.totalInvoicedAmount, c)}
              </div>
            </GlassCard>

            <GlassCard>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Transactions Summary</span>
                <CreditCard size={16} style={{ color: 'var(--accent-primary)' }} />
              </div>
              <div
                className="tabular-nums"
                data-testid="kpi-total-tx"
                style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--accent-primary)' }}
              >
                {loading ? '—' : `${ov.totalTransactions ?? 0} total`}
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                Paid: {ov.paidTransactionsCount ?? 0} · Reversed: {ov.reversedTransactionsCount ?? 0}
              </div>
            </GlassCard>

            <GlassCard>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Laboratory &amp; Ultrasound</span>
                <TrendingUp size={16} style={{ color: '#00D9FF' }} />
              </div>
              <div className="tabular-nums" style={{ fontSize: '1.25rem', fontWeight: 800 }}>
                {loading ? '—' : fmtMoney((lab.collectedRevenue || 0) + (ultra.collectedRevenue || 0), c)}
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                Lab: {fmtMoney(lab.collectedRevenue, c)} · US: {fmtMoney(ultra.collectedRevenue, c)}
              </div>
            </GlassCard>

            <GlassCard>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Medicine, Pending &amp; Refunds</span>
                <AlertCircle size={16} style={{ color: 'var(--status-warning)' }} />
              </div>
              <div className="tabular-nums" style={{ fontSize: '1.25rem', fontWeight: 800 }}>
                {loading ? '—' : fmtMoney(med.collectedRevenue, c)}
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--status-warning)' }}>
                Pending: {ov.pendingTransactionsCount ?? 0} · Refunds: {ov.refundsCount ?? 0} ({fmtMoney(ov.refundsTotal, c)})
              </div>
            </GlassCard>
          </div>

          {/* Visual Analytics Charts (Synced to Active Filters) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(290px, 100%), 1fr))',
              gap: '1rem',
            }}
          >
            {/* Payment Method Breakdown Bars */}
            <GlassPanel>
              <h3 style={{ fontSize: '0.95rem', fontWeight: 800, marginBottom: '0.75rem' }}>
                Revenue by Payment Method
              </h3>
              {methods.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  No completed payments in this period.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {methods.map((m, i) => (
                    <div key={m.method}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: '0.78rem',
                          marginBottom: '0.25rem',
                          gap: '0.5rem',
                        }}
                      >
                        <span style={{ fontWeight: 700 }}>
                          {m.method} <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>({m.txCount} tx)</span>
                        </span>
                        <span className="tabular-nums" style={{ fontWeight: 700 }}>
                          {fmtMoney(m.amount, c)} · {Number(m.sharePct || 0).toFixed(1)}%
                        </span>
                      </div>
                      <div
                        style={{
                          height: '8px',
                          borderRadius: '999px',
                          background: 'rgba(148, 163, 184, 0.2)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${Math.min(100, Math.max(2, Number(m.sharePct || 0)))}%`,
                            height: '100%',
                            borderRadius: '999px',
                            background: BAR_COLORS[i % BAR_COLORS.length],
                            transition: 'width 0.35s ease',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </GlassPanel>

            {/* Department / Category Breakdown Bars */}
            <GlassPanel>
              <h3 style={{ fontSize: '0.95rem', fontWeight: 800, marginBottom: '0.75rem' }}>
                Revenue by Department / Category
              </h3>
              {categories.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  No category revenue in this period.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {categories.map((cat, i) => (
                    <div key={cat.category}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: '0.78rem',
                          marginBottom: '0.25rem',
                          gap: '0.5rem',
                        }}
                      >
                        <span style={{ fontWeight: 700 }}>
                          {CATEGORY_LABELS[cat.category] || cat.category}{' '}
                          <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>({cat.txCount} tx)</span>
                        </span>
                        <span className="tabular-nums" style={{ fontWeight: 700 }}>
                          {fmtMoney(cat.amount, c)} · {Number(cat.sharePct || 0).toFixed(1)}%
                        </span>
                      </div>
                      <div
                        style={{
                          height: '8px',
                          borderRadius: '999px',
                          background: 'rgba(148, 163, 184, 0.2)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${Math.min(100, Math.max(2, Number(cat.sharePct || 0)))}%`,
                            height: '100%',
                            borderRadius: '999px',
                            background: BAR_COLORS[(i + 1) % BAR_COLORS.length],
                            transition: 'width 0.35s ease',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </GlassPanel>
          </div>

          {/* Daily Trend Mini Bar Chart */}
          {dailyTrend.length > 0 && (
            <GlassPanel>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  marginBottom: '0.75rem',
                }}
              >
                <h3 style={{ fontSize: '0.95rem', fontWeight: 800 }}>
                  Daily Collected Revenue Trend
                </h3>
                <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  Synced to {finReport?.selectedReceptionist?.label || 'All Receptionists'}
                </span>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: '0.45rem',
                  height: '128px',
                  overflowX: 'auto',
                  paddingBottom: '0.25rem',
                }}
              >
                {dailyTrend.map((d) => {
                  const pct = Math.max(6, Math.round((Number(d.value || 0) / maxDailyValue) * 100));
                  return (
                    <div
                      key={d.date}
                      title={`${d.date}: ${fmtMoney(d.value, c)} (${d.txCount} tx)`}
                      style={{
                        flex: '1 0 38px',
                        minWidth: '38px',
                        height: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'flex-end',
                        alignItems: 'center',
                        gap: '0.25rem',
                      }}
                    >
                      <span className="tabular-nums" style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>
                        {Math.round(d.value)}
                      </span>
                      <div
                        style={{
                          width: '100%',
                          maxWidth: '32px',
                          height: `${pct * 0.72}%`,
                          borderRadius: '6px 6px 2px 2px',
                          background: 'linear-gradient(180deg, #00D9FF 0%, #0E7490 100%)',
                          boxShadow: '0 0 10px rgba(0, 217, 255, 0.25)',
                        }}
                      />
                      <span style={{ fontSize: '0.64rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                        {d.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </GlassPanel>
          )}

          {/* Receptionist / Cashier Revenue Breakdown Table */}
          <GlassPanel>
            <h3 style={{ fontSize: '0.98rem', fontWeight: 800, marginBottom: '0.6rem' }}>
              Revenue Breakdown by Receptionist / Cashier
            </h3>
            <GlassTable
              columns={receptionistCols}
              rows={receptionists}
              rowKey="receptionistId"
              emptyMessage={loading ? t('common.loading') : 'No receptionist collections in this period.'}
            />
          </GlassPanel>

          {(finSection === 'ALL' || finSection === 'LABORATORY') && (
            <GlassPanel>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 800, marginBottom: '0.6rem' }}>
                Laboratory Revenue by Test Type
              </h3>
              <GlassTable
                columns={labBreakdownCols}
                rows={lab.revenueByTestType || []}
                emptyMessage="No collected laboratory test revenue in this period."
              />
            </GlassPanel>
          )}

          {(finSection === 'ALL' || finSection === 'MEDICINE') && (
            <GlassPanel>
              <h3 style={{ fontSize: '0.98rem', fontWeight: 800, marginBottom: '0.6rem' }}>
                Medicine Revenue by Medicine
              </h3>
              <GlassTable
                columns={medBreakdownCols}
                rows={med.revenueByMedicine || []}
                emptyMessage="No collected medicine revenue in this period."
              />
            </GlassPanel>
          )}

          {(finSection === 'ALL' ||
            finSection === 'OVERALL' ||
            finSection === 'LABORATORY' ||
            finSection === 'ULTRASOUND' ||
            finSection === 'MEDICINE') && (
            <GlassPanel>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  marginBottom: '0.65rem',
                }}
              >
                <h3 style={{ fontSize: '0.98rem', fontWeight: 800 }}>
                  Detailed Transaction Ledger ({transactions.length})
                </h3>
                <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  Each row shows the actual backend processor account
                </span>
              </div>
              <GlassTable
                columns={txCols}
                rows={transactions}
                rowKey="paymentNumber"
                emptyMessage={loading ? t('common.loading') : 'No cashier transactions match the selected filters.'}
              />
            </GlassPanel>
          )}
        </>
      )}

      {mode === 'OPERATIONAL' && (
        <GlassPanel>
          <div style={{ maxWidth: '380px', marginBottom: '1rem' }}>
            <GlassSelect
              label="Operational Report"
              value={opsType}
              onChange={(e) => setOpsType(e.target.value)}
              options={OPS_TYPES}
            />
          </div>

          {opsReport && (
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
              <span className="glass-sidebar__badge" style={{ fontWeight: 700 }}>
                {opsReport.title}
              </span>
              {Object.entries(opsReport.summary || {}).map(([k, v]) => (
                <span key={k} className="glass-sidebar__badge">
                  {k}: {String(v)}
                </span>
              ))}
            </div>
          )}

          <GlassTable
            columns={opsCols}
            rows={opsReport?.rows || []}
            emptyMessage={loading ? t('common.loading') : 'No records match this filter.'}
          />
        </GlassPanel>
      )}
      <A4FinancialPrintFooter
        reportTitle={mode === 'FINANCE' ? 'Clinic Financial & Revenue Report' : opsReport?.title || 'Operational Report'}
      />
      </div>
    </PageContent>
  );
}
