import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarX2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  LayoutGrid,
  List,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ArrowRight,
  Info,
  Edit3,
  Eye,
} from 'lucide-react';
import {
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassModal,
  GlassNotification,
} from '../glass';
import { adminService } from '../../services/admin.service';
import { useSocket } from '../../context/SocketContext';
import { ClinicLoadingAnimation } from '../common/ClinicLoadingAnimation';
import ExpirySettingsPanel from './ExpirySettingsPanel';
import EditBatchModal from './EditBatchModal';

const STATUS_META = {
  EXPIRED: { label: 'Expired', short: 'Critical / Expired', color: '#ef4444' },
  CRITICAL: { label: 'Critical (0–7d)', short: 'Critical', color: '#f87171' },
  URGENT: { label: 'Urgent (8–30d)', short: 'Urgent', color: '#f97316' },
  EXPIRING_SOON: { label: 'Expiring Soon', short: 'Expiring Soon', color: '#f59e0b' },
  SAFE: { label: 'Safe', short: 'Safe', color: '#10b981' },
};

const fmtMoney = (val, currency = 'ETB') =>
  `${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;

const fmtDays = (days) => {
  if (days < 0) return `Expired ${Math.abs(days)}d ago`;
  if (days === 0) return 'Expires Today';
  return `${days}d left`;
};

const formatWindowLabel = (cfg) => {
  if (!cfg) return '2 MONTHS';
  if (cfg.enabled === false) return 'UPCOMING OFF';
  const n = cfg.leadTime ?? 2;
  const u = (cfg.unit || 'MONTHS').toUpperCase();
  const s = n === 1 ? u.slice(0, -1) : u;
  return `${n} ${s}`;
};

export default function ExpiryAlertsSection({
  hideWhenEmpty = false,
  onSummaryChange = null,
  showConfigButton = true,
  initialShowSafe = false,
}) {
  const navigate = useNavigate();
  const socketCtx = useSocket();
  const socket = socketCtx?.socket;

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [configOpen, setConfigOpen] = useState(false);
  const [editAlertBatch, setEditAlertBatch] = useState(null);
  const [viewMode, setViewMode] = useState('cards'); // "cards" (Hana-style) | "table"
  const [expandedIds, setExpandedIds] = useState({});

  const [status, setStatus] = useState(initialShowSafe ? 'ALL' : 'ALL_ALERTS');
  const [category, setCategory] = useState('ALL');
  const [branch, setBranch] = useState('ALL');
  const [q, setQ] = useState('');
  const [sortBy, setSortBy] = useState('expiryDate');
  const [sortDir, setSortDir] = useState('asc');
  const [page, setPage] = useState(1);
  const [includeSafe, setIncludeSafe] = useState(initialShowSafe);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminService.getExpiryAlerts({
        status,
        category,
        branch,
        q,
        sortBy,
        sortDir,
        page,
        limit: 15,
        includeSafe: includeSafe || status === 'SAFE' || status === 'ALL',
      });
      setData(res);
      onSummaryChange?.(res.summary);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load drug expiry notifications.');
    } finally {
      setLoading(false);
    }
  }, [status, category, branch, q, sortBy, sortDir, page, includeSafe, onSummaryChange]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadAlerts();
    }, q ? 220 : 0);
    return () => clearTimeout(timer);
  }, [loadAlerts, q]);

  useEffect(() => {
    if (!socket) return undefined;
    const refresh = () => loadAlerts();
    socket.on('stock:updated', refresh);
    return () => socket.off('stock:updated', refresh);
  }, [socket, loadAlerts]);

  const summary = data?.summary || {
    expiredBatchesCount: 0,
    criticalBatchesCount: 0,
    urgentBatchesCount: 0,
    expiringSoonBatchesCount: 0,
    totalAlertBatchesCount: 0,
    totalQuantityAtRisk: 0,
    totalPurchaseValueAtRisk: 0,
    currency: 'ETB',
  };
  const cfg = data?.settings;
  const items = data?.items || [];
  const meta = data?.meta || { page: 1, totalPages: 1, total: 0 };
  const hasActiveAlerts = Boolean(data?.hasActiveAlerts);
  const showFullReport = includeSafe || status === 'SAFE' || status === 'ALL';
  const nonExpiredAlerts = Math.max(
    0,
    Number(summary.totalAlertBatchesCount || 0) - Number(summary.expiredBatchesCount || 0)
  );

  const handleFilterStatus = (nextStatus) => {
    setStatus(nextStatus);
    setPage(1);
    setIncludeSafe(nextStatus === 'SAFE' || nextStatus === 'ALL');
  };

  const toggleExpand = (id) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (loading && !data) {
    return (
      <GlassPanel>
        <ClinicLoadingAnimation variant="inline" label="Checking medicine batch expiry alerts" />
      </GlassPanel>
    );
  }

  if (error && !data) {
    return (
      <GlassNotification
        type="danger"
        message={error}
        action={{ label: 'Retry', onClick: loadAlerts }}
      />
    );
  }

  // Clean zero-alert state when no batch has reached the configured threshold
  if (!hasActiveAlerts && !showFullReport) {
    if (hideWhenEmpty) return null;
    return (
      <>
        <GlassPanel className="bmc-exp-panel" id="dashboard-expiry-alerts-section">
          <div className="bmc-exp-empty">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
              <ShieldCheck size={22} style={{ color: '#10b981', flexShrink: 0 }} />
              <div>
                <div className="bmc-exp-eyebrow" style={{ color: '#10b981', marginBottom: '0.1rem' }}>
                  EXPIRY SAFETY MONITOR · {formatWindowLabel(cfg)} WINDOW
                </div>
                <strong style={{ fontSize: '0.94rem', display: 'block' }}>
                  No Drug Expiry Alerts
                </strong>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {cfg?.enabled === false
                    ? 'Upcoming expiry notifications are paused, and no expired stock batches remain.'
                    : `All stocked drug batches are healthy outside your ${cfg?.leadTime ?? 2} ${(cfg?.unit || 'MONTHS').toLowerCase()} alert window (cutoff: ${cfg?.thresholdYmd || '—'}).`}
                </span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <GlassButton
                size="sm"
                variant="ghost"
                onClick={() => handleFilterStatus('ALL')}
              >
                View Full Report
              </GlassButton>
              {showConfigButton && (
                <GlassButton
                  size="sm"
                  variant="secondary"
                  leftIcon={<Settings size={14} />}
                  onClick={() => setConfigOpen(true)}
                >
                  Alert Settings
                </GlassButton>
              )}
            </div>
          </div>
        </GlassPanel>

        <GlassModal
          isOpen={configOpen}
          onClose={() => setConfigOpen(false)}
          size="lg"
          title="Drug Expiry Notification Settings"
        >
          <ExpirySettingsPanel
            compact
            onSaved={() => {
              setConfigOpen(false);
              loadAlerts();
            }}
          />
        </GlassModal>
      </>
    );
  }

  const buildBatchDetailsUrl = (item) => {
    const batchId = item?.batchId || item?._id;
    if (!batchId) return '/admin/store/purchases?tab=BATCHES';
    const params = new URLSearchParams();
    params.set('tab', 'BATCHES');
    params.set('batchId', String(batchId));
    const medId = typeof item?.medicineId === 'object' ? item.medicineId?._id : item?.medicineId;
    if (medId) params.set('medicineId', String(medId));
    return `/admin/store/purchases?${params.toString()}`;
  };

  const columns = [
    {
      key: 'medicineName',
      header: 'Drug Name',
      render: (r) => (
        <div>
          <strong style={{ display: 'block', fontSize: '0.86rem' }}>{r.medicineName}</strong>
          <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            {r.category} · {r.branch}{r.supplierName ? ` · ${r.supplierName}` : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'batchNumber',
      header: 'Batch No.',
      render: (r) => <code>{r.batchNumber}</code>,
    },
    {
      key: 'expiryYmd',
      header: 'Expiry Date',
      render: (r) => <span className="tabular-nums">{r.expiryYmd}</span>,
    },
    {
      key: 'daysRemaining',
      header: 'Days Remaining',
      render: (r) => (
        <strong className="tabular-nums" style={{ color: (STATUS_META[r.expiryStatus] || STATUS_META.SAFE).color }}>
          {fmtDays(r.daysRemaining)}
        </strong>
      ),
    },
    {
      key: 'availableQuantity',
      header: 'Available Qty',
      render: (r) => (
        <span className="tabular-nums">
          <strong>{r.availableQuantity}</strong> {r.unit}
        </span>
      ),
    },
    {
      key: 'purchaseValueAtRisk',
      header: 'Purchase Value',
      render: (r) => (
        <div className="tabular-nums">
          <strong>{fmtMoney(r.purchaseValueAtRisk, summary.currency)}</strong>
          <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
            @ {fmtMoney(r.purchasePrice, summary.currency)} / {r.unit}
          </div>
        </div>
      ),
    },
    {
      key: 'expiryStatus',
      header: 'Status',
      render: (r) => (
        <span className={`bmc-exp-pill bmc-exp-pill--${r.expiryStatus}`}>
          {(STATUS_META[r.expiryStatus] || STATUS_META.SAFE).label}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
          <GlassButton
            size="sm"
            variant="primary"
            leftIcon={<Eye size={13} />}
            onClick={() => navigate(buildBatchDetailsUrl(r))}
          >
            View Details
          </GlassButton>
          <GlassButton
            size="sm"
            variant="ghost"
            leftIcon={<Edit3 size={13} />}
            onClick={() =>
              setEditAlertBatch({
                _id: r._id,
                batchNumber: r.batchNumber,
                expiryDate: r.expiryDate || r.expiryYmd,
                remainingQuantity: r.availableQuantity,
                unitCost: r.purchasePrice,
                sellingPrice: r.sellingPrice ?? null,
                medicineId: {
                  _id: r.medicineId,
                  medicineName: r.medicineName,
                  genericName: r.genericName,
                  sku: r.sku,
                },
              })
            }
          >
            Edit Expiry
          </GlassButton>
        </div>
      ),
    },
  ];

  const kpiCards = [
    { key: 'ALL_ALERTS', label: 'Total Affected Batches', value: summary.totalAlertBatchesCount, sub: `${summary.totalQuantityAtRisk.toLocaleString('en-US')} total units at risk`, color: '#38bdf8' },
    { key: 'EXPIRED', label: 'Expired Batches', value: summary.expiredBatchesCount, sub: 'Past expiry date (qty > 0)', color: '#ef4444' },
    { key: 'CRITICAL', label: 'Critical (0–7 Days)', value: summary.criticalBatchesCount, sub: 'Immediate action needed', color: '#f87171' },
    { key: 'EXPIRING_SOON', label: 'Expiring Soon', value: summary.expiringSoonBatchesCount + summary.urgentBatchesCount, sub: `${summary.urgentBatchesCount} urgent (8–30d)`, color: '#f59e0b' },
    { key: 'ALL_ALERTS_VAL', filterKey: 'ALL_ALERTS', label: 'Purchase Value at Risk', value: fmtMoney(summary.totalPurchaseValueAtRisk, summary.currency), sub: 'Based on batch purchase cost', color: '#0d9488' },
  ];

  return (
    <GlassPanel
      className={`bmc-exp-panel ${summary.expiredBatchesCount > 0 ? 'bmc-exp-panel--has-expired' : 'bmc-exp-panel--has-alerts'}`}
      id="dashboard-expiry-alerts-section"
      data-testid="admin-expiry-alerts-section"
    >
      {/* Hana Drug Shop-inspired header */}
      <div className="bmc-exp-header">
        <div>
          <div className="bmc-exp-eyebrow">
            EXPIRY SAFETY MONITOR · {formatWindowLabel(cfg)} WINDOW · {cfg?.timezone || 'Africa/Addis_Ababa'}
          </div>
          <h3 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <CalendarX2 size={20} style={{ color: summary.expiredBatchesCount > 0 ? '#ef4444' : '#f59e0b', flexShrink: 0 }} />
            <span>Expiring Drugs &amp; Critical Batches</span>
          </h3>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            {cfg?.enabled === false
              ? 'Upcoming expiry alerts are paused — showing expired stock batches remaining in inventory.'
              : `Real-time per-batch monitor for expired drugs and batches expiring on or before ${cfg?.thresholdYmd || '—'}.`}
          </p>
        </div>

        <div className="bmc-exp-header__right">
          <div className="bmc-exp-chips">
            <button
              type="button"
              className="bmc-exp-chip bmc-exp-chip--expired"
              onClick={() => handleFilterStatus('EXPIRED')}
            >
              Expired Drugs ({summary.expiredBatchesCount})
            </button>
            <button
              type="button"
              className="bmc-exp-chip bmc-exp-chip--soon"
              onClick={() => handleFilterStatus('ALL_ALERTS')}
            >
              Expiring Drugs ({nonExpiredAlerts})
            </button>
            {summary.criticalBatchesCount > 0 && (
              <button
                type="button"
                className="bmc-exp-chip bmc-exp-chip--critical"
                onClick={() => handleFilterStatus('CRITICAL')}
              >
                Critical ({summary.criticalBatchesCount})
              </button>
            )}
            {summary.urgentBatchesCount > 0 && (
              <button
                type="button"
                className="bmc-exp-chip bmc-exp-chip--urgent"
                onClick={() => handleFilterStatus('URGENT')}
              >
                Urgent ({summary.urgentBatchesCount})
              </button>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <GlassButton size="sm" variant="ghost" leftIcon={<RefreshCw size={14} />} onClick={loadAlerts}>
              Refresh
            </GlassButton>
            {showConfigButton && (
              <GlassButton size="sm" variant="secondary" leftIcon={<Settings size={14} />} onClick={() => setConfigOpen(true)}>
                Alert Settings
              </GlassButton>
            )}
            <GlassButton size="sm" rightIcon={<ArrowRight size={14} />} onClick={() => navigate('/admin/store/catalog')}>
              Manage Batches
            </GlassButton>
          </div>
        </div>
      </div>

      {/* Clickable Summary KPI Cards */}
      <div className="bmc-exp-kpis">
        {kpiCards.map((card) => {
          const targetFilter = card.filterKey || card.key;
          const isSelected = status === targetFilter && card.key !== 'ALL_ALERTS_VAL';
          return (
            <button
              key={card.key}
              type="button"
              className="bmc-exp-kpi"
              onClick={() => handleFilterStatus(targetFilter)}
              style={{
                borderColor: isSelected ? card.color : undefined,
                background: isSelected ? `${card.color}18` : undefined,
              }}
            >
              <div className="bmc-exp-kpi__label">{card.label}</div>
              <div className="bmc-exp-kpi__value" style={{ color: card.color }}>{card.value}</div>
              <div className="bmc-exp-kpi__sub">{card.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Compact Toolbar + Cards / Table View Toggle */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 155px), 1fr))', gap: '0.5rem', flex: '1 1 560px' }}>
          <GlassInput
            placeholder="Search drug or batch #..."
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
            leftIcon={<Search size={14} />}
          />
          <GlassSelect
            value={status}
            onChange={(e) => handleFilterStatus(e.target.value)}
            options={[
              { value: 'ALL_ALERTS', label: 'Status: All Alerts' },
              { value: 'EXPIRED', label: 'Expired' },
              { value: 'CRITICAL', label: 'Critical (0–7d)' },
              { value: 'URGENT', label: 'Urgent (8–30d)' },
              { value: 'EXPIRING_SOON', label: 'Expiring Soon' },
              { value: 'SAFE', label: 'Safe Batches' },
              { value: 'ALL', label: 'All Batches (Full Report)' },
            ]}
          />
          <GlassSelect
            value={category}
            onChange={(e) => { setCategory(e.target.value); setPage(1); }}
            options={[
              { value: 'ALL', label: 'Category: All' },
              ...(data?.filters?.categories || []).map((c) => ({ value: c, label: c })),
            ]}
          />
          <GlassSelect
            value={branch}
            onChange={(e) => { setBranch(e.target.value); setPage(1); }}
            options={[
              { value: 'ALL', label: 'Branch: All' },
              ...(data?.filters?.branches || []).map((b) => ({ value: b, label: b })),
            ]}
          />
          <GlassSelect
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [field, dir] = e.target.value.split(':');
              setSortBy(field);
              setSortDir(dir);
              setPage(1);
            }}
            options={[
              { value: 'expiryDate:asc', label: 'Sort: Soonest Expiry' },
              { value: 'daysRemaining:asc', label: 'Sort: Fewest Days Left' },
              { value: 'availableQuantity:desc', label: 'Sort: Highest Quantity' },
              { value: 'purchaseValueAtRisk:desc', label: 'Sort: Highest Value at Risk' },
              { value: 'expiryDate:desc', label: 'Sort: Latest Expiry' },
            ]}
          />
        </div>

        <div style={{ display: 'inline-flex', gap: '0.3rem', flexShrink: 0 }}>
          <GlassButton
            size="sm"
            variant={viewMode === 'cards' ? 'primary' : 'ghost'}
            leftIcon={<LayoutGrid size={14} />}
            onClick={() => setViewMode('cards')}
          >
            Cards
          </GlassButton>
          <GlassButton
            size="sm"
            variant={viewMode === 'table' ? 'primary' : 'ghost'}
            leftIcon={<List size={14} />}
            onClick={() => setViewMode('table')}
          >
            Table
          </GlassButton>
        </div>
      </div>

      {error && <GlassNotification type="danger" message={error} />}

      {/* Content View: Hana-style Expandable Cards OR Full Table */}
      {loading && items.length === 0 ? (
        <ClinicLoadingAnimation variant="inline" label="Loading batch expiry alerts" />
      ) : viewMode === 'cards' ? (
        items.length === 0 ? (
          <GlassNotification type="info" message="No medicine batches match the selected expiry filters." />
        ) : (
          <div className="bmc-exp-list">
            {items.map((item) => {
              const isExpanded = Boolean(expandedIds[item._id]);
              const sm = STATUS_META[item.expiryStatus] || STATUS_META.SAFE;
              return (
                <div key={item._id} className={`bmc-exp-row bmc-exp-row--${item.expiryStatus}`}>
                  <div className="bmc-exp-row__top">
                    <strong className="bmc-exp-row__drug">{item.medicineName}</strong>
                    <span className={`bmc-exp-pill bmc-exp-pill--${item.expiryStatus}`}>
                      {sm.short}
                    </span>
                  </div>

                  <div className="bmc-exp-row__badges">
                    <span className="bmc-exp-tag">Batch: {item.batchNumber}</span>
                    <span className="bmc-exp-tag" style={{ color: sm.color, borderColor: `${sm.color}55` }}>
                      {fmtDays(item.daysRemaining)}
                    </span>
                  </div>

                  <div className="bmc-exp-row__kv">
                    <span>Remaining: <strong>{item.availableQuantity} {item.unit}</strong></span>
                    <span>Expiry: <strong>{item.expiryYmd}</strong></span>
                    <span>At Risk: <strong>{fmtMoney(item.purchaseValueAtRisk, summary.currency)}</strong></span>
                  </div>

                  {isExpanded && (
                    <div className="bmc-exp-row__extra">
                      <span>Category: <strong>{item.category}</strong></span>
                      <span>Branch: <strong>{item.branch}</strong></span>
                      <span>Supplier: <strong>{item.supplierName || '—'}</strong></span>
                      <span>Unit Cost: <strong>{fmtMoney(item.purchasePrice, summary.currency)}</strong></span>
                      {item.strength && <span>Strength: <strong>{item.strength}</strong></span>}
                      {item.dosageForm && <span>Form: <strong>{item.dosageForm}</strong></span>}
                    </div>
                  )}

                  <div className="bmc-exp-row__actions">
                    <GlassButton
                      size="sm"
                      variant="primary"
                      leftIcon={<Eye size={13} />}
                      data-testid={`expiry-card-view-details-${item.batchNumber}`}
                      onClick={() => navigate(buildBatchDetailsUrl(item))}
                    >
                      View Details
                    </GlassButton>
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      leftIcon={<Edit3 size={13} />}
                      onClick={() =>
                        setEditAlertBatch({
                          _id: item._id,
                          batchNumber: item.batchNumber,
                          expiryDate: item.expiryDate || item.expiryYmd,
                          remainingQuantity: item.availableQuantity,
                          unitCost: item.purchasePrice,
                          sellingPrice: item.sellingPrice ?? null,
                          medicineId: {
                            _id: item.medicineId,
                            medicineName: item.medicineName,
                            genericName: item.genericName,
                            sku: item.sku,
                          },
                        })
                      }
                    >
                      Edit Expiry
                    </GlassButton>
                    <GlassButton
                      size="sm"
                      variant="ghost"
                      leftIcon={isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      onClick={() => toggleExpand(item._id)}
                    >
                      {isExpanded ? 'Hide Info' : 'Quick Info'}
                    </GlassButton>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        <GlassTable
          columns={columns}
          rows={items}
          rowKey="_id"
          loading={loading}
          loadingLabel="Loading batch expiry alerts"
          emptyMessage="No medicine batches match the selected expiry filters."
        />
      )}

      {/* Pagination */}
      {meta.totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            Page {meta.page} of {meta.totalPages} ({meta.total} batches)
          </span>
          <div style={{ display: 'flex', gap: '0.4rem' }}>
            <GlassButton size="sm" variant="ghost" disabled={page <= 1} leftIcon={<ChevronLeft size={14} />} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              Prev
            </GlassButton>
            <GlassButton size="sm" variant="ghost" disabled={page >= meta.totalPages} rightIcon={<ChevronRight size={14} />} onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}>
              Next
            </GlassButton>
          </div>
        </div>
      )}

      {/* Clear Count Definitions Legend */}
      <div className="bmc-exp-legend">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
          <Info size={12} /> <strong>Count Definitions:</strong>
        </span>
        <span><strong>Expired Drugs</strong> = past expiry date with qty &gt; 0</span>
        <span><strong>Expiring Drugs</strong> = Critical (0–7d) + Urgent (8–30d) + Expiring Soon (within threshold)</span>
        <span><strong>Value at Risk</strong> = Remaining Qty × Batch Purchase Cost</span>
      </div>

      <EditBatchModal
        isOpen={Boolean(editAlertBatch)}
        batch={editAlertBatch}
        onClose={() => setEditAlertBatch(null)}
        onSaved={() => {
          loadAlerts();
        }}
      />

      <GlassModal
        isOpen={configOpen}
        onClose={() => setConfigOpen(false)}
        size="lg"
        title="Drug Expiry Notification Settings"
      >
        <ExpirySettingsPanel
          compact
          onSaved={() => {
            setConfigOpen(false);
            loadAlerts();
          }}
        />
      </GlassModal>
    </GlassPanel>
  );
}
