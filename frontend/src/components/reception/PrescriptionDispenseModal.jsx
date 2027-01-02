import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClinicLoadingAnimation } from '../common/ClinicLoadingAnimation';
import {
  Pill,
  CreditCard,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Receipt,
  Printer,
  Download,
  Lock,
} from 'lucide-react';
import {
  GlassModal,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassCard,
  GlassNotification,
} from '../glass';
import { storeService } from '../../services/store.service';
import { receptionService } from '../../services/reception.service';
import { useTransferSuccess } from '../../context/TransferSuccessContext';
import { formatCalendarDate } from '../../utils/visitStatus';
import TransferReasonHighlight from '../common/TransferReasonHighlight';

const makeKey = (prefix) =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? `${prefix}-${crypto.randomUUID()}`
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export default function PrescriptionDispenseModal({
  isOpen,
  prescriptionId,
  onClose,
  onSuccess,
}) {
  const { showTransferSuccess } = useTransferSuccess();
  const [rx, setRx] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [transactionRef, setTransactionRef] = useState('');
  const [dispenseNotes, setDispenseNotes] = useState('');
  const [dispenseResult, setDispenseResult] = useState(null);
  const [receiptIdOverride, setReceiptIdOverride] = useState('');

  const loadDetail = useCallback(async (id) => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const detail = await storeService.getPrescriptionDetail(id);
      setRx(detail);
      if (detail?.enabledPaymentMethods?.length > 0) {
        setPaymentMethod((prev) =>
          detail.enabledPaymentMethods.includes(prev) ? prev : detail.enabledPaymentMethods[0]
        );
      }
      if (detail?.receipt?._id) {
        setReceiptIdOverride(detail.receipt._id);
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
      setDispenseResult(null);
      setDispenseNotes('');
      setTransactionRef('');
      setReceiptIdOverride('');
      loadDetail(prescriptionId);
    } else if (!isOpen) {
      setRx(null);
    }
  }, [isOpen, prescriptionId, loadDetail]);

  const currency = rx?.currency || 'ETB';
  const invoice = rx?.invoiceId || null;
  const totalAmount = useMemo(() => {
    if (invoice?.totalAmount != null) return Number(invoice.totalAmount);
    if (rx?.totalAmount != null) return Number(rx.totalAmount);
    return (rx?.items || []).reduce((sum, it) => sum + Number(it.lineTotal || 0), 0);
  }, [invoice, rx]);

  const balanceAmount = useMemo(() => {
    if (invoice?.balanceAmount != null) return Number(invoice.balanceAmount);
    return rx?.paymentStatus === 'PAID' ? 0 : totalAmount;
  }, [invoice, rx, totalAmount]);

  const isPaid =
    Boolean(rx) &&
    ((invoice?.status === 'PAID' && Number(invoice?.balanceAmount ?? 0) === 0) ||
      (rx.paymentStatus === 'PAID' && Number(balanceAmount) === 0));

  const isDispensed =
    rx?.dispenseStatus === 'DISPENSED' || Boolean(dispenseResult?.visitCompleted);

  const hasStockBlocker = useMemo(() => {
    if (!rx || isDispensed) return false;
    return (rx.items || []).some((it) => {
      if (!it.medicineId) return false;
      const rem = Number(it.quantity || 0) - Number(it.dispensedQuantity || 0);
      return rem > 0 && Number(it.availableNonExpired || 0) < rem;
    });
  }, [rx, isDispensed]);

  // 5-Step Progress Computation
  const steps = useMemo(() => {
    const step1Done = Boolean(rx);
    const step2Done = isPaid;
    const step3Done = isPaid;
    const step4Done = isDispensed || rx?.dispenseStatus === 'PARTIALLY_DISPENSED';
    const step5Done = isDispensed || rx?.visitId?.status === 'COMPLETED';
    return [
      { label: '1. Rx Received', done: step1Done, active: false },
      { label: '2. Payment Pending', done: step2Done, active: !isPaid },
      { label: '3. Payment Confirmed', done: step3Done, active: isPaid && !isDispensed },
      { label: '4. Dispensing', done: step4Done, active: isPaid && !isDispensed },
      { label: '5. Visit Completed', done: step5Done, active: isDispensed },
    ];
  }, [rx, isPaid, isDispensed]);

  const handleEnsureInvoice = async () => {
    if (!rx?._id) return;
    setSubmitting(true);
    setError('');
    try {
      await storeService.ensurePrescriptionInvoice(rx._id);
      await loadDetail(rx._id);
      setNotice('Pharmacy invoice generated. Collect payment to unlock dispensing.');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to generate pharmacy invoice.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCollectPayment = async () => {
    if (!invoice?._id) {
      setError('Generate or link the pharmacy invoice before collecting payment.');
      return;
    }
    const allowedMethods = rx?.enabledPaymentMethods || [];
    const normalizedMethod = String(paymentMethod || '').trim().toUpperCase();
    if (!normalizedMethod || (allowedMethods.length > 0 && !allowedMethods.includes(normalizedMethod))) {
      setError('Please select a valid enabled payment method before collecting payment.');
      return;
    }
    if (!(balanceAmount > 0)) {
      setError('Payment amount must be greater than zero.');
      return;
    }
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const payRes = await receptionService.confirmPayment(
        {
          invoiceId: invoice._id,
          amount: balanceAmount,
          paymentMethod: normalizedMethod,
          externalTransactionRef: transactionRef.trim() || undefined,
          notes: `Prescription ${rx?.prescriptionNumber || ''} settlement`,
        },
        makeKey(`rxpay-${rx._id}`)
      );
      if (payRes?.receipt?._id) {
        setReceiptIdOverride(payRes.receipt._id);
      }
      await loadDetail(rx._id);
      setNotice(
        `Payment ${payRes?.payment?.paymentNumber || ''} confirmed cleanly (${Number(balanceAmount).toFixed(2)} ${currency}). Click "PAYMENT CONFIRMED & DISPENSE MEDICINES" to deduct FEFO stock and complete the visit.`
      );
      showTransferSuccess({
        title: 'PAYMENT CONFIRMED SUCCESSFULLY!',
        description: `Prescription payment confirmed (${Number(balanceAmount).toFixed(2)} ${currency}) and unlocked for Pharmacy dispensing.`,
        meta: [
          ...(rx?.prescriptionNumber ? [{ label: 'Rx #', value: rx.prescriptionNumber }] : []),
          ...(payRes?.receipt?.receiptNumber ? [{ label: 'Receipt', value: payRes.receipt.receiptNumber }] : []),
        ],
        dedupeKey: `rx-modal-pay:${payRes?.payment?._id || invoice._id}`,
      });
      if (onSuccess) onSuccess({ action: 'PAID', prescriptionId: rx._id, payRes });
    } catch (err) {
      setError(err.response?.data?.message || 'Payment collection failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDispense = async () => {
    if (!rx?._id) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const res = await storeService.dispensePrescription(
        rx._id,
        { notes: dispenseNotes.trim() || undefined },
        makeKey(`rxdisp-${rx._id}`)
      );
      if (res?.receipt?._id) {
        setReceiptIdOverride(res.receipt._id);
      }
      await loadDetail(rx._id);
      setDispenseResult(res);
      setNotice(
        `Medicines dispensed cleanly via FEFO batches. ${
          res?.visitCompleted ? 'Visit marked COMPLETED and archived to patient history.' : ''
        }`
      );
      showTransferSuccess({
        title: 'MEDICINES DISPENSED SUCCESSFULLY!',
        description: 'Medicines dispensed cleanly via FEFO batches and inventory updated.',
        meta: [
          ...(rx?.prescriptionNumber ? [{ label: 'Rx #', value: rx.prescriptionNumber }] : []),
        ],
        dedupeKey: `rx-modal-dispense:${rx._id}`,
      });
      if (onSuccess) onSuccess({ action: 'DISPENSED', prescriptionId: rx._id, res });
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to dispense medicines.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadReceipt = async (openInTab = false) => {
    const rcpId = receiptIdOverride || rx?.receipt?._id || dispenseResult?.receipt?._id;
    if (!rcpId) return;
    try {
      const blob = await receptionService.downloadReceiptPdf(rcpId);
      const url = URL.createObjectURL(blob);
      if (openInTab) {
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = `${rx?.receipt?.receiptNumber || 'pharmacy-receipt'}.pdf`;
        a.click();
      }
    } catch {
      setError('Failed to download payment receipt PDF.');
    }
  };

  return (
    <GlassModal
      isOpen={isOpen}
      onClose={() => !submitting && onClose?.()}
      size="xl"
      title={rx ? `Prescription Payment & Dispensing — ${rx.prescriptionNumber}` : 'Prescription Details'}
    >
      {loading && !rx ? (
        <ClinicLoadingAnimation
          variant="modal"
          label="Loading prescription details & batch stock"
        />
      ) : !rx ? (
        error ? (
          <GlassNotification type="danger" message={error} />
        ) : null
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
          {/* 5-Stage Live Stepper */}
          <div className="rx-stepper" aria-label="Prescription Dispensing Workflow">
            {steps.map((st) => (
              <div
                key={st.label}
                className={`rx-stepper__step ${
                  st.done
                    ? 'rx-stepper__step--done'
                    : st.active
                    ? 'rx-stepper__step--active'
                    : ''
                }`}
              >
                {st.done ? <CheckCircle2 size={14} /> : <Clock size={14} />}
                <span>{st.label}</span>
              </div>
            ))}
          </div>

          {error && (
            <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />
          )}
          {notice && (
            <GlassNotification type="success" message={notice} onDismiss={() => setNotice('')} />
          )}

          {/* Patient, Doctor & Status Header */}
          <GlassCard style={{ padding: '0.85rem 1rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: '0.6rem', fontSize: '0.82rem' }}>
              <div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Patient</div>
                <strong>{rx.patientId?.fullName || '—'}</strong>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                  <code>{rx.patientId?.patientCode || '—'}</code> · {rx.patientId?.sex || '—'} ·{' '}
                  {rx.patientId?.ageYears != null ? `${rx.patientId.ageYears}y` : ''}
                </div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Visit &amp; Prescribing Doctor</div>
                <strong>{rx.visitId?.visitNumber || '—'}</strong>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                  Dr. {rx.doctorId?.displayName || rx.doctorId?.username || rx.prescribingDoctorName || 'OPD'}
                </div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Prescription Issued</div>
                <strong>{rx.prescriptionNumber}</strong>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                  {new Date(rx.issuedAt || rx.createdAt).toLocaleString()}
                </div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Payment &amp; Dispense Status</div>
                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                  <span
                    className="glass-sidebar__badge"
                    style={
                      isPaid
                        ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
                        : { background: 'rgba(245, 158, 11, 0.16)', color: 'var(--status-warning)' }
                    }
                  >
                    {isPaid ? 'PAID' : invoice?.status || rx.paymentStatus || 'UNPAID'}
                  </span>
                  <span
                    className="glass-sidebar__badge"
                    style={
                      isDispensed
                        ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
                        : { background: 'rgba(6, 182, 212, 0.16)', color: 'var(--accent-primary)' }
                    }
                  >
                    {isDispensed ? 'DISPENSED' : rx.dispenseStatus}
                  </span>
                </div>
              </div>
            </div>
            {rx.clinicalNotes && (
              <div style={{ marginTop: '0.55rem', paddingTop: '0.5rem', borderTop: '1px solid var(--glass-border)', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                <strong>OPD Clinical Notes:</strong> {rx.clinicalNotes}
              </div>
            )}
          </GlassCard>

          {/* Desktop Medicine Breakdown Table */}
          <div className="rx-desktop-table-wrap glass-table-wrap">
            <table className="glass-table">
              <thead>
                <tr>
                  <th>Medicine &amp; Regimen</th>
                  <th>Verified Stock &amp; FEFO Batch</th>
                  <th>Unit Price</th>
                  <th>Qty</th>
                  <th>Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {(rx.items || []).map((it) => {
                  const unitPrice = Number(it.unitPrice ?? it.unitPriceSnapshot ?? it.medicineId?.sellingPrice ?? 0);
                  const lineTotal = Number(it.lineTotal ?? unitPrice * Number(it.quantity || 0));
                  const earliest = it.fefoBatches?.[0];
                  const lowAvail = it.medicineId && Number(it.availableNonExpired || 0) < Number(it.quantity || 0) - Number(it.dispensedQuantity || 0);
                  return (
                    <tr key={it._id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>
                          <Pill size={13} style={{ display: 'inline', marginRight: 5, color: 'var(--accent-primary)' }} />
                          {it.medicineName} {it.strength || ''}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          {it.dosage} · {it.route || 'ORAL'} · {it.frequency} · {it.durationDays} day(s)
                          {it.instructions ? ` · ${it.instructions}` : ''}
                        </div>
                      </td>
                      <td>
                        {it.medicineId ? (
                          <div>
                            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: lowAvail && !isDispensed ? 'var(--status-danger)' : 'var(--status-success)' }}>
                              {isDispensed
                                ? `Dispensed ${it.dispensedQuantity || it.quantity}/${it.quantity}`
                                : `${it.availableNonExpired ?? 0} verified units available`}
                            </div>
                            {isDispensed && it.dispensedBatches?.length > 0 ? (
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                Batches: {it.dispensedBatches.map((b) => `${b.batchNumber} (${b.quantity})`).join(', ')}
                              </div>
                            ) : earliest ? (
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                FEFO Batch: <code>{earliest.batchNumber}</code> (Exp {formatCalendarDate(earliest.expiryDate)})
                              </div>
                            ) : it.dispensedBatches?.length > 0 ? (
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                Batches: {it.dispensedBatches.map((b) => `${b.batchNumber} (${b.quantity})`).join(', ')}
                              </div>
                            ) : (
                              <div style={{ fontSize: '0.72rem', color: 'var(--status-danger)' }}>
                                {it.expiredQuantity > 0 ? 'Expired batch only' : 'No verified batch'}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="glass-sidebar__badge">External / Uncataloged</span>
                        )}
                      </td>
                      <td className="tabular-nums">{unitPrice.toFixed(2)} {currency}</td>
                      <td className="tabular-nums"><strong>{it.quantity}</strong></td>
                      <td className="tabular-nums"><strong>{lineTotal.toFixed(2)} {currency}</strong></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Responsive Medicine Cards */}
          <div className="rx-mobile-cards-wrap">
            {(rx.items || []).map((it) => {
              const unitPrice = Number(it.unitPrice ?? it.unitPriceSnapshot ?? it.medicineId?.sellingPrice ?? 0);
              const lineTotal = Number(it.lineTotal ?? unitPrice * Number(it.quantity || 0));
              const earliest = it.fefoBatches?.[0];
              return (
                <GlassCard key={`mob-${it._id}`} style={{ padding: '0.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <strong>{it.medicineName} {it.strength || ''}</strong>
                    <strong className="tabular-nums">{lineTotal.toFixed(2)} {currency}</strong>
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                    {it.dosage} · {it.route} · {it.frequency} · {it.durationDays}d · Qty: {it.quantity} × {unitPrice.toFixed(2)}
                  </div>
                  {earliest && (
                    <div style={{ fontSize: '0.72rem', color: 'var(--status-success)', marginTop: '0.25rem' }}>
                      Avail: {it.availableNonExpired} · FEFO {earliest.batchNumber} (Exp {formatCalendarDate(earliest.expiryDate)})
                    </div>
                  )}
                </GlassCard>
              );
            })}
          </div>

          {/* Financial Total Bar */}
          <div
            className="glass-surface"
            style={{
              padding: '0.75rem 1rem',
              borderRadius: '12px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.6rem',
            }}
          >
            <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              {invoice ? (
                <>
                  Invoice: <code>{invoice.invoiceNumber}</code> · Balance Due:{' '}
                  <strong>{Number(balanceAmount).toFixed(2)} {currency}</strong>
                </>
              ) : (
                'Pharmacy invoice not yet linked.'
              )}
            </div>
            <div style={{ fontSize: '1.1rem', fontWeight: 900 }} className="tabular-nums">
              Total Amount: <span style={{ color: 'var(--accent-primary)' }}>{totalAmount.toFixed(2)} {currency}</span>
            </div>
          </div>

          {/* Action Section: Payment Gate -> One-Click Dispensing -> Receipt */}
          {!isDispensed && !isPaid && (
            <GlassCard style={{ padding: '0.9rem 1rem', borderColor: 'rgba(245, 158, 11, 0.42)' }}>
              {!invoice ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.86rem', color: 'var(--status-warning)' }}>
                    <Lock size={16} />
                    <span>No invoice attached yet. Generate the pharmacy invoice before collecting payment.</span>
                  </div>
                  <GlassButton type="button" loading={submitting} onClick={handleEnsureInvoice}>
                    Generate Pharmacy Invoice
                  </GlassButton>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <TransferReasonHighlight
                    reason={`Medicine prescription awaiting payment & dispensing (${rx.prescriptionNumber || ''})`}
                    workflowStatus="PENDING_PAYMENT"
                    fromDepartment="OPD"
                    toDepartment="RECEPTION"
                    paymentAmount={balanceAmount}
                    currency={currency}
                    invoice={invoice}
                    showLockedHint
                    compact
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 800, fontSize: '0.92rem', color: 'var(--status-warning)' }}>
                    <CreditCard size={16} />
                    <span>Step A — Collect Exact Locked Payment Before Dispensing</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.7rem' }}>
                    <GlassSelect
                      label="Payment Method"
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      options={(rx.enabledPaymentMethods || ['CASH']).map((m) => ({ value: m, label: m }))}
                    />
                    <GlassInput
                      label="Reference / Slip # (Optional)"
                      placeholder="Telebirr / Bank ref..."
                      value={transactionRef}
                      onChange={(e) => setTransactionRef(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <GlassButton type="button" variant="ghost" onClick={onClose} disabled={submitting}>
                      Cancel
                    </GlassButton>
                    <GlassButton
                      type="button"
                      loading={submitting}
                      disabled={!paymentMethod || !(balanceAmount > 0)}
                      leftIcon={<CheckCircle2 size={15} />}
                      onClick={handleCollectPayment}
                    >
                      Collect &amp; Confirm Payment ({balanceAmount.toFixed(2)} {currency})
                    </GlassButton>
                  </div>
                </div>
              )}
            </GlassCard>
          )}

          {!isDispensed && isPaid && (
            <GlassCard style={{ padding: '0.95rem 1rem', borderColor: 'rgba(16, 185, 129, 0.48)' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 800, color: 'var(--status-success)', fontSize: '0.92rem' }}>
                    <ShieldCheck size={17} />
                    <span>Payment Confirmed — Ready for Atomic FEFO Dispensing</span>
                  </div>
                  {(receiptIdOverride || rx?.receipt?._id) && (
                    <GlassButton
                      type="button"
                      size="sm"
                      variant="secondary"
                      leftIcon={<Receipt size={13} />}
                      onClick={() => handleDownloadReceipt(true)}
                    >
                      View Receipt
                    </GlassButton>
                  )}
                </div>

                {hasStockBlocker && (
                  <GlassNotification
                    type="danger"
                    icon={AlertTriangle}
                    message="Insufficient verified non-expired stock for one or more prescribed items. Dispensing will be blocked until Admin verifies or replenishes stock."
                  />
                )}

                <GlassInput
                  label="Dispensing Note (Optional)"
                  placeholder="Counseling or batch note..."
                  value={dispenseNotes}
                  onChange={(e) => setDispenseNotes(e.target.value)}
                />

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <GlassButton type="button" variant="ghost" onClick={onClose} disabled={submitting}>
                    Close
                  </GlassButton>
                  <GlassButton
                    type="button"
                    className="rx-dispense-cta"
                    loading={submitting}
                    disabled={hasStockBlocker}
                    leftIcon={<Pill size={16} />}
                    onClick={handleDispense}
                  >
                    PAYMENT CONFIRMED &amp; DISPENSE MEDICINES
                  </GlassButton>
                </div>
              </div>
            </GlassCard>
          )}

          {isDispensed && (
            <GlassCard style={{ padding: '0.95rem 1rem', borderColor: 'rgba(16, 185, 129, 0.55)', background: 'rgba(16, 185, 129, 0.1)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <div style={{ fontWeight: 900, fontSize: '0.96rem', color: 'var(--status-success)', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <CheckCircle2 size={18} />
                    <span>Visit Completed &amp; Medicines Dispensed</span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                    Verified stock batches deducted via FEFO, receipt issued, and patient history permanently updated.
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {(receiptIdOverride || rx?.receipt?._id) && (
                    <>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="secondary"
                        leftIcon={<Printer size={14} />}
                        onClick={() => handleDownloadReceipt(true)}
                      >
                        Print Receipt
                      </GlassButton>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="secondary"
                        leftIcon={<Download size={14} />}
                        onClick={() => handleDownloadReceipt(false)}
                      >
                        Receipt PDF
                      </GlassButton>
                    </>
                  )}
                  <GlassButton type="button" size="sm" onClick={onClose}>
                    Done &amp; Return
                  </GlassButton>
                </div>
              </div>
            </GlassCard>
          )}
        </div>
      )}
    </GlassModal>
  );
}
