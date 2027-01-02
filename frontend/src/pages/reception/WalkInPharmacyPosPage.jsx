import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  ShoppingBag,
  Search,
  Plus,
  Trash2,
  CreditCard,
  Printer,
  Download,
  History,
  UserCheck,
} from 'lucide-react';
import {
  GlassPanel,
  GlassCard,
  GlassInput,
  GlassSelect,
  GlassButton,
  GlassTable,
  GlassModal,
  GlassNotification,
} from '../../components/glass';
import { BetezataLogo } from '../../components/common/BetezataLogo';
import { receptionService } from '../../services/reception.service';
import { storeService } from '../../services/store.service';
import { useSocket } from '../../context/SocketContext';
import { useTransferSuccess } from '../../context/TransferSuccessContext';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

const createPosKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? `pos_${crypto.randomUUID()}`
    : `pos_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

export default function WalkInPharmacyPosPage() {
  const { t } = useTranslation();
  const socketCtx = useSocket();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const hydratedRxRef = useRef('');
  const { showTransferSuccess } = useTransferSuccess();

  const [tab, setTab] = useState(() => (searchParams.get('tab') === 'HISTORY' ? 'HISTORY' : 'NEW_SALE'));

  useEffect(() => {
    const nextTab = searchParams.get('tab');
    if (nextTab === 'HISTORY' || nextTab === 'NEW_SALE') setTab(nextTab);
  }, [searchParams]);
  const [policy, setPolicy] = useState({ currency: 'ETB', enabledPaymentMethods: ['CASH'] });
  const [medicines, setMedicines] = useState([]);
  const [medSearch, setMedSearch] = useState('');

  const [customerType, setCustomerType] = useState('WALK_IN');
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [patientQuery, setPatientQuery] = useState('');
  const [patientResults, setPatientResults] = useState([]);
  const [selectedPatientId, setSelectedPatientId] = useState('');

  const [cart, setCart] = useState([]);
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [externalRef, setExternalRef] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(createPosKey);

  const [salesHistory, setSalesHistory] = useState([]);
  const [historyQuery, setHistoryQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [linkedRx, setLinkedRx] = useState(null);
  const [oosRxMedicines, setOosRxMedicines] = useState([]);
  const [unmatchedRxMedicines, setUnmatchedRxMedicines] = useState([]);
  const [priceChangeConfirmed, setPriceChangeConfirmed] = useState(false);
  const [notifyingOos, setNotifyingOos] = useState(false);
  const linkedRxId = searchParams.get('prescriptionId') || '';

  const loadPosData = useCallback(async () => {
    setLoading(true);
    try {
      const [pol, stockRes, salesRes] = await Promise.all([
        receptionService.getBillingPolicy(),
        receptionService.getStockOverview({ limit: 500 }),
        storeService.listWalkInSales({ q: historyQuery.trim() || undefined, limit: 30 }),
      ]);
      const freshItems = stockRes?.items || [];
      setPolicy(pol);
      setMedicines(freshItems);
      setSalesHistory(salesRes?.sales || []);
      if (Array.isArray(pol.enabledPaymentMethods) && pol.enabledPaymentMethods.length > 0) {
        setPaymentMethod((prev) =>
          pol.enabledPaymentMethods.includes(prev) ? prev : pol.enabledPaymentMethods[0]
        );
      } else {
        setPaymentMethod('');
      }

      if (linkedRxId) {
        const rxDetail = await storeService.getPrescriptionDetail(linkedRxId).catch(() => null);
        if (rxDetail) {
          setLinkedRx(rxDetail);
          if (hydratedRxRef.current !== linkedRxId) {
            hydratedRxRef.current = linkedRxId;
            setPriceChangeConfirmed(false);
            if (rxDetail.patientId?._id) {
              setCustomerType('PATIENT');
              setSelectedPatientId(rxDetail.patientId._id);
              setPatientResults([rxDetail.patientId]);
              setPatientQuery(rxDetail.patientId.fullName || '');
            }

            const statePreselected = Array.isArray(location.state?.preselectedItems)
              ? location.state.preselectedItems
              : [];
            const stateUnmatched = Array.isArray(location.state?.unmatchedManualMedicines)
              ? location.state.unmatchedManualMedicines
              : [];

            const persistedMatched = (Array.isArray(rxDetail.stockCheck?.items) ? rxDetail.stockCheck.items : [])
              .filter((it) => Boolean(it.matchedMedicineId))
              .map((it) => ({
                medicineId: String(it.matchedMedicineId?._id || it.matchedMedicineId),
                medicineName: it.matchedMedicineName || it.medicineName,
                manualEntryName: it.medicineName || '',
                quantity: Math.max(1, Number(it.requestedQty || 1)),
                sellingPriceAtMatch: Number(it.unitPrice || 0),
                source: it.source === 'PHARMACY_SEARCH' ? 'PHARMACY_SEARCH' : 'MANUAL_TEXT_MATCHED',
              }));

            const persistedUnmatched = (Array.isArray(rxDetail.stockCheck?.items) ? rxDetail.stockCheck.items : [])
              .filter((it) => !it.matchedMedicineId && (it.medicineName || '').trim())
              .map((it) => ({
                medicineName: it.medicineName.trim(),
                requestedQty: Math.max(1, Number(it.requestedQty || 1)),
                reason: it.note || 'Not yet matched to pharmacy inventory',
              }));

            const doctorSelected = (Array.isArray(rxDetail.selectedMedicines) ? rxDetail.selectedMedicines : []).map(
              (s) => ({
                medicineId: String(s.medicineId?._id || s.medicineId || ''),
                medicineName: s.liveMedicineName || s.medicineName || '',
                manualEntryName: '',
                quantity: Math.max(1, Number(s.requestedQty || 1)),
                sellingPriceAtMatch: Number(s.sellingPriceAtCheck || 0),
                source: 'PHARMACY_SEARCH',
              })
            );

            // Merge candidates: doctor-searched + Reception-matched (router state takes precedence over persisted stockCheck)
            const candidateMap = new Map();
            const addCandidate = (c) => {
              const id = String(c.medicineId || '');
              if (!id) return;
              if (candidateMap.has(id)) {
                const prev = candidateMap.get(id);
                candidateMap.set(id, {
                  ...prev,
                  quantity: Math.max(prev.quantity, Number(c.quantity || 1)),
                });
              } else {
                candidateMap.set(id, {
                  medicineId: id,
                  medicineName: c.medicineName,
                  manualEntryName: c.manualEntryName || '',
                  quantity: Math.max(1, Number(c.quantity || 1)),
                  snapshotPrice: Number(c.sellingPriceAtMatch || 0),
                  source: c.source || 'MANUAL_TEXT_MATCHED',
                });
              }
            };

            doctorSelected.forEach(addCandidate);
            (statePreselected.length > 0 ? statePreselected : persistedMatched).forEach(addCandidate);

            const loadedCart = [];
            const unavailable = [];
            for (const cand of candidateMap.values()) {
              const liveMed = freshItems.find((m) => String(m._id) === cand.medicineId);
              const avail = Number(liveMed?.availableQuantity ?? 0);
              const livePrice = Number(liveMed?.sellingPrice ?? 0);
              if (!liveMed || liveMed.isActive === false || avail < cand.quantity || livePrice <= 0) {
                unavailable.push({
                  medicineId: cand.medicineId,
                  medicineName: cand.medicineName || liveMed?.medicineName || 'Medicine',
                  requestedQty: cand.quantity,
                  availableQty: avail,
                  reason: !liveMed
                    ? 'Product not found in active catalog'
                    : livePrice <= 0
                      ? 'Selling price not configured'
                      : `Insufficient stock (${avail} available, ${cand.quantity} requested)`,
                });
              } else {
                loadedCart.push({
                  medicineId: liveMed._id,
                  name: liveMed.medicineName || `${liveMed.genericName} ${liveMed.strength || ''}`.trim(),
                  unit: liveMed.unit || 'unit',
                  sellingPrice: livePrice,
                  snapshotPrice: cand.snapshotPrice > 0 ? cand.snapshotPrice : livePrice,
                  priceChanged: cand.snapshotPrice > 0 && Number(cand.snapshotPrice.toFixed(2)) !== Number(livePrice.toFixed(2)),
                  maxAvailable: avail,
                  quantity: cand.quantity,
                  source: cand.source,
                  manualEntryName: cand.manualEntryName,
                });
              }
            }

            // Include any manual entries that were neither matched nor already listed in unmatched
            const resolvedManualNames = new Set([
              ...[...candidateMap.values()].map((c) => (c.manualEntryName || c.medicineName || '').toLowerCase()),
              ...unavailable.map((u) => (u.medicineName || '').toLowerCase()),
              ...(stateUnmatched.length > 0 ? stateUnmatched : persistedUnmatched).map((u) => (u.medicineName || '').toLowerCase()),
            ]);
            const extraUnmatched = (Array.isArray(rxDetail.manualEntries) ? rxDetail.manualEntries : [])
              .filter((me) => (me.medicineName || '').trim() && !resolvedManualNames.has(me.medicineName.trim().toLowerCase()))
              .map((me) => ({
                medicineName: me.medicineName.trim(),
                requestedQty: 1,
                reason: 'Manual entry not yet matched to pharmacy inventory',
              }));

            setCart(loadedCart);
            setOosRxMedicines(unavailable);
            setUnmatchedRxMedicines([
              ...(stateUnmatched.length > 0 ? stateUnmatched : persistedUnmatched),
              ...extraUnmatched,
            ]);
          }
        }
      }
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load Pharmacy POS catalog.',
      });
    } finally {
      setLoading(false);
    }
  }, [historyQuery, linkedRxId, location.state]);

  useEffect(() => {
    loadPosData();
  }, [loadPosData]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadPosData();
    socket.on('stock:updated', refresh);
    return () => socket.off('stock:updated', refresh);
  }, [socketCtx?.socket, loadPosData]);

  const handleSearchPatients = async (term) => {
    setPatientQuery(term);
    try {
      const res = await receptionService.searchPatients({ q: term.trim() || undefined, limit: 15 });
      const list = res.patients || [];
      setPatientResults(list);
      if (list[0]) setSelectedPatientId(list[0]._id);
    } catch {
      // ignore search error
    }
  };

  const addToCart = (med) => {
    const avail = Number(med.availableQuantity || 0);
    if (avail <= 0) return;
    setCart((prev) => {
      const existing = prev.find((c) => c.medicineId === med._id);
      if (existing) {
        return prev.map((c) =>
          c.medicineId === med._id
            ? { ...c, quantity: Math.min(avail, c.quantity + 1) }
            : c
        );
      }
      return [
        ...prev,
        {
          medicineId: med._id,
          name: med.medicineName || `${med.genericName} ${med.strength || ''}`.trim(),
          unit: med.unit || 'UNIT',
          sellingPrice: Number(med.sellingPrice || 0),
          maxAvailable: avail,
          quantity: 1,
        },
      ];
    });
  };

  const updateCartQty = (medId, nextQty) => {
    const parsed = Math.max(1, Math.floor(Number(nextQty) || 1));
    setCart((prev) =>
      prev.map((c) =>
        c.medicineId === medId ? { ...c, quantity: Math.min(c.maxAvailable, parsed) } : c
      )
    );
  };

  const removeFromCart = (medId) => {
    setCart((prev) => prev.filter((c) => c.medicineId !== medId));
  };

  const cartTotal = cart.reduce((s, c) => s + c.sellingPrice * c.quantity, 0);
  const priceChangedItems = cart.filter((c) => Boolean(c.priceChanged));
  const currency = policy.currency || 'ETB';

  const handleCheckout = async (e) => {
    e.preventDefault();
    if (cart.length === 0 || submitting) return;
    if (customerType === 'PATIENT' && !selectedPatientId) {
      setFeedback({ type: 'danger', message: 'Select a registered patient or switch to Walk-in Customer.' });
      return;
    }
    if (priceChangedItems.length > 0 && !priceChangeConfirmed) {
      setFeedback({
        type: 'warning',
        message: 'One or more selling prices changed since selection. Please confirm the updated live price checkbox before completing checkout.',
      });
      return;
    }
    const overStockItem = cart.find((c) => c.quantity > c.maxAvailable || c.maxAvailable <= 0);
    if (overStockItem) {
      setFeedback({
        type: 'danger',
        message: `Insufficient live stock for ${overStockItem.name} (available: ${overStockItem.maxAvailable}, requested: ${overStockItem.quantity}).`,
      });
      return;
    }

    const allowedMethods = policy.enabledPaymentMethods || [];
    const normalizedMethod = String(paymentMethod || '').trim().toUpperCase();
    if (!normalizedMethod || (allowedMethods.length > 0 && !allowedMethods.includes(normalizedMethod))) {
      setFeedback({ type: 'danger', message: 'Please select a valid enabled payment method before submitting payment.' });
      return;
    }
    if (!(cartTotal > 0)) {
      setFeedback({ type: 'danger', message: 'Sale total must be greater than zero. Check medicine prices.' });
      return;
    }

    const expectedUnitPrices = {};
    const matchedItemSources = [];
    for (const c of cart) {
      if (c.snapshotPrice > 0) expectedUnitPrices[c.medicineId] = c.snapshotPrice;
      if (c.source) {
        matchedItemSources.push({
          medicineId: c.medicineId,
          source: c.source,
          manualEntryName: c.manualEntryName || '',
        });
      }
    }

    setSubmitting(true);
    try {
      const res = await storeService.createWalkInSale(
        {
          customerType,
          patientId: customerType === 'PATIENT' ? selectedPatientId : null,
          walkInCustomerName: customerType === 'WALK_IN' ? walkInName.trim() : '',
          walkInCustomerPhone: customerType === 'WALK_IN' ? walkInPhone.trim() : '',
          paymentMethod: normalizedMethod,
          externalTransactionRef: externalRef.trim(),
          notes: notes.trim() || (linkedRx ? `Prescription POS sale (${linkedRx.prescriptionNumber})` : ''),
          prescriptionId: linkedRx?._id || null,
          priceChangeAcknowledged: priceChangedItems.length > 0 ? priceChangeConfirmed : false,
          ...(linkedRx && Object.keys(expectedUnitPrices).length > 0 ? { expectedUnitPrices } : {}),
          ...(linkedRx && matchedItemSources.length > 0 ? { matchedItemSources } : {}),
          items: cart.map((c) => ({ medicineId: c.medicineId, quantity: c.quantity })),
        },
        idempotencyKey
      );
      setReceipt(res.receipt);
      setCart([]);
      setLinkedRx(null);
      setOosRxMedicines([]);
      setUnmatchedRxMedicines([]);
      setPriceChangeConfirmed(false);
      setWalkInName('');
      setWalkInPhone('');
      setExternalRef('');
      setNotes('');
      setIdempotencyKey(createPosKey());
      setFeedback({
        type: 'success',
        message: `Sale completed (${res.invoice.invoiceNumber}). Stock deducted via FEFO & receipt ${res.receipt.receiptNumber} issued.`,
      });
      showTransferSuccess({
        title: 'PAYMENT CONFIRMED SUCCESSFULLY!',
        description: `Pharmacy sale completed (${res.invoice?.invoiceNumber || ''}) and stock deducted via FEFO.`,
        meta: [
          ...(res.receipt?.receiptNumber ? [{ label: 'Receipt', value: res.receipt.receiptNumber }] : []),
          ...(res.invoice?.invoiceNumber ? [{ label: 'Invoice', value: res.invoice.invoiceNumber }] : []),
        ],
        dedupeKey: `pos-sale:${res.invoice?._id || res.receipt?._id}`,
      });
      loadPosData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Walk-in pharmacy sale failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = async (receiptId, receiptNumber) => {
    try {
      const blob = await receptionService.downloadReceiptPdf(receiptId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${receiptNumber || 'walkin-receipt'}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setFeedback({ type: 'danger', message: 'Failed to download receipt PDF.' });
    }
  };

  const needle = medSearch.trim().toLowerCase();
  const filteredMedicines = needle
    ? medicines.filter((m) =>
        `${m.medicineName || ''} ${m.genericName || ''} ${m.brandName || ''} ${m.strength || ''} ${m.category || ''} ${m.sku || ''}`
          .toLowerCase()
          .includes(needle)
      )
    : medicines;

  const snap = receipt?.snapshotData;

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.RECEPTIONIST'), 'Pharmacy POS / Walk-In Sales']}
        title="Pharmacy POS / Walk-In Sales"
        description="Direct over-the-counter medicine sales for walk-in customers or existing patients with FEFO stock deduction."
        actions={
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <GlassButton
              size="sm"
              variant={tab === 'NEW_SALE' ? 'primary' : 'secondary'}
              leftIcon={<ShoppingBag size={14} />}
              onClick={() => setTab('NEW_SALE')}
            >
              New Walk-In Sale
            </GlassButton>
            <GlassButton
              size="sm"
              variant={tab === 'HISTORY' ? 'primary' : 'secondary'}
              leftIcon={<History size={14} />}
              onClick={() => setTab('HISTORY')}
            >
              Sales History ({salesHistory.length})
            </GlassButton>
          </div>
        }
      />

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      {linkedRx && (
        <GlassPanel style={{ marginBottom: '0.85rem', border: '1.5px solid rgba(56, 189, 248, 0.45)' }} data-testid="pos-linked-rx-banner">
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
            <div>
              <strong style={{ fontSize: '0.94rem' }}>
                Linked Option A Prescription: {linkedRx.prescriptionNumber} — {linkedRx.patientId?.fullName || 'Patient'}
              </strong>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Prescribed by {linkedRx.prescribingDoctorName || linkedRx.doctorId?.displayName || 'OPD Doctor'} · Live stock and selling prices verified below.
              </div>
            </div>
            {oosRxMedicines.length > 0 && (
              <GlassButton
                type="button"
                size="sm"
                variant="danger"
                loading={notifyingOos}
                data-testid="pos-notify-oos-btn"
                onClick={async () => {
                  setNotifyingOos(true);
                  try {
                    const names = oosRxMedicines.map((x) => x.medicineName);
                    await storeService.reportManualPrescriptionOutOfStock(linkedRx._id, {
                      unavailableMedicines: names,
                    });
                    setFeedback({
                      type: 'warning',
                      message: `OPD doctor notified: Out of stock (${names.join(', ')}).`,
                    });
                  } catch (err) {
                    setFeedback({
                      type: 'danger',
                      message: err.response?.data?.message || 'Failed to notify OPD doctor.',
                    });
                  } finally {
                    setNotifyingOos(false);
                  }
                }}
              >
                Notify OPD Doctor – Out of Stock
              </GlassButton>
            )}
          </div>
          {oosRxMedicines.length > 0 && (
            <div style={{ marginTop: '0.55rem', padding: '0.5rem 0.7rem', borderRadius: '0.5rem', background: 'rgba(239, 68, 68, 0.14)', color: '#fca5a5', fontSize: '0.8rem' }}>
              <strong>Unavailable / Insufficient Live Stock:</strong>{' '}
              {oosRxMedicines.map((m) => `${m.medicineName} (needed ${m.requestedQty}, available ${m.availableQty})`).join(', ')}
            </div>
          )}
          {unmatchedRxMedicines.length > 0 && (
            <div
              data-testid="pos-unmatched-warning"
              style={{ marginTop: '0.55rem', padding: '0.5rem 0.7rem', borderRadius: '0.5rem', background: 'rgba(245, 158, 11, 0.14)', color: '#fde68a', fontSize: '0.8rem' }}
            >
              <strong>Unmatched Manual Medicine(s) — Review Needed:</strong>{' '}
              {unmatchedRxMedicines.map((m) => `${m.medicineName}${m.reason ? ` (${m.reason})` : ''}`).join(', ')}
            </div>
          )}
          {linkedRx.manualText && (
            <pre style={{ margin: '0.55rem 0 0', padding: '0.6rem 0.75rem', borderRadius: '0.5rem', background: 'rgba(15, 23, 42, 0.45)', whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: '0.8rem', lineHeight: 1.55 }}>
              {linkedRx.manualText}
            </pre>
          )}
        </GlassPanel>
      )}

      {tab === 'NEW_SALE' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: '0.72rem', alignItems: 'start' }}>
          {/* Left: Verified Medicine Catalog Search */}
          <GlassPanel>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h3 style={{ fontSize: '1.02rem', fontWeight: 800 }}>Verified Pharmacy Medicines</h3>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Only verified non-expired stock is sellable
              </span>
            </div>
            <div style={{ marginBottom: '0.55rem' }}>
              <GlassInput
                placeholder="Search medicine name, generic, brand, strength, category..."
                value={medSearch}
                onChange={(e) => setMedSearch(e.target.value)}
                leftIcon={<Search size={15} />}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', maxHeight: '520px', overflowY: 'auto' }}>
              {loading ? (
                <ClinicLoadingAnimation
                  variant="inline"
                  label="Loading pharmacy catalog"
                />
              ) : filteredMedicines.length === 0 ? (
                <p style={{ color: 'var(--text-muted)' }}>No catalog medicines match your search.</p>
              ) : (
                filteredMedicines.map((m) => {
                  const avail = Number(m.availableQuantity || 0);
                  const canSell = avail > 0 && m.isActive !== false;
                  const title = m.medicineName || `${m.genericName} ${m.strength || ''}`.trim();
                  return (
                    <div
                      key={m._id}
                      className="glass-surface"
                      style={{
                        padding: '0.65rem 0.8rem',
                        borderRadius: '0.65rem',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.6rem',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                          {title}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {m.category} · {m.dosageForm} ·{' '}
                          <strong>{Number(m.sellingPrice || 0).toFixed(2)} {currency}</strong>
                        </div>
                        <div style={{ fontSize: '0.74rem', color: canSell ? 'var(--status-success)' : 'var(--status-warning)', fontWeight: 700 }}>
                          {canSell
                            ? `Verified Stock: ${avail} ${m.unit}`
                            : m.unverifiedQuantity > 0
                            ? 'UNVERIFIED STOCK (Blocked)'
                            : m.expiredQuantity > 0
                            ? 'EXPIRED STOCK (Blocked)'
                            : 'OUT OF STOCK'}
                        </div>
                      </div>
                      <GlassButton
                        size="sm"
                        disabled={!canSell}
                        leftIcon={<Plus size={14} />}
                        onClick={() => addToCart(m)}
                      >
                        Add
                      </GlassButton>
                    </div>
                  );
                })
              )}
            </div>
          </GlassPanel>

          {/* Right: Customer & POS Checkout Cart */}
          <GlassPanel elevated>
            <h3 style={{ fontSize: '1.02rem', fontWeight: 800, marginBottom: '0.75rem' }}>
              POS Cart &amp; Payment Checkout
            </h3>
            <form onSubmit={handleCheckout} className="bmc-form">
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <GlassButton
                  type="button"
                  size="sm"
                  variant={customerType === 'WALK_IN' ? 'primary' : 'secondary'}
                  onClick={() => setCustomerType('WALK_IN')}
                >
                  Walk-in Customer
                </GlassButton>
                <GlassButton
                  type="button"
                  size="sm"
                  variant={customerType === 'PATIENT' ? 'primary' : 'secondary'}
                  leftIcon={<UserCheck size={14} />}
                  onClick={() => {
                    setCustomerType('PATIENT');
                    if (patientResults.length === 0) handleSearchPatients('');
                  }}
                >
                  Existing Registered Patient
                </GlassButton>
              </div>

              {customerType === 'WALK_IN' ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '0.65rem' }}>
                  <GlassInput
                    label="Customer Name (Optional)"
                    placeholder="Walk-in Customer"
                    value={walkInName}
                    onChange={(e) => setWalkInName(e.target.value)}
                  />
                  <GlassInput
                    label="Phone Number (Optional)"
                    placeholder="e.g. +251..."
                    value={walkInPhone}
                    onChange={(e) => setWalkInPhone(e.target.value)}
                  />
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                  <GlassInput
                    label="Search Registered Patient"
                    placeholder="Card ID (BMC-...), Name, or Phone"
                    value={patientQuery}
                    onChange={(e) => handleSearchPatients(e.target.value)}
                  />
                  <GlassSelect
                    label="Select Patient *"
                    value={selectedPatientId}
                    onChange={(e) => setSelectedPatientId(e.target.value)}
                    options={patientResults.map((p) => ({
                      value: p._id,
                      label: `${p.fullName} (${p.patientCode})`,
                    }))}
                  />
                </div>
              )}

              <div className="glass-surface" style={{ padding: '0.75rem', borderRadius: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                  Selected Medicines ({cart.length})
                </div>
                {cart.length === 0 ? (
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0 }}>
                    Select verified medicines from the left catalog to add them to this sale.
                  </p>
                ) : (
                  cart.map((item) => (
                    <div
                      key={item.medicineId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.5rem',
                        flexWrap: 'wrap',
                        paddingBottom: '0.45rem',
                        borderBottom: '1px solid var(--glass-border)',
                      }}
                    >
                      <div style={{ flex: '1 1 150px', minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.86rem', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <span>{item.name}</span>
                          {item.source === 'PHARMACY_SEARCH' && (
                            <span style={{ fontSize: '0.66rem', padding: '0.1rem 0.35rem', borderRadius: '0.35rem', background: 'rgba(16,185,129,0.16)', color: '#34d399', fontWeight: 700 }}>
                              Doctor Search
                            </span>
                          )}
                          {item.source === 'MANUAL_TEXT_MATCHED' && (
                            <span style={{ fontSize: '0.66rem', padding: '0.1rem 0.35rem', borderRadius: '0.35rem', background: 'rgba(56,189,248,0.16)', color: '#7dd3fc', fontWeight: 700 }}>
                              Manual Match
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {item.sellingPrice.toFixed(2)} {currency} / {item.unit} (Max {item.maxAvailable})
                          {item.priceChanged && (
                            <span style={{ color: '#fbbf24', fontWeight: 700, marginLeft: '0.35rem' }}>
                              Updated from {Number(item.snapshotPrice).toFixed(2)} {currency}
                            </span>
                          )}
                        </div>
                      </div>
                      <input
                        type="number"
                        min="1"
                        max={item.maxAvailable}
                        aria-label={`Quantity for ${item.name}`}
                        className="glass-input"
                        style={{ width: '74px', textAlign: 'center', padding: '0.35rem' }}
                        value={item.quantity}
                        onChange={(e) => updateCartQty(item.medicineId, e.target.value)}
                      />
                      <div style={{ fontWeight: 800, minWidth: '88px', textAlign: 'right' }}>
                        {(item.sellingPrice * item.quantity).toFixed(2)} {currency}
                      </div>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="danger"
                        aria-label={`Remove ${item.name}`}
                        onClick={() => removeFromCart(item.medicineId)}
                      >
                        <Trash2 size={14} />
                      </GlassButton>
                    </div>
                  ))
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.35rem', fontSize: '1.05rem', fontWeight: 800 }}>
                  <span>Total Payable</span>
                  <span style={{ color: 'var(--status-success)' }}>
                    {cartTotal.toFixed(2)} {currency}
                  </span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '0.65rem' }}>
                <GlassSelect
                  label="Payment Method *"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  options={(policy.enabledPaymentMethods || ['CASH']).map((m) => ({ value: m, label: m }))}
                />
                <GlassInput
                  label="Reference / Tx ID"
                  value={externalRef}
                  onChange={(e) => setExternalRef(e.target.value)}
                />
              </div>

              <GlassInput
                label="Sale Notes (Optional)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />

              {priceChangedItems.length > 0 && (
                <label
                  data-testid="pos-price-change-confirm"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    fontSize: '0.8rem',
                    padding: '0.5rem 0.65rem',
                    borderRadius: '0.5rem',
                    background: 'rgba(245, 158, 11, 0.14)',
                    border: '1px solid rgba(245, 158, 11, 0.45)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={priceChangeConfirmed}
                    onChange={(e) => setPriceChangeConfirmed(e.target.checked)}
                  />
                  <span>
                    Live selling price changed for {priceChangedItems.map((i) => i.name).join(', ')}. I confirm the updated price with the patient.
                  </span>
                </label>
              )}

              <GlassButton
                type="submit"
                disabled={
                  cart.length === 0 ||
                  submitting ||
                  !paymentMethod ||
                  !(cartTotal > 0) ||
                  (priceChangedItems.length > 0 && !priceChangeConfirmed)
                }
                loading={submitting}
                leftIcon={<CreditCard size={16} />}
              >
                Collect {cartTotal.toFixed(2)} {currency} &amp; Print Receipt
              </GlassButton>
            </form>
          </GlassPanel>
        </div>
      ) : (
        <GlassPanel>
          <div style={{ marginBottom: '0.9rem' }}>
            <GlassInput
              placeholder="Search invoice #, walk-in customer name, phone, or patient ID..."
              value={historyQuery}
              onChange={(e) => setHistoryQuery(e.target.value)}
              leftIcon={<Search size={15} />}
            />
          </div>
          <GlassTable
            columns={[
              { key: 'invoiceNumber', header: 'Invoice #', render: (r) => <code>{r.invoiceNumber}</code> },
              {
                key: 'customer',
                header: 'Customer',
                render: (r) =>
                  r.patientId
                    ? `${r.patientId.fullName} (${r.patientId.patientCode})`
                    : `${r.walkInCustomerName || 'Walk-in Customer'}${r.walkInCustomerPhone ? ` · ${r.walkInCustomerPhone}` : ''}`,
              },
              {
                key: 'items',
                header: 'Medicines Sold',
                render: (r) =>
                  (r.items || []).map((it) => `${it.descriptionEn} ×${it.quantity}`).join(', '),
              },
              {
                key: 'totalAmount',
                header: 'Total Paid',
                render: (r) => <strong>{Number(r.totalAmount).toFixed(2)} {currency}</strong>,
              },
              {
                key: 'createdAt',
                header: 'Date',
                render: (r) => new Date(r.createdAt).toLocaleString(),
              },
              {
                key: 'actions',
                header: 'Receipt',
                render: (r) =>
                  r.receipt ? (
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      leftIcon={<Printer size={13} />}
                      onClick={() => setReceipt(r.receipt)}
                    >
                      {r.receipt.receiptNumber}
                    </GlassButton>
                  ) : (
                    '—'
                  ),
              },
            ]}
            rows={salesHistory}
            rowKey="_id"
            emptyMessage="No walk-in pharmacy sales recorded yet."
          />
        </GlassPanel>
      )}

      {/* Printable Official POS Receipt Modal */}
      <GlassModal
        isOpen={Boolean(receipt)}
        onClose={() => setReceipt(null)}
        title={`Official Pharmacy POS Receipt — ${snap?.receiptNumber || ''}`}
      >
        {snap && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <BetezataLogo variant="icon" size="print" alt="Bethzatha Medium Clinic" />
              <div>
                <div style={{ fontWeight: 800, fontSize: '1rem' }}>{snap.clinicNameEn}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  Walk-in Pharmacy POS Receipt · {snap.paymentDate ? new Date(snap.paymentDate).toLocaleString() : ''}
                </div>
              </div>
            </div>

            <div className="glass-surface" style={{ padding: '0.75rem', borderRadius: '0.65rem', fontSize: '0.84rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '0.4rem' }}>
              <div><strong>Receipt #:</strong> {snap.receiptNumber}</div>
              <div><strong>Invoice #:</strong> {snap.invoiceNumber}</div>
              <div><strong>Customer:</strong> {snap.patientName}</div>
              <div><strong>Ref / ID:</strong> {snap.patientCode}</div>
              <div><strong>Method:</strong> {snap.paymentMethod}</div>
              <div><strong>Cashier:</strong> {snap.cashierName}</div>
            </div>

            <GlassTable
              columns={[
                { key: 'descriptionEn', header: 'Medicine' },
                { key: 'quantity', header: 'Qty' },
                { key: 'unitPrice', header: 'Price', render: (i) => `${Number(i.unitPrice).toFixed(2)}` },
                { key: 'lineTotal', header: 'Total', render: (i) => `${Number(i.lineTotal).toFixed(2)} ${snap.currency}` },
              ]}
              rows={snap.items || []}
              rowKey={(i, idx) => `${i.descriptionEn}-${idx}`}
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '1rem' }}>
              <span>Total Paid</span>
              <span style={{ color: 'var(--status-success)' }}>
                {Number(snap.totalAmount).toFixed(2)} {snap.currency}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.55rem' }}>
              <GlassButton variant="secondary" leftIcon={<Printer size={14} />} onClick={() => window.print()}>
                Print
              </GlassButton>
              <GlassButton
                leftIcon={<Download size={14} />}
                onClick={() => handleDownloadPdf(receipt._id, snap.receiptNumber)}
              >
                Download PDF
              </GlassButton>
            </div>
          </div>
        )}
      </GlassModal>
    </PageContent>
  );
}
