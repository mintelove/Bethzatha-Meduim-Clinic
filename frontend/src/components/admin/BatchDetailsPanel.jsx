import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarClock,
  CheckCircle2,
  Edit3,
  History,
  Package,
  Pill,
  Receipt,
  ShieldAlert,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import {
  GlassButton,
  GlassNotification,
  GlassPanel,
  GlassTable,
} from '../glass';
import { ClinicLoadingAnimation } from '../common/ClinicLoadingAnimation';
import { formatCalendarDate } from '../../utils/visitStatus';

const STATUS_META = {
  EXPIRED: {
    label: 'EXPIRED',
    tone: 'danger',
    color: '#ef4444',
    bg: 'rgba(239, 68, 68, 0.14)',
    border: 'rgba(239, 68, 68, 0.45)',
  },
  CRITICAL: {
    label: 'CRITICAL (0–7 DAYS)',
    tone: 'danger',
    color: '#f87171',
    bg: 'rgba(239, 68, 68, 0.12)',
    border: 'rgba(248, 113, 113, 0.42)',
  },
  URGENT: {
    label: 'URGENT (8–30 DAYS)',
    tone: 'warning',
    color: '#f97316',
    bg: 'rgba(249, 115, 22, 0.12)',
    border: 'rgba(249, 115, 22, 0.4)',
  },
  EXPIRING_SOON: {
    label: 'EXPIRING SOON',
    tone: 'warning',
    color: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.4)',
  },
  UNVERIFIED: {
    label: 'UNVERIFIED EXPIRY',
    tone: 'warning',
    color: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.4)',
  },
  SAFE: {
    label: 'SAFE / VALID',
    tone: 'success',
    color: '#10b981',
    bg: 'rgba(16, 185, 129, 0.12)',
    border: 'rgba(16, 185, 129, 0.4)',
  },
};

