import { useEffect, useState } from 'react';
import { Calendar, Save, AlertCircle } from 'lucide-react';
import {
  GlassModal,
  GlassInput,
  GlassSelect,
  GlassButton,
  GlassNotification,
} from '../glass';
import { storeService } from '../../services/store.service';
import { clearExpiryAlertsCache } from '../../services/admin.service';
import { formatCalendarDate } from '../../utils/visitStatus';

const toYmd = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};

export default function EditBatchModal({
  isOpen,
  batch,
  medicineNameFallback = '',
  suppliers = [],
  onClose,
  onSaved,
}) {
  const [form, setForm] = useState({
    batchNumber: '',
    expiryDate: '',
    manufactureDate: '',
    remainingQuantity: '',
    unitCost: '',
    sellingPrice: '',
    supplierId: '',
    reason: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !batch) return;
    setError('');
    setForm({
      batchNumber: batch.batchNumber || '',
      expiryDate: toYmd(batch.expiryDate),
      manufactureDate: toYmd(batch.manufactureDate),
      remainingQuantity: String(batch.remainingQuantity ?? 0),
      unitCost: String(batch.unitCost ?? 0),
      sellingPrice:
        batch.sellingPrice !== null && batch.sellingPrice !== undefined
          ? String(batch.sellingPrice)
          : '',
      supplierId: String(batch.supplierId?._id || batch.supplierId || ''),
      reason: '',
    });
  }, [isOpen, batch]);

  if (!isOpen || !batch) return null;

  const medDisplayName =
    batch.medicineId?.medicineName ||
    batch.medicineId?.genericName ||
    medicineNameFallback ||
    'Medicine Batch';

  const originalExpiryYmd = toYmd(batch.expiryDate);
  const originalQty = Number(batch.remainingQuantity ?? 0);
  const expiryChanged = Boolean(form.expiryDate && form.expiryDate !== originalExpiryYmd);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanBatchNumber = form.batchNumber.trim();
    if (!cleanBatchNumber) {
      setError('Batch number is required.');
      return;
    }

    if (!form.expiryDate || Number.isNaN(new Date(form.expiryDate).getTime())) {
      setError('Please enter a valid expiry date.');
      return;
    }

    if (form.manufactureDate) {
      const mfg = new Date(form.manufactureDate);
      const exp = new Date(form.expiryDate);
      if (Number.isNaN(mfg.getTime())) {
        setError('Please enter a valid manufacture date.');
        return;
      }
      if (mfg >= exp) {
        setError('Manufacture date must be earlier than expiry date.');
        return;
      }
    }

    const parsedCost = Number(form.unitCost);
    if (Number.isNaN(parsedCost) || parsedCost < 0) {
      setError('Purchase price must be 0 or greater.');
      return;
    }

    const parsedQty = Number(form.remainingQuantity);
    if (!Number.isInteger(parsedQty) || parsedQty < 0) {
      setError('Quantity must be a whole number of 0 or greater.');
      return;
    }

    const payload = {
      batchNumber: cleanBatchNumber,
      expiryDate: form.expiryDate,
      manufactureDate: form.manufactureDate || null,
      unitCost: parsedCost,
      sellingPrice: form.sellingPrice === '' ? null : Number(form.sellingPrice),
      supplierId: form.supplierId || null,
      reason: form.reason.trim() || undefined,
    };

    // Only transmit remainingQuantity if Admin explicitly changed it
    if (parsedQty !== originalQty) {
      payload.remainingQuantity = parsedQty;
    }

    setSaving(true);
    try {
      const updated = await storeService.updateBatch(batch._id, payload);
      clearExpiryAlertsCache();
      if (onSaved) await onSaved(updated);
      if (onClose) onClose();
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'Failed to update medicine batch.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassModal
      isOpen={isOpen}
      onClose={saving ? undefined : onClose}
      title={`Edit Batch — ${medDisplayName}`}
      size="md"
    >
      <form onSubmit={handleSubmit} className="bmc-form" data-testid="edit-batch-form">
        <div
          className="glass-surface"
          style={{
            padding: '0.62rem 0.78rem',
            borderRadius: '10px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.4rem',
            fontSize: '0.8rem',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <strong>{medDisplayName}</strong>
            {batch.medicineId?.sku && (
              <span style={{ marginLeft: '0.4rem', color: 'var(--text-muted)' }}>
                <code>{batch.medicineId.sku}</code>
              </span>
            )}
          </div>
          <span className="glass-sidebar__badge">
            Current Expiry: {originalExpiryYmd ? formatCalendarDate(batch.expiryDate) : 'Unverified'}
          </span>
        </div>

        {error && (
          <GlassNotification
            type="danger"
            icon={AlertCircle}
            message={error}
            onDismiss={() => setError('')}
          />
        )}

        <div className="bmc-form-grid bmc-form-grid--2">
          <GlassInput
            label="Batch Number *"
            required
            value={form.batchNumber}
            onChange={(e) => setForm((p) => ({ ...p, batchNumber: e.target.value }))}
            data-testid="edit-batch-number-input"
          />
          <GlassInput
            type="date"
            label="Expiry Date *"
            required
            value={form.expiryDate}
            onChange={(e) => setForm((p) => ({ ...p, expiryDate: e.target.value }))}
            data-testid="edit-batch-expiry-input"
          />
        </div>

        {expiryChanged && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.45rem 0.65rem',
              borderRadius: '9px',
              background: 'rgba(6, 182, 212, 0.12)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              fontSize: '0.77rem',
              color: 'var(--accent-primary)',
            }}
          >
            <Calendar size={14} style={{ flexShrink: 0 }} />
            <span>
              Expiry will update from <strong>{originalExpiryYmd || 'Unset'}</strong> to{' '}
              <strong>{form.expiryDate}</strong> — dashboard expiry alerts will recalculate immediately.
            </span>
          </div>
        )}

        <div className="bmc-form-grid bmc-form-grid--2">
          <GlassInput
            type="date"
            label="Manufacture Date"
            value={form.manufactureDate}
            onChange={(e) => setForm((p) => ({ ...p, manufactureDate: e.target.value }))}
          />
          <GlassInput
            type="number"
            min="0"
            step="1"
            label="Remaining Quantity"
            value={form.remainingQuantity}
            onChange={(e) => setForm((p) => ({ ...p, remainingQuantity: e.target.value }))}
            data-testid="edit-batch-qty-input"
          />
        </div>

        <div className="bmc-form-grid bmc-form-grid--2">
          <GlassInput
            type="number"
            step="0.01"
            min="0"
            label="Purchase Price / Unit (ETB)"
            value={form.unitCost}
            onChange={(e) => setForm((p) => ({ ...p, unitCost: e.target.value }))}
            data-testid="edit-batch-cost-input"
          />
          <GlassInput
            type="number"
            step="0.01"
            min="0"
            label="Selling Price / Unit (ETB, optional)"
            placeholder="Use medicine default"
            value={form.sellingPrice}
            onChange={(e) => setForm((p) => ({ ...p, sellingPrice: e.target.value }))}
          />
        </div>

        {suppliers.length > 0 && (
          <GlassSelect
            label="Supplier"
            value={form.supplierId}
            onChange={(e) => setForm((p) => ({ ...p, supplierId: e.target.value }))}
            options={[
              { value: '', label: 'Clinic Direct / Unassigned' },
              ...suppliers.map((s) => ({
                value: s._id,
                label: s.supplierCode ? `${s.name} (${s.supplierCode})` : s.name,
              })),
            ]}
          />
        )}

        <GlassInput
          label="Update Reason / Audit Note (Optional)"
          placeholder="e.g. Corrected carton expiry date after physical verification"
          value={form.reason}
          onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))}
          data-testid="edit-batch-reason-input"
        />

        <div className="bmc-form-actions bmc-form-actions--divider">
          <GlassButton type="button" variant="ghost" disabled={saving} onClick={onClose}>
            Cancel
          </GlassButton>
          <GlassButton
            type="submit"
            loading={saving}
            leftIcon={<Save size={14} />}
            data-testid="edit-batch-save-btn"
          >
            Save Changes
          </GlassButton>
        </div>
      </form>
    </GlassModal>
  );
}
