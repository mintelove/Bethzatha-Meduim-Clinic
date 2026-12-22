import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClinicLoadingAnimation } from '../common/ClinicLoadingAnimation';
import {
  X,
  RotateCcw,
  FileSearch,
  FlaskConical,
  Stethoscope,
  Activity,
  Pill,
  ScanLine,
  AlertTriangle,
  Printer,
  Download,
  ExternalLink,
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { GlassCard, GlassButton, GlassTable, GlassNotification } from '../glass';
import { opdService } from '../../services/opd.service';
import { labService } from '../../services/lab.service';
import { useSocket } from '../../context/SocketContext';
import { getLabFlagMeta } from '../../utils/labFlags';
import UltrasoundReportPreviewModal from './UltrasoundReportPreviewModal';

const SECTION_META = {
  lab_results: {
    title: 'Laboratory Results Preview',
    subtitle: 'Finalized laboratory & diagnostic reports for the active consultation',
    Icon: FileSearch,
    accent: '#4ade80',
  },
  investigations: {
    title: 'Investigation Requests Preview',
    subtitle: 'Requested tests, payment status, laboratory workflow & report status',
    Icon: FlaskConical,
    accent: '#38bdf8',
  },
  consultation: {
    title: 'Consultation Preview',
    subtitle: 'Chief complaint, symptoms, diagnoses, assessment & treatment plan',
    Icon: Stethoscope,
    accent: '#c084fc',
  },
  vitals: {
    title: 'Vital Signs Preview',
    subtitle: 'Recorded vitals ordered newest first with BMI & measurement metadata',
    Icon: Activity,
    accent: '#fb7185',
  },
  prescription: {
    title: 'Digital Prescription Preview',
    subtitle: 'Issued medicines, dosage instructions, payment & dispensing status',
    Icon: Pill,
    accent: '#fbbf24',
  },
  ultrasound: {
    title: 'Ultrasound Examination Preview',
    subtitle: '500.00 ETB ultrasound requests, payment confirmations & finalized reports',
    Icon: ScanLine,
    accent: '#2dd4bf',
  },
};

const formatDateTime = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
};

const FINALIZED_LAB_STATUS_SET = new Set([
  'FINALIZED',
  'FINAL',
  'COMPLETED',
  'VERIFIED',
  'PUBLISHED',
  'READY',
]);

const isFinalizedLabResult = (result) =>
  Boolean(result && FINALIZED_LAB_STATUS_SET.has(String(result.resultStatus || '').trim().toUpperCase()));

const idMatches = (a, b) => {
  if (!a || !b) return false;
  const valA = typeof a === 'object' ? a._id : a;
  const valB = typeof b === 'object' ? b._id : b;
  return Boolean(valA && valB && String(valA) === String(valB));
};

const computeBmi = (vital) => {
  if (vital?.bmi !== undefined && vital?.bmi !== null && vital?.bmi !== '') {
    return Number(vital.bmi).toFixed(1);
  }
  const w = Number(vital?.weightKg);
  const hCm = Number(vital?.heightCm);
  if (Number.isFinite(w) && w > 0 && Number.isFinite(hCm) && hCm > 0) {
    const hM = hCm / 100;
    return (w / (hM * hM)).toFixed(1);
  }
  return '—';
};

