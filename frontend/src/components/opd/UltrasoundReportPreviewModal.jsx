import { useRef } from 'react';
import { Printer, Download, CheckCircle2, Save } from 'lucide-react';
import { GlassModal, GlassButton } from '../glass';
import { OFFICIAL_CLINIC_LOGO_URL, OFFICIAL_CLINIC_NAME } from '../common/BetezataLogo';
import { prepareReportHtmlForPrint } from '../../utils/sanitizeReportHtml';
import { printUltrasoundA4Element } from '../../utils/printUltrasoundA4';

const statusLabel = (status, version, isTemplatePreview) => {
  if (isTemplatePreview) return 'TEMPLATE PREVIEW';
  if (status === 'FINALIZED') return `FINALIZED · v${version || 1}`;
  return 'DRAFT — NOT FINALIZED';
};

const MODE_LABELS = {
  STANDARD_TEMPLATE: 'Standard Ultrasound Template',
  WORD_EDITOR: 'Word-Style Document Report',
  STRUCTURED_TEMPLATE: 'Structured Clinical Report',
};

const renderFormattedAnatomicalFindings = (findingsText = '') => {
  const clean = String(findingsText || '').trim();
  if (!clean) {
    return (
      <p style={{ margin: 0, color: '#64748b' }}>
        No findings entered.
      </p>
    );
  }
  const blocks = clean.split(/\n{2,}/);
  return blocks.map((block, idx) => {
    const lines = block.split('\n');
    const first = (lines[0] || '').trim();
    const isHeading = /^[A-Z0-9\s&/()\-]+:$/.test(first);
    if (isHeading) {
      const rest = lines.slice(1).join('\n').trim();
      return (
        <div key={`anat-${idx}`} className="us-a4-anatomy-block">
          <div className="us-a4-anatomy-heading">{first}</div>
          {rest && (
            <div style={{ whiteSpace: 'pre-wrap', color: '#1e293b', paddingLeft: '0.2rem' }}>
              {rest}
            </div>
          )}
        </div>
      );
    }
    return (
      <p key={`anat-${idx}`} style={{ margin: '0 0 0.45rem', whiteSpace: 'pre-wrap', color: '#1e293b' }}>
        {block}
      </p>
    );
  });
};

