import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  ArrowLeft,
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
  ExternalLink,
} from 'lucide-react';
import {
  GlassPanel,
  GlassCard,
  GlassButton,
  GlassTable,
  GlassNotification,
} from '../../components/glass';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { advancedService } from '../../services/advanced.service';
import {
  formatRelativeTime,
  getPatientStatusToneMeta,
} from '../../utils/visitStatus';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

const ROLE_SEARCH_BASE = {
  SYSTEM_ADMIN: '/admin/search',
  RECEPTIONIST: '/reception/search',
  OPD_DOCTOR: '/opd/search',
  LABORATORY: '/lab/search',
};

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
    { key: 'TIMELINE', label: 'Timeline & Chronological Visits', Icon: Stethoscope },
    { key: 'CONSULTATIONS', label: 'Consultations & Vitals', Icon: Activity },
    { key: 'DIAGNOSTICS', label: 'Lab, Radiology & Ultrasound', Icon: FlaskConical },
    { key: 'PHARMACY', label: 'Prescriptions & Dispensing', Icon: Pill },
    { key: 'APPOINTMENTS', label: 'Appointments', Icon: CalendarClock },
  ],
  LABORATORY_DIAGNOSTICS: [
    { key: 'OVERVIEW', label: 'Investigation Timeline', Icon: Activity },
    { key: 'LAB_REQUESTS', label: 'Laboratory Requests & Results', Icon: FlaskConical },
    { key: 'RADIOLOGY', label: 'Radiology & Ultrasound', Icon: ScanLine },
  ],
  ADMIN_FULL: [
    { key: 'OVERVIEW', label: 'Activity Timeline', Icon: Activity },
    { key: 'VISITS', label: 'Visits & Appointments', Icon: CalendarClock },
    { key: 'CLINICAL', label: 'OPD Clinical Records', Icon: Stethoscope },
    { key: 'DIAGNOSTICS', label: 'Lab, Radiology & Ultrasound', Icon: FlaskConical },
    { key: 'FINANCE', label: 'Pharmacy & Finance', Icon: CreditCard },
    { key: 'AUDIT', label: 'Audit Trail', Icon: ShieldAlert },
  ],
};

