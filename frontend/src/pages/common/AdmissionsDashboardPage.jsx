import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BedDouble,
  Search,
  RefreshCw,
  Stethoscope,
  CreditCard,
  LogOut,
  Plus,
  Settings,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Eye,
  CalendarPlus,
  Calculator,
  Send,
  ShieldAlert,
  FileDown,
  Printer,
} from 'lucide-react';
import {
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassModal,
  GlassNotification,
} from '../../components/glass';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import { admissionService } from '../../services/admission.service';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  A4FinancialPrintHeader,
  A4FinancialPrintFooter,
  A4OrientationSelector,
  triggerA4BrowserPrint,
} from '../../components/print/A4FinancialPrintHeader';

const STATUS_TABS = [
  { key: 'ACTIVE', label: 'Currently Admitted' },
  { key: 'PAYMENT_PENDING', label: 'Pending Payments' },
  { key: 'OVERDUE', label: 'Overdue Discharge' },
  { key: 'DISCHARGED', label: 'Discharged' },
  { key: 'ALL', label: 'All Records' },
];

const normalizeStatusTab = (raw) => {
  const val = String(raw || '').trim().toUpperCase();
  if (val === 'PENDING' || val === 'PENDING_PAYMENTS' || val === 'PAYMENT_PENDING') {
    return 'PAYMENT_PENDING';
  }
  if (['ACTIVE', 'OVERDUE', 'DISCHARGED', 'ALL'].includes(val)) {
    return val;
  }
  return 'ACTIVE';
};

