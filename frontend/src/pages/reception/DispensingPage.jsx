import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, Pill, ShieldCheck, Receipt, Lock, FilePlus2, Plus, Trash2, AlertCircle } from 'lucide-react';
import {
  GlassPanel,
  GlassCard,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassNotification,
} from '../../components/glass';
import { storeService } from '../../services/store.service';
import { receptionService } from '../../services/reception.service';
import PrescriptionDispenseModal from '../../components/reception/PrescriptionDispenseModal';
import ManualPrescriptionPreviewModal from '../../components/reception/ManualPrescriptionPreviewModal';
import { formatCalendarDate } from '../../utils/visitStatus';
import { useSocket } from '../../context/SocketContext';
import { useTransferSuccess } from '../../context/TransferSuccessContext';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

const emptyManualItem = () => ({
  mode: 'CATALOG', // 'CATALOG' | 'UNAVAILABLE'
  search: '',
  medicineId: '',
  medicineName: '',
  strength: '',
  dosage: '',
  frequency: '',
  durationDays: '5',
  quantity: '1',
  route: 'ORAL',
  instructions: '',
  unavailableNote: '',
});

export default function DispensingPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const socketCtx = useSocket();
  const [searchParams] = useSearchParams();
  const { showTransferSuccess } = useTransferSuccess();

  const [modeTab, setModeTab] = useState('QUEUE'); // 'QUEUE' | 'MANUAL'
  const [prescriptions, setPrescriptions] = useState([]);
  const [selectedRx, setSelectedRx] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [modalRxId, setModalRxId] = useState('');
  const [manualModalRxId, setManualModalRxId] = useState('');

  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [dispenseStatus, setDispenseStatus] = useState(() => searchParams.get('dispenseStatus') || 'ALL');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState(() => searchParams.get('paymentStatus') || 'ALL');
  const [sourceTypeFilter, setSourceTypeFilter] = useState(() => searchParams.get('sourceType') || 'ALL');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    const nextDispense = searchParams.get('dispenseStatus');
    const nextPay = searchParams.get('paymentStatus');
    const nextSource = searchParams.get('sourceType');
    const nextQ = searchParams.get('q');
    if (nextDispense) setDispenseStatus(nextDispense);
    if (nextPay) setPaymentStatusFilter(nextPay);
    if (nextSource) setSourceTypeFilter(nextSource);
    if (nextQ !== null) setQ(nextQ);
  }, [searchParams]);

  // Manual / Handwritten Rx state
  const [patientSearch, setPatientSearch] = useState('');
  const [patientHits, setPatientHits] = useState([]);
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [patientVisits, setPatientVisits] = useState([]);
  const [selectedVisitId, setSelectedVisitId] = useState('');
  const [prescribingDoctorName, setPrescribingDoctorName] = useState('');
  const [manualDate, setManualDate] = useState(new Date().toISOString().slice(0, 10));
  const [manualNotes, setManualNotes] = useState('');
  const [catalogMedicines, setCatalogMedicines] = useState([]);
  const [manualItems, setManualItems] = useState([emptyManualItem()]);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const [res, stockData] = await Promise.all([
        storeService.listDispensingQueue({
          q: q.trim() || undefined,
          dispenseStatus,
          paymentStatus: paymentStatusFilter,
          sourceType: sourceTypeFilter,
          limit: 40,
        }),
        receptionService.getStockOverview({ limit: 500 }).catch(() => ({ items: [] })),
      ]);
      const list = res.data?.prescriptions || [];
      setPrescriptions(list);
      setCatalogMedicines(stockData.items || []);

      const deepRxId = searchParams.get('prescriptionId');
      const targetId = selectedRx?._id || deepRxId;
      if (targetId) {
        const refreshed = await storeService.getPrescriptionDetail(targetId).catch(() => null);
        if (refreshed) {
          setSelectedRx(refreshed);
          if (deepRxId && String(refreshed._id) === String(deepRxId)) {
            if (refreshed.prescriptionMethod === 'MANUAL_DIGITAL' && !refreshed.invoiceId) {
              setManualModalRxId(refreshed._id);
              setModalRxId('');
            } else {
              setModalRxId(refreshed._id);
              setManualModalRxId('');
            }
          }
        }
      }
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to load prescriptions.' });
    } finally {
      setLoading(false);
    }
  }, [q, dispenseStatus, paymentStatusFilter, sourceTypeFilter, selectedRx?._id, searchParams]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadQueue();
    socket.on('stock:updated', refresh);
    socket.on('payment:confirmed', refresh);
    socket.on('pharmacy:prescription_created', refresh);
    socket.on('pharmacy:prescription_dispensed', refresh);
    socket.on('pharmacy:prescription_oos', refresh);
    return () => {
      socket.off('stock:updated', refresh);
      socket.off('payment:confirmed', refresh);
      socket.off('pharmacy:prescription_created', refresh);
      socket.off('pharmacy:prescription_dispensed', refresh);
      socket.off('pharmacy:prescription_oos', refresh);
    };
  }, [socketCtx?.socket, loadQueue]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const selectPrescription = async (rx) => {
    try {
      const detail = await storeService.getPrescriptionDetail(rx._id);
      setSelectedRx(detail);
      setModeTab('QUEUE');
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to open prescription.' });
    }
  };

  const handleEnsureInvoice = async () => {
    if (!selectedRx) return;
    setSubmitting(true);
    try {
      const data = await storeService.ensurePrescriptionInvoice(selectedRx._id);
      setFeedback({
        type: 'success',
        message: `Invoice ${data.invoice.invoiceNumber} (${data.invoice.totalAmount} ETB) ready for Cashier.`,
      });
      await selectPrescription(selectedRx);
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Could not generate invoice.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDispense = async () => {
    if (!selectedRx) return;
    setSubmitting(true);
    try {
      const data = await storeService.dispensePrescription(selectedRx._id, { notes });
      const batchText = (data.dispensedBatches || [])
        .map((b) => `${b.medicineName} [Batch ${b.batchNumber}: ${b.quantity}]`)
        .join(', ');
      setFeedback({
        type: 'success',
        message: `Dispensed successfully (${batchText}).`,
      });
      showTransferSuccess({
        title: 'MEDICINES DISPENSED SUCCESSFULLY!',
        description: 'Prescription dispensed via FEFO stock and pharmacy inventory updated.',
        meta: [
          ...(selectedRx.prescriptionNumber
            ? [{ label: 'Rx #', value: selectedRx.prescriptionNumber }]
            : []),
        ],
        dedupeKey: `dispense:${selectedRx._id}`,
      });
      setNotes('');
      await loadQueue();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Dispensing blocked.' });
    } finally {
      setSubmitting(false);
    }
  };

  // Manual prescription helpers
  const handleSearchPatient = async (term) => {
    setPatientSearch(term);
    if (term.trim().length < 2) {
      setPatientHits([]);
      return;
    }
    try {
      const res = await receptionService.searchPatients({ q: term.trim(), limit: 8 });
      setPatientHits(res.patients || []);
    } catch {
      setPatientHits([]);
    }
  };

  const handlePickPatient = async (pat) => {
    setSelectedPatient(pat);
    setPatientHits([]);
    setPatientSearch(`${pat.fullName} (${pat.patientCode})`);
    try {
      const prof = await receptionService.getPatientProfile(pat._id);
      const visits = prof.visits || [];
      setPatientVisits(visits);
      setSelectedVisitId(visits[0]?._id || '');
    } catch {
      setPatientVisits([]);
      setSelectedVisitId('');
    }
  };

  const handleSubmitManualPrescription = async (e) => {
    e.preventDefault();
    if (!selectedPatient?._id || !selectedVisitId) {
      setFeedback({ type: 'danger', message: 'Please search and select a patient and visit first.' });
      return;
    }

    const builtItems = [];
    for (const item of manualItems) {
      if (item.mode === 'CATALOG') {
        if (!item.medicineId) {
          setFeedback({
            type: 'danger',
            message: 'Select an exact matching clinic medicine or mark the line as Not Found / Unavailable.',
          });
          return;
        }
        const med = catalogMedicines.find((m) => m._id === item.medicineId);
        const reqQty = Number(item.quantity || 0);
        if (!med || med.availableQuantity < reqQty) {
          setFeedback({
            type: 'danger',
            message: `Insufficient stock for ${med?.genericName || item.medicineName}. Available: ${med?.availableQuantity ?? 0}.`,
          });
          return;
        }
        builtItems.push({
          medicineId: med._id,
          medicineName: med.genericName,
          strength: med.strength || '',
          dosage: item.dosage.trim() || 'As handwritten',
          frequency: item.frequency.trim() || 'As directed',
          durationDays: Number(item.durationDays || 1),
          quantity: reqQty,
          route: item.route,
          instructions: item.instructions.trim(),
          isAvailableInClinic: true,
        });
      } else {
        if (!item.medicineName.trim()) {
          setFeedback({ type: 'danger', message: 'Enter medicine name for unavailable/external item.' });
          return;
        }
        builtItems.push({
          medicineId: null,
          medicineName: item.medicineName.trim(),
          strength: item.strength.trim(),
          dosage: item.dosage.trim() || 'As handwritten',
          frequency: item.frequency.trim() || 'As directed',
          durationDays: Number(item.durationDays || 1),
          quantity: Number(item.quantity || 1),
          route: item.route,
          instructions: item.instructions.trim(),
          isAvailableInClinic: false,
          unavailableNote: item.unavailableNote.trim() || 'Medicine Not Found / Unavailable in clinic stock',
        });
      }
    }

    setSubmitting(true);
    try {
      const created = await storeService.createManualPrescription({
        patientId: selectedPatient._id,
        visitId: selectedVisitId,
        prescribingDoctorName: prescribingDoctorName.trim(),
        manualPrescriptionDate: manualDate,
        clinicalNotes: manualNotes.trim(),
        items: builtItems,
      });
      setFeedback({
        type: 'success',
        message: `Manual prescription ${created.prescription.prescriptionNumber} saved.${
          created.invoice
            ? ` Pharmacy invoice ${created.invoice.invoiceNumber} (${Number(created.invoice.totalAmount).toFixed(2)} ETB) generated for Cashier.`
            : ' No stocked clinic medicines billed.'
        }`,
      });
      showTransferSuccess({
        title: 'PRESCRIPTION SENT TO PHARMACY SUCCESSFULLY!',
        description: `Manual prescription ${created.prescription.prescriptionNumber} submitted to Reception/Pharmacy.`,
        meta: [
          { label: 'Rx #', value: created.prescription.prescriptionNumber },
          ...(created.invoice?.invoiceNumber
            ? [{ label: 'Invoice', value: created.invoice.invoiceNumber }]
            : []),
        ],
        dedupeKey: `manual-rx:${created.prescription._id}`,
      });
      setManualItems([emptyManualItem()]);
      setPrescribingDoctorName('');
      setManualNotes('');
      const detail = await storeService.getPrescriptionDetail(created.prescription._id);
      setSelectedRx(detail);
      setModalRxId(created.prescription._id);
      setModeTab('QUEUE');
      loadQueue();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to save manual prescription.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const rxCols = [
    {
      key: 'prescriptionNumber',
      header: 'Rx # & Source',
      render: (r) => (
        <div>
          <code>{r.prescriptionNumber}</code>
          <div style={{ fontSize: '0.72rem', marginTop: '0.15rem' }}>
            <span className="glass-sidebar__badge">
              {r.sourceType === 'MANUAL' ? 'MANUAL (Handwritten)' : 'DIGITAL (OPD)'}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'patient',
      header: 'Patient & Prescriber',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{r.patientId?.fullName}</div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {r.patientId?.patientCode} · {r.visitId?.visitNumber} ·{' '}
            {r.sourceType === 'MANUAL'
              ? `Rx by ${r.prescribingDoctorName || 'External Doctor'} (Entered by Reception: ${r.enteredBy?.displayName || r.enteredBy?.username || 'Staff'})`
              : `Dr. ${r.doctorId?.displayName || r.doctorId?.username || 'OPD'}`}
          </div>
        </div>
      ),
    },
    {
      key: 'medicines',
      header: 'Medicines',
      render: (r) => {
        const list = r.items || [];
        if (r.prescriptionMethod === 'MANUAL_DIGITAL' && list.length === 0) {
          return (
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.8rem', color: 'var(--accent-primary)' }}>
                Option A — Manual Rx
              </div>
              <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {r.manualText || 'Pending stock check'}
              </div>
            </div>
          );
        }
        return (
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.82rem' }}>
              {list.length} medicine{list.length === 1 ? '' : 's'}
            </div>
            {list.length > 0 && (
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {list.map((it) => `${it.medicineName} ×${it.quantity}`).join(', ')}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'paymentStatus',
      header: 'Payment',
      render: (r) => (
        <span className="glass-sidebar__badge">
          {r.prescriptionMethod === 'MANUAL_DIGITAL' && !r.invoiceId
            ? String(r.workflowStatus || 'STOCK_CHECK_PENDING').replace(/_/g, ' ')
            : r.invoiceId?.status || r.paymentStatus}
        </span>
      ),
    },
    { key: 'dispenseStatus', header: 'Dispense Status', render: (r) => <span className="glass-sidebar__badge">{r.dispenseStatus}</span> },
    {
      key: 'action',
      header: t('common.actions'),
      render: (r) => {
        const needsStockCheck = r.prescriptionMethod === 'MANUAL_DIGITAL' && !r.invoiceId;
        return (
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {needsStockCheck ? (
              <GlassButton size="sm" variant="primary" onClick={() => setManualModalRxId(r._id)}>
                Review &amp; Check Stock
              </GlassButton>
            ) : (
              <GlassButton size="sm" variant="primary" onClick={() => setModalRxId(r._id)}>
                Pay / Dispense
              </GlassButton>
            )}
            <GlassButton
              size="sm"
              variant={selectedRx?._id === r._id ? 'secondary' : 'ghost'}
              onClick={() => (needsStockCheck ? setManualModalRxId(r._id) : selectPrescription(r))}
            >
              {t('users.viewDetails')}
            </GlassButton>
          </div>
        );
      },
    },
  ];

  const isPaid = selectedRx?.invoiceId?.status === 'PAID' && (selectedRx?.invoiceId?.balanceAmount ?? 0) === 0;
  const isDispensed = selectedRx?.dispenseStatus === 'DISPENSED';
  const hasDispensableClinicItems = (selectedRx?.items || []).some((it) => it.medicineId && it.dispensedQuantity < it.quantity);

  const manualTotalEstimate = manualItems.reduce((sum, it) => {
    if (it.mode !== 'CATALOG' || !it.medicineId) return sum;
    const med = catalogMedicines.find((m) => m._id === it.medicineId);
    return sum + Number(med?.sellingPrice || 0) * Number(it.quantity || 0);
  }, 0);

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.RECEPTIONIST'), t('nav.dispensing')]}
        title={t('dispensing.title')}
        description="Verify digital OPD prescriptions and handwritten prescriptions against live pharmacy stock and dispense after payment."
        actions={
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <GlassButton
              size="sm"
              variant={modeTab === 'QUEUE' ? 'primary' : 'secondary'}
              leftIcon={<Pill size={14} />}
              onClick={() => setModeTab('QUEUE')}
            >
              Dispensing Queue
            </GlassButton>
            <GlassButton
              size="sm"
              variant={modeTab === 'MANUAL' ? 'primary' : 'secondary'}
              leftIcon={<FilePlus2 size={14} />}
              onClick={() => setModeTab('MANUAL')}
            >
              Manual Prescription Entry
            </GlassButton>
          </div>
        }
      />

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      {modeTab === 'MANUAL' ? (
        <GlassPanel>
          <div style={{ marginBottom: '0.6rem' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>Manual / Handwritten Prescription Entry</h3>
            <p style={{ fontSize: '0.81rem', color: 'var(--text-secondary)' }}>
              Enter physical prescriptions brought by patients from OPD. Each medicine is matched cleanly against clinic stock without deducting inventory until payment and dispensing succeed.
            </p>
          </div>

          <form onSubmit={handleSubmitManualPrescription} className="bmc-form">
            <div className="bmc-form-grid bmc-form-grid--auto">
              <div>
                <GlassInput
                  label="Search Patient (ID, Name, Phone) *"
                  placeholder="Type BMC-... or full name..."
                  value={patientSearch}
                  onChange={(e) => handleSearchPatient(e.target.value)}
                  leftIcon={<Search size={15} />}
                />
                {patientHits.length > 0 && (
                  <div className="glass-surface" style={{ marginTop: '0.35rem', borderRadius: '0.6rem', padding: '0.35rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    {patientHits.map((p) => (
                      <button
                        key={p._id}
                        type="button"
                        onClick={() => handlePickPatient(p)}
                        style={{
                          textAlign: 'left',
                          padding: '0.45rem 0.65rem',
                          border: 'none',
                          borderRadius: '0.45rem',
                          background: 'transparent',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          fontSize: '0.84rem',
                        }}
                      >
                        <strong>{p.fullName}</strong> · <code>{p.patientCode}</code> · {p.phone}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <GlassSelect
                label="Patient Visit *"
                value={selectedVisitId}
                onChange={(e) => setSelectedVisitId(e.target.value)}
                options={
                  patientVisits.length
                    ? patientVisits.map((v) => ({
                        value: v._id,
                        label: `${v.visitNumber} · Token #${v.tokenNumber || '-'} · ${new Date(v.createdAt).toLocaleDateString()} (${v.status})`,
                      }))
                    : [{ value: '', label: selectedPatient ? 'No visits found for patient' : 'Select patient first' }]
                }
              />

              <GlassInput
                label="Prescribing Doctor Name *"
                placeholder="e.g. Dr. Alemu Tesfaye"
                required
                value={prescribingDoctorName}
                onChange={(e) => setPrescribingDoctorName(e.target.value)}
              />

              <GlassInput
                type="date"
                label="Prescription Date *"
                required
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
              />
            </div>

            {manualItems.map((item, idx) => {
              const needle = item.search.trim().toLowerCase();
              const filteredMeds = needle
                ? catalogMedicines.filter((m) =>
                    `${m.genericName} ${m.brandName || ''} ${m.strength || ''} ${m.dosageForm || ''} ${m.category || ''} ${m.sku || ''}`
                      .toLowerCase()
                      .includes(needle)
                  )
                : catalogMedicines;
              const matchedMed = item.medicineId
                ? catalogMedicines.find((m) => m._id === item.medicineId)
                : null;

              return (
                <div
                  key={idx}
                  className="glass-surface"
                  style={{ padding: '0.9rem', borderRadius: 'var(--radius-md)', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <strong>Medicine Line #{idx + 1}</strong>
                    <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant={item.mode === 'CATALOG' ? 'primary' : 'ghost'}
                        onClick={() =>
                          setManualItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, mode: 'CATALOG' } : x))
                          )
                        }
                      >
                        Match Clinic Stock
                      </GlassButton>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant={item.mode === 'UNAVAILABLE' ? 'danger' : 'ghost'}
                        onClick={() =>
                          setManualItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, mode: 'UNAVAILABLE', medicineId: '' } : x))
                          )
                        }
                      >
                        Not Found / Unavailable
                      </GlassButton>
                      {manualItems.length > 1 && (
                        <GlassButton
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => setManualItems((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 size={14} />
                        </GlassButton>
                      )}
                    </div>
                  </div>

                  {item.mode === 'CATALOG' ? (
                    <>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '0.65rem', alignItems: 'end' }}>
                        <GlassInput
                          label="Search Stock Catalog"
                          placeholder="Name, brand, strength..."
                          value={item.search}
                          onChange={(e) =>
                            setManualItems((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, search: e.target.value } : x))
                            )
                          }
                        />
                        <div className="glass-field">
                          <label className="glass-field__label">Exact Product Match *</label>
                          <select
                            className="glass-select"
                            value={item.medicineId}
                            onChange={(e) => {
                              const med = catalogMedicines.find((m) => m._id === e.target.value);
                              setManualItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx
                                    ? {
                                        ...x,
                                        medicineId: e.target.value,
                                        medicineName: med ? med.genericName : '',
                                        strength: med ? med.strength : '',
                                      }
                                    : x
                                )
                              );
                            }}
                          >
                            <option value="">Select exact medicine formulation...</option>
                            {filteredMeds.map((m) => (
                              <option key={m._id} value={m._id} disabled={m.availableQuantity <= 0}>
                                {m.genericName} {m.strength || ''} · {m.dosageForm} ·{' '}
                                {m.availableQuantity <= 0
                                  ? 'OUT OF STOCK (Unavailable)'
                                  : `Avail: ${m.availableQuantity} ${m.unit} · ${Number(m.sellingPrice).toFixed(2)} ETB${
                                      m.earliestExpiry ? ` · Exp ${new Date(m.earliestExpiry).toLocaleDateString()}` : ''
                                    }`}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {needle && filteredMeds.length === 0 && (
                        <GlassNotification
                          type="warning"
                          title="Medicine Not Found / Not Available"
                          message={`No clinic stock item matched "${item.search}". Switch this row to "Not Found / Unavailable" instead of creating fake inventory.`}
                        />
                      )}

                      {matchedMed && (
                        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', fontSize: '0.8rem' }}>
                          <span className="glass-sidebar__badge">
                            Stock: {matchedMed.availableQuantity} {matchedMed.unit}
                          </span>
                          <span className="glass-sidebar__badge">
                            Unit Price: {Number(matchedMed.sellingPrice).toFixed(2)} ETB
                          </span>
                          <span className="glass-sidebar__badge">
                            Line Total: {(Number(matchedMed.sellingPrice) * Number(item.quantity || 0)).toFixed(2)} ETB
                          </span>
                          {matchedMed.earliestExpiry && (
                            <span className="glass-sidebar__badge">
                              Nearest Batch Exp: {new Date(matchedMed.earliestExpiry).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '0.65rem' }}>
                      <GlassInput
                        label="Medicine Name (Not Available) *"
                        required
                        value={item.medicineName}
                        onChange={(e) =>
                          setManualItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, medicineName: e.target.value } : x))
                          )
                        }
                      />
                      <GlassInput
                        label="Strength"
                        value={item.strength}
                        onChange={(e) =>
                          setManualItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, strength: e.target.value } : x))
                          )
                        }
                      />
                      <GlassInput
                        label="Unavailability Note"
                        placeholder="Out of stock / purchase externally"
                        value={item.unavailableNote}
                        onChange={(e) =>
                          setManualItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, unavailableNote: e.target.value } : x))
                          )
                        }
                      />
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.65rem' }}>
                    <GlassInput
                      type="number"
                      min="1"
                      max={matchedMed ? matchedMed.availableQuantity : 1000}
                      label="Prescribed Qty *"
                      required
                      value={item.quantity}
                      onChange={(e) =>
                        setManualItems((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x))
                        )
                      }
                    />
                    <GlassInput
                      label="Handwritten Dosage"
                      placeholder="e.g. 1 tab"
                      value={item.dosage}
                      onChange={(e) =>
                        setManualItems((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, dosage: e.target.value } : x))
                        )
                      }
                    />
                    <GlassInput
                      label="Frequency"
                      placeholder="e.g. TID"
                      value={item.frequency}
                      onChange={(e) =>
                        setManualItems((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, frequency: e.target.value } : x))
                        )
                      }
                    />
                    <GlassInput
                      label="Handwritten Instructions"
                      value={item.instructions}
                      onChange={(e) =>
                        setManualItems((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, instructions: e.target.value } : x))
                        )
                      }
                    />
                  </div>
                </div>
              );
            })}

            <GlassInput
              label="Reception Notes (Handwritten Prescription Reference)"
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <GlassButton
                type="button"
                size="sm"
                variant="secondary"
                leftIcon={<Plus size={14} />}
                onClick={() => setManualItems((prev) => [...prev, emptyManualItem()])}
              >
                Add Another Medicine Line
              </GlassButton>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
                <strong>Estimated Invoice Total: {manualTotalEstimate.toFixed(2)} ETB</strong>
                <GlassButton type="submit" loading={submitting} leftIcon={<Receipt size={15} />}>
                  Save Manual Prescription &amp; Create Invoice
                </GlassButton>
              </div>
            </div>
          </form>
        </GlassPanel>
      ) : (
        <>
          <GlassPanel>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: '0.6rem', marginBottom: '0.65rem' }}>
              <GlassInput
                placeholder="Search Rx #, patient name, patient ID, or doctor..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
                leftIcon={<Search size={15} />}
              />
              <GlassSelect
                aria-label="Filter prescription source"
                value={sourceTypeFilter}
                onChange={(e) => setSourceTypeFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: 'Source: All' },
                  { value: 'DIGITAL', label: 'Digital OPD Rx' },
                  { value: 'MANUAL', label: 'Manual Handwritten Rx' },
                ]}
              />
              <GlassSelect
                aria-label="Filter payment status"
                value={paymentStatusFilter}
                onChange={(e) => setPaymentStatusFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: 'Payment: All' },
                  { value: 'UNPAID', label: 'UNPAID' },
                  { value: 'PARTIALLY_PAID', label: 'PARTIALLY_PAID' },
                  { value: 'PAID', label: 'PAID' },
                ]}
              />
              <GlassSelect
                aria-label="Filter dispense status"
                value={dispenseStatus}
                onChange={(e) => setDispenseStatus(e.target.value)}
                options={[
                  { value: 'ALL', label: t('common.all') },
                  { value: 'PENDING', label: 'PENDING' },
                  { value: 'PARTIALLY_DISPENSED', label: 'PARTIALLY_DISPENSED' },
                  { value: 'DISPENSED', label: 'DISPENSED' },
                ]}
              />
            </div>
            <GlassTable
              columns={rxCols}
              rows={prescriptions}
              rowKey="_id"
              emptyMessage={loading ? t('common.loading') : 'No prescriptions found.'}
            />
          </GlassPanel>

          {selectedRx && (
            <GlassCard>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.9rem' }}>
                <div>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <h3 style={{ fontSize: '1.1rem', fontWeight: 800 }}>
                      {selectedRx.prescriptionNumber} — {selectedRx.patientId?.fullName} ({selectedRx.patientId?.patientCode})
                    </h3>
                    <span className="glass-sidebar__badge">
                      {selectedRx.sourceType === 'MANUAL' ? 'MANUAL (Entered by Reception)' : 'DIGITAL OPD Rx'}
                    </span>
                  </div>
                  <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                    Prescribing Doctor:{' '}
                    {selectedRx.sourceType === 'MANUAL'
                      ? `${selectedRx.prescribingDoctorName || 'Handwritten'} (Entered by ${
                          selectedRx.enteredBy?.displayName || selectedRx.enteredBy?.username || 'Reception'
                        })`
                      : selectedRx.doctorId?.displayName || selectedRx.doctorId?.username}{' '}
                    · Date: {new Date(selectedRx.manualPrescriptionDate || selectedRx.issuedAt).toLocaleString()} · Invoice:{' '}
                    {selectedRx.invoiceId
                      ? `${selectedRx.invoiceId.invoiceNumber} (${Number(selectedRx.invoiceId.totalAmount || 0).toFixed(2)} ETB)`
                      : 'Not Generated'}
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <GlassButton
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      const blob = await storeService.downloadPrescriptionPdf(selectedRx._id);
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${selectedRx.prescriptionNumber}.pdf`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                  >
                    Download Rx PDF
                  </GlassButton>
                  {!selectedRx.invoiceId && hasDispensableClinicItems && (
                    <GlassButton size="sm" variant="secondary" leftIcon={<Receipt size={15} />} loading={submitting} onClick={handleEnsureInvoice}>
                      {t('dispensing.ensureInvoice')}
                    </GlassButton>
                  )}
                  {selectedRx.invoiceId && !isPaid && (
                    <GlassButton
                      size="sm"
                      leftIcon={<Receipt size={15} />}
                      onClick={() => navigate(`/reception/cashier?invoiceId=${selectedRx.invoiceId._id}`)}
                    >
                      {t('dispensing.openCashier')}
                    </GlassButton>
                  )}
                </div>
              </div>

              <GlassNotification
                type={isDispensed ? 'info' : isPaid ? 'success' : 'danger'}
                title={isDispensed ? 'DISPENSED' : isPaid ? 'PAID' : 'UNPAID'}
                message={
                  isDispensed
                    ? t('dispensing.alreadyDispensed')
                    : isPaid
                    ? t('dispensing.paymentVerified')
                    : t('dispensing.paymentRequired')
                }
              />

              {!isDispensed &&
                (selectedRx.items || []).some(
                  (it) =>
                    it.medicineId &&
                    Number(it.availableNonExpired || 0) < Number(it.quantity || 0) - Number(it.dispensedQuantity || 0)
                ) && (
                  <div style={{ marginTop: '0.65rem' }}>
                    <GlassNotification
                      type="danger"
                      title="Stock Shortage / Changed Before Dispensing"
                      message="Verified clinic stock for one or more lines is below the prescribed quantity. Do not substitute silently — contact the OPD doctor to update the prescription or restock."
                    />
                  </div>
                )}

              {(() => {
                const items = selectedRx.items || [];
                const combinedTotal = items.reduce((sum, item) => {
                  const unitPrice = Number(item.unitPriceSnapshot ?? item.medicineId?.sellingPrice ?? 0);
                  return sum + (item.medicineId ? unitPrice * Number(item.quantity || 0) : 0);
                }, 0);
                const itemizedColumns = [
                  {
                    key: 'medicine',
                    header: 'Medicine',
                    render: (item) => {
                      const unavailableExternal = !item.medicineId;
                      return (
                        <div>
                          <div style={{ fontWeight: 800 }}>
                            <Pill size={14} style={{ display: 'inline', marginRight: '0.35rem' }} />
                            {item.medicineName} {item.strength}
                          </div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                            {item.dosage} · {item.frequency} · {item.durationDays} days · Route: {item.route}
                            {item.instructions ? ` · ${item.instructions}` : ''}
                          </div>
                          {unavailableExternal ? (
                            <div style={{ fontSize: '0.76rem', color: 'var(--status-warning)', marginTop: '0.2rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                              <AlertCircle size={13} />
                              Medicine Not Found / Unavailable in clinic stock ({item.unavailableNote || 'External Pharmacy'})
                            </div>
                          ) : (
                            item.fefoBatches?.length > 0 && (
                              <div style={{ fontSize: '0.75rem', color: 'var(--accent-primary)', marginTop: '0.2rem' }}>
                                FEFO Next Batch: {item.fefoBatches[0].batchNumber} (Exp{' '}
                                {formatCalendarDate(item.fefoBatches[0].expiryDate)} · Qty{' '}
                                {item.fefoBatches[0].remainingQuantity})
                              </div>
                            )
                          )}
                          {item.dispensedBatches?.length > 0 && (
                            <div style={{ fontSize: '0.75rem', color: 'var(--status-success)', marginTop: '0.2rem' }}>
                              Dispensed Batches: {item.dispensedBatches.map((b) => `${b.batchNumber} (${b.quantity})`).join(', ')}
                            </div>
                          )}
                        </div>
                      );
                    },
                  },
                  {
                    key: 'qty',
                    header: 'Qty',
                    render: (item) => (
                      <div style={{ fontWeight: 700 }}>
                        Prescribed: {item.quantity} · Dispensed: {item.dispensedQuantity}
                      </div>
                    ),
                  },
                  {
                    key: 'unitPrice',
                    header: 'Unit Price',
                    render: (item) => {
                      const unitPrice = Number(item.unitPriceSnapshot ?? item.medicineId?.sellingPrice ?? 0);
                      return item.medicineId ? `${unitPrice.toFixed(2)} ETB` : 'External';
                    },
                  },
                  {
                    key: 'stock',
                    header: 'Verified Stock',
                    render: (item) =>
                      item.medicineId ? (
                        <span
                          style={{
                            fontSize: '0.78rem',
                            color:
                              item.availableNonExpired >= item.quantity - item.dispensedQuantity
                                ? 'var(--status-success)'
                                : 'var(--status-danger)',
                          }}
                        >
                          Valid Non-Expired Stock: {item.availableNonExpired}
                          {item.expiredQuantity > 0 ? ` (${item.expiredQuantity} expired blocked)` : ''}
                        </span>
                      ) : (
                        '—'
                      ),
                  },
                  {
                    key: 'total',
                    header: 'Total',
                    render: (item) => {
                      const unitPrice = Number(item.unitPriceSnapshot ?? item.medicineId?.sellingPrice ?? 0);
                      const lineTotal = unitPrice * Number(item.quantity || 0);
                      return (
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 700 }}>
                            {item.medicineId ? `${lineTotal.toFixed(2)} ETB` : '0.00 ETB'}
                          </div>
                          {item.medicineId && (
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                              {unitPrice.toFixed(2)} × {item.quantity} = {lineTotal.toFixed(2)} ETB
                            </div>
                          )}
                          <span className="glass-sidebar__badge">{item.itemStatus}</span>
                        </div>
                      );
                    },
                  },
                ];
                return (
                  <div style={{ marginTop: '0.65rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    <GlassTable columns={itemizedColumns} rows={items} rowKey="_id" />
                    <div
                      className="glass-surface"
                      style={{
                        padding: '0.75rem 1rem',
                        borderRadius: '0.75rem',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.5rem',
                      }}
                    >
                      <span style={{ fontWeight: 700 }}>
                        Combined Prescription Total ({items.length} medicine line(s))
                      </span>
                      <span style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--accent-primary)' }}>
                        {combinedTotal.toFixed(2)} ETB
                      </span>
                    </div>
                  </div>
                );
              })()}

              {!isDispensed && hasDispensableClinicItems && (
                <div style={{ marginTop: '0.65rem', display: 'flex', justifyContent: 'space-between', alignItems: 'end', flexWrap: 'wrap', gap: '0.6rem' }}>
                  <div style={{ flex: 1, minWidth: 'min(220px, 100%)' }}>
                    <GlassInput label="Dispensing Notes (Optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
                  </div>
                  <GlassButton
                    leftIcon={isPaid ? <ShieldCheck size={16} /> : <Lock size={16} />}
                    loading={submitting}
                    disabled={
                      !isPaid ||
                      (selectedRx.items || []).some(
                        (it) =>
                          it.medicineId &&
                          Number(it.availableNonExpired || 0) < Number(it.quantity || 0) - Number(it.dispensedQuantity || 0)
                      )
                    }
                    onClick={handleDispense}
                  >
                    Complete Dispensing &amp; Finish Visit
                  </GlassButton>
                </div>
              )}
            </GlassCard>
          )}
        </>
      )}

      <ManualPrescriptionPreviewModal
        isOpen={Boolean(manualModalRxId)}
        prescriptionId={manualModalRxId}
        catalogMedicines={catalogMedicines}
        onClose={() => setManualModalRxId('')}
        onInvoiceReady={(rxId) => {
          setManualModalRxId('');
          setModalRxId(rxId);
          loadQueue();
        }}
        onRefresh={loadQueue}
      />

      <PrescriptionDispenseModal
        isOpen={Boolean(modalRxId)}
        prescriptionId={modalRxId}
        onClose={() => setModalRxId('')}
        onSuccess={({ action } = {}) => {
          if (action === 'DISPENSED' && dispenseStatus === 'PENDING') {
            setSelectedRx(null);
          }
          loadQueue();
        }}
      />
    </PageContent>
  );
}