function ActivityTimelineList({ events = [] }) {
  if (!events.length) {
    return (
      <div style={{ padding: '1rem', color: 'var(--text-muted)', fontSize: '0.86rem' }}>
        No recorded workflow activity yet for this patient.
      </div>
    );
  }
  return (
    <div className="patient-timeline" data-testid="patient-activity-timeline">
      {events.map((ev) => {
        const toneMeta = getPatientStatusToneMeta(ev.tone || 'info');
        return (
          <div key={ev.id} className="patient-timeline__item">
            <span
              className="patient-timeline__dot"
              style={{ background: toneMeta.dotColor }}
            />
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.5rem',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                {ev.isRecent && <span className="activity-new-tag">NEW</span>}
                <strong style={{ fontSize: '0.9rem' }}>{ev.title}</strong>
                {ev.visitNumber && <code>{ev.visitNumber}</code>}
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {new Date(ev.timestamp).toLocaleString()} ({formatRelativeTime(ev.timestamp)})
              </span>
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
              {ev.description}
            </div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.25rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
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

function ClinicalVisitSection({ visitTimeline = [], onOpenVisit }) {
  const [expandedVisitIds, setExpandedVisitIds] = useState(() =>
    visitTimeline[0]?.visit?._id ? [String(visitTimeline[0].visit._id)] : []
  );

  useEffect(() => {
    if (visitTimeline[0]?.visit?._id && expandedVisitIds.length === 0) {
      setExpandedVisitIds([String(visitTimeline[0].visit._id)]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitTimeline]);

  const toggle = (vid) => {
    setExpandedVisitIds((prev) =>
      prev.includes(vid) ? prev.filter((id) => id !== vid) : [...prev, vid]
    );
  };

  if (!visitTimeline.length) {
    return (
      <div style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>
        No clinical visit records found.
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      {visitTimeline.map((entry) => {
        const v = entry.visit;
        const vid = String(v._id);
        const isOpen = expandedVisitIds.includes(vid);
        return (
          <div key={vid} className="patient-expand-card">
            <button
              type="button"
              className="patient-expand-card__header"
              onClick={() => toggle(vid)}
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
              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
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
                {onOpenVisit && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      leftIcon={<ExternalLink size={13} />}
                      onClick={() => onOpenVisit(vid)}
                    >
                      Open Visit Workspace
                    </GlassButton>
                  </div>
                )}

                {entry.vitals?.length > 0 && (
                  <GlassCard style={{ padding: '0.7rem 0.85rem' }}>
                    <strong style={{ fontSize: '0.84rem' }}>Vital Signs ({entry.vitals.length})</strong>
                    {entry.vitals.map((vt) => (
                      <div key={vt._id} style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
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
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.85rem' }}>
                        OPD Consultation ({entry.consultation.clinicalStatus})
                      </strong>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        Dr. {entry.consultation.doctorId?.displayName || entry.consultation.doctorId?.username || '—'}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.81rem', marginTop: '0.35rem', display: 'grid', gap: '0.25rem' }}>
                      {entry.consultation.chiefComplaint && (
                        <div><strong>Chief Complaint:</strong> {entry.consultation.chiefComplaint}</div>
                      )}
                      {entry.consultation.historyOfPresentIllness && (
                        <div><strong>HPI:</strong> {entry.consultation.historyOfPresentIllness}</div>
                      )}
                      {entry.consultation.physicalExamination && (
                        <div><strong>Physical Exam:</strong> {entry.consultation.physicalExamination}</div>
                      )}
                      {entry.consultation.clinicalFindings && (
                        <div><strong>Clinical Findings:</strong> {entry.consultation.clinicalFindings}</div>
                      )}
                      {entry.consultation.assessment && (
                        <div><strong>Assessment:</strong> {entry.consultation.assessment}</div>
                      )}
                      {entry.consultation.treatmentPlan && (
                        <div><strong>Treatment Plan:</strong> {entry.consultation.treatmentPlan}</div>
                      )}
                      {entry.consultation.followUpInstructions && (
                        <div><strong>Follow-up:</strong> {entry.consultation.followUpInstructions}</div>
                      )}
                    </div>
                  </GlassCard>
                )}

                {entry.diagnoses?.length > 0 && (
                  <GlassCard style={{ padding: '0.7rem 0.85rem' }}>
                    <strong style={{ fontSize: '0.84rem' }}>Diagnoses ({entry.diagnoses.length})</strong>
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.35rem' }}>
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
                    <strong style={{ fontSize: '0.84rem' }}>Laboratory &amp; Radiology ({entry.labRequests.length})</strong>
                    {entry.labRequests.map((lr) => (
                      <div key={lr._id} style={{ marginTop: '0.45rem', fontSize: '0.8rem' }}>
                        <div>
                          <code>{lr.requestNumber}</code> · <span className="glass-sidebar__badge">{lr.workflowStatus}</span>
                        </div>
                        {(lr.items || []).map((it) => (
                          <div key={it._id} style={{ marginLeft: '0.75rem', marginTop: '0.2rem', color: 'var(--text-secondary)' }}>
                            <strong>{it.testNameSnapshotEn}</strong>
                            {it.result?.interpretation ? ` — ${it.result.interpretation}` : ''}
                            {it.result?.radiologyFindings ? ` — Findings: ${it.result.radiologyFindings}` : ''}
                            {it.result?.parameters?.length > 0 && (
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                                {it.result.parameters
                                  .map((pm) => `${pm.label}: ${pm.value} ${pm.unit || ''} (${pm.flag})`)
                                  .join(' · ')}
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
                    <strong style={{ fontSize: '0.84rem' }}>Ultrasound Examinations ({entry.ultrasoundReports.length})</strong>
                    {entry.ultrasoundReports.map((us) => (
                      <div key={us._id} style={{ marginTop: '0.35rem', fontSize: '0.8rem' }}>
                        <code>{us.reportNumber}</code> · <strong>{us.reportTitle || us.examinationType}</strong> ({us.reportStatus || us.status})
                        {us.impression && (
                          <div style={{ color: 'var(--text-secondary)' }}>Impression: {us.impression}</div>
                        )}
                      </div>
                    ))}
                  </GlassCard>
                )}

                {entry.prescriptions?.length > 0 && (
                  <GlassCard style={{ padding: '0.7rem 0.85rem' }}>
                    <strong style={{ fontSize: '0.84rem' }}>Prescriptions ({entry.prescriptions.length})</strong>
                    {entry.prescriptions.map((rx) => (
                      <div key={rx._id} style={{ marginTop: '0.35rem', fontSize: '0.8rem' }}>
                        <code>{rx.prescriptionNumber}</code> · {rx.prescriptionMethod} · Payment: {rx.paymentStatus} · Dispense: {rx.dispenseStatus}
                        <ul style={{ margin: '0.25rem 0 0 1rem', padding: 0 }}>
                          {(rx.items || []).map((it) => (
                            <li key={it._id} style={{ color: 'var(--text-secondary)' }}>
                              {it.medicineName} {it.strength} — {it.dosage}, {it.frequency}, {it.durationDays}d (Qty: {it.quantity}, Dispensed: {it.dispensedQuantity || 0})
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

export default function RolePatientDetailPage() {
  const { patientId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const auth = useAuth();
  const socketCtx = useSocket();

  const role = auth?.user?.role || 'RECEPTIONIST';
  const searchBase = ROLE_SEARCH_BASE[role] || '/reception/search';
  const backQuery = searchParams.get('q') || '';

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('');
  const [expandedIds, setExpandedIds] = useState([]);

  const loadHistory = useCallback(async () => {
    if (!patientId) return;
    setLoading(true);
    setError('');
    try {
      const res = await advancedService.getRolePatientHistory(patientId);
      setData(res);
      const scopeTabs = TABS_BY_SCOPE[res.accessScope] || [];
      setActiveTab((prev) =>
        scopeTabs.some((t) => t.key === prev) ? prev : scopeTabs[0]?.key || ''
      );
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load patient details.');
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadHistory();
    socket.on('queue:updated', refresh);
    socket.on('transfer:arrived', refresh);
    socket.on('payment:confirmed', refresh);
    socket.on('lab:result_ready', refresh);
    socket.on('pharmacy:prescription_created', refresh);
    socket.on('pharmacy:prescription_dispensed', refresh);
    return () => {
      socket.off('queue:updated', refresh);
      socket.off('transfer:arrived', refresh);
      socket.off('payment:confirmed', refresh);
      socket.off('lab:result_ready', refresh);
      socket.off('pharmacy:prescription_created', refresh);
      socket.off('pharmacy:prescription_dispensed', refresh);
    };
  }, [socketCtx?.socket, loadHistory]);

  const tabs = useMemo(
    () => (data?.accessScope ? TABS_BY_SCOPE[data.accessScope] || [] : []),
    [data?.accessScope]
  );

  const toggleExpand = (id) => {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  if (loading && !data) {
    return (
      <PageContent>
        <GlassPanel>
          <ClinicLoadingAnimation
            variant="page"
            label="Loading authorized patient records"
            subtitle="Bethzatha Medium Clinic"
          />
        </GlassPanel>
      </PageContent>
    );
  }

  if (error && !data) {
    return (
      <PageContent>
        <GlassNotification type="danger" message={error} />
        <GlassButton
          variant="secondary"
          leftIcon={<ArrowLeft size={15} />}
          onClick={() => navigate(`${searchBase}${backQuery ? `?q=${encodeURIComponent(backQuery)}` : ''}`)}
        >
          Back to Search Results
        </GlassButton>
      </PageContent>
    );
  }

  if (!data) return null;

  const { patient, currentStatus, latestActivity, accessScope, activityTimeline = [] } = data;
  const toneMeta = getPatientStatusToneMeta(currentStatus?.tone || 'info');

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[SCOPE_LABELS[accessScope] || role, patient?.patientCode || 'Patient']}
        title={patient?.fullName || 'Patient Profile'}
        description={`Permanent Patient ID: ${patient?.patientCode || '—'} · ${SCOPE_LABELS[accessScope] || role}`}
        actions={
          <GlassButton
            variant="secondary"
            leftIcon={<ArrowLeft size={15} />}
            onClick={() => navigate(`${searchBase}${backQuery ? `?q=${encodeURIComponent(backQuery)}` : ''}`)}
          >
            Back to Search Results
          </GlassButton>
        }
      />

      {/* Shared Live Status & Demographics Banner */}
      <GlassPanel elevated>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span className="glass-sidebar__badge">
                <UserCheck size={12} style={{ marginRight: 4 }} />
                {SCOPE_LABELS[accessScope]}
              </span>
              {currentStatus && (
                <span className={`patient-status-pill ${toneMeta.className}`} data-testid="detail-current-status">
                  <span style={{ width: 8, height: 8, borderRadius: '999px', background: toneMeta.dotColor }} />
                  {currentStatus.label}
                </span>
              )}
            </div>
            <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', display: 'flex', gap: '0.8rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
              <span>ID: <code>{patient?.patientCode}</code></span>
              <span>Sex: <strong>{patient?.sex || '—'}</strong></span>
              <span>Age: <strong>{patient?.ageYears != null ? `${patient.ageYears} yrs` : '—'}</strong></span>
              <span>Phone: <strong>{patient?.phone || '—'}</strong></span>
              {patient?.address && <span>Address: <strong>{patient.address}</strong></span>}
              {patient?.registrationDate && (
                <span>Registered: <strong>{new Date(patient.registrationDate).toLocaleDateString()}</strong></span>
              )}
            </div>
          </div>

          {/* Most Recent Activity Box */}
          {latestActivity && (
            <div className="patient-latest-activity-strip" style={{ minWidth: 'min(100%, 340px)', flex: '0 1 420px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  {latestActivity.isRecent && <span className="activity-new-tag">NEW</span>}
                  <strong style={{ fontSize: '0.84rem' }}>{latestActivity.title}</strong>
                </div>
                <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                  <Clock size={12} />
                  {new Date(latestActivity.timestamp).toLocaleString()}
                </span>
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{latestActivity.description}</div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                  <Building2 size={11} /> {latestActivity.department}
                </span>
                <span>Role: {latestActivity.actorRole}</span>
                {latestActivity.actorName && <span>By: {latestActivity.actorName}</span>}
              </div>
            </div>
          )}
        </div>

        {/* Role-specific KPI strip */}
        {accessScope === 'RECEPTION' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.65rem', marginTop: '0.9rem' }}>
            <GlassCard style={{ padding: '0.65rem 0.85rem' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Registration Fee Status</div>
              <strong style={{ color: data.registrationPaymentStatus?.status === 'PAID' ? 'var(--status-success)' : 'var(--status-warning)' }}>
                {data.registrationPaymentStatus?.status || '—'}{' '}
                {data.registrationPaymentStatus?.amount ? `(${Number(data.registrationPaymentStatus.amount).toFixed(2)} ETB)` : ''}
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
        )}

        {accessScope === 'OPD_CLINICAL' && data.allergies?.length > 0 && (
          <div style={{ marginTop: '0.85rem' }}>
            <GlassNotification
              type="warning"
              icon={AlertTriangle}
              title={`Recorded Allergies (${data.allergies.length})`}
              message={data.allergies.map((a) => `${a.allergen} (${a.severity}${a.reaction ? ` — ${a.reaction}` : ''})`).join(' · ')}
            />
          </div>
        )}
      </GlassPanel>

      {/* Role-Specific Tabs */}
      <div className="patient-detail-tabs" role="tablist">
        {tabs.map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeTab === key}
            className={`patient-detail-tab ${activeTab === key ? 'patient-detail-tab--active' : ''}`}
            onClick={() => setActiveTab(key)}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      {/* RECEPTION SCOPE */}
      {accessScope === 'RECEPTION' && (
        <GlassPanel>
          {activeTab === 'OVERVIEW' && <ActivityTimelineList events={activityTimeline} />}

          {activeTab === 'VISITS' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <h3 style={{ margin: 0, fontSize: '0.96rem' }}>Reception Visits ({data.visits?.length || 0})</h3>
              <GlassTable
                columns={[
                  { key: 'visitNumber', header: 'Visit #', render: (r) => <code>{r.visitNumber}</code> },
                  { key: 'tokenNumber', header: 'Token', render: (r) => `#${r.tokenNumber}` },
                  { key: 'visitType', header: 'Type' },
                  { key: 'assignedDepartment', header: 'Department' },
                  {
                    key: 'doctor',
                    header: 'Assigned Doctor',
                    render: (r) => r.assignedDoctorId?.displayName || r.assignedDoctorId?.username || '—',
                  },
                  { key: 'status', header: 'Workflow Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                  { key: 'createdAt', header: 'Registered', render: (r) => new Date(r.createdAt).toLocaleString() },
                ]}
                rows={data.visits || []}
                rowKey="_id"
              />

              <h3 style={{ margin: '0.5rem 0 0', fontSize: '0.96rem' }}>Appointments ({data.appointments?.length || 0})</h3>
              <GlassTable
                columns={[
                  { key: 'appointmentNumber', header: 'Appt #', render: (r) => <code>{r.appointmentNumber}</code> },
                  { key: 'date', header: 'Date & Time', render: (r) => `${r.appointmentDate} ${r.appointmentTime}` },
                  { key: 'doctor', header: 'Doctor', render: (r) => r.doctorId?.displayName || r.doctorId?.username || '—' },
                  { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                ]}
                rows={data.appointments || []}
                rowKey="_id"
              />
            </div>
          )}

          {activeTab === 'FINANCE' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <h3 style={{ margin: 0, fontSize: '0.96rem' }}>Invoices ({data.invoices?.length || 0})</h3>
              <GlassTable
                columns={[
                  { key: 'invoiceNumber', header: 'Invoice #', render: (r) => <code>{r.invoiceNumber}</code> },
                  { key: 'invoiceCategory', header: 'Category' },
                  { key: 'totalAmount', header: 'Total', render: (r) => `${Number(r.totalAmount || 0).toFixed(2)} ETB` },
                  { key: 'balanceAmount', header: 'Balance', render: (r) => `${Number(r.balanceAmount || 0).toFixed(2)} ETB` },
                  { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                  { key: 'createdAt', header: 'Date', render: (r) => new Date(r.createdAt).toLocaleString() },
                ]}
                rows={data.invoices || []}
                rowKey="_id"
              />

              <h3 style={{ margin: '0.5rem 0 0', fontSize: '0.96rem' }}>Payments &amp; Receipts ({data.payments?.length || 0})</h3>
              <GlassTable
                columns={[
                  { key: 'paymentNumber', header: 'Payment #', render: (r) => <code>{r.paymentNumber}</code> },
                  { key: 'invoice', header: 'Invoice', render: (r) => <code>{r.invoiceId?.invoiceNumber || '—'}</code> },
                  { key: 'amount', header: 'Amount', render: (r) => `${Number(r.amount || 0).toFixed(2)} ETB` },
                  { key: 'paymentMethod', header: 'Method' },
                  { key: 'collectedBy', header: 'Cashier', render: (r) => r.collectedBy?.displayName || r.collectedBy?.username || '—' },
                  { key: 'collectedAt', header: 'Confirmed At', render: (r) => new Date(r.collectedAt).toLocaleString() },
                ]}
                rows={data.payments || []}
                rowKey="_id"
              />
            </div>
          )}

          {activeTab === 'PHARMACY' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <h3 style={{ margin: 0, fontSize: '0.96rem' }}>Prescription Payment &amp; Dispensing History ({data.prescriptions?.length || 0})</h3>
              {(data.prescriptions || []).length === 0 ? (
                <div style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>No pharmacy prescription records found.</div>
              ) : (
                data.prescriptions.map((rx) => (
                  <GlassCard key={rx._id} style={{ padding: '0.85rem 1rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <div>
                        <code>{rx.prescriptionNumber}</code> ·{' '}
                        <span className="glass-sidebar__badge">{rx.paymentStatus}</span>{' '}
                        <span className="glass-sidebar__badge">{rx.dispenseStatus}</span>
                      </div>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Issued {new Date(rx.issuedAt || rx.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.3rem' }}>
                      Doctor: {rx.prescribingDoctorName || rx.doctorId?.displayName || 'OPD'} ·{' '}
                      Invoice: {rx.invoiceId?.invoiceNumber || '—'} · Total:{' '}
                      {rx.invoiceId ? `${Number(rx.invoiceId.totalAmount || 0).toFixed(2)} ETB` : 'External'}
                      {rx.dispensedAt ? ` · Dispensed ${new Date(rx.dispensedAt).toLocaleString()}` : ''}
                    </div>
                    <div style={{ fontSize: '0.78rem', marginTop: '0.35rem', color: 'var(--text-muted)' }}>
                      {(rx.items || [])
                        .map((it) => `${it.medicineName} (${it.dispensedQuantity || 0}/${it.quantity})`)
                        .join(' · ')}
                    </div>
                  </GlassCard>
                ))
              )}
            </div>
          )}
        </GlassPanel>
      )}

      {/* OPD DOCTOR CLINICAL SCOPE */}
      {accessScope === 'OPD_CLINICAL' && (
        <GlassPanel>
          {activeTab === 'TIMELINE' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
              <ActivityTimelineList events={activityTimeline} />
              <h3 style={{ margin: '0.3rem 0 0', fontSize: '0.98rem' }}>
                Chronological Visits ({data.visitTimeline?.length || 0})
              </h3>
              <ClinicalVisitSection
                visitTimeline={data.visitTimeline || []}
                onOpenVisit={(vid) => navigate(`/opd/consultation/${vid}?patientId=${patient._id}&visitId=${vid}`)}
              />
            </div>
          )}

          {activeTab === 'CONSULTATIONS' && (
            <ClinicalVisitSection
              visitTimeline={data.visitTimeline || []}
              onOpenVisit={(vid) => navigate(`/opd/consultation/${vid}?patientId=${patient._id}&visitId=${vid}`)}
            />
          )}

          {activeTab === 'DIAGNOSTICS' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <h3 style={{ margin: 0, fontSize: '0.96rem' }}>Laboratory &amp; Radiology Investigations ({data.labRequests?.length || 0})</h3>
              {(data.labRequests || []).map((lr) => (
                <GlassCard key={lr._id} style={{ padding: '0.85rem 1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div>
                      <code>{lr.requestNumber}</code> · Visit <code>{lr.visitNumber || '—'}</code> ·{' '}
                      <span className="glass-sidebar__badge">{lr.workflowStatus}</span>
                    </div>
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      Ordered {new Date(lr.createdAt).toLocaleString()} by {lr.orderedByDoctorId?.displayName || 'OPD Doctor'}
                    </span>
                  </div>
                  <div style={{ marginTop: '0.45rem', fontSize: '0.82rem' }}>
                    {(lr.items || []).map((it) => (
                      <div key={it._id} style={{ marginTop: '0.25rem' }}>
                        <strong>{it.testNameSnapshotEn}</strong> ({it.itemStatus})
                        {it.result?.interpretation && (
                          <div style={{ color: 'var(--text-secondary)' }}>Interpretation: {it.result.interpretation}</div>
                        )}
                        {it.result?.radiologyFindings && (
                          <div style={{ color: 'var(--text-secondary)' }}>Findings: {it.result.radiologyFindings}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </GlassCard>
              ))}

              <h3 style={{ margin: '0.5rem 0 0', fontSize: '0.96rem' }}>Ultrasound Reports ({data.ultrasoundReports?.length || 0})</h3>
              {(data.ultrasoundReports || []).map((us) => (
                <GlassCard key={us._id} style={{ padding: '0.85rem 1rem' }}>
                  <div>
                    <code>{us.reportNumber}</code> · <strong>{us.reportTitle || us.examinationType}</strong> ·{' '}
                    <span className="glass-sidebar__badge">{us.reportStatus || us.status}</span>
                  </div>
                  {us.findings && <div style={{ fontSize: '0.81rem', marginTop: '0.3rem' }}>Findings: {us.findings}</div>}
                  {us.impression && <div style={{ fontSize: '0.81rem', color: 'var(--accent-primary)', marginTop: '0.2rem' }}>Impression: {us.impression}</div>}
                </GlassCard>
              ))}
            </div>
          )}

          {activeTab === 'PHARMACY' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {(data.prescriptions || []).map((rx) => (
                <GlassCard key={rx._id} style={{ padding: '0.85rem 1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <div>
                      <code>{rx.prescriptionNumber}</code> · <span className="glass-sidebar__badge">{rx.prescriptionMethod}</span>{' '}
                      <span className="glass-sidebar__badge">{rx.dispenseStatus}</span>
                    </div>
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      {new Date(rx.issuedAt || rx.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <ul style={{ margin: '0.35rem 0 0 1.1rem', padding: 0, fontSize: '0.82rem' }}>
                    {(rx.items || []).map((it) => (
                      <li key={it._id}>
                        <strong>{it.medicineName} {it.strength}</strong> — {it.dosage} · {it.route} · {it.frequency} · {it.durationDays}d · Qty {it.quantity} (Dispensed {it.dispensedQuantity || 0})
                      </li>
                    ))}
                  </ul>
                </GlassCard>
              ))}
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
              rows={data.appointments || []}
              rowKey="_id"
            />
          )}
        </GlassPanel>
      )}

      {/* LABORATORY & RADIOLOGY SCOPE */}
      {accessScope === 'LABORATORY_DIAGNOSTICS' && (
        <GlassPanel>
          {activeTab === 'OVERVIEW' && <ActivityTimelineList events={activityTimeline} />}

          {activeTab === 'LAB_REQUESTS' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {(data.labRequests || []).length === 0 ? (
                <div style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>
                  No laboratory investigation requests recorded for this patient.
                </div>
              ) : (
                data.labRequests.map((req) => {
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
                        <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          Requested by Dr. {req.orderedByDoctorId?.displayName || req.orderedByDoctorId?.username || 'OPD'} ·{' '}
                          {new Date(req.createdAt).toLocaleString()}
                        </span>
                      </button>

                      {open && (
                        <div style={{ padding: '0.85rem 1rem', borderTop: '1px solid var(--glass-border)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                            <span>
                              Sample: <code>{req.sampleNumber || 'Pending'}</code> ({req.sampleType || '—'}) · Visit:{' '}
                              <code>{req.visitId?.visitNumber || '—'}</code>
                            </span>
                            <GlassButton
                              size="sm"
                              variant="secondary"
                              onClick={() => navigate(`/lab/requests/${req._id}`)}
                            >
                              Open Lab Request
                            </GlassButton>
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
                                  {it.result.interpretation && (
                                    <div style={{ marginTop: '0.35rem', color: 'var(--text-secondary)' }}>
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
                                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                                  Result entry pending.
                                </div>
                              )}
                            </GlassCard>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeTab === 'RADIOLOGY' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <h3 style={{ margin: 0, fontSize: '0.96rem' }}>Radiology Requests ({data.radiologyRequests?.length || 0})</h3>
              {(data.radiologyRequests || []).map((req) => (
                <GlassCard key={req._id} style={{ padding: '0.85rem 1rem' }}>
                  <code>{req.requestNumber}</code> · <span className="glass-sidebar__badge">{req.workflowStatus}</span>
                  {(req.items || []).map((it) => (
                    <div key={it._id} style={{ fontSize: '0.81rem', marginTop: '0.25rem' }}>
                      <strong>{it.testNameSnapshotEn}</strong> — {it.result?.radiologyFindings || it.result?.impression || it.itemStatus}
                    </div>
                  ))}
                </GlassCard>
              ))}

              <h3 style={{ margin: '0.4rem 0 0', fontSize: '0.96rem' }}>Finalized Ultrasound Reports ({data.ultrasoundReports?.length || 0})</h3>
              {(data.ultrasoundReports || []).map((us) => (
                <GlassCard key={us._id} style={{ padding: '0.85rem 1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <div>
                      <code>{us.reportNumber}</code> · <strong>{us.reportTitle || us.examinationType}</strong>
                    </div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Dr. {us.doctorId?.displayName || us.doctorId?.username || 'OPD'}
                    </span>
                  </div>
                  {us.findings && <div style={{ fontSize: '0.8rem', marginTop: '0.3rem' }}>{us.findings}</div>}
                  {us.impression && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--accent-primary)', marginTop: '0.2rem' }}>
                      Impression: {us.impression}
                    </div>
                  )}
                </GlassCard>
              ))}
            </div>
          )}
        </GlassPanel>
      )}

      {/* SYSTEM ADMIN FULL SCOPE */}
      {accessScope === 'ADMIN_FULL' && (
        <GlassPanel>
          {activeTab === 'OVERVIEW' && <ActivityTimelineList events={activityTimeline} />}

          {activeTab === 'VISITS' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <GlassTable
                columns={[
                  { key: 'visitNumber', header: 'Visit #', render: (r) => <code>{r.visitNumber}</code> },
                  { key: 'tokenNumber', header: 'Token', render: (r) => `#${r.tokenNumber}` },
                  { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                  { key: 'doctor', header: 'Doctor', render: (r) => r.assignedDoctorId?.displayName || '—' },
                  { key: 'createdAt', header: 'Date', render: (r) => new Date(r.createdAt).toLocaleString() },
                ]}
                rows={data.visits || []}
                rowKey="_id"
              />
              <GlassTable
                columns={[
                  { key: 'appointmentNumber', header: 'Appt #', render: (r) => <code>{r.appointmentNumber}</code> },
                  { key: 'date', header: 'Scheduled', render: (r) => `${r.appointmentDate} ${r.appointmentTime}` },
                  { key: 'reason', header: 'Reason' },
                  { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                ]}
                rows={data.appointments || []}
                rowKey="_id"
              />
            </div>
          )}

          {activeTab === 'CLINICAL' && <ClinicalVisitSection visitTimeline={data.visitTimeline || []} />}

          {activeTab === 'DIAGNOSTICS' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
              {(data.labRequests || []).map((lr) => (
                <GlassCard key={lr._id} style={{ padding: '0.85rem 1rem' }}>
                  <code>{lr.requestNumber}</code> · <span className="glass-sidebar__badge">{lr.workflowStatus}</span>
                  {(lr.items || []).map((it) => (
                    <div key={it._id} style={{ fontSize: '0.8rem', marginTop: '0.25rem' }}>
                      <strong>{it.testNameSnapshotEn}</strong> — {it.result?.interpretation || it.itemStatus}
                    </div>
                  ))}
                </GlassCard>
              ))}
              {(data.ultrasoundReports || []).map((us) => (
                <GlassCard key={us._id} style={{ padding: '0.85rem 1rem' }}>
                  <code>{us.reportNumber}</code> · <strong>{us.reportTitle || us.examinationType}</strong> — {us.impression || us.reportStatus || us.status}
                </GlassCard>
              ))}
            </div>
          )}

          {activeTab === 'FINANCE' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <GlassTable
                columns={[
                  { key: 'invoiceNumber', header: 'Invoice #', render: (r) => <code>{r.invoiceNumber}</code> },
                  { key: 'invoiceCategory', header: 'Category' },
                  { key: 'totalAmount', header: 'Total', render: (r) => `${Number(r.totalAmount || 0).toFixed(2)} ETB` },
                  { key: 'balanceAmount', header: 'Balance', render: (r) => `${Number(r.balanceAmount || 0).toFixed(2)} ETB` },
                  { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
                ]}
                rows={data.invoices || []}
                rowKey="_id"
              />
              <GlassTable
                columns={[
                  { key: 'prescriptionNumber', header: 'Rx #', render: (r) => <code>{r.prescriptionNumber}</code> },
                  { key: 'prescriptionMethod', header: 'Channel' },
                  { key: 'paymentStatus', header: 'Payment' },
                  { key: 'dispenseStatus', header: 'Dispense' },
                ]}
                rows={data.prescriptions || []}
                rowKey="_id"
              />
            </div>
          )}

          {activeTab === 'AUDIT' && (
            <GlassTable
              columns={[
                { key: 'timestamp', header: 'Time', render: (r) => new Date(r.timestamp).toLocaleString() },
                { key: 'action', header: 'Action', render: (r) => <code>{r.action}</code> },
                { key: 'actorUsernameSnapshot', header: 'Actor' },
                { key: 'actorRole', header: 'Role' },
                { key: 'entityType', header: 'Entity' },
              ]}
              rows={data.auditLogs || []}
              rowKey="_id"
            />
          )}
        </GlassPanel>
      )}
    </PageContent>
  );
}
