import { memo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, PackageX, Settings } from 'lucide-react';

const fmtMoney = (val, currency = 'ETB') =>
  `${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;

const fmtDaysLeft = (days) => {
  if (days < 0) return `Expired ${Math.abs(days)}d ago`;
  if (days === 0) return 'Expires today';
  return `${days}d left`;
};

const EXPIRY_STATUS_LABEL = {
  EXPIRED: { label: 'EXPIRED', cls: 'bmc-priority-chip' },
  CRITICAL: { label: 'CRITICAL', cls: 'bmc-priority-chip' },
  URGENT: { label: 'URGENT', cls: 'bmc-priority-chip bmc-priority-chip--urgent' },
  EXPIRING_SOON: { label: 'WARNING', cls: 'bmc-priority-chip bmc-priority-chip--warning' },
};

const buildBatchDetailsUrl = (item) => {
  const batchId = item?.batchId || item?._id;
  if (!batchId) return '/admin/expiry-alerts';
  const params = new URLSearchParams();
  params.set('tab', 'BATCHES');
  params.set('batchId', String(batchId));
  const medId =
    typeof item?.medicineId === 'object' ? item.medicineId?._id : item?.medicineId;
  if (medId) params.set('medicineId', String(medId));
  return `/admin/store/purchases?${params.toString()}`;
};

/**
 * Top-priority red-glowing blinking alert banners strictly for the Main Admin Dashboard.
 * Renders BOTH separate banners simultaneously in strict priority order:
 *   1. Critical Medicine Expiry Alerts
 *   2. Out-of-Stock & Low-Stock Alerts
 */
function AdminTopPriorityAlerts({
  expiryData = null,
  inventory = null,
  currency = 'ETB',
}) {
  const navigate = useNavigate();
  const [selectedBatchId, setSelectedBatchId] = useState(null);
  const [selectedStockMedId, setSelectedStockMedId] = useState(null);

  const expirySummary = expiryData?.summary || {};
  const expiryCount = Number(expirySummary.totalAlertBatchesCount || 0);
  const expiryItems = Array.isArray(expiryData?.items) ? expiryData.items.slice(0, 4) : [];
  const showExpiryBanner = Boolean(expiryData?.hasActiveAlerts) && expiryCount > 0;

  const activeExpiryItem =
    expiryItems.find((it) => String(it.batchId || it._id) === String(selectedBatchId)) ||
    expiryItems[0] ||
    null;

  const outOfStockCount = Number(inventory?.outOfStockCount || 0);
  const lowStockCount = Number(inventory?.lowStockCount || 0);
  const totalStockAlerts = outOfStockCount + lowStockCount;
  const stockItems = Array.isArray(inventory?.lowStockList)
    ? inventory.lowStockList.filter((m) => m.stockStatus !== 'HEALTHY').slice(0, 4)
    : [];
  const showStockBanner = totalStockAlerts > 0;

  const activeStockItem =
    stockItems.find((m) => String(m._id) === String(selectedStockMedId)) || null;

  const buildStockAlertUrl = (med = null) => {
    const params = new URLSearchParams();
    params.set('availability', 'STOCK_ALERTS');
    if (med?._id) params.set('medicineId', String(med._id));
    return `/admin/store/catalog?${params.toString()}`;
  };

  if (!showExpiryBanner && !showStockBanner) {
    return null;
  }

  const handleKeyNav = (e, path) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      navigate(path);
    }
  };

  return (
    <section
      className="bmc-priority-alerts"
      aria-label="Critical Pharmacy Expiry and Stock Alerts"
      data-testid="admin-top-priority-alerts"
    >
      {/* 1. PRIORITY #1: CRITICAL MEDICINE EXPIRY ALERT */}
      {showExpiryBanner && (
        <div
          className="bmc-priority-alert bmc-priority-alert--expiry"
          role="alert"
          tabIndex={0}
          data-testid="priority-expiry-banner"
          onClick={() => navigate('/admin/expiry-alerts')}
          onKeyDown={(e) => handleKeyNav(e, '/admin/expiry-alerts')}
        >
          <div className="bmc-priority-alert__header">
            <div className="bmc-priority-alert__title-group">
              <span className="bmc-priority-alert__icon" aria-hidden="true">
                <AlertTriangle size={22} />
              </span>
              <div style={{ minWidth: 0 }}>
                <div className="bmc-priority-alert__title">
                  CRITICAL MEDICINE EXPIRY ALERT — {expiryCount} ITEM{expiryCount === 1 ? '' : 'S'}
                </div>
                <div className="bmc-priority-alert__subtitle">
                  Value at risk (purchase cost):{' '}
                  <strong>{fmtMoney(expirySummary.totalPurchaseValueAtRisk, expirySummary.currency || currency)}</strong>
                  {' · '}
                  {expirySummary.totalQuantityAtRisk ?? 0} unit(s) across {expiryCount} batch(es)
                </div>
              </div>
            </div>

            <div className="bmc-priority-alert__actions">
              <button
                type="button"
                className="bmc-priority-chip"
                style={{ cursor: 'pointer' }}
                onClick={(e) => {
                  e.stopPropagation();
                  navigate('/admin/expiry-alerts');
                }}
              >
                All Alerts ({expiryCount})
              </button>
              <button
                type="button"
                className="bmc-priority-chip"
                style={{ cursor: 'pointer' }}
                onClick={(e) => {
                  e.stopPropagation();
                  navigate('/admin/settings?tab=expiry');
                }}
              >
                <Settings size={11} /> Alert Settings
              </button>
              <button
                type="button"
                className="bmc-priority-alert__cta"
                data-testid="priority-expiry-view-details"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(buildBatchDetailsUrl(activeExpiryItem));
                }}
              >
                View Details <ArrowRight size={14} />
              </button>
            </div>
          </div>

          <div className="bmc-priority-alert__chips">
            <span className="bmc-priority-chip">
              Expired: {expirySummary.expiredBatchesCount ?? 0}
            </span>
            <span className="bmc-priority-chip">
              Critical (0–7d): {expirySummary.criticalBatchesCount ?? 0}
            </span>
            <span className="bmc-priority-chip bmc-priority-chip--urgent">
              Urgent (8–30d): {expirySummary.urgentBatchesCount ?? 0}
            </span>
            <span className="bmc-priority-chip bmc-priority-chip--warning">
              Warning: {expirySummary.expiringSoonBatchesCount ?? 0}
            </span>
          </div>

          {expiryItems.length > 0 && (
            <div className="bmc-priority-alert__grid">
              {expiryItems.map((item) => {
                const st = EXPIRY_STATUS_LABEL[item.expiryStatus] || EXPIRY_STATUS_LABEL.EXPIRING_SOON;
                const itemBatchId = String(item.batchId || item._id || '');
                const isSelected = Boolean(activeExpiryItem) && String(activeExpiryItem.batchId || activeExpiryItem._id) === itemBatchId;
                return (
                  <div
                    key={itemBatchId}
                    className={`bmc-priority-item bmc-priority-item--interactive ${isSelected ? 'bmc-priority-item--selected' : ''}`}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    data-testid={`priority-expiry-item-${item.batchNumber}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedBatchId(itemBatchId);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedBatchId(itemBatchId);
                      }
                    }}
                  >
                    <div className="bmc-priority-item__top">
                      <span className="bmc-priority-item__name" title={item.medicineName}>
                        {item.medicineName}
                      </span>
                      <span className={st.cls}>{st.label}</span>
                    </div>
                    <div className="bmc-priority-item__meta">
                      <span>Batch: <strong>{item.batchNumber}</strong></span>
                      <span>Exp: <strong>{item.expiryYmd}</strong> ({fmtDaysLeft(item.daysRemaining)})</span>
                      <span>Qty: <strong>{item.availableQuantity} {item.unit}</strong></span>
                      <span>Branch: <strong>{item.branch}</strong></span>
                      <span>Cost: <strong>{fmtMoney(item.purchaseValueAtRisk, expirySummary.currency || currency)}</strong></span>
                    </div>
                    <div className="bmc-priority-item__footer">
                      {isSelected && (
                        <span className="bmc-priority-item__selected-hint">Selected</span>
                      )}
                      <button
                        type="button"
                        className="bmc-priority-item__cta"
                        data-testid={`priority-expiry-view-details-${item.batchNumber}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(buildBatchDetailsUrl(item));
                        }}
                      >
                        View Details <ArrowRight size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. PRIORITY #2: OUT-OF-STOCK & LOW-STOCK ALERT */}
      {showStockBanner && (
        <div
          className="bmc-priority-alert bmc-priority-alert--stock"
          role="alert"
          tabIndex={0}
          data-testid="priority-stock-banner"
          onClick={() => navigate(buildStockAlertUrl())}
          onKeyDown={(e) => handleKeyNav(e, buildStockAlertUrl())}
        >
          <div className="bmc-priority-alert__header">
            <div className="bmc-priority-alert__title-group">
              <span className="bmc-priority-alert__icon" aria-hidden="true">
                <PackageX size={22} />
              </span>
              <div style={{ minWidth: 0 }}>
                <div className="bmc-priority-alert__title">
                  {outOfStockCount > 0
                    ? `OUT OF STOCK & LOW STOCK ALERT — ${totalStockAlerts} MEDICINE${totalStockAlerts === 1 ? '' : 'S'}`
                    : `LOW STOCK ALERT — ${totalStockAlerts} MEDICINE${totalStockAlerts === 1 ? '' : 'S'}`}
                </div>
                <div className="bmc-priority-alert__subtitle">
                  Active medicines at or below configured minimum stock threshold require replenishment.
                </div>
              </div>
            </div>

            <div className="bmc-priority-alert__actions">
              {outOfStockCount > 0 && (
                <button
                  type="button"
                  className="bmc-priority-chip"
                  style={{ cursor: 'pointer' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate('/admin/store/catalog?availability=OUT_OF_STOCK');
                  }}
                >
                  Out of Stock ({outOfStockCount})
                </button>
              )}
              <button
                type="button"
                className="bmc-priority-alert__cta"
                data-testid="priority-stock-view-details"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(buildStockAlertUrl(activeStockItem));
                }}
              >
                View Details <ArrowRight size={14} />
              </button>
            </div>
          </div>

          <div className="bmc-priority-alert__chips">
            <span className="bmc-priority-chip">
              Out of Stock: {outOfStockCount}
            </span>
            <span className="bmc-priority-chip bmc-priority-chip--urgent">
              Low Stock: {lowStockCount}
            </span>
          </div>

          {stockItems.length > 0 && (
            <div className="bmc-priority-alert__grid">
              {stockItems.map((med) => {
                const isOut = med.stockStatus === 'OUT_OF_STOCK';
                const isSelected = Boolean(activeStockItem) && String(activeStockItem._id) === String(med._id);
                return (
                  <div
                    key={med._id}
                    className={`bmc-priority-item bmc-priority-item--interactive ${isSelected ? 'bmc-priority-item--selected' : ''}`}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    data-testid={`priority-stock-item-${med._id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedStockMedId(String(med._id));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedStockMedId(String(med._id));
                      }
                    }}
                  >
                    <div className="bmc-priority-item__top">
                      <span className="bmc-priority-item__name" title={med.nameEn || med.genericName}>
                        {med.nameEn || med.genericName}{med.strength ? ` (${med.strength})` : ''}
                      </span>
                      <span className={isOut ? 'bmc-priority-chip' : 'bmc-priority-chip bmc-priority-chip--urgent'}>
                        {isOut ? 'OUT OF STOCK' : 'LOW STOCK'}
                      </span>
                    </div>
                    <div className="bmc-priority-item__meta">
                      <span>Current: <strong>{med.availableQty} {med.unit}</strong></span>
                      <span>Min Threshold: <strong>{med.reorderLevel}</strong></span>
                      <span>Branch: <strong>{med.branch || 'Main Clinic Store'}</strong></span>
                    </div>
                    <div className="bmc-priority-item__footer">
                      {isSelected && (
                        <span className="bmc-priority-item__selected-hint">Selected</span>
                      )}
                      <button
                        type="button"
                        className="bmc-priority-item__cta"
                        data-testid={`priority-stock-view-details-${med._id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(buildStockAlertUrl(med));
                        }}
                      >
                        View Details <ArrowRight size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default memo(AdminTopPriorityAlerts);
