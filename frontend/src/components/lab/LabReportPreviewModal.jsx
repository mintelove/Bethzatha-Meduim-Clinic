import { Fragment, useEffect, useState } from 'react';
import {
  FileCheck2,
  FlaskConical,
  ScanLine,
  Download,
  Lock,
  AlertTriangle,
  History,
  UserCheck,
} from 'lucide-react';
import { ClinicLoadingAnimation } from '../common/ClinicLoadingAnimation';
import {
  GlassModal,
  GlassCard,
  GlassButton,
  GlassNotification,
} from '../glass';
import { labService } from '../../services/lab.service';
import { getLabFlagMeta } from '../../utils/labFlags';
import { formatCalendarDate } from '../../utils/visitStatus';
import {
  CLINICAL_INTERPRETATION_DISCLAIMER,
  inferInterpretationMode,
} from '../../utils/labInterpretationDefaults';
import StructuredInterpretationCard from './StructuredInterpretationCard';

export default function LabReportPreviewModal({ isOpen, requestId, onClose }) {
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!isOpen || !requestId) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    setDetails(null);
    labService
      .getRequestDetails(requestId)
      .then((res) => {
        if (active) setDetails(res);
      })
      .catch((err) => {
        if (active) setError(err.response?.data?.message || 'Unable to load finalized report details.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, requestId]);

  const handleDownloadPdf = async () => {
    if (!requestId || downloading) return;
    setDownloading(true);
    try {
      const blob = await labService.downloadReportPdf(requestId);
      const url = URL.createObjectURL(blob);
      const win = window.open(url, '_blank', 'noopener,noreferrer');
      if (!win) {
        const a = document.createElement('a');
        a.href = url;
        a.download = `${details?.requestNumber || 'lab-report'}.pdf`;
        a.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 15000);
    } catch {
      setError('Failed to download PDF report.');
    } finally {
      setDownloading(false);
    }
  };

  const items = details?.items || [];
  const hasAmendments = items.some(
    (it) => (it.result?.amendmentHistory?.length || 0) > 0 || (it.result?.version || 1) > 1
  );
  const finalizedTimestamp =
    items.find((it) => it.result?.finalizedAt)?.result?.finalizedAt || details?.completedAt;
  const reportingTech =
    items.find((it) => it.result?.verifiedBy || it.result?.enteredBy)?.result?.verifiedBy
      ?.displayName ||
    items.find((it) => it.result?.enteredBy)?.result?.enteredBy?.displayName ||
    items.find((it) => it.result?.enteredBy)?.result?.enteredBy?.username ||
    'Laboratory Staff';

  return (
    <GlassModal
      isOpen={isOpen}
      onClose={onClose}
      size="xl"
      title={`Finalized Diagnostic Report${details?.requestNumber ? ` — ${details.requestNumber}` : ''}`}
      closeLabel="Close report preview"
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '0.6rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <Lock size={13} /> Read-Only Historical Record (Modifications Locked)
          </span>
          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
            {details && typeof labService.downloadReportPdf === 'function' && (
              <GlassButton
                size="sm"
                variant="secondary"
                loading={downloading}
                leftIcon={<Download size={14} />}
                onClick={handleDownloadPdf}
              >
                PDF / Print Report
              </GlassButton>
            )}
            <GlassButton size="sm" variant="primary" onClick={onClose}>
              Close
            </GlassButton>
          </div>
        </div>
      }
    >
      {loading && (
        <ClinicLoadingAnimation
          variant="modal"
          label="Loading finalized diagnostic report"
        />
      )}

      {!loading && error && <GlassNotification type="danger" message={error} />}

      {!loading && !error && details && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <GlassCard padding="0.95rem">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.65rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <FileCheck2 size={16} style={{ color: 'var(--status-success)' }} />
                  <strong style={{ fontSize: '1.02rem' }}>{details.patientId?.fullName || 'Patient'}</strong>
                  <code>{details.patientId?.patientCode || '—'}</code>
                  <span className="glass-sidebar__badge" style={{ background: 'var(--status-success-bg)', color: 'var(--status-success)' }}>
                    {hasAmendments ? 'AMENDED' : 'FINALIZED'}
                  </span>
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
                  {details.patientId?.sex || '—'} · {details.patientId?.ageYears ?? '—'} yrs · Phone:{' '}
                  <strong>{details.patientId?.phone || '—'}</strong> · Visit:{' '}
                  <code>{details.visitId?.visitNumber || '—'}</code> · Request:{' '}
                  <code>{details.requestNumber}</code>
                </div>
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', textAlign: 'right' }}>
                <div>
                  <strong>Request Date:</strong> {formatCalendarDate(details.createdAt)}
                </div>
                <div>
                  <strong>Report Date:</strong>{' '}
                  {finalizedTimestamp ? new Date(finalizedTimestamp).toLocaleString() : '—'}
                </div>
                <div>
                  <strong>Ordered By:</strong>{' '}
                  {details.orderedByDoctorId?.displayName || details.orderedByDoctorId?.username || '—'}
                </div>
                <div>
                  <UserCheck size={12} style={{ verticalAlign: 'middle' }} /> <strong>Reported By:</strong>{' '}
                  {reportingTech}
                </div>
              </div>
            </div>
            {details.deliverySummaryText && (
              <div style={{ marginTop: '0.6rem', fontSize: '0.8rem', color: 'var(--accent-primary)' }}>
                {details.deliverySummaryText}
              </div>
            )}
          </GlassCard>

          {items.map((item) => {
            const isRadiology = item.departmentTypeSnapshot === 'RADIOLOGY';
            const res = item.result || {};
            const params = res.parameters || [];
            const amendments = res.amendmentHistory || [];

            return (
              <GlassCard key={item._id} padding="0.95rem">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.65rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    {isRadiology ? (
                      <ScanLine size={16} style={{ color: 'var(--accent-violet)' }} />
                    ) : (
                      <FlaskConical size={16} style={{ color: 'var(--accent-primary)' }} />
                    )}
                    <strong style={{ fontSize: '0.96rem' }}>{item.testNameSnapshotEn}</strong>
                    <span className="glass-sidebar__badge">
                      {isRadiology ? 'RADIOLOGY' : 'LABORATORY'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                    {res.version > 1 && <span className="glass-sidebar__badge">v{res.version}</span>}
                    <span className="glass-sidebar__badge" style={{ color: 'var(--status-success)' }}>
                      {res.resultStatus || 'FINALIZED'}
                    </span>
                  </div>
                </div>

                {isRadiology ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', fontSize: '0.86rem' }}>
                    <div>
                      <strong>Examination Type:</strong> {res.examinationType || item.testNameSnapshotEn}
                    </div>
                    {res.clinicalIndication && (
                      <div>
                        <strong>Clinical Indication:</strong> {res.clinicalIndication}
                      </div>
                    )}
                    {res.technique && (
                      <div>
                        <strong>Technique:</strong> {res.technique}
                      </div>
                    )}
                    <div
                      className="glass-surface"
                      style={{ padding: '0.7rem', borderRadius: '10px', whiteSpace: 'pre-wrap' }}
                    >
                      <div style={{ fontSize: '0.74rem', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                        Radiology Findings
                      </div>
                      {res.radiologyFindings || 'No narrative findings recorded.'}
                    </div>
                    <div
                      className="glass-surface"
                      style={{
                        padding: '0.7rem',
                        borderRadius: '10px',
                        borderLeft: '3px solid var(--accent-primary)',
                        whiteSpace: 'pre-wrap',
                      }}
                    >
                      <div style={{ fontSize: '0.74rem', textTransform: 'uppercase', color: 'var(--accent-primary)', marginBottom: '0.25rem' }}>
                        Impression / Conclusion
                      </div>
                      <strong>{res.impression || '—'}</strong>
                    </div>
                    {res.recommendations && (
                      <div>
                        <strong>Recommendations:</strong> {res.recommendations}
                      </div>
                    )}
                    {res.limitations && (
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                        <strong>Limitations:</strong> {res.limitations}
                      </div>
                    )}
                    {(res.attachments || []).length > 0 && (
                      <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                        {res.attachments.map((att, idx) => (
                          <span key={`${att.name}-${idx}`} className="glass-sidebar__badge">
                            {att.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    {params.length > 0 ? (
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                          <thead>
                            <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--glass-border)' }}>
                              <th style={{ padding: '0.45rem 0.5rem' }}>Parameter</th>
                              <th style={{ padding: '0.45rem 0.5rem' }}>Result</th>
                              <th style={{ padding: '0.45rem 0.5rem' }}>Unit</th>
                              <th style={{ padding: '0.45rem 0.5rem' }}>Reference Range</th>
                              <th style={{ padding: '0.45rem 0.5rem' }}>Flag</th>
                              <th style={{ padding: '0.45rem 0.5rem' }}>Comment</th>
                            </tr>
                          </thead>
                          <tbody>
                            {params.map((p, idx) => {
                              const fm = getLabFlagMeta(p.flag);
                              const mode = inferInterpretationMode({
                                category: item.testTypeId?.categoryId || null,
                                test: item.testTypeId || {
                                  code: item.testCodeSnapshot,
                                  nameEn: item.testNameSnapshotEn,
                                },
                              });
                              const showParamInterp = mode === 'PER_PARAMETER' && Boolean(p.interpretation?.trim());
                              return (
                                <Fragment key={`${p.key}-${idx}`}>
                                  <tr
                                    style={{
                                      borderBottom: showParamInterp ? 'none' : '1px solid var(--glass-border)',
                                      background: fm.key !== 'normal' && fm.key !== 'pending' ? fm.bg : 'transparent',
                                    }}
                                  >
                                    <td style={{ padding: '0.45rem 0.5rem', fontWeight: 600 }}>{p.label}</td>
                                    <td className="tabular-nums" style={{ padding: '0.45rem 0.5rem', fontWeight: 800 }}>
                                      {p.value || '—'}
                                    </td>
                                    <td style={{ padding: '0.45rem 0.5rem', color: 'var(--text-muted)' }}>{p.unit || '—'}</td>
                                    <td style={{ padding: '0.45rem 0.5rem', color: 'var(--text-muted)' }}>
                                      {p.referenceRange || '—'}
                                    </td>
                                    <td style={{ padding: '0.45rem 0.5rem' }}>
                                      <span className={`lab-flag-pill lab-flag-pill--${fm.key}`}>
                                        {fm.isAlert && <AlertTriangle size={11} />}
                                        {fm.label}
                                      </span>
                                    </td>
                                    <td style={{ padding: '0.45rem 0.5rem', color: 'var(--text-secondary)' }}>
                                      {p.comment || '—'}
                                    </td>
                                  </tr>
                                  {showParamInterp && (
                                    <tr
                                      style={{
                                        borderBottom: '1px solid var(--glass-border)',
                                        background: 'rgba(13, 148, 136, 0.06)',
                                      }}
                                    >
                                      <td colSpan={6} style={{ padding: '0.32rem 0.75rem 0.45rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                        <strong style={{ color: 'var(--accent-primary)' }}>
                                          Clinical Interpretation ({p.label}):
                                        </strong>{' '}
                                        {p.interpretation}
                                      </td>
                                    </tr>
                                  )}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                        No parameter rows recorded for this item.
                      </div>
                    )}
                    {res.structuredInterpretation ? (
                      <StructuredInterpretationCard
                        structured={res.structuredInterpretation}
                        title={
                          inferInterpretationMode({
                            category: item.testTypeId?.categoryId || null,
                            test: item.testTypeId || {
                              code: item.testCodeSnapshot,
                              nameEn: item.testNameSnapshotEn,
                            },
                          }) === 'WHOLE_TEST'
                            ? 'Clinical Interpretation (Unified Whole-Test)'
                            : 'Structured Clinical Summary'
                        }
                      />
                    ) : res.interpretation ? (
                      <div
                        className="glass-surface"
                        style={{
                          padding: '0.7rem',
                          borderRadius: '8px',
                          borderLeft: '3px solid var(--accent-primary)',
                          fontSize: '0.84rem',
                        }}
                      >
                        <strong>
                          {inferInterpretationMode({
                            category: item.testTypeId?.categoryId || null,
                            test: item.testTypeId || {
                              code: item.testCodeSnapshot,
                              nameEn: item.testNameSnapshotEn,
                            },
                          }) === 'WHOLE_TEST'
                            ? 'Clinical Interpretation (Unified Whole-Test):'
                            : 'Overall Summary Note:'}
                        </strong>{' '}
                        {res.interpretation}
                        <div style={{ marginTop: '0.35rem', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          {CLINICAL_INTERPRETATION_DISCLAIMER}
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}

                {amendments.length > 0 && (
                  <div style={{ marginTop: '0.65rem', paddingTop: '0.55rem', borderTop: '1px dashed var(--glass-border)' }}>
                    <div style={{ fontSize: '0.76rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--status-warning)' }}>
                      <History size={13} /> Amendment History ({amendments.length})
                    </div>
                    {amendments.map((am, idx) => (
                      <div key={idx} style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                        v{am.version}: {am.reason} ({am.amendedAt ? new Date(am.amendedAt).toLocaleString() : '—'})
                      </div>
                    ))}
                  </div>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}
    </GlassModal>
  );
}
