import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClinicLoadingAnimation } from './ClinicLoadingAnimation';
import {
  X,
  Search,
  Printer,
  Clock,
  Activity,
  Stethoscope,
  FlaskConical,
  ScanLine,
  Pill,
  CreditCard,
  CalendarClock,
  ShieldAlert,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  Building2,
  UserCheck,
  PlayCircle,
  Eye,
  RefreshCw,
  BedDouble,
} from 'lucide-react';
import {
  GlassCard,
  GlassButton,
  GlassTable,
  GlassNotification,
} from '../glass';
import LabReportPreviewModal from '../lab/LabReportPreviewModal';
import ReactivatePatientCardModal from './ReactivatePatientCardModal';
import {
  VitalSignsTable,
  FullLabReportDetailView,
  FullUltrasoundDetailView,
  FullPrescriptionDetailView,
  FullAdmissionDetailView,
  FullConsultationDetailView,
  AdmissionsHistorySection,
  UnifiedClinicalTimelinePanel,
  NestedDetailBackBar,
} from './PatientHistoryDetailViews';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { advancedService } from '../../services/advanced.service';
import { opdService } from '../../services/opd.service';
import {
  formatRelativeTime,
  getPatientStatusToneMeta,
} from '../../utils/visitStatus';

const SCOPE_LABELS = {
  RECEPTION: 'Reception Front Desk & Billing View',
  OPD_CLINICAL: 'OPD Complete Authorized Clinical History',
  LABORATORY_DIAGNOSTICS: 'Laboratory & Radiology Investigation History',
  ADMIN_FULL: 'Administrator Full Authorized Overview',
};

const TABS_BY_SCOPE = {
  RECEPTION: [
    { key: 'OVERVIEW', label: 'Activity Timeline', Icon: Activity },
    { key: 'VISITS', label: 'Visits & Appointments', Icon: CalendarClock },
    { key: 'FINANCE', label: 'Invoices & Payments', Icon: CreditCard },
    { key: 'PHARMACY', label: 'Rx Payment & Dispensing', Icon: Pill },
  ],
  OPD_CLINICAL: [
    { key: 'TIMELINE', label: 'Overview & Timeline', Icon: Stethoscope },
    { key: 'CONSULTATIONS', label: 'Consultations & Vitals', Icon: Activity },
    { key: 'DIAGNOSTICS', label: 'Lab, US, CT & MRI', Icon: FlaskConical },
    { key: 'PHARMACY', label: 'Prescriptions & Meds', Icon: Pill },
    { key: 'ADMISSIONS', label: 'Admissions & Beds', Icon: BedDouble },
    { key: 'APPOINTMENTS', label: 'Appointments', Icon: CalendarClock },
  ],
  LABORATORY_DIAGNOSTICS: [
    { key: 'OVERVIEW', label: 'Investigation Timeline', Icon: Activity },
    { key: 'LAB_REQUESTS', label: 'Lab Requests & Results', Icon: FlaskConical },
    { key: 'RADIOLOGY', label: 'Radiology & Ultrasound', Icon: ScanLine },
  ],
  ADMIN_FULL: [
    { key: 'OVERVIEW', label: 'Overview & Timeline', Icon: Activity },
    { key: 'VISITS', label: 'Visits & Appointments', Icon: CalendarClock },
    { key: 'CLINICAL', label: 'Consultations & Vitals', Icon: Stethoscope },
    { key: 'DIAGNOSTICS', label: 'Lab, US, CT & MRI', Icon: FlaskConical },
    { key: 'ADMISSIONS', label: 'Admissions & Beds', Icon: BedDouble },
    { key: 'FINANCE', label: 'Pharmacy & Finance', Icon: CreditCard },
    { key: 'AUDIT', label: 'Audit Trail', Icon: ShieldAlert },
  ],
};

const escHtml = (val) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const matchesHistoryFilter = (needle, ...fields) => {
  if (!needle) return true;
  const hay = fields
    .flat()
    .filter((v) => v !== null && v !== undefined)
    .map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v)))
    .join(' ')
    .toLowerCase();
  return hay.includes(needle);
};

