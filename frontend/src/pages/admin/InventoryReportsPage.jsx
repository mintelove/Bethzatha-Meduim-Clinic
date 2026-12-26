import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileDown, FileSpreadsheet, Printer } from 'lucide-react';
import {
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassNotification,
} from '../../components/glass';
import { storeService } from '../../services/store.service';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import {
  A4FinancialPrintHeader,
  A4FinancialPrintFooter,
  A4OrientationSelector,
  triggerA4BrowserPrint,
} from '../../components/print/A4FinancialPrintHeader';

const REPORT_TYPES = [
  { value: 'CURRENT_STOCK', label: 'Current Stock' },
  { value: 'VALUATION', label: 'Inventory Valuation' },
  { value: 'LOW_STOCK', label: 'Low-Stock & Critical Report' },
  { value: 'OUT_OF_STOCK', label: 'Out-of-Stock Medicines' },
  { value: 'NEAR_EXPIRY', label: 'Near-Expiry Report' },
  { value: 'EXPIRED_STOCK', label: 'Expired Stock Report' },
  { value: 'PURCHASES', label: 'Purchase / Stock-In Summary' },
  { value: 'DISPENSING', label: 'Dispensing History Report' },
  { value: 'TOP_DISPENSED', label: 'Most Frequently Dispensed Medicines' },
  { value: 'MEDICINE_SALES', label: 'Medicine Sales Revenue Report' },
  { value: 'STOCK_IN', label: 'Stock-In Movement Ledger' },
  { value: 'STOCK_OUT', label: 'Stock-Out Movement Ledger' },
  { value: 'ADJUSTMENTS', label: 'Stock Adjustments & Write-Offs' },
  { value: 'DAMAGED_STOCK', label: 'Damaged Stock Report' },
];

export default function InventoryReportsPage() {
  const { t } = useTranslation();

  const [type, setType] = useState('CURRENT_STOCK');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [printOrientation, setPrintOrientation] = useState('portrait');
  const [error, setError] = useState('');

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await storeService.getReport({
        type,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        timezone: 'Africa/Addis_Ababa',
      });
      setReport(res);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to generate inventory report.');
    } finally {
      setLoading(false);
    }
  }, [type, startDate, endDate]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleExport = async (format) => {
    try {
      const blob = await storeService.downloadReportFile(
        {
          type,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          timezone: 'Africa/Addis_Ababa',
          ...(format === 'pdf' ? { orientation: printOrientation } : {}),
        },
        format
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${type.toLowerCase()}-report.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.response?.data?.message || `Failed to export ${format.toUpperCase()} report.`);
    }
  };

  const columns = (report?.columns || []).map((c) => ({
    key: c.key,
    header: c.label,
    render: (row) => String(row[c.key] ?? '—'),
  }));

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.SYSTEM_ADMIN'), t('nav.inventoryStore')]}
        title={t('storeModule.reportsTab')}
        description={t('storeModule.subtitle')}
      />

      {error && (
        <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />
      )}

      <div className="a4-print-report">
        <A4FinancialPrintHeader
          reportTitle={report?.title || 'Pharmacy & Inventory Financial Report'}
          subtitle={`Inventory & Pharmacy Financial Export (${type})`}
          period={`${startDate || 'All'} to ${endDate || 'Present'} (Africa/Addis_Ababa)`}
          branch="Main Clinic"
        />
      <GlassPanel>
        <div
          className="a4-no-print"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            alignItems: 'end',
            marginBottom: '1rem',
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '0.7rem', flex: 1, minWidth: 0 }}>
            <GlassSelect
              label="Report Type"
              value={type}
              onChange={(e) => setType(e.target.value)}
              options={REPORT_TYPES}
            />
            <GlassInput type="date" label="Start Date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            <GlassInput type="date" label="End Date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>

          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <A4OrientationSelector value={printOrientation} onChange={setPrintOrientation} />
            <GlassButton size="sm" variant="secondary" leftIcon={<Printer size={15} />} onClick={() => triggerA4BrowserPrint(printOrientation)}>
              Print
            </GlassButton>
            <GlassButton size="sm" variant="secondary" leftIcon={<FileDown size={15} />} onClick={() => handleExport('pdf')}>
              {t('storeModule.exportPdf')}
            </GlassButton>
            <GlassButton size="sm" leftIcon={<FileSpreadsheet size={15} />} onClick={() => handleExport('xlsx')}>
              {t('storeModule.exportExcel')}
            </GlassButton>
          </div>
        </div>

        {report && (
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
            <span className="glass-sidebar__badge" style={{ fontWeight: 700 }}>{report.title}</span>
            {Object.entries(report.summary || {}).map(([k, v]) => (
              <span key={k} className="glass-sidebar__badge">
                {k}: {String(v)}
              </span>
            ))}
          </div>
        )}

        <GlassTable
          columns={columns}
          rows={report?.rows || []}
          emptyMessage={loading ? t('common.loading') : 'No rows match this report filter.'}
        />
      </GlassPanel>
      <A4FinancialPrintFooter reportTitle={report?.title || 'Pharmacy & Inventory Financial Report'} />
      </div>
    </PageContent>
  );
}