export default function AdmissionsDashboardPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const socketCtx = useSocket();

  const role = user?.role || '';
  const isAdmin = ['SYSTEM_ADMIN', 'DEVELOPER'].includes(role);
  const isOpd = role === 'OPD_DOCTOR' || isAdmin;
  const isReception = role === 'RECEPTIONIST' || isAdmin;

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printOrientation, setPrintOrientation] = useState('landscape');
  const [feedback, setFeedback] = useState(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState(() =>
    normalizeStatusTab(searchParams.get('status') || searchParams.get('tab'))
  );
  const [data, setData] = useState({
    admissions: [],
    summary: {
      currentlyAdmittedCount: 0,
      availableBedsCount: 0,
      occupiedBedsCount: 0,
      reservedBedsCount: 0,
      maintenanceBedsCount: 0,
      totalBedsCount: 0,
      pendingPaymentCount: 0,
      expectedDischargeTodayCount: 0,
      overdueDischargeCount: 0,
      totalPendingBalance: 0,
      dailyBedPrice: 400,
      currency: 'ETB',
    },
    rooms: [],
  });

  // Room/Bed management modal (Admin)
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [roomForm, setRoomForm] = useState({
    roomNumber: '',
    name: '',
    wardType: 'GENERAL',
    floor: 'Ground Floor',
    initialBedsCount: '2',
  });
  const [bedForm, setBedForm] = useState({
    roomId: '',
    bedNumber: '',
  });

  // View Admission Details Modal
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState(null);

  // Extend Stay Modal
  const [extendTarget, setExtendTarget] = useState(null);
  const [extendForm, setExtendForm] = useState({
    additionalDays: '1',
    reason: '',
  });

  // Discharge / Admin Override Modal
  const [dischargeTarget, setDischargeTarget] = useState(null);
  const [dischargeForm, setDischargeForm] = useState({
    dischargeNotes: '',
    adminOverride: false,
    overrideReason: '',
  });

  const handleSelectStatus = useCallback(
    (nextStatus) => {
      const normalized = normalizeStatusTab(nextStatus);
      setStatus(normalized);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('status', normalized);
        next.delete('tab');
        return next;
      }, { replace: true });
    },
    [setSearchParams]
  );

  // Sync if URL query parameter changes externally (e.g., clicking Admin Overview card)
  useEffect(() => {
    const paramStatus = searchParams.get('status') || searchParams.get('tab');
    if (paramStatus) {
      const normalized = normalizeStatusTab(paramStatus);
      if (normalized !== status) {
        setStatus(normalized);
      }
    }
  }, [searchParams, status]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await admissionService.listAdmissions({
        q: q.trim() || undefined,
        status,
        limit: 80,
      });
      setData(res || { admissions: [], summary: {}, rooms: [] });
      if (!bedForm.roomId && res?.rooms?.[0]?._id) {
        setBedForm((p) => ({ ...p, roomId: res.rooms[0]._id }));
      }
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load clinic admissions.',
      });
    } finally {
      setLoading(false);
    }
  }, [q, status, bedForm.roomId]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadDashboard();
    socket.on('admission:created', refresh);
    socket.on('admission:updated', refresh);
    socket.on('admission:paid', refresh);
    socket.on('admission:discharged', refresh);
    socket.on('admission:bed_updated', refresh);
    return () => {
      socket.off('admission:created', refresh);
      socket.off('admission:updated', refresh);
      socket.off('admission:paid', refresh);
      socket.off('admission:discharged', refresh);
      socket.off('admission:bed_updated', refresh);
    };
  }, [socketCtx?.socket, loadDashboard]);

  const handleCreateRoom = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await admissionService.createRoom({
        roomNumber: roomForm.roomNumber.trim(),
        name: roomForm.name.trim(),
        wardType: roomForm.wardType,
        floor: roomForm.floor.trim(),
        initialBedsCount: Number(roomForm.initialBedsCount || 0),
      });
      setRoomForm({ roomNumber: '', name: '', wardType: 'GENERAL', floor: 'Ground Floor', initialBedsCount: '2' });
      setFeedback({ type: 'success', message: 'Clinic room and beds created.' });
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to create room.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateBed = async (e) => {
    e.preventDefault();
    if (!bedForm.roomId || !bedForm.bedNumber.trim() || submitting) return;
    setSubmitting(true);
    try {
      await admissionService.createBed({
        roomId: bedForm.roomId,
        bedNumber: bedForm.bedNumber.trim(),
      });
      setBedForm((p) => ({ ...p, bedNumber: '' }));
      setFeedback({ type: 'success', message: 'Clinic bed added.' });
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to add bed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleBedStatus = async (bed, nextStatus) => {
    setSubmitting(true);
    try {
      await admissionService.updateBedStatus(bed._id, { status: nextStatus });
      setFeedback({ type: 'success', message: `Bed ${bed.code} updated to ${nextStatus}.` });
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Unable to update bed status.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenDetail = async (adm) => {
    setDetailModalOpen(true);
    setDetailLoading(true);
    setSelectedDetail({ admission: adm, payments: [], prescriptions: [] });
    try {
      const detail = await admissionService.getAdmissionById(adm._id);
      if (detail?.admission) {
        setSelectedDetail(detail);
      }
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to load full admission details.',
      });
    } finally {
      setDetailLoading(false);
    }
  };

  const handleOpenExtend = (adm) => {
    setExtendTarget(adm);
    setExtendForm({
      additionalDays: '1',
      reason: 'Continued clinical observation',
    });
  };

  const handleSubmitExtend = async (e) => {
    e.preventDefault();
    if (!extendTarget || submitting) return;
    const days = Number(extendForm.additionalDays);
    if (!Number.isInteger(days) || days < 1) {
      setFeedback({ type: 'danger', message: 'Additional days must be a whole number (at least 1).' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await admissionService.extendAdmission(extendTarget._id, {
        additionalDays: days,
        reason: extendForm.reason.trim() || 'Clinical stay extension',
      });
      const updated = res?.admission;
      setExtendTarget(null);
      setFeedback({
        type: 'success',
        message: `Stay extended by ${days} day(s) for ${extendTarget.admissionNumber}. Updated total: ${Number(updated?.totalAdmissionFee ?? 0).toFixed(2)} ${updated?.currencySnapshot || 'ETB'} (Balance: ${Number(updated?.remainingBalance ?? 0).toFixed(2)}).`,
      });
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to extend stay.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecalculateCharges = async (adm) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await admissionService.recalculateCharges(adm._id);
      const updated = res?.admission;
      setFeedback({
        type: 'success',
        message: `Recalculated ${adm.admissionNumber}: ${updated?.billableDays ?? adm.billableDays} day(s) · Total ${Number(updated?.totalAdmissionFee ?? adm.totalAdmissionFee).toFixed(2)} ${updated?.currencySnapshot || adm.currencySnapshot} · Balance ${Number(updated?.remainingBalance ?? adm.remainingBalance).toFixed(2)}.`,
      });
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to recalculate bed charges.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendToReception = async (adm) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await admissionService.sendToReceptionForPayment(adm._id, {});
      const updated = res?.admission;
      setFeedback({
        type: 'success',
        message: `Sent ${adm.patientId?.fullName || adm.admissionNumber} to Reception Cashier for bed payment (${Number(updated?.remainingBalance ?? adm.remainingBalance).toFixed(2)} ${updated?.currencySnapshot || adm.currencySnapshot}).`,
      });
      await loadDashboard();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to send admission to Reception for payment.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenDischarge = (adm) => {
    const unpaid = Number(adm.remainingBalance || 0) > 0;
    setDischargeTarget(adm);
    setDischargeForm({
      dischargeNotes: '',
      adminOverride: unpaid && isAdmin,
      overrideReason: '',
    });
  };

  const handleSubmitDischarge = async (e) => {
    e.preventDefault();
    if (!dischargeTarget || submitting) return;
    const unpaid = Number(dischargeTarget.remainingBalance || 0) > 0;
    if (unpaid && (!isAdmin || !dischargeForm.adminOverride)) {
      setFeedback({
        type: 'danger',
        message: 'Outstanding bed payment must be settled before discharge (or use authorized Admin Override).',
      });
      return;
    }
    if (unpaid && dischargeForm.overrideReason.trim().length < 5) {
      setFeedback({
        type: 'danger',
        message: 'Admin discharge override requires a reason (at least 5 characters).',
      });
      return;
    }

    setSubmitting(true);
    try {
      await admissionService.confirmDischarge(dischargeTarget._id, {
        dischargeNotes: dischargeForm.dischargeNotes.trim() || undefined,
        adminOverride: unpaid && isAdmin && dischargeForm.adminOverride,
        overrideReason: unpaid ? dischargeForm.overrideReason.trim() : undefined,
      });
      setFeedback({
        type: 'success',
        message: unpaid
          ? `Discharged ${dischargeTarget.patientId?.fullName || 'patient'} via Admin Override. Bed ${dischargeTarget.bedCodeSnapshot} is now Available and the unpaid balance remains tracked under Pending Payments.`
          : `Discharged ${dischargeTarget.patientId?.fullName || 'patient'} (${dischargeTarget.admissionNumber}). Bed ${dischargeTarget.bedCodeSnapshot} is now Available.`,
      });
      setDischargeTarget(null);
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Unable to discharge patient.' });
    } finally {
      setSubmitting(false);
    }
  };

  const s = data.summary || {};
  const currency = s.currency || 'ETB';
  const getInvoiceId = (adm) => adm?.invoiceId?._id || (typeof adm?.invoiceId === 'string' ? adm.invoiceId : null);

  const handleExportFinancialPdf = async () => {
    setExportingPdf(true);
    try {
      const blob = await admissionService.downloadFinancialReportPdf({
        q: q.trim() || undefined,
        status,
        orientation: printOrientation,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bethzatha-clinic-admission-financial-report-${String(status || 'all').toLowerCase()}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to export Clinic Admission Financial PDF.',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[isAdmin ? 'Admin' : isOpd ? 'OPD Doctor' : 'Reception', 'Clinic Admissions & Beds']}
        title="Clinic Admission & Bed Management"
        description="Track admitted patients, bed availability, stay extensions, pending bed admission payments, and discharge releases."
        actions={
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {isAdmin && (
              <>
                <A4OrientationSelector value={printOrientation} onChange={setPrintOrientation} />
                <GlassButton
                  size="sm"
                  variant="secondary"
                  leftIcon={<Printer size={14} />}
                  onClick={() => triggerA4BrowserPrint(printOrientation)}
                >
                  Print Report
                </GlassButton>
                <GlassButton
                  size="sm"
                  variant="primary"
                  leftIcon={<FileDown size={14} />}
                  loading={exportingPdf}
                  onClick={handleExportFinancialPdf}
                >
                  Financial PDF
                </GlassButton>
                <GlassButton
                  size="sm"
                  variant="secondary"
                  leftIcon={<Plus size={14} />}
                  onClick={() => setRoomModalOpen(true)}
                >
                  Rooms &amp; Beds
                </GlassButton>
                <GlassButton
                  size="sm"
                  variant="secondary"
                  leftIcon={<Settings size={14} />}
                  onClick={() => navigate('/admin/settings?tab=admissions')}
                >
                  Bed Pricing ({Number(s.dailyBedPrice ?? 400).toFixed(0)} {currency}/day)
                </GlassButton>
              </>
            )}
            <GlassButton size="sm" variant="ghost" leftIcon={<RefreshCw size={14} />} onClick={loadDashboard}>
              Refresh
            </GlassButton>
          </div>
        }
      />

      {feedback && (
        <GlassNotification
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* KPI Summary Cards — Clickable to filter */}
      <div className="a4-print-report">
        <A4FinancialPrintHeader
          reportTitle="Clinic Admission Financial Report"
          subtitle="Inpatient Bed Occupancy, Stay Billing, Collected Payments & Pending Balances"
          period={`Live Ledger · Filter: ${status}`}
          branch="Main Clinic"
          filtersSummary={q.trim() ? `Search: "${q.trim()}"` : `Status Tab: ${status}`}
        />
      <div className="adm-kpi-grid" data-testid="admissions-kpi-grid">
        <button
          type="button"
          className="glass-surface adm-metric-box"
          style={{ textAlign: 'left', cursor: 'pointer', border: status === 'ACTIVE' ? '1px solid #2dd4bf' : undefined }}
          onClick={() => handleSelectStatus('ACTIVE')}
        >
          <span className="adm-metric-box__label">Currently Admitted</span>
          <span className="adm-metric-box__value tabular-nums" data-testid="kpi-currently-admitted" style={{ fontSize: '1.3rem', color: '#2dd4bf' }}>
            {s.currentlyAdmittedCount ?? 0}
          </span>
        </button>
        <div className="glass-surface adm-metric-box">
          <span className="adm-metric-box__label">Available Beds</span>
          <span className="adm-metric-box__value tabular-nums" style={{ fontSize: '1.3rem', color: 'var(--status-success)' }}>
            {s.availableBedsCount ?? 0} / {s.totalBedsCount ?? 0}
          </span>
        </div>
        <div className="glass-surface adm-metric-box">
          <span className="adm-metric-box__label">Occupied / Reserved</span>
          <span className="adm-metric-box__value tabular-nums" style={{ fontSize: '1.3rem' }}>
            {s.occupiedBedsCount ?? 0} / {s.reservedBedsCount ?? 0}
          </span>
        </div>
        <button
          type="button"
          className="glass-surface adm-metric-box"
          style={{ textAlign: 'left', cursor: 'pointer', border: status === 'PAYMENT_PENDING' ? '1px solid var(--status-warning)' : undefined }}
          onClick={() => handleSelectStatus('PAYMENT_PENDING')}
        >
          <span className="adm-metric-box__label">Pending Bed Payments</span>
          <span className="adm-metric-box__value tabular-nums" data-testid="kpi-pending-count" style={{ fontSize: '1.3rem', color: 'var(--status-warning)' }}>
            {s.pendingPaymentCount ?? 0}
          </span>
        </button>
        <button
          type="button"
          className="glass-surface adm-metric-box"
          style={{ textAlign: 'left', cursor: 'pointer', border: status === 'OVERDUE' ? '1px solid var(--status-danger)' : undefined }}
          onClick={() => handleSelectStatus('OVERDUE')}
        >
          <span className="adm-metric-box__label">Discharge Today / Overdue</span>
          <span
            className="adm-metric-box__value tabular-nums"
            style={{
              fontSize: '1.3rem',
              color: (s.overdueDischargeCount || 0) > 0 ? 'var(--status-danger)' : 'var(--text-primary)',
            }}
          >
            {s.expectedDischargeTodayCount ?? 0} / {s.overdueDischargeCount ?? 0}
          </span>
        </button>
        <button
          type="button"
          className="glass-surface adm-metric-box"
          style={{ textAlign: 'left', cursor: 'pointer', border: status === 'PAYMENT_PENDING' ? '1px solid var(--status-warning)' : undefined }}
          onClick={() => handleSelectStatus('PAYMENT_PENDING')}
        >
          <span className="adm-metric-box__label">Pending Bed Balance</span>
          <span className="adm-metric-box__value tabular-nums" data-testid="kpi-pending-balance" style={{ fontSize: '1.15rem', color: 'var(--status-warning)' }}>
            {Number(s.totalPendingBalance || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })} {currency}
          </span>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <GlassPanel>
        <div className="a4-no-print" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginBottom: '0.7rem' }}>
          <div className="admin-settings-tabs">
            {STATUS_TABS.map((tItem) => {
              const badgeCount =
                tItem.key === 'ACTIVE'
                  ? s.currentlyAdmittedCount
                  : tItem.key === 'PAYMENT_PENDING'
                    ? s.pendingPaymentCount
                    : tItem.key === 'OVERDUE'
                      ? s.overdueDischargeCount
                      : null;
              return (
                <GlassButton
                  key={tItem.key}
                  size="sm"
                  variant={status === tItem.key ? 'primary' : 'secondary'}
                  onClick={() => handleSelectStatus(tItem.key)}
                >
                  {tItem.label}
                  {typeof badgeCount === 'number' ? ` (${badgeCount})` : ''}
                </GlassButton>
              );
            })}
          </div>
          <GlassInput
            placeholder="Search by patient name, Patient ID (BMC-...), Admission ID (ADM-...), room #, or bed #..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            leftIcon={<Search size={15} />}
          />
        </div>

        {loading ? (
          <ClinicLoadingAnimation variant="inline" label="Loading admissions" />
        ) : (
          <GlassTable
            columns={[
              {
                key: 'admissionNumber',
                header: 'Admission #',
                render: (r) => (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                    <code>{r.admissionNumber}</code>
                    {r.isOverdue && (
                      <span
                        style={{
                          fontSize: '0.7rem',
                          color: 'var(--status-danger)',
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.2rem',
                        }}
                      >
                        <AlertTriangle size={11} /> Overdue
                      </span>
                    )}
                    {r.admissionStatus === 'DISCHARGED' && Number(r.remainingBalance || 0) > 0 && (
                      <span
                        style={{
                          fontSize: '0.68rem',
                          color: 'var(--status-warning)',
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.2rem',
                        }}
                      >
                        <ShieldAlert size={11} /> Discharged w/ Balance
                      </span>
                    )}
                  </div>
                ),
              },
              {
                key: 'patient',
                header: 'Patient',
                render: (r) => (
                  <div>
                    <strong>{r.patientId?.fullName || '—'}</strong>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      <code>{r.patientId?.patientCode || ''}</code>
                    </div>
                  </div>
                ),
              },
              {
                key: 'roomBed',
                header: 'Room / Bed',
                render: (r) => (
                  <span className="glass-sidebar__badge">
                    <BedDouble size={12} style={{ marginRight: '0.25rem' }} />
                    {r.roomNumberSnapshot} / {r.bedNumberSnapshot}
                  </span>
                ),
              },
              {
                key: 'stay',
                header: 'Stay & Discharge',
                render: (r) => (
                  <div style={{ fontSize: '0.75rem', lineHeight: 1.4 }}>
                    <div>In: {r.admittedAt ? new Date(r.admittedAt).toLocaleString() : '—'}</div>
                    <div style={{ color: r.isOverdue ? 'var(--status-danger)' : 'var(--text-muted)' }}>
                      Exp: {r.expectedDischargeAt ? new Date(r.expectedDischargeAt).toLocaleString() : '—'}
                    </div>
                    {r.actualDischargeAt && (
                      <div style={{ color: 'var(--status-success)' }}>
                        Out: {new Date(r.actualDischargeAt).toLocaleString()}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                key: 'billing',
                header: 'Bed Billing',
                render: (r) => {
                  const cur = r.currencySnapshot || currency;
                  const total = Number(r.totalAdmissionFee || 0);
                  const paid = Number(r.amountPaid || 0);
                  const balance = Number(r.remainingBalance || 0);
                  return (
                    <div style={{ fontSize: '0.76rem', lineHeight: 1.45 }} className="tabular-nums">
                      <div>
                        <strong>{r.billableDays}d</strong> × {Number(r.dailyRateSnapshot || 0).toFixed(0)} {cur} ={' '}
                        <strong>{total.toFixed(2)} {cur}</strong>
                      </div>
                      <div style={{ color: 'var(--text-muted)' }}>
                        Paid: <strong style={{ color: 'var(--status-success)' }}>{paid.toFixed(2)} {cur}</strong>
                      </div>
                      <div style={{ color: balance > 0 ? 'var(--status-warning)' : 'var(--status-success)', fontWeight: 700 }}>
                        Balance: {balance.toFixed(2)} {cur}
                      </div>
                    </div>
                  );
                },
              },
              {
                key: 'status',
                header: 'Status',
                render: (r) => (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                    <span className="glass-sidebar__badge">{r.admissionStatus}</span>
                    <span
                      className="glass-sidebar__badge"
                      style={
                        r.paymentStatus === 'PAID'
                          ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
                          : { background: 'var(--status-warning-bg)', color: 'var(--status-warning)' }
                      }
                    >
                      {r.paymentStatus}
                    </span>
                  </div>
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                render: (r) => {
                  const balance = Number(r.remainingBalance || 0);
                  const invId = getInvoiceId(r);
                  const isActiveStay = !['DISCHARGED', 'CANCELLED'].includes(r.admissionStatus);
                  return (
                    <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                      <GlassButton
                        size="sm"
                        variant="ghost"
                        leftIcon={<Eye size={13} />}
                        onClick={() => handleOpenDetail(r)}
                      >
                        View
                      </GlassButton>
                      {isOpd && isActiveStay && (
                        <>
                          <GlassButton
                            size="sm"
                            variant="secondary"
                            leftIcon={<CalendarPlus size={13} />}
                            disabled={submitting}
                            onClick={() => handleOpenExtend(r)}
                          >
                            Extend Stay
                          </GlassButton>
                          <GlassButton
                            size="sm"
                            variant="ghost"
                            leftIcon={<Calculator size={13} />}
                            disabled={submitting}
                            onClick={() => handleRecalculateCharges(r)}
                            title="Recalculate billable days and sync invoice balance"
                          >
                            Recalculate
                          </GlassButton>
                        </>
                      )}
                      {isOpd && isActiveStay && balance > 0 && (
                        <GlassButton
                          size="sm"
                          variant="secondary"
                          leftIcon={<Send size={13} />}
                          disabled={submitting}
                          onClick={() => handleSendToReception(r)}
                        >
                          Send to Reception
                        </GlassButton>
                      )}
                      {isReception && balance > 0 && invId && (
                        <GlassButton
                          size="sm"
                          leftIcon={<CreditCard size={13} />}
                          onClick={() =>
                            navigate(`/reception/cashier?category=BED_ADMISSION&invoiceId=${invId}`)
                          }
                        >
                          Process Payment
                        </GlassButton>
                      )}
                      {isOpd && (r.visitId?._id || r.visitId) && (
                        <GlassButton
                          size="sm"
                          variant="ghost"
                          leftIcon={<Stethoscope size={13} />}
                          onClick={() =>
                            navigate(`/opd/consultation/${r.visitId?._id || r.visitId}?tab=admission`)
                          }
                        >
                          Consultation
                        </GlassButton>
                      )}
                      {isOpd && isActiveStay && (balance <= 0 || isAdmin) && (
                        <GlassButton
                          size="sm"
                          variant="secondary"
                          leftIcon={<LogOut size={13} />}
                          disabled={submitting}
                          onClick={() => handleOpenDischarge(r)}
                        >
                          {balance > 0 ? 'Discharge (Override)' : 'Discharge'}
                        </GlassButton>
                      )}
                    </div>
                  );
                },
              },
            ]}
            rows={data.admissions || []}
            rowKey="_id"
            emptyMessage={
              status === 'PAYMENT_PENDING'
                ? 'No pending bed admission payments found.'
                : 'No clinic admissions match the current filter.'
            }
          />
        )}
      </GlassPanel>
      <A4FinancialPrintFooter reportTitle="Clinic Admission Financial Report" />
      </div>

      {/* Live Bed Board Overview */}
      <GlassPanel>
        <h3 style={{ fontSize: '0.96rem', fontWeight: 800, marginBottom: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <BedDouble size={16} /> Live Clinic Bed Availability Board
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {(data.rooms || []).map((room) => (
            <div key={room._id} className="glass-surface bmc-form-section bmc-form-section--compact">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.88rem' }}>
                  {room.roomNumber} — {room.name} ({room.wardType} · {room.floor})
                </strong>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {(room.beds || []).filter((b) => b.status === 'AVAILABLE').length} / {(room.beds || []).length} Available
                </span>
              </div>
              <div className="adm-bed-grid">
                {(room.beds || []).map((bed) => (
                  <div
                    key={bed._id}
                    className={`adm-bed-card ${
                      bed.status === 'OCCUPIED'
                        ? 'adm-bed-card--occupied'
                        : bed.status === 'RESERVED'
                        ? 'adm-bed-card--reserved'
                        : bed.status === 'MAINTENANCE'
                        ? 'adm-bed-card--maintenance'
                        : ''
                    }`}
                    style={{ cursor: 'default' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                      <strong style={{ fontSize: '0.85rem' }}>{bed.code}</strong>
                      <span className="glass-sidebar__badge" style={{ fontSize: '0.64rem' }}>
                        {bed.status}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                      {bed.status === 'OCCUPIED' && bed.currentAdmissionId?.patientId?.fullName
                        ? `${bed.currentAdmissionId.patientId.fullName} (${bed.currentAdmissionId.admissionNumber})`
                        : bed.status === 'AVAILABLE'
                        ? 'Ready for admission'
                        : bed.status}
                    </div>
                    {isOpd && bed.status !== 'OCCUPIED' && (
                      <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                        {bed.status !== 'AVAILABLE' && (
                          <GlassButton
                            size="sm"
                            variant="ghost"
                            onClick={() => handleToggleBedStatus(bed, 'AVAILABLE')}
                          >
                            <CheckCircle2 size={11} /> Free
                          </GlassButton>
                        )}
                        {bed.status !== 'RESERVED' && (
                          <GlassButton
                            size="sm"
                            variant="ghost"
                            onClick={() => handleToggleBedStatus(bed, 'RESERVED')}
                          >
                            <Clock size={11} /> Reserve
                          </GlassButton>
                        )}
                        {bed.status !== 'MAINTENANCE' && (
                          <GlassButton
                            size="sm"
                            variant="ghost"
                            onClick={() => handleToggleBedStatus(bed, 'MAINTENANCE')}
                          >
                            Maint.
                          </GlassButton>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </GlassPanel>

      {/* View Admission Details Modal */}
      <GlassModal
        isOpen={detailModalOpen}
        onClose={() => setDetailModalOpen(false)}
        title={`Admission Details${selectedDetail?.admission?.admissionNumber ? ` — ${selectedDetail.admission.admissionNumber}` : ''}`}
        size="lg"
      >
        {detailLoading ? (
          <ClinicLoadingAnimation variant="inline" label="Loading admission record" />
        ) : selectedDetail?.admission ? (
          (() => {
            const adm = selectedDetail.admission;
            const cur = adm.currencySnapshot || currency;
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                <div className="bmc-form-grid bmc-form-grid--2">
                  <div className="glass-surface bmc-form-section bmc-form-section--compact">
                    <strong className="bmc-form-section__title">Patient &amp; Bed Assignment</strong>
                    <div style={{ fontSize: '0.82rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                      <div><strong>Patient:</strong> {adm.patientId?.fullName || '—'} (<code>{adm.patientId?.patientCode || '—'}</code>)</div>
                      <div><strong>Room / Bed:</strong> {adm.roomNumberSnapshot} — {adm.roomNameSnapshot || ''} / Bed {adm.bedNumberSnapshot}</div>
                      <div><strong>Admission Status:</strong> {adm.admissionStatus}</div>
                      <div><strong>Reason:</strong> {adm.reasonForAdmission || '—'}</div>
                      {adm.admissionNotes && <div><strong>Notes:</strong> {adm.admissionNotes}</div>}
                    </div>
                  </div>
                  <div className="glass-surface bmc-form-section bmc-form-section--compact">
                    <strong className="bmc-form-section__title">Stay &amp; Billing Summary</strong>
                    <div style={{ fontSize: '0.82rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }} className="tabular-nums">
                      <div><strong>Admitted:</strong> {adm.admittedAt ? new Date(adm.admittedAt).toLocaleString() : '—'}</div>
                      <div><strong>Expected Discharge:</strong> {adm.expectedDischargeAt ? new Date(adm.expectedDischargeAt).toLocaleString() : '—'}</div>
                      {adm.actualDischargeAt && (
                        <div><strong>Actual Discharge:</strong> {new Date(adm.actualDischargeAt).toLocaleString()}</div>
                      )}
                      <div><strong>Billable Days:</strong> {adm.billableDays} day(s) @ {Number(adm.dailyRateSnapshot || 0).toFixed(2)} {cur}/day</div>
                      <div><strong>Total Bed Charge:</strong> {Number(adm.totalAdmissionFee || 0).toFixed(2)} {cur}</div>
                      <div><strong>Amount Paid:</strong> <span style={{ color: 'var(--status-success)' }}>{Number(adm.amountPaid || 0).toFixed(2)} {cur}</span></div>
                      <div>
                        <strong>Outstanding Balance:</strong>{' '}
                        <strong style={{ color: Number(adm.remainingBalance || 0) > 0 ? 'var(--status-warning)' : 'var(--status-success)' }}>
                          {Number(adm.remainingBalance || 0).toFixed(2)} {cur} ({adm.paymentStatus})
                        </strong>
                      </div>
                      {adm.invoiceId?.invoiceNumber && (
                        <div><strong>Invoice #:</strong> <code>{adm.invoiceId.invoiceNumber}</code></div>
                      )}
                    </div>
                  </div>
                </div>

                {adm.adminOverrideDischarge?.overridden && (
                  <div className="glass-surface bmc-form-section bmc-form-section--compact" style={{ borderColor: 'var(--status-warning)' }}>
                    <strong style={{ fontSize: '0.82rem', color: 'var(--status-warning)' }}>
                      Admin Discharge Override Recorded
                    </strong>
                    <div style={{ fontSize: '0.78rem', marginTop: '0.25rem' }}>
                      Reason: {adm.adminOverrideDischarge.reason}
                    </div>
                  </div>
                )}

                {Array.isArray(adm.extensionHistory) && adm.extensionHistory.length > 0 && (
                  <div className="glass-surface bmc-form-section bmc-form-section--compact">
                    <strong className="bmc-form-section__title">Stay Extension History ({adm.extensionHistory.length})</strong>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.78rem' }}>
                      {adm.extensionHistory.map((ext, idx) => (
                        <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.35rem' }}>
                          <span>
                            +{ext.addedDays}d ({ext.reason || 'Extension'})
                          </span>
                          <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            Fee: {Number(ext.previousTotalFee || 0).toFixed(2)} → {Number(ext.newTotalFee || 0).toFixed(2)} {cur}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {Array.isArray(selectedDetail.payments) && selectedDetail.payments.length > 0 && (
                  <div className="glass-surface bmc-form-section bmc-form-section--compact">
                    <strong className="bmc-form-section__title">Payment History ({selectedDetail.payments.length})</strong>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.78rem' }}>
                      {selectedDetail.payments.map((pay) => (
                        <div key={pay._id} style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.35rem' }}>
                          <span>
                            <code>{pay.receiptId?.receiptNumber || pay.paymentMethod}</code> · {pay.paymentMethod}
                          </span>
                          <span className="tabular-nums" style={{ color: 'var(--status-success)', fontWeight: 700 }}>
                            {Number(pay.amount || 0).toFixed(2)} {cur} · {pay.collectedAt ? new Date(pay.collectedAt).toLocaleString() : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()
        ) : null}
      </GlassModal>

      {/* Extend Stay Modal */}
      <GlassModal
        isOpen={Boolean(extendTarget)}
        onClose={() => !submitting && setExtendTarget(null)}
        title={`Extend Admission Stay${extendTarget ? ` — ${extendTarget.admissionNumber}` : ''}`}
        size="md"
      >
        {extendTarget && (
          <form onSubmit={handleSubmitExtend} className="bmc-form">
            <div className="glass-surface bmc-form-section bmc-form-section--compact" style={{ fontSize: '0.82rem' }}>
              <div><strong>Patient:</strong> {extendTarget.patientId?.fullName || '—'}</div>
              <div>
                <strong>Current Billing:</strong> {extendTarget.billableDays} day(s) × {Number(extendTarget.dailyRateSnapshot || 0).toFixed(2)} {extendTarget.currencySnapshot || currency} = {Number(extendTarget.totalAdmissionFee || 0).toFixed(2)} {extendTarget.currencySnapshot || currency}
              </div>
              <div style={{ color: 'var(--status-warning)', fontWeight: 700, marginTop: '0.25rem' }}>
                Projected Total: {Number(extendTarget.billableDays || 0) + Math.max(0, Number(extendForm.additionalDays || 0))} day(s) ={' '}
                {((Number(extendTarget.billableDays || 0) + Math.max(0, Number(extendForm.additionalDays || 0))) * Number(extendTarget.dailyRateSnapshot || 0)).toFixed(2)} {extendTarget.currencySnapshot || currency}
              </div>
            </div>
            <div className="bmc-form-grid bmc-form-grid--2">
              <GlassInput
                type="number"
                min="1"
                max="180"
                label="Additional Days *"
                value={extendForm.additionalDays}
                onChange={(e) => setExtendForm((p) => ({ ...p, additionalDays: e.target.value }))}
                required
              />
              <GlassInput
                label="Extension Reason"
                placeholder="e.g. Continued inpatient monitoring"
                value={extendForm.reason}
                onChange={(e) => setExtendForm((p) => ({ ...p, reason: e.target.value }))}
              />
            </div>
            <div className="bmc-form-actions">
              <GlassButton type="button" variant="ghost" onClick={() => setExtendTarget(null)}>
                Cancel
              </GlassButton>
              <GlassButton type="submit" loading={submitting} leftIcon={<CalendarPlus size={14} />}>
                Confirm Stay Extension
              </GlassButton>
            </div>
          </form>
        )}
      </GlassModal>

      {/* Discharge / Admin Override Modal */}
      <GlassModal
        isOpen={Boolean(dischargeTarget)}
        onClose={() => !submitting && setDischargeTarget(null)}
        title={`Confirm Discharge${dischargeTarget ? ` — ${dischargeTarget.admissionNumber}` : ''}`}
        size="md"
      >
        {dischargeTarget && (
          <form onSubmit={handleSubmitDischarge} className="bmc-form">
            <div className="glass-surface bmc-form-section bmc-form-section--compact" style={{ fontSize: '0.82rem' }}>
              <div><strong>Patient:</strong> {dischargeTarget.patientId?.fullName || '—'}</div>
              <div><strong>Room / Bed:</strong> {dischargeTarget.roomNumberSnapshot} / {dischargeTarget.bedNumberSnapshot}</div>
              <div>
                <strong>Remaining Balance:</strong>{' '}
                <strong style={{ color: Number(dischargeTarget.remainingBalance || 0) > 0 ? 'var(--status-warning)' : 'var(--status-success)' }}>
                  {Number(dischargeTarget.remainingBalance || 0).toFixed(2)} {dischargeTarget.currencySnapshot || currency}
                </strong>
              </div>
            </div>

            {Number(dischargeTarget.remainingBalance || 0) > 0 && isAdmin && (
              <div className="glass-surface bmc-form-section bmc-form-section--compact" style={{ borderColor: 'var(--status-warning)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={dischargeForm.adminOverride}
                    onChange={(e) => setDischargeForm((p) => ({ ...p, adminOverride: e.target.checked }))}
                  />
                  Admin Discharge Override (release bed now; keep unpaid balance in Pending Payments)
                </label>
                {dischargeForm.adminOverride && (
                  <div style={{ marginTop: '0.5rem' }}>
                    <GlassInput
                      label="Override Reason * (min 5 characters)"
                      placeholder="e.g. Approved deferred settlement with clinic guarantor"
                      value={dischargeForm.overrideReason}
                      onChange={(e) => setDischargeForm((p) => ({ ...p, overrideReason: e.target.value }))}
                      required
                    />
                  </div>
                )}
              </div>
            )}

            <GlassInput
              label="Discharge Notes (optional)"
              placeholder="Summary or follow-up instructions..."
              value={dischargeForm.dischargeNotes}
              onChange={(e) => setDischargeForm((p) => ({ ...p, dischargeNotes: e.target.value }))}
            />

            <div className="bmc-form-actions">
              <GlassButton type="button" variant="ghost" onClick={() => setDischargeTarget(null)}>
                Cancel
              </GlassButton>
              <GlassButton type="submit" loading={submitting} leftIcon={<LogOut size={14} />}>
                {Number(dischargeTarget.remainingBalance || 0) > 0 ? 'Discharge with Admin Override' : 'Confirm Discharge'}
              </GlassButton>
            </div>
          </form>
        )}
      </GlassModal>

      {/* Admin Room & Bed Management Modal */}
      <GlassModal
        isOpen={roomModalOpen}
        onClose={() => !submitting && setRoomModalOpen(false)}
        title="Manage Clinic Rooms & Beds"
        size="lg"
      >
        <div className="bmc-form">
          <form onSubmit={handleCreateRoom} className="glass-surface bmc-form-section">
            <strong className="bmc-form-section__title">Add New Room</strong>
            <div className="bmc-form-grid bmc-form-grid--3">
              <GlassInput
                label="Room Number *"
                placeholder="e.g. R104"
                value={roomForm.roomNumber}
                onChange={(e) => setRoomForm((p) => ({ ...p, roomNumber: e.target.value }))}
                required
              />
              <GlassInput
                label="Room Name *"
                placeholder="e.g. Observation Room 2"
                value={roomForm.name}
                onChange={(e) => setRoomForm((p) => ({ ...p, name: e.target.value }))}
                required
              />
              <GlassSelect
                label="Ward Type"
                value={roomForm.wardType}
                onChange={(e) => setRoomForm((p) => ({ ...p, wardType: e.target.value }))}
                options={[
                  { value: 'OBSERVATION', label: 'Observation' },
                  { value: 'GENERAL', label: 'General Ward' },
                  { value: 'PRIVATE', label: 'Private Suite' },
                  { value: 'EMERGENCY', label: 'Emergency Bay' },
                  { value: 'MATERNITY', label: 'Maternity' },
                ]}
              />
              <GlassInput
                label="Floor"
                value={roomForm.floor}
                onChange={(e) => setRoomForm((p) => ({ ...p, floor: e.target.value }))}
              />
              <GlassInput
                type="number"
                min="0"
                max="20"
                label="Initial Beds"
                value={roomForm.initialBedsCount}
                onChange={(e) => setRoomForm((p) => ({ ...p, initialBedsCount: e.target.value }))}
              />
            </div>
            <div className="bmc-form-actions">
              <GlassButton type="submit" size="sm" loading={submitting} leftIcon={<Plus size={14} />}>
                Create Room
              </GlassButton>
            </div>
          </form>

          <form onSubmit={handleCreateBed} className="glass-surface bmc-form-section">
            <strong className="bmc-form-section__title">Add Bed to Existing Room</strong>
            <div className="bmc-form-grid bmc-form-grid--2 bmc-form-grid--end">
              <GlassSelect
                label="Room *"
                value={bedForm.roomId}
                onChange={(e) => setBedForm((p) => ({ ...p, roomId: e.target.value }))}
                options={(data.rooms || []).map((r) => ({
                  value: r._id,
                  label: `${r.roomNumber} — ${r.name}`,
                }))}
              />
              <GlassInput
                label="Bed Number *"
                placeholder="e.g. B4"
                value={bedForm.bedNumber}
                onChange={(e) => setBedForm((p) => ({ ...p, bedNumber: e.target.value }))}
                required
              />
            </div>
            <div className="bmc-form-actions">
              <GlassButton type="submit" size="sm" loading={submitting} leftIcon={<Plus size={14} />}>
                Add Bed
              </GlassButton>
            </div>
          </form>
        </div>
      </GlassModal>
    </PageContent>
  );
}