const fmtMoney = (val, currency = 'ETB') =>
  `${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;

const fmtDaysRemaining = (days) => {
  if (days === null || days === undefined) return 'Not verified';
  if (days < 0) return `Expired ${Math.abs(days)} day(s) ago`;
  if (days === 0) return 'Expires today (0 days left)';
  return `${days} day(s) remaining`;
};

const fmtDateTime = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString();
};

export default function BatchDetailsPanel({
  details = null,
  loading = false,
  error = '',
  onBackToDashboard,
  onOpenAllAlerts,
  onClearSelection,
  onEditBatch,
  onAdjustBatch,
  onRetry,
}) {
  if (loading && !details) {
    return (
      <GlassPanel className="bmc-batch-detail-panel" data-testid="selected-batch-details-panel">
        <div className="bmc-batch-detail-nav">
          <GlassButton size="sm" variant="ghost" leftIcon={<ArrowLeft size={14} />} onClick={onBackToDashboard}>
            Back to Admin Dashboard
          </GlassButton>
          {onClearSelection && (
            <GlassButton size="sm" variant="ghost" leftIcon={<X size={14} />} onClick={onClearSelection}>
              Close
            </GlassButton>
          )}
        </div>
        <ClinicLoadingAnimation variant="inline" label="Loading medicine batch details" />
      </GlassPanel>
    );
  }

  if (error) {
    return (
      <GlassPanel className="bmc-batch-detail-panel" data-testid="selected-batch-details-panel">
        <div className="bmc-batch-detail-nav">
          <GlassButton size="sm" variant="ghost" leftIcon={<ArrowLeft size={14} />} onClick={onBackToDashboard}>
            Back to Admin Dashboard
          </GlassButton>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {onOpenAllAlerts && (
              <GlassButton size="sm" variant="secondary" onClick={onOpenAllAlerts}>
                All Expiry Alerts
              </GlassButton>
            )}
            {onClearSelection && (
              <GlassButton size="sm" variant="ghost" leftIcon={<X size={14} />} onClick={onClearSelection}>
                View All Batches
              </GlassButton>
            )}
          </div>
        </div>
        <GlassNotification
          type="danger"
          title="Medicine Batch Not Found"
          message={error}
          action={onRetry ? { label: 'Retry', onClick: onRetry } : undefined}
        />
      </GlassPanel>
    );
  }

  const batch = details?.batch;
  if (!batch) return null;

  const stockHistory = Array.isArray(details?.stockHistory) ? details.stockHistory : [];
  const currency = batch.currency || 'ETB';
  const statusMeta = STATUS_META[batch.expiryStatus] || STATUS_META.SAFE;
  const supplier = batch.supplier || (batch.supplierId && typeof batch.supplierId === 'object' ? batch.supplierId : null);
  const purchase = batch.purchase || (batch.purchaseId && typeof batch.purchaseId === 'object' ? batch.purchaseId : null);
  const unit = batch.unit || batch.medicineId?.unit || 'UNIT';
  const medIdDisplay = batch.medicineObjectId || batch.medicineId?._id || '—';

  const historyColumns = [
    {
      key: 'transactionNumber',
      header: 'Tx #',
      render: (r) => <code>{r.transactionNumber}</code>,
    },
    {
      key: 'occurredAt',
      header: 'Date & Time',
      render: (r) => fmtDateTime(r.occurredAt || r.createdAt),
    },
    {
      key: 'transactionType',
      header: 'Type',
      render: (r) => <span className="glass-sidebar__badge">{r.transactionType}</span>,
    },
    {
      key: 'quantity',
      header: 'Stock Movement',
      render: (r) => (
        <span className="tabular-nums">
          {r.previousQuantity} →{' '}
          <strong style={{ color: r.quantityChange >= 0 ? 'var(--status-success)' : 'var(--status-danger)' }}>
            {r.quantityChange > 0 ? `+${r.quantityChange}` : r.quantityChange}
          </strong>{' '}
          → <strong>{r.newQuantity}</strong>
        </span>
      ),
    },
    {
      key: 'responsible',
      header: 'Recorded By',
      render: (r) => r.responsibleUserId?.displayName || r.responsibleUserId?.username || 'System',
    },
    {
      key: 'reason',
      header: 'Reference / Reason',
      render: (r) => (
        <span>
          {r.referenceNumber ? <code>{r.referenceNumber}</code> : null}
          {r.referenceNumber && r.reason ? ' · ' : ''}
          {r.reason || (r.referenceNumber ? '' : '—')}
        </span>
      ),
    },
  ];

  return (
    <GlassPanel
      className="bmc-batch-detail-panel"
      data-testid="selected-batch-details-panel"
      style={{
        border: `1.5px solid ${statusMeta.border}`,
        boxShadow: `0 0 0 1px ${statusMeta.border}, 0 12px 28px rgba(0, 0, 0, 0.14)`,
      }}
    >
      {/* Navigation & Quick Actions */}
      <div className="bmc-batch-detail-nav">
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          <GlassButton
            size="sm"
            variant="ghost"
            leftIcon={<ArrowLeft size={14} />}
            onClick={onBackToDashboard}
          >
            Back to Admin Dashboard
          </GlassButton>
          {onOpenAllAlerts && (
            <GlassButton size="sm" variant="secondary" onClick={onOpenAllAlerts}>
              All Expiry Alerts
            </GlassButton>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          {onEditBatch && (
            <GlassButton
              size="sm"
              variant="primary"
              leftIcon={<Edit3 size={14} />}
              data-testid="selected-batch-edit-btn"
              onClick={() => onEditBatch(batch)}
            >
              Edit Batch
            </GlassButton>
          )}
          {onAdjustBatch && (
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<Wrench size={14} />}
              onClick={() => onAdjustBatch(batch)}
            >
              Adjust Stock
            </GlassButton>
          )}
          {onClearSelection && (
            <GlassButton
              size="sm"
              variant="ghost"
              leftIcon={<X size={14} />}
              onClick={onClearSelection}
            >
              Close
            </GlassButton>
          )}
        </div>
      </div>

      {/* Prominent Expiry Status Banner */}
      <div
        className="bmc-batch-detail-hero"
        style={{
          background: statusMeta.bg,
          borderColor: statusMeta.border,
        }}
      >
        <div className="bmc-batch-detail-hero__main">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {batch.expiryStatus === 'SAFE' ? (
              <CheckCircle2 size={20} style={{ color: statusMeta.color, flexShrink: 0 }} />
            ) : (
              <AlertTriangle size={20} style={{ color: statusMeta.color, flexShrink: 0 }} />
            )}
            <h2
              className="bmc-batch-detail-hero__title"
              data-testid="selected-batch-medicine-name"
            >
              {batch.medicineName}
            </h2>
            <span
              className={`bmc-exp-pill bmc-exp-pill--${batch.expiryStatus}`}
              data-testid="selected-batch-expiry-status"
            >
              {statusMeta.label}
            </span>
          </div>
          <div className="bmc-batch-detail-hero__subtitle">
            <span>
              Batch: <strong data-testid="selected-batch-number">{batch.batchNumber}</strong>
            </span>
            <span>·</span>
            <span>
              Category: <strong>{batch.medicineCategory || 'General'}</strong>
            </span>
            {batch.medicineSku && (
              <>
                <span>·</span>
                <span>
                  SKU: <code>{batch.medicineSku}</code>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="bmc-batch-detail-hero__expiry">
          <div className="bmc-batch-detail-hero__metric">
            <span className="bmc-batch-detail-label">Expiry Date</span>
            <strong
              className="tabular-nums"
              style={{ fontSize: '1.02rem', color: statusMeta.color }}
              data-testid="selected-batch-expiry-date"
            >
              {batch.expiryYmd || formatCalendarDate(batch.expiryDate) || 'Not Set'}
            </strong>
          </div>
          <div className="bmc-batch-detail-hero__metric">
            <span className="bmc-batch-detail-label">Days Remaining</span>
            <strong
              className="tabular-nums"
              style={{ fontSize: '0.96rem', color: statusMeta.color }}
              data-testid="selected-batch-days-remaining"
            >
              {fmtDaysRemaining(batch.daysRemaining)}
            </strong>
          </div>
          <div className="bmc-batch-detail-hero__metric">
            <span className="bmc-batch-detail-label">Purchase Value at Risk</span>
            <strong
              className="tabular-nums"
              style={{ fontSize: '1.02rem', color: statusMeta.color }}
              data-testid="selected-batch-value-at-risk"
            >
              {fmtMoney(batch.totalPurchaseValueAtRisk, currency)}
            </strong>
          </div>
        </div>
      </div>

      {/* Detailed Structured Cards Grid */}
      <div className="bmc-batch-detail-grid">
        {/* 1. Medicine Information */}
        <section className="bmc-batch-detail-card">
          <h3 className="bmc-batch-detail-card__title">
            <Pill size={15} /> Medicine Information
          </h3>
          <dl className="bmc-batch-detail-dl">
            <div>
              <dt>Medicine Name</dt>
              <dd>{batch.medicineName}</dd>
            </div>
            <div>
              <dt>Medicine ID</dt>
              <dd><code data-testid="selected-batch-medicine-id">{medIdDisplay}</code></dd>
            </div>
            <div>
              <dt>SKU</dt>
              <dd><code>{batch.medicineSku || '—'}</code></dd>
            </div>
            <div>
              <dt>Category</dt>
              <dd>{batch.medicineCategory || 'General'}</dd>
            </div>
            <div>
              <dt>Strength / Form</dt>
              <dd>
                {[batch.strength, batch.dosageForm].filter(Boolean).join(' · ') || '—'}
              </dd>
            </div>
            <div>
              <dt>Unit / Manufacturer</dt>
              <dd>{[unit, batch.manufacturer].filter(Boolean).join(' · ')}</dd>
            </div>
          </dl>
        </section>

        {/* 2. Stock Quantities & Valuation */}
        <section className="bmc-batch-detail-card">
          <h3 className="bmc-batch-detail-card__title">
            <Package size={15} /> Quantities &amp; Pricing
          </h3>
          <dl className="bmc-batch-detail-dl">
            <div>
              <dt>Available Quantity</dt>
              <dd className="tabular-nums" data-testid="selected-batch-available-qty">
                <strong>{batch.availableQuantity} {unit}</strong>
              </dd>
            </div>
            <div>
              <dt>Received Quantity</dt>
              <dd className="tabular-nums" data-testid="selected-batch-received-qty">
                {batch.receivedQuantity} {unit}
              </dd>
            </div>
            <div>
              <dt>Remaining Quantity</dt>
              <dd className="tabular-nums" data-testid="selected-batch-remaining-qty">
                <strong>{batch.remainingQuantity} {unit}</strong>
              </dd>
            </div>
            <div>
              <dt>Purchase Price / Unit</dt>
              <dd className="tabular-nums" data-testid="selected-batch-purchase-price">
                {fmtMoney(batch.purchasePrice, currency)}
              </dd>
            </div>
            <div>
              <dt>Total Purchase Value at Risk</dt>
              <dd className="tabular-nums">
                <strong style={{ color: statusMeta.color }}>
                  {fmtMoney(batch.totalPurchaseValueAtRisk, currency)}
                </strong>
              </dd>
            </div>
            <div>
              <dt>Selling Price / Unit</dt>
              <dd className="tabular-nums" data-testid="selected-batch-selling-price">
                {fmtMoney(batch.sellingPrice, currency)}
              </dd>
            </div>
          </dl>
        </section>

        {/* 3. Batch Dates, Status & Branch */}
        <section className="bmc-batch-detail-card">
          <h3 className="bmc-batch-detail-card__title">
            <CalendarClock size={15} /> Batch Metadata &amp; Branch
          </h3>
          <dl className="bmc-batch-detail-dl">
            <div>
              <dt>Batch ID</dt>
              <dd><code data-testid="selected-batch-id">{String(batch._id || batch.batchId)}</code></dd>
            </div>
            <div>
              <dt>Batch Status</dt>
              <dd>
                <span className="glass-sidebar__badge">
                  {batch.isExpired && batch.remainingQuantity > 0 ? 'EXPIRED_BLOCKED' : batch.status}
                </span>
              </dd>
            </div>
            <div>
              <dt>Branch</dt>
              <dd style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                <Building2 size={13} /> {batch.branch || 'Main Clinic Store'}
              </dd>
            </div>
            <div>
              <dt>Manufacture Date</dt>
              <dd className="tabular-nums">
                {batch.manufactureDate ? formatCalendarDate(batch.manufactureDate) : '—'}
              </dd>
            </div>
            <div>
              <dt>Received / Created Date</dt>
              <dd className="tabular-nums">{fmtDateTime(batch.receivedAt || batch.createdAt)}</dd>
            </div>
            <div>
              <dt>Verification</dt>
              <dd>
                {batch.isUnverified ? (
                  <span style={{ color: 'var(--status-warning)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                    <ShieldAlert size={13} /> Unverified
                  </span>
                ) : (
                  <span style={{ color: 'var(--status-success)', fontWeight: 600 }}>
                    Verified{batch.verifiedBy?.displayName ? ` by ${batch.verifiedBy.displayName}` : ''}
                  </span>
                )}
              </dd>
            </div>
          </dl>
        </section>

        {/* 4. Supplier & Purchase Record */}
        <section className="bmc-batch-detail-card">
          <h3 className="bmc-batch-detail-card__title">
            <Truck size={15} /> Supplier &amp; Purchase Info
          </h3>
          <dl className="bmc-batch-detail-dl">
            <div>
              <dt>Supplier Name</dt>
              <dd data-testid="selected-batch-supplier">
                {supplier?.name || 'Direct Entry / Not Specified'}
              </dd>
            </div>
            <div>
              <dt>Supplier Code</dt>
              <dd>{supplier?.supplierCode ? <code>{supplier.supplierCode}</code> : '—'}</dd>
            </div>
            <div>
              <dt>Contact Person</dt>
              <dd>{supplier?.contactPerson || '—'}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>{supplier?.phone || '—'}</dd>
            </div>
            <div>
              <dt>Address</dt>
              <dd>{supplier?.address || '—'}</dd>
            </div>
            <div>
              <dt>Purchase Order</dt>
              <dd style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                <Receipt size={13} />
                {purchase?.purchaseNumber ? (
                  <>
                    <code>{purchase.purchaseNumber}</code>
                    {purchase.supplierInvoiceRef ? ` (Inv: ${purchase.supplierInvoiceRef})` : ''}
                  </>
                ) : (
                  'Direct Stock Batch'
                )}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Batch Stock History */}
      <div className="bmc-batch-detail-history" data-testid="selected-batch-stock-history">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <h3 className="bmc-batch-detail-card__title" style={{ margin: 0 }}>
            <History size={15} /> Batch Stock History ({stockHistory.length})
          </h3>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Immutable movement ledger for batch <code>{batch.batchNumber}</code>
          </span>
        </div>

        <GlassTable
          columns={historyColumns}
          rows={stockHistory}
          rowKey="_id"
          emptyMessage="No stock movement transactions recorded yet for this batch."
        />
      </div>
    </GlassPanel>
  );
}
