import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Plus,
  BellRing,
  Search,
  Send,
  Pencil,
  CalendarClock,
  Ban,
  RefreshCw,
  Stethoscope,
  FlaskConical,
  Activity,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Link2,
  X,
} from 'lucide-react';
import '../../components/glass/PaymentSuccessToast.css';
import {
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassModal,
  GlassNotification,
} from '../../components/glass';
import { advancedService } from '../../services/advanced.service';
import AppointmentFilterBar from '../../components/dashboard/AppointmentFilterBar';
import { receptionService } from '../../services/reception.service';
import {
  useOpdDoctors,
  buildOpdDoctorSelectOptions,
} from '../../hooks/useOpdDoctors';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { useTransferSuccess } from '../../context/TransferSuccessContext';
import { getClinicTodayYmd } from '../../utils/dateFilter';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

const shiftCalendarYmd = (ymd, deltaDays) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
};

const CALC_BADGE_STYLE = {
  UPCOMING: { background: 'var(--status-info-bg)', color: 'var(--status-info)', label: 'UPCOMING' },
  DUE_TODAY: { background: 'var(--status-warning-bg)', color: 'var(--status-warning)', label: 'DUE TODAY' },
  OVERDUE: { background: 'var(--status-danger-bg)', color: 'var(--status-danger)', label: 'OVERDUE' },
  CHECKED_IN: { background: 'var(--wf-waiting-bg)', color: 'var(--wf-waiting)', label: 'CHECKED IN' },
  IN_PROGRESS: { background: 'var(--status-info-bg)', color: 'var(--accent-primary)', label: 'IN PROGRESS' },
  COMPLETED: { background: 'var(--wf-completed-bg)', color: 'var(--wf-completed)', label: 'COMPLETED' },
  CANCELLED: { background: 'var(--status-danger-bg)', color: 'var(--status-danger)', label: 'CANCELLED' },
  NO_SHOW: { background: 'var(--status-danger-bg)', color: 'var(--status-danger)', label: 'NO SHOW' },
};

const ARRIVAL_LABEL = {
  EARLY: { label: 'Early Arrival', bg: 'var(--status-info-bg)', color: 'var(--status-info)' },
  ON_TIME: { label: 'On Time', bg: 'var(--wf-completed-bg)', color: 'var(--wf-completed)' },
  LATE: { label: 'Late / Overdue Arrival', bg: 'var(--status-warning-bg)', color: 'var(--status-warning)' },
};

const ACTIVE_STORED_STATUSES = ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'];

