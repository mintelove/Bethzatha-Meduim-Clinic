import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  ShoppingBag,
  Package,
  Receipt,
  Search,
  FileDown,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Database,
  Layers,
  ArrowLeft,
} from 'lucide-react';
import {
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassModal,
  GlassNotification,
  GlassStatCard,
} from '../../components/glass';
import GlassDateFilterBar from '../../components/glass/GlassDateFilterBar';
import { buildDateFilterQueryParams, getClinicTodayYmd } from '../../utils/dateFilter';
import { adminService } from '../../services/admin.service';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  A4FinancialPrintHeader,
  A4FinancialPrintFooter,
  A4OrientationSelector,
  triggerA4BrowserPrint,
} from '../../components/print/A4FinancialPrintHeader';

const fmtMoney = (val, currency = 'ETB') => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return 'Missing Cost';
  return `${Number(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
};

const fmtSignedMoney = (val, currency = 'ETB') => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return 'Missing Cost';
  const n = Number(val);
  const prefix = n > 0 ? '+' : '';
  return `${prefix}${n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
};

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

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'PARTIALLY_REFUNDED', label: 'Partially Refunded' },
  { value: 'REFUNDED', label: 'Refunded' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'VOIDED', label: 'Voided' },
  { value: 'MISSING_COST', label: 'Missing Cost Data' },
];

const PROFIT_STATE_OPTIONS = [
  { value: 'ALL', label: 'All Profit Outcomes' },
  { value: 'PROFIT', label: 'Profit Gain (> 0 ETB)' },
  { value: 'ZERO_PROFIT', label: 'Break-even (0 ETB)' },
  { value: 'LOSS', label: 'Loss (< 0 ETB)' },
  { value: 'MISSING_COST', label: 'Missing Historical Cost' },
];