function TimelineEventsList({ events = [], filterNeedle = '' }) {
  const filtered = useMemo(
    () =>
      events.filter((ev) =>
        matchesHistoryFilter(
          filterNeedle,
          ev.title,
          ev.description,
          ev.department,
          ev.actorRole,
          ev.actorName,
          ev.visitNumber,
          ev.statusLabel
        )
      ),
    [events, filterNeedle]
  );

  if (!filtered.length) {
    return (
      <div style={{ padding: '0.85rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
        {filterNeedle ? 'No activity events match your search.' : 'No recorded workflow activity yet.'}
      </div>
    );
  }

  return (
    <div className="patient-timeline" data-testid="phm-activity-timeline">
      {filtered.map((ev) => {
        const toneMeta = getPatientStatusToneMeta(ev.tone || 'info');
        return (
          <div key={ev.id} className="patient-timeline__item">
            <span className="patient-timeline__dot" style={{ background: toneMeta.dotColor }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                {ev.isRecent && <span className="activity-new-tag">NEW</span>}
                <strong style={{ fontSize: '0.88rem' }}>{ev.title}</strong>
                {ev.visitNumber && <code>{ev.visitNumber}</code>}
                {ev.statusLabel && (
                  <span className={`patient-status-pill ${toneMeta.className}`}>{ev.statusLabel}</span>
                )}
              </div>
              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                {new Date(ev.timestamp).toLocaleString()} ({formatRelativeTime(ev.timestamp)})
              </span>
            </div>
            <div style={{ fontSize: '0.81rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
              {ev.description}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.22rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <span>Department: {ev.department}</span>
              <span>Role: {ev.actorRole}</span>
              <span>By: {ev.actorName}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ExpandableClinicalVisits({
  visitTimeline = [],
  filterNeedle = '',
  expandedVisitIds,
  onToggle,
  onPreviewLabReport,
}) {
  const filtered = useMemo(
    () =>
      visitTimeline.filter((entry) =>
        matchesHistoryFilter(
          filterNeedle,
          entry.visit?.visitNumber,
          entry.visit?.status,
          entry.consultation,
          entry.diagnoses,
          entry.labRequests,
          entry.ultrasoundReports,
          entry.prescriptions
        )
      ),
    [visitTimeline, filterNeedle]
  );

  if (!filtered.length) {
    return (
      <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
        {filterNeedle ? 'No clinical visit records match your search.' : 'No clinical visit records found.'}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      {filtered.map((entry) => {
        const v = entry.visit;
        const vid = String(v._id);
        const isOpen = expandedVisitIds.includes(vid);
        return (
          <div key={vid} className="patient-expand-card">
            <button
              type="button"
              className="patient-expand-card__header"
              onClick={() => onToggle(vid)}
              data-testid={`phm-visit-toggle-${v.visitNumber}`}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
                {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <code>{v.visitNumber}</code>
                <strong>{new Date(v.createdAt).toLocaleString()}</strong>
                <span className="glass-sidebar__badge">{v.status}</span>
                {v.assignedDoctorId && (
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    Dr. {v.assignedDoctorId.displayName || v.assignedDoctorId.username}
                  </span>
                )}
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Vitals: {entry.vitals?.length || 0} · Lab/Rad: {entry.labRequests?.length || 0} · US:{' '}
                {entry.ultrasoundReports?.length || 0} · Rx: {entry.prescriptions?.length || 0}
              </span>
            </button>

            {isOpen && (
              <div
                style={{
                  padding: '0.85rem 1rem',
                  borderTop: '1px solid var(--glass-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.75rem',
                }}
              >
                {entry.vitals?.length > 0 && (
                  <GlassCard style={{ padding: '0.7rem 0.85rem' }}>
                    <div className="phm-section-header phm-section-header--cyan" style={{ marginBottom: '0.45rem' }}>
                      <span>Vital Signs ({entry.vitals.length})</span>
                    </div>
                    {entry.vitals.map((vt) => (
                      <div key={vt._id} style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                        {new Date(vt.recordedAt).toLocaleString()} · BP:{' '}
                        {vt.bloodPressureSystolic ?? '—'}/{vt.bloodPressureDiastolic ?? '—'} · Temp:{' '}
                        {vt.temperatureC ?? '—'} °C · Pulse: {vt.pulseBpm ?? vt.pulseRate ?? '—'} bpm · SpO2:{' '}
                        {vt.spo2Percent ?? vt.oxygenSaturation ?? '—'}% · Wt: {vt.weightKg ?? '—'} kg
                      </div>
                    ))}
                  </GlassCard>
                )}

                {entry.consultation && (
                  <GlassCard style={{ padding: '0.75rem 0.9rem' }}>
                    <div className="phm-section-header phm-section-header--purple" style={{ marginBottom: '0.45rem' }}>
                      <span>OPD Consultation ({entry.consultation.clinicalStatus})</span>
                      <span style={{ fontSize: '0.74rem', fontWeight: 500 }}>
                        Dr. {entry.consultation.doctorId?.displayName || entry.consultation.doctorId?.username || '—'}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.81rem', display: 'grid', gap: '0.25rem' }}>
                      {entry.consultation.chiefComplaint && <div><strong>Chief Complaint:</strong> {entry.consultation.chiefComplaint}</div>}
                      {entry.consultation.historyOfPresentIllness && <div><strong>HPI:</strong> {entry.consultation.historyOfPresentIllness}</div>}
                      {entry.consultation.physicalExamination && <div><strong>Physical Exam:</strong> {entry.consultation.physicalExamination}</div>}
                      {entry.consultation.clinicalFindings && <div><strong>Clinical Findings:</strong> {entry.consultation.clinicalFindings}</div>}
                      {entry.consultation.assessment && <div><strong>Assessment:</strong> {entry.consultation.assessment}</div>}
                      {entry.consultation.treatmentPlan && <div><strong>Treatment Plan:</strong> {entry.consultation.treatmentPlan}</div>}
                      {entry.consultation.followUpInstructions && <div><strong>Follow-up Recommendations:</strong> {entry.consultation.followUpInstructions}</div>}
                    </div>
                  </GlassCard>
                )}

                {entry.diagnoses?.length > 0 && (
                  <GlassCard style={{ padding: '0.7rem 0.85rem' }}>
                    <div className="phm-section-header phm-section-header--rose" style={{ marginBottom: '0.45rem' }}>
                      <span>Diagnoses ({entry.diagnoses.length})</span>
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {entry.diagnoses.map((d) => (
                        <span key={d._id} className="glass-sidebar__badge">
                          {d.diagnosisType}: {d.description || d.diagnosisName} {d.icd10Code || d.icdCode ? `(${d.icd10Code || d.icdCode})` : ''}
                        </span>
                      ))}
                    </div>
                  </GlassCard>
                )}

                {entry.labRequests?.length > 0 && (
                  <GlassCard style={{ padding: '0.7rem 0.85rem' }}>
                    <div className="phm-section-header phm-section-header--emerald" style={{ marginBottom: '0.45rem' }}>
                      <span>Laboratory &amp; Radiology ({entry.labRequests.length})</span>
                    </div>
                    {entry.labRequests.map((lr) => (
                      <div key={lr._id} style={{ marginTop: '0.45rem', fontSize: '0.8rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                            <code>{lr.requestNumber}</code>
                            <span className="glass-sidebar__badge">{lr.workflowStatus}</span>
                            {lr.paymentStatus && (
                              <span
                                className="glass-sidebar__badge"
                                style={{
                                  color: ['PAID', 'WAIVED'].includes(lr.paymentStatus)
                                    ? 'var(--status-success)'
                                    : 'var(--status-warning)',
                                }}
                              >
                                Pay: {lr.paymentStatus}
                              </span>
                            )}
                          </div>
                          {onPreviewLabReport && (
                            <GlassButton
                              type="button"
                              size="sm"
                              variant="ghost"
                              leftIcon={<Eye size={12} />}
                              onClick={() => onPreviewLabReport(lr._id)}
                            >
                              View Full Report
                            </GlassButton>
                          )}
                        </div>
                        {(lr.items || []).map((it) => (
                          <div key={it._id} style={{ marginLeft: '0.65rem', marginTop: '0.2rem', color: 'var(--text-secondary)' }}>
                            <strong>{it.testNameSnapshotEn}</strong>
                            {it.result?.interpretation ? ` — ${it.result.interpretation}` : ''}
                            {it.result?.radiologyFindings ? ` — Findings: ${it.result.radiologyFindings}` : ''}
                            {it.result?.parameters?.length > 0 && (
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                {it.result.parameters.map((pm) => `${pm.label}: ${pm.value} ${pm.unit || ''} (${pm.flag})`).join(' · ')}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ))}
                  </GlassCard>
                )}

                {entry.ultrasoundReports?.length > 0 && (
                  <GlassCard style={{ padding: '0.7rem 0.85rem' }}>
                    <div className="phm-section-header phm-section-header--cyan" style={{ marginBottom: '0.45rem' }}>
                      <span>Ultrasound Examinations ({entry.ultrasoundReports.length})</span>
                    </div>
                    {entry.ultrasoundReports.map((us) => (
                      <div key={us._id} style={{ marginTop: '0.3rem', fontSize: '0.8rem' }}>
                        <code>{us.reportNumber}</code> · <strong>{us.reportTitle || us.examinationType}</strong> ({us.reportStatus || us.status})
                        {us.findings && <div style={{ color: 'var(--text-secondary)' }}>Findings: {us.findings}</div>}
                        {us.impression && <div style={{ color: 'var(--accent-primary)' }}>Impression: {us.impression}</div>}
                        {us.recommendations && <div style={{ color: 'var(--text-muted)' }}>Recommendations: {us.recommendations}</div>}
                      </div>
                    ))}
                  </GlassCard>
                )}

                {entry.prescriptions?.length > 0 && (
                  <GlassCard style={{ padding: '0.7rem 0.85rem' }}>
                    <div className="phm-section-header phm-section-header--amber" style={{ marginBottom: '0.45rem' }}>
                      <span>Prescriptions &amp; Dispensing ({entry.prescriptions.length})</span>
                    </div>
                    {entry.prescriptions.map((rx) => (
                      <div key={rx._id} style={{ marginTop: '0.3rem', fontSize: '0.8rem' }}>
                        <code>{rx.prescriptionNumber}</code> · {rx.prescriptionMethod} · Payment: {rx.paymentStatus} · Dispense: {rx.dispenseStatus}
                        <ul style={{ margin: '0.2rem 0 0 1rem', padding: 0 }}>
                          {(rx.items || []).map((it) => (
                            <li key={it._id} style={{ color: 'var(--text-secondary)' }}>
                              {it.medicineName} {it.strength} — {it.dosage}, {it.frequency}, {it.durationDays}d (Qty {it.quantity}, Dispensed {it.dispensedQuantity || 0})
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </GlassCard>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function PatientHistoryModal({
  isOpen,
  patientId,
  onClose,
  initialTab = '',
}) {
  const auth = useAuth();
  const navigate = useNavigate();
  const socketCtx = useSocket();
  const role = auth?.user?.role || 'RECEPTIONIST';

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('');
  const [historyFilter, setHistoryFilter] = useState('');
  const [expandedIds, setExpandedIds] = useState([]);
  const [expandedVisitIds, setExpandedVisitIds] = useState([]);
  const [startingConsultation, setStartingConsultation] = useState(false);
  const [startError, setStartError] = useState('');
  const [previewLabRequestId, setPreviewLabRequestId] = useState(null);
  const [expandedUltrasoundIds, setExpandedUltrasoundIds] = useState([]);
  const [reactivateOpen, setReactivateOpen] = useState(false);
  const [detailPreview, setDetailPreview] = useState(null);
  const scrollBodyRef = useRef(null);
  const savedScrollTopRef = useRef(0);
  const startingLockRef = useRef(false);

  const canStartConsultation = ['OPD_DOCTOR', 'SYSTEM_ADMIN', 'DEVELOPER'].includes(role);
  const canReactivateCard = ['RECEPTIONIST', 'SYSTEM_ADMIN', 'DEVELOPER'].includes(role);

  const openNestedDetail = useCallback((type, record, title = 'Full Record Details') => {
    if (scrollBodyRef.current) {
      savedScrollTopRef.current = scrollBodyRef.current.scrollTop;
      scrollBodyRef.current.scrollTop = 0;
    }
    setDetailPreview({ type, record, title });
  }, []);

  const closeNestedDetail = useCallback(() => {
    setDetailPreview(null);
    window.requestAnimationFrame(() => {
      if (scrollBodyRef.current) {
        scrollBodyRef.current.scrollTop = savedScrollTopRef.current;
      }
    });
  }, []);

  const handleTimelineRecordSelect = useCallback(
    (item) => {
      if (!data || !item) return;
      if (item.entityType === 'LAB_REQUEST') {
        const rec = (data.labRequests || []).find((r) => String(r._id) === String(item.entityId));
        if (rec) openNestedDetail('LAB', rec, `${rec.requestNumber} — ${item.recordType}`);
      } else if (item.entityType === 'ULTRASOUND_REPORT') {
        const rec = (data.ultrasoundReports || []).find((u) => String(u._id) === String(item.entityId));
        if (rec) openNestedDetail('ULTRASOUND', rec, `${rec.reportNumber || ''} — ${rec.reportTitle || rec.examinationType}`);
      } else if (item.entityType === 'PRESCRIPTION') {
        const rec = (data.prescriptions || []).find((rx) => String(rx._id) === String(item.entityId));
        if (rec) openNestedDetail('PRESCRIPTION', rec, `Prescription ${rec.prescriptionNumber}`);
      } else if (item.entityType === 'ADMISSION') {
        const rec = (data.admissions || []).find((a) => String(a._id) === String(item.entityId));
        if (rec) openNestedDetail('ADMISSION', rec, `Admission ${rec.admissionNumber}`);
      } else if (item.entityType === 'CONSULTATION' || item.entityType === 'VITALS') {
        const entry = (data.visitTimeline || []).find((vt) => String(vt.visit?._id) === String(item.visitId));
        if (entry) openNestedDetail('CONSULTATION', entry, `OPD Visit ${entry.visit?.visitNumber || ''}`);
      }
    },
    [data, openNestedDetail]
  );

  const handleStartNewConsultation = async () => {
    const targetId = data?.patient?._id || patientId;
    if (!targetId || startingLockRef.current || startingConsultation) return;
    startingLockRef.current = true;
    setStartingConsultation(true);
    setStartError('');
    try {
      const res = await opdService.startConsultationForPatient(targetId);
      const visitId = res?.visit?._id;
      if (!visitId) {
        setStartError('Unable to open consultation workspace — missing visit ID.');
        return;
      }
      if (onClose) onClose();
      navigate(`/opd/consultation/${visitId}`);
    } catch (err) {
      setStartError(
        err.response?.data?.message || err.message || 'Failed to start new consultation from patient history.'
      );
    } finally {
      startingLockRef.current = false;
      setStartingConsultation(false);
    }
  };

  const toggleUltrasoundExpand = (id) => {
    setExpandedUltrasoundIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const loadHistory = useCallback(async () => {
    if (!patientId || !isOpen) return;
    setLoading(true);
    setError('');
    try {
      const res = await advancedService.getRolePatientHistory(patientId);
      setData(res);
      const scopeTabs = TABS_BY_SCOPE[res.accessScope] || [];
      setActiveTab((prev) => {
        if (initialTab && scopeTabs.some((t) => t.key === initialTab)) return initialTab;
        return scopeTabs.some((t) => t.key === prev) ? prev : scopeTabs[0]?.key || '';
      });
      if (res.visitTimeline?.[0]?.visit?._id) {
        setExpandedVisitIds((prev) => (prev.length ? prev : [String(res.visitTimeline[0].visit._id)]));
      }
      if (res.labRequests?.[0]?._id) {
        setExpandedIds((prev) => (prev.length ? prev : [String(res.labRequests[0]._id)]));
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load patient history.');
    } finally {
      setLoading(false);
    }
  }, [patientId, isOpen, initialTab]);

  useEffect(() => {
    if (isOpen && patientId) {
      setDetailPreview(null);
      loadHistory();
    } else if (!isOpen) {
      setHistoryFilter('');
      setDetailPreview(null);
    }
  }, [isOpen, patientId, loadHistory]);

  // Body scroll lock & Escape handler while popup is open
  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (detailPreview) {
          closeNestedDetail();
        } else if (onClose) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose, detailPreview, closeNestedDetail]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    let debounceTimer = null;
    const refresh = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        loadHistory();
      }, 600);
    };
    socket.on('queue:updated', refresh);
    socket.on('transfer:arrived', refresh);
    socket.on('payment:confirmed', refresh);
    socket.on('lab:result_ready', refresh);
    socket.on('pharmacy:prescription_created', refresh);
    socket.on('pharmacy:prescription_dispensed', refresh);
    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      socket.off('queue:updated', refresh);
      socket.off('transfer:arrived', refresh);
      socket.off('payment:confirmed', refresh);
      socket.off('lab:result_ready', refresh);
      socket.off('pharmacy:prescription_created', refresh);
      socket.off('pharmacy:prescription_dispensed', refresh);
    };
  }, [isOpen, socketCtx?.socket, loadHistory]);

  const tabs = useMemo(
    () => (data?.accessScope ? TABS_BY_SCOPE[data.accessScope] || [] : []),
    [data?.accessScope]
  );

  const toggleExpand = (id) => {
    setExpandedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleVisitExpand = (vid) => {
    setExpandedVisitIds((prev) => (prev.includes(vid) ? prev.filter((x) => x !== vid) : [...prev, vid]));
  };

  const handlePrintAuthorizedHistory = () => {
    if (!data?.patient) return;
    const p = data.patient;
    const scope = data.accessScope;
    const win = window.open('', '_blank', 'noopener,noreferrer,width=920,height=720');
    if (!win) return;

    const sectionsHtml = [];
    sectionsHtml.push(`<h2>Recent Activity Timeline (${data.activityTimeline?.length || 0})</h2><ul>${(data.activityTimeline || [])
      .slice(0, 25)
      .map(
        (ev) =>
          `<li><strong>${escHtml(ev.title)}</strong> (${escHtml(new Date(ev.timestamp).toLocaleString())}) — ${escHtml(ev.description)}</li>`
      )
      .join('')}</ul>`);

    if (scope === 'RECEPTION' || scope === 'ADMIN_FULL') {
      sectionsHtml.push(`<h2>Invoices & Payments</h2><ul>${(data.invoices || [])
        .map(
          (inv) =>
            `<li><code>${escHtml(inv.invoiceNumber)}</code> · ${escHtml(inv.invoiceCategory)} · Total ${Number(inv.totalAmount || 0).toFixed(2)} ETB · Status: ${escHtml(inv.status)}</li>`
        )
        .join('')}</ul>`);
    }

    if (scope === 'OPD_CLINICAL' || scope === 'ADMIN_FULL') {
      sectionsHtml.push(`<h2>Clinical Consultations & Diagnoses</h2>${(data.visitTimeline || [])
        .map(
          (entry) =>
            `<div class="box"><strong>${escHtml(entry.visit?.visitNumber)}</strong> (${escHtml(entry.visit?.status)})${
              entry.consultation?.assessment ? `<p>Assessment: ${escHtml(entry.consultation.assessment)}</p>` : ''
            }${
              entry.consultation?.followUpInstructions ? `<p>Follow-up: ${escHtml(entry.consultation.followUpInstructions)}</p>` : ''
            }${
              entry.diagnoses?.length
                ? `<p>Diagnoses: ${entry.diagnoses.map((d) => escHtml(d.description || d.diagnosisName)).join(', ')}</p>`
                : ''
            }</div>`
        )
        .join('')}`);
    }

    if (scope === 'LABORATORY_DIAGNOSTICS' || scope === 'OPD_CLINICAL' || scope === 'ADMIN_FULL') {
      sectionsHtml.push(`<h2>Laboratory & Radiology Investigations</h2>${(data.labRequests || [])
        .map(
          (lr) =>
            `<div class="box"><code>${escHtml(lr.requestNumber)}</code> · ${escHtml(lr.workflowStatus)}<ul>${(lr.items || [])
              .map(
                (it) =>
                  `<li>${escHtml(it.testNameSnapshotEn)}${it.result?.interpretation ? ` — ${escHtml(it.result.interpretation)}` : ''}</li>`
              )
              .join('')}</ul></div>`
        )
        .join('')}`);
    }

    const html = `<!doctype html><html><head><title>Patient History - ${escHtml(p.patientCode)}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#0f172a}.hdr{display:flex;align-items:center;gap:12px;margin-bottom:8px}.hdr img{height:48px;width:auto;object-fit:contain}h1{margin:0;font-size:20px}h2{margin:18px 0 8px;border-bottom:1px solid #cbd5e1;padding-bottom:4px;font-size:15px}.meta{color:#334155;font-size:13px;margin-bottom:14px}.box{border:1px solid #e2e8f0;padding:8px 10px;border-radius:6px;margin-bottom:8px;font-size:13px}</style></head><body><div class="hdr"><img src="${window.location.origin}/assets/logo/official-clinic-logo.png" alt="Bethzatha Medium Clinic"/><h1>Bethzatha Medium Clinic — ${escHtml(p.fullName)} (${escHtml(p.patientCode)})</h1></div><div class="meta">Scope: ${escHtml(SCOPE_LABELS[scope] || scope)} · Status: ${escHtml(data.currentStatus?.label || '—')} · Printed: ${escHtml(new Date().toLocaleString())}</div>${sectionsHtml.join('')}</body></html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
  };

  if (!isOpen) return null;

  const needle = historyFilter.trim().toLowerCase();
  const patient = data?.patient;
  const currentStatus = data?.currentStatus;
  const latestActivity = data?.latestActivity;
  const accessScope = data?.accessScope;
  const toneMeta = getPatientStatusToneMeta(currentStatus?.tone || 'info');
  const ACTIVE_VISIT_STATES = [
    'OPD_WAITING',
    'IN_CONSULTATION',
    'LAB_PAYMENT_PENDING',
    'LAB_PAYMENT_CONFIRMED',
    'SAMPLE_COLLECTION',
    'SAMPLE_COLLECTED',
    'IN_TESTING',
    'TESTING_IN_PROGRESS',
    'LAB_RESULTS_READY',
    'ULTRASOUND_PAYMENT_PENDING',
    'ULTRASOUND_READY',
  ];
  const modalHasActiveVisit = (data?.visits || []).some((v) =>
    ACTIVE_VISIT_STATES.includes(v.status)
  );
  const modalHasUnpaidInitial = (data?.visits || []).some(
    (v) => v.status === 'AWAITING_REGISTRATION_PAYMENT'
  );

  return (
    <div
      className="phm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={patient ? `Patient History — ${patient.fullName}` : 'Patient History'}
      data-testid="patient-history-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div className="phm-dialog">
        {/* Pinned Top Bar: Patient Name + Patient ID + Close Button */}
        <div className="phm-header-top">
          <div className="phm-title-row">
            <h2 className="phm-patient-name">
              {patient?.fullName || 'Patient History'}
            </h2>
            {patient?.patientCode && <code className="phm-patient-code">{patient.patientCode}</code>}
          </div>

          <GlassButton
            type="button"
            size="sm"
            variant="ghost"
            className="phm-close-btn"
            onClick={onClose}
            aria-label="Close patient history"
            data-testid="phm-close-btn"
          >
            <X size={18} />
          </GlassButton>
        </div>

        {/* Patient Badges, Demographics, Actions, Latest Activity, Search & History Navigation */}
        <div className="phm-header-meta">
          <div className="phm-meta-split">
            <div className="phm-meta-left">
              <div className="phm-badges-row">
                {currentStatus && (
                  <span className={`patient-status-pill ${toneMeta.className}`} data-testid="phm-current-status">
                    <span style={{ width: 7, height: 7, borderRadius: '999px', background: toneMeta.dotColor, flexShrink: 0 }} />
                    <span>{currentStatus.label}</span>
                  </span>
                )}
                {accessScope && (
                  <span className="glass-sidebar__badge phm-scope-badge">
                    <UserCheck size={11} style={{ flexShrink: 0 }} />
                    <span>{SCOPE_LABELS[accessScope] || role}</span>
                  </span>
                )}
              </div>

              {patient && (
                <div className="phm-demographics-grid" data-testid="phm-demographics-grid">
                  <div className="phm-demo-cell">
                    <span className="phm-demo-cell__label">Sex</span>
                    <strong className="phm-demo-cell__val">{patient.sex || '—'}</strong>
                  </div>
                  <div className="phm-demo-cell">
                    <span className="phm-demo-cell__label">Age</span>
                    <strong className="phm-demo-cell__val">{patient.ageYears != null ? `${patient.ageYears} yrs` : '—'}</strong>
                  </div>
                  <div className="phm-demo-cell">
                    <span className="phm-demo-cell__label">Phone</span>
                    <strong className="phm-demo-cell__val">{patient.phone || '—'}</strong>
                  </div>
                  {patient.address && (
                    <div className="phm-demo-cell">
                      <span className="phm-demo-cell__label">Address</span>
                      <strong className="phm-demo-cell__val">{patient.address}</strong>
                    </div>
                  )}
                  {patient.registrationDate && (
                    <div className="phm-demo-cell">
                      <span className="phm-demo-cell__label">Registered</span>
                      <strong className="phm-demo-cell__val">{new Date(patient.registrationDate).toLocaleDateString()}</strong>
                    </div>
                  )}
                </div>
              )}
            </div>

            {data && (
              <div className="phm-actions-bar">
                {canReactivateCard && ['RECEPTION', 'ADMIN_FULL'].includes(accessScope) && (
                  <GlassButton
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={modalHasActiveVisit || modalHasUnpaidInitial}
                    leftIcon={<RefreshCw size={14} />}
                    title={
                      modalHasActiveVisit
                        ? 'Patient already has an active visit'
                        : modalHasUnpaidInitial
                        ? 'Initial registration payment pending in Cashier'
                        : 'Reactivate returning patient card (0.00 ETB registration fee)'
                    }
                    onClick={() => setReactivateOpen(true)}
                    data-testid="phm-reactivate-card-btn"
                  >
                    {modalHasActiveVisit
                      ? 'Active Visit'
                      : modalHasUnpaidInitial
                      ? 'Reg Unpaid'
                      : 'Reactivate Patient Card'}
                  </GlassButton>
                )}
                {canStartConsultation && ['OPD_CLINICAL', 'ADMIN_FULL'].includes(accessScope) && (
                  <GlassButton
                    type="button"
                    size="sm"
                    variant="primary"
                    loading={startingConsultation}
                    leftIcon={<PlayCircle size={14} />}
                    onClick={handleStartNewConsultation}
                    data-testid="phm-start-consultation-btn"
                  >
                    Start New Consultation / Investigation
                  </GlassButton>
                )}
                <GlassButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  leftIcon={<Printer size={14} />}
                  onClick={handlePrintAuthorizedHistory}
                  data-testid="phm-print-btn"
                >
                  Print History
                </GlassButton>
              </div>
            )}
          </div>

          {startError && (
            <GlassNotification
              type="danger"
              message={startError}
              onDismiss={() => setStartError('')}
            />
          )}

          {latestActivity && (
            <div className="patient-latest-activity-strip phm-latest-strip">
              <div className="phm-latest-strip__row">
                <div className="phm-latest-strip__title">
                  {latestActivity.isRecent && <span className="activity-new-tag">NEW</span>}
                  <strong>{latestActivity.title}</strong>
                  <span className="phm-latest-strip__desc">— {latestActivity.description}</span>
                </div>
                <span className="phm-latest-strip__meta">
                  <Building2 size={11} /> {latestActivity.department} · <Clock size={11} /> {formatRelativeTime(latestActivity.timestamp)}
                </span>
              </div>
            </div>
          )}

          {data && (
            <div className="phm-search-row">
              <div className="phm-history-search">
                <Search size={15} style={{ color: '#a3e635', flexShrink: 0 }} />
                <input
                  type="text"
                  data-testid="phm-search-input"
                  aria-label="Search within patient history"
                  placeholder="Search history (visit #, test, drug, diagnosis)..."
                  value={historyFilter}
                  onChange={(e) => setHistoryFilter(e.target.value)}
                />
                {historyFilter && (
                  <button
                    type="button"
                    aria-label="Clear history search"
                    onClick={() => setHistoryFilter('')}
                    style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', display: 'inline-flex', padding: '0.2rem' }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div className="phm-nav-tabs" role="tablist" aria-label="Patient history sections">
                {tabs.map(({ key, label, Icon }) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === key}
                    className={`phm-nav-tab ${activeTab === key ? 'phm-nav-tab--active' : ''}`}
                    onClick={() => {
                      setDetailPreview(null);
                      setActiveTab(key);
                    }}
                  >
                    <Icon size={14} className="phm-nav-tab__icon" />
                    <span className="phm-nav-tab__label">{label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Scrollable History Content (Isolated from Background Page) */}
        <div className="phm-scroll-body" ref={scrollBodyRef}>
          {loading && !data ? (
            <ClinicLoadingAnimation
              variant="modal"
              label="Loading authorized patient history"
            />
          ) : error && !data ? (
            <GlassNotification
              type="danger"
              message={error}
              action={{ label: 'Retry', onClick: loadHistory }}
            />
          ) : !data ? null : (
            <>
              {/* RECEPTION SCOPE */}
              {accessScope === 'RECEPTION' && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: '0.65rem' }}>
                    <GlassCard style={{ padding: '0.65rem 0.85rem' }}>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Registration Fee Status</div>
                      <strong style={{ color: data.registrationPaymentStatus?.status === 'PAID' ? 'var(--status-success)' : 'var(--status-warning)' }}>
                        {data.registrationPaymentStatus?.status || '—'}
                        {data.registrationPaymentStatus?.amount ? ` (${Number(data.registrationPaymentStatus.amount).toFixed(2)} ETB)` : ''}
                      </strong>
                    </GlassCard>
                    <GlassCard style={{ padding: '0.65rem 0.85rem' }}>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Outstanding Reception Balance</div>
                      <strong style={{ color: Number(data.outstandingBalance || 0) > 0 ? 'var(--status-warning)' : 'var(--status-success)' }}>
                        {Number(data.outstandingBalance || 0).toFixed(2)} ETB
                      </strong>
                    </GlassCard>
                    <GlassCard style={{ padding: '0.65rem 0.85rem' }}>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Pending Rx Orders</div>
                      <strong>{data.summary?.pendingPrescriptionsCount ?? 0}</strong>
                    </GlassCard>
                    <GlassCard style={{ padding: '0.65rem 0.85rem' }}>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Total Visits</div>
                      <strong>{data.summary?.totalVisits ?? 0}</strong>
                    </GlassCard>
                  </div>

                  {activeTab === 'OVERVIEW' && <TimelineEventsList events={data.activityTimeline || []} filterNeedle={needle} />}

                  {activeTab === 'VISITS' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                      <div className="phm-section-header phm-section-header--cyan">
                        <span>Reception Visits ({data.visits?.length || 0})</span>
                      </div>
                      <GlassTable
                        columns={[
                          { key: 'visitNumber', header: 'Visit #', render: (r) => <code>{r.visitNumber}</code> },
                          { key: 'tokenNumber', header: 'Token', render: (r) => `#${r.tokenNumber}` },
                          { key: 'visitType', header: 'Type' },
                          { key: 'doctor', header: 'Assigned Doctor', render: (r) => r.assignedDoctorId?.displayName || r.assignedDoctorId?.username || '—' },
                          { key: 'status', header: 'Workflow Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                          { key: 'createdAt', header: 'Registered', render: (r) => new Date(r.createdAt).toLocaleString() },
                        ]}
                        rows={(data.visits || []).filter((v) => matchesHistoryFilter(needle, v.visitNumber, v.status, v.assignedDoctorId?.displayName))}
                        rowKey="_id"
                      />

                      <div className="phm-section-header phm-section-header--purple">
                        <span>Appointments ({data.appointments?.length || 0})</span>
                      </div>
                      <GlassTable
                        columns={[
                          { key: 'appointmentNumber', header: 'Appt #', render: (r) => <code>{r.appointmentNumber}</code> },
                          { key: 'date', header: 'Date & Time', render: (r) => `${r.appointmentDate} ${r.appointmentTime}` },
                          { key: 'doctor', header: 'Doctor', render: (r) => r.doctorId?.displayName || r.doctorId?.username || '—' },
                          { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                        ]}
                        rows={(data.appointments || []).filter((a) => matchesHistoryFilter(needle, a.appointmentNumber, a.appointmentDate, a.status, a.reason))}
                        rowKey="_id"
                      />
                    </div>
                  )}

                  {activeTab === 'FINANCE' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                      <div className="phm-section-header phm-section-header--emerald">
                        <span>Invoices ({data.invoices?.length || 0})</span>
                      </div>
                      <GlassTable
                        columns={[
                          { key: 'invoiceNumber', header: 'Invoice #', render: (r) => <code>{r.invoiceNumber}</code> },
                          { key: 'invoiceCategory', header: 'Category' },
                          { key: 'totalAmount', header: 'Total', render: (r) => `${Number(r.totalAmount || 0).toFixed(2)} ETB` },
                          { key: 'balanceAmount', header: 'Balance', render: (r) => `${Number(r.balanceAmount || 0).toFixed(2)} ETB` },
                          { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                        ]}
                        rows={(data.invoices || []).filter((inv) => matchesHistoryFilter(needle, inv.invoiceNumber, inv.invoiceCategory, inv.status))}
                        rowKey="_id"
                      />

                      <div className="phm-section-header phm-section-header--amber">
                        <span>Payments &amp; Receipts ({data.payments?.length || 0})</span>
                      </div>
                      <GlassTable
                        columns={[
                          { key: 'paymentNumber', header: 'Payment #', render: (r) => <code>{r.paymentNumber}</code> },
                          { key: 'invoice', header: 'Invoice', render: (r) => <code>{r.invoiceId?.invoiceNumber || '—'}</code> },
                          { key: 'amount', header: 'Amount', render: (r) => `${Number(r.amount || 0).toFixed(2)} ETB` },
                          { key: 'paymentMethod', header: 'Method' },
                          { key: 'collectedAt', header: 'Confirmed At', render: (r) => new Date(r.collectedAt).toLocaleString() },
                        ]}
                        rows={(data.payments || []).filter((pay) => matchesHistoryFilter(needle, pay.paymentNumber, pay.paymentMethod, pay.invoiceId?.invoiceNumber))}
                        rowKey="_id"
                      />
                    </div>
                  )}

                  {activeTab === 'PHARMACY' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                      <div className="phm-section-header phm-section-header--amber">
                        <span>Prescription Payment &amp; Dispensing ({data.prescriptions?.length || 0})</span>
                      </div>
                      {(data.prescriptions || [])
                        .filter((rx) => matchesHistoryFilter(needle, rx.prescriptionNumber, rx.paymentStatus, rx.dispenseStatus, rx.items))
                        .map((rx) => (
                          <GlassCard key={rx._id} style={{ padding: '0.8rem 0.95rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                              <div>
                                <code>{rx.prescriptionNumber}</code> · <span className="glass-sidebar__badge">{rx.paymentStatus}</span>{' '}
                                <span className="glass-sidebar__badge">{rx.dispenseStatus}</span>
                              </div>
                              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                                Issued {new Date(rx.issuedAt || rx.createdAt).toLocaleString()}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.79rem', color: 'var(--text-secondary)', marginTop: '0.28rem' }}>
                              Doctor: {rx.prescribingDoctorName || rx.doctorId?.displayName || 'OPD'} · Invoice:{' '}
                              {rx.invoiceId?.invoiceNumber || '—'} · Total:{' '}
                              {rx.invoiceId ? `${Number(rx.invoiceId.totalAmount || 0).toFixed(2)} ETB` : 'External'}
                              {rx.dispensedAt ? ` · Dispensed ${new Date(rx.dispensedAt).toLocaleString()}` : ''}
                            </div>
                            <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                              {(rx.items || []).map((it) => `${it.medicineName} (${it.dispensedQuantity || 0}/${it.quantity})`).join(' · ')}
                            </div>
                          </GlassCard>
                        ))}
                    </div>
                  )}
                </>
              )}

              {/* NESTED FULL-DETAIL PREVIEW OVERLAY (preserves tab & scroll position on Back) */}
              {detailPreview ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                  <NestedDetailBackBar title={detailPreview.title} onBack={closeNestedDetail} />
                  {detailPreview.type === 'LAB' && (
                    <FullLabReportDetailView
                      report={detailPreview.record}
                      patient={data.patient}
                      clinicInfo={data.clinicInfo}
                      onOpenPdfModal={(reqId) => setPreviewLabRequestId(reqId)}
                    />
                  )}
                  {detailPreview.type === 'ULTRASOUND' && (
                    <FullUltrasoundDetailView
                      report={detailPreview.record}
                      patient={data.patient}
                      clinicInfo={data.clinicInfo}
                    />
                  )}
                  {detailPreview.type === 'PRESCRIPTION' && (
                    <FullPrescriptionDetailView
                      prescription={detailPreview.record}
                      patient={data.patient}
                      clinicInfo={data.clinicInfo}
                    />
                  )}
                  {detailPreview.type === 'ADMISSION' && (
                    <FullAdmissionDetailView
                      admission={detailPreview.record}
                      patient={data.patient}
                      clinicInfo={data.clinicInfo}
                    />
                  )}
                  {detailPreview.type === 'CONSULTATION' && (
                    <FullConsultationDetailView
                      entry={detailPreview.record}
                      patient={data.patient}
                      clinicInfo={data.clinicInfo}
                      onOpenLab={(lr) => openNestedDetail('LAB', lr, `${lr.requestNumber} — Laboratory Report`)}
                      onOpenUltrasound={(us) => openNestedDetail('ULTRASOUND', us, `${us.reportNumber || ''} — ${us.reportTitle || us.examinationType}`)}
                      onOpenPrescription={(rx) => openNestedDetail('PRESCRIPTION', rx, `Prescription ${rx.prescriptionNumber}`)}
                    />
                  )}
                </div>
              ) : (
              <>
              {/* OPD CLINICAL SCOPE */}
              {accessScope === 'OPD_CLINICAL' && (
                <>
                  {/* Compact Overview Counters */}
                  <div className="phm-overview-grid" data-testid="phm-opd-overview-counters">
                    <div className="phm-overview-pill">
                      <span className="phm-overview-pill__label">Consultations</span>
                      <span className="phm-overview-pill__val">{data.summary?.totalConsultations ?? data.visitTimeline?.length ?? 0}</span>
                    </div>
                    <div className="phm-overview-pill">
                      <span className="phm-overview-pill__label">Lab Reports</span>
                      <span className="phm-overview-pill__val" style={{ color: '#34d399' }}>{data.summary?.totalLabRequests ?? data.labRequests?.length ?? 0}</span>
                    </div>
                    <div className="phm-overview-pill">
                      <span className="phm-overview-pill__label">US / CT / MRI</span>
                      <span className="phm-overview-pill__val" style={{ color: '#7dd3fc' }}>
                        {(data.ultrasoundReports?.length || 0) + (data.radiologyReports?.length || 0)}
                      </span>
                    </div>
                    <div className="phm-overview-pill">
                      <span className="phm-overview-pill__label">Prescriptions</span>
                      <span className="phm-overview-pill__val" style={{ color: '#fcd34d' }}>{data.prescriptions?.length ?? 0}</span>
                    </div>
                    <div className="phm-overview-pill">
                      <span className="phm-overview-pill__label">Bed Admissions</span>
                      <span className="phm-overview-pill__val" style={{ color: '#5eead4' }}>{data.admissions?.length ?? 0}</span>
                    </div>
                  </div>

                  {data.allergies?.length > 0 && (
                    <GlassNotification
                      type="warning"
                      icon={AlertTriangle}
                      title={`Recorded Allergies (${data.allergies.length})`}
                      message={data.allergies.map((a) => `${a.allergen} (${a.severity}${a.reaction ? ` — ${a.reaction}` : ''})`).join(' · ')}
                    />
                  )}

                  {data.followUpRecommendations?.length > 0 && (
                    <GlassCard style={{ padding: '0.75rem 0.9rem', borderColor: 'rgba(168, 85, 247, 0.4)' }}>
                      <div className="phm-section-header phm-section-header--purple" style={{ marginBottom: '0.4rem' }}>
                        <span>Follow-Up Recommendations ({data.followUpRecommendations.length})</span>
                      </div>
                      {data.followUpRecommendations.slice(0, 4).map((fu) => (
                        <div key={fu.id} style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                          <code>{fu.visitNumber || fu.source}</code> · Dr. {fu.doctorName}: <strong>{fu.text}</strong>
                        </div>
                      ))}
                    </GlassCard>
                  )}

                  {activeTab === 'TIMELINE' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                      {Array.isArray(data.unifiedTimeline) && data.unifiedTimeline.length > 0 && (
                        <>
                          <div className="phm-section-header phm-section-header--cyan">
                            <span>Complete Chronological Medical Timeline ({data.unifiedTimeline.length})</span>
                          </div>
                          <UnifiedClinicalTimelinePanel
                            timeline={data.unifiedTimeline}
                            globalSearch={needle}
                            onSelectRecord={handleTimelineRecordSelect}
                          />
                        </>
                      )}

                      <div className="phm-section-header phm-section-header--purple">
                        <span>Clinical Visits &amp; Encounters ({data.visitTimeline?.length || 0})</span>
                      </div>
                      <ExpandableClinicalVisits
                        visitTimeline={data.visitTimeline || []}
                        filterNeedle={needle}
                        expandedVisitIds={expandedVisitIds}
                        onToggle={toggleVisitExpand}
                        onPreviewLabReport={(reqId) => {
                          const found = (data.labRequests || []).find((r) => String(r._id) === String(reqId));
                          if (found) openNestedDetail('LAB', found, `${found.requestNumber} — Laboratory Report`);
                          else setPreviewLabRequestId(reqId);
                        }}
                      />
                    </div>
                  )}

                  {activeTab === 'CONSULTATIONS' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                      {data.vitalSigns?.length > 0 && (
                        <GlassCard style={{ padding: '0.8rem 0.95rem' }}>
                          <div className="phm-section-header phm-section-header--cyan" style={{ marginBottom: '0.5rem' }}>
                            <span>All Recorded Vital Signs ({data.vitalSigns.length})</span>
                          </div>
                          <VitalSignsTable vitals={data.vitalSigns} />
                        </GlassCard>
                      )}
                      <div className="phm-section-header phm-section-header--purple">
                        <span>All Previous Consultations ({data.visitTimeline?.length || 0})</span>
                      </div>
                      {(data.visitTimeline || [])
                        .filter((entry) => matchesHistoryFilter(needle, entry.visit?.visitNumber, entry.consultation, entry.diagnoses))
                        .map((entry) => (
                          <GlassCard key={entry.visit?._id} style={{ padding: '0.8rem 0.95rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                <code>{entry.visit?.visitNumber}</code>
                                <strong>{new Date(entry.visit?.createdAt).toLocaleString()}</strong>
                                <span className="glass-sidebar__badge">{entry.consultation?.clinicalStatus || entry.visit?.status}</span>
                              </div>
                              <GlassButton
                                size="sm"
                                variant="secondary"
                                leftIcon={<Eye size={13} />}
                                onClick={() => openNestedDetail('CONSULTATION', entry, `OPD Consultation — ${entry.visit?.visitNumber}`)}
                              >
                                View Full Details
                              </GlassButton>
                            </div>
                            {entry.consultation?.chiefComplaint && (
                              <div style={{ fontSize: '0.81rem' }}><strong>Chief Complaint:</strong> {entry.consultation.chiefComplaint}</div>
                            )}
                            {entry.diagnoses?.length > 0 && (
                              <div style={{ fontSize: '0.8rem', color: '#fda4af' }}>
                                <strong>Diagnoses:</strong> {entry.diagnoses.map((d) => `${d.description || d.diagnosisName}${d.icd10Code ? ` (${d.icd10Code})` : ''}`).join(' · ')}
                              </div>
                            )}
                            {entry.consultation?.treatmentPlan && (
                              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}><strong>Plan:</strong> {entry.consultation.treatmentPlan}</div>
                            )}
                          </GlassCard>
                        ))}
                    </div>
                  )}

                  {activeTab === 'DIAGNOSTICS' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                      <div className="phm-section-header phm-section-header--emerald">
                        <span>Laboratory, CT, MRI &amp; Radiology Reports ({data.labRequests?.length || 0})</span>
                      </div>
                      {(data.labRequests || [])
                        .filter((lr) => matchesHistoryFilter(needle, lr.requestNumber, lr.workflowStatus, lr.items))
                        .map((lr) => (
                          <GlassCard key={lr._id} style={{ padding: '0.8rem 0.95rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                <code>{lr.requestNumber}</code>
                                {lr.hasCt && <span className="glass-sidebar__badge" style={{ color: '#a5b4fc' }}>CT</span>}
                                {lr.hasMri && <span className="glass-sidebar__badge" style={{ color: '#d8b4fe' }}>MRI</span>}
                                <span className="glass-sidebar__badge">{lr.workflowStatus}</span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                  {new Date(lr.createdAt).toLocaleString()} · Dr. {lr.orderedByDoctorId?.displayName || 'OPD'}
                                </span>
                                <GlassButton
                                  type="button"
                                  size="sm"
                                  variant="primary"
                                  leftIcon={<Eye size={13} />}
                                  onClick={() => openNestedDetail('LAB', lr, `${lr.requestNumber} — Full Report`)}
                                >
                                  View Full Report
                                </GlassButton>
                              </div>
                            </div>
                            {(lr.items || []).map((it) => (
                              <div key={it._id} style={{ marginTop: '0.35rem', fontSize: '0.81rem' }}>
                                <strong>{it.testNameSnapshotEn}</strong> ({it.itemStatus})
                                {it.result?.interpretation && <div style={{ color: 'var(--text-secondary)' }}>Interpretation: {it.result.interpretation}</div>}
                                {it.result?.radiologyFindings && <div style={{ color: 'var(--text-secondary)' }}>Findings: {it.result.radiologyFindings}</div>}
                              </div>
                            ))}
                          </GlassCard>
                        ))}

                      <div className="phm-section-header phm-section-header--cyan">
                        <span>Ultrasound Reports ({data.ultrasoundReports?.length || 0})</span>
                      </div>
                      {(data.ultrasoundReports || [])
                        .filter((us) => matchesHistoryFilter(needle, us.reportNumber, us.examinationType, us.findings, us.impression))
                        .map((us) => (
                          <GlassCard key={us._id} style={{ padding: '0.8rem 0.95rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                <code>{us.reportNumber}</code>
                                <strong>{us.reportTitle || us.examinationType}</strong>
                                <span className="glass-sidebar__badge">{us.reportStatus || us.status}</span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                                  {new Date(us.examinationDate || us.createdAt).toLocaleString()}
                                </span>
                                <GlassButton
                                  type="button"
                                  size="sm"
                                  variant="primary"
                                  leftIcon={<Eye size={13} />}
                                  onClick={() => openNestedDetail('ULTRASOUND', us, `${us.reportNumber || ''} — ${us.reportTitle || us.examinationType}`)}
                                >
                                  View Full Report
                                </GlassButton>
                              </div>
                            </div>
                            {us.impression && (
                              <div style={{ fontSize: '0.8rem', color: 'var(--accent-primary)', marginTop: '0.28rem' }}>
                                <strong>Impression:</strong> {us.impression}
                              </div>
                            )}
                          </GlassCard>
                        ))}
                    </div>
                  )}

                  {activeTab === 'PHARMACY' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      <div className="phm-section-header phm-section-header--amber">
                        <span>Prescriptions &amp; Medication History ({data.prescriptions?.length || 0})</span>
                      </div>
                      {(data.prescriptions || [])
                        .filter((rx) => matchesHistoryFilter(needle, rx.prescriptionNumber, rx.prescriptionMethod, rx.dispenseStatus, rx.items))
                        .map((rx) => (
                          <GlassCard key={rx._id} style={{ padding: '0.8rem 0.95rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                <code>{rx.prescriptionNumber}</code>
                                <span className="glass-sidebar__badge">{rx.prescriptionMethod}</span>
                                <span className="glass-sidebar__badge">{rx.dispenseStatus}</span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                  Dr. {rx.doctorId?.displayName || rx.prescribingDoctorName || 'OPD'} · {new Date(rx.issuedAt || rx.createdAt).toLocaleString()}
                                </span>
                                <GlassButton
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  leftIcon={<Eye size={13} />}
                                  onClick={() => openNestedDetail('PRESCRIPTION', rx, `Prescription ${rx.prescriptionNumber}`)}
                                >
                                  View Full Prescription
                                </GlassButton>
                              </div>
                            </div>
                            <ul style={{ margin: '0.35rem 0 0 1.1rem', padding: 0, fontSize: '0.81rem' }}>
                              {(rx.items || []).map((it) => (
                                <li key={it._id}>
                                  <strong>{it.medicineName} {it.strength}</strong> — {it.dosage} · {it.frequency} · {it.route} · {it.durationDays}d · Qty {it.quantity}
                                  {it.instructions ? ` (${it.instructions})` : ''}
                                </li>
                              ))}
                            </ul>
                          </GlassCard>
                        ))}
                    </div>
                  )}

                  {activeTab === 'ADMISSIONS' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      <div className="phm-section-header phm-section-header--cyan">
                        <span>Clinic Admission &amp; Bed Assignment History ({data.admissions?.length || 0})</span>
                      </div>
                      <AdmissionsHistorySection
                        admissions={data.admissions || []}
                        currency={data.clinicInfo?.currency || 'ETB'}
                        filterNeedle={needle}
                        onSelectAdmission={(adm) => openNestedDetail('ADMISSION', adm, `Admission ${adm.admissionNumber}`)}
                      />
                    </div>
                  )}

                  {activeTab === 'APPOINTMENTS' && (
                    <GlassTable
                      columns={[
                        { key: 'appointmentNumber', header: 'Appt #', render: (r) => <code>{r.appointmentNumber}</code> },
                        { key: 'date', header: 'Scheduled', render: (r) => `${r.appointmentDate} ${r.appointmentTime}` },
                        { key: 'reason', header: 'Reason' },
                        { key: 'doctor', header: 'Doctor', render: (r) => r.doctorId?.displayName || r.doctorId?.username || '—' },
                        { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                      ]}
                      rows={(data.appointments || []).filter((a) => matchesHistoryFilter(needle, a.appointmentNumber, a.reason, a.status))}
                      rowKey="_id"
                    />
                  )}
                </>
              )}

              {/* LABORATORY & RADIOLOGY SCOPE */}
              {accessScope === 'LABORATORY_DIAGNOSTICS' && (
                <>
                  {activeTab === 'OVERVIEW' && (
                    <>
                      <div className="phm-section-header phm-section-header--cyan">
                        <span>Investigation Activity Timeline ({data.activityTimeline?.length || 0})</span>
                      </div>
                      <TimelineEventsList events={data.activityTimeline || []} filterNeedle={needle} />
                    </>
                  )}

                  {activeTab === 'LAB_REQUESTS' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      <div className="phm-section-header phm-section-header--emerald">
                        <span>Previous Laboratory Investigation Requests ({data.labRequests?.length || 0})</span>
                      </div>
                      {(data.labRequests || [])
                        .filter((req) => matchesHistoryFilter(needle, req.requestNumber, req.workflowStatus, req.sampleNumber, req.items))
                        .map((req) => {
                          const idStr = String(req._id);
                          const open = expandedIds.includes(idStr);
                          return (
                            <div key={idStr} className="patient-expand-card">
                              <button
                                type="button"
                                className="patient-expand-card__header"
                                onClick={() => toggleExpand(idStr)}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                  {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                  <code>{req.requestNumber}</code>
                                  <span className="glass-sidebar__badge">{req.workflowStatus}</span>
                                  {req.paymentVerified ? (
                                    <span className="glass-sidebar__badge" style={{ color: 'var(--status-success)' }}>
                                      <CheckCircle2 size={11} style={{ marginRight: 4 }} /> Clearance Confirmed
                                    </span>
                                  ) : (
                                    <span className="glass-sidebar__badge" style={{ color: 'var(--status-warning)' }}>
                                      Payment Pending
                                    </span>
                                  )}
                                </div>
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                  Dr. {req.orderedByDoctorId?.displayName || req.orderedByDoctorId?.username || 'OPD'} ·{' '}
                                  {new Date(req.createdAt).toLocaleString()}
                                </span>
                              </button>

                              {open && (
                                <div style={{ padding: '0.8rem 1rem', borderTop: '1px solid var(--glass-border)', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                                  <div style={{ fontSize: '0.79rem', color: 'var(--text-secondary)' }}>
                                    Sample: <code>{req.sampleNumber || 'Pending'}</code> ({req.sampleType || '—'}) · Visit:{' '}
                                    <code>{req.visitId?.visitNumber || '—'}</code>
                                  </div>
                                  {(req.items || []).map((it) => (
                                    <GlassCard key={it._id} style={{ padding: '0.7rem 0.85rem' }}>
                                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                                        <strong>{it.testNameSnapshotEn}</strong>
                                        <span className="glass-sidebar__badge">{it.itemStatus}</span>
                                      </div>
                                      {it.result ? (
                                        <div style={{ marginTop: '0.35rem', fontSize: '0.8rem' }}>
                                          {it.result.parameters?.length > 0 && (
                                            <GlassTable
                                              columns={[
                                                { key: 'label', header: 'Parameter' },
                                                { key: 'value', header: 'Result', render: (pm) => <strong>{pm.value || '—'}</strong> },
                                                { key: 'unit', header: 'Unit' },
                                                { key: 'referenceRange', header: 'Reference' },
                                                { key: 'flag', header: 'Flag', render: (pm) => <span className="glass-sidebar__badge">{pm.flag}</span> },
                                              ]}
                                              rows={it.result.parameters}
                                              rowKey="key"
                                            />
                                          )}
                                          {(it.result.parameters || []).some((pm) => pm.interpretation?.trim()) && (
                                            <div style={{ marginTop: '0.3rem', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                                              {(it.result.parameters || [])
                                                .filter((pm) => pm.interpretation?.trim())
                                                .map((pm, pmIdx) => (
                                                  <div key={`ph-pi-${pm.key}-${pmIdx}`} style={{ color: 'var(--text-secondary)', fontSize: '0.76rem' }}>
                                                    <strong>Interpretation ({pm.label}):</strong> {pm.interpretation}
                                                  </div>
                                                ))}
                                            </div>
                                          )}
                                          {it.result.interpretation && (
                                            <div style={{ marginTop: '0.3rem', color: 'var(--text-secondary)' }}>
                                              <strong>Interpretation:</strong> {it.result.interpretation}
                                            </div>
                                          )}
                                          {it.result.radiologyFindings && (
                                            <div style={{ marginTop: '0.25rem', color: 'var(--text-secondary)' }}>
                                              <strong>Radiology Findings:</strong> {it.result.radiologyFindings}
                                            </div>
                                          )}
                                        </div>
                                      ) : (
                                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                                          Result entry pending.
                                        </div>
                                      )}
                                    </GlassCard>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  )}

                  {activeTab === 'RADIOLOGY' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                      <div className="phm-section-header phm-section-header--cyan">
                        <span>Radiology Requests ({data.radiologyRequests?.length || 0}) &amp; Finalized Ultrasound ({data.ultrasoundReports?.length || 0})</span>
                      </div>
                      {(data.radiologyRequests || [])
                        .filter((req) => matchesHistoryFilter(needle, req.requestNumber, req.items))
                        .map((req) => (
                          <GlassCard key={req._id} style={{ padding: '0.8rem 0.95rem' }}>
                            <code>{req.requestNumber}</code> · <span className="glass-sidebar__badge">{req.workflowStatus}</span>
                            {(req.items || []).map((it) => (
                              <div key={it._id} style={{ fontSize: '0.81rem', marginTop: '0.25rem' }}>
                                <strong>{it.testNameSnapshotEn}</strong> — {it.result?.radiologyFindings || it.result?.impression || it.itemStatus}
                              </div>
                            ))}
                          </GlassCard>
                        ))}
                      {(data.ultrasoundReports || [])
                        .filter((us) => matchesHistoryFilter(needle, us.reportNumber, us.examinationType, us.findings, us.impression))
                        .map((us) => (
                          <GlassCard key={us._id} style={{ padding: '0.8rem 0.95rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                              <div>
                                <code>{us.reportNumber}</code> · <strong>{us.reportTitle || us.examinationType}</strong>
                              </div>
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                Dr. {us.doctorId?.displayName || us.doctorId?.username || 'OPD'}
                              </span>
                            </div>
                            {us.findings && <div style={{ fontSize: '0.8rem', marginTop: '0.25rem' }}>{us.findings}</div>}
                            {us.impression && (
                              <div style={{ fontSize: '0.8rem', color: 'var(--accent-primary)', marginTop: '0.2rem' }}>
                                Impression: {us.impression}
                              </div>
                            )}
                          </GlassCard>
                        ))}
                    </div>
                  )}
                </>
              )}

              {/* ADMIN FULL SCOPE */}
              {accessScope === 'ADMIN_FULL' && (
                <>
                  {activeTab === 'OVERVIEW' && <TimelineEventsList events={data.activityTimeline || []} filterNeedle={needle} />}

                  {activeTab === 'VISITS' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                      <div className="phm-section-header phm-section-header--cyan">
                        <span>Visits ({data.visits?.length || 0})</span>
                      </div>
                      <GlassTable
                        columns={[
                          { key: 'visitNumber', header: 'Visit #', render: (r) => <code>{r.visitNumber}</code> },
                          { key: 'tokenNumber', header: 'Token', render: (r) => `#${r.tokenNumber}` },
                          { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                          { key: 'doctor', header: 'Doctor', render: (r) => r.assignedDoctorId?.displayName || '—' },
                          { key: 'createdAt', header: 'Date', render: (r) => new Date(r.createdAt).toLocaleString() },
                        ]}
                        rows={(data.visits || []).filter((v) => matchesHistoryFilter(needle, v.visitNumber, v.status))}
                        rowKey="_id"
                      />
                      <div className="phm-section-header phm-section-header--purple">
                        <span>Appointments ({data.appointments?.length || 0})</span>
                      </div>
                      <GlassTable
                        columns={[
                          { key: 'appointmentNumber', header: 'Appt #', render: (r) => <code>{r.appointmentNumber}</code> },
                          { key: 'date', header: 'Scheduled', render: (r) => `${r.appointmentDate} ${r.appointmentTime}` },
                          { key: 'reason', header: 'Reason' },
                          { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                        ]}
                        rows={(data.appointments || []).filter((a) => matchesHistoryFilter(needle, a.appointmentNumber, a.reason, a.status))}
                        rowKey="_id"
                      />
                    </div>
                  )}

                  {activeTab === 'CLINICAL' && (
                    <ExpandableClinicalVisits
                      visitTimeline={data.visitTimeline || []}
                      filterNeedle={needle}
                      expandedVisitIds={expandedVisitIds}
                      onToggle={toggleVisitExpand}
                      onPreviewLabReport={(reqId) => setPreviewLabRequestId(reqId)}
                    />
                  )}

                  {activeTab === 'DIAGNOSTICS' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                      <div className="phm-section-header phm-section-header--emerald">
                        <span>Lab, Radiology, CT, MRI &amp; Ultrasound Records</span>
                      </div>
                      {(data.labRequests || [])
                        .filter((lr) => matchesHistoryFilter(needle, lr.requestNumber, lr.items))
                        .map((lr) => (
                          <GlassCard key={lr._id} style={{ padding: '0.8rem 0.95rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                              <div>
                                <code>{lr.requestNumber}</code> · <span className="glass-sidebar__badge">{lr.workflowStatus}</span>
                              </div>
                              <GlassButton
                                type="button"
                                size="sm"
                                variant="primary"
                                leftIcon={<Eye size={13} />}
                                onClick={() => openNestedDetail('LAB', lr, `${lr.requestNumber} — Full Report`)}
                              >
                                View Full Report
                              </GlassButton>
                            </div>
                            {(lr.items || []).map((it) => (
                              <div key={it._id} style={{ fontSize: '0.8rem', marginTop: '0.25rem' }}>
                                <strong>{it.testNameSnapshotEn}</strong> — {it.result?.interpretation || it.itemStatus}
                              </div>
                            ))}
                          </GlassCard>
                        ))}
                      {(data.ultrasoundReports || [])
                        .filter((us) => matchesHistoryFilter(needle, us.reportNumber, us.examinationType, us.impression))
                        .map((us) => (
                          <GlassCard key={us._id} style={{ padding: '0.8rem 0.95rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                            <div>
                              <code>{us.reportNumber}</code> · <strong>{us.reportTitle || us.examinationType}</strong> — {us.impression || us.reportStatus}
                            </div>
                            <GlassButton
                              type="button"
                              size="sm"
                              variant="primary"
                              leftIcon={<Eye size={13} />}
                              onClick={() => openNestedDetail('ULTRASOUND', us, `${us.reportNumber || ''} — ${us.reportTitle || us.examinationType}`)}
                            >
                              View Full Report
                            </GlassButton>
                          </GlassCard>
                        ))}
                    </div>
                  )}

                  {activeTab === 'ADMISSIONS' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      <div className="phm-section-header phm-section-header--cyan">
                        <span>Clinic Admission &amp; Bed Assignment History ({data.admissions?.length || 0})</span>
                      </div>
                      <AdmissionsHistorySection
                        admissions={data.admissions || []}
                        currency={data.clinicInfo?.currency || 'ETB'}
                        filterNeedle={needle}
                        onSelectAdmission={(adm) => openNestedDetail('ADMISSION', adm, `Admission ${adm.admissionNumber}`)}
                      />
                    </div>
                  )}

                  {activeTab === 'FINANCE' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                      <div className="phm-section-header phm-section-header--amber">
                        <span>Invoices ({data.invoices?.length || 0}) &amp; Prescriptions ({data.prescriptions?.length || 0})</span>
                      </div>
                      <GlassTable
                        columns={[
                          { key: 'invoiceNumber', header: 'Invoice #', render: (r) => <code>{r.invoiceNumber}</code> },
                          { key: 'invoiceCategory', header: 'Category' },
                          { key: 'totalAmount', header: 'Total', render: (r) => `${Number(r.totalAmount || 0).toFixed(2)} ETB` },
                          { key: 'balanceAmount', header: 'Balance', render: (r) => `${Number(r.balanceAmount || 0).toFixed(2)} ETB` },
                          { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                        ]}
                        rows={(data.invoices || []).filter((inv) => matchesHistoryFilter(needle, inv.invoiceNumber, inv.invoiceCategory, inv.status))}
                        rowKey="_id"
                      />
                      <GlassTable
                        columns={[
                          { key: 'prescriptionNumber', header: 'Rx #', render: (r) => <code>{r.prescriptionNumber}</code> },
                          { key: 'prescriptionMethod', header: 'Channel' },
                          { key: 'paymentStatus', header: 'Payment' },
                          { key: 'dispenseStatus', header: 'Dispense' },
                        ]}
                        rows={(data.prescriptions || []).filter((rx) => matchesHistoryFilter(needle, rx.prescriptionNumber, rx.dispenseStatus))}
                        rowKey="_id"
                      />
                    </div>
                  )}

                  {activeTab === 'AUDIT' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      <div className="phm-section-header phm-section-header--rose">
                        <span>Audit Log Trail ({data.auditLogs?.length || 0})</span>
                      </div>
                      <GlassTable
                        columns={[
                          { key: 'timestamp', header: 'Time', render: (r) => new Date(r.timestamp).toLocaleString() },
                          { key: 'action', header: 'Action', render: (r) => <code>{r.action}</code> },
                          { key: 'actorUsernameSnapshot', header: 'Actor' },
                          { key: 'actorRole', header: 'Role' },
                          { key: 'entityType', header: 'Entity' },
                        ]}
                        rows={(data.auditLogs || []).filter((a) => matchesHistoryFilter(needle, a.action, a.actorUsernameSnapshot, a.actorRole, a.entityType))}
                        rowKey="_id"
                      />
                    </div>
                  )}
                </>
              )}
              </>
              )}
            </>
          )}
        </div>
      </div>

      <LabReportPreviewModal
        isOpen={Boolean(previewLabRequestId)}
        requestId={previewLabRequestId}
        onClose={() => setPreviewLabRequestId(null)}
      />

      {reactivateOpen && data?.patient && (
        <ReactivatePatientCardModal
          isOpen={reactivateOpen}
          patient={{
            ...data.patient,
            roleSummary: {
              lastVisitDate: data.visits?.[0]?.createdAt || null,
              lastVisitNumber: data.visits?.[0]?.visitNumber || null,
              totalVisits: data.visits?.length || 0,
            },
          }}
          onClose={() => setReactivateOpen(false)}
          onSuccess={() => loadHistory()}
        />
      )}
    </div>
  );
}