const triggerPdfDownloadOrPrint = (blob, filename, printMode = false) => {
  if (!blob || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const url = URL.createObjectURL(blob);
  if (printMode && typeof window !== 'undefined' && typeof window.open === 'function') {
    const popup = window.open(url, '_blank', 'noopener,noreferrer');
    if (popup) {
      setTimeout(() => {
        try {
          popup.focus();
          popup.print?.();
        } catch {
          // browser PDF viewer manages printing
        }
      }, 400);
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      return;
    }
  }
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};

export default function OpdSectionPreviewModal({
  isOpen,
  sectionKey,
  patient,
  visit,
  initialData = null,
  onClose,
  onNavigateTab,
  onNavigateRoute,
}) {
  const socketCtx = useSocket();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [historyData, setHistoryData] = useState(initialData?.historyData || null);
  const [visitLabReqs, setVisitLabReqs] = useState(initialData?.labRequests || []);
  const [visitUsReqs, setVisitUsReqs] = useState(initialData?.ultrasoundRequests || []);
  const [expandedReqId, setExpandedReqId] = useState(null);
  const [fullUsReport, setFullUsReport] = useState(null);
  const reqSeqRef = useRef(0);

  const patientId = patient?._id ? String(patient._id) : '';
  const visitId = visit?._id ? String(visit._id) : '';

  const loadSectionData = useCallback(async () => {
    if (!isOpen || !patientId || !visitId) return;
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError('');
    setActionNotice('');

    try {
      const needLab = sectionKey === 'lab_results' || sectionKey === 'investigations';
      const needUs = sectionKey === 'ultrasound';
      const [hist, labReqs, usReqs] = await Promise.all([
        opdService.getPatientClinicalHistory(patientId),
        needLab ? opdService.getVisitLabResults(visitId) : Promise.resolve(null),
        needUs && typeof opdService.listUltrasoundRequests === 'function'
          ? opdService.listUltrasoundRequests({ visitId }).catch(() => [])
          : Promise.resolve(null),
      ]);
      if (seq !== reqSeqRef.current) return;
      setHistoryData(hist || null);
      if (Array.isArray(labReqs)) setVisitLabReqs(labReqs);
      if (Array.isArray(usReqs)) setVisitUsReqs(usReqs);
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      setError(err?.response?.data?.message || err?.message || 'Unable to load preview records from server.');
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [isOpen, patientId, visitId, sectionKey]);

  useEffect(() => {
    if (isOpen && initialData) {
      if (initialData.historyData) setHistoryData(initialData.historyData);
      if (Array.isArray(initialData.labRequests)) setVisitLabReqs(initialData.labRequests);
      if (Array.isArray(initialData.ultrasoundRequests)) setVisitUsReqs(initialData.ultrasoundRequests);
    }
  }, [isOpen, initialData]);

  useEffect(() => {
    if (!isOpen) return undefined;
    loadSectionData();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !fullUsReport) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, loadSectionData, onClose, fullUsReport]);

  useEffect(() => {
    if (!isOpen || !socketCtx?.socket) return undefined;
    const sock = socketCtx.socket;
    const refresh = () => loadSectionData();
    sock.on('lab:result_ready', refresh);
    sock.on('ultrasound:paid', refresh);
    sock.on('ultrasound:report_ready', refresh);
    sock.on('pharmacy:prescription_created', refresh);
    sock.on('pharmacy:prescription_dispensed', refresh);
    sock.on('queue:updated', refresh);
    return () => {
      sock.off('lab:result_ready', refresh);
      sock.off('ultrasound:paid', refresh);
      sock.off('ultrasound:report_ready', refresh);
      sock.off('pharmacy:prescription_created', refresh);
      sock.off('pharmacy:prescription_dispensed', refresh);
      sock.off('queue:updated', refresh);
    };
  }, [isOpen, socketCtx?.socket, loadSectionData]);

  const currentVisitEntry = useMemo(() => {
    const timeline = historyData?.visitTimeline || [];
    return (
      timeline.find((entry) => idMatches(entry.visit?._id || entry.visit, visitId)) || null
    );
  }, [historyData, visitId]);

  const scopedLabRequests = useMemo(() => {
    const source = visitLabReqs?.length ? visitLabReqs : currentVisitEntry?.labRequests || [];
    return source
      .filter((r) => {
        const pOk = !r.patientId || idMatches(r.patientId, patientId);
        const vOk = !r.visitId || idMatches(r.visitId, visitId);
        return pOk && vOk;
      })
      .sort((a, b) => new Date(b.requestedAt || b.createdAt || 0) - new Date(a.requestedAt || a.createdAt || 0));
  }, [visitLabReqs, currentVisitEntry, patientId, visitId]);

  const finalizedLabItems = useMemo(() => {
    const entries = [];
    for (const req of scopedLabRequests) {
      if (req.reportAccessRestricted) continue;
      for (const it of req.items || []) {
        if (isFinalizedLabResult(it.result)) {
          entries.push({ req, item: it, result: it.result });
        }
      }
    }
    return entries.sort(
      (a, b) =>
        new Date(b.result.finalizedAt || b.result.updatedAt || b.req.updatedAt || 0) -
        new Date(a.result.finalizedAt || a.result.updatedAt || a.req.updatedAt || 0)
    );
  }, [scopedLabRequests]);

  const pendingLabRequests = useMemo(
    () =>
      scopedLabRequests.filter(
        (req) =>
          req.workflowStatus !== 'CANCELLED' &&
          (req.items || []).some((it) => !isFinalizedLabResult(it.result))
      ),
    [scopedLabRequests]
  );

  const otherVisitFinalizedItems = useMemo(() => {
    const entries = [];
    for (const entry of historyData?.visitTimeline || []) {
      const entryVisitId = entry.visit?._id || entry.visit;
      if (!entryVisitId || idMatches(entryVisitId, visitId)) continue;
      for (const req of entry.labRequests || []) {
        if (req.reportAccessRestricted) continue;
        if (req.patientId && !idMatches(req.patientId, patientId)) continue;
        for (const it of req.items || []) {
          if (isFinalizedLabResult(it.result)) {
            entries.push({
              req,
              item: it,
              result: it.result,
              visitNumber: entry.visit?.visitNumber || req.visitNumber || '',
            });
          }
        }
      }
    }
    return entries.sort(
      (a, b) =>
        new Date(b.result.finalizedAt || b.result.updatedAt || b.req.updatedAt || 0) -
        new Date(a.result.finalizedAt || a.result.updatedAt || a.req.updatedAt || 0)
    );
  }, [historyData, patientId, visitId]);

  const scopedVitals = useMemo(() => {
    const rows = (currentVisitEntry?.vitals || []).filter(
      (v) => (!v.patientId || idMatches(v.patientId, patientId)) && (!v.visitId || idMatches(v.visitId, visitId))
    );
    return [...rows].sort((a, b) => new Date(b.recordedAt || b.createdAt || 0) - new Date(a.recordedAt || a.createdAt || 0));
  }, [currentVisitEntry, patientId, visitId]);

  const scopedPrescriptions = useMemo(() => {
    const rows = (currentVisitEntry?.prescriptions || []).filter(
      (rx) =>
        rx.prescriptionStatus !== 'DRAFT' &&
        (!rx.patientId || idMatches(rx.patientId, patientId)) &&
        (!rx.visitId || idMatches(rx.visitId, visitId))
    );
    return [...rows].sort((a, b) => new Date(b.issuedAt || b.createdAt || 0) - new Date(a.issuedAt || a.createdAt || 0));
  }, [currentVisitEntry, patientId, visitId]);

  const scopedUsRequests = useMemo(() => {
    const merged = visitUsReqs?.length ? visitUsReqs : currentVisitEntry?.ultrasoundRequests || [];
    return merged
      .filter((r) => (!r.patientId || idMatches(r.patientId, patientId)) && (!r.visitId || idMatches(r.visitId, visitId)))
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  }, [visitUsReqs, currentVisitEntry, patientId, visitId]);

  const scopedUsReports = useMemo(() => {
    const fromTimeline = currentVisitEntry?.ultrasoundReports || [];
    const fromRoot = (historyData?.ultrasoundReports || []).filter((u) => idMatches(u.visitId, visitId));
    const list = fromTimeline.length ? fromTimeline : fromRoot;
    return list
      .filter((u) => (!u.patientId || idMatches(u.patientId, patientId)) && (!u.visitId || idMatches(u.visitId, visitId)))
      .sort((a, b) => new Date(b.examinationDate || b.finalizedAt || b.createdAt || 0) - new Date(a.examinationDate || a.finalizedAt || a.createdAt || 0));
  }, [currentVisitEntry, historyData, patientId, visitId]);

  if (!isOpen || !sectionKey) return null;

  const meta = SECTION_META[sectionKey] || SECTION_META.lab_results;
  const Icon = meta.Icon;
  const consultation = currentVisitEntry?.consultation || null;
  const diagnoses = currentVisitEntry?.diagnoses || [];

  const handleOpenLabPdf = async (req, printMode = false) => {
    try {
      const blob = await labService.downloadReportPdf(req._id);
      triggerPdfDownloadOrPrint(blob, `${req.requestNumber || 'lab'}-report.pdf`, printMode);
    } catch (err) {
      setActionNotice(err?.response?.data?.message || 'Unable to generate PDF report right now.');
    }
  };

  const handleOpenRxPdf = async (rx, printMode = false) => {
    try {
      const blob = await opdService.downloadPrescriptionPdf(rx._id);
      triggerPdfDownloadOrPrint(blob, `${rx.prescriptionNumber || 'prescription'}.pdf`, printMode);
    } catch (err) {
      setActionNotice(err?.response?.data?.message || 'Unable to download prescription PDF.');
    }
  };

  const navigateAction = (targetTab) => {
    onClose?.();
    if (onNavigateTab) {
      onNavigateTab(targetTab);
    } else if (onNavigateRoute && visitId) {
      onNavigateRoute(`/opd/consultation/${visitId}?tab=${targetTab}`);
    }
  };

  return (
    <div
      className="opd-qp-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={meta.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="opd-qp-dialog" style={{ borderTop: `3px solid ${meta.accent}` }}>
        {/* Fixed Header */}
        <div className="opd-qp-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', minWidth: 0 }}>
            <span
              className="opd-qp-icon-badge"
              style={{ color: meta.accent }}
            >
              <Icon size={18} />
            </span>
            <div style={{ minWidth: 0 }}>
              <h2 style={{ fontSize: '1.08rem', fontWeight: 800, lineHeight: 1.2 }}>{meta.title}</h2>
              <p style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', marginTop: '0.12rem' }}>
                {patient?.fullName || 'Patient'} {patient?.patientCode ? `(${patient.patientCode})` : ''} · {visit?.visitNumber || ''} · {meta.subtitle}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0 }}>
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<RotateCcw size={13} />}
              onClick={loadSectionData}
              disabled={loading}
            >
              Refresh
            </GlassButton>
            <GlassButton
              size="sm"
              variant="ghost"
              aria-label="Close Preview"
              onClick={onClose}
            >
              <X size={18} />
            </GlassButton>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="opd-qp-body">
          {error && (
            <GlassNotification
              type="danger"
              message={error}
              action={{ label: 'Retry', onClick: loadSectionData }}
              onDismiss={() => setError('')}
            />
          )}
          {actionNotice && (
            <GlassNotification
              type="warning"
              message={actionNotice}
              onDismiss={() => setActionNotice('')}
            />
          )}

          {loading && !historyData && visitLabReqs.length === 0 ? (
            <GlassCard style={{ padding: '0.75rem' }}>
              <ClinicLoadingAnimation
                variant="modal"
                label="Loading live patient records"
              />
            </GlassCard>
          ) : null}

          {/* 1. LABORATORY RESULTS PREVIEW */}
          {sectionKey === 'lab_results' && (
            <>
              {scopedLabRequests.some((r) => r.reportAccessRestricted) && (
                <GlassNotification
                  type="warning"
                  message="Some finalized reports on this consultation are addressed to selected physicians."
                />
              )}

              {(() => {
                const renderFinalizedCard = ({ req, item, result, visitNumberText, keyPrefix = 'cur' }) => (
                  <GlassCard key={`${keyPrefix}-${item._id}`}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.7rem' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.96rem' }}>{item.testNameSnapshotEn}</strong>
                          <span className="glass-sidebar__badge" style={{ background: 'rgba(34,197,94,0.16)', color: '#4ade80' }}>
                            FINALIZED
                          </span>
                          <code style={{ fontSize: '0.78rem' }}>{req.requestNumber}</code>
                          {result._id && (
                            <span className="glass-sidebar__badge" title="Laboratory Report ID">
                              Report: {String(result._id).slice(-8)}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                          {patient?.fullName || 'Patient'} {patient?.patientCode ? `(${patient.patientCode})` : ''} ·{' '}
                          {visitNumberText || visit?.visitNumber || 'Visit'}
                        </div>
                        <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)', marginTop: '0.12rem' }}>
                          Verified by: {result.verifiedBy?.displayName || result.enteredBy?.displayName || 'Lab Technician'} · Finalized: {formatDateTime(result.finalizedAt || result.updatedAt)}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <GlassButton
                          size="sm"
                          variant="secondary"
                          leftIcon={<ExternalLink size={13} />}
                          onClick={() => navigateAction('results')}
                        >
                          View Full Report
                        </GlassButton>
                        <GlassButton
                          size="sm"
                          variant="ghost"
                          leftIcon={<Printer size={13} />}
                          onClick={() => handleOpenLabPdf(req, true)}
                        >
                          Print Report
                        </GlassButton>
                      </div>
                    </div>

                    {item.departmentTypeSnapshot === 'RADIOLOGY' ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.86rem' }}>
                        <div><strong>Findings:</strong> {result.radiologyFindings || '—'}</div>
                        <div><strong>Impression:</strong> {result.impression || '—'}</div>
                        {result.recommendations && <div><strong>Recommendations:</strong> {result.recommendations}</div>}
                      </div>
                    ) : (
                      <GlassTable
                        columns={[
                          { key: 'label', header: 'Parameter' },
                          {
                            key: 'value',
                            header: 'Result',
                            render: (row) => {
                              const fm = getLabFlagMeta(row.flag);
                              return <strong style={{ color: fm.key === 'PENDING' ? 'inherit' : fm.color }}>{row.value || '—'}</strong>;
                            },
                          },
                          { key: 'unit', header: 'Unit' },
                          { key: 'referenceRange', header: 'Reference Range' },
                          {
                            key: 'flag',
                            header: 'Flag',
                            render: (row) => {
                              const fm = getLabFlagMeta(row.flag);
                              return (
                                <span
                                  className={`lab-flag-pill lab-flag-pill--${fm.key}`}
                                  style={{ background: fm.bg, color: fm.color, borderColor: fm.border }}
                                >
                                  {fm.isAlert && <AlertTriangle size={11} />}
                                  {fm.label}
                                </span>
                              );
                            },
                          },
                          { key: 'comment', header: 'Comments' },
                        ]}
                        rows={result.parameters || []}
                        rowKey={(row, idx) => `${row.key || row.label}-${idx}`}
                        emptyMessage="No numeric parameters attached to this finalized report."
                      />
                    )}

                    {(result.parameters || []).some((p) => p.interpretation?.trim()) && (
                      <div style={{ marginTop: '0.55rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                        {(result.parameters || [])
                          .filter((p) => p.interpretation?.trim())
                          .map((p, idx) => (
                            <div
                              key={`opd-pi-${p.key || p.label}-${idx}`}
                              style={{
                                padding: '0.45rem 0.65rem',
                                borderRadius: '8px',
                                borderLeft: '3px solid var(--accent-primary)',
                                background: 'rgba(13, 148, 136, 0.08)',
                                fontSize: '0.8rem',
                              }}
                            >
                              <strong>Clinical Interpretation ({p.label}):</strong> {p.interpretation}
                            </div>
                          ))}
                      </div>
                    )}

                    {(result.interpretation || result.technicianComment || req.clinicalNotes) && (
                      <div style={{ marginTop: '0.6rem', padding: '0.55rem 0.7rem', borderRadius: '10px', background: 'rgba(148,163,184,0.08)', fontSize: '0.82rem' }}>
                        <strong>{result.interpretation ? 'Clinical Interpretation:' : 'Lab Comments:'}</strong>{' '}
                        {result.interpretation || result.technicianComment || req.clinicalNotes}
                      </div>
                    )}
                  </GlassCard>
                );

                return (
                  <>
                    {finalizedLabItems.length > 0 ? (
                      finalizedLabItems.map((entry) =>
                        renderFinalizedCard({
                          ...entry,
                          visitNumberText: entry.req.visitNumber || visit?.visitNumber,
                          keyPrefix: 'cur',
                        })
                      )
                    ) : error ? null : pendingLabRequests.length > 0 ? (
                      <GlassCard style={{ padding: '1.1rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.35rem', color: 'var(--status-warning)' }}>
                          <Clock size={16} />
                          <strong style={{ fontSize: '0.95rem' }}>Final Laboratory Report Pending</strong>
                        </div>
                        <p style={{ fontSize: '0.83rem', color: 'var(--text-secondary)', marginBottom: '0.2rem' }}>
                          Active investigation request(s) exist for this consultation, but the Laboratory Technician has not finalized the report yet.
                        </p>
                      </GlassCard>
                    ) : !loading ? (
                      <GlassCard style={{ padding: '1.25rem' }}>
                        <p style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                          No finalized laboratory results available for this consultation.
                        </p>
                      </GlassCard>
                    ) : null}

                    {pendingLabRequests.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                        <h4 style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--text-secondary)' }}>
                          Pending Laboratory Requests ({pendingLabRequests.length}) — Final Report Pending
                        </h4>
                        {pendingLabRequests.map((req) => (
                          <GlassCard key={`pend-${req._id}`} style={{ padding: '0.8rem 0.95rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                              <code>{req.requestNumber}</code>
                              <span
                                className="glass-sidebar__badge"
                                style={
                                  req.paymentStatus === 'PAID'
                                    ? { background: 'rgba(34,197,94,0.16)', color: '#4ade80' }
                                    : { background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }
                                }
                              >
                                {req.paymentStatus}
                              </span>
                              <span className="glass-sidebar__badge">{req.workflowStatus}</span>
                              <span className="glass-sidebar__badge" style={{ background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }}>
                                Final Report Pending
                              </span>
                            </div>
                            <div style={{ fontSize: '0.82rem', fontWeight: 700, marginTop: '0.35rem' }}>
                              {(req.items || [])
                                .filter((it) => !isFinalizedLabResult(it.result))
                                .map((it) => {
                                  const prog = it.pendingProgress;
                                  const stage = prog?.hasDraftEntry
                                    ? `Draft Saved (${prog.enteredParametersCount}/${prog.totalParametersCount || '?'} params) — Awaiting Finalization`
                                    : it.itemStatus || req.workflowStatus;
                                  return `${it.testNameSnapshotEn} [${stage}]`;
                                })
                                .join(' · ')}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.18rem' }}>
                              Requested: {formatDateTime(req.requestedAt || req.createdAt)}
                            </div>
                          </GlassCard>
                        ))}
                      </div>
                    )}

                    {otherVisitFinalizedItems.length > 0 && (
                      <div style={{ marginTop: '0.35rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                        <h4 style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--text-secondary)' }}>
                          Finalized Reports from Previous Consultations ({otherVisitFinalizedItems.length})
                        </h4>
                        {otherVisitFinalizedItems.map((entry) =>
                          renderFinalizedCard({
                            ...entry,
                            visitNumberText: entry.visitNumber,
                            keyPrefix: 'prev',
                          })
                        )}
                      </div>
                    )}
                  </>
                );
              })()}
            </>
          )}

          {/* 2. INVESTIGATION REQUESTS PREVIEW */}
          {sectionKey === 'investigations' && (
            <>
              {scopedLabRequests.length === 0 ? (
                <GlassCard style={{ padding: '1.25rem' }}>
                  <p style={{ color: 'var(--text-muted)' }}>No laboratory investigation requests recorded for this consultation yet.</p>
                </GlassCard>
              ) : (
                scopedLabRequests.map((req) => {
                  const isExpanded = expandedReqId === req._id;
                  const finalizedCount = (req.items || []).filter((it) => it.result?.resultStatus === 'FINALIZED' || it.result).length;
                  const reportStatusText =
                    req.workflowStatus === 'RESULTS_READY' || finalizedCount > 0
                      ? 'Finalized'
                      : req.workflowStatus === 'IN_TESTING'
                      ? 'Testing In Progress'
                      : 'Pending';
                  return (
                    <GlassCard key={req._id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.6rem' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                            <code>{req.requestNumber}</code>
                            <span className="glass-sidebar__badge">{req.priority || 'ROUTINE'}</span>
                            <span
                              className="glass-sidebar__badge"
                              style={
                                req.paymentStatus === 'PAID'
                                  ? { background: 'rgba(34,197,94,0.16)', color: '#4ade80' }
                                  : { background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }
                              }
                            >
                              Payment: {req.paymentStatus}
                            </span>
                            <span className="glass-sidebar__badge">Lab: {req.workflowStatus}</span>
                            <span className="glass-sidebar__badge">Report: {reportStatusText}</span>
                          </div>
                          <div style={{ fontWeight: 700, fontSize: '0.9rem', marginTop: '0.4rem' }}>
                            {(req.items || []).map((i) => i.testNameSnapshotEn).join(', ') || 'Laboratory Investigation'}
                          </div>
                          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.18rem' }}>
                            Requested: {formatDateTime(req.requestedAt || req.createdAt)}
                          </div>
                        </div>

                        <GlassButton
                          size="sm"
                          variant="secondary"
                          leftIcon={isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          onClick={() => setExpandedReqId(isExpanded ? null : req._id)}
                        >
                          {isExpanded ? 'Hide Details' : 'Request Details'}
                        </GlassButton>
                      </div>

                      {isExpanded && (
                        <div style={{ marginTop: '0.75rem', paddingTop: '0.65rem', borderTop: '1px solid var(--glass-border)', display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.82rem' }}>
                          {req.clinicalNotes && <div><strong>Clinical Notes:</strong> {req.clinicalNotes}</div>}
                          {(req.items || []).map((it) => (
                            <div key={it._id} style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', padding: '0.35rem 0.55rem', borderRadius: '8px', background: 'rgba(148,163,184,0.08)' }}>
                              <span>{it.testNameSnapshotEn} ({it.testCodeSnapshot})</span>
                              <span style={{ color: 'var(--text-muted)' }}>
                                {it.itemStatus || req.workflowStatus} · {it.result ? 'Report Finalized' : 'Awaiting Result'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </GlassCard>
                  );
                })
              )}
            </>
          )}

          {/* 3. CONSULTATION PREVIEW */}
          {sectionKey === 'consultation' && (
            <>
              {!consultation && diagnoses.length === 0 ? (
                <GlassCard style={{ padding: '1.25rem' }}>
                  <p style={{ color: 'var(--text-muted)' }}>No consultation notes recorded for this visit yet.</p>
                </GlassCard>
              ) : (
                <GlassCard>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span
                        className="glass-sidebar__badge"
                        style={
                          consultation?.clinicalStatus === 'FINALIZED'
                            ? { background: 'rgba(34,197,94,0.16)', color: '#4ade80' }
                            : { background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }
                        }
                      >
                        Status: {consultation?.clinicalStatus || 'DRAFT'}
                      </span>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Doctor: {consultation?.doctorId?.displayName || consultation?.doctorId?.username || 'OPD Physician'} · {formatDateTime(consultation?.finalizedAt || consultation?.updatedAt || consultation?.createdAt)}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', fontSize: '0.86rem' }}>
                    <div><strong>Chief Complaint:</strong> {consultation?.chiefComplaint || visit?.chiefComplaint || '—'}</div>
                    <div><strong>Symptoms / Present Illness:</strong> {consultation?.historyOfPresentIllness || '—'}</div>
                    {consultation?.relevantMedicalHistory && (
                      <div><strong>Relevant History:</strong> {consultation.relevantMedicalHistory}</div>
                    )}
                    {(consultation?.physicalExamination || consultation?.clinicalFindings) && (
                      <div>
                        <strong>Physical Exam & Findings:</strong>{' '}
                        {[consultation.physicalExamination, consultation.clinicalFindings].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    <div>
                      <strong>Diagnosis:</strong>{' '}
                      {diagnoses.length > 0 ? (
                        <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '0.35rem', marginLeft: '0.25rem' }}>
                          {diagnoses.map((d) => (
                            <span key={d._id} className="glass-sidebar__badge">
                              {d.diagnosisName || d.description || d.diagnosisCode} ({d.certainty || d.diagnosisType || 'PRIMARY'})
                            </span>
                          ))}
                        </span>
                      ) : (
                        '—'
                      )}
                    </div>
                    <div><strong>Assessment & Doctor Notes:</strong> {consultation?.assessment || '—'}</div>
                    <div><strong>Treatment Plan:</strong> {consultation?.treatmentPlan || '—'}</div>
                    {consultation?.followUpInstructions && (
                      <div><strong>Follow-up Instructions:</strong> {consultation.followUpInstructions}</div>
                    )}
                  </div>
                </GlassCard>
              )}
            </>
          )}

          {/* 4. VITAL SIGNS PREVIEW */}
          {sectionKey === 'vitals' && (
            <>
              {scopedVitals.length === 0 ? (
                <GlassCard style={{ padding: '1.25rem' }}>
                  <p style={{ color: 'var(--text-muted)' }}>No vital signs recorded for this consultation yet.</p>
                </GlassCard>
              ) : (
                <>
                  <GlassCard>
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.7rem' }}>
                      <strong>Latest Vital Signs</strong>
                      <span style={{ fontSize: '0.77rem', color: 'var(--text-muted)' }}>
                        Recorded: {formatDateTime(scopedVitals[0].recordedAt || scopedVitals[0].createdAt)} · By:{' '}
                        {scopedVitals[0].recordedBy?.displayName || scopedVitals[0].recordedBy?.username || 'Clinician'}
                      </span>
                    </div>
                    <div className="opd-qp-metrics-grid">
                      <div className="opd-qp-metric-tile">
                        <div className="opd-qp-metric-tile__label">Blood Pressure</div>
                        <div className="opd-qp-metric-tile__value">
                          {scopedVitals[0].bloodPressureSystolic != null && scopedVitals[0].bloodPressureDiastolic != null
                            ? `${scopedVitals[0].bloodPressureSystolic}/${scopedVitals[0].bloodPressureDiastolic} mmHg`
                            : '—'}
                        </div>
                      </div>
                      <div className="opd-qp-metric-tile">
                        <div className="opd-qp-metric-tile__label">Pulse Rate</div>
                        <div className="opd-qp-metric-tile__value">
                          {scopedVitals[0].pulseBpm != null ? `${scopedVitals[0].pulseBpm} bpm` : '—'}
                        </div>
                      </div>
                      <div className="opd-qp-metric-tile">
                        <div className="opd-qp-metric-tile__label">Temperature</div>
                        <div className="opd-qp-metric-tile__value">
                          {scopedVitals[0].temperatureC != null ? `${scopedVitals[0].temperatureC} °C` : '—'}
                        </div>
                      </div>
                      <div className="opd-qp-metric-tile">
                        <div className="opd-qp-metric-tile__label">Respiratory Rate</div>
                        <div className="opd-qp-metric-tile__value">
                          {scopedVitals[0].respiratoryRate != null ? `${scopedVitals[0].respiratoryRate} /min` : '—'}
                        </div>
                      </div>
                      <div className="opd-qp-metric-tile">
                        <div className="opd-qp-metric-tile__label">Oxygen Saturation</div>
                        <div className="opd-qp-metric-tile__value">
                          {scopedVitals[0].spo2Percent != null ? `${scopedVitals[0].spo2Percent} %` : '—'}
                        </div>
                      </div>
                      <div className="opd-qp-metric-tile">
                        <div className="opd-qp-metric-tile__label">Weight</div>
                        <div className="opd-qp-metric-tile__value">
                          {scopedVitals[0].weightKg != null ? `${scopedVitals[0].weightKg} kg` : '—'}
                        </div>
                      </div>
                      <div className="opd-qp-metric-tile">
                        <div className="opd-qp-metric-tile__label">Height</div>
                        <div className="opd-qp-metric-tile__value">
                          {scopedVitals[0].heightCm != null ? `${scopedVitals[0].heightCm} cm` : '—'}
                        </div>
                      </div>
                      <div className="opd-qp-metric-tile">
                        <div className="opd-qp-metric-tile__label">BMI</div>
                        <div className="opd-qp-metric-tile__value">
                          {computeBmi(scopedVitals[0]) !== '—' ? `${computeBmi(scopedVitals[0])} kg/m²` : '—'}
                        </div>
                      </div>
                    </div>
                    {scopedVitals[0].notes && (
                      <div style={{ marginTop: '0.6rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                        <strong>Notes:</strong> {scopedVitals[0].notes}
                      </div>
                    )}
                  </GlassCard>

                  {scopedVitals.length > 1 && (
                    <GlassCard>
                      <strong style={{ fontSize: '0.88rem', display: 'block', marginBottom: '0.5rem' }}>
                        Earlier Vital Recordings ({scopedVitals.length - 1})
                      </strong>
                      <GlassTable
                        columns={[
                          { key: 'recordedAt', header: 'Date & Time', render: (v) => formatDateTime(v.recordedAt || v.createdAt) },
                          {
                            key: 'bp',
                            header: 'BP',
                            render: (v) =>
                              v.bloodPressureSystolic != null ? `${v.bloodPressureSystolic}/${v.bloodPressureDiastolic}` : '—',
                          },
                          { key: 'pulseBpm', header: 'Pulse', render: (v) => (v.pulseBpm != null ? `${v.pulseBpm} bpm` : '—') },
                          { key: 'temperatureC', header: 'Temp', render: (v) => (v.temperatureC != null ? `${v.temperatureC} °C` : '—') },
                          { key: 'spo2Percent', header: 'SpO2', render: (v) => (v.spo2Percent != null ? `${v.spo2Percent}%` : '—') },
                          { key: 'bmi', header: 'BMI', render: (v) => computeBmi(v) },
                        ]}
                        rows={scopedVitals.slice(1)}
                        rowKey="_id"
                      />
                    </GlassCard>
                  )}
                </>
              )}
            </>
          )}

          {/* 5. DIGITAL PRESCRIPTION PREVIEW */}
          {sectionKey === 'prescription' && (
            <>
              {scopedPrescriptions.length === 0 ? (
                <GlassCard style={{ padding: '1.25rem' }}>
                  <p style={{ color: 'var(--text-muted)' }}>No finalized digital prescriptions issued for this consultation yet.</p>
                </GlassCard>
              ) : (
                scopedPrescriptions.map((rx) => (
                  <GlassCard key={rx._id}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.55rem', marginBottom: '0.7rem' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <code>{rx.prescriptionNumber}</code>
                          <span className="glass-sidebar__badge">{rx.prescriptionMethod === 'EXTERNAL_MANUAL' ? 'External Rx' : 'Clinic Pharmacy'}</span>
                          <span className="glass-sidebar__badge">Rx: {rx.prescriptionStatus || 'ISSUED'}</span>
                          <span
                            className="glass-sidebar__badge"
                            style={
                              rx.paymentStatus === 'PAID'
                                ? { background: 'rgba(34,197,94,0.16)', color: '#4ade80' }
                                : { background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }
                            }
                          >
                            Payment: {rx.paymentStatus || 'PENDING'}
                          </span>
                          <span className="glass-sidebar__badge">Dispense: {rx.dispenseStatus || 'PENDING'}</span>
                        </div>
                        <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)', marginTop: '0.22rem' }}>
                          Issued: {formatDateTime(rx.issuedAt || rx.createdAt)} · Physician: {rx.doctorId?.displayName || rx.prescribingDoctorName || 'OPD Doctor'}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <GlassButton
                          size="sm"
                          variant="secondary"
                          leftIcon={<Download size={13} />}
                          onClick={() => handleOpenRxPdf(rx, false)}
                        >
                          Full Prescription PDF
                        </GlassButton>
                      </div>
                    </div>

                    <GlassTable
                      columns={[
                        {
                          key: 'medicineName',
                          header: 'Medicine',
                          render: (it) => (
                            <div>
                              <strong>{it.medicineName}</strong>
                              {it.strength ? <span style={{ color: 'var(--text-muted)' }}> ({it.strength})</span> : null}
                            </div>
                          ),
                        },
                        { key: 'dosage', header: 'Dosage' },
                        { key: 'frequency', header: 'Frequency' },
                        { key: 'durationDays', header: 'Duration', render: (it) => `${it.durationDays || '—'} d` },
                        { key: 'quantity', header: 'Qty' },
                        { key: 'instructions', header: 'Instructions', render: (it) => it.instructions || it.route || '—' },
                      ]}
                      rows={rx.items || []}
                      rowKey={(it, i) => it._id || `${it.medicineName}-${i}`}
                    />
                  </GlassCard>
                ))
              )}
            </>
          )}

          {/* 6. ULTRASOUND EXAMINATION PREVIEW */}
          {sectionKey === 'ultrasound' && (
            <>
              <div>
                <h4 style={{ fontSize: '0.9rem', fontWeight: 800, marginBottom: '0.5rem' }}>
                  Ultrasound Requests ({scopedUsRequests.length})
                </h4>
                {scopedUsRequests.length === 0 ? (
                  <GlassCard style={{ padding: '1rem' }}>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>
                      No standalone ultrasound request submitted for this visit yet (fixed fee: 500.00 ETB).
                    </p>
                  </GlassCard>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    {scopedUsRequests.map((req) => (
                      <GlassCard key={req._id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                            <code>{req.requestNumber}</code>
                            <strong>{req.examinationType}</strong>
                            <span className="glass-sidebar__badge">{Number(req.feeAmount || 500).toFixed(2)} ETB</span>
                            <span
                              className="glass-sidebar__badge"
                              style={
                                req.paymentStatus === 'PAID'
                                  ? { background: 'rgba(34,197,94,0.16)', color: '#4ade80' }
                                  : { background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }
                              }
                            >
                              {req.paymentStatus}
                            </span>
                            <span className="glass-sidebar__badge">{req.status}</span>
                          </div>
                          <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                            Requested: {formatDateTime(req.createdAt)} {req.clinicalIndication ? `· ${req.clinicalIndication}` : ''}
                          </div>
                        </div>

                        {req.paymentStatus === 'PAID' ? (
                          <GlassButton
                            size="sm"
                            variant="secondary"
                            leftIcon={<ScanLine size={13} />}
                            onClick={() => {
                              onClose?.();
                              onNavigateRoute?.(
                                `/opd/ultrasound?patientId=${patientId}&visitId=${visitId}&ultrasoundRequestId=${req._id}${
                                  req.ultrasoundReportId?._id ? `&reportId=${req.ultrasoundReportId._id}` : ''
                                }`
                              );
                            }}
                          >
                            {req.status === 'COMPLETED' ? 'Open Exam' : 'Perform Paid Exam'}
                          </GlassButton>
                        ) : (
                          <span style={{ fontSize: '0.77rem', color: 'var(--status-warning)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                            <Clock size={12} /> Awaiting Reception 500 ETB Payment
                          </span>
                        )}
                      </GlassCard>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 style={{ fontSize: '0.9rem', fontWeight: 800, marginBottom: '0.5rem' }}>
                  Ultrasound Reports ({scopedUsReports.length})
                </h4>
                {scopedUsReports.length === 0 ? (
                  <GlassCard style={{ padding: '1rem' }}>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>
                      No finalized or draft ultrasound reports recorded for this visit yet.
                    </p>
                  </GlassCard>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                    {scopedUsReports.map((us) => (
                      <GlassCard key={us._id}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.55rem', marginBottom: '0.5rem' }}>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                              <strong>{us.examinationType}</strong>
                              <code>{us.reportNumber}</code>
                              <span
                                className="glass-sidebar__badge"
                                style={
                                  us.reportStatus === 'FINALIZED'
                                    ? { background: 'rgba(34,197,94,0.16)', color: '#4ade80' }
                                    : { background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }
                                }
                              >
                                {us.reportStatus}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                              Date: {formatDateTime(us.examinationDate || us.finalizedAt || us.createdAt)} · Examiner: {us.doctorId?.displayName || us.doctorId?.username || 'Admin / OPD Doctor'}
                            </div>
                          </div>

                          <GlassButton
                            size="sm"
                            variant="secondary"
                            leftIcon={<ExternalLink size={13} />}
                            onClick={() => setFullUsReport(us)}
                          >
                            View Full Ultrasound Report
                          </GlassButton>
                        </div>
                        <div style={{ fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                          <div><strong>Findings:</strong> {us.findings || '—'}</div>
                          <div><strong>Impression:</strong> {us.impression || '—'}</div>
                          {us.recommendations && <div><strong>Recommendations:</strong> {us.recommendations}</div>}
                        </div>
                      </GlassCard>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Fixed Footer */}
        <div className="opd-qp-footer">
          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <CheckCircle2 size={13} style={{ color: meta.accent }} />
            Synced from MongoDB Atlas · Patient ID & Consultation scoped
          </span>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {sectionKey === 'consultation' && (
              <GlassButton size="sm" variant="secondary" onClick={() => navigateAction('consultation')}>
                Edit / Continue Consultation
              </GlassButton>
            )}
            {sectionKey === 'investigations' && (
              <GlassButton size="sm" variant="secondary" onClick={() => navigateAction('investigations')}>
                Open Investigation Form
              </GlassButton>
            )}
            {sectionKey === 'vitals' && (
              <GlassButton size="sm" variant="secondary" onClick={() => navigateAction('vitals')}>
                Record / Edit Vital Signs
              </GlassButton>
            )}
            {sectionKey === 'prescription' && (
              <GlassButton size="sm" variant="secondary" onClick={() => navigateAction('prescription')}>
                Open Prescription Workspace
              </GlassButton>
            )}
            {sectionKey === 'lab_results' && (
              <GlassButton size="sm" variant="secondary" onClick={() => navigateAction('results')}>
                Open Full Results Tab
              </GlassButton>
            )}
            {sectionKey === 'ultrasound' && (
              <GlassButton
                size="sm"
                variant="secondary"
                onClick={() => {
                  onClose?.();
                  onNavigateRoute?.(`/opd/ultrasound?patientId=${patientId}&visitId=${visitId}`);
                }}
              >
                Open Ultrasound Module
              </GlassButton>
            )}
            <GlassButton size="sm" onClick={onClose}>
              Close
            </GlassButton>
          </div>
        </div>
      </div>

      {fullUsReport && (
        <UltrasoundReportPreviewModal
          isOpen={Boolean(fullUsReport)}
          onClose={() => setFullUsReport(null)}
          reportData={fullUsReport}
          patient={patient}
          visit={visit}
          doctorName={fullUsReport.doctorId?.displayName || fullUsReport.doctorId?.username}
          onDownloadPdf={async () => {
            const blob = await opdService.downloadUltrasoundPdf(fullUsReport._id);
            triggerPdfDownloadOrPrint(blob, `${fullUsReport.reportNumber || 'ultrasound'}.pdf`, false);
          }}
        />
      )}
    </div>
  );
}
