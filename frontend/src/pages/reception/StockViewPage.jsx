import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import {
  GlassPanel,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassNotification,
} from '../../components/glass';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { receptionService } from '../../services/reception.service';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

const STOCK_STATUS_COLORS = {
  IN_STOCK: { bg: 'var(--status-success-bg)', color: 'var(--status-success)' },
  LOW_STOCK: { bg: 'var(--status-warning-bg)', color: 'var(--status-warning)' },
  CRITICAL_STOCK: { bg: 'var(--status-danger-bg)', color: 'var(--status-danger)' },
  OUT_OF_STOCK: { bg: 'var(--status-danger-bg)', color: 'var(--status-danger)' },
  UNVERIFIED_SAMPLE: { bg: 'var(--status-warning-bg)', color: 'var(--status-warning)' },
};

export default function StockViewPage() {
  const { t } = useTranslation();
  const { user } = useAuth() || {};
  const socketCtx = useSocket();
  const [searchParams] = useSearchParams();

  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [expiryAlertDays, setExpiryAlertDays] = useState(60);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [category, setCategory] = useState(() => searchParams.get('category') || 'ALL');
  const [availability, setAvailability] = useState(() => searchParams.get('availability') || 'ALL');
  const [warningOnly, setWarningOnly] = useState(() => searchParams.get('warningOnly') === 'true');

  useEffect(() => {
    const nextAvail = searchParams.get('availability');
    const nextCat = searchParams.get('category');
    const nextQ = searchParams.get('q');
    if (nextAvail) setAvailability(nextAvail);
    if (nextCat) setCategory(nextCat);
    if (nextQ !== null) setQ(nextQ);
  }, [searchParams]);

  const loadStock = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await receptionService.getStockOverview({
        q: q.trim() || undefined,
        category,
        availability,
        warningOnly: String(warningOnly),
        limit: 100,
      });
      setItems(data.items || []);
      setCategories(data.categories || []);
      if (data.expiryAlertDays) setExpiryAlertDays(data.expiryAlertDays);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load stock view.');
    } finally {
      setLoading(false);
    }
  }, [q, category, availability, warningOnly]);

  useEffect(() => {
    loadStock();
  }, [loadStock]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadStock();
    socket.on('stock:updated', refresh);
    socket.on('payment:confirmed', refresh);
    return () => {
      socket.off('stock:updated', refresh);
      socket.off('payment:confirmed', refresh);
    };
  }, [socketCtx?.socket, loadStock]);

  const roleCrumb = user?.role ? t(`roles.${user.role}`) : t('roles.RECEPTIONIST');

  const columns = [
    { key: 'sku', header: t('stock.sku'), render: (r) => <code>{r.sku}</code> },
    {
      key: 'genericName',
      header: t('stock.medicine'),
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{r.genericName} {r.strength}</div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {[r.brandName, r.dosageForm, r.manufacturer].filter(Boolean).join(' · ')}
          </div>
        </div>
      ),
    },
    { key: 'category', header: t('stock.category') },
    {
      key: 'availableQuantity',
      header: `${t('stock.availableQty')} / Min`,
      render: (r) => {
        const st = r.stockStatus || (r.availableQuantity > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK');
        const sty = STOCK_STATUS_COLORS[st] || STOCK_STATUS_COLORS.IN_STOCK;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700 }}>{r.availableQuantity} {r.unit} verified</span>
              <span className="glass-sidebar__badge" style={{ background: sty.bg, color: sty.color }}>
                {st}
              </span>
            </div>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Min: {r.reorderLevel}
              {r.unverifiedQuantity > 0 ? ` · ${r.unverifiedQuantity} unverified (blocked)` : ''}
            </span>
          </div>
        );
      },
    },
    {
      key: 'earliestExpiry',
      header: 'Batches & Expiry (FEFO)',
      render: (r) =>
        r.earliestExpiry ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
            <span style={{ color: r.hasNearExpiry ? 'var(--status-warning)' : 'inherit', fontWeight: 600 }}>
              {new Date(r.earliestExpiry).toLocaleDateString()}
            </span>
            {r.activeBatchesSummary?.length > 0 && (
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                {r.activeBatchesSummary
                  .slice(0, 2)
                  .map((b) => `${b.batchNumber} (${b.remainingQuantity})`)
                  .join(', ')}
                {r.activeBatchesSummary.length > 2 ? ` +${r.activeBatchesSummary.length - 2}` : ''}
              </span>
            )}
          </div>
        ) : r.unverifiedQuantity > 0 ? (
          <span style={{ color: 'var(--status-warning)', fontSize: '0.78rem', fontWeight: 600 }}>
            Unverified — Pending Expiry
          </span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
    {
      key: 'sellingPrice',
      header: t('stock.sellingPrice'),
      render: (r) => `${Number(r.sellingPrice).toFixed(2)} ${r.currency || 'ETB'}`,
    },
    {
      key: 'warnings',
      header: t('stock.warnings'),
      render: (r) =>
        r.warnings?.length ? (
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
            {r.warnings.map((w) => (
              <span
                key={w}
                style={{
                  padding: '0.16rem 0.5rem',
                  borderRadius: '999px',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  background:
                    w === 'OUT_OF_STOCK' || w === 'CRITICAL_STOCK' || w === 'EXPIRED_BATCH_PRESENT'
                      ? 'var(--status-danger-bg)'
                      : 'var(--status-warning-bg)',
                  color:
                    w === 'OUT_OF_STOCK' || w === 'CRITICAL_STOCK' || w === 'EXPIRED_BATCH_PRESENT'
                      ? 'var(--status-danger)'
                      : 'var(--status-warning)',
                }}
              >
                {w}
              </span>
            ))}
          </div>
        ) : (
          <span style={{ color: 'var(--status-success)', fontSize: '0.8rem', fontWeight: 600 }}>
            OK
          </span>
        ),
    },
  ];

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[roleCrumb, t('nav.stockView')]}
        title={t('stock.title')}
        description="Read-only pharmacy stock availability, nearest valid batch expiry, and selling prices."
      />

      {error && (
        <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />
      )}

      <GlassPanel>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
            gap: '0.85rem',
            marginBottom: '1rem',
            alignItems: 'center',
          }}
        >
          <GlassInput
            placeholder="Search name, brand, strength, category..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            leftIcon={<Search size={16} />}
          />
          <GlassSelect
            aria-label="Category filter"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={[
              { value: 'ALL', label: `${t('stock.category')}: ${t('common.all')}` },
              ...categories.map((c) => ({ value: c, label: c })),
            ]}
          />
          <GlassSelect
            aria-label="Availability filter"
            value={availability}
            onChange={(e) => setAvailability(e.target.value)}
            options={[
              { value: 'ALL', label: 'Availability: All' },
              { value: 'AVAILABLE', label: 'In Stock (Valid > 0)' },
              { value: 'IN_STOCK', label: 'Sufficient Stock' },
              { value: 'LOW_STOCK', label: 'Low Stock' },
              { value: 'CRITICAL_STOCK', label: 'Critical Stock' },
              { value: 'OUT_OF_STOCK', label: 'Out of Stock' },
              { value: 'UNVERIFIED', label: 'Unverified Sample Stock' },
              { value: 'NEAR_EXPIRY', label: `Near Expiry (${expiryAlertDays}d)` },
              { value: 'EXPIRED', label: 'Expired Batch Present' },
            ]}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={warningOnly}
              onChange={(e) => setWarningOnly(e.target.checked)}
            />
            <span>{t('stock.warningsOnly')}</span>
          </label>
        </div>

        <GlassTable
          columns={columns}
          rows={items}
          rowKey="_id"
          emptyMessage={loading ? t('common.loading') : t('stock.noMedicines')}
        />
      </GlassPanel>
    </PageContent>
  );
}
