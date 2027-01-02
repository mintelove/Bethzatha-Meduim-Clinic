import { useMemo, useRef, useState } from 'react';
import {
  FileText,
  Eye,
  Save,
  Send,
  Printer,
  RotateCcw,
  AlertTriangle,
  Search,
  CheckCircle2,
  Clock,
  Plus,
  Trash2,
  History,
  LogOut,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassModal,
  GlassNotification,
} from '../glass';
import { opdService } from '../../services/opd.service';
import { receptionService } from '../../services/reception.service';
import { printPaperPrescription } from '../../utils/printPaperPrescription';
import '../../styles/manual-prescription.css';

const STATUS_BADGE_MAP = {
  DRAFT: { label: 'Draft', cls: 'mrx-badge--muted' },
  PENDING_DOCTOR_APPROVAL: { label: 'Pending Doctor Approval', cls: 'mrx-badge--warn' },
  SENT_TO_RECEPTION: { label: 'Sent to Reception', cls: 'mrx-badge--info' },
  STOCK_CHECK_PENDING: { label: 'Stock Check Pending', cls: 'mrx-badge--info' },
  OUT_OF_STOCK: { label: 'Out of Stock', cls: 'mrx-badge--danger' },
  AWAITING_DOCTOR_REVIEW: { label: 'Awaiting Doctor Review', cls: 'mrx-badge--warn' },
  UPDATED_PRESCRIPTION: { label: 'Updated Prescription', cls: 'mrx-badge--info' },
  AWAITING_PAYMENT: { label: 'Awaiting Payment', cls: 'mrx-badge--warn' },
  PAID: { label: 'Paid', cls: 'mrx-badge--success' },
  DISPENSED: { label: 'Dispensed', cls: 'mrx-badge--success' },
  DISCHARGED: { label: 'Discharged', cls: 'mrx-badge--success' },
  CANCELLED: { label: 'Cancelled', cls: 'mrx-badge--danger' },
};

const getStatusBadge = (rx) => {
  const key = rx?.workflowStatus || (rx?.dispenseStatus === 'DISPENSED' ? 'DISPENSED' : rx?.paymentStatus === 'PAID' ? 'PAID' : 'AWAITING_PAYMENT');
  return STATUS_BADGE_MAP[key] || { label: key.replace(/_/g, ' '), cls: 'mrx-badge--muted' };
};

const makeKey = (prefix) =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? `${prefix}-${crypto.randomUUID()}`
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const formatDateTime = (val) => {
  if (!val) return '—';
  try {
    return new Date(val).toLocaleString();
  } catch {
    return String(val);
  }
};

