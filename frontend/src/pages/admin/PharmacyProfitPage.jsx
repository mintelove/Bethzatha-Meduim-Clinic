import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  TrendingUp,
  Wallet,
  ShoppingBag,
  Award,
  AlertCircle,
  Search,
  Eye,
  Package,
  FileDown,
  Printer,
} from 'lucide-react';
import {
  GlassCard,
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
import { GlassBarChart, GlassHorizontalBreakdown } from '../../components/glass/GlassCharts';
import { storeService } from '../../services/store.service';
import { formatCalendarDate } from '../../utils/visitStatus';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import {
  A4FinancialPrintHeader,
  A4FinancialPrintFooter,
  A4OrientationSelector,
  triggerA4BrowserPrint,
} from '../../components/print/A4FinancialPrintHeader';

export default function PharmacyProfitPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  const formatMedTitle = (name, strength) => {
    const n = String(name || '').trim();
    const s = String(strength || '').trim();
    return !s || n.toLowerCase().includes(s.toLowerCase()) ? n : `${n} ${s}`.trim();
  };

  const [dateFilter, setDateFilter] = useState(() => {
    const todayStr = getClinicTodayYmd();
    return {
      preset: 'THIS_MONTH',
      singleDate: todayStr,
      startDate: todayStr,
      endDate: todayStr,
    };
  });
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [analytics, setAnalytics] = useState(null);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printOrientation, setPrintOrientation] = useState('portrait');
  const [error, setError] = useState('');

  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [profitRes, catList] = await Promise.all([
        storeService.getProfitAnalytics({
          ...buildDateFilterQueryParams(dateFilter),
          category: categoryFilter,
          q: searchQuery.trim() || undefined,
        }),
        storeService.listCategories().catch(() => []),
      ]);
      setAnalytics(profitRes);
      setCategories(catList || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to compute pharmacy profit analytics.');
    } finally {
      setLoading(false);
    }
  }, [dateFilter, categoryFilter, searchQuery]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const handleExportPdf = async () => {
    setExportingPdf(true);
    setError('');
    try {
      const blob = await storeService.downloadProfitReportPdf({
        ...buildDateFilterQueryParams(dateFilter),
        category: categoryFilter,
        q: searchQuery.trim() || undefined,
        orientation: printOrientation,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const start = analytics?.filterWindow?.startDate || 'start';
      const end = analytics?.filterWindow?.endDate || 'present';
      a.download = `bethzatha-pharmacy-profit-report-${start}_to_${end}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to export Pharmacy Profit PDF report.');
    } finally {
      setExportingPdf(false);
    }
  };

  const openMedicineDetails = useCallback(
    async (medicineId) => {
      if (!medicineId) return;
      setDetailLoading(true);
      try {
        const res = await storeService.getMedicineProfitDetails(
          medicineId,
          buildDateFilterQueryParams(dateFilter)
        );
        setDetailData(res);
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load medicine profit details.');
      } finally {
        setDetailLoading(false);
      }
    },
    [dateFilter]
  );

  useEffect(() => {
    const deepMedId = searchParams.get('medicineId');
    if (deepMedId) {
      openMedicineDetails(deepMedId);
    }
  }, [searchParams, openMedicineDetails]);

  const s = analytics?.summary || {};
  const currency = s.currency || 'ETB';
  const rows = analytics?.medicines || [];
  const dailyTrend = (analytics?.trends?.daily || []).map((d) => ({
    label: d.label,
    value: Number(d.profit.toFixed(2)),
  }));
  const monthlyTrend = (analytics?.trends?.monthly || []).map((m) => ({
    label: m.label,
    value: Number(m.profit.toFixed(2)),
  }));

  const kpiCards = [
    {
      label: 'Total Medicine Sales Revenue',
      value: `${Number(s.totalSalesRevenue || 0).toFixed(2)} ${currency}`,
      sub: 'Paid & completed dispensing only',
      icon: Wallet,
      color: 'blue',
      variant: 'feature',
    },
    {
      label: 'Cost of Medicines Sold (COGS)',
      value: `${Number(s.totalCostOfGoodsSold || 0).toFixed(2)} ${currency}`,
      sub: 'Actual dispensed batch purchase costs',
      icon: ShoppingBag,
      color: 'amber',
      variant: 'kpi',
    },
    {
      label: 'Realized Gross Profit',
      value: `${Number(s.grossProfit || 0).toFixed(2)} ${currency}`,
      sub: `Gross Margin: ${Number(s.grossMarginPercent || 0).toFixed(1)}% · Potential on-hand: ${Number(
        s.potentialOnHandGrossProfit || 0
      ).toFixed(2)} ${currency}`,
      icon: TrendingUp,
      color: 'emerald',
      variant: 'feature',
    },
    {
      label: 'Units Sold / Dispensing',
      value: `${s.totalUnitsSold ?? 0} units`,
      sub: `${s.completedDispensingCount ?? 0} batch deductions · ${s.distinctMedicinesSold ?? 0} medicines`,
      icon: Package,
      color: 'cyan',
      variant: 'floating',
    },
    {
      label: 'Best-Performing Medicine',
      value: s.bestPerformingMedicine
        ? formatMedTitle(s.bestPerformingMedicine.medicineName, s.bestPerformingMedicine.strength)
        : '—',
      sub: s.bestPerformingMedicine
        ? `Gross Profit: ${Number(s.bestPerformingMedicine.grossProfit).toFixed(2)} ${currency} (${s.bestPerformingMedicine.unitsSold} sold)`
        : 'No completed sales in range',
      icon: Award,
      color: 'teal',
      variant: 'kpi',
    },
    {
      label: 'Lowest-Performing Medicine',
      value: s.lowestPerformingMedicine
        ? formatMedTitle(s.lowestPerformingMedicine.medicineName, s.lowestPerformingMedicine.strength)
        : '—',
      sub: s.lowestPerformingMedicine
        ? `Gross Profit: ${Number(s.lowestPerformingMedicine.grossProfit).toFixed(2)} ${currency} (${s.lowestPerformingMedicine.unitsSold} sold)`
        : 'No completed sales in range',
      icon: AlertCircle,
      color: 'violet',
      variant: 'kpi',
    },
  ];

  const profitCols = [
    {
      key: 'medicineName',
      header: 'Medicine',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>
            {formatMedTitle(r.medicineName || r.genericName, r.strength)}
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            <code>{r.sku}</code> · {r.dosageForm}
          </div>
        </div>
      ),
    },
    { key: 'category', header: 'Category' },
    {
      key: 'unitsSold',
      header: 'Units Sold',
      render: (r) => <span style={{ fontWeight: 700 }}>{r.unitsSold} {r.unit}</span>,
    },
    {
      key: 'purchaseCostCOGS',
      header: 'Purchase Cost (COGS)',
      render: (r) => `${Number(r.purchaseCostCOGS).toFixed(2)} ${currency}`,
    },
    {
      key: 'sellingRevenue',
      header: 'Selling Revenue',
      render: (r) => `${Number(r.sellingRevenue).toFixed(2)} ${currency}`,
    },
    {
      key: 'grossProfit',
      header: 'Gross Profit',
      render: (r) => (
        <div>
          <span
            style={{
              fontWeight: 800,
              color: r.grossProfit >= 0 ? 'var(--status-success)' : 'var(--status-danger)',
            }}
          >
            {Number(r.grossProfit).toFixed(2)} {currency}
          </span>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
            {Number(r.grossMarginPercent).toFixed(1)}% · {r.batchesUsedCount} batch(es)
          </div>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Details',
      render: (r) => (
        <GlassButton
          size="sm"
          variant="secondary"
          leftIcon={<Eye size={13} />}
          onClick={() => openMedicineDetails(r.medicineId)}
        >
          View Details
        </GlassButton>
      ),
    },
  ];

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.SYSTEM_ADMIN'), t('nav.inventoryStore'), 'Profit & Sales']}
        title="Pharmacy Profit & Sales Analytics"
        description="Batch-accurate gross profit computed strictly from paid, non-reversed completed dispensing transactions."
      />

      {error && (
        <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />
      )}

      <GlassNotification
        type="info"
        title="Financial Accuracy Rule"
        message="Realized Gross Profit = Net Medicine Sales Revenue − Batch Cost of Goods Sold (using each dispensed batch's actual purchase cost). Unpaid invoices, cancelled prescriptions, uncompleted dispensing, and reversed payments are excluded."
      />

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
              variant="primary"
              leftIcon={<FileDown size={14} />}
              loading={exportingPdf}
              onClick={handleExportPdf}
            >
              Export PDF
            </GlassButton>
          </div>
        }
      />
      </div>

      <div className="a4-print-report">
        <A4FinancialPrintHeader
          reportTitle="Pharmacy Profit & Sales Analytics Report"
          subtitle="Batch-Accurate Gross Profit from Completed Paid Pharmacy Dispensings"
          period={`${analytics?.filterWindow?.startDate || 'All'} to ${analytics?.filterWindow?.endDate || 'Present'} (Africa/Addis_Ababa)`}
          branch="Main Clinic"
          filtersSummary={`Category: ${categoryFilter}${searchQuery.trim() ? ` · Search: "${searchQuery.trim()}"` : ''}`}
        />

      <div className="cc-kpi-row">
        {kpiCards.map((c) => (
          <GlassStatCard
            key={c.label}
            title={c.label}
            value={loading ? '—' : c.value}
            subtitle={c.sub}
            icon={c.icon}
            color={c.color}
            variant={c.variant}
          />
        ))}
      </div>

      {/* Profit & Sales Trends + Category & Medicine Charts */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '1rem' }}>
        <GlassBarChart
          title="Daily Gross Profit Trend"
          subtitle="Realized daily gross profit from completed dispensings"
          data={dailyTrend}
          valueSuffix={currency}
          accent="#10b981"
        />
        <GlassBarChart
          title="Monthly Gross Profit Trend"
          subtitle="Monthly cumulative gross profit"
          data={monthlyTrend}
          valueSuffix={currency}
          accent="#06b6d4"
        />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 270px), 1fr))', gap: '1rem' }}>
        <GlassHorizontalBreakdown
          title="Profit by Category"
          subtitle="Realized gross profit distribution across pharmacy categories"
          data={analytics?.charts?.profitByCategory || []}
          valueSuffix={currency}
        />
        <GlassHorizontalBreakdown
          title="Best-Selling Medicines (Units)"
          subtitle="Most frequently dispensed medicines in selected period"
          data={analytics?.charts?.bestSellingMedicines || []}
          valueSuffix="units"
        />
        <GlassHorizontalBreakdown
          title="Highest-Profit Medicines"
          subtitle="Top contributors to gross pharmacy profit"
          data={analytics?.charts?.highestProfitMedicines || []}
          valueSuffix={currency}
        />
      </div>

      {/* Medicine-by-Medicine Profit Table */}
      <GlassPanel>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            marginBottom: '1rem',
            alignItems: 'center',
          }}
        >
          <h3 style={{ fontSize: '1.05rem', fontWeight: 800 }}>
            Medicine-by-Medicine Profit Breakdown ({rows.length})
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '0.65rem', minWidth: 0, width: '100%', maxWidth: '460px' }}>
            <GlassInput
              placeholder="Filter medicine, SKU, or formulation..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              leftIcon={<Search size={15} />}
            />
            <GlassSelect
              aria-label="Profit category filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              options={[
                { value: 'ALL', label: 'All Categories' },
                ...categories.map((c) => ({ value: c.nameEn, label: c.nameEn })),
              ]}
            />
          </div>
        </div>

        <GlassTable
          columns={profitCols}
          rows={loading ? [] : rows}
          rowKey="medicineId"
          emptyMessage={
            loading
              ? t('common.loading')
              : 'No paid & completed medicine dispensing transactions found for the selected period.'
          }
        />
      </GlassPanel>
      <A4FinancialPrintFooter reportTitle="Pharmacy Profit & Sales Analytics Report" />
      </div>

      {/* Medicine Drilldown Modal */}
      <GlassModal
        isOpen={Boolean(detailData) || detailLoading}
        onClose={() => {
          setDetailData(null);
          if (searchParams.get('medicineId')) {
            searchParams.delete('medicineId');
            setSearchParams(searchParams, { replace: true });
          }
        }}
        title={
          detailData
            ? `${formatMedTitle(detailData.medicine.medicineName || detailData.medicine.genericName, detailData.medicine.strength)} — Profit & Batch Breakdown`
            : 'Loading Medicine Profit Details...'
        }
      >
        {detailLoading && !detailData ? (
          <ClinicLoadingAnimation
            variant="modal"
            label="Loading medicine profit breakdown"
          />
        ) : detailData ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.65rem' }}>
              <GlassCard>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Units Purchased</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>{detailData.totals.totalUnitsPurchased}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  Cost: {Number(detailData.totals.totalPurchaseCost).toFixed(2)} {currency}
                </div>
              </GlassCard>
              <GlassCard>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Units Dispensed</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>{detailData.totals.totalUnitsDispensed}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  Remaining: {detailData.totals.totalRemainingStock} ({detailData.totals.remainingVerifiedStock} verified)
                </div>
              </GlassCard>
              <GlassCard>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Selling Revenue</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--status-info)' }}>
                  {Number(detailData.totals.totalSalesRevenue).toFixed(2)} {currency}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  COGS: {Number(detailData.totals.totalCostOfGoodsSold).toFixed(2)} {currency}
                </div>
              </GlassCard>
              <GlassCard>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Gross Profit</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--status-success)' }}>
                  {Number(detailData.totals.grossProfit).toFixed(2)} {currency}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  Margin: {Number(detailData.totals.grossMarginPercent).toFixed(1)}%
                </div>
              </GlassCard>
            </div>

            <div>
              <h4 style={{ fontSize: '0.92rem', fontWeight: 800, marginBottom: '0.45rem' }}>
                Batch-by-Batch Costing &amp; Expiry
              </h4>
              <GlassTable
                columns={[
                  { key: 'batchNumber', header: 'Batch #' },
                  { key: 'supplierName', header: 'Supplier' },
                  { key: 'qty', header: 'Init / Sold / Rem', render: (b) => `${b.initialQuantity} / ${b.soldQuantity} / ${b.remainingQuantity}` },
                  { key: 'purchaseCost', header: 'Batch Cost', render: (b) => `${Number(b.purchaseCost).toFixed(2)} ${currency}` },
                  { key: 'sellingPrice', header: 'Selling', render: (b) => `${Number(b.sellingPrice).toFixed(2)} ${currency}` },
                  { key: 'profitPerUnit', header: 'Profit / Unit', render: (b) => <strong style={{ color: 'var(--status-success)' }}>{Number(b.profitPerUnit).toFixed(2)} {currency}</strong> },
                  { key: 'expiryDate', header: 'Expiry', render: (b) => (b.expiryDate ? formatCalendarDate(b.expiryDate) : 'Unverified') },
                ]}
                rows={detailData.batches || []}
                rowKey="_id"
                emptyMessage="No batches recorded for this medicine."
              />
            </div>

            <div>
              <h4 style={{ fontSize: '0.92rem', fontWeight: 800, marginBottom: '0.45rem' }}>
                Completed Dispensing &amp; Sales History ({detailData.dispensingHistory?.length || 0})
              </h4>
              <GlassTable
                columns={[
                  { key: 'occurredAt', header: 'Date', render: (d) => new Date(d.occurredAt).toLocaleString() },
                  { key: 'prescriptionNumber', header: 'Rx / Invoice', render: (d) => `${d.prescriptionNumber}${d.invoiceNumber ? ` · ${d.invoiceNumber}` : ''}` },
                  { key: 'batchNumber', header: 'Batch #' },
                  { key: 'quantitySold', header: 'Qty' },
                  { key: 'cogs', header: 'COGS', render: (d) => `${Number(d.cogs).toFixed(2)}` },
                  { key: 'sellingRevenue', header: 'Revenue', render: (d) => `${Number(d.sellingRevenue).toFixed(2)}` },
                  { key: 'grossProfit', header: 'Gross Profit', render: (d) => <strong style={{ color: 'var(--status-success)' }}>{Number(d.grossProfit).toFixed(2)}</strong> },
                ]}
                rows={detailData.dispensingHistory || []}
                rowKey="transactionId"
                emptyMessage="No completed paid dispensing records for this medicine yet."
              />
            </div>
          </div>
        ) : null}
      </GlassModal>
    </PageContent>
  );
}
