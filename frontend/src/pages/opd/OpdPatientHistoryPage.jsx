import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  Search,
  CalendarClock,
  Stethoscope,
  FlaskConical,
  Pill,
  Activity,
  ScanLine,
  Download,
  PlayCircle,
  Eye,
  X,
  ExternalLink,
} from 'lucide-react';
import {
  GlassPanel,
  GlassCard,
  GlassInput,
  GlassTable,
  GlassButton,
  GlassNotification,
  GlassDateFilterBar,
} from '../../components/glass';
import {
  buildDateFilterQueryParams,
  parseDateFilterFromSearchParams,
  applyDateFilterToSearchParams,
} from '../../utils/dateFilter';
import { receptionService } from '../../services/reception.service';
import { opdService } from '../../services/opd.service';
import { getPatientStatusToneMeta, formatCalendarDate } from '../../utils/visitStatus';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import PatientHistoryModal from '../../components/common/PatientHistoryModal';

export default function OpdPatientHistoryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [debouncedQ, setDebouncedQ] = useState(() => searchParams.get('q') || '');
  const [dateFilter, setDateFilter] = useState(() =>
    parseDateFilterFromSearchParams(searchParams, 'ALL')
  );
  const [page, setPage] = useState(1);

  const [historyRecords, setHistoryRecords] = useState([]);
  const [historyMeta, setHistoryMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loadingRecords, setLoadingRecords] = useState(true);

  const [patients, setPatients] = useState([]);
  const [historyData, setHistoryData] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState('');
  const [modalPatientId, setModalPatientId] = useState(null);
  const [startingConsultation, setStartingConsultation] = useState(false);
  const [selectedPatientId, setSelectedPatientId] = useState(() => searchParams.get('patientId') || '');
  const loadSeqRef = useRef(0);
  const patientSearchSeqRef = useRef(0);
  const startingLockRef = useRef(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q.trim());
      setPage(1);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (selectedPatientId) params.set('patientId', selectedPatientId);
    if (debouncedQ) params.set('q', debouncedQ);
    applyDateFilterToSearchParams(params, dateFilter, 'ALL');
    setSearchParams(params, { replace: true });
  }, [selectedPatientId, debouncedQ, dateFilter, setSearchParams]);

  const loadMedicalHistoryRecords = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoadingRecords(true);
    setError('');
    try {
      const res = await opdService.listMedicalHistory({
        q: debouncedQ || undefined,
        patientId: selectedPatientId || undefined,
        ...buildDateFilterQueryParams(dateFilter),
        page,
        limit: 25,
      });
      if (seq !== loadSeqRef.current) return;
      setHistoryRecords(res?.records || []);
      setHistoryMeta(res?.meta || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err.response?.data?.message || 'Failed to load medical history records.');
    } finally {
      if (seq === loadSeqRef.current) setLoadingRecords(false);
    }
  }, [debouncedQ, selectedPatientId, dateFilter, page]);

  useEffect(() => {
    loadMedicalHistoryRecords();
  }, [loadMedicalHistoryRecords]);

  const handleStartConsultation = async (patientId) => {
    if (!patientId || startingLockRef.current || startingConsultation) return;
    startingLockRef.current = true;
    setStartingConsultation(true);
    setError('');
    try {
      const res = await opdService.startConsultationForPatient(patientId);
      const visitId = res?.visit?._id;
      if (!visitId) {
        setError('Unable to open consultation workspace — visit ID missing.');
        return;
      }
      navigate(`/opd/consultation/${visitId}`);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to start new consultation.');
    } finally {
      startingLockRef.current = false;
      setStartingConsultation(false);
    }
  };

  const searchPatients = useCallback(async () => {
    const seq = ++patientSearchSeqRef.current;
    try {
      const res = await receptionService.searchPatients({ q: debouncedQ || undefined, limit: 15 });
      if (seq !== patientSearchSeqRef.current) return;
      setPatients(res.patients || []);
    } catch {
      // Keep page usable if patient directory query fails transiently
    }
  }, [debouncedQ]);

  useEffect(() => {
    searchPatients();
  }, [searchPatients]);

  const openHistory = useCallback(async (patientId) => {
    if (!patientId) return;
    setLoadingHistory(true);
    setError('');
    try {
      const data = await opdService.getPatientClinicalHistory(patientId);
      setHistoryData(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load clinical history.');
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    const pid = searchParams.get('patientId');
    if (pid) {
      openHistory(pid);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderVisitSummaryCard = (entry) => {
    const pat = entry.patient || entry.visit?.patientId;
    const latestVital = entry.vitals?.[0];
    const rxCount = entry.prescriptions?.length || 0;
    const rxMedNames = (entry.prescriptions || [])
      .flatMap((rx) => (rx.items || []).map((it) => it.medicineName))
      .filter(Boolean);
    const labCount = entry.labRequests?.length || 0;

    return (
      <GlassCard
        key={entry._id || entry.visit._id}
        data-testid="opd-history-record-card"
        style={{ padding: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '0.96rem' }}>{pat?.fullName || '—'}</strong>
              <code>{pat?.patientCode || '—'}</code>
              <code>{entry.visit?.visitNumber || '—'}</code>
              <span className="glass-sidebar__badge" style={{ fontSize: '0.68rem' }}>
                {entry.visit?.status}
              </span>
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.18rem' }}>
              Consultation Date:{' '}
              <strong>{new Date(entry.consultationDate || entry.visit?.createdAt).toLocaleString()}</strong>
              {entry.visit?.assignedDoctorId && (
                <> · Dr. {entry.visit.assignedDoctorId.displayName || entry.visit.assignedDoctorId.username}</>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {pat?._id && (
              <GlassButton
                size="sm"
                variant="primary"
                leftIcon={<Eye size={13} />}
                onClick={() => setModalPatientId(pat._id)}
              >
                View Details
              </GlassButton>
            )}
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<ExternalLink size={13} />}
              onClick={() => navigate(`/opd/consultation/${entry.visit._id}`)}
            >
              Open Visit
            </GlassButton>
          </div>
        </div>

        {/* Chief Complaint & Diagnosis */}
        {(entry.consultation?.chiefComplaint || entry.diagnoses?.length > 0) && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '0.45rem', fontSize: '0.82rem' }}>
            {entry.consultation?.chiefComplaint && (
              <div>
                <strong>Chief Complaint:</strong> {entry.consultation.chiefComplaint}
              </div>
            )}
            {entry.diagnoses?.length > 0 && (
              <div>
                <strong>Diagnosis:</strong>{' '}
                {entry.diagnoses.map((d) => `${d.description}${d.icd10Code ? ` (${d.icd10Code})` : ''}`).join(' · ')}
              </div>
            )}
          </div>
        )}

        {/* Doctor Notes */}
        {(entry.consultation?.clinicalFindings || entry.consultation?.assessment || entry.consultation?.treatmentPlan) && (
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
            {entry.consultation.clinicalFindings && (
              <div><strong>Findings:</strong> {entry.consultation.clinicalFindings}</div>
            )}
            {entry.consultation.assessment && (
              <div><strong>Doctor&apos;s Notes / Assessment:</strong> {entry.consultation.assessment}</div>
            )}
            {entry.consultation.treatmentPlan && (
              <div><strong>Plan:</strong> {entry.consultation.treatmentPlan}</div>
            )}
          </div>
        )}

        {/* Vitals */}
        {latestVital && (
          <div style={{ fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            <Activity size={13} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
            <strong>Vitals:</strong>
            <span>
              BP {latestVital.bloodPressureSystolic || '—'}/{latestVital.bloodPressureDiastolic || '—'} · Temp {latestVital.temperatureC ?? '—'}°C · Pulse {latestVital.pulseBpm ?? '—'} · SpO2 {latestVital.spo2Percent ?? '—'}%
            </span>
          </div>
        )}

        {/* Investigation & Lab Results Summary */}
        {labCount > 0 && (
          <div style={{ fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700 }}>
              <FlaskConical size={13} style={{ color: 'var(--accent-primary)' }} />
              Investigations &amp; Results ({labCount})
            </div>
            {entry.labRequests.map((lr) => (
              <div key={lr._id} style={{ paddingLeft: '0.5rem', color: 'var(--text-secondary)' }}>
                <code>{lr.requestNumber}</code> ({lr.workflowStatus}):{' '}
                {(lr.items || [])
                  .map(
                    (it) =>
                      `${it.testNameSnapshotEn}${
                        it.result
                          ? ` [Finalized]`
                          : ` [${it.itemStatus}]`
                      }`
                  )
                  .join(', ')}
              </div>
            ))}
          </div>
        )}

        {/* Ultrasound Summary */}
        {entry.ultrasoundReports?.length > 0 && (
          <div style={{ fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
            <ScanLine size={13} style={{ color: 'var(--accent-violet)' }} />
            <strong>Ultrasound:</strong>{' '}
            {entry.ultrasoundReports
              .map((u) => `${u.examinationType} (${u.reportStatus})`)
              .join(' · ')}
          </div>
        )}

        {/* Prescription Summary */}
        {rxCount > 0 && (
          <div style={{ fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
            <Pill size={13} style={{ color: 'var(--accent-emerald)' }} />
            <strong>Prescriptions ({rxCount}):</strong>{' '}
            {rxMedNames.length > 0 ? rxMedNames.slice(0, 5).join(', ') : `${rxCount} issued`}
            {rxMedNames.length > 5 ? ` (+${rxMedNames.length - 5} more)` : ''}
          </div>
        )}
      </GlassCard>
    );
  };

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.OPD_DOCTOR'), t('nav.medicalHistory')]}
        title={t('nav.medicalHistory')}
        description="Chronological patient medical records linked to permanent BMC identities."
      />

      {error && (
        <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />
      )}

      {/* Date Filter + Search Panel for Medical History Records */}
      <GlassPanel>
        <div style={{ marginBottom: '0.85rem' }}>
          <GlassDateFilterBar
            compact
            value={dateFilter}
            onChange={(next) => {
              setDateFilter(next);
              setPage(1);
            }}
            defaultPreset="ALL"
            clearPreset="ALL"
            clearLabel="Reset Filter"
            label="Consultation / Encounter Date Filter"
          />
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.3rem' }}>
            Filtering chronological medical history by consultation / encounter date (Africa/Addis_Ababa) · Read-only historical records.
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1rem' }}>
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <GlassInput
              aria-label="Search medical history by patient name, ID, visit ID, or diagnosis"
              placeholder="Search by Full Name, Phone, Patient ID, Visit ID, or Diagnosis..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              leftIcon={<Search size={16} />}
            />
          </div>
          {(q || selectedPatientId) && (
            <GlassButton
              size="sm"
              variant="ghost"
              leftIcon={<X size={14} />}
              onClick={() => {
                setQ('');
                setDebouncedQ('');
                setSelectedPatientId('');
                setHistoryData(null);
                setPage(1);
              }}
            >
              Clear Filter
            </GlassButton>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem', flexWrap: 'wrap', gap: '0.4rem' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 800 }}>
            Consultation &amp; Encounter History ({historyMeta.total})
          </h3>
          {selectedPatientId && (
            <span className="glass-sidebar__badge" style={{ color: 'var(--accent-primary)' }}>
              Filtered to selected patient
            </span>
          )}
        </div>

        {loadingRecords ? (
          <ClinicLoadingAnimation
            variant="modal"
            label="Loading medical history records"
          />
        ) : historyRecords.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', padding: '0.75rem 0' }}>
            No medical history records match the selected date filter and search.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {historyRecords.map(renderVisitSummaryCard)}
          </div>
        )}

        {historyMeta.totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.9rem', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Page {historyMeta.page} of {historyMeta.totalPages} ({historyMeta.total} total)
            </span>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <GlassButton
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </GlassButton>
              <GlassButton
                size="sm"
                variant="secondary"
                disabled={page >= historyMeta.totalPages}
                onClick={() => setPage((p) => Math.min(historyMeta.totalPages, p + 1))}
              >
                Next
              </GlassButton>
            </div>
          </div>
        )}
      </GlassPanel>

      {/* Patient Directory Quick Selector */}
      <GlassPanel>
        <h3 style={{ fontSize: '0.95rem', fontWeight: 800, marginBottom: '0.65rem' }}>
          Patient Directory ({patients.length})
        </h3>
        <GlassTable
          columns={[
            { key: 'patientCode', header: t('patients.patientId'), render: (r) => <code>{r.patientCode}</code> },
            { key: 'fullName', header: t('patients.fullName') },
            { key: 'sex', header: t('patients.sex') },
            { key: 'phone', header: t('patients.phone') },
            {
              key: 'currentStatus',
              header: 'Current Status',
              render: (r) => {
                const st = r.currentStatus;
                if (!st) return '—';
                const toneMeta = getPatientStatusToneMeta(st.tone);
                return (
                  <span className={`patient-status-pill ${toneMeta.className}`}>
                    {r.hasRecentActivity && <span className="activity-new-tag">NEW</span>}
                    {st.label}
                  </span>
                );
              },
            },
            {
              key: 'actions',
              header: t('common.actions'),
              render: (r) => (
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <GlassButton
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setSelectedPatientId(r._id);
                      openHistory(r._id);
                    }}
                  >
                    {t('nav.medicalHistory')}
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    variant="ghost"
                    onClick={() => setModalPatientId(r._id)}
                  >
                    View History
                  </GlassButton>
                </div>
              ),
            },
          ]}
          rows={patients}
          rowKey="_id"
        />
      </GlassPanel>

      {loadingHistory && (
        <GlassPanel>
          <ClinicLoadingAnimation
            variant="modal"
            label="Loading patient medical history"
          />
        </GlassPanel>
      )}

      {historyData && (
        <GlassPanel elevated>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800 }}>
                {historyData.patient.fullName} (<code>{historyData.patient.patientCode}</code>)
              </h3>
              <div style={{ fontSize: '0.83rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                {historyData.patient.sex} · {historyData.patient.ageYears} yrs · Phone: {historyData.patient.phone} · Address: {historyData.patient.address}
                {historyData.patient.bloodGroup && historyData.patient.bloodGroup !== 'UNKNOWN' ? ` · Blood: ${historyData.patient.bloodGroup}` : ''}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                Registered: {historyData.patient.createdAt ? new Date(historyData.patient.createdAt).toLocaleString() : '—'}
                {historyData.patient.registeredBy ? ` by ${historyData.patient.registeredBy.displayName || historyData.patient.registeredBy.username}` : ''}
              </div>
            </div>
            {historyData.allergies?.length > 0 && (
              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                {historyData.allergies.map((a) => (
                  <span key={a._id} className="glass-sidebar__badge" style={{ background: 'var(--status-danger-bg)', color: 'var(--status-danger)' }}>
                    Allergy: {a.allergen} ({a.severity})
                  </span>
                ))}
              </div>
            )}
            <GlassButton
              size="sm"
              variant="primary"
              loading={startingConsultation}
              leftIcon={<PlayCircle size={14} />}
              onClick={() => handleStartConsultation(historyData.patient._id)}
            >
              Start New Consultation / Investigation
            </GlassButton>
          </div>

          {(historyData.appointments || []).length > 0 && (
            <div className="glass-surface" style={{ padding: '0.75rem', borderRadius: 'var(--radius-md)', marginBottom: '0.9rem' }}>
              <div style={{ fontWeight: 700, fontSize: '0.86rem', display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.35rem' }}>
                <CalendarClock size={15} /> Appointment History ({historyData.appointments.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.8rem' }}>
                {historyData.appointments.map((apt) => (
                  <div key={apt._id}>
                    <code>{apt.appointmentNumber}</code> · {apt.appointmentDate} {apt.appointmentTime} · Dr. {apt.doctorId?.displayName || apt.doctorId?.username || 'OPD'} ·{' '}
                    <span className="glass-sidebar__badge">{apt.status}</span>
                    {apt.reason ? ` — ${apt.reason}` : ''}
                  </div>
                ))}
              </div>
            </div>
          )}

          {(historyData.visitTimeline || []).length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>No clinical visits recorded yet.</p>
          ) : (
            (historyData.visitTimeline || []).map((entry) => (
              <div
                key={entry.visit._id}
                className="glass-surface"
                style={{ padding: '0.95rem', borderRadius: 'var(--radius-md)', marginBottom: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                  <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <strong>{entry.visit.visitNumber}</strong>
                    <span className="glass-sidebar__badge">{entry.visit.visitType}</span>
                    <span className="glass-sidebar__badge">{entry.visit.status}</span>
                  </div>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    {formatCalendarDate(entry.visit.createdAt)}
                  </span>
                </div>

                {entry.consultation && (
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-primary)' }}>
                      <Stethoscope size={14} /> <strong>Consultation ({entry.consultation.clinicalStatus})</strong>
                    </div>
                    {entry.consultation.chiefComplaint && <div><strong>Chief Complaint:</strong> {entry.consultation.chiefComplaint}</div>}
                    {entry.consultation.assessment && <div><strong>Assessment:</strong> {entry.consultation.assessment}</div>}
                    {entry.consultation.treatmentPlan && <div><strong>Treatment Plan:</strong> {entry.consultation.treatmentPlan}</div>}
                  </div>
                )}

                {entry.ultrasoundReports?.length > 0 && (
                  <div style={{ fontSize: '0.82rem' }}>
                    {entry.ultrasoundReports.map((us) => (
                      <div key={us._id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <span><strong>{us.examinationType}</strong> · <code>{us.reportNumber}</code></span>
                        <GlassButton
                          size="sm"
                          variant="ghost"
                          leftIcon={<Download size={12} />}
                          onClick={async () => {
                            const blob = await opdService.downloadUltrasoundPdf(us._id);
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `${us.reportNumber || 'ultrasound'}.pdf`;
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                        >
                          PDF
                        </GlassButton>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </GlassPanel>
      )}
      <PatientHistoryModal
        isOpen={Boolean(modalPatientId)}
        patientId={modalPatientId}
        onClose={() => setModalPatientId(null)}
      />
    </PageContent>
  );
}