export default function ManualPrescriptionPanel({
  activeVisit,
  doctorUser,
  manualText,
  setManualText,
  manualNotes,
  setManualNotes,
  manualDraftId,
  setManualDraftId,
  prescriptions = [],
  stockMedicines = [],
  focusRxId = '',
  onRefreshVisitData,
  onPrintPrescriptionPdf,
  onNotify,
}) {
  const textareaRef = useRef(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState(null);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState({});

  // Step 1: Pre-write live pharmacy stock verification
  const [stockSearchQuery, setStockSearchQuery] = useState('');
  const [liveStockList, setLiveStockList] = useState(null);
  const [checkingLiveStock, setCheckingLiveStock] = useState(false);
  const [selectedMedicines, setSelectedMedicines] = useState([]);
  const [manualEntries, setManualEntries] = useState([]);
  const [stockSearchLog, setStockSearchLog] = useState([]);

  // Out-of-Stock response modal state
  const [oosRx, setOosRx] = useState(null);
  const [oosActionMode, setOosActionMode] = useState('ALT'); // 'ALT' | 'MANUAL'
  const [altSearch, setAltSearch] = useState('');
  const [altSelected, setAltSelected] = useState([]);
  const [manualFallbackText, setManualFallbackText] = useState('');
  const [manualDischarge, setManualDischarge] = useState(false);
  const [oosSubmitting, setOosSubmitting] = useState(false);
  const [oosError, setOosError] = useState('');

  const patient = activeVisit?.patientId || {};
  const doctorName = doctorUser?.displayName || doctorUser?.username || 'OPD Doctor';
  const todayLabel = new Date().toLocaleDateString();

  // Identify OOS prescriptions requiring doctor review on this visit
  const oosPrescriptions = useMemo(
    () =>
      prescriptions.filter(
        (rx) =>
          ['AWAITING_DOCTOR_REVIEW', 'OUT_OF_STOCK'].includes(rx.workflowStatus) ||
          (focusRxId && String(rx._id) === String(focusRxId) && rx.outOfStockAlert?.unavailableMedicines?.length > 0)
      ),
    [prescriptions, focusRxId]
  );

  const activeStockCatalog = liveStockList !== null ? liveStockList : stockMedicines;

  const refreshLiveStock = async () => {
    setCheckingLiveStock(true);
    try {
      const res = await receptionService.getStockOverview({ limit: 500 });
      setLiveStockList(Array.isArray(res?.items) ? res.items : []);
    } catch {
      onNotify?.({ type: 'warning', message: 'Could not refresh live stock; showing latest loaded inventory.' });
    } finally {
      setCheckingLiveStock(false);
    }
  };

  const preCheckMatches = useMemo(() => {
    const q = stockSearchQuery.trim().toLowerCase();
    const list = (activeStockCatalog || []).filter((m) => m.isActive !== false);
    if (!q) return [];
    return list
      .filter((m) =>
        `${m.medicineName || ''} ${m.genericName || ''} ${m.brandName || ''} ${m.strength || ''} ${m.category || ''}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 15);
  }, [stockSearchQuery, activeStockCatalog]);

  const handleSelectVerifiedMedicine = (med) => {
    const avail = Number(med.availableQuantity ?? 0);
    const medName = med.medicineName || med.genericName;
    const price = Number(med.sellingPrice ?? 0);

    // Log the doctor's availability check for audit history
    setStockSearchLog((prev) => [
      ...prev.slice(-24),
      {
        query: stockSearchQuery.trim(),
        medicineId: med._id,
        medicineName: medName,
        availableQtyAtCheck: avail,
        sellingPriceAtCheck: price,
        status: avail > 0 ? 'AVAILABLE' : 'OUT_OF_STOCK',
      },
    ]);

    if (avail <= 0) {
      onNotify?.({
        type: 'warning',
        message: `Out of stock: ${medName} is currently unavailable (0 in stock). You can prepare a printable paper prescription instead.`,
      });
      return;
    }

    setSelectedMedicines((prev) => {
      if (prev.some((x) => String(x.medicineId) === String(med._id))) return prev;
      return [
        ...prev,
        {
          medicineId: med._id,
          medicineName: medName,
          strength: med.strength || '',
          requestedQty: 1,
          availableQtyAtCheck: avail,
          sellingPriceAtCheck: price,
        },
      ];
    });

    const entryLine = `Rx ${selectedMedicines.length + 1}. ${medName}${med.strength ? ` ${med.strength}` : ''}\nDose: \nFrequency: \nDuration: \nInstructions: `;
    setManualText((prev) => (prev.trim() ? `${prev.trim()}\n\n${entryLine}` : entryLine));
  };

  // Real live pharmacy search results for Alternative Medicine selection
  const altMatches = useMemo(() => {
    const q = altSearch.trim().toLowerCase();
    const list = (activeStockCatalog || []).filter((m) => m.isActive !== false);
    if (!q) return list.slice(0, 20);
    return list
      .filter((m) =>
        `${m.medicineName || ''} ${m.genericName || ''} ${m.brandName || ''} ${m.strength || ''} ${m.category || ''}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 25);
  }, [altSearch, activeStockCatalog]);

  const insertSnippet = (snippet) => {
    const el = textareaRef.current;
    if (!el) {
      setManualText((prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}${snippet}`);
      return;
    }
    const start = el.selectionStart ?? manualText.length;
    const end = el.selectionEnd ?? manualText.length;
    const before = manualText.slice(0, start);
    const after = manualText.slice(end);
    const prefix = before && !before.endsWith('\n') && snippet.startsWith('Rx ') ? '\n\n' : '';
    const next = `${before}${prefix}${snippet}${after}`;
    setManualText(next);
    setTimeout(() => {
      el.focus();
      const pos = before.length + prefix.length + snippet.length;
      el.setSelectionRange(pos, pos);
    }, 0);
  };

  const handleSaveDraft = async () => {
    if (!activeVisit || savingDraft) return;
    if (!manualText.trim()) {
      onNotify?.({ type: 'warning', message: 'Write prescription text before saving a draft.' });
      return;
    }
    setSavingDraft(true);
    try {
      const res = await opdService.saveManualDigitalDraft({
        visitId: activeVisit._id,
        patientId: patient._id || undefined,
        draftId: manualDraftId || undefined,
        manualText,
        clinicalNotes: manualNotes,
      });
      if (res?.prescription?._id) {
        setManualDraftId(res.prescription._id);
      }
      setLastDraftSavedAt(new Date().toISOString());
      onNotify?.({ type: 'success', message: 'Manual digital prescription draft saved.' });
      onRefreshVisitData?.();
    } catch (err) {
      onNotify?.({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to save manual prescription draft.',
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleOpenReview = () => {
    setReviewError('');
    if (manualText.trim().length < 3) {
      onNotify?.({
        type: 'warning',
        message: 'Please write the complete prescription before reviewing.',
      });
      return;
    }
    setReviewOpen(true);
  };

  const handleApproveAndSend = async () => {
    if (!activeVisit || submitting) return;
    setSubmitting(true);
    setReviewError('');
    try {
      const idempotencyKey = makeKey(`mrx-${activeVisit._id}`);
      const res = await opdService.approveAndSendManualRx({
        visitId: activeVisit._id,
        patientId: patient._id || undefined,
        draftId: manualDraftId || undefined,
        manualText,
        clinicalNotes: manualNotes,
        approved: true,
        idempotencyKey,
        selectedMedicines: selectedMedicines.map((m) => ({
          medicineId: m.medicineId,
          medicineName: m.medicineName,
          strength: m.strength,
          requestedQty: Math.max(1, Number(m.requestedQty || 1)),
          availableQtyAtCheck: Number(m.availableQtyAtCheck || 0),
          sellingPriceAtCheck: Number(m.sellingPriceAtCheck || 0),
          source: 'PHARMACY_SEARCH',
        })),
        manualEntries: manualEntries
          .filter((e) => String(e.medicineName || '').trim().length > 0)
          .map((e) => ({
            medicineName: e.medicineName.trim(),
            dosage: e.dosage || '',
            frequency: e.frequency || '',
            duration: e.duration || '',
            instructions: e.instructions || '',
            source: 'MANUAL_TEXT',
          })),
        stockSearchLog,
      });
      setReviewOpen(false);
      setManualText('');
      setManualNotes('');
      setManualDraftId('');
      setSelectedMedicines([]);
      setManualEntries([]);
      setStockSearchLog([]);
      setStockSearchQuery('');
      setLastDraftSavedAt(null);
      onNotify?.({
        type: 'success',
        message: `Prescription ${res?.prescription?.prescriptionNumber || ''} approved and sent to Reception for Pharmacy POS payment.`,
      });
      onRefreshVisitData?.();
    } catch (err) {
      setReviewError(err.response?.data?.message || 'Failed to approve and send prescription.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleIssuePatientCopy = async () => {
    if (!activeVisit || submitting) return;
    setSubmitting(true);
    setReviewError('');
    try {
      const res = await opdService.issueManualPatientCopyRx({
        visitId: activeVisit._id,
        patientId: patient._id || undefined,
        manualText,
        clinicalNotes: manualNotes,
        dischargePatient: false,
      });
      setReviewOpen(false);
      setManualText('');
      setManualNotes('');
      setManualDraftId('');
      onNotify?.({
        type: 'success',
        message: `Paper prescription ${res?.prescription?.prescriptionNumber || ''} saved for patient (no clinic POS sale, payment, or stock deduction).`,
      });
      onRefreshVisitData?.();
      printPaperPrescription({
        prescriptionNumber: res?.prescription?.prescriptionNumber || '',
        patient,
        doctorName,
        dateLabel: todayLabel,
        manualText,
        clinicalNotes: manualNotes,
      });
    } catch (err) {
      setReviewError(err.response?.data?.message || 'Failed to save manual patient prescription.');
    } finally {
      setSubmitting(false);
    }
  };

  const openOosModal = (rx, mode = 'ALT') => {
    setOosRx(rx);
    setOosActionMode(mode);
    setOosError('');
    setAltSearch('');
    setAltSelected([]);
    setManualFallbackText(rx.manualText || '');
    setManualDischarge(false);
  };

  const addAltMedicine = (med) => {
    if ((med.availableQuantity ?? 0) <= 0) return;
    setAltSelected((prev) => {
      if (prev.some((x) => String(x.medicineId) === String(med._id))) return prev;
      return [
        ...prev,
        {
          medicineId: med._id,
          medicineName: med.medicineName || med.genericName,
          availableQuantity: med.availableQuantity || 0,
          sellingPrice: med.sellingPrice || 0,
          strength: med.strength || '',
          dosage: '1 tablet',
          frequency: 'BID (twice daily)',
          durationDays: 5,
          quantity: 1,
          route: 'ORAL',
          instructions: '',
        },
      ];
    });
  };

  const handleSubmitAlternative = async () => {
    if (!oosRx || oosSubmitting) return;
    if (altSelected.length === 0) {
      setOosError('Select at least one available alternative medicine from clinic stock.');
      return;
    }
    setOosSubmitting(true);
    setOosError('');
    try {
      const res = await opdService.respondAlternativeRx(oosRx._id, {
        clinicalNotes: `Alternative to ${oosRx.prescriptionNumber}`,
        items: altSelected.map((a) => ({
          medicineId: a.medicineId,
          strength: a.strength,
          dosage: a.dosage,
          frequency: a.frequency,
          durationDays: Number(a.durationDays || 5),
          quantity: Number(a.quantity || 1),
          route: a.route || 'ORAL',
          instructions: a.instructions || '',
        })),
      });
      setOosRx(null);
      onNotify?.({
        type: 'success',
        message: `Alternative prescription ${res?.prescription?.prescriptionNumber || ''} created and sent to Reception. Original record preserved.`,
      });
      onRefreshVisitData?.();
    } catch (err) {
      setOosError(err.response?.data?.message || 'Failed to submit alternative prescription.');
    } finally {
      setOosSubmitting(false);
    }
  };

  const handleSubmitManualFallback = async () => {
    if (!oosRx || oosSubmitting) return;
    if (manualFallbackText.trim().length < 3) {
      setOosError('Please write the manual prescription content for the patient.');
      return;
    }
    setOosSubmitting(true);
    setOosError('');
    try {
      const res = await opdService.issueManualPatientCopyRx({
        visitId: activeVisit._id,
        patientId: patient._id || undefined,
        originalPrescriptionId: oosRx._id,
        manualText: manualFallbackText,
        clinicalNotes: `External manual prescription following OOS on ${oosRx.prescriptionNumber}`,
        dischargePatient: manualDischarge,
      });
      setOosRx(null);
      onNotify?.({
        type: 'success',
        message: manualDischarge
          ? `Paper prescription ${res?.prescription?.prescriptionNumber || ''} issued and patient discharged.`
          : `Paper prescription ${res?.prescription?.prescriptionNumber || ''} issued for patient (no clinic POS sale or stock deduction).`,
      });
      onRefreshVisitData?.();
      printPaperPrescription({
        prescriptionNumber: res?.prescription?.prescriptionNumber || '',
        patient,
        doctorName,
        dateLabel: todayLabel,
        manualText: manualFallbackText,
        clinicalNotes: `Paper prescription following out-of-stock alert on ${oosRx.prescriptionNumber}`,
      });
    } catch (err) {
      setOosError(err.response?.data?.message || 'Failed to issue manual patient prescription.');
    } finally {
      setOosSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }} data-testid="option-a-manual-rx">
      {/* Out-of-Stock Doctor Review Alert Banner */}
      {oosPrescriptions.length > 0 && (
        <div className="mrx-oos-box" role="alert">
          {oosPrescriptions.map((rx) => (
            <div key={rx._id} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 800, color: '#f59e0b' }}>
                <AlertTriangle size={18} />
                <span>Out-of-Stock Review Required — {rx.prescriptionNumber}</span>
              </div>
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                {rx.outOfStockAlert?.message ||
                  `Unavailable medicine(s): ${(rx.outOfStockAlert?.unavailableMedicines || []).join(', ')}. Please review and choose an action.`}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                <GlassButton
                  type="button"
                  size="sm"
                  variant="primary"
                  leftIcon={<Search size={14} />}
                  onClick={() => openOosModal(rx, 'ALT')}
                >
                  Search Alternative Medicine
                </GlassButton>
                <GlassButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  leftIcon={<FileText size={14} />}
                  onClick={() => openOosModal(rx, 'MANUAL')}
                >
                  Write Manual Prescription for Patient
                </GlassButton>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Main Word-Style Manual Digital Prescription Editor */}
      <GlassPanel>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <FileText size={18} /> Manual Digital Prescription (Word-Style)
            </h3>
            <p style={{ margin: '0.18rem 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Write prescriptions freely without being restricted to pharmacy inventory. Review and approve before sending to Reception.
            </p>
          </div>
          {lastDraftSavedAt && (
            <span className="mrx-badge mrx-badge--success">
              <CheckCircle2 size={12} /> Draft Saved
            </span>
          )}
        </div>

        {/* Auto-populated Clinical Header */}
        <div className="mrx-doc-meta" style={{ marginBottom: '0.85rem' }}>
          <div>
            <div className="mrx-meta-label">Patient</div>
            <div className="mrx-meta-value">
              {patient.fullName || 'Patient'} {patient.patientCode ? `(${patient.patientCode})` : ''}
            </div>
          </div>
          <div>
            <div className="mrx-meta-label">Age / Sex</div>
            <div className="mrx-meta-value">
              {patient.ageYears != null ? `${patient.ageYears} yrs` : '—'} · {patient.sex || '—'}
            </div>
          </div>
          <div>
            <div className="mrx-meta-label">Prescribing Doctor</div>
            <div className="mrx-meta-value">{doctorName}</div>
          </div>
          <div>
            <div className="mrx-meta-label">Prescription Date</div>
            <div className="mrx-meta-value">{todayLabel}</div>
          </div>
        </div>

        {/* STEP 1: Check Real Pharmacy Stock Before Writing Option A */}
        <div
          className="mrx-check-line"
          style={{ marginBottom: '0.9rem' }}
          data-testid="option-a-stock-check-section"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div>
              <strong style={{ fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Search size={14} /> Step 1: Check Pharmacy Stock Availability Before Writing
              </strong>
              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                Search real clinic inventory to check live stock quantity and selling price for each medicine individually.
              </span>
            </div>
            <GlassButton
              type="button"
              size="sm"
              variant="secondary"
              loading={checkingLiveStock}
              onClick={refreshLiveStock}
            >
              Refresh Live Stock
            </GlassButton>
          </div>

          <GlassInput
            placeholder="Type medicine name (e.g., Amoxicillin, Paracetamol)..."
            value={stockSearchQuery}
            onChange={(e) => setStockSearchQuery(e.target.value)}
            leftIcon={<Search size={14} />}
            data-testid="option-a-stock-search-input"
          />

          {preCheckMatches.length > 0 && (
            <div className="mrx-search-results" data-testid="option-a-stock-results">
              {preCheckMatches.map((m) => {
                const avail = Number(m.availableQuantity ?? 0);
                return (
                  <button
                    key={m._id}
                    type="button"
                    className="mrx-search-item"
                    onClick={() => handleSelectVerifiedMedicine(m)}
                  >
                    <div>
                      <strong>{m.medicineName || m.genericName}</strong> {m.strength || ''}
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        {m.category} · Selling Price: <strong>{Number(m.sellingPrice || 0).toFixed(2)} ETB</strong>
                      </div>
                    </div>
                    <span className={`mrx-badge ${avail > 0 ? 'mrx-badge--success' : 'mrx-badge--danger'}`}>
                      {avail > 0 ? `Available (${avail})` : 'Out of Stock'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {selectedMedicines.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <div className="mrx-meta-label">Verified Medicines Selected for Reception POS ({selectedMedicines.length})</div>
              {selectedMedicines.map((sm, idx) => (
                <div
                  key={sm.medicineId}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.5rem',
                    flexWrap: 'wrap',
                    fontSize: '0.8rem',
                    padding: '0.42rem 0.65rem',
                    borderRadius: '0.5rem',
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                    background: 'rgba(16, 185, 129, 0.08)',
                  }}
                >
                  <div>
                    <strong>{sm.medicineName}</strong> {sm.strength || ''} — {Number(sm.sellingPriceAtCheck || 0).toFixed(2)} ETB ·{' '}
                    <span style={{ color: '#10b981', fontWeight: 700 }}>{sm.availableQtyAtCheck} in stock</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <label style={{ fontSize: '0.74rem' }}>
                      Qty:{' '}
                      <input
                        type="number"
                        min="1"
                        max={sm.availableQtyAtCheck}
                        value={sm.requestedQty}
                        onChange={(e) => {
                          const qty = Math.max(1, Math.min(sm.availableQtyAtCheck, Number(e.target.value || 1)));
                          setSelectedMedicines((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, requestedQty: qty } : x))
                          );
                        }}
                        style={{ width: '58px', padding: '0.18rem 0.35rem', borderRadius: '0.35rem', border: '1px solid var(--glass-border)', background: 'var(--input-bg)', color: 'var(--text-primary)' }}
                      />
                    </label>
                    <button
                      type="button"
                      className="mrx-chip-btn"
                      onClick={() => setSelectedMedicines((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Explicit Case B: Manually Typed Medicines (Not Linked to Pharmacy Inventory) */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.35rem' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Need a medicine not found in pharmacy search? Add it as a manual text entry (Reception will match in Pharmacy POS).
            </span>
            <GlassButton
              type="button"
              size="sm"
              variant="ghost"
              leftIcon={<Plus size={13} />}
              onClick={() =>
                setManualEntries((prev) => [
                  ...prev,
                  { medicineName: '', dosage: '', frequency: '', duration: '', instructions: '', source: 'MANUAL_TEXT' },
                ])
              }
            >
              Add Manual Medicine Entry
            </GlassButton>
          </div>
          {manualEntries.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {manualEntries.map((entry, idx) => (
                <div
                  key={`me-${idx}`}
                  style={{
                    padding: '0.55rem 0.65rem',
                    borderRadius: '0.5rem',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    background: 'rgba(245, 158, 11, 0.08)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.4rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="mrx-badge mrx-badge--warn">Manual Text Entry (No Price/Stock Assumed)</span>
                    <button
                      type="button"
                      className="mrx-chip-btn"
                      onClick={() => setManualEntries((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <div className="mrx-check-grid">
                    <GlassInput
                      placeholder="Manually typed medicine name *"
                      value={entry.medicineName}
                      onChange={(e) =>
                        setManualEntries((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, medicineName: e.target.value } : x))
                        )
                      }
                    />
                    <GlassInput
                      placeholder="Dosage"
                      value={entry.dosage}
                      onChange={(e) =>
                        setManualEntries((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, dosage: e.target.value } : x))
                        )
                      }
                    />
                    <GlassInput
                      placeholder="Frequency"
                      value={entry.frequency}
                      onChange={(e) =>
                        setManualEntries((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, frequency: e.target.value } : x))
                        )
                      }
                    />
                    <GlassInput
                      placeholder="Duration"
                      value={entry.duration}
                      onChange={(e) =>
                        setManualEntries((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, duration: e.target.value } : x))
                        )
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Formatting Snippet Toolbar */}
        <div className="mrx-toolbar" role="toolbar" aria-label="Prescription formatting helpers">
          <button
            type="button"
            className="mrx-chip-btn"
            onClick={() => insertSnippet('Rx 1. [Medicine Name] [Strength]\nDose: \nFrequency: \nDuration: \nInstructions: ')}
          >
            <Plus size={13} /> Add Rx Entry
          </button>
          <button
            type="button"
            className="mrx-chip-btn"
            onClick={() => insertSnippet('PO, BID (twice daily) for 5 days, after meals')}
          >
            PO BID × 5d
          </button>
          <button
            type="button"
            className="mrx-chip-btn"
            onClick={() => insertSnippet('PO, TID (three times daily) for 7 days')}
          >
            PO TID × 7d
          </button>
          <button
            type="button"
            className="mrx-chip-btn"
            onClick={() => insertSnippet('PO, OD (once daily) for 30 days')}
          >
            PO OD × 30d
          </button>
          <button
            type="button"
            className="mrx-chip-btn"
            onClick={() => insertSnippet('PRN for pain/fever — max 3 doses/day')}
          >
            PRN
          </button>
          <button
            type="button"
            className="mrx-chip-btn"
            onClick={() => insertSnippet('\nAdditional Instructions:\n- ')}
          >
            Instructions
          </button>
        </div>

        {/* Free-form Word-style Prescription Writing Area */}
        <textarea
          ref={textareaRef}
          data-testid="manual-rx-textarea"
          className="mrx-editor-textarea"
          placeholder={`Write the prescription naturally, e.g.:\n\nRx 1. Amoxicillin 500mg Capsule\nDose: 1 capsule orally (PO)\nFrequency: Every 8 hours (TID)\nDuration: 7 days (Total: 21 capsules)\nInstructions: Complete the full course after meals.\n\nRx 2. Paracetamol 500mg Tablet\nDose: 1 tablet PO PRN for fever/pain\nDuration: 3 days`}
          value={manualText}
          onChange={(e) => setManualText(e.target.value)}
        />

        <div style={{ marginTop: '0.75rem' }}>
          <GlassInput
            label="Additional Clinical Notes / Diagnosis Summary (Optional)"
            placeholder="e.g., Acute tonsillitis — advise warm saline gargles and hydration"
            value={manualNotes}
            onChange={(e) => setManualNotes(e.target.value)}
          />
        </div>

        <div className="mrx-actions-row" style={{ marginTop: '0.9rem' }}>
          <GlassButton
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<RotateCcw size={14} />}
            onClick={() => {
              setManualText('');
              setManualNotes('');
              setManualDraftId('');
              setLastDraftSavedAt(null);
            }}
          >
            Clear
          </GlassButton>
          <GlassButton
            type="button"
            variant="secondary"
            leftIcon={<Save size={15} />}
            loading={savingDraft}
            onClick={handleSaveDraft}
          >
            Save Draft
          </GlassButton>
          <GlassButton
            type="button"
            variant="primary"
            leftIcon={<Eye size={15} />}
            onClick={handleOpenReview}
            data-testid="review-manual-rx-btn"
          >
            Review Prescription
          </GlassButton>
        </div>
      </GlassPanel>

      {/* Complete Prescription History & Revision Timeline */}
      <GlassPanel>
        <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.96rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <History size={16} /> Prescription History ({prescriptions.length})
        </h3>
        {prescriptions.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            No prescriptions recorded for this visit yet.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {prescriptions.map((rx) => {
              const badge = getStatusBadge(rx);
              const isOpen = Boolean(expandedHistoryIds[rx._id]);
              return (
                <div key={rx._id} className="mrx-check-line">
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }}>
                      <strong style={{ fontSize: '0.88rem' }}>{rx.prescriptionNumber}</strong>
                      <span className={`mrx-badge ${badge.cls}`}>{badge.label}</span>
                      <span className="mrx-badge mrx-badge--muted">
                        {rx.workflowOption === 'OPTION_A_MANUAL' ? 'Option A (Manual)' : 'Option B (Digital)'}
                      </span>
                      {rx.isExternalPatientCopy && (
                        <span className="mrx-badge mrx-badge--warn">Patient Copy (External)</span>
                      )}
                      {rx.revisionNumber > 1 && (
                        <span className="mrx-badge mrx-badge--info">Rev {rx.revisionNumber}</span>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                      {onPrintPrescriptionPdf && (
                        <GlassButton
                          type="button"
                          size="sm"
                          variant="ghost"
                          leftIcon={<Printer size={13} />}
                          onClick={() => onPrintPrescriptionPdf(rx._id)}
                        >
                          Print
                        </GlassButton>
                      )}
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        leftIcon={isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        onClick={() =>
                          setExpandedHistoryIds((p) => ({ ...p, [rx._id]: !p[rx._id] }))
                        }
                      >
                        {isOpen ? 'Hide' : 'Details'}
                      </GlassButton>
                    </div>
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    Created: {formatDateTime(rx.issuedAt)} · Doctor: {rx.prescribingDoctorName || rx.doctorId?.displayName || doctorName}
                    {rx.invoiceId?.invoiceNumber ? ` · Invoice: ${rx.invoiceId.invoiceNumber}` : ''}
                  </div>
                  {isOpen && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.25rem' }}>
                      {rx.manualText && (
                        <div className="mrx-preview-rx-body" style={{ minHeight: 'unset', fontSize: '0.84rem' }}>
                          {rx.manualText}
                        </div>
                      )}
                      {Array.isArray(rx.history) && rx.history.length > 0 && (
                        <div className="mrx-timeline">
                          {rx.history.map((h, i) => (
                            <div key={i} className="mrx-timeline__item">
                              <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                                {String(h.action || '').replace(/_/g, ' ')} — <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>{h.actorName || 'System'}</span>
                              </div>
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                <Clock size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                                {formatDateTime(h.timestamp)} {h.note ? `· ${h.note}` : ''}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </GlassPanel>

      {/* Transparent Glassmorphism Review & Approval Modal */}
      <GlassModal
        isOpen={reviewOpen}
        onClose={() => !submitting && setReviewOpen(false)}
        title="Review Manual Digital Prescription"
        size="lg"
      >
        <div className="mrx-preview-sheet" data-testid="manual-rx-review-modal">
          <div className="mrx-doc-meta">
            <div>
              <div className="mrx-meta-label">Patient</div>
              <div className="mrx-meta-value">
                {patient.fullName || 'Patient'} {patient.patientCode ? `(${patient.patientCode})` : ''}
              </div>
            </div>
            <div>
              <div className="mrx-meta-label">Age / Sex</div>
              <div className="mrx-meta-value">
                {patient.ageYears != null ? `${patient.ageYears} yrs` : '—'} · {patient.sex || '—'}
              </div>
            </div>
            <div>
              <div className="mrx-meta-label">Doctor</div>
              <div className="mrx-meta-value">{doctorName}</div>
            </div>
            <div>
              <div className="mrx-meta-label">Date</div>
              <div className="mrx-meta-value">{todayLabel}</div>
            </div>
          </div>

          <div>
            <div className="mrx-meta-label" style={{ marginBottom: '0.35rem' }}>
              Written Prescription (Exact Content)
            </div>
            <div className="mrx-preview-rx-body">{manualText}</div>
          </div>

          {manualNotes.trim() && (
            <div>
              <div className="mrx-meta-label">Additional Notes</div>
              <p style={{ margin: '0.2rem 0 0', fontSize: '0.86rem' }}>{manualNotes}</p>
            </div>
          )}

          {reviewError && <GlassNotification type="danger" message={reviewError} />}

          <div className="mrx-actions-row" style={{ paddingTop: '0.4rem' }}>
            <GlassButton
              type="button"
              variant="secondary"
              onClick={() => setReviewOpen(false)}
              disabled={submitting}
            >
              Edit Prescription
            </GlassButton>
            <GlassButton
              type="button"
              variant="ghost"
              leftIcon={<Printer size={15} />}
              onClick={handleIssuePatientCopy}
              loading={submitting}
            >
              Save &amp; Print Patient Copy
            </GlassButton>
            <GlassButton
              type="button"
              variant="primary"
              leftIcon={<Send size={15} />}
              onClick={handleApproveAndSend}
              loading={submitting}
              data-testid="approve-send-manual-rx-btn"
            >
              Approve &amp; Send to Reception
            </GlassButton>
          </div>
        </div>
      </GlassModal>

      {/* Out-of-Stock Doctor Response Modal */}
      <GlassModal
        isOpen={Boolean(oosRx)}
        onClose={() => !oosSubmitting && setOosRx(null)}
        title={`Out-of-Stock Review — ${oosRx?.prescriptionNumber || ''}`}
        size="lg"
      >
        {oosRx && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <GlassNotification
              type="warning"
              message={oosRx.outOfStockAlert?.message || 'Unavailable medicine reported by Reception.'}
            />

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <GlassButton
                type="button"
                size="sm"
                variant={oosActionMode === 'ALT' ? 'primary' : 'secondary'}
                leftIcon={<Search size={14} />}
                onClick={() => setOosActionMode('ALT')}
              >
                Action 1: Search Alternative Medicine
              </GlassButton>
              <GlassButton
                type="button"
                size="sm"
                variant={oosActionMode === 'MANUAL' ? 'primary' : 'secondary'}
                leftIcon={<FileText size={14} />}
                onClick={() => setOosActionMode('MANUAL')}
              >
                Action 2: Manual Prescription for Patient
              </GlassButton>
            </div>

            {oosActionMode === 'ALT' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                <GlassInput
                  label="Search Clinic Pharmacy Inventory (Live Stock)"
                  placeholder="Type medicine name, generic, or strength..."
                  value={altSearch}
                  onChange={(e) => setAltSearch(e.target.value)}
                  leftIcon={<Search size={14} />}
                />
                <div className="mrx-search-results">
                  {altMatches.length === 0 ? (
                    <div style={{ padding: '0.75rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      No matching medicines found.
                    </div>
                  ) : (
                    altMatches.map((m) => {
                      const avail = Number(m.availableQuantity ?? 0);
                      return (
                        <button
                          key={m._id}
                          type="button"
                          className="mrx-search-item"
                          disabled={avail <= 0}
                          style={{ opacity: avail > 0 ? 1 : 0.55 }}
                          onClick={() => addAltMedicine(m)}
                        >
                          <div>
                            <strong>{m.medicineName || m.genericName}</strong>{' '}
                            {m.strength ? <span>{m.strength}</span> : null}
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                              {m.category} · {Number(m.sellingPrice || 0).toFixed(2)} ETB
                            </div>
                          </div>
                          <span className={`mrx-badge ${avail > 0 ? 'mrx-badge--success' : 'mrx-badge--danger'}`}>
                            {avail > 0 ? `${avail} in stock` : 'Out of stock'}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                {altSelected.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {altSelected.map((item, idx) => (
                      <div key={item.medicineId} className="mrx-check-line">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong>{item.medicineName} ({item.availableQuantity} available)</strong>
                          <button
                            type="button"
                            className="mrx-chip-btn"
                            onClick={() => setAltSelected((p) => p.filter((_, i) => i !== idx))}
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        </div>
                        <div className="mrx-check-grid">
                          <GlassInput
                            label="Dosage"
                            value={item.dosage}
                            onChange={(e) =>
                              setAltSelected((p) =>
                                p.map((x, i) => (i === idx ? { ...x, dosage: e.target.value } : x))
                              )
                            }
                          />
                          <GlassInput
                            label="Frequency"
                            value={item.frequency}
                            onChange={(e) =>
                              setAltSelected((p) =>
                                p.map((x, i) => (i === idx ? { ...x, frequency: e.target.value } : x))
                              )
                            }
                          />
                          <GlassInput
                            type="number"
                            min="1"
                            label="Duration (days)"
                            value={item.durationDays}
                            onChange={(e) =>
                              setAltSelected((p) =>
                                p.map((x, i) => (i === idx ? { ...x, durationDays: e.target.value } : x))
                              )
                            }
                          />
                          <GlassInput
                            type="number"
                            min="1"
                            max={item.availableQuantity}
                            label="Quantity"
                            value={item.quantity}
                            onChange={(e) =>
                              setAltSelected((p) =>
                                p.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x))
                              )
                            }
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {oosError && <GlassNotification type="danger" message={oosError} />}
                <div className="mrx-actions-row">
                  <GlassButton variant="secondary" onClick={() => setOosRx(null)} disabled={oosSubmitting}>
                    Cancel
                  </GlassButton>
                  <GlassButton
                    variant="primary"
                    leftIcon={<Send size={14} />}
                    loading={oosSubmitting}
                    onClick={handleSubmitAlternative}
                  >
                    Send Alternative to Reception
                  </GlassButton>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Write the manual prescription for the patient to obtain outside the clinic. This will NOT create a pharmacy sale, invoice, or deduct stock.
                </p>
                <textarea
                  className="mrx-editor-textarea"
                  style={{ minHeight: '190px', borderRadius: '0.75rem' }}
                  value={manualFallbackText}
                  onChange={(e) => setManualFallbackText(e.target.value)}
                />
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={manualDischarge}
                    onChange={(e) => setManualDischarge(e.target.checked)}
                  />
                  <span>
                    <LogOut size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    Discharge patient after issuing manual prescription
                  </span>
                </label>
                {oosError && <GlassNotification type="danger" message={oosError} />}
                <div className="mrx-actions-row">
                  <GlassButton variant="secondary" onClick={() => setOosRx(null)} disabled={oosSubmitting}>
                    Cancel
                  </GlassButton>
                  <GlassButton
                    variant="primary"
                    leftIcon={<Printer size={14} />}
                    loading={oosSubmitting}
                    onClick={handleSubmitManualFallback}
                  >
                    {manualDischarge ? 'Issue, Print & Discharge Patient' : 'Issue & Print Patient Copy'}
                  </GlassButton>
                </div>
              </div>
            )}
          </div>
        )}
      </GlassModal>
    </div>
  );
}
