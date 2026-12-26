import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Pill,
  Boxes,
  AlertTriangle,
  Clock,
  Ban,
  ShoppingCart,
  PackageCheck,
  Wallet,
  FolderOpen,
  ShieldAlert,
} from 'lucide-react';
import {
  GlassPanel,
  GlassTable,
  GlassNotification,
  GlassStatCard,
} from '../../components/glass';
import { storeService } from '../../services/store.service';
import { formatCalendarDate } from '../../utils/visitStatus';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

export default function StoreDashboardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [data, setData] = useState(null);

  const openBatchDetails = (b) => {
    const bid = b?.batchId || b?._id;
    if (!bid) return;
    const mid = b?.medicine?._id || b?.medicineId;
    navigate(
      `/admin/store/purchases?tab=BATCHES&batchId=${encodeURIComponent(bid)}${
        mid ? `&medicineId=${encodeURIComponent(mid)}` : ''
      }`
    );
  };
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await storeService.getDashboard();
      setData(res);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load store dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const k = data?.kpis || {};
  const val = k.inventoryValuation || {};
  const kpis = [
    { label: t('storeModule.totalTypes'), value: k.totalMedicineTypes ?? 0, icon: Pill, color: 'cyan', variant: 'kpi' },
    { label: 'Total Categories', value: k.totalCategories ?? 0, icon: FolderOpen, color: 'blue', variant: 'kpi' },
    {
      label: t('storeModule.totalStock'),
      value: k.totalStockQuantity ?? 0,
      sub:
        k.unverifiedStockQuantity > 0
          ? `Verified: ${k.verifiedStockQuantity ?? 0} · Unverified: ${k.unverifiedStockQuantity}`
          : undefined,
      icon: Boxes,
      color: 'indigo',
      variant: 'floating',
    },
    { label: t('storeModule.lowStock'), value: k.lowStockCount ?? 0, sub: `Out of stock: ${k.outOfStockCount ?? 0}`, icon: AlertTriangle, color: 'amber', variant: 'kpi', isAlert: (k.lowStockCount ?? 0) > 0 },
    { label: t('storeModule.expiringSoon'), value: k.expiringCount ?? 0, icon: Clock, color: 'amber', variant: 'kpi' },
    { label: t('storeModule.expiredMedicines'), value: k.expiredCount ?? 0, icon: Ban, color: 'coral', variant: 'kpi', isAlert: (k.expiredCount ?? 0) > 0 },
    {
      label: 'Unverified Batches',
      value: k.unverifiedCount ?? 0,
      sub: 'Awaiting Admin batch & expiry',
      icon: ShieldAlert,
      color: 'violet',
      variant: 'floating',
    },
    { label: t('storeModule.recentPurchases'), value: k.recentPurchasesCount ?? 0, icon: ShoppingCart, color: 'emerald', variant: 'kpi' },
    { label: t('storeModule.recentDispensing'), value: k.recentDispensingCount ?? 0, icon: PackageCheck, color: 'teal', variant: 'kpi' },
    {
      label: t('storeModule.valuation'),
      value: `${Number(val.sellingValue || 0).toFixed(2)} ${val.currency || 'ETB'}`,
      sub: `${t('storeModule.costValuation')}: ${Number(val.costValue || 0).toFixed(2)} ${val.currency || 'ETB'}`,
      icon: Wallet,
      color: 'emerald',
      variant: 'feature',
    },
  ];

  const purchaseCols = [
    { key: 'purchaseNumber', header: 'PO #', render: (r) => <code>{r.purchaseNumber}</code> },
    { key: 'supplier', header: 'Supplier', render: (r) => r.supplierId?.name || '—' },
    {
      key: 'receivedDate',
      header: 'Received Date',
      render: (r) => new Date(r.receivedDate).toLocaleDateString(),
    },
    {
      key: 'totalCost',
      header: 'Total Cost',
      render: (r) => `${Number(r.totalCost).toFixed(2)} ${val.currency || 'ETB'}`,
    },
  ];

  const dispenseCols = [
    { key: 'transactionNumber', header: 'Tx #', render: (r) => <code>{r.transactionNumber}</code> },
    { key: 'medicine', header: 'Medicine', render: (r) => r.medicineId?.genericName || '—' },
    { key: 'batch', header: 'Batch #', render: (r) => r.batchId?.batchNumber || '—' },
    {
      key: 'quantityChange',
      header: 'Qty',
      render: (r) => <span style={{ fontWeight: 700 }}>{r.quantityChange}</span>,
    },
    { key: 'referenceNumber', header: 'Rx #', render: (r) => r.referenceNumber || '—' },
  ];

  const lowAlerts = data?.alerts?.lowStockAlerts || [];
  const nearAlerts = data?.alerts?.nearExpiryAlerts || [];
  const expAlerts = data?.alerts?.expiredAlerts || [];
  const unverifiedAlerts = data?.alerts?.unverifiedAlerts || [];

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.SYSTEM_ADMIN'), t('nav.inventoryStore')]}
        title={t('storeModule.overviewTab')}
        description={t('storeModule.subtitle')}
      />

      {error && (
        <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />
      )}

      <div className="cc-kpi-row">
        {kpis.map((card) => (
          <GlassStatCard
            key={card.label}
            title={card.label}
            value={loading ? '—' : card.value}
            subtitle={card.sub}
            icon={card.icon}
            color={card.color}
            variant={card.variant}
            isAlert={card.isAlert}
          />
        ))}
      </div>

      {/* Live Alerts */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: '1rem' }}>
        <GlassPanel>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 800, marginBottom: '0.6rem', color: 'var(--status-warning)' }}>
            {t('storeModule.lowStockAlerts')} ({lowAlerts.length})
          </h3>
          {lowAlerts.length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No low-stock medicines.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {lowAlerts.slice(0, 6).map((a) => (
                <div
                  key={a.medicineId}
                  style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', padding: '0.45rem 0.65rem', borderRadius: '0.6rem', background: 'var(--glass-surface)' }}
                >
                  <span><strong>{a.genericName}</strong> ({a.sku})</span>
                  <span style={{ fontWeight: 700, color: a.availableQuantity === 0 ? 'var(--status-danger)' : 'var(--status-warning)' }}>
                    {a.availableQuantity} / {a.reorderLevel} {a.unit}
                  </span>
                </div>
              ))}
            </div>
          )}
        </GlassPanel>

        <GlassPanel>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 800, marginBottom: '0.6rem', color: 'var(--status-warning)' }}>
            {t('storeModule.nearExpiryAlerts')} ({nearAlerts.length})
          </h3>
          {nearAlerts.length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No near-expiry batches within window.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {nearAlerts.slice(0, 6).map((b) => (
                <button
                  type="button"
                  key={b.batchId}
                  onClick={() => openBatchDetails(b)}
                  style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', padding: '0.45rem 0.65rem', borderRadius: '0.6rem', background: 'var(--glass-surface)', border: '1px solid transparent', color: 'inherit', cursor: 'pointer', width: '100%', textAlign: 'left', fontFamily: 'inherit' }}
                >
                  <span><strong>{b.medicine?.genericName}</strong> ({b.batchNumber})</span>
                  <span style={{ fontWeight: 700, color: 'var(--status-warning)' }}>
                    {b.daysToExpiry}d · {b.remainingQuantity} left →
                  </span>
                </button>
              ))}
            </div>
          )}
        </GlassPanel>

        <GlassPanel>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 800, marginBottom: '0.6rem', color: 'var(--status-danger)' }}>
            {t('storeModule.expiredAlerts')} ({expAlerts.length})
          </h3>
          {expAlerts.length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No expired batches present in stock.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {expAlerts.slice(0, 6).map((b) => (
                <button
                  type="button"
                  key={b.batchId}
                  onClick={() => openBatchDetails(b)}
                  style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', padding: '0.45rem 0.65rem', borderRadius: '0.6rem', background: 'var(--status-danger-bg)', border: '1px solid transparent', color: 'inherit', cursor: 'pointer', width: '100%', textAlign: 'left', fontFamily: 'inherit' }}
                >
                  <span><strong>{b.medicine?.genericName}</strong> ({b.batchNumber})</span>
                  <span style={{ fontWeight: 700, color: 'var(--status-danger)' }}>
                    Exp {formatCalendarDate(b.expiryDate)} · {b.remainingQuantity} →
                  </span>
                </button>
              ))}
            </div>
          )}
        </GlassPanel>

        <GlassPanel>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 800, marginBottom: '0.6rem', color: 'var(--status-warning)' }}>
            Unverified Sample Batches ({unverifiedAlerts.length})
          </h3>
          {unverifiedAlerts.length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>All batches have verified batch numbers and expiry dates.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {unverifiedAlerts.slice(0, 6).map((b) => (
                <button
                  type="button"
                  key={b.batchId}
                  onClick={() => openBatchDetails(b)}
                  style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', padding: '0.45rem 0.65rem', borderRadius: '0.6rem', background: 'var(--status-warning-bg)', border: '1px solid transparent', color: 'inherit', cursor: 'pointer', width: '100%', textAlign: 'left', fontFamily: 'inherit' }}
                >
                  <span><strong>{b.medicine?.genericName}</strong> ({b.batchNumber})</span>
                  <span style={{ fontWeight: 700, color: 'var(--status-warning)' }}>
                    Missing Expiry · {b.remainingQuantity} →
                  </span>
                </button>
              ))}
            </div>
          )}
        </GlassPanel>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '1rem' }}>
        <GlassPanel>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 800, marginBottom: '0.65rem' }}>
            {t('storeModule.recentPurchases')}
          </h3>
          <GlassTable
            columns={purchaseCols}
            rows={data?.recentPurchases || []}
            rowKey="_id"
            emptyMessage="No recent purchases recorded."
          />
        </GlassPanel>

        <GlassPanel>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 800, marginBottom: '0.65rem' }}>
            {t('storeModule.recentDispensing')}
          </h3>
          <GlassTable
            columns={dispenseCols}
            rows={data?.recentDispensing || []}
            rowKey="_id"
            emptyMessage="No recent dispensing movements."
          />
        </GlassPanel>
      </div>
    </PageContent>
  );
}