export default function AppointmentsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const socketCtx = useSocket();
  const [searchParams] = useSearchParams();
  const { showTransferSuccess } = useTransferSuccess();

  const role = user?.role || '';
  const isOpdDoctor = role === 'OPD_DOCTOR';
  const isReception = role === 'RECEPTIONIST';
  const isAdmin = role === 'SYSTEM_ADMIN';
  const canCheckInRole = isReception || isAdmin;
  const canDirectWorkflowRole = isOpdDoctor || isAdmin;

  const [appointments, setAppointments] = useState([]);
  const [apiDoctors, setApiDoctors] = useState([]);
  const {
    doctors,
    loading: doctorsLoading,
    error: doctorsError,
  } = useOpdDoctors({ fallbackDoctors: apiDoctors });
  const [counts, setCounts] = useState(null);
  const [todayBucket, setTodayBucket] = useState(() => getClinicTodayYmd());
  const [smsStatus, setSmsStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);
  const loadSeqRef = useRef(0);

  const todayIso = getClinicTodayYmd();
  const [filters, setFilters] = useState(() => ({
    q: searchParams.get('q') || '',
    status: searchParams.get('status') || 'ALL',
    preset: searchParams.get('preset') || 'ALL',
    date: searchParams.get('date') || todayIso,
    startDate: searchParams.get('startDate') || todayIso,
    endDate: searchParams.get('endDate') || todayIso,
    doctorId: searchParams.get('doctorId') || '',
  }));

  useEffect(() => {
    const nextStatus = searchParams.get('status');
    const nextQ = searchParams.get('q');
    const nextPreset = searchParams.get('preset');
    setFilters((prev) => ({
      ...prev,
      ...(nextStatus ? { status: nextStatus } : {}),
      ...(nextQ !== null ? { q: nextQ } : {}),
      ...(nextPreset ? { preset: nextPreset } : {}),
    }));
  }, [searchParams]);

  const [createOpen, setCreateOpen] = useState(false);
  const [patientQuery, setPatientQuery] = useState('');
  const [patientResults, setPatientResults] = useState([]);
  const [form, setForm] = useState({
    patientId: '',
    doctorId: '',
    appointmentDate: '', // Must be explicitly selected — never silently defaulted to today
    appointmentTime: '09:30',
    reason: '',
    notes: '',
    sendConfirmationSms: false,
  });

  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({
    doctorId: '',
    appointmentDate: '',
    appointmentTime: '',
    reason: '',
    notes: '',
  });

  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancellationReason, setCancellationReason] = useState('');

  const [checkInTarget, setCheckInTarget] = useState(null);
  const [checkInDoctorSearch, setCheckInDoctorSearch] = useState('');
  const [checkInForm, setCheckInForm] = useState({
    doctorId: '',
    priority: 'NORMAL',
    chiefComplaint: '',
  });
  const [checkInSubmitting, setCheckInSubmitting] = useState(false);
  const [checkInError, setCheckInError] = useState(null);
  const [checkInConflictVisit, setCheckInConflictVisit] = useState(null);

  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState(null);
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [cancelError, setCancelError] = useState(null);
  const [actionBusyId, setActionBusyId] = useState(null);

  const [directTarget, setDirectTarget] = useState(null);
  const [directMode, setDirectMode] = useState('consultation');
  const [directSubmitting, setDirectSubmitting] = useState(false);
  const [directError, setDirectError] = useState(null);

  const [topRightToasts, setTopRightToasts] = useState([]);
  const toastIdRef = useRef(0);

  const pushTopRightToast = useCallback(({ type = 'success', title, message, meta = [] }) => {
    const id = ++toastIdRef.current;
    setTopRightToasts((prev) => [{ id, type, title, message, meta }, ...prev].slice(0, 3));
    window.setTimeout(() => {
      setTopRightToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5200);
  }, []);

  const loadAppointments = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const res = await advancedService.listAppointments({
        q: filters.q?.trim() || undefined,
        status: filters.status || 'ALL',
        preset: filters.preset || 'ALL',
        date: filters.preset === 'CUSTOM_DATE' ? filters.date || undefined : undefined,
        startDate: filters.preset === 'CUSTOM_RANGE' ? filters.startDate || undefined : undefined,
        endDate: filters.preset === 'CUSTOM_RANGE' ? filters.endDate || undefined : undefined,
        timezone: 'Africa/Addis_Ababa',
        doctorId: filters.doctorId || undefined,
        limit: 100,
      });
      if (seq !== loadSeqRef.current) return;
      setAppointments(res.data?.appointments || []);
      setApiDoctors(res.data?.doctors || []);
      setCounts(res.data?.counts || null);
      if (res.data?.todayBucket) setTodayBucket(res.data.todayBucket);
      setSmsStatus(res.data?.smsStatus || null);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to load appointments.' });
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadAppointments();
  }, [loadAppointments]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadAppointments();
    socket.on('queue:updated', refresh);
    return () => socket.off('queue:updated', refresh);
  }, [socketCtx?.socket, loadAppointments]);

  const canManageRow = (r) => {
    if (r.status === 'COMPLETED' || r.status === 'CANCELLED') return false;
    if (isAdmin || isReception) return true;
    if (isOpdDoctor) return String(r.doctorId?._id || r.doctorId) === String(user?._id);
    return false;
  };

  const openCreateModal = async () => {
    setCreateOpen(true);
    setCreateError(null);
    setPatientQuery('');
    const defaultDoctorId =
      (isOpdDoctor && user?._id) || doctors[0]?._id || '';
    setForm({
      patientId: '',
      doctorId: defaultDoctorId,
      appointmentDate: '', // Force explicit date selection
      appointmentTime: '09:30',
      reason: '',
      notes: '',
      sendConfirmationSms: false,
    });
    try {
      const pRes = await receptionService.searchPatients({ limit: 20 });
      const list = pRes.patients || [];
      setPatientResults(list);
    } catch {
      // Ignore search error
    }
  };

  const searchPatientsInModal = async (term) => {
    setPatientQuery(term);
    try {
      const pRes = await receptionService.searchPatients({ q: term.trim() || undefined, limit: 25 });
      const list = pRes.patients || [];
      setPatientResults(list);
      if (term.trim() && list.length === 1) {
        setForm((p) => ({ ...p, patientId: list[0]._id }));
      }
    } catch {
      // Ignore
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (createSubmitting) return;
    if (!form.patientId) {
      setCreateError('Please select a patient before scheduling.');
      return;
    }
    if (!form.appointmentDate) {
      setCreateError('Please explicitly select an appointment date.');
      return;
    }
    setCreateSubmitting(true);
    setCreateError(null);
    try {
      await advancedService.createAppointment(form);
      setCreateOpen(false);
      setFeedback({ type: 'success', message: `Appointment scheduled for ${form.appointmentDate} at ${form.appointmentTime}.` });
      pushTopRightToast({
        type: 'success',
        title: 'APPOINTMENT SCHEDULED!',
        message: `Booked for ${form.appointmentDate} at ${form.appointmentTime} and synced live.`,
      });
      loadAppointments();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to book appointment.';
      console.error('[AppointmentsPage] createAppointment failed:', err.response?.status, err.response?.data || err.message);
      setCreateError(msg);
      pushTopRightToast({ type: 'danger', title: 'SCHEDULING FAILED', message: msg });
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleStatusChange = async (appt, status, extra = {}) => {
    if (actionBusyId) return;
    setActionBusyId(appt._id);
    try {
      await advancedService.updateAppointment(appt._id, { status, ...extra });
      setFeedback({ type: 'success', message: `Appointment ${appt.appointmentNumber} updated to ${status}.` });
      pushTopRightToast({
        type: 'success',
        title: 'APPOINTMENT UPDATED',
        message: `${appt.appointmentNumber} marked ${status}.`,
      });
      loadAppointments();
    } catch (err) {
      const msg = err.response?.data?.message || 'Status update failed.';
      console.error('[AppointmentsPage] updateAppointment failed:', err.response?.status, err.response?.data || err.message);
      setFeedback({ type: 'danger', message: msg });
      pushTopRightToast({ type: 'danger', title: 'UPDATE FAILED', message: msg });
    } finally {
      setActionBusyId(null);
    }
  };

  const openEditModal = (appt) => {
    setEditTarget(appt);
    setEditError(null);
    setEditForm({
      doctorId: appt.doctorId?._id || appt.doctorId || '',
      appointmentDate: appt.appointmentDate || '',
      appointmentTime: appt.appointmentTime || '09:30',
      reason: appt.reason || '',
      notes: appt.notes || '',
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editTarget || editSubmitting) return;
    if (!editForm.appointmentDate) {
      setEditError('Please select an appointment date.');
      return;
    }
    setEditSubmitting(true);
    setEditError(null);
    try {
      const slotChanged =
        editForm.appointmentDate !== editTarget.appointmentDate ||
        editForm.appointmentTime !== editTarget.appointmentTime;
      await advancedService.updateAppointment(editTarget._id, {
        doctorId: editForm.doctorId,
        appointmentDate: editForm.appointmentDate,
        appointmentTime: editForm.appointmentTime,
        reason: editForm.reason,
        notes: editForm.notes,
        ...(slotChanged ? { status: 'RESCHEDULED' } : {}),
      });
      setEditTarget(null);
      const msg = slotChanged
        ? `Appointment ${editTarget.appointmentNumber} rescheduled to ${editForm.appointmentDate} ${editForm.appointmentTime}.`
        : `Appointment ${editTarget.appointmentNumber} updated.`;
      setFeedback({ type: 'success', message: msg });
      pushTopRightToast({ type: 'success', title: slotChanged ? 'APPOINTMENT RESCHEDULED' : 'APPOINTMENT UPDATED', message: msg });
      loadAppointments();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to update appointment.';
      console.error('[AppointmentsPage] saveEdit failed:', err.response?.status, err.response?.data || err.message);
      setEditError(msg);
      pushTopRightToast({ type: 'danger', title: 'UPDATE FAILED', message: msg });
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleConfirmCancel = async (e) => {
    e.preventDefault();
    if (!cancelTarget || cancelSubmitting) return;
    setCancelSubmitting(true);
    setCancelError(null);
    try {
      await advancedService.updateAppointment(cancelTarget._id, {
        status: 'CANCELLED',
        cancellationReason: cancellationReason.trim() || undefined,
      });
      setCancelTarget(null);
      setCancellationReason('');
      setFeedback({ type: 'success', message: `Appointment ${cancelTarget.appointmentNumber} cancelled.` });
      pushTopRightToast({
        type: 'success',
        title: 'APPOINTMENT CANCELLED',
        message: `${cancelTarget.appointmentNumber} has been cancelled.`,
      });
      loadAppointments();
    } catch (err) {
      const msg = err.response?.data?.message || 'Cancellation failed.';
      console.error('[AppointmentsPage] cancel failed:', err.response?.status, err.response?.data || err.message);
      setCancelError(msg);
      pushTopRightToast({ type: 'danger', title: 'CANCELLATION FAILED', message: msg });
    } finally {
      setCancelSubmitting(false);
    }
  };

  const submitCheckIn = async ({ linkExistingVisit = false } = {}) => {
    if (!checkInTarget || checkInSubmitting) return;
    if (!checkInTarget.patientId?._id && !checkInTarget.patientId) {
      const msg = 'Appointment is missing a valid patient reference.';
      setCheckInError(msg);
      pushTopRightToast({ type: 'danger', title: 'REACTIVATION FAILED', message: msg });
      return;
    }
    setCheckInSubmitting(true);
    setCheckInError(null);
    try {
      const res = await advancedService.checkInAppointment(checkInTarget._id, {
        doctorId: checkInForm.doctorId || null,
        priority: checkInForm.priority,
        chiefComplaint: checkInForm.chiefComplaint,
        linkExistingVisit,
      });
      const timing =
        res.arrivalTiming ||
        (checkInTarget.appointmentDate > todayBucket
          ? 'EARLY'
          : checkInTarget.appointmentDate < todayBucket
          ? 'LATE'
          : 'ON_TIME');
      const patientName = checkInTarget.patientId?.fullName || 'Patient';
      const visitNum = res.visit?.visitNumber || '—';
      const tokenNum = res.visit?.tokenNumber ?? '—';
      const linked = Boolean(res.linkedExistingVisit);
      setCheckInTarget(null);
      setCheckInConflictVisit(null);
      setFeedback({
        type: 'success',
        message: linked
          ? `Linked ${checkInTarget.appointmentNumber} to ${patientName}'s active today visit ${visitNum} (Token #${tokenNum}, no duplicate queue entry).`
          : `Reactivated ${patientName} (${checkInTarget.patientId?.patientCode}) · ${timing} arrival · 0.00 ETB payment required · Sent to OPD (Token #${tokenNum}).`,
      });
      pushTopRightToast({
        type: 'success',
        title: linked ? 'LINKED TO ACTIVE OPD VISIT!' : 'CARD REACTIVATED & SENT TO OPD!',
        message: linked
          ? `${patientName}'s appointment is now linked to active visit ${visitNum} (Token #${tokenNum}) with zero duplicate queue entries.`
          : `${patientName} has been reactivated (0.00 ETB) and sent directly to the active OPD Doctor Queue.`,
        meta: [
          { label: 'Visit', value: visitNum },
          { label: 'Token', value: `#${tokenNum}` },
          { label: 'Payment', value: '0.00 ETB' },
        ],
      });
      showTransferSuccess({
        title: linked ? 'LINKED TO ACTIVE OPD VISIT!' : 'CARD REACTIVATED & SENT TO OPD!',
        description: linked
          ? `${patientName} linked to active encounter ${visitNum} (Token #${tokenNum}).`
          : `${patientName} queued in today's OPD (Token #${tokenNum}) with no registration payment required.`,
        meta: [
          { label: 'Patient', value: patientName },
          { label: 'Visit', value: visitNum },
          { label: 'Payment', value: '0.00 ETB' },
        ],
        dedupeKey: `appt-checkin:${checkInTarget._id}:${res.visit?._id || ''}`,
      });
      loadAppointments();
    } catch (err) {
      const data = err.response?.data;
      const msg = data?.message || err.message || 'Appointment check-in failed.';
      console.error('[AppointmentsPage] checkInAppointment failed:', err.response?.status, data || err.message);
      setCheckInError(msg);
      if (data?.errorCode === 'ACTIVE_VISIT_EXISTS' && data?.details?.existingVisitId) {
        setCheckInConflictVisit({
          _id: data.details.existingVisitId,
          visitNumber: data.details.existingVisitNumber,
          tokenNumber: data.details.existingTokenNumber,
          status: data.details.existingVisitStatus,
          assignedDoctorName: data.details.existingDoctorName,
        });
      }
      pushTopRightToast({
        type: 'danger',
        title: data?.errorCode === 'ACTIVE_VISIT_EXISTS' ? 'ACTIVE OPD VISIT EXISTS TODAY' : 'REACTIVATION FAILED',
        message: msg,
      });
    } finally {
      setCheckInSubmitting(false);
    }
  };

  const handleConfirmCheckIn = async (e) => {
    e.preventDefault();
    await submitCheckIn({ linkExistingVisit: false });
  };

  const handleConfirmDirectStart = async (modeOverride = null) => {
    if (!directTarget || directSubmitting) return;
    const selectedMode = modeOverride || directMode || 'consultation';
    setDirectSubmitting(true);
    setDirectError(null);
    try {
      const res = await advancedService.startAppointmentConsultation(directTarget._id, {
        mode: selectedMode,
        priority: 'NORMAL',
        chiefComplaint: directTarget.reason || '',
      });
      const patientName = directTarget.patientId?.fullName || 'Patient';
      const visitId = res.visit?._id;
      const visitNum = res.visit?.visitNumber || '—';
      setDirectTarget(null);
      showTransferSuccess({
        title: res.reusedExistingVisit ? 'ENCOUNTER RESUMED!' : 'DIRECT CONSULTATION STARTED!',
        description: `${patientName} opened directly in ${
          selectedMode === 'investigations'
            ? 'Investigation Requests'
            : selectedMode === 'vitals'
            ? 'Vital Signs'
            : 'Consultation & Diagnosis'
        }.`,
        meta: [
          { label: 'Visit', value: visitNum },
          { label: 'Status', value: 'IN_PROGRESS' },
        ],
        durationMs: 3000,
        dedupeKey: `appt-direct:${directTarget._id}:${visitId || ''}`,
      });
      loadAppointments();
      if (visitId) {
        navigate(`/opd/consultation/${visitId}?tab=${selectedMode}`);
      }
    } catch (err) {
      const msg = err.response?.data?.message || 'Unable to start direct consultation.';
      console.error('[AppointmentsPage] directStart failed:', err.response?.status, err.response?.data || err.message);
      setDirectError(msg);
      setFeedback({ type: 'danger', message: msg });
      pushTopRightToast({ type: 'danger', title: 'UNABLE TO START CONSULTATION', message: msg });
    } finally {
      setDirectSubmitting(false);
    }
  };

  const handleDispatchReminders = async () => {
    try {
      const res = await advancedService.dispatchReminders({
        withinHours: 48,
        sendSms: Boolean(smsStatus?.isConfigured),
      });
      setFeedback({
        type: 'success',
        message: `Dispatched ${res.dispatched?.length || 0} real-time appointment reminder(s).`,
      });
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Reminder dispatch failed.' });
    }
  };

  const getCheckInTimingHint = (appt) => {
    if (!appt?.appointmentDate) return null;
    if (todayBucket < appt.appointmentDate) return ARRIVAL_LABEL.EARLY;
    if (todayBucket > appt.appointmentDate) return ARRIVAL_LABEL.LATE;
    return ARRIVAL_LABEL.ON_TIME;
  };

  const columns = [
    { key: 'appointmentNumber', header: 'APT #', render: (r) => <code>{r.appointmentNumber}</code> },
    {
      key: 'patient',
      header: 'Patient',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{r.patientId?.fullName || '—'}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {r.patientId?.patientCode || '—'} · {r.patientId?.phone || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'doctor',
      header: 'Doctor',
      render: (r) => r.doctorId?.displayName || r.doctorId?.username || '—',
    },
    {
      key: 'slot',
      header: 'Date & Time',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.appointmentDate}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {r.appointmentTime || '—'} (EAT)
          </div>
        </div>
      ),
    },
    {
      key: 'reason',
      header: 'Reason / Notes',
      render: (r) => (
        <div>
          <div>{r.reason}</div>
          {r.notes && (
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
              {r.notes}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Schedule State / Stored Status',
      render: (r) => {
        const calcKey = r.calculatedStatus || r.status;
        const calcStyle = CALC_BADGE_STYLE[calcKey] || CALC_BADGE_STYLE.UPCOMING;
        const arrival = r.arrivalTiming ? ARRIVAL_LABEL[r.arrivalTiming] : null;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem', alignItems: 'flex-start' }}>
            <span
              className="glass-sidebar__badge"
              style={{ background: calcStyle.background, color: calcStyle.color, fontWeight: 700 }}
              title="Calculated schedule state (Africa/Addis_Ababa)"
            >
              {calcStyle.label}
            </span>
            <span
              style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}
              title="Stored database status"
            >
              Stored: <strong>{r.status}</strong>
            </span>
            {arrival && (
              <span className="glass-sidebar__badge" style={{ background: arrival.bg, color: arrival.color, fontSize: '0.67rem' }}>
                {arrival.label}
              </span>
            )}
            {r.linkedVisitNumber && (
              <span style={{ fontSize: '0.7rem', color: r.linkedVisitExpired ? 'var(--status-danger)' : 'var(--text-muted)' }}>
                Visit: <code>{r.linkedVisitNumber}</code>
                {r.linkedVisitExpired ? ' (EXPIRED)' : r.linkedVisitStatus ? ` (${r.linkedVisitStatus})` : ''}
              </span>
            )}
            {r.activeTodayVisit && ACTIVE_STORED_STATUSES.includes(r.status) && (
              <span
                className="glass-sidebar__badge"
                style={{ background: 'var(--status-warning-bg)', color: 'var(--status-warning)', fontSize: '0.67rem' }}
                title="Patient already has an active OPD visit today"
              >
                Active Today: {r.activeTodayVisit.visitNumber} (#{r.activeTodayVisit.tokenNumber})
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: t('common.actions'),
      render: (r) => {
        const isActive = ACTIVE_STORED_STATUSES.includes(r.status);
        const isOwnAppointment = String(r.doctorId?._id || r.doctorId) === String(user?._id);
        const allowManage = canManageRow(r) && r.status !== 'CHECKED_IN' && r.status !== 'IN_PROGRESS';
        const allowCheckIn = canCheckInRole && (r.canCheckIn ?? isActive);
        const allowReCheckIn = canCheckInRole && Boolean(r.canReCheckIn);
        const allowDirectStart =
          canDirectWorkflowRole &&
          (isAdmin || isOwnAppointment) &&
          (r.canStartDirect ?? (isActive || r.status === 'CHECKED_IN' || r.status === 'IN_PROGRESS'));
        const isResuming = r.canResumeDirect || r.status === 'IN_PROGRESS';
        return (
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {(allowCheckIn || allowReCheckIn) && (
              <GlassButton
                size="sm"
                leftIcon={allowReCheckIn ? <RefreshCw size={13} /> : <Send size={13} />}
                onClick={() => {
                  setCheckInTarget(r);
                  setCheckInError(null);
                  setCheckInConflictVisit(r.activeTodayVisit || null);
                  setCheckInDoctorSearch('');
                  setCheckInForm({
                    doctorId: r.doctorId?._id || doctors[0]?._id || '',
                    priority: 'NORMAL',
                    chiefComplaint: r.reason || '',
                  });
                }}
              >
                {allowReCheckIn ? 'Re-Check In & Send to OPD' : 'Reactivate Card & Send to OPD'}
              </GlassButton>
            )}
            {allowDirectStart && (
              <GlassButton
                size="sm"
                variant={isReception || isAdmin ? 'secondary' : 'primary'}
                leftIcon={<Stethoscope size={13} />}
                onClick={() => {
                  setDirectTarget(r);
                  setDirectMode('consultation');
                }}
              >
                {isResuming ? 'Resume Consultation / Investigation' : 'Start Consultation / Investigation'}
              </GlassButton>
            )}
            {isActive && r.status === 'SCHEDULED' && (isReception || isAdmin) && (
              <GlassButton
                size="sm"
                variant="secondary"
                disabled={actionBusyId === r._id}
                onClick={() => handleStatusChange(r, 'CONFIRMED')}
              >
                {actionBusyId === r._id ? 'Updating...' : 'Confirm'}
              </GlassButton>
            )}
            {isActive && allowManage && (
              <>
                <GlassButton
                  size="sm"
                  variant="ghost"
                  leftIcon={<Pencil size={13} />}
                  onClick={() => openEditModal(r)}
                >
                  Edit / Reschedule
                </GlassButton>
                {r.calculatedStatus === 'OVERDUE' && (isReception || isAdmin) && (
                  <GlassButton
                    size="sm"
                    variant="ghost"
                    onClick={() => handleStatusChange(r, 'NO_SHOW')}
                  >
                    No-Show
                  </GlassButton>
                )}
                <GlassButton
                  size="sm"
                  variant="ghost"
                  leftIcon={<Ban size={13} />}
                  onClick={() => {
                    setCancelTarget(r);
                    setCancellationReason('');
                  }}
                >
                  {t('common.cancel')}
                </GlassButton>
              </>
            )}
          </div>
        );
      },
    },
  ];

  const dateQuickPicks = [
    { label: 'Today', date: todayBucket },
    { label: 'Tomorrow', date: shiftCalendarYmd(todayBucket, 1) },
    { label: '+3 Days', date: shiftCalendarYmd(todayBucket, 3) },
    { label: '+1 Week', date: shiftCalendarYmd(todayBucket, 7) },
    { label: '+1 Month', date: shiftCalendarYmd(todayBucket, 30) },
  ];

  return (
    <PageContent>
      <PageHeader
        breadcrumb={['Clinic', t('nav.appointments')]}
        title={t('nav.appointments')}
        description="Schedule future/current follow-ups, track calculated vs stored status (Africa/Addis_Ababa), and reactivate returning patients to OPD with 0.00 ETB registration fee."
        badges={
          <span className="glass-sidebar__badge">
            SMS Gateway: {smsStatus?.isConfigured ? `${smsStatus.provider} Active` : 'Not Configured'}
          </span>
        }
        actions={
          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {(isReception || isAdmin) && (
              <GlassButton size="sm" variant="secondary" leftIcon={<BellRing size={15} />} onClick={handleDispatchReminders}>
                Send Upcoming Reminders
              </GlassButton>
            )}
            <GlassButton size="sm" leftIcon={<Plus size={15} />} onClick={openCreateModal}>
              Schedule Appointment
            </GlassButton>
          </div>
        }
      />

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      <GlassPanel>
        <div style={{ marginBottom: '1rem' }}>
          <AppointmentFilterBar
            filters={filters}
            onChange={setFilters}
            doctors={doctors}
            counts={counts}
          />
        </div>

        <GlassTable
          columns={columns}
          rows={appointments}
          rowKey="_id"
          emptyMessage={loading ? t('common.loading') : 'No appointments match the current filter.'}
        />
      </GlassPanel>

      {/* Schedule Appointment Modal (explicit date selection required) */}
      <GlassModal isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Schedule Patient Appointment">
        <form onSubmit={handleCreate} className="bmc-form">
          {createError && <GlassNotification type="danger" title="Scheduling Error" message={createError} />}
          <GlassInput
            label="Search Existing Patient"
            placeholder="Search by Patient ID (BMC-...), name, or phone..."
            value={patientQuery}
            onChange={(e) => searchPatientsInModal(e.target.value)}
            leftIcon={<Search size={14} />}
          />
          <GlassSelect
            label="Select Patient *"
            required
            value={form.patientId}
            onChange={(e) => setForm((p) => ({ ...p, patientId: e.target.value }))}
            options={[
              { value: '', label: '— Select a patient —' },
              ...patientResults.map((pt) => ({
                value: pt._id,
                label: `${pt.fullName} (${pt.patientCode}) · ${pt.phone || 'No phone'}`,
              })),
            ]}
          />
          <GlassSelect
            label="Assign OPD Doctor *"
            required
            value={form.doctorId}
            onChange={(e) => setForm((p) => ({ ...p, doctorId: e.target.value }))}
            options={buildOpdDoctorSelectOptions(doctors, {
              loading: doctorsLoading,
              error: doctorsError,
              includeGeneralQueue: false,
              placeholderLabel: '— Select OPD doctor —',
            })}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                <CalendarClock size={12} /> Quick date:
              </span>
              {dateQuickPicks.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, appointmentDate: qp.date }))}
                  className="glass-sidebar__badge"
                  style={{
                    cursor: 'pointer',
                    border: form.appointmentDate === qp.date ? '1px solid var(--accent-primary)' : '1px solid var(--glass-border)',
                    background: form.appointmentDate === qp.date ? 'var(--wf-new-bg)' : 'transparent',
                  }}
                >
                  {qp.label} ({qp.date})
                </button>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '0.7rem' }}>
              <GlassInput
                type="date"
                label="Appointment Date * (Africa/Addis_Ababa)"
                required
                value={form.appointmentDate}
                onChange={(e) => setForm((p) => ({ ...p, appointmentDate: e.target.value }))}
              />
              <GlassInput
                type="time"
                label="Appointment Time *"
                required
                value={form.appointmentTime}
                onChange={(e) => setForm((p) => ({ ...p, appointmentTime: e.target.value }))}
              />
            </div>
          </div>
          <GlassInput
            label="Appointment Reason *"
            required
            placeholder="e.g., Hypertension follow-up, Lab review..."
            value={form.reason}
            onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))}
          />
          <GlassInput
            label="Follow-up Notes (optional)"
            placeholder="Additional preparation or clinical notes..."
            value={form.notes}
            onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <GlassButton type="button" variant="ghost" disabled={createSubmitting} onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit" disabled={createSubmitting}>
              {createSubmitting ? 'Saving...' : t('common.save')}
            </GlassButton>
          </div>
        </form>
      </GlassModal>

      {/* Edit / Reschedule Modal */}
      <GlassModal
        isOpen={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Edit / Reschedule — ${editTarget?.appointmentNumber || ''}`}
      >
        <form onSubmit={handleSaveEdit} className="bmc-form">
          {editError && <GlassNotification type="danger" title="Update Error" message={editError} />}
          <GlassSelect
            label="Assigned OPD Doctor *"
            required
            value={editForm.doctorId}
            onChange={(e) => setEditForm((p) => ({ ...p, doctorId: e.target.value }))}
            options={buildOpdDoctorSelectOptions(doctors, {
              loading: doctorsLoading,
              error: doctorsError,
              includeGeneralQueue: false,
            })}
          />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '0.7rem' }}>
            <GlassInput
              type="date"
              label="Appointment Date *"
              required
              value={editForm.appointmentDate}
              onChange={(e) => setEditForm((p) => ({ ...p, appointmentDate: e.target.value }))}
            />
            <GlassInput
              type="time"
              label="Appointment Time *"
              required
              value={editForm.appointmentTime}
              onChange={(e) => setEditForm((p) => ({ ...p, appointmentTime: e.target.value }))}
            />
          </div>
          <GlassInput
            label="Reason *"
            required
            value={editForm.reason}
            onChange={(e) => setEditForm((p) => ({ ...p, reason: e.target.value }))}
          />
          <GlassInput
            label="Notes (optional)"
            value={editForm.notes}
            onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
          />
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Changing the date or time automatically sets stored status to <strong>RESCHEDULED</strong> and syncs Reception &amp; OPD in real time.
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <GlassButton type="button" variant="ghost" disabled={editSubmitting} onClick={() => setEditTarget(null)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit" disabled={editSubmitting}>
              {editSubmitting ? 'Saving...' : t('common.save')}
            </GlassButton>
          </div>
        </form>
      </GlassModal>

      {/* Cancel Appointment Modal */}
      <GlassModal
        isOpen={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title={`Cancel Appointment — ${cancelTarget?.appointmentNumber || ''}`}
      >
        {cancelTarget && (
          <form onSubmit={handleConfirmCancel} className="bmc-form">
            {cancelError && <GlassNotification type="danger" title="Cancellation Error" message={cancelError} />}
            <GlassNotification
              type="warning"
              message="Permissions: Reception & Admin may cancel scheduled clinic appointments; OPD Doctors may cancel only their own assigned appointments. Checked-in and completed appointments cannot be cancelled directly."
            />
            <div style={{ fontSize: '0.85rem' }}>
              <strong>Patient:</strong> {cancelTarget.patientId?.fullName} ({cancelTarget.patientId?.patientCode})<br />
              <strong>Slot:</strong> {cancelTarget.appointmentDate} at {cancelTarget.appointmentTime}
            </div>
            <GlassInput
              label="Cancellation Reason (optional)"
              placeholder="e.g., Patient requested reschedule / unable to attend..."
              value={cancellationReason}
              onChange={(e) => setCancellationReason(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <GlassButton type="button" variant="ghost" disabled={cancelSubmitting} onClick={() => setCancelTarget(null)}>
                Keep Appointment
              </GlassButton>
              <GlassButton type="submit" variant="danger" disabled={cancelSubmitting}>
                {cancelSubmitting ? 'Cancelling...' : 'Confirm Cancellation'}
              </GlassButton>
            </div>
          </form>
        )}
      </GlassModal>

      {/* Appointment Check-In / Reactivate & Send to OPD Modal */}
      <GlassModal
        isOpen={Boolean(checkInTarget)}
        onClose={() => {
          if (checkInSubmitting) return;
          setCheckInTarget(null);
          setCheckInError(null);
          setCheckInConflictVisit(null);
        }}
        title={`Reactivate Card & Send to OPD — ${checkInTarget?.patientId?.fullName || ''}`}
      >
        {checkInTarget && (
          <form onSubmit={handleConfirmCheckIn} className="bmc-form">
            {(() => {
              const timing = getCheckInTimingHint(checkInTarget);
              return (
                <GlassNotification
                  type={timing?.label === 'Late / Overdue Arrival' ? 'warning' : 'info'}
                  message={`Returning appointment (${timing?.label || 'Check-In'}) — allowed before, on, or after the scheduled date. Creates a new today visit using the existing permanent Patient ID with 0.00 ETB registration fee.`}
                />
              );
            })()}
            {checkInConflictVisit && (
              <GlassNotification
                type="warning"
                title="Active OPD Visit Already Exists Today"
                message={`Patient already has an active OPD encounter today: ${checkInConflictVisit.visitNumber} (Token #${checkInConflictVisit.tokenNumber}, Status: ${checkInConflictVisit.status}${checkInConflictVisit.assignedDoctorName ? `, Doctor: ${checkInConflictVisit.assignedDoctorName}` : ''}). To avoid duplicate active queue entries, link this appointment to that active visit.`}
              />
            )}
            {checkInError && !checkInConflictVisit && (
              <GlassNotification type="danger" title="Reactivation Failed" message={checkInError} />
            )}
            {checkInError && checkInConflictVisit && (
              <GlassNotification type="danger" title="Duplicate Queue Prevented" message={checkInError} />
            )}
            <div
              className="glass-surface"
              style={{
                padding: '0.75rem',
                borderRadius: '0.65rem',
                fontSize: '0.84rem',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))',
                gap: '0.4rem',
              }}
            >
              <div><strong>Card ID:</strong> <code>{checkInTarget.patientId?.patientCode}</code></div>
              <div><strong>APT #:</strong> <code>{checkInTarget.appointmentNumber}</code></div>
              <div><strong>Scheduled:</strong> {checkInTarget.appointmentDate} {checkInTarget.appointmentTime}</div>
              <div><strong>Clinic Today:</strong> {todayBucket}</div>
              <div style={{ gridColumn: '1 / -1' }}><strong>Reason:</strong> {checkInTarget.reason}</div>
            </div>
            <GlassInput
              label="Search OPD Doctor"
              placeholder="Filter OPD doctors..."
              value={checkInDoctorSearch}
              onChange={(e) => setCheckInDoctorSearch(e.target.value)}
              leftIcon={<Search size={14} />}
            />
            <GlassSelect
              label="Send To OPD Doctor *"
              value={checkInForm.doctorId}
              onChange={(e) => setCheckInForm((p) => ({ ...p, doctorId: e.target.value }))}
              options={buildOpdDoctorSelectOptions(doctors, {
                search: checkInDoctorSearch,
                loading: doctorsLoading,
                error: doctorsError,
                includeGeneralQueue: false,
              })}
            />
            <GlassSelect
              label="Priority"
              value={checkInForm.priority}
              onChange={(e) => setCheckInForm((p) => ({ ...p, priority: e.target.value }))}
              options={[
                { value: 'NORMAL', label: 'NORMAL' },
                { value: 'URGENT', label: 'URGENT' },
                { value: 'EMERGENCY', label: 'EMERGENCY' },
              ]}
            />
            <GlassInput
              label="Visit / Chief Complaint"
              value={checkInForm.chiefComplaint}
              onChange={(e) => setCheckInForm((p) => ({ ...p, chiefComplaint: e.target.value }))}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', flexWrap: 'wrap' }}>
              <GlassButton
                type="button"
                variant="ghost"
                disabled={checkInSubmitting}
                onClick={() => {
                  setCheckInTarget(null);
                  setCheckInError(null);
                  setCheckInConflictVisit(null);
                }}
              >
                {t('common.cancel')}
              </GlassButton>
              {checkInConflictVisit ? (
                <GlassButton
                  type="button"
                  disabled={checkInSubmitting}
                  leftIcon={checkInSubmitting ? <Loader2 size={14} className="spin" /> : <Link2 size={14} />}
                  onClick={() => submitCheckIn({ linkExistingVisit: true })}
                >
                  {checkInSubmitting
                    ? 'Linking...'
                    : `Link to Active Visit (${checkInConflictVisit.visitNumber})`}
                </GlassButton>
              ) : (
                <GlassButton
                  type="submit"
                  disabled={checkInSubmitting}
                  leftIcon={checkInSubmitting ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
                >
                  {checkInSubmitting ? 'Reactivating...' : 'Reactivate Card & Send to OPD'}
                </GlassButton>
              )}
            </div>
          </form>
        )}
      </GlassModal>

      {/* Authorized Direct OPD Workflow Modal */}
      <GlassModal
        isOpen={Boolean(directTarget)}
        onClose={() => {
          if (directSubmitting) return;
          setDirectTarget(null);
          setDirectError(null);
        }}
        title={`Start Consultation / Investigation — ${directTarget?.patientId?.fullName || ''}`}
      >
        {directTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <GlassNotification
              type="info"
              message="Authorized direct OPD workflow: opens or reactivates today's encounter (0.00 ETB registration fee, no duplicate queue entry or consultation) and sets appointment status to IN_PROGRESS."
            />
            {directError && <GlassNotification type="danger" title="Unable to Start Consultation" message={directError} />}
            <div
              className="glass-surface"
              style={{
                padding: '0.75rem',
                borderRadius: '0.65rem',
                fontSize: '0.84rem',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))',
                gap: '0.4rem',
              }}
            >
              <div><strong>Patient ID:</strong> <code>{directTarget.patientId?.patientCode}</code></div>
              <div><strong>APT #:</strong> <code>{directTarget.appointmentNumber}</code></div>
              <div><strong>Scheduled:</strong> {directTarget.appointmentDate} {directTarget.appointmentTime}</div>
              <div><strong>Current Status:</strong> {directTarget.status}</div>
              <div style={{ gridColumn: '1 / -1' }}><strong>Reason:</strong> {directTarget.reason}</div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.6rem' }}>
              <GlassButton
                type="button"
                disabled={directSubmitting}
                leftIcon={<Stethoscope size={15} />}
                onClick={() => handleConfirmDirectStart('consultation')}
              >
                Consultation &amp; Diagnosis
              </GlassButton>
              <GlassButton
                type="button"
                variant="secondary"
                disabled={directSubmitting}
                leftIcon={<FlaskConical size={15} />}
                onClick={() => handleConfirmDirectStart('investigations')}
              >
                Investigation Request
              </GlassButton>
              <GlassButton
                type="button"
                variant="ghost"
                disabled={directSubmitting}
                leftIcon={<Activity size={15} />}
                onClick={() => handleConfirmDirectStart('vitals')}
              >
                Vital Signs
              </GlassButton>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <GlassButton
                type="button"
                variant="ghost"
                disabled={directSubmitting}
                onClick={() => setDirectTarget(null)}
              >
                {t('common.cancel')}
              </GlassButton>
            </div>
          </div>
        )}
      </GlassModal>

      {/* Top-Right Animated Success & Error Notifications */}
      {topRightToasts.length > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="payment-toast-container" aria-label="Appointment notifications" data-testid="appointment-toast-container">
            {topRightToasts.map((toast) => {
              const isDanger = toast.type === 'danger';
              return (
                <div
                  key={toast.id}
                  className="payment-toast-card"
                  role={isDanger ? 'alert' : 'status'}
                  aria-live={isDanger ? 'assertive' : 'polite'}
                  style={
                    isDanger
                      ? {
                          borderColor: 'rgba(239, 68, 68, 0.72)',
                          boxShadow:
                            '0 20px 50px rgba(0,0,0,0.48), 0 0 0 1px rgba(248,113,113,0.22) inset, 0 0 28px rgba(239,68,68,0.28)',
                        }
                      : undefined
                  }
                >
                  <div className="payment-toast-accent-glow" aria-hidden="true" />
                  <div className="payment-toast-header">
                    <div
                      className="payment-toast-icon-wrap"
                      aria-hidden="true"
                      style={isDanger ? { background: 'rgba(239, 68, 68, 0.18)', color: '#f87171' } : undefined}
                    >
                      {isDanger ? <AlertTriangle size={22} strokeWidth={2.4} /> : <CheckCircle2 size={22} strokeWidth={2.5} />}
                    </div>
                    <div className="payment-toast-heading">
                      <span
                        className="payment-toast-title"
                        style={isDanger ? { color: '#fca5a5' } : undefined}
                      >
                        {toast.title}
                      </span>
                      <p className="payment-toast-summary">{toast.message}</p>
                    </div>
                    <button
                      type="button"
                      className="payment-toast-close"
                      aria-label="Close notification"
                      onClick={() => setTopRightToasts((prev) => prev.filter((item) => item.id !== toast.id))}
                    >
                      <X size={16} />
                    </button>
                  </div>
                  {toast.meta?.length > 0 && (
                    <div className="payment-toast-meta" style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginTop: '0.5rem', fontSize: '0.76rem' }}>
                      {toast.meta.map((m) => (
                        <span key={m.label} className="glass-sidebar__badge">
                          {m.label}: <strong>{m.value}</strong>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>,
          document.body
        )}
    </PageContent>
  );
}