export default function DrugStockProfitReportPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const defaultDateFilter = useCallback(() => {
    const todayStr = getClinicTodayYmd();
    return {
      preset: 'THIS_MONTH',
      singleDate: todayStr,
      startDate: todayStr,
      endDate: todayStr,
    };
  }, []);

  const [dateFilter, setDateFilter] = useState(defaultDateFilter);
  const [drugName, setDrugName] = useState('');
  const [category, setCategory] = useState('ALL');
  const [branch, setBranch] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [profitState, setProfitState] = useState('ALL');

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState('');
  const [printOrientation, setPrintOrientation] = useState('landscape');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(null);

  // Explicit legacy cost migration / audit modal
  const [migrationOpen, setMigrationOpen] = useState(false);
  const [migrationLoading, setMigrationLoading] = useState(false);
  const [migrationResult, setMigrationResult] = useState(null);

  const buildQuery = useCallback(
    () => ({
      ...buildDateFilterQueryParams(dateFilter),
      drugName: drugName.trim() || undefined,
      category,
      branch,
      status,
      profitState,
    }),
    [dateFilter, drugName, category, branch, status, profitState]
  );

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminService.getDrugStockProfitReport(buildQuery());
      setReport(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load Profit Gain from Drug Stock report.');
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleResetFilters = () => {
    setDrugName('');
    setCategory('ALL');
    setBranch('ALL');
    setStatus('ALL');
    setProfitState('ALL');
    setDateFilter(defaultDateFilter());
  };

  const handleExport = async (format) => {
    setExporting(format);
    setError('');
    try {
      const blob = await adminService.downloadDrugStockProfitReport(
        { ...buildQuery(), ...(format === 'pdf' ? { orientation: printOrientation } : {}) },
        format
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const start = report?.dateWindow?.startDate || 'start';
      const end = report?.dateWindow?.endDate || 'present';
      a.download = `bethzatha-profit-gain-from-drug-stock-${start}_to_${end}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.response?.data?.message || `Failed to export ${format.toUpperCase()} report.`);
    } finally {
      setExporting('');
    }
  };

  const handleRunMigrationAudit = async (dryRun = true) => {
    setMigrationOpen(true);
    setMigrationLoading(true);
    try {
      const res = await adminService.migrateDrugCostSnapshots({ dryRun });
      setMigrationResult(res);
      if (!dryRun) {
        setFeedback({
          type: 'success',
          message: `Cost migration completed: ${res.backfilledCount} transaction(s) backfilled from verified Purchase records, ${res.markedMissingCount} explicitly tagged Missing Cost.`,
        });
        await loadReport();
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to run historical cost audit.');
    } finally {
      setMigrationLoading(false);
    }
  };

  const s = report?.summary || {};
  const currency = s.currency || report?.currency || 'ETB';
  const rows = report?.transactions || [];
  const profitVal = Number(s.profitGainFromDrugStock || 0);
  const profitCardColor = profitVal > 0 ? 'emerald' : profitVal < 0 ? 'coral' : 'blue';

  const categoryOptions = useMemo(
    () => [
      { value: 'ALL', label: 'All Drug Categories' },
      ...(report?.availableCategories || []).map((c) => ({ value: c, label: c })),
    ],
    [report?.availableCategories]
  );

  const branchOptions = useMemo(
    () => [
      { value: 'ALL', label: 'All Branches' },
      ...(report?.availableBranches || ['Main Clinic']).map((b) => ({ value: b, label: b })),
    ],
    [report?.availableBranches]
  );

  const hasActiveFilters =
    Boolean(drugName.trim()) ||
    category !== 'ALL' ||
    branch !== 'ALL' ||
    status !== 'ALL' ||
    profitState !== 'ALL';

  const columns = [
    {
      key: 'transactionId',
      header: 'Transaction ID',
      render: (r) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
          <code style={{ fontWeight: 700, fontSize: '0.78rem' }}>{r.transactionId}</code>
          {r.referenceNumber && (
            <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
              {r.referenceNumber}
            </span>
          )}
          {r.isMultiBatchSplit && (
            <span
              className="glass-sidebar__badge"
              style={{
                fontSize: '0.64rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.2rem',
                width: 'fit-content',
                background: 'rgba(6, 182, 212, 0.14)',
                color: '#22d3ee',
              }}
              title="This drug sale drew stock across multiple batches via FEFO; each batch row uses its own purchase price."
            >
              <Layers size={10} /> Batch {r.allocationSequence}/{r.allocationBatchCount}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'transactionDate',
      header: 'Transaction Date',
      render: (r) => (
        <span style={{ fontSize: '0.76rem', whiteSpace: 'nowrap' }}>
          {fmtDateTime(r.transactionDate)}
        </span>
      ),
    },
    {
      key: 'drugName',
      header: 'Drug Name',
      render: (r) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
          <strong style={{ fontSize: '0.82rem' }}>{r.drugName}</strong>
          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
            {r.sku ? <code>{r.sku}</code> : null}
            {r.patientName && r.patientName !== '—' ? ` · ${r.patientName}` : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'drugCategory',
      header: 'Drug Category',
      render: (r) => <span style={{ fontSize: '0.78rem' }}>{r.drugCategory}</span>,
    },
    {
      key: 'batchNumber',
      header: 'Batch Number',
      render: (r) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
          <code style={{ fontSize: '0.76rem' }}>{r.batchNumber || '—'}</code>
          <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{r.branch}</span>
        </div>
      ),
    },
    {
      key: 'quantitySold',
      header: 'Qty Sold',
      render: (r) => (
        <span className="tabular-nums" style={{ fontWeight: 700, fontSize: '0.82rem' }}>
          {r.includedInProfitTotals ? r.effectiveQuantitySold : r.quantitySold}
          {r.transactionStatus === 'PARTIALLY_REFUNDED' && (
            <span style={{ display: 'block', fontSize: '0.66rem', color: 'var(--status-warning)' }}>
              orig: {r.quantitySold}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'purchasePricePerUnit',
      header: 'Purchase / Unit',
      render: (r) =>
        r.hasCostData ? (
          <span className="tabular-nums" style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
            {fmtMoney(r.purchasePricePerUnit, currency)}
          </span>
        ) : (
          <span
            className="glass-sidebar__badge"
            style={{
              background: 'var(--status-warning-bg)',
              color: 'var(--status-warning)',
              fontSize: '0.68rem',
            }}
          >
            Missing Cost
          </span>
        ),
    },
    {
      key: 'sellingPricePerUnit',
      header: 'Selling / Unit',
      render: (r) => (
        <span className="tabular-nums" style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
          {fmtMoney(r.sellingPricePerUnit, currency)}
        </span>
      ),
    },
    {
      key: 'totalPurchaseCost',
      header: 'Total Purchase Cost',
      render: (r) =>
        r.hasCostData ? (
          <span className="tabular-nums" style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
            {fmtMoney(r.totalPurchaseCost, currency)}
          </span>
        ) : (
          <span style={{ fontSize: '0.74rem', color: 'var(--status-warning)', fontWeight: 600 }}>
            Missing
          </span>
        ),
    },
    {
      key: 'totalSellingRevenue',
      header: 'Total Selling Revenue',
      render: (r) => (
        <span className="tabular-nums" style={{ fontWeight: 700, fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
          {fmtMoney(r.totalSellingRevenue, currency)}
        </span>
      ),
    },
    {
      key: 'profitGain',
      header: 'Profit Gain from Drug Stock',
      render: (r) => {
        if (!r.hasCostData) {
          return (
            <span
              className="glass-sidebar__badge"
              style={{
                background: 'var(--status-warning-bg)',
                color: 'var(--status-warning)',
                fontSize: '0.72rem',
                fontWeight: 700,
              }}
            >
              Missing Cost Data
            </span>
          );
        }
        if (!r.includedInProfitTotals) {
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
              <span className="tabular-nums" style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 700 }}>
                0.00 {currency}
              </span>
              <span style={{ fontSize: '0.66rem', color: 'var(--status-danger)' }}>
                {r.transactionStatus === 'REFUNDED'
                  ? `Reversed (${fmtSignedMoney(r.reversedProfitAmount, currency)})`
                  : 'Excluded'}
              </span>
            </div>
          );
        }
        if (r.profitState === 'LOSS') {
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.12rem' }}>
              <strong
                className="tabular-nums"
                style={{ color: 'var(--status-danger)', fontSize: '0.82rem', whiteSpace: 'nowrap' }}
              >
                {fmtSignedMoney(r.profitGain, currency)}
              </strong>
              <span
                className="glass-sidebar__badge"
                style={{
                  background: 'rgba(244, 63, 94, 0.16)',
                  color: 'var(--status-danger)',
                  fontSize: '0.64rem',
                  width: 'fit-content',
                }}
              >
                Loss
              </span>
            </div>
          );
        }
        if (r.profitState === 'ZERO_PROFIT') {
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.12rem' }}>
              <strong
                className="tabular-nums"
                style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', whiteSpace: 'nowrap' }}
              >
                0.00 {currency}
              </strong>
              <span
                className="glass-sidebar__badge"
                style={{
                  background: 'rgba(148, 163, 184, 0.18)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.64rem',
                  width: 'fit-content',
                }}
              >
                Break-even
              </span>
            </div>
          );
        }
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
            <strong
              className="tabular-nums"
              style={{ color: 'var(--status-success)', fontSize: '0.84rem', whiteSpace: 'nowrap' }}
            >
              {fmtSignedMoney(r.profitGain, currency)}
            </strong>
            {r.profitMarginPercent !== null && (
              <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                {Number(r.profitMarginPercent).toFixed(1)}% margin
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'transactionStatus',
      header: 'Status',
      render: (r) => {
        const isCompleted = r.transactionStatus === 'COMPLETED';
        const isPartialRefund = r.transactionStatus === 'PARTIALLY_REFUNDED';
        return (
          <span
            className="glass-sidebar__badge"
            title={r.statusReason || ''}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              fontSize: '0.68rem',
              color: isCompleted
                ? 'var(--status-success)'
                : isPartialRefund
                  ? 'var(--status-warning)'
                  : 'var(--status-danger)',
              background: isCompleted
                ? 'var(--status-success-bg)'
                : isPartialRefund
                  ? 'var(--status-warning-bg)'
                  : 'rgba(244, 63, 94, 0.14)',
            }}
          >
            {isCompleted ? (
              <CheckCircle2 size={11} />
            ) : isPartialRefund ? (
              <MinusCircle size={11} />
            ) : (
              <XCircle size={11} />
            )}
            {r.transactionStatus}
          </span>
        );
      },
    },
  ];

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.SYSTEM_ADMIN'), t('nav.financialReports'), 'Profit Gain from Drug Stock']}
        title="Profit Gain from Drug Stock"
        description="Batch-accurate pharmacy drug profit report using immutable historical purchase prices and actual selling prices."
        actions={
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <GlassButton
              size="sm"
              variant="ghost"
              leftIcon={<ArrowLeft size={14} />}
              onClick={() => navigate('/admin/reports')}
            >
              Financial Reports
            </GlassButton>
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<Database size={14} />}
              onClick={() => handleRunMigrationAudit(true)}
            >
              Audit Legacy Costs
            </GlassButton>
          </div>
        }
      />

      {error && (
        <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />
      )}
      {feedback && (
        <GlassNotification
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* Missing Cost Data Transparency Banner */}
      {!loading && (s.missingCostTransactionsCount || 0) > 0 && (
        <GlassNotification
          type="warning"
          title="Missing Historical Purchase Cost Detected"
          message={`${s.missingCostTransactionsCount} completed drug transaction(s) (${fmtMoney(
            s.missingCostSalesRevenue,
            currency
          )} in sales revenue) do not have a recorded purchase price at time of sale. Historical profit is never fabricated — these transactions are transparently flagged as "Missing Cost Data" and excluded from realized Profit Gain.`}
        />
      )}

      {/* Date Filter Bar + Export Actions */}
      <div className="a4-no-print">
      <GlassDateFilterBar
        value={dateFilter}
        onChange={setDateFilter}
        defaultPreset="THIS_MONTH"
        rightActions={
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <A4OrientationSelector value={printOrientation} onChange={setPrintOrientation} />
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<Printer size={14} />}
              onClick={() => triggerA4BrowserPrint(printOrientation)}
            >
              Print Report
            </GlassButton>
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<FileSpreadsheet size={14} />}
              loading={exporting === 'xlsx'}
              disabled={Boolean(exporting)}
              onClick={() => handleExport('xlsx')}
            >
              Export to Excel
            </GlassButton>
            <GlassButton
              size="sm"
              variant="primary"
              leftIcon={<FileDown size={14} />}
              loading={exporting === 'pdf'}
              disabled={Boolean(exporting)}
              onClick={() => handleExport('pdf')}
            >
              Export to PDF
            </GlassButton>
          </div>
        }
      />
      </div>

      <div className="a4-print-report">
        <A4FinancialPrintHeader
          reportTitle="Profit Gain from Drug Stock"
          subtitle="Batch-Accurate Pharmacy Gross Profit from Completed Medical Drug Sales"
          period={`${report?.dateWindow?.startDate || 'All'} to ${report?.dateWindow?.endDate || 'Present'} (${report?.dateWindow?.timezone || 'Africa/Addis_Ababa'})`}
          branch={branch === 'ALL' ? 'All Branches' : branch}
          filtersSummary={`Category: ${category} · Status: ${status}${profitState !== 'ALL' ? ` · Outcome: ${profitState}` : ''}`}
        />

      {/* Profit Report Dashboard Summary KPI Cards */}
      <div
        className="cc-kpi-row"
        data-testid="drug-profit-kpi-row"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))' }}
      >
        {/* Main Highlighted Card: Profit Gain from Drug Stock */}
        <GlassStatCard
          title="Profit Gain from Drug Stock"
          value={loading ? '—' : fmtSignedMoney(profitVal, currency)}
          subtitle={
            profitVal > 0
              ? `Gross Margin: ${Number(s.profitMarginPercent || 0).toFixed(1)}% · Net Profit`
              : profitVal < 0
                ? `Net Loss (${Number(s.profitMarginPercent || 0).toFixed(1)}% margin)`
                : 'Break-even (0.00 ETB)'
          }
          icon={profitVal < 0 ? TrendingDown : TrendingUp}
          color={profitCardColor}
          variant="feature"
          isAlert={profitVal < 0}
        />
        <GlassStatCard
          title="Total Drug Sales Revenue"
          value={loading ? '—' : fmtMoney(s.totalDrugSalesRevenue, currency)}
          subtitle="Completed costed drug sales"
          icon={Wallet}
          color="blue"
          variant="kpi"
        />
        <GlassStatCard
          title="Total Drug Purchase Cost"
          value={loading ? '—' : fmtMoney(s.totalDrugPurchaseCost, currency)}
          subtitle="Historical batch purchase cost"
          icon={ShoppingBag}
          color="amber"
          variant="kpi"
        />
        <GlassStatCard
          title="Total Quantity Sold"
          value={loading ? '—' : `${Number(s.totalQuantitySold || 0).toLocaleString('en-US')} units`}
          subtitle={`${s.completedBatchLinesCount ?? 0} batch deduction line(s)`}
          icon={Package}
          color="cyan"
          variant="kpi"
        />
        <GlassStatCard
          title="Completed Drug Transactions"
          value={loading ? '—' : String(s.completedTransactionsCount ?? 0)}
          subtitle={`Profit: ${s.profitableCount ?? 0} · Break-even: ${s.zeroProfitCount ?? 0} · Loss: ${s.lossCount ?? 0}`}
          icon={Receipt}
          color="teal"
          variant="kpi"
        />
      </div>

      {/* Formula Verification Strip */}
      <div
        className="glass-surface"
        data-testid="profit-formula-bar"
        style={{
          padding: '0.7rem 1rem',
          borderRadius: '12px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.6rem',
          fontSize: '0.82rem',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }} className="tabular-nums">
          <span style={{ color: 'var(--text-muted)' }}>Drug Sales Revenue:</span>
          <strong>{fmtMoney(s.totalDrugSalesRevenue, currency)}</strong>
          <span style={{ color: 'var(--text-muted)' }}>−</span>
          <span style={{ color: 'var(--text-muted)' }}>Drug Purchase Cost:</span>
          <strong>{fmtMoney(s.totalDrugPurchaseCost, currency)}</strong>
          <span style={{ color: 'var(--text-muted)' }}>=</span>
          <span style={{ color: 'var(--text-muted)' }}>Profit Gain from Drug Stock:</span>
          <strong
            data-testid="formula-profit-total"
            style={{
              color:
                profitVal > 0
                  ? 'var(--status-success)'
                  : profitVal < 0
                    ? 'var(--status-danger)'
                    : 'var(--text-primary)',
            }}
          >
            {fmtSignedMoney(profitVal, currency)}
          </strong>
        </div>
        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
          {report?.dateWindow?.startDate || 'All'} → {report?.dateWindow?.endDate || 'Present'} ({report?.dateWindow?.timezone || 'Africa/Addis_Ababa'})
        </div>
      </div>

      {/* Filters + Detailed Transactions Table */}
      <GlassPanel>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '0.9rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 800, margin: 0 }}>
              Detailed Drug Profit Transactions ({rows.length})
            </h3>
            {hasActiveFilters && (
              <GlassButton
                size="sm"
                variant="ghost"
                leftIcon={<RotateCcw size={13} />}
                onClick={handleResetFilters}
              >
                Reset Filters
              </GlassButton>
            )}
          </div>

          <div
            className="a4-no-print"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))',
              gap: '0.6rem',
            }}
          >
            <GlassInput
              aria-label="Search by drug name, batch, or transaction ID"
              placeholder="Drug name, batch #, or TX ID..."
              value={drugName}
              onChange={(e) => setDrugName(e.target.value)}
              leftIcon={<Search size={14} />}
            />
            <GlassSelect
              aria-label="Filter by drug category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              options={categoryOptions}
            />
            <GlassSelect
              aria-label="Filter by branch"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              options={branchOptions}
            />
            <GlassSelect
              aria-label="Filter by transaction status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              options={STATUS_OPTIONS}
            />
            <GlassSelect
              aria-label="Filter by profit outcome"
              value={profitState}
              onChange={(e) => setProfitState(e.target.value)}
              options={PROFIT_STATE_OPTIONS}
            />
          </div>
        </div>

        {loading ? (
          <ClinicLoadingAnimation variant="inline" label="Calculating drug stock profit" />
        ) : (
          <GlassTable
            columns={columns}
            rows={rows}
            rowKey="id"
            emptyMessage="No completed or audited drug sale transactions match the selected filters."
          />
        )}
      </GlassPanel>
      <A4FinancialPrintFooter reportTitle="Profit Gain from Drug Stock" />
      </div>

      {/* Legacy Cost Migration & Audit Modal */}
      <GlassModal
        isOpen={migrationOpen}
        onClose={() => !migrationLoading && setMigrationOpen(false)}
        title="Historical Drug Purchase Cost Audit & Migration"
        size="md"
      >
        {migrationLoading ? (
          <ClinicLoadingAnimation variant="inline" label="Auditing historical dispensing records" />
        ) : migrationResult ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', fontSize: '0.84rem' }}>
            <GlassNotification
              type="info"
              message="This safe migration only backfills historical selling transactions where an immutable Purchase record exists for the exact batch. It never invents or copies current catalog prices — unverifiable historical sales are explicitly tagged as Missing Cost Data."
            />
            <div className="glass-surface bmc-form-section bmc-form-section--compact" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div><strong>Total Dispensing Records Inspected:</strong> {migrationResult.totalDispensingTransactions}</div>
              <div><strong>Already Recorded (Immutable Cost):</strong> {migrationResult.alreadyRecordedCount}</div>
              <div>
                <strong>Verifiably Backfillable from Purchase Records:</strong>{' '}
                <strong style={{ color: 'var(--status-success)' }}>{migrationResult.backfillableFromPurchaseCount}</strong>
              </div>
              <div>
                <strong>Unverifiable (Will Be Flagged Missing Cost):</strong>{' '}
                <strong style={{ color: 'var(--status-warning)' }}>{migrationResult.unverifiedMissingCostCount}</strong>
              </div>
              {!migrationResult.dryRun && (
                <div style={{ marginTop: '0.35rem', color: 'var(--status-success)', fontWeight: 700 }}>
                  Applied: {migrationResult.backfilledCount} backfilled · {migrationResult.markedMissingCount} marked Missing Cost.
                </div>
              )}
            </div>
            <div className="bmc-form-actions">
              <GlassButton variant="ghost" onClick={() => setMigrationOpen(false)}>
                Close
              </GlassButton>
              {migrationResult.dryRun &&
                (migrationResult.backfillableFromPurchaseCount > 0 ||
                  migrationResult.unverifiedMissingCostCount > 0) && (
                  <GlassButton
                    variant="primary"
                    leftIcon={<AlertTriangle size={14} />}
                    onClick={() => handleRunMigrationAudit(false)}
                  >
                    Apply Safe Cost Migration
                  </GlassButton>
                )}
            </div>
          </div>
        ) : null}
      </GlassModal>
    </PageContent>
  );
}