export default function UltrasoundReportPreviewModal({
  isOpen,
  onClose,
  reportData,
  patient,
  visit,
  doctorName,
  clinicInfo,
  caseReference,
  isTemplatePreview = false,
  onPrint,
  onDownloadPdf,
  onSaveDraft,
  onFinalize,
  saving = false,
}) {
  const sheetRef = useRef(null);

  if (!isOpen || !reportData) return null;

  const clinicName = clinicInfo?.clinicNameEn || OFFICIAL_CLINIC_NAME;
  const clinicNameAm = clinicInfo?.clinicNameAm || 'ቤተዛታ መካከለኛ ክሊኒክ';
  const contactLine = [
    clinicInfo?.address || 'Addis Ababa, Ethiopia',
    clinicInfo?.phone ? `Tel: ${clinicInfo.phone}` : '',
    clinicInfo?.email || '',
  ]
    .filter(Boolean)
    .join(' · ');

  const reportMode = reportData.reportMode || 'STRUCTURED_TEMPLATE';
  const structured = Array.isArray(reportData.structuredFindings)
    ? reportData.structuredFindings
    : [];
  const measurements = Array.isArray(reportData.measurements)
    ? reportData.measurements
    : [];
  const safeRichHtml =
    reportMode === 'WORD_EDITOR' && reportData.richReportHtml
      ? prepareReportHtmlForPrint(reportData.richReportHtml)
      : '';

  const handlePrint = () => {
    if (onPrint) {
      onPrint();
      return;
    }
    const title = `${reportData.reportTitle || reportData.examinationType || 'Ultrasound Report'} — ${patient?.fullName || clinicName}`;
    printUltrasoundA4Element(sheetRef.current, title);
  };

  return (
    <GlassModal
      isOpen={isOpen}
      onClose={onClose}
      size="xl"
      title={isTemplatePreview ? 'Ultrasound Report Template Preview' : 'Ultrasound Report A4 Preview'}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <GlassButton
              type="button"
              size="sm"
              variant="secondary"
              leftIcon={<Printer size={14} />}
              onClick={handlePrint}
            >
              Print A4 Report
            </GlassButton>
            {onDownloadPdf && (
              <GlassButton
                type="button"
                size="sm"
                variant="secondary"
                leftIcon={<Download size={14} />}
                onClick={onDownloadPdf}
              >
                Download PDF
              </GlassButton>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <GlassButton type="button" size="sm" variant="ghost" onClick={onClose}>
              Back to Edit
            </GlassButton>
            {!isTemplatePreview && reportData.reportStatus !== 'FINALIZED' && onSaveDraft && (
              <GlassButton
                type="button"
                size="sm"
                variant="secondary"
                loading={saving}
                leftIcon={<Save size={14} />}
                onClick={onSaveDraft}
              >
                Save Draft
              </GlassButton>
            )}
            {!isTemplatePreview && reportData.reportStatus !== 'FINALIZED' && onFinalize && (
              <GlassButton
                type="button"
                size="sm"
                loading={saving}
                leftIcon={<CheckCircle2 size={14} />}
                onClick={onFinalize}
              >
                Finalize Report
              </GlassButton>
            )}
          </div>
        </div>
      }
    >
      <div className="us-a4-wrap">
        <article
          ref={sheetRef}
          className="us-a4-sheet"
          aria-label="Printable Ultrasound Report Preview"
          data-report-mode={reportMode}
        >
          {/* Clinic Branding Header */}
          <header className="us-a4-header">
            <div className="us-a4-brand">
              <img
                src={clinicInfo?.clinicLogoUrl || OFFICIAL_CLINIC_LOGO_URL}
                alt={clinicName}
                className="us-a4-logo"
                style={{ objectFit: 'contain' }}
              />
              <div>
                <h2 style={{ fontSize: '1.15rem', fontWeight: 900, margin: 0, color: '#0f172a' }}>
                  {clinicName}
                </h2>
                <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#0369a1' }}>
                  {clinicNameAm}
                </div>
                <div style={{ fontSize: '0.75rem', color: '#475569' }}>{contactLine}</div>
              </div>
            </div>

            <div style={{ textAlign: 'right', fontSize: '0.78rem', color: '#334155' }}>
              <div
                style={{
                  display: 'inline-block',
                  padding: '0.2rem 0.55rem',
                  borderRadius: '999px',
                  fontWeight: 800,
                  fontSize: '0.7rem',
                  background: reportData.reportStatus === 'FINALIZED' ? '#dcfce7' : '#fef3c7',
                  color: reportData.reportStatus === 'FINALIZED' ? '#166534' : '#92400e',
                  border: `1px solid ${reportData.reportStatus === 'FINALIZED' ? '#86efac' : '#fcd34d'}`,
                }}
              >
                {statusLabel(reportData.reportStatus, reportData.version, isTemplatePreview)}
              </div>
              <div style={{ marginTop: '0.3rem' }}>
                <strong>Report / Case #:</strong> {reportData.reportNumber || caseReference || 'Pending Save'}
              </div>
              <div>
                <strong>Exam Date:</strong>{' '}
                {reportData.examinationDate
                  ? new Date(reportData.examinationDate).toLocaleString()
                  : new Date().toLocaleString()}
              </div>
            </div>
          </header>

          {/* Report Title Band */}
          <div className="us-a4-title-band">
            <div>
              <div style={{ fontSize: '0.96rem', fontWeight: 900, color: '#0f172a' }}>
                {reportData.reportTitle || `${reportData.examinationType || 'ULTRASOUND'} REPORT`}
              </div>
              <div style={{ fontSize: '0.76rem', color: '#334155' }}>
                Examination: <strong>{reportData.examinationType || 'Ultrasound Examination'}</strong>
                {' · '}Format: {MODE_LABELS[reportMode] || 'Ultrasound Report'}
                {reportData.templateNameSnapshot ? ` · Template: ${reportData.templateNameSnapshot}` : ''}
              </div>
            </div>
          </div>

          {/* Patient & Case Details */}
          <section className="us-a4-patient-grid">
            <div>
              <strong>Patient Name:</strong> {patient?.fullName || 'Sample / Selected Patient'}
            </div>
            <div>
              <strong>Patient ID:</strong> {patient?.patientCode || 'BMC-XXXX'}
            </div>
            <div>
              <strong>Visit / Case Ref:</strong> {visit?.visitNumber || caseReference || 'VIS-XXXX'}
            </div>
            <div>
              <strong>Age / Sex:</strong> {patient?.ageYears ?? '—'} yrs · {patient?.sex || '—'}
            </div>
            <div>
              <strong>Reporting Clinician:</strong> {doctorName || 'OPD Physician'}
            </div>
            <div>
              <strong>Branch / Dept:</strong> {clinicName} — Ultrasound
            </div>
          </section>

          {/* ── OPTION B: WORD-STYLE RICH TEXT REPORT BODY ────────── */}
          {reportMode === 'WORD_EDITOR' ? (
            <>
              {(reportData.clinicalIndication?.trim() || reportData.technique?.trim()) && (
                <section className="us-a4-section">
                  <h4>Clinical Context</h4>
                  {reportData.clinicalIndication?.trim() && (
                    <p style={{ margin: '0 0 0.3rem', color: '#0f172a' }}>
                      <strong>Clinical Indication:</strong> {reportData.clinicalIndication}
                    </p>
                  )}
                  {reportData.technique?.trim() && (
                    <p style={{ margin: 0, color: '#0f172a' }}>
                      <strong>Technique:</strong> {reportData.technique}
                    </p>
                  )}
                </section>
              )}

              <section className="us-a4-section">
                <h4>Ultrasound Report Document</h4>
                {safeRichHtml ? (
                  <div
                    className="us-a4-rich-body"
                    dangerouslySetInnerHTML={{ __html: safeRichHtml }}
                  />
                ) : (
                  <p style={{ margin: 0, color: '#64748b' }}>
                    No Word-style report content entered yet.
                  </p>
                )}
              </section>

              {reportData.impression?.trim() && (
                <section className="us-a4-section">
                  <h4>Impression / Conclusion</h4>
                  <div className="us-a4-impression-box" style={{ color: '#0f172a' }}>
                    {reportData.impression}
                  </div>
                </section>
              )}

              {reportData.recommendations?.trim() && (
                <section className="us-a4-section">
                  <h4>Recommendations</h4>
                  <p style={{ margin: 0, whiteSpace: 'pre-wrap', color: '#1e293b' }}>
                    {reportData.recommendations}
                  </p>
                </section>
              )}
            </>
          ) : (
            <>
              {/* ── OPTION A (STANDARD) & OPTION C (STRUCTURED) ───── */}
              <section className="us-a4-section">
                <h4>Clinical Indication / History</h4>
                <p style={{ margin: 0, whiteSpace: 'pre-wrap', color: reportData.clinicalIndication ? '#0f172a' : '#64748b' }}>
                  {reportData.clinicalIndication ||
                    (isTemplatePreview
                      ? reportData.indicationPlaceholder || 'Enter clinical indication / presenting symptoms'
                      : 'Not specified')}
                </p>
              </section>

              {(reportData.technique || isTemplatePreview) && (
                <section className="us-a4-section">
                  <h4>Technique / Modality Protocol</h4>
                  <p style={{ margin: 0, whiteSpace: 'pre-wrap', color: reportData.technique ? '#0f172a' : '#64748b' }}>
                    {reportData.technique ||
                      reportData.techniquePlaceholder ||
                      'Enter examination technique and transducer details'}
                  </p>
                </section>
              )}

              {reportData.comparison?.trim() && (
                <section className="us-a4-section">
                  <h4>Comparison</h4>
                  <p style={{ margin: 0, whiteSpace: 'pre-wrap', color: '#0f172a' }}>
                    {reportData.comparison}
                  </p>
                </section>
              )}

              {/* Findings */}
              <section className="us-a4-section">
                <h4>
                  {reportMode === 'STANDARD_TEMPLATE'
                    ? 'Anatomical & Clinical Findings'
                    : 'Sonographic Findings'}
                </h4>
                {reportMode === 'STRUCTURED_TEMPLATE' && structured.length > 0 ? (
                  <div>
                    {structured.map((sec, idx) => (
                      <div key={`${sec.key || sec.title}-${idx}`} className="us-a4-finding-item">
                        <strong style={{ color: '#0f172a' }}>
                          {sec.title}
                          {sec.required ? ' *' : ''}:
                        </strong>{' '}
                        <span style={{ color: sec.value?.trim() ? '#1e293b' : '#64748b', whiteSpace: 'pre-wrap' }}>
                          {sec.value?.trim()
                            ? sec.value
                            : isTemplatePreview
                              ? `[Placeholder: ${sec.placeholder || 'Enter finding'}]`
                              : 'Not documented yet'}
                        </span>
                      </div>
                    ))}
                    {(() => {
                      const compiledSummary = structured
                        .filter((s) => s.value?.trim())
                        .map((s) => `${s.title}: ${s.value.trim()}`)
                        .join('\n')
                        .trim();
                      const extra = String(reportData.findings || '').trim();
                      if (!extra || extra === compiledSummary) return null;
                      return (
                        <div className="us-a4-finding-item">
                          <strong style={{ color: '#0f172a' }}>Additional Sonographic Notes:</strong>{' '}
                          <span style={{ color: '#1e293b', whiteSpace: 'pre-wrap' }}>{extra}</span>
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                  renderFormattedAnatomicalFindings(reportData.findings)
                )}
              </section>

              {/* Measurements Table (Option C) */}
              {reportMode === 'STRUCTURED_TEMPLATE' && measurements.length > 0 && (
                <section className="us-a4-section">
                  <h4>Biometry &amp; Measurements</h4>
                  <table className="us-a4-table">
                    <thead>
                      <tr>
                        <th>Parameter</th>
                        <th>Measured Value</th>
                        <th>Unit</th>
                        <th>Reference Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {measurements.map((m, idx) => (
                        <tr key={`${m.key || m.label}-${idx}`}>
                          <td>
                            <strong>{m.label}</strong>
                            {m.required ? ' *' : ''}
                          </td>
                          <td style={{ color: m.value?.trim() ? '#0f172a' : '#64748b' }}>
                            {m.value?.trim()
                              ? m.value
                              : isTemplatePreview
                                ? m.placeholder || 'Enter measurement'
                                : '—'}
                          </td>
                          <td>{m.unit || '—'}</td>
                          <td>{m.referenceNote || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}

              {/* Impression / Conclusion */}
              <section className="us-a4-section">
                <h4>Impression / Conclusion</h4>
                <div className="us-a4-impression-box" style={{ color: reportData.impression?.trim() ? '#0f172a' : '#64748b' }}>
                  {reportData.impression?.trim()
                    ? reportData.impression
                    : isTemplatePreview
                      ? reportData.impressionPlaceholder || 'Enter concise diagnostic impression / conclusion'
                      : 'Impression pending'}
                </div>
              </section>

              {/* Recommendations */}
              {(reportData.recommendations?.trim() || isTemplatePreview) && (
                <section className="us-a4-section">
                  <h4>Recommendations</h4>
                  <p style={{ margin: 0, whiteSpace: 'pre-wrap', color: reportData.recommendations?.trim() ? '#1e293b' : '#64748b' }}>
                    {reportData.recommendations?.trim()
                      ? reportData.recommendations
                      : reportData.recommendationsPlaceholder || 'Enter follow-up or clinical correlation recommendations'}
                  </p>
                </section>
              )}
            </>
          )}

          {/* Attached Images */}
          {reportData.attachments?.length > 0 && (
            <section className="us-a4-section">
              <h4>Attached Sonographic Captures</h4>
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginTop: '0.35rem' }}>
                {reportData.attachments.map((att, idx) => (
                  <figure key={`${att.name}-${idx}`} style={{ margin: 0, width: '130px' }}>
                    <img
                      src={att.url}
                      alt={att.name}
                      style={{ width: '100%', height: '82px', objectFit: 'cover', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                    />
                    <figcaption style={{ fontSize: '0.7rem', color: '#475569', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {att.name}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}

          {/* Doctor Signature & Verification Footer */}
          <footer className="us-a4-signature">
            <div>
              <div>
                <strong>Examined &amp; Reported By:</strong> {doctorName || 'OPD Physician'}
              </div>
              <div style={{ color: '#475569', fontSize: '0.74rem', marginTop: '0.2rem' }}>
                Report Date: {new Date().toLocaleDateString()} ·{' '}
                {clinicInfo?.labReportFooterNote || `${clinicName} — Electronically Verified Ultrasound Report`}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ width: '185px', borderBottom: '1px solid #475569', height: '24px' }} />
              <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: '0.2rem' }}>
                Physician / Radiologist Signature &amp; Stamp
              </div>
            </div>
          </footer>
        </article>
      </div>
    </GlassModal>
  );
}
