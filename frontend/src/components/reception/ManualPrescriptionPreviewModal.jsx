import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Search,
  CreditCard,
  Clock,
  History,
  Send,
  ShoppingBag,
} from 'lucide-react';
import {
  GlassModal,
  GlassButton,
  GlassInput,
  GlassNotification,
} from '../glass';
import { storeService } from '../../services/store.service';
import '../../styles/manual-prescription.css';

const makeLine = (name = '') => ({
  lineId: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  medicineName: name,
  matchedMedicineId: '',
  matchedMedicineName: '',
  availableQty: null,
  unitPrice: 0,
  requestedQty: 1,
  dosage: 'As prescribed',
  frequency: 'As directed',
  durationDays: 5,
  route: 'ORAL',
  instructions: '',
  search: '',
  markUnavailable: false,
  note: '',
});

export default function ManualPrescriptionPreviewModal({
  isOpen,
  prescriptionId,
  catalogMedicines = [],
  onClose,
  onInvoiceReady,
  onRefresh,
}) {
  const navigate = useNavigate();
  const [rx, setRx] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [lines, setLines] = useState([makeLine()]);
  const [showHistory, setShowHistory] = useState(false);
  const [ackPriceStockChange, setAckPriceStockChange] = useState(false);

  const loadDetail = useCallback(async (id) => {
    if (!id) return;
    setLoading(true);
    setError('');
    setAckPriceStockChange(false);
    try {
      const detail = await storeService.getPrescriptionDetail(id);
      setRx(detail);
      if (detail?.workflowStatus === 'SENT_TO_RECEPTION') {
        await storeService.receiveManualPrescription(id).catch(() => {});
      }
      if (Array.isArray(detail?.stockCheck?.items) && detail.stockCheck.items.length > 0) {
        setLines(
          detail.stockCheck.items.map((it) => ({
            lineId: it.lineId || `ln-${Math.random().toString(36).slice(2, 6)}`,
            medicineName: it.medicineName || '',
            matchedMedicineId: it.matchedMedicineId || '',
            matchedMedicineName: it.matchedMedicineName || '',
            availableQty: it.availableQty ?? null,
            unitPrice: it.unitPrice ?? 0,
            requestedQty: it.requestedQty || 1,
            dosage: it.dosage || 'As prescribed',
            frequency: it.frequency || 'As directed',
            durationDays: it.durationDays || 5,
            route: it.route || 'ORAL',
            instructions: it.instructions || '',
            search: '',
            markUnavailable: it.status === 'UNAVAILABLE' && !it.matchedMedicineId,
            note: it.note || '',
          }))
        );
      } else if (Array.isArray(detail?.manualEntries) && detail.manualEntries.length > 0) {
        setLines(
          detail.manualEntries.map((me, i) => ({
            ...makeLine(me.medicineName || ''),
            lineId: `me-${i}-${Date.now()}`,
            dosage: me.dosage || 'As prescribed',
            frequency: me.frequency || 'As directed',
            instructions: me.instructions || '',
            search: me.medicineName || '',
          }))
        );
      } else {
        setLines([makeLine()]);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load prescription details.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && prescriptionId) {
      setNotice('');
      setError('');
      setShowHistory(false);
      loadDetail(prescriptionId);
    } else if (!isOpen) {
      setRx(null);
    }
  }, [isOpen, prescriptionId, loadDetail]);

  const updateLine = (idx, patch) =>
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  const selectCatalogMatch = (idx, med) => {
    updateLine(idx, {
      matchedMedicineId: med._id,
      matchedMedicineName: med.medicineName || med.genericName,
      medicineName: lines[idx].medicineName || med.medicineName || med.genericName,
      availableQty: Number(med.availableQuantity ?? 0),
      unitPrice: Number(med.sellingPrice ?? 0),
      search: '',
      markUnavailable: Number(med.availableQuantity ?? 0) <= 0,
    });
  };

  // CASE A / MIXED: Collect Payment directly from doctor-selected medicines using LIVE catalog prices
  const handleCollectSelectedPayment = async () => {
    if (!rx || submitting) return;
    if ((rx.hasPriceChange || rx.hasStockChange) && !ackPriceStockChange) {
      setError('Please acknowledge the updated live price / stock information before collecting payment.');
      return;
    }
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const res = await storeService.prepareSelectedPayment(rx._id, {
        priceChangeAcknowledged: Boolean(rx.hasPriceChange || rx.hasStockChange),
      });
      if (res?.invoice) {
        onRefresh?.();
        onInvoiceReady?.(rx._id);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to prepare payment for selected medicines.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleNotifySelectedOos = async () => {
    if (!rx || submitting) return;
    const oosNames = (rx.selectedMedicines || [])
      .filter((s) => s.isOutOfStock)
      .map((s) => s.liveMedicineName || s.medicineName);
    if (oosNames.length === 0) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await storeService.reportManualPrescriptionOutOfStock(rx._id, {
        unavailableMedicines: oosNames,
      });
      setNotice(`OPD doctor notified: ${res?.message || oosNames.join(', ')}`);
      setRx((prev) => ({
        ...prev,
        workflowStatus: 'AWAITING_DOCTOR_REVIEW',
        history: res?.prescription?.history || prev?.history,
      }));
      onRefresh?.();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to notify OPD doctor.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleNotifyOutOfStock = async () => {
    if (!rx || submitting) return;
    const unavailableNames = lines
      .filter(
        (l) =>
          (l.medicineName.trim() || l.matchedMedicineName) &&
          (l.markUnavailable || !l.matchedMedicineId || Number(l.availableQty ?? 0) < Number(l.requestedQty || 1))
      )
      .map((l) => l.medicineName.trim() || l.matchedMedicineName);

    if (unavailableNames.length === 0) {
      setError('Mark at least one unavailable or out-of-stock medicine first.');
      return;
    }

    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const res = await storeService.reportManualPrescriptionOutOfStock(rx._id, {
        unavailableMedicines: unavailableNames,
      });
      setNotice(`OPD doctor notified: ${res?.message || `Out of stock: ${unavailableNames.join(', ')}`}`);
      setRx((prev) => ({
        ...prev,
        workflowStatus: 'AWAITING_DOCTOR_REVIEW',
        history: res?.prescription?.history || prev?.history,
      }));
      onRefresh?.();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to notify OPD doctor.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenPharmacyPos = async () => {
    if (!rx || submitting) return;
    const populatedLines = lines.filter(
      (l) => (l.medicineName || '').trim() || l.matchedMedicineId
    );
    const matchedLines = populatedLines.filter((l) => Boolean(l.matchedMedicineId));
    const unmatchedManualMedicines = populatedLines
      .filter((l) => !l.matchedMedicineId && (l.medicineName || '').trim())
      .map((l) => ({
        medicineName: l.medicineName.trim(),
        requestedQty: Math.max(1, Number(l.requestedQty || 1)),
        reason: l.markUnavailable ? 'Marked unavailable by Reception' : 'Not yet matched to pharmacy inventory',
      }));

    // Persist Reception matches into prescription.stockCheck + history (never overwrites manualText / manualEntries)
    if (populatedLines.length > 0 && typeof storeService.checkManualPrescriptionStock === 'function') {
      setSubmitting(true);
      setError('');
      try {
        await storeService.checkManualPrescriptionStock(rx._id, {
          confirmAndCreateInvoice: false,
          items: populatedLines.map((l) => ({
            lineId: l.lineId,
            medicineName: (l.medicineName || l.matchedMedicineName || 'Prescribed medicine').trim(),
            matchedMedicineId: l.matchedMedicineId || null,
            requestedQty: Math.max(1, Number(l.requestedQty || 1)),
            dosage: l.dosage || 'As prescribed',
            frequency: l.frequency || 'As directed',
            durationDays: Math.max(1, Number(l.durationDays || 5)),
            route: l.route || 'ORAL',
            instructions: l.instructions || '',
            source: 'MANUAL_TEXT_MATCHED',
            note: l.matchedMedicineId
              ? `Matched by Reception to ${l.matchedMedicineName}`
              : l.markUnavailable
                ? 'Marked unavailable by Reception'
                : 'Unmatched manual text entry — review in Pharmacy POS',
          })),
        });
      } catch (err) {
        setError(err.response?.data?.message || 'Could not save matched medicines before opening POS.');
        setSubmitting(false);
        return;
      } finally {
        setSubmitting(false);
      }
    }

    const preselectedItems = matchedLines.map((l) => ({
      medicineId: l.matchedMedicineId,
      medicineName: l.matchedMedicineName || l.medicineName,
      manualEntryName: (l.medicineName || '').trim(),
      quantity: Math.max(1, Number(l.requestedQty || 1)),
      sellingPriceAtMatch: Number(l.unitPrice || 0),
      source: 'MANUAL_TEXT_MATCHED',
    }));

    onClose?.();
    navigate(`/reception/pharmacy-pos?prescriptionId=${rx._id}`, {
      state: {
        preselectedItems,
        unmatchedManualMedicines,
      },
    });
  };

  const selectedMeds = Array.isArray(rx?.selectedMedicines) ? rx.selectedMedicines : [];
  const manualEntries = Array.isArray(rx?.manualEntries) ? rx.manualEntries : [];
  const hasSelected = selectedMeds.length > 0;
  const hasManualEntries = manualEntries.length > 0;
  const mode =
    rx?.medicineProcessingMode ||
    (hasSelected && hasManualEntries ? 'MIXED' : hasSelected ? 'DIRECT_PAYMENT' : 'POS_MATCH_REQUIRED');
  const needsPosMatch = mode === 'POS_MATCH_REQUIRED' || mode === 'MIXED';
  const currency = rx?.currency || 'ETB';
  const liveSelectedTotal = Number(
    rx?.selectedMedicinesLiveTotal ??
      selectedMeds.reduce((sum, s) => sum + Number(s.liveSellingPrice ?? s.sellingPriceAtCheck ?? 0) * Number(s.requestedQty || 1), 0)
  );
  const hasUnavailableLine = lines.some(
    (l) =>
      (l.medicineName.trim() || l.matchedMedicineName) &&
      (l.markUnavailable || !l.matchedMedicineId || Number(l.availableQty ?? 0) < Number(l.requestedQty || 1))
  );

  return (
    <GlassModal
      isOpen={isOpen}
      onClose={() => !submitting && onClose?.()}
      title={`Option A Prescription — ${rx?.prescriptionNumber || ''}`}
      size="lg"
    >
      {loading && !rx ? (
        <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
          Loading prescription details...
        </div>
      ) : rx ? (
        <div className="mrx-preview-sheet" data-testid="reception-manual-rx-modal">
          {/* Header Metadata */}
          <div className="mrx-doc-meta">
            <div>
              <div className="mrx-meta-label">Patient</div>
              <div className="mrx-meta-value">
                {rx.patientId?.fullName || 'Patient'} ({rx.patientId?.patientCode || '—'})
              </div>
            </div>
            <div>
              <div className="mrx-meta-label">Prescribing Doctor</div>
              <div className="mrx-meta-value">
                {rx.prescribingDoctorName || rx.doctorId?.displayName || 'OPD Doctor'}
              </div>
            </div>
            <div>
              <div className="mrx-meta-label">Date</div>
              <div className="mrx-meta-value">
                {rx.issuedAt ? new Date(rx.issuedAt).toLocaleString() : '—'}
              </div>
            </div>
            <div>
              <div className="mrx-meta-label">Workflow Mode</div>
              <div className="mrx-meta-value">
                <span className={`mrx-badge ${mode === 'DIRECT_PAYMENT' ? 'mrx-badge--success' : mode === 'MIXED' ? 'mrx-badge--warn' : 'mrx-badge--info'}`}>
                  {mode === 'DIRECT_PAYMENT'
                    ? 'Direct Payment (Case A)'
                    : mode === 'MIXED'
                      ? 'Mixed: Pay + POS Match'
                      : 'Open Pharmacy POS (Case B)'}
                </span>
              </div>
            </div>
          </div>

          {/* Read-Only Written Prescription */}
          <div>
            <div className="mrx-meta-label" style={{ marginBottom: '0.3rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <FileText size={12} /> Doctor&apos;s Written Prescription (Read-Only)
            </div>
            <div className="mrx-preview-rx-body">{rx.manualText || 'No manual text recorded.'}</div>
            {rx.clinicalNotes && (
              <p style={{ margin: '0.35rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                <strong>Clinical Notes:</strong> {rx.clinicalNotes}
              </p>
            )}
          </div>

          {/* CASE A / MIXED: Doctor-Selected Pharmacy Medicines (Live Prices & Stock — NO re-search needed!) */}
          {hasSelected && !rx.invoiceId && (
            <div className="mrx-check-line" data-testid="case-a-selected-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                <strong style={{ fontSize: '0.88rem' }}>
                  Selected from Pharmacy Inventory (Live Price &amp; Stock)
                </strong>
                <span className="mrx-badge mrx-badge--success">Source: Pharmacy Search</span>
              </div>

              {(rx.hasPriceChange || rx.hasStockChange) && (
                <GlassNotification
                  type="warning"
                  message="One or more medicines had a live price or stock update since the doctor selected them. Please review the updated live values below and acknowledge before collecting payment."
                />
              )}

              {selectedMeds.map((sm, idx) => {
                const livePrice = Number(sm.liveSellingPrice ?? sm.sellingPriceAtCheck ?? 0);
                const liveQty = Number(sm.liveAvailableQty ?? sm.availableQtyAtCheck ?? 0);
                return (
                  <div
                    key={`${sm.medicineId || idx}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      padding: '0.5rem 0.65rem',
                      borderRadius: '0.5rem',
                      border: `1px solid ${sm.isOutOfStock ? 'rgba(239,68,68,0.45)' : 'rgba(16,185,129,0.35)'}`,
                      background: sm.isOutOfStock ? 'rgba(239,68,68,0.1)' : 'rgba(16,185,129,0.08)',
                      fontSize: '0.82rem',
                    }}
                  >
                    <div>
                      <strong>{sm.liveMedicineName || sm.medicineName}</strong> {sm.strength || ''} × {sm.requestedQty || 1}
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        Live Price: <strong>{livePrice.toFixed(2)} {currency}</strong>
                        {sm.priceChanged ? ` (Doctor saw ${Number(sm.sellingPriceAtCheck || 0).toFixed(2)} ${currency})` : ''}
                        {' · '}
                        Live Stock: <strong>{liveQty}</strong>
                        {sm.stockChanged ? ` (Doctor saw ${sm.availableQtyAtCheck})` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span className={`mrx-badge ${sm.isOutOfStock ? 'mrx-badge--danger' : 'mrx-badge--success'}`}>
                        {sm.isOutOfStock ? <><AlertTriangle size={11} /> Out of Stock</> : <><CheckCircle2 size={11} /> Available</>}
                      </span>
                      <strong>{(livePrice * Number(sm.requestedQty || 1)).toFixed(2)} {currency}</strong>
                    </div>
                  </div>
                );
              })}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.25rem', fontWeight: 800, fontSize: '0.96rem' }}>
                <span>Current Live Total (Selected Medicines)</span>
                <span style={{ color: '#10b981' }}>{liveSelectedTotal.toFixed(2)} {currency}</span>
              </div>

              {(rx.hasPriceChange || rx.hasStockChange) && !rx.hasSelectedOutOfStock && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={ackPriceStockChange}
                    onChange={(e) => setAckPriceStockChange(e.target.checked)}
                  />
                  <span>I have reviewed the updated live price / stock values with the patient.</span>
                </label>
              )}
            </div>
          )}

          {/* CASE B / MIXED: Manually Typed Medicines Requiring Pharmacy POS Match */}
          {(hasManualEntries || (!hasSelected && !rx.invoiceId)) && !rx.invoiceId && (
            <div className="mrx-check-line" data-testid="case-b-manual-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                <strong style={{ fontSize: '0.88rem' }}>
                  Manually Typed Medicine(s) — Match in Pharmacy POS
                </strong>
                <span className="mrx-badge mrx-badge--warn">Source: Manual Text Entry</span>
              </div>
              {hasManualEntries ? (
                manualEntries.map((me, i) => (
                  <div key={i} style={{ fontSize: '0.82rem', padding: '0.4rem 0.6rem', borderRadius: '0.45rem', background: 'rgba(245, 158, 11, 0.08)' }}>
                    <strong>{me.medicineName}</strong>
                    {[me.dosage, me.frequency, me.duration].filter(Boolean).length > 0 && (
                      <span style={{ color: 'var(--text-muted)' }}> — {[me.dosage, me.frequency, me.duration].filter(Boolean).join(' · ')}</span>
                    )}
                  </div>
                ))
              ) : (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Open Pharmacy POS to search and match the prescribed medicine(s) against live inventory.
                </div>
              )}

              {/* Quick Out-of-Stock report helper & POS medicine matcher */}
              {lines.map((line, idx) => {
                const needle = (line.search || '').trim().toLowerCase();
                const matches = needle
                  ? catalogMedicines
                      .filter((m) =>
                        `${m.medicineName || ''} ${m.genericName || ''} ${m.strength || ''}`
                          .toLowerCase()
                          .includes(needle)
                      )
                      .slice(0, 6)
                  : [];
                return (
                  <div key={line.lineId} style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', borderTop: '1px solid var(--glass-border)', paddingTop: '0.45rem' }}>
                    <div className="mrx-check-grid">
                      <GlassInput
                        placeholder="e.g., Amoxicillin 500mg"
                        value={line.medicineName}
                        onChange={(e) => updateLine(idx, { medicineName: e.target.value })}
                      />
                      <GlassInput
                        placeholder="Search pharmacy inventory..."
                        value={line.search}
                        leftIcon={<Search size={13} />}
                        onChange={(e) => updateLine(idx, { search: e.target.value })}
                      />
                      <GlassInput
                        type="number"
                        min={1}
                        max={1000}
                        placeholder="Qty"
                        aria-label={`Quantity for ${line.medicineName || `line ${idx + 1}`}`}
                        value={line.requestedQty}
                        onChange={(e) =>
                          updateLine(idx, {
                            requestedQty: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                          })
                        }
                      />
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <label style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={line.markUnavailable}
                            onChange={(e) => updateLine(idx, { markUnavailable: e.target.checked })}
                          />
                          Unavailable
                        </label>
                        {lines.length > 1 && (
                          <button type="button" className="mrx-chip-btn" onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}>
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                    {line.matchedMedicineId ? (
                      <div
                        data-testid={`matched-line-badge-${idx}`}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '0.4rem',
                          padding: '0.35rem 0.55rem',
                          borderRadius: '0.45rem',
                          background: Number(line.availableQty ?? 0) >= Number(line.requestedQty || 1)
                            ? 'rgba(16,185,129,0.12)'
                            : 'rgba(239,68,68,0.12)',
                          border: `1px solid ${Number(line.availableQty ?? 0) >= Number(line.requestedQty || 1) ? 'rgba(16,185,129,0.35)' : 'rgba(239,68,68,0.4)'}`,
                          fontSize: '0.76rem',
                        }}
                      >
                        <span>
                          <CheckCircle2 size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                          <strong>Matched for POS:</strong> {line.matchedMedicineName} ·{' '}
                          <strong>{Number(line.unitPrice || 0).toFixed(2)} {currency}</strong> ·{' '}
                          <strong>{Number(line.availableQty ?? 0)}</strong> in stock
                        </span>
                        <button
                          type="button"
                          className="mrx-chip-btn"
                          onClick={() =>
                            updateLine(idx, {
                              matchedMedicineId: '',
                              matchedMedicineName: '',
                              availableQty: null,
                              unitPrice: 0,
                              markUnavailable: false,
                            })
                          }
                        >
                          Clear
                        </button>
                      </div>
                    ) : (
                      (line.medicineName || '').trim() && (
                        <div style={{ fontSize: '0.72rem', color: 'var(--status-warning)' }}>
                          Needs Review — search and select a pharmacy product to transfer into POS checkout.
                        </div>
                      )
                    )}
                    {matches.length > 0 && (
                      <div className="mrx-search-results">
                        {matches.map((m) => (
                          <button key={m._id} type="button" className="mrx-search-item" onClick={() => selectCatalogMatch(idx, m)}>
                            <span>
                              <strong>{m.medicineName || m.genericName}</strong> {m.strength || ''}
                              {m.category ? ` · ${m.category}` : ''}
                            </span>
                            <span className={`mrx-badge ${(m.availableQuantity || 0) > 0 ? 'mrx-badge--success' : 'mrx-badge--danger'}`}>
                              {m.availableQuantity || 0} in stock · {Number(m.sellingPrice || 0).toFixed(2)} {currency}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              <div>
                <GlassButton type="button" size="sm" variant="ghost" leftIcon={<Plus size={12} />} onClick={() => setLines((p) => [...p, makeLine()])}>
                  Add Medicine to Check
                </GlassButton>
              </div>
            </div>
          )}

          {notice && <GlassNotification type="success" message={notice} />}
          {error && <GlassNotification type="danger" message={error} />}

          {/* Smart Action Footer */}
          <div className="mrx-actions-row">
            <GlassButton type="button" variant="ghost" size="sm" leftIcon={<History size={13} />} onClick={() => setShowHistory((s) => !s)}>
              {showHistory ? 'Hide History' : `History (${(rx.history || []).length})`}
            </GlassButton>

            {rx.invoiceId ? (
              <GlassButton type="button" variant="primary" leftIcon={<CreditCard size={15} />} onClick={() => onInvoiceReady?.(rx._id)}>
                Open Payment &amp; Dispensing
              </GlassButton>
            ) : (
              <>
                {hasSelected && !rx.hasSelectedOutOfStock && (
                  <GlassButton
                    type="button"
                    variant="primary"
                    leftIcon={<CreditCard size={15} />}
                    loading={submitting}
                    onClick={handleCollectSelectedPayment}
                    data-testid="collect-payment-btn"
                  >
                    {mode === 'MIXED' ? 'Collect Payment (Selected)' : 'Collect Payment'}
                  </GlassButton>
                )}

                {hasSelected && rx.hasSelectedOutOfStock && (
                  <GlassButton
                    type="button"
                    variant="danger"
                    leftIcon={<Send size={14} />}
                    loading={submitting}
                    onClick={handleNotifySelectedOos}
                    data-testid="notify-oos-doctor-btn"
                  >
                    Notify OPD Doctor – Out of Stock
                  </GlassButton>
                )}

                {needsPosMatch && (
                  <GlassButton
                    type="button"
                    variant={hasSelected ? 'secondary' : 'primary'}
                    leftIcon={<ShoppingBag size={15} />}
                    loading={submitting}
                    data-testid="open-pharmacy-pos-btn"
                    onClick={handleOpenPharmacyPos}
                  >
                    Open Pharmacy POS
                  </GlassButton>
                )}

                {!rx.hasSelectedOutOfStock && hasUnavailableLine && (
                  <GlassButton
                    type="button"
                    variant="danger"
                    leftIcon={<Send size={14} />}
                    loading={submitting}
                    onClick={handleNotifyOutOfStock}
                    data-testid="notify-oos-doctor-btn"
                  >
                    Notify OPD Doctor – Out of Stock
                  </GlassButton>
                )}
              </>
            )}
          </div>

          {showHistory && Array.isArray(rx.history) && rx.history.length > 0 && (
            <div className="mrx-timeline">
              {rx.history.map((h, i) => (
                <div key={i} className="mrx-timeline__item">
                  <strong>{String(h.action || '').replace(/_/g, ' ')} — {h.actorName || 'System'}</strong>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    <Clock size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                    {h.timestamp ? new Date(h.timestamp).toLocaleString() : ''} {h.note ? `· ${h.note}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </GlassModal>
  );
}
