import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus, CheckCircle2, Wrench, Edit3, Search, Eye } from 'lucide-react';
import {
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassModal,
  GlassNotification,
} from '../../components/glass';
import { storeService } from '../../services/store.service';
import { formatCalendarDate } from '../../utils/visitStatus';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import EditBatchModal from '../../components/admin/EditBatchModal';
import BatchDetailsPanel from '../../components/admin/BatchDetailsPanel';

const VALID_SUB_TABS = new Set(['PURCHASES', 'SUPPLIERS', 'BATCHES', 'LEDGER']);

export default function SuppliersPurchasesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { batchId: routeBatchId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const selectedBatchId = routeBatchId || searchParams.get('batchId') || '';
  const selectedMedicineId = searchParams.get('medicineId') || '';
  const queryTab = String(searchParams.get('tab') || '').toUpperCase();

  const [subTab, setSubTab] = useState(() => {
    if (selectedBatchId) return 'BATCHES';
    if (VALID_SUB_TABS.has(queryTab)) return queryTab;
    return 'PURCHASES';
  });
  const [selectedBatchDetails, setSelectedBatchDetails] = useState(null);
  const [selectedBatchLoading, setSelectedBatchLoading] = useState(Boolean(selectedBatchId));
  const [selectedBatchError, setSelectedBatchError] = useState('');
  const [suppliers, setSuppliers] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [batches, setBatches] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [reconciliation, setReconciliation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);

  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [supForm, setSupForm] = useState({ name: '', contactPerson: '', phone: '', address: '', notes: '' });

  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poForm, setPoForm] = useState({
    supplierId: '',
    purchaseDate: new Date().toISOString().slice(0, 10),
    supplierInvoiceRef: '',
    notes: '',
    items: [{ medicineId: '', batchNumber: '', quantity: '10', purchaseCost: '200', sellingPrice: '300', manufactureDate: '', expiryDate: '' }],
  });

  const [adjModalBatch, setAdjModalBatch] = useState(null);
  const [adjForm, setAdjForm] = useState({ transactionType: 'DAMAGED', quantityChange: '-1', reason: '', confirmWriteOff: false });
  const [editBatchTarget, setEditBatchTarget] = useState(null);
  const [batchSearch, setBatchSearch] = useState('');
  const [batchExpiryFilter, setBatchExpiryFilter] = useState('ALL');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [supList, medData, poRes, batchList, ledgerRes] = await Promise.all([
        storeService.listSuppliers(),
        storeService.listMedicines({ status: 'ACTIVE', limit: 100 }),
        storeService.listPurchases({ limit: 30 }),
        storeService.listBatches(),
        storeService.listLedger({ limit: 50 }),
      ]);
      setSuppliers(supList || []);
      setMedicines(medData.medicines || []);
      setPurchases(poRes.data?.purchases || []);
      setBatches(batchList || []);
      setLedger(ledgerRes.data?.transactions || []);
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to load store data.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Keep active subTab synchronized with deep-link URL params (?tab=BATCHES&batchId=...)
  useEffect(() => {
    if (selectedBatchId) {
      setSubTab('BATCHES');
    } else if (VALID_SUB_TABS.has(queryTab)) {
      setSubTab(queryTab);
    }
  }, [selectedBatchId, queryTab]);

  // Load exact selected batch & its stock history directly from backend (safe on refresh & direct URL)
  const loadSelectedBatch = useCallback(async () => {
    if (!selectedBatchId) {
      setSelectedBatchDetails(null);
      setSelectedBatchError('');
      setSelectedBatchLoading(false);
      return;
    }
    setSelectedBatchLoading(true);
    setSelectedBatchError('');
    setSelectedBatchDetails(null);
    try {
      const details = await storeService.getBatchDetails(
        selectedBatchId,
        selectedMedicineId ? { medicineId: selectedMedicineId } : {}
      );
      setSelectedBatchDetails(details);
    } catch (err) {
      setSelectedBatchDetails(null);
      setSelectedBatchError(
        err.response?.data?.message ||
          'The requested medicine batch could not be found or you do not have permission to view it.'
      );
    } finally {
      setSelectedBatchLoading(false);
    }
  }, [selectedBatchId, selectedMedicineId]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedBatchId) {
      setSelectedBatchDetails(null);
      setSelectedBatchError('');
      setSelectedBatchLoading(false);
      return undefined;
    }
    setSelectedBatchLoading(true);
    setSelectedBatchError('');
    setSelectedBatchDetails(null);

    storeService
      .getBatchDetails(
        selectedBatchId,
        selectedMedicineId ? { medicineId: selectedMedicineId } : {}
      )
      .then((details) => {
        if (!cancelled) {
          setSelectedBatchDetails(details);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSelectedBatchDetails(null);
          setSelectedBatchError(
            err.response?.data?.message ||
              'The requested medicine batch could not be found or you do not have permission to view it.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setSelectedBatchLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedBatchId, selectedMedicineId]);

  const handleSelectBatchDetails = useCallback(
    (batch) => {
      if (!batch?._id) return;
      const medId =
        typeof batch.medicineId === 'object' ? batch.medicineId?._id : batch.medicineId;
      const params = new URLSearchParams();
      params.set('tab', 'BATCHES');
      params.set('batchId', String(batch._id));
      if (medId) params.set('medicineId', String(medId));
      navigate(`/admin/store/purchases?${params.toString()}`);
    },
    [navigate]
  );

  const handleClearBatchSelection = useCallback(() => {
    if (routeBatchId) {
      navigate('/admin/store/purchases?tab=BATCHES', { replace: true });
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.delete('batchId');
    next.delete('medicineId');
    next.set('tab', 'BATCHES');
    setSearchParams(next, { replace: true });
  }, [routeBatchId, navigate, searchParams, setSearchParams]);

  const handleSaveSupplier = async (e) => {
    e.preventDefault();
    try {
      await storeService.createSupplier(supForm);
      setSupplierModalOpen(false);
      setSupForm({ name: '', contactPerson: '', phone: '', address: '', notes: '' });
      setFeedback({ type: 'success', message: 'Supplier saved cleanly.' });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to save supplier.' });
    }
  };

  const openNewPurchaseModal = () => {
    const firstMed = medicines[0];
    setPoForm({
      supplierId: suppliers.find((s) => s.isActive)?._id || '',
      purchaseDate: new Date().toISOString().slice(0, 10),
      supplierInvoiceRef: '',
      notes: '',
      items: [
        {
          medicineId: firstMed?._id || '',
          batchNumber: '',
          quantity: '10',
          purchaseCost: String(firstMed?.purchasePrice ?? 200),
          sellingPrice: String(firstMed?.sellingPrice ?? 300),
          manufactureDate: '',
          expiryDate: '',
        },
      ],
    });
    setPoModalOpen(true);
  };

  const handleSavePurchase = async (e) => {
    e.preventDefault();
    try {
      await storeService.createPurchase({
        ...poForm,
        purchaseDate: poForm.purchaseDate || undefined,
        receivedDate: poForm.purchaseDate || undefined,
        items: poForm.items.map((i) => ({
          ...i,
          quantity: Number(i.quantity),
          purchaseCost: Number(i.purchaseCost),
          sellingPrice: Number(i.sellingPrice),
          manufactureDate: i.manufactureDate || null,
        })),
      });
      setPoModalOpen(false);
      setFeedback({ type: 'success', message: 'Purchase recorded, batches created & stock-in ledger updated.' });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Purchase failed.' });
    }
  };

  const handleAdjustBatch = async (e) => {
    e.preventDefault();
    if (!adjModalBatch) return;
    if ((adjForm.transactionType === 'EXPIRED' || adjForm.transactionType === 'DAMAGED') && !adjForm.confirmWriteOff) {
      setFeedback({
        type: 'warning',
        message: 'Please tick the confirmation box to write off expired or damaged stock.',
      });
      return;
    }
    try {
      await storeService.adjustBatch({
        batchId: adjModalBatch._id,
        transactionType: adjForm.transactionType,
        quantityChange: Number(adjForm.quantityChange),
        reason: adjForm.reason,
      });
      setAdjModalBatch(null);
      setAdjForm({ transactionType: 'DAMAGED', quantityChange: '-1', reason: '', confirmWriteOff: false });
      setFeedback({ type: 'success', message: 'Batch adjustment written to immutable stock ledger.' });
      await Promise.all([loadAll(), selectedBatchId ? loadSelectedBatch() : Promise.resolve()]);
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Adjustment failed.' });
    }
  };

  const handleReconcile = async () => {
    try {
      const rec = await storeService.reconcileLedger();
      setReconciliation(rec);
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Reconciliation failed.' });
    }
  };

  const poCols = [
    { key: 'purchaseNumber', header: 'PO #', render: (r) => <code>{r.purchaseNumber}</code> },
    { key: 'supplier', header: 'Supplier', render: (r) => r.supplierId?.name || '—' },
    { key: 'receivedDate', header: 'Received Date', render: (r) => new Date(r.receivedDate).toLocaleDateString() },
    { key: 'items', header: 'Batches', render: (r) => r.items?.map((i) => `${i.medicineNameSnapshot} (${i.batchNumber}: +${i.quantity})`).join(', ') },
    { key: 'totalCost', header: 'Total Cost', render: (r) => `${Number(r.totalCost).toFixed(2)} ETB` },
  ];

  const supCols = [
    { key: 'supplierCode', header: 'Code', render: (r) => <code>{r.supplierCode}</code> },
    { key: 'name', header: 'Supplier Name', render: (r) => <strong>{r.name}</strong> },
    { key: 'contactPerson', header: 'Contact' },
    { key: 'phone', header: 'Phone' },
    { key: 'address', header: 'Address' },
  ];

  const filteredBatches = useMemo(() => {
    const needle = batchSearch.trim().toLowerCase();
    return (batches || []).filter((b) => {
      if (batchExpiryFilter === 'EXPIRED' && !b.isExpired) return false;
      if (batchExpiryFilter === 'NEAR_EXPIRY' && !b.isNearExpiry) return false;
      if (batchExpiryFilter === 'UNVERIFIED' && !b.isUnverified) return false;
      if (batchExpiryFilter === 'ACTIVE' && (b.isExpired || b.isUnverified || b.remainingQuantity <= 0)) return false;
      if (!needle) return true;
      const hay = [
        b.medicineId?.medicineName,
        b.medicineId?.genericName,
        b.medicineId?.sku,
        b.batchNumber,
        b.supplierId?.name,
        b.status,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [batches, batchSearch, batchExpiryFilter]);

  const batchCols = [
    {
      key: 'medicine',
      header: 'Medicine',
      render: (r) => {
        const isSelected = Boolean(selectedBatchId) && String(r._id) === String(selectedBatchId);
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            <strong style={{ color: isSelected ? 'var(--accent-primary)' : 'inherit' }}>
              {r.medicineId?.medicineName || r.medicineId?.genericName || '—'}
            </strong>
            {isSelected && (
              <span
                className="glass-sidebar__badge"
                data-testid={`selected-batch-badge-${r.batchNumber}`}
                style={{
                  background: 'rgba(14, 165, 233, 0.2)',
                  color: 'var(--accent-primary)',
                  border: '1px solid rgba(14, 165, 233, 0.45)',
                }}
              >
                Selected
              </span>
            )}
          </div>
        );
      },
    },
    { key: 'batchNumber', header: 'Batch #', render: (r) => <code>{r.batchNumber}</code> },
    {
      key: 'expiryDate',
      header: 'Expiry Date (FEFO)',
      render: (r) =>
        r.isUnverified || !r.expiryDate ? (
          <span style={{ fontWeight: 700, color: 'var(--status-warning)' }}>Missing Expiry (Unverified)</span>
        ) : (
          <span style={{ fontWeight: 700, color: r.isExpired ? 'var(--status-danger)' : r.isNearExpiry ? 'var(--status-warning)' : 'inherit' }}>
            {formatCalendarDate(r.expiryDate)} ({r.daysToExpiry}d)
          </span>
        ),
    },
    {
      key: 'unitCost',
      header: 'Unit Cost / Sell',
      render: (r) => `${Number(r.unitCost ?? 0).toFixed(2)} / ${Number(r.sellingPrice ?? r.medicineId?.sellingPrice ?? 0).toFixed(2)} ETB`,
    },
    { key: 'remainingQuantity', header: 'Remaining / Initial', render: (r) => `${r.remainingQuantity} / ${r.initialQuantity}` },
    { key: 'status', header: t('common.status'), render: (r) => <span className="glass-sidebar__badge">{r.isExpired && r.remainingQuantity > 0 ? 'EXPIRED_BLOCKED' : r.status}</span> },
    {
      key: 'actions',
      header: t('common.actions'),
      render: (r) => (
        <div style={{ display: 'flex', gap: '0.38rem', flexWrap: 'wrap' }}>
          <GlassButton
            size="sm"
            variant={String(r._id) === String(selectedBatchId) ? 'secondary' : 'ghost'}
            leftIcon={<Eye size={13} />}
            data-testid={`view-batch-btn-${r.batchNumber}`}
            onClick={() => handleSelectBatchDetails(r)}
          >
            View Details
          </GlassButton>
          <GlassButton
            size="sm"
            variant="primary"
            leftIcon={<Edit3 size={13} />}
            data-testid={`edit-batch-btn-${r.batchNumber}`}
            onClick={() => setEditBatchTarget(r)}
          >
            Edit Batch
          </GlassButton>
          <GlassButton
            size="sm"
            variant="ghost"
            leftIcon={<Wrench size={13} />}
            onClick={() => {
              setAdjModalBatch(r);
              setAdjForm({
                transactionType: r.isExpired ? 'EXPIRED' : 'DAMAGED',
                quantityChange: r.remainingQuantity > 0 ? String(-r.remainingQuantity) : '-1',
                reason: r.isExpired ? 'Isolate / write-off expired batch' : '',
                confirmWriteOff: false,
              });
            }}
          >
            Adjust
          </GlassButton>
        </div>
      ),
    },
  ];

  const ledgerCols = [
    { key: 'transactionNumber', header: 'Tx #', render: (r) => <code>{r.transactionNumber}</code> },
    { key: 'occurredAt', header: 'Timestamp', render: (r) => new Date(r.occurredAt).toLocaleString() },
    { key: 'transactionType', header: 'Type', render: (r) => <span className="glass-sidebar__badge">{r.transactionType}</span> },
    { key: 'medicine', header: 'Medicine', render: (r) => r.medicineId?.genericName || '—' },
    { key: 'batch', header: 'Batch #', render: (r) => r.batchId?.batchNumber || '—' },
    { key: 'qty', header: 'Prev -> Change -> New', render: (r) => `${r.previousQuantity} -> ${r.quantityChange > 0 ? `+${r.quantityChange}` : r.quantityChange} -> ${r.newQuantity}` },
    { key: 'referenceNumber', header: 'Ref #' },
    { key: 'reason', header: 'Reason' },
  ];

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.SYSTEM_ADMIN'), t('nav.inventoryStore')]}
        title={t('storeModule.purchasesTab')}
        description={t('storeModule.subtitle')}
      />

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      {reconciliation && (
        <GlassNotification
          type={reconciliation.isReconciled ? 'success' : 'danger'}
          title={reconciliation.isReconciled ? 'Ledger Reconciled (0 Mismatches)' : 'Reconciliation Mismatch'}
          message={`Checked ${reconciliation.totalBatchesChecked} batches against stock transaction ledger (${reconciliation.mismatchCount} discrepancies).`}
          onDismiss={() => setReconciliation(null)}
        />
      )}

      {selectedBatchId && (
        <BatchDetailsPanel
          details={selectedBatchDetails}
          loading={selectedBatchLoading}
          error={selectedBatchError}
          onBackToDashboard={() => navigate('/admin')}
          onOpenAllAlerts={() => navigate('/admin/expiry-alerts')}
          onClearSelection={handleClearBatchSelection}
          onEditBatch={(b) => setEditBatchTarget(b)}
          onAdjustBatch={(b) => {
            setAdjModalBatch(b);
            setAdjForm({
              transactionType: b.isExpired ? 'EXPIRED' : 'DAMAGED',
              quantityChange: b.remainingQuantity > 0 ? String(-b.remainingQuantity) : '-1',
              reason: b.isExpired ? 'Isolate / write-off expired batch' : '',
              confirmWriteOff: false,
            });
          }}
          onRetry={loadSelectedBatch}
        />
      )}

      <GlassPanel>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.55rem', marginBottom: '0.75rem' }}>
          <div className="admin-settings-tabs">
            {['PURCHASES', 'SUPPLIERS', 'BATCHES', 'LEDGER'].map((tab) => (
              <GlassButton key={tab} size="sm" variant={subTab === tab ? 'primary' : 'ghost'} onClick={() => setSubTab(tab)}>
                {tab}
              </GlassButton>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <GlassButton size="sm" variant="secondary" leftIcon={<CheckCircle2 size={15} />} onClick={handleReconcile}>
              {t('storeModule.reconcileLedger')}
            </GlassButton>
            <GlassButton size="sm" variant="secondary" leftIcon={<Plus size={15} />} onClick={() => setSupplierModalOpen(true)}>
              {t('storeModule.addSupplier')}
            </GlassButton>
            <GlassButton size="sm" leftIcon={<Plus size={15} />} onClick={openNewPurchaseModal}>
              {t('storeModule.recordPurchase')}
            </GlassButton>
          </div>
        </div>

        {subTab === 'BATCHES' && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(190px, 100%), 1fr))',
              gap: '0.65rem',
              marginBottom: '0.85rem',
              alignItems: 'end',
            }}
          >
            <GlassInput
              label="Search Medicine / Batch"
              placeholder="Medicine name, SKU, batch #, supplier..."
              value={batchSearch}
              onChange={(e) => setBatchSearch(e.target.value)}
              leftIcon={<Search size={15} />}
            />
            <GlassSelect
              label="Expiry Status Filter"
              value={batchExpiryFilter}
              onChange={(e) => setBatchExpiryFilter(e.target.value)}
              options={[
                { value: 'ALL', label: `All Batches (${batches.length})` },
                { value: 'EXPIRED', label: 'Expired Only' },
                { value: 'NEAR_EXPIRY', label: 'Near Expiry' },
                { value: 'ACTIVE', label: 'Active & Valid Stock' },
                { value: 'UNVERIFIED', label: 'Unverified / Missing Expiry' },
              ]}
            />
          </div>
        )}

        {subTab === 'PURCHASES' && <GlassTable columns={poCols} rows={purchases} rowKey="_id" emptyMessage={loading ? t('common.loading') : 'No purchases registered yet.'} />}
        {subTab === 'SUPPLIERS' && <GlassTable columns={supCols} rows={suppliers} rowKey="_id" emptyMessage={loading ? t('common.loading') : 'No suppliers registered yet.'} />}
        {subTab === 'BATCHES' && <GlassTable columns={batchCols} rows={filteredBatches} rowKey="_id" emptyMessage={loading ? t('common.loading') : 'No inventory batches match the current filter.'} />}
        {subTab === 'LEDGER' && <GlassTable columns={ledgerCols} rows={ledger} rowKey="_id" emptyMessage={loading ? t('common.loading') : 'No stock transactions recorded yet.'} />}
      </GlassPanel>

      <EditBatchModal
        isOpen={Boolean(editBatchTarget)}
        batch={editBatchTarget}
        suppliers={suppliers}
        onClose={() => setEditBatchTarget(null)}
        onSaved={async (updated) => {
          setFeedback({
            type: 'success',
            message: `Batch ${updated.batchNumber} updated (Expiry: ${formatCalendarDate(updated.expiryDate)}). Expiry alerts recalculated.`,
          });
          await Promise.all([loadAll(), selectedBatchId ? loadSelectedBatch() : Promise.resolve()]);
        }}
      />

      {/* Add Supplier Modal */}
      <GlassModal isOpen={supplierModalOpen} onClose={() => setSupplierModalOpen(false)} title={t('storeModule.addSupplier')}>
        <form onSubmit={handleSaveSupplier} className="bmc-form">
          <GlassInput label="Supplier Name *" required value={supForm.name} onChange={(e) => setSupForm((p) => ({ ...p, name: e.target.value }))} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '0.7rem' }}>
            <GlassInput label="Contact Person" value={supForm.contactPerson} onChange={(e) => setSupForm((p) => ({ ...p, contactPerson: e.target.value }))} />
            <GlassInput label="Phone *" required value={supForm.phone} onChange={(e) => setSupForm((p) => ({ ...p, phone: e.target.value }))} />
          </div>
          <GlassInput label="Address" value={supForm.address} onChange={(e) => setSupForm((p) => ({ ...p, address: e.target.value }))} />
          <GlassInput label="Notes" value={supForm.notes} onChange={(e) => setSupForm((p) => ({ ...p, notes: e.target.value }))} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <GlassButton type="button" variant="ghost" onClick={() => setSupplierModalOpen(false)}>{t('common.cancel')}</GlassButton>
            <GlassButton type="submit">{t('common.save')}</GlassButton>
          </div>
        </form>
      </GlassModal>

      {/* Register Purchase (Stock-In) Modal */}
      <GlassModal isOpen={poModalOpen} onClose={() => setPoModalOpen(false)} title={t('storeModule.recordPurchase')}>
        {(() => {
          const totalPurchaseCost = poForm.items.reduce(
            (sum, i) => sum + (Number(i.quantity || 0) * Number(i.purchaseCost || 0)),
            0
          );
          const expectedSalesValue = poForm.items.reduce(
            (sum, i) => sum + (Number(i.quantity || 0) * Number(i.sellingPrice || 0)),
            0
          );
          const expectedGrossProfit = expectedSalesValue - totalPurchaseCost;
          return (
            <form onSubmit={handleSavePurchase} className="bmc-form">
              <div className="bmc-form-grid bmc-form-grid--3">
                <GlassSelect
                  label="Supplier *"
                  value={poForm.supplierId}
                  onChange={(e) => setPoForm((p) => ({ ...p, supplierId: e.target.value }))}
                  options={suppliers.filter((s) => s.isActive).map((s) => ({ value: s._id, label: `${s.name} (${s.supplierCode})` }))}
                />
                <GlassInput
                  type="date"
                  label="Purchase Date *"
                  required
                  value={poForm.purchaseDate}
                  onChange={(e) => setPoForm((p) => ({ ...p, purchaseDate: e.target.value }))}
                />
                <GlassInput
                  label="Supplier Invoice Ref"
                  value={poForm.supplierInvoiceRef}
                  onChange={(e) => setPoForm((p) => ({ ...p, supplierInvoiceRef: e.target.value }))}
                />
              </div>

              {poForm.items.map((item, idx) => {
                const qtyNum = Number(item.quantity || 0);
                const costNum = Number(item.purchaseCost || 0);
                const sellNum = Number(item.sellingPrice || 0);
                const itemTotalCost = qtyNum * costNum;
                const itemExpectedSales = qtyNum * sellNum;
                const itemExpectedProfit = itemExpectedSales - itemTotalCost;
                return (
                  <div key={idx} style={{ padding: '0.75rem', borderRadius: '0.75rem', background: 'var(--glass-surface)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 135px), 1fr))', gap: '0.6rem' }}>
                      <GlassSelect
                        label="Medicine *"
                        value={item.medicineId}
                        onChange={(e) => {
                          const med = medicines.find((m) => m._id === e.target.value);
                          setPoForm((p) => ({
                            ...p,
                            items: p.items.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    medicineId: e.target.value,
                                    purchaseCost: String(med?.purchasePrice ?? 200),
                                    sellingPrice: String(med?.sellingPrice ?? 300),
                                  }
                                : x
                            ),
                          }));
                        }}
                        options={medicines.map((m) => ({ value: m._id, label: `${m.medicineName || m.genericName} ${m.strength} (${m.sku})` }))}
                      />
                      <GlassInput
                        label="Batch # *"
                        required
                        value={item.batchNumber}
                        onChange={(e) => setPoForm((p) => ({ ...p, items: p.items.map((x, i) => (i === idx ? { ...x, batchNumber: e.target.value } : x)) }))}
                      />
                      <GlassInput
                        type="number"
                        min="1"
                        label="Quantity *"
                        required
                        value={item.quantity}
                        onChange={(e) => setPoForm((p) => ({ ...p, items: p.items.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)) }))}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '0.6rem' }}>
                      <GlassInput
                        type="number"
                        step="0.01"
                        min="0"
                        label="Purchase Price / Unit (ETB) *"
                        required
                        value={item.purchaseCost}
                        onChange={(e) => setPoForm((p) => ({ ...p, items: p.items.map((x, i) => (i === idx ? { ...x, purchaseCost: e.target.value } : x)) }))}
                      />
                      <GlassInput
                        type="number"
                        step="0.01"
                        min="0"
                        label="Selling Price / Unit (ETB) *"
                        required
                        value={item.sellingPrice}
                        onChange={(e) => setPoForm((p) => ({ ...p, items: p.items.map((x, i) => (i === idx ? { ...x, sellingPrice: e.target.value } : x)) }))}
                      />
                      <GlassInput
                        type="date"
                        label="Manufacture Date"
                        value={item.manufactureDate}
                        onChange={(e) => setPoForm((p) => ({ ...p, items: p.items.map((x, i) => (i === idx ? { ...x, manufactureDate: e.target.value } : x)) }))}
                      />
                      <GlassInput
                        type="date"
                        label="Expiry Date *"
                        required
                        value={item.expiryDate}
                        onChange={(e) => setPoForm((p) => ({ ...p, items: p.items.map((x, i) => (i === idx ? { ...x, expiryDate: e.target.value } : x)) }))}
                      />
                    </div>
                    <div style={{ fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', color: 'var(--text-secondary)' }}>
                      <span>Line Cost: <strong>{itemTotalCost.toFixed(2)} ETB</strong></span>
                      <span>Expected Sales: <strong>{itemExpectedSales.toFixed(2)} ETB</strong></span>
                      <span style={{ color: itemExpectedProfit >= 0 ? 'var(--status-success)' : 'var(--status-danger)', fontWeight: 700 }}>
                        Expected Profit: {itemExpectedProfit.toFixed(2)} ETB
                      </span>
                    </div>
                  </div>
                );
              })}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                  gap: '0.6rem',
                  padding: '0.7rem 0.85rem',
                  borderRadius: '0.7rem',
                  background: expectedGrossProfit >= 0 ? 'var(--status-success-bg)' : 'var(--status-danger-bg)',
                  fontSize: '0.84rem',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Total Purchase Cost</div>
                  <strong>{totalPurchaseCost.toFixed(2)} ETB</strong>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Expected Sales Value</div>
                  <strong>{expectedSalesValue.toFixed(2)} ETB</strong>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Expected Gross Profit</div>
                  <strong style={{ color: expectedGrossProfit >= 0 ? 'var(--status-success)' : 'var(--status-danger)' }}>
                    {expectedGrossProfit >= 0 ? `+${expectedGrossProfit.toFixed(2)}` : expectedGrossProfit.toFixed(2)} ETB
                  </strong>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <GlassButton
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const firstMed = medicines[0];
                    setPoForm((p) => ({
                      ...p,
                      items: [
                        ...p.items,
                        {
                          medicineId: firstMed?._id || '',
                          batchNumber: '',
                          quantity: '10',
                          purchaseCost: String(firstMed?.purchasePrice ?? 200),
                          sellingPrice: String(firstMed?.sellingPrice ?? 300),
                          manufactureDate: '',
                          expiryDate: '',
                        },
                      ],
                    }));
                  }}
                >
                  + Add Another Batch
                </GlassButton>
                <div style={{ display: 'flex', gap: '0.6rem' }}>
                  <GlassButton type="button" variant="ghost" onClick={() => setPoModalOpen(false)}>{t('common.cancel')}</GlassButton>
                  <GlassButton type="submit">{t('common.save')}</GlassButton>
                </div>
              </div>
            </form>
          );
        })()}
      </GlassModal>

      {/* Batch Adjustment / Write-Off Modal */}
      <GlassModal isOpen={Boolean(adjModalBatch)} onClose={() => setAdjModalBatch(null)} title={t('storeModule.adjustStock')}>
        <form onSubmit={handleAdjustBatch} className="bmc-form">
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Batch: <strong>{adjModalBatch?.batchNumber}</strong> · Current Qty: <strong>{adjModalBatch?.remainingQuantity}</strong>
          </p>
          <GlassSelect
            label="Transaction Type"
            value={adjForm.transactionType}
            onChange={(e) => setAdjForm((p) => ({ ...p, transactionType: e.target.value, confirmWriteOff: false }))}
            options={[
              { value: 'ADJUSTMENT', label: 'Stock Adjustment' },
              { value: 'RETURN', label: 'Return' },
              { value: 'EXPIRED', label: 'Expired Stock Write-Off' },
              { value: 'DAMAGED', label: 'Damaged Stock Write-Off' },
            ]}
          />
          <GlassInput
            type="number"
            label="Quantity Change (negative to deduct, positive to add)"
            required
            value={adjForm.quantityChange}
            onChange={(e) => setAdjForm((p) => ({ ...p, quantityChange: e.target.value }))}
          />
          <GlassInput
            label="Reason *"
            required
            value={adjForm.reason}
            onChange={(e) => setAdjForm((p) => ({ ...p, reason: e.target.value }))}
          />
          {(adjForm.transactionType === 'EXPIRED' || adjForm.transactionType === 'DAMAGED') && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', color: 'var(--status-danger)', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={Boolean(adjForm.confirmWriteOff)}
                onChange={(e) => setAdjForm((p) => ({ ...p, confirmWriteOff: e.target.checked }))}
              />
              Confirm permanent {adjForm.transactionType.toLowerCase()} batch stock write-off
            </label>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <GlassButton type="button" variant="ghost" onClick={() => setAdjModalBatch(null)}>{t('common.cancel')}</GlassButton>
            <GlassButton type="submit">{t('common.save')}</GlassButton>
          </div>
        </form>
      </GlassModal>
    </PageContent>
  );
}
