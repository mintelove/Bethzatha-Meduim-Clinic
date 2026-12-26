import { AlertTriangle, Pill, Plus, PackageSearch, CalendarX2 } from 'lucide-react';
import { GlassButton, GlassNotification } from '../glass';
import { formatCalendarDate } from '../../utils/visitStatus';
import DashboardSection from './DashboardSection';

export default function InventoryIntelligencePanel({
  inventory = {},
  canAddStock = false,
  showExpiry = true,
  onViewStock = null,
  onAddStock = null,
  onViewExpiring = null,
  onMetricSelect = null,
  onSelectBatch = null,
}) {
  const lowStockList = inventory.lowStockList || [];
  const nearExpiryList = showExpiry ? (inventory.nearExpiryList || []) : [];
  const recentMovements = inventory.recentMovements || [];

  const alertTotal =
    (inventory.lowStockCount || 0) +
    (inventory.outOfStockCount || 0) +
    (showExpiry ? (inventory.nearExpiryCount || 0) + (inventory.expiredBatchCount || 0) : 0);

  return (
    <DashboardSection
      title={showExpiry ? 'Inventory & Expiry Intelligence' : 'Drug Stock Availability'}
      subtitle={
        showExpiry
          ? 'Live FEFO stock monitoring, low-stock thresholds, near-expiry batches & expired stock isolation'
          : 'Read-only live drug stock availability and low-stock monitoring'
      }
      icon={AlertTriangle}
      badge={alertTotal > 0 ? `${alertTotal} Alerts` : 'Healthy'}
      headerRight={
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          {onViewStock && (
            <GlassButton size="sm" variant="secondary" leftIcon={<PackageSearch size={14} />} onClick={onViewStock}>
              View Drug Stock
            </GlassButton>
          )}
          {canAddStock && onAddStock && (
            <GlassButton size="sm" leftIcon={<Plus size={14} />} onClick={onAddStock}>
              Add Stock
            </GlassButton>
          )}
          {showExpiry && onViewExpiring && (
            <GlassButton size="sm" variant="ghost" leftIcon={<CalendarX2 size={14} />} onClick={onViewExpiring}>
              Expiring Medicines
            </GlassButton>
          )}
        </div>
      }
    >
      <div className="glass-stat-strip" style={{ marginBottom: '0.95rem' }}>
        {[
          { key: 'ALL', label: 'Active Medicines', value: inventory.totalMedicineTypes ?? 0, color: 'var(--accent-primary)' },
          { key: 'LOW_STOCK', label: 'Low Stock', value: inventory.lowStockCount ?? 0, color: 'var(--status-warning)' },
          { key: 'OUT_OF_STOCK', label: 'Out of Stock', value: inventory.outOfStockCount ?? 0, color: 'var(--status-danger)' },
          ...(showExpiry
            ? [{ key: 'NEAR_EXPIRY', label: 'Near Expiry / Expired', value: `${inventory.nearExpiryCount ?? 0} / ${inventory.expiredBatchCount ?? 0}`, color: 'var(--status-danger)' }]
            : []),
        ].map((cell) => {
          const clickable = Boolean(onMetricSelect);
          return (
            <div
              key={cell.key}
              className={`glass-stat-cell ${clickable ? 'glass-stat-cell--interactive' : ''}`}
              role={clickable ? 'button' : undefined}
              tabIndex={clickable ? 0 : undefined}
              onClick={clickable ? () => onMetricSelect(cell.key) : undefined}
              onKeyDown={
                clickable
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onMetricSelect(cell.key);
                      }
                    }
                  : undefined
              }
            >
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{cell.label}</div>
              <div className="tabular-nums" style={{ fontSize: '1.25rem', fontWeight: 800, color: cell.color }}>
                {cell.value}
              </div>
            </div>
          );
        })}
      </div>

      <div className="cc-two-col">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          <strong style={{ fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Pill size={14} style={{ color: 'var(--status-warning)' }} /> Lowest-Stock & Critical Medicines
          </strong>
          {lowStockList.length === 0 ? (
            <GlassNotification type="success" message="All active medicines are above configured reorder levels." />
          ) : (
            lowStockList.map((med) => {
              const target = Math.max(1, Number(med.reorderLevel) * 2 || 20);
              const pct = Math.min(100, Math.round((Number(med.availableQty) / target) * 100));
              const isOut = med.stockStatus === 'OUT_OF_STOCK';
              const tone = isOut ? 'var(--status-danger)' : 'var(--status-warning)';
              return (
                <div
                  key={med._id}
                  className="glass-surface"
                  style={{ padding: '0.6rem 0.75rem', borderRadius: 'var(--radius-md)', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.84rem' }}>
                      {med.nameEn} {med.strength ? `(${med.strength})` : ''}
                    </span>
                    <span
                      className="glass-sidebar__badge"
                      style={{
                        background: isOut ? 'var(--status-danger-bg)' : 'var(--status-warning-bg)',
                        color: tone,
                      }}
                    >
                      {med.stockStatus.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="cc-stock-meter">
                    <div className="cc-stock-meter__fill" style={{ width: `${pct}%`, background: tone }} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                    <span>Available: <strong style={{ color: tone }}>{med.availableQty} {med.unit}</strong> (Min: {med.reorderLevel})</span>
                    <span>{med.nearestExpiry ? `Next Exp: ${new Date(med.nearestExpiry).toLocaleDateString()}` : 'No active batch'}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {showExpiry && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          <strong style={{ fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <CalendarX2 size={14} style={{ color: 'var(--status-danger)' }} /> Near-Expiry Batches & Stock Ledger
          </strong>
          {nearExpiryList.length === 0 ? (
            <GlassNotification type="info" message="No active medicine batches approaching expiry window." />
          ) : (
            nearExpiryList.map((b) => (
              <div
                key={b._id}
                className="glass-surface"
                role={onSelectBatch ? 'button' : undefined}
                tabIndex={onSelectBatch ? 0 : undefined}
                onClick={onSelectBatch ? () => onSelectBatch(b) : undefined}
                onKeyDown={
                  onSelectBatch
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectBatch(b);
                        }
                      }
                    : undefined
                }
                style={{
                  padding: '0.55rem 0.75rem',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  cursor: onSelectBatch ? 'pointer' : 'default',
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.83rem' }}>{b.medicineName}</div>
                  <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                    Batch {b.batchNumber} · Qty {b.remainingQuantity}
                  </div>
                </div>
                <span className="glass-sidebar__badge" style={{ background: 'var(--status-warning-bg)', color: 'var(--status-warning)' }}>
                  Exp {formatCalendarDate(b.expiryDate)}
                </span>
              </div>
            ))
          )}

          {recentMovements.length > 0 && (
            <div style={{ marginTop: '0.35rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                Recent Stock Movements
              </span>
              {recentMovements.slice(0, 4).map((tx) => (
                <div
                  key={tx._id}
                  style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', padding: '0.3rem 0.45rem', borderBottom: '1px solid var(--glass-border)' }}
                >
                  <span>
                    <code>{tx.transactionNumber}</code> · {tx.medicineId?.nameEn || 'Item'} ({tx.transactionType})
                  </span>
                  <strong style={{ color: tx.quantityChange >= 0 ? 'var(--status-success)' : 'var(--status-warning)' }}>
                    {tx.quantityChange > 0 ? `+${tx.quantityChange}` : tx.quantityChange}
                  </strong>
                </div>
              ))}
            </div>
          )}
        </div>
        )}
      </div>
    </DashboardSection>
  );
}
