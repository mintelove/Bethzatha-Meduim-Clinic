import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BedDouble,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  LogOut,
  Pill,
  PlusCircle,
  RefreshCw,
  Send,
  ShieldAlert,
  AlertTriangle,
} from 'lucide-react';
import {
  GlassPanel,
  GlassCard,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassModal,
  GlassNotification,
  GlassTable,
} from '../glass';
import { admissionService } from '../../services/admission.service';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { useTransferSuccess } from '../../context/TransferSuccessContext';
import { ClinicLoadingAnimation } from '../common/ClinicLoadingAnimation';

const DAY_MS = 24 * 60 * 60 * 1000;

const toLocalDatetimeInput = (dateInput) => {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const DURATION_OPTIONS = [
  { key: '1_DAY', label: '1 Day', days: 1 },
  { key: '2_DAYS', label: '2 Days', days: 2 },
  { key: '3_DAYS', label: '3 Days', days: 3 },
  { key: '4_DAYS', label: '4 Days', days: 4 },
  { key: '5_DAYS', label: '5 Days', days: 5 },
  { key: 'CUSTOM', label: 'Custom', days: null },
];

const previewBillableDays = (startStr, endStr, graceMinutes = 60) => {
  const s = new Date(startStr).getTime();
  const e = new Date(endStr).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return 1;
  const elapsed = e - s;
  if (elapsed <= DAY_MS) return 1;
  const full = Math.floor(elapsed / DAY_MS);
  const rem = elapsed % DAY_MS;
  return rem > graceMinutes * 60 * 1000 ? full + 1 : Math.max(1, full);
};

const statusToneStyle = (status) => {
  switch (status) {
    case 'PAID':
    case 'AVAILABLE':
      return { background: 'var(--status-success-bg)', color: 'var(--status-success)' };
    case 'PAYMENT_PENDING':
    case 'PARTIALLY_PAID':
    case 'PENDING':
    case 'RESERVED':
      return { background: 'var(--status-warning-bg)', color: 'var(--status-warning)' };
    case 'OCCUPIED':
    case 'MAINTENANCE':
      return { background: 'var(--status-danger-bg)', color: 'var(--status-danger)' };
    case 'ADMITTED':
      return { background: 'rgba(20, 184, 166, 0.18)', color: '#2dd4bf' };
    default:
      return {};
  }
};

export default function ClinicAdmissionTab({
  activeVisit,
  patient,
  consultationId = null,
  onOpenPrescriptionTab,
  onWorkspaceRefresh,
  draftData = null,
  onDraftChange = null,
  onDraftClear = null,
}) {
  const { user } = useAuth();
  const socketCtx = useSocket();
  const { showTransferSuccess } = useTransferSuccess();
  const isAdmin = ['SYSTEM_ADMIN', 'DEVELOPER'].includes(user?.role);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [roomsData, setRoomsData] = useState({
    rooms: [],
    summary: { totalBeds: 0, availableBeds: 0, occupiedBeds: 0, reservedBeds: 0, maintenanceBeds: 0 },
    pricing: { dailyBedPrice: 400, lateGraceMinutes: 60, currency: 'ETB' },
  });
  const [visitData, setVisitData] = useState({
    activeAdmission: null,
    visitAdmissions: [],
    patientHistory: [],
    linkedPrescriptions: [],
    invoicePayments: [],
    pricing: { dailyBedPrice: 400, lateGraceMinutes: 60, currency: 'ETB' },
  });

  // Admit form state
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [selectedBedId, setSelectedBedId] = useState('');
  const [durationPreset, setDurationPreset] = useState('1_DAY');
  const [admittedAt, setAdmittedAt] = useState(() => toLocalDatetimeInput(new Date()));
  const [expectedDischargeAt, setExpectedDischargeAt] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + DAY_MS))
  );
  const [reasonForAdmission, setReasonForAdmission] = useState('');
  const [admissionNotes, setAdmissionNotes] = useState('');

  // Extend modal state
  const [extendOpen, setExtendOpen] = useState(false);
  const [extendMode, setExtendMode] = useState('DAYS'); // DAYS | CUSTOM
  const [extendAdditionalDays, setExtendAdditionalDays] = useState('1');
  const [extendNewDate, setExtendNewDate] = useState('');
  const [extendReason, setExtendReason] = useState('');

  // Discharge modal state
  const [dischargeOpen, setDischargeOpen] = useState(false);
  const [dischargeNotes, setDischargeNotes] = useState('');
  const [adminOverride, setAdminOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');

  // Restore saved admission draft once per visit (never overwrite active admission)
  const restoredAdmVisitRef = useMemo(() => ({ current: '' }), []);
  useEffect(() => {
    const vid = activeVisit?._id ? String(activeVisit._id) : '';
    if (!vid || !draftData || restoredAdmVisitRef.current === vid) return;
    if (draftData.selectedRoomId) setSelectedRoomId(draftData.selectedRoomId);
    if (draftData.selectedBedId) setSelectedBedId(draftData.selectedBedId);
    if (draftData.durationPreset) setDurationPreset(draftData.durationPreset);
    if (draftData.admittedAt) setAdmittedAt(draftData.admittedAt);
    if (draftData.expectedDischargeAt) setExpectedDischargeAt(draftData.expectedDischargeAt);
    if (draftData.reasonForAdmission !== undefined) setReasonForAdmission(draftData.reasonForAdmission);
    if (draftData.admissionNotes !== undefined) setAdmissionNotes(draftData.admissionNotes);
    restoredAdmVisitRef.current = vid;
  }, [activeVisit?._id, draftData, restoredAdmVisitRef]);

  // Trigger non-finalizing autosave callback when doctor edits admission form fields
  const admHydratedRef = useMemo(() => ({ current: false }), []);
  useEffect(() => {
    if (!onDraftChange || !activeVisit?._id || visitData.activeAdmission) return;
    if (!admHydratedRef.current) {
      admHydratedRef.current = true;
      return;
    }
    const hasContent = Boolean(
      reasonForAdmission.trim() ||
      admissionNotes.trim() ||
      selectedBedId
    );
    if (!hasContent) return;
    onDraftChange({
      selectedRoomId,
      selectedBedId,
      durationPreset,
      admittedAt,
      expectedDischargeAt,
      reasonForAdmission,
      admissionNotes,
    });
  }, [
    onDraftChange,
    activeVisit?._id,
    visitData.activeAdmission,
    selectedRoomId,
    selectedBedId,
    durationPreset,
    admittedAt,
    expectedDischargeAt,
    reasonForAdmission,
    admissionNotes,
    admHydratedRef,
  ]);

  const loadData = useCallback(async () => {
    if (!activeVisit?._id) return;
    setLoading(true);
    try {
      const [roomsRes, visitAdmRes] = await Promise.all([
        admissionService.listRoomsAndBeds(),
        admissionService.getVisitAdmissions(activeVisit._id),
      ]);
      setRoomsData(roomsRes || { rooms: [], summary: {}, pricing: { dailyBedPrice: 400, lateGraceMinutes: 60, currency: 'ETB' } });
      setVisitData(visitAdmRes || { activeAdmission: null, visitAdmissions: [], patientHistory: [], linkedPrescriptions: [], invoicePayments: [] });

      // Pre-select first room that has an available bed
      if (!selectedRoomId && roomsRes?.rooms?.length) {
        const withAvail =
          roomsRes.rooms.find((r) =>
            (r.beds || []).some((b) => b.status === 'AVAILABLE' || b.status === 'RESERVED')
          ) || roomsRes.rooms[0];
        if (withAvail) setSelectedRoomId(withAvail._id);
      }
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load clinic admission & bed data.',
      });
    } finally {
      setLoading(false);
    }
  }, [activeVisit?._id, selectedRoomId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Real-time refresh when payment is confirmed at Reception or beds change
  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const handleRefresh = () => {
      loadData();
    };
    socket.on('admission:paid', handleRefresh);
    socket.on('admission:updated', handleRefresh);
    socket.on('admission:discharged', handleRefresh);
    socket.on('admission:bed_updated', handleRefresh);
    socket.on('payment:confirmed', handleRefresh);
    return () => {
      socket.off('admission:paid', handleRefresh);
      socket.off('admission:updated', handleRefresh);
      socket.off('admission:discharged', handleRefresh);
      socket.off('admission:bed_updated', handleRefresh);
      socket.off('payment:confirmed', handleRefresh);
    };
  }, [socketCtx?.socket, loadData]);

  const activeAdmission = visitData.activeAdmission;
  const pricing = visitData.pricing || roomsData.pricing || { dailyBedPrice: 400, lateGraceMinutes: 60, currency: 'ETB' };
  const globalDailyPrice = Number(pricing.dailyBedPrice ?? 400);
  const currency = pricing.currency || 'ETB';
  const graceMins = Number(pricing.lateGraceMinutes ?? 60);

  // Show only active, non-maintenance rooms that have at least one available/assignable bed
  const availableRooms = useMemo(
    () =>
      (roomsData.rooms || []).filter((r) => {
        if (r.isActive === false || r.roomStatus === 'INACTIVE' || r.roomStatus === 'MAINTENANCE') {
          return false;
        }
        return (r.beds || []).some((b) =>
          b.isAssignable !== undefined
            ? b.isAssignable
            : b.isActive !== false && (b.status === 'AVAILABLE' || b.status === 'RESERVED')
        );
      }),
    [roomsData.rooms]
  );

  const selectedRoom = useMemo(
    () => availableRooms.find((r) => r._id === selectedRoomId) || availableRooms[0] || null,
    [availableRooms, selectedRoomId]
  );

  const availableBedsInSelectedRoom = useMemo(
    () =>
      (selectedRoom?.beds || []).filter((b) =>
        b.isAssignable !== undefined
          ? b.isAssignable
          : b.isActive !== false && (b.status === 'AVAILABLE' || b.status === 'RESERVED')
      ),
    [selectedRoom]
  );

  const selectedBed = useMemo(
    () => availableBedsInSelectedRoom.find((b) => b._id === selectedBedId) || null,
    [availableBedsInSelectedRoom, selectedBedId]
  );

  // Authoritative effective daily rate preview: 1. Bed -> 2. Room -> 3. Global Default
  const dailyPrice = useMemo(() => {
    if (selectedBed && selectedBed.effectiveDailyPrice !== undefined && selectedBed.effectiveDailyPrice !== null) {
      return Number(selectedBed.effectiveDailyPrice);
    }
    if (selectedBed && selectedBed.dailyPrice !== undefined && selectedBed.dailyPrice !== null) {
      return Number(selectedBed.dailyPrice);
    }
    if (selectedRoom && selectedRoom.effectiveRoomPrice !== undefined && selectedRoom.effectiveRoomPrice !== null) {
      return Number(selectedRoom.effectiveRoomPrice);
    }
    if (selectedRoom && selectedRoom.dailyPrice !== undefined && selectedRoom.dailyPrice !== null) {
      return Number(selectedRoom.dailyPrice);
    }
    return globalDailyPrice;
  }, [selectedBed, selectedRoom, globalDailyPrice]);

  const effectivePriceSource = selectedBed?.priceSource || selectedRoom?.priceSource || 'GLOBAL';

  const totalAvailableBeds = useMemo(
    () =>
      availableRooms.reduce(
        (sum, r) =>
          sum +
          (r.beds || []).filter((b) =>
            b.isAssignable !== undefined
              ? b.isAssignable
              : b.isActive !== false && (b.status === 'AVAILABLE' || b.status === 'RESERVED')
          ).length,
        0
      ),
    [availableRooms]
  );

  const handleSelectDuration = (key, days) => {
    setDurationPreset(key);
    if (days) {
      const startMs = new Date(admittedAt).getTime();
      const baseMs = Number.isFinite(startMs) ? startMs : Date.now();
      setExpectedDischargeAt(toLocalDatetimeInput(new Date(baseMs + days * DAY_MS)));
    }
  };

  const handleStartDateChange = (val) => {
    setAdmittedAt(val);
    const match = DURATION_OPTIONS.find((d) => d.key === durationPreset);
    if (match?.days) {
      const startMs = new Date(val).getTime();
      if (Number.isFinite(startMs)) {
        setExpectedDischargeAt(toLocalDatetimeInput(new Date(startMs + match.days * DAY_MS)));
      }
    }
  };

  const estimatedDays = useMemo(() => {
    const match = DURATION_OPTIONS.find((d) => d.key === durationPreset);
    if (match?.days) return match.days;
    return previewBillableDays(admittedAt, expectedDischargeAt, graceMins);
  }, [durationPreset, admittedAt, expectedDischargeAt, graceMins]);

  const estimatedFee = useMemo(
    () => Math.round(estimatedDays * dailyPrice * 100) / 100,
    [estimatedDays, dailyPrice]
  );

  const handleAdmit = async (e) => {
    e.preventDefault();
    if (!activeVisit?._id || !selectedBedId || submitting) return;
    if (!reasonForAdmission.trim() || reasonForAdmission.trim().length < 3) {
      setFeedback({ type: 'danger', message: 'Please enter the clinical reason for admission.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await admissionService.admitPatient({
        patientId: String(activeVisit.patientId?._id || activeVisit.patientId || patient?._id || ''),
        visitId: activeVisit._id,
        consultationId: consultationId || null,
        roomId: selectedRoom?._id,
        bedId: selectedBedId,
        durationPreset,
        durationDays: estimatedDays,
        admittedAt: new Date(admittedAt).toISOString(),
        expectedDischargeAt: new Date(expectedDischargeAt).toISOString(),
        reasonForAdmission: reasonForAdmission.trim(),
        admissionNotes: admissionNotes.trim(),
      });
      setReasonForAdmission('');
      setAdmissionNotes('');
      setSelectedBedId('');
      onDraftClear?.();
      setFeedback({
        type: 'success',
        message: `Patient admitted (${res.admission.admissionNumber}) to Room ${res.admission.roomNumberSnapshot}, Bed ${res.admission.bedNumberSnapshot}. Pending bed fee: ${Number(res.admission.totalAdmissionFee).toFixed(2)} ${res.admission.currencySnapshot}.`,
      });
      showTransferSuccess({
        title: 'PATIENT ADMITTED & BED ASSIGNED!',
        description: `Assigned to Room ${res.admission.roomNumberSnapshot}, Bed ${res.admission.bedNumberSnapshot} (${res.admission.billableDays} day(s) · ${Number(res.admission.totalAdmissionFee).toFixed(2)} ${res.admission.currencySnapshot} pending).`,
        meta: [
          { label: 'Admission #', value: res.admission.admissionNumber },
          { label: 'Bed', value: `${res.admission.roomNumberSnapshot} / ${res.admission.bedNumberSnapshot}` },
          { label: 'Payment', value: 'PENDING' },
        ],
        dedupeKey: `admit:${res.admission._id}`,
      });
      await loadData();
      if (onWorkspaceRefresh) await onWorkspaceRefresh();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message:
          err.response?.data?.details?.[0]?.message ||
          err.response?.data?.message ||
          'Failed to admit patient.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openExtendModal = () => {
    if (!activeAdmission) return;
    const baseExp = new Date(activeAdmission.expectedDischargeAt);
    setExtendMode('DAYS');
    setExtendAdditionalDays('1');
    setExtendNewDate(toLocalDatetimeInput(new Date(baseExp.getTime() + DAY_MS)));
    setExtendReason('');
    setExtendOpen(true);
  };

  const extendPreview = useMemo(() => {
    if (!activeAdmission) return null;
    const prevDays = Number(activeAdmission.billableDays || 1);
    const rate = Number(activeAdmission.dailyRateSnapshot || 400);
    const paid = Number(activeAdmission.amountPaid || 0);
    let newDays = prevDays;
    if (extendMode === 'DAYS') {
      newDays = prevDays + Math.max(1, Number(extendAdditionalDays || 1));
    } else if (extendNewDate) {
      newDays = Math.max(
        prevDays,
        previewBillableDays(
          activeAdmission.admittedAt,
          extendNewDate,
          activeAdmission.lateGraceMinutesSnapshot ?? 60
        )
      );
    }
    const newTotal = Math.round(newDays * rate * 100) / 100;
    const addDays = Math.max(0, newDays - prevDays);
    const addFee = Math.round(addDays * rate * 100) / 100;
    const newBalance = Math.round(Math.max(0, newTotal - paid) * 100) / 100;
    return { prevDays, newDays, addDays, addFee, newTotal, newBalance, rate };
  }, [activeAdmission, extendMode, extendAdditionalDays, extendNewDate]);

  const handleConfirmExtend = async (e) => {
    e.preventDefault();
    if (!activeAdmission || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const payload =
        extendMode === 'DAYS'
          ? {
              additionalDays: Math.max(1, Number(extendAdditionalDays || 1)),
              reason: extendReason.trim() || 'Extended inpatient observation/treatment',
            }
          : {
              newExpectedDischargeAt: new Date(extendNewDate).toISOString(),
              reason: extendReason.trim() || 'Extended inpatient observation/treatment',
            };
      const res = await admissionService.extendAdmission(activeAdmission._id, payload);
      setExtendOpen(false);
      setFeedback({
        type: 'success',
        message: `Admission extended to ${res.admission.billableDays} day(s). Total fee: ${Number(res.admission.totalAdmissionFee).toFixed(2)} ${res.admission.currencySnapshot}. Updated balance sent to Reception.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to extend admission.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendToReceptionForPayment = async () => {
    if (!activeAdmission || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await admissionService.sendToReceptionForPayment(activeAdmission._id, {});
      setFeedback({
        type: 'success',
        message: `Bed admission ${res.admission.admissionNumber} (${res.admission.billableDays} day(s) · Balance: ${Number(res.admission.remainingBalance).toFixed(2)} ${res.admission.currencySnapshot}) sent to Reception for payment before discharge.`,
      });
      showTransferSuccess({
        title: 'SENT TO RECEPTION FOR BED ADMISSION PAYMENT!',
        description: `Reception Cashier received pending payment (${Number(res.admission.remainingBalance).toFixed(2)} ${res.admission.currencySnapshot}) for Room ${res.admission.roomNumberSnapshot}, Bed ${res.admission.bedNumberSnapshot}.`,
        meta: [
          { label: 'Admission #', value: res.admission.admissionNumber },
          { label: 'Billable Days', value: `${res.admission.billableDays}` },
          {
            label: 'Balance',
            value: `${Number(res.admission.remainingBalance).toFixed(2)} ${res.admission.currencySnapshot}`,
          },
        ],
        dedupeKey: `adm-send-pay:${res.admission._id}:${res.admission.remainingBalance}`,
      });
      await loadData();
      if (onWorkspaceRefresh) await onWorkspaceRefresh();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to send admission to Reception.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDischarge = async (e) => {
    e.preventDefault();
    if (!activeAdmission || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await admissionService.confirmDischarge(activeAdmission._id, {
        dischargeNotes: dischargeNotes.trim(),
        adminOverride: isAdmin && adminOverride,
        overrideReason: isAdmin && adminOverride ? overrideReason.trim() : '',
      });
      setDischargeOpen(false);
      setDischargeNotes('');
      setAdminOverride(false);
      setOverrideReason('');
      setFeedback({
        type: 'success',
        message: `Patient discharged from ${res.admission.admissionNumber}. Bed ${res.admission.bedCodeSnapshot} is now Available.`,
      });
      await loadData();
      if (onWorkspaceRefresh) await onWorkspaceRefresh();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to confirm discharge.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !activeAdmission && roomsData.rooms.length === 0) {
    return (
      <GlassPanel>
        <ClinicLoadingAnimation variant="inline" label="Loading Clinic Admission & Bed Assignment" />
      </GlassPanel>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.68rem' }}>
      {feedback && (
        <GlassNotification
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* ACTIVE ADMISSION VIEW */}
      {activeAdmission ? (
        <>
          <GlassPanel elevated>
            <div className="bmc-form-section__head" style={{ marginBottom: '0.6rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <BedDouble size={18} style={{ color: 'var(--accent-teal)' }} />
                <h3 style={{ fontSize: '0.98rem', fontWeight: 800, margin: 0 }}>
                  Active Clinic Admission · <code>{activeAdmission.admissionNumber}</code>
                </h3>
                <span
                  className="glass-sidebar__badge"
                  style={statusToneStyle(activeAdmission.admissionStatus)}
                >
                  {activeAdmission.admissionStatus}
                </span>
                <span
                  className="glass-sidebar__badge"
                  style={statusToneStyle(activeAdmission.paymentStatus)}
                >
                  Payment: {activeAdmission.paymentStatus}
                </span>
              </div>
              <GlassButton
                size="sm"
                variant="ghost"
                leftIcon={<RefreshCw size={13} />}
                onClick={loadData}
              >
                Refresh
              </GlassButton>
            </div>

            {/* Room, Bed & Billing Breakdown */}
            <div className="adm-billing-grid">
              <div className="adm-metric-box">
                <span className="adm-metric-box__label">Room &amp; Bed</span>
                <span className="adm-metric-box__value">
                  {activeAdmission.roomNumberSnapshot} · Bed {activeAdmission.bedNumberSnapshot}
                </span>
              </div>
              <div className="adm-metric-box">
                <span className="adm-metric-box__label">Admission Start</span>
                <span className="adm-metric-box__value" style={{ fontSize: '0.82rem' }}>
                  {new Date(activeAdmission.admittedAt).toLocaleString()}
                </span>
              </div>
              <div className="adm-metric-box">
                <span className="adm-metric-box__label">Expected Discharge</span>
                <span className="adm-metric-box__value" style={{ fontSize: '0.82rem' }}>
                  {new Date(activeAdmission.expectedDischargeAt).toLocaleString()}
                </span>
              </div>
              <div className="adm-metric-box">
                <span className="adm-metric-box__label">Billable Days</span>
                <span className="adm-metric-box__value tabular-nums">
                  {activeAdmission.billableDays} day(s)
                  {activeAdmission.lateDischargeDays > 0
                    ? ` (+${activeAdmission.lateDischargeDays} late)`
                    : ''}
                </span>
              </div>
              <div className="adm-metric-box">
                <span className="adm-metric-box__label">Daily Bed Price</span>
                <span className="adm-metric-box__value tabular-nums">
                  {Number(activeAdmission.dailyRateSnapshot).toFixed(2)} {activeAdmission.currencySnapshot}
                </span>
              </div>
              <div className="adm-metric-box">
                <span className="adm-metric-box__label">Total Admission Fee</span>
                <span className="adm-metric-box__value tabular-nums">
                  {Number(activeAdmission.totalAdmissionFee).toFixed(2)} {activeAdmission.currencySnapshot}
                </span>
              </div>
              <div className="adm-metric-box">
                <span className="adm-metric-box__label">Amount Paid</span>
                <span
                  className="adm-metric-box__value tabular-nums"
                  style={{ color: 'var(--status-success)' }}
                >
                  {Number(activeAdmission.amountPaid || 0).toFixed(2)} {activeAdmission.currencySnapshot}
                </span>
              </div>
              <div className="adm-metric-box">
                <span className="adm-metric-box__label">Remaining Balance</span>
                <span
                  className="adm-metric-box__value tabular-nums"
                  style={{
                    color:
                      Number(activeAdmission.remainingBalance) > 0
                        ? 'var(--status-warning)'
                        : 'var(--status-success)',
                  }}
                >
                  {Number(activeAdmission.remainingBalance || 0).toFixed(2)} {activeAdmission.currencySnapshot}
                </span>
              </div>
            </div>

            <div
              className="glass-surface"
              style={{
                marginTop: '0.6rem',
                padding: '0.6rem 0.78rem',
                borderRadius: '10px',
                fontSize: '0.82rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.25rem',
              }}
            >
              <div>
                <strong>Reason for Admission:</strong> {activeAdmission.reasonForAdmission}
              </div>
              {activeAdmission.admissionNotes && (
                <div>
                  <strong>Admission Notes:</strong> {activeAdmission.admissionNotes}
                </div>
              )}
              {activeAdmission.invoiceId?.invoiceNumber && (
                <div style={{ color: 'var(--text-muted)', fontSize: '0.77rem' }}>
                  Separate Bed Admission Invoice: <code>{activeAdmission.invoiceId.invoiceNumber}</code> (
                  {activeAdmission.invoiceId.status})
                </div>
              )}
            </div>

            {/* Action Controls */}
            <div className="bmc-form-actions bmc-form-actions--between bmc-form-actions--divider" style={{ marginTop: '0.68rem' }}>
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <GlassButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  leftIcon={<PlusCircle size={14} />}
                  onClick={openExtendModal}
                  disabled={submitting}
                >
                  Extend Admission
                </GlassButton>
                {onOpenPrescriptionTab && (
                  <GlassButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    leftIcon={<Pill size={14} />}
                    onClick={onOpenPrescriptionTab}
                  >
                    Add Prescription During Admission
                  </GlassButton>
                )}
              </div>

              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                {Number(activeAdmission.remainingBalance || 0) > 0 && (
                  <GlassButton
                    type="button"
                    size="sm"
                    variant="primary"
                    leftIcon={<Send size={14} />}
                    loading={submitting}
                    onClick={handleSendToReceptionForPayment}
                  >
                    Send to Reception for Bed Admission Payment
                  </GlassButton>
                )}
                <GlassButton
                  type="button"
                  size="sm"
                  variant={Number(activeAdmission.remainingBalance || 0) <= 0 ? 'primary' : 'secondary'}
                  leftIcon={<LogOut size={14} />}
                  disabled={submitting}
                  onClick={() => {
                    setAdminOverride(false);
                    setOverrideReason('');
                    setDischargeOpen(true);
                  }}
                >
                  Confirm Discharge &amp; Release Bed
                </GlassButton>
              </div>
            </div>
          </GlassPanel>

          {/* Extension Audit History */}
          {activeAdmission.extensionHistory?.length > 0 && (
            <GlassPanel>
              <h4 style={{ fontSize: '0.9rem', fontWeight: 800, marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Clock size={15} /> Stay Extension History ({activeAdmission.extensionHistory.length})
              </h4>
              <GlassTable
                columns={[
                  {
                    key: 'extendedAt',
                    header: 'Extended On',
                    render: (r) => new Date(r.extendedAt).toLocaleString(),
                  },
                  {
                    key: 'days',
                    header: 'Duration',
                    render: (r) => `${r.previousBillableDays}d → ${r.newBillableDays}d (+${r.additionalDays}d)`,
                  },
                  {
                    key: 'additionalFee',
                    header: 'Additional Fee',
                    render: (r) => `+${Number(r.additionalFee).toFixed(2)} ${activeAdmission.currencySnapshot}`,
                  },
                  {
                    key: 'newTotalFee',
                    header: 'Updated Total',
                    render: (r) => `${Number(r.newTotalFee).toFixed(2)} ${activeAdmission.currencySnapshot}`,
                  },
                  { key: 'reason', header: 'Reason' },
                  {
                    key: 'extendedBy',
                    header: 'By',
                    render: (r) => r.extendedBy?.displayName || r.extendedBy?.username || '—',
                  },
                ]}
                rows={activeAdmission.extensionHistory}
                rowKey="_id"
              />
            </GlassPanel>
          )}

          {/* Prescriptions Issued During This Admission */}
          <GlassPanel>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
              <h4 style={{ fontSize: '0.9rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem', margin: 0 }}>
                <Pill size={15} /> Prescriptions During Admission ({visitData.linkedPrescriptions?.length || 0})
              </h4>
              {onOpenPrescriptionTab && (
                <GlassButton size="sm" variant="secondary" leftIcon={<Pill size={13} />} onClick={onOpenPrescriptionTab}>
                  New Inpatient Prescription
                </GlassButton>
              )}
            </div>
            <GlassTable
              columns={[
                { key: 'prescriptionNumber', header: 'Rx #', render: (r) => <code>{r.prescriptionNumber}</code> },
                { key: 'issuedAt', header: 'Issued', render: (r) => new Date(r.issuedAt || r.createdAt).toLocaleString() },
                { key: 'prescriptionMethod', header: 'Method' },
                { key: 'paymentStatus', header: 'Payment' },
                { key: 'dispenseStatus', header: 'Dispense' },
                {
                  key: 'doctor',
                  header: 'Doctor',
                  render: (r) => r.doctorId?.displayName || r.prescribingDoctorName || '—',
                },
              ]}
              rows={visitData.linkedPrescriptions || []}
              rowKey="_id"
              emptyMessage="No additional prescriptions issued during this admission yet."
            />
          </GlassPanel>
        </>
      ) : (
        /* ADMIT PATIENT & BED ASSIGNMENT FORM */
        <GlassPanel>
          <div className="bmc-form-section__head" style={{ marginBottom: '0.6rem' }}>
            <div>
              <h3 className="bmc-form-section__title">
                <BedDouble size={16} style={{ color: 'var(--accent-teal)' }} />
                <span>Clinic Admission &amp; Bed Assignment</span>
              </h3>
              <p className="bmc-form-section__sub">
                Assign an available bed and set stay duration. Bed admission fee stays Pending until paid at Reception before discharge.
              </p>
            </div>
            <span
              className="glass-sidebar__badge"
              style={{ background: 'var(--status-success-bg)', color: 'var(--status-success)', fontWeight: 800 }}
            >
              Daily Rate: {dailyPrice.toFixed(2)} {currency}/day
              {effectivePriceSource === 'BED'
                ? ' · Bed Price'
                : effectivePriceSource === 'ROOM'
                  ? ' · Room Price'
                  : ''}
            </span>
          </div>

          {totalAvailableBeds === 0 ? (
            <GlassNotification
              type="danger"
              title="No Clinic Beds Available"
              message="All clinic beds are currently occupied or under maintenance. Discharge an existing admitted patient or ask Admin to add/release beds before admitting."
            />
          ) : (
            <form onSubmit={handleAdmit} className="bmc-form">
              {/* Step 1: Room & Bed Picker */}
              <div className="glass-surface bmc-form-section">
                <div className="bmc-form-section__head bmc-form-section__head--plain">
                  <strong className="bmc-form-section__title">1. Select Room &amp; Available Bed</strong>
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {roomsData.summary?.availableBeds ?? 0} Available · {roomsData.summary?.occupiedBeds ?? 0} Occupied · {roomsData.summary?.reservedBeds ?? 0} Reserved
                  </span>
                </div>

                <div className="bmc-form-grid bmc-form-grid--2">
                  <GlassSelect
                    label="Available Clinic Room *"
                    value={selectedRoom?._id || ''}
                    onChange={(e) => {
                      setSelectedRoomId(e.target.value);
                      setSelectedBedId('');
                    }}
                    options={availableRooms.map((r) => {
                      const availCount = (r.beds || []).filter((b) =>
                        b.isAssignable !== undefined
                          ? b.isAssignable
                          : b.isActive !== false && (b.status === 'AVAILABLE' || b.status === 'RESERVED')
                      ).length;
                      const rPrice = Number(r.effectiveRoomPrice ?? r.dailyPrice ?? globalDailyPrice);
                      return {
                        value: r._id,
                        label: `${r.roomNumber} — ${r.name} (${availCount} free · ${rPrice.toFixed(0)} ${currency}/day)`,
                      };
                    })}
                  />
                  <div className="adm-metric-box" style={{ justifyContent: 'center' }}>
                    <span className="adm-metric-box__label">Selected Room &amp; Rate</span>
                    <span className="adm-metric-box__value" style={{ fontSize: '0.84rem' }}>
                      {selectedRoom
                        ? `${selectedRoom.wardType} · ${selectedRoom.floor || 'Ground Floor'} · ${Number(selectedRoom.effectiveRoomPrice ?? selectedRoom.dailyPrice ?? globalDailyPrice).toFixed(0)} ${currency}/day`
                        : 'Select an available room'}
                    </span>
                  </div>
                </div>

                {selectedRoom && (
                  <div className="adm-bed-grid" role="radiogroup" aria-label="Select clinic bed">
                    {availableBedsInSelectedRoom.map((bed) => {
                      const isSelected = selectedBedId === bed._id;
                      const bedEffectivePrice = Number(
                        bed.effectiveDailyPrice ??
                          bed.dailyPrice ??
                          selectedRoom.effectiveRoomPrice ??
                          selectedRoom.dailyPrice ??
                          globalDailyPrice
                      );
                      const cardCls = isSelected
                        ? 'adm-bed-card adm-bed-card--selected'
                        : bed.status === 'RESERVED'
                        ? 'adm-bed-card adm-bed-card--reserved'
                        : 'adm-bed-card';
                      return (
                        <button
                          key={bed._id}
                          type="button"
                          className={cardCls}
                          onClick={() => setSelectedBedId(bed._id)}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '0.35rem' }}>
                            <strong style={{ fontSize: '0.88rem' }}>
                              {selectedRoom.roomNumber} / {bed.bedNumber}
                            </strong>
                            <span
                              className="glass-sidebar__badge"
                              style={{ fontSize: '0.64rem', ...statusToneStyle(bed.status) }}
                            >
                              {bed.status}
                            </span>
                          </div>
                          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-primary)' }}>
                            {bedEffectivePrice.toFixed(0)} {currency}/day
                            {bed.priceSource === 'BED' ? ' (Bed)' : bed.priceSource === 'ROOM' ? ' (Room)' : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Step 2: Duration & Automatic Cost Calculation */}
              <div className="glass-surface bmc-form-section">
                <div className="bmc-form-section__head bmc-form-section__head--plain">
                  <strong className="bmc-form-section__title">
                    <CalendarClock size={14} /> 2. Admission Duration &amp; Fee Calculation
                  </strong>
                  <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    24h periods · Partial day &gt; {graceMins}m rounds up
                  </span>
                </div>

                <div className="adm-duration-pills">
                  {DURATION_OPTIONS.map((opt) => (
                    <GlassButton
                      key={opt.key}
                      type="button"
                      size="sm"
                      variant={durationPreset === opt.key ? 'primary' : 'secondary'}
                      onClick={() => handleSelectDuration(opt.key, opt.days)}
                    >
                      {opt.label}
                      {opt.days ? ` (${(opt.days * dailyPrice).toLocaleString()} ${currency})` : ''}
                    </GlassButton>
                  ))}
                </div>

                <div className="bmc-form-grid bmc-form-grid--2">
                  <GlassInput
                    type="datetime-local"
                    label="Admission Start Date & Time *"
                    value={admittedAt}
                    onChange={(e) => handleStartDateChange(e.target.value)}
                    required
                  />
                  <GlassInput
                    type="datetime-local"
                    label="Expected Discharge Date & Time *"
                    value={expectedDischargeAt}
                    onChange={(e) => {
                      setDurationPreset('CUSTOM');
                      setExpectedDischargeAt(e.target.value);
                    }}
                    required
                  />
                </div>

                <div className="adm-billing-grid">
                  <div className="adm-metric-box">
                    <span className="adm-metric-box__label">Billable Duration</span>
                    <span className="adm-metric-box__value tabular-nums">{estimatedDays} day(s)</span>
                  </div>
                  <div className="adm-metric-box">
                    <span className="adm-metric-box__label">Daily Bed Price</span>
                    <span className="adm-metric-box__value tabular-nums">
                      {dailyPrice.toFixed(2)} {currency}
                    </span>
                  </div>
                  <div className="adm-metric-box">
                    <span className="adm-metric-box__label">Estimated Admission Fee</span>
                    <span className="adm-metric-box__value tabular-nums" style={{ color: 'var(--accent-primary)' }}>
                      {estimatedFee.toFixed(2)} {currency}
                    </span>
                  </div>
                  <div className="adm-metric-box">
                    <span className="adm-metric-box__label">Initial Payment Status</span>
                    <span className="adm-metric-box__value" style={{ color: 'var(--status-warning)' }}>
                      Pending (Pay Before Discharge)
                    </span>
                  </div>
                </div>
              </div>

              {/* Step 3: Clinical Reason & Notes */}
              <div className="bmc-form-grid bmc-form-grid--2">
                <GlassInput
                  label="Reason for Admission *"
                  placeholder="e.g. Severe dehydration requiring IV fluid therapy and observation"
                  value={reasonForAdmission}
                  onChange={(e) => setReasonForAdmission(e.target.value)}
                  required
                />
                <GlassInput
                  label="Admission Notes (Optional)"
                  placeholder="Monitoring instructions, IV plan, diet, vitals frequency..."
                  value={admissionNotes}
                  onChange={(e) => setAdmissionNotes(e.target.value)}
                />
              </div>

              <div className="bmc-form-actions bmc-form-actions--between bmc-form-actions--divider">
                <span className="bmc-form-actions__note">
                  <CreditCard size={14} />
                  <span>
                    Separate bed fee recorded as <strong>Pending</strong> ({estimatedFee.toFixed(2)} {currency}) — patient can receive care before paying.
                  </span>
                </span>
                <GlassButton
                  type="submit"
                  loading={submitting}
                  disabled={submitting || !selectedBedId}
                  leftIcon={<BedDouble size={15} />}
                >
                  Confirm Patient Admission
                </GlassButton>
              </div>
            </form>
          )}
        </GlassPanel>
      )}

      {/* Previous Patient Admissions History */}
      {(visitData.patientHistory || []).filter((a) => a._id !== activeAdmission?._id).length > 0 && (
        <GlassPanel>
          <h4 style={{ fontSize: '0.9rem', fontWeight: 800, marginBottom: '0.5rem' }}>
            Previous Clinic Admissions ({(visitData.patientHistory || []).filter((a) => a._id !== activeAdmission?._id).length})
          </h4>
          <GlassTable
            columns={[
              { key: 'admissionNumber', header: 'Admission #', render: (r) => <code>{r.admissionNumber}</code> },
              { key: 'bed', header: 'Room / Bed', render: (r) => `${r.roomNumberSnapshot} / ${r.bedNumberSnapshot}` },
              { key: 'admittedAt', header: 'Admitted', render: (r) => new Date(r.admittedAt).toLocaleString() },
              {
                key: 'actualDischargeAt',
                header: 'Discharged',
                render: (r) => (r.actualDischargeAt ? new Date(r.actualDischargeAt).toLocaleString() : '—'),
              },
              { key: 'billableDays', header: 'Days' },
              {
                key: 'totalAdmissionFee',
                header: 'Total Fee',
                render: (r) => `${Number(r.totalAdmissionFee || 0).toFixed(2)} ${r.currencySnapshot || 'ETB'}`,
              },
              { key: 'admissionStatus', header: 'Status' },
              { key: 'paymentStatus', header: 'Payment' },
            ]}
            rows={(visitData.patientHistory || []).filter((a) => a._id !== activeAdmission?._id)}
            rowKey="_id"
          />
        </GlassPanel>
      )}

      {/* EXTEND ADMISSION MODAL */}
      <GlassModal
        isOpen={extendOpen}
        onClose={() => !submitting && setExtendOpen(false)}
        title={`Extend Admission — ${activeAdmission?.admissionNumber || ''}`}
      >
        <form onSubmit={handleConfirmExtend} className="bmc-form">
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <GlassButton
              type="button"
              size="sm"
              variant={extendMode === 'DAYS' ? 'primary' : 'secondary'}
              onClick={() => setExtendMode('DAYS')}
            >
              Add Days
            </GlassButton>
            <GlassButton
              type="button"
              size="sm"
              variant={extendMode === 'CUSTOM' ? 'primary' : 'secondary'}
              onClick={() => setExtendMode('CUSTOM')}
            >
              Custom New Discharge Date
            </GlassButton>
          </div>

          {extendMode === 'DAYS' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <div className="adm-duration-pills">
                {[1, 2, 3, 4, 5].map((d) => (
                  <GlassButton
                    key={d}
                    type="button"
                    size="sm"
                    variant={String(extendAdditionalDays) === String(d) ? 'primary' : 'secondary'}
                    onClick={() => setExtendAdditionalDays(String(d))}
                  >
                    +{d} Day{d > 1 ? 's' : ''}
                  </GlassButton>
                ))}
              </div>
              <GlassInput
                type="number"
                min="1"
                max="180"
                label="Additional Days *"
                value={extendAdditionalDays}
                onChange={(e) => setExtendAdditionalDays(e.target.value)}
                required
              />
            </div>
          ) : (
            <GlassInput
              type="datetime-local"
              label="New Expected Discharge Date & Time *"
              value={extendNewDate}
              onChange={(e) => setExtendNewDate(e.target.value)}
              required
            />
          )}

          {extendPreview && (
            <div className="glass-surface bmc-form-section bmc-form-section--compact">
              <div className="adm-billing-grid">
                <div className="adm-metric-box">
                  <span className="adm-metric-box__label">Updated Stay</span>
                  <span className="adm-metric-box__value">
                    {extendPreview.prevDays}d → {extendPreview.newDays}d
                  </span>
                </div>
                <div className="adm-metric-box">
                  <span className="adm-metric-box__label">Additional Charge</span>
                  <span className="adm-metric-box__value" style={{ color: 'var(--status-warning)' }}>
                    +{extendPreview.addFee.toFixed(2)} {activeAdmission?.currencySnapshot || 'ETB'}
                  </span>
                </div>
                <div className="adm-metric-box">
                  <span className="adm-metric-box__label">New Total Fee</span>
                  <span className="adm-metric-box__value">
                    {extendPreview.newTotal.toFixed(2)} {activeAdmission?.currencySnapshot || 'ETB'}
                  </span>
                </div>
                <div className="adm-metric-box">
                  <span className="adm-metric-box__label">Remaining Unpaid</span>
                  <span className="adm-metric-box__value" style={{ color: 'var(--accent-primary)' }}>
                    {extendPreview.newBalance.toFixed(2)} {activeAdmission?.currencySnapshot || 'ETB'}
                  </span>
                </div>
              </div>
            </div>
          )}

          <GlassInput
            label="Reason for Extension"
            placeholder="e.g. Continued IV antibiotic course and fever monitoring"
            value={extendReason}
            onChange={(e) => setExtendReason(e.target.value)}
          />

          <div className="bmc-form-actions bmc-form-actions--divider">
            <GlassButton type="button" variant="secondary" onClick={() => setExtendOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" loading={submitting} leftIcon={<PlusCircle size={14} />}>
              Confirm Extension &amp; Update Reception
            </GlassButton>
          </div>
        </form>
      </GlassModal>

      {/* CONFIRM DISCHARGE MODAL */}
      <GlassModal
        isOpen={dischargeOpen}
        onClose={() => !submitting && setDischargeOpen(false)}
        title={`Confirm Discharge — ${activeAdmission?.admissionNumber || ''}`}
      >
        <form onSubmit={handleConfirmDischarge} className="bmc-form">
          {Number(activeAdmission?.remainingBalance || 0) > 0 ? (
            <GlassNotification
              type="danger"
              title="Outstanding Bed Admission Balance"
              message={`Remaining unpaid balance is ${Number(activeAdmission?.remainingBalance || 0).toFixed(2)} ${activeAdmission?.currencySnapshot || 'ETB'}. Send the patient to Reception for payment before confirming discharge.`}
            />
          ) : (
            <GlassNotification
              type="success"
              title="Bed Admission Payment Settled"
              message={`Full admission balance is PAID. Confirming discharge will mark admission Discharged and release Bed ${activeAdmission?.bedCodeSnapshot} back to Available.`}
            />
          )}

          <GlassInput
            label="Discharge Summary / Notes"
            placeholder="Condition at discharge, home medications, follow-up instructions..."
            value={dischargeNotes}
            onChange={(e) => setDischargeNotes(e.target.value)}
          />

          {Number(activeAdmission?.remainingBalance || 0) > 0 && isAdmin && (
            <div className="glass-surface bmc-form-section bmc-form-section--compact">
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', fontSize: '0.84rem', fontWeight: 700, color: 'var(--status-warning)' }}>
                <input
                  type="checkbox"
                  checked={adminOverride}
                  onChange={(e) => setAdminOverride(e.target.checked)}
                />
                <ShieldAlert size={15} />
                <span>Admin Override: Allow discharge with unpaid balance (recorded in Audit Log)</span>
              </label>
              {adminOverride && (
                <GlassInput
                  label="Admin Override Reason *"
                  placeholder="Enter authorized reason for unpaid discharge override..."
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  required
                />
              )}
            </div>
          )}

          <div className="bmc-form-actions bmc-form-actions--divider">
            <GlassButton type="button" variant="secondary" onClick={() => setDischargeOpen(false)}>
              Cancel
            </GlassButton>
            {Number(activeAdmission?.remainingBalance || 0) > 0 && !adminOverride ? (
              <GlassButton
                type="button"
                leftIcon={<Send size={14} />}
                onClick={() => {
                  setDischargeOpen(false);
                  handleSendToReceptionForPayment();
                }}
              >
                Send to Reception for Payment
              </GlassButton>
            ) : (
              <GlassButton
                type="submit"
                loading={submitting}
                leftIcon={
                  Number(activeAdmission?.remainingBalance || 0) > 0 ? (
                    <AlertTriangle size={14} />
                  ) : (
                    <CheckCircle2 size={14} />
                  )
                }
              >
                Confirm Discharge &amp; Release Bed
              </GlassButton>
            )}
          </div>
        </form>
      </GlassModal>
    </div>
  );
}
