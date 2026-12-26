import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Activity,
  Stethoscope,
  FlaskConical,
  ScanLine,
  Pill,
  BedDouble,
  AlertTriangle,
  Eye,
  Clock,
  User,
  RotateCcw,
  FileText,
  CheckCircle2,
  Printer,
} from 'lucide-react';
import { GlassCard, GlassButton, GlassTable, GlassNotification } from '../glass';
import { sanitizeReportHtml } from '../../utils/sanitizeReportHtml';

const OFFICIAL_LOGO_SRC = '/assets/logo/official-clinic-logo.png';

const fmtDateTime = (d) => {
  if (!d) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(d));
  } catch {
    return new Date(d).toLocaleString();
  }
};

const fmtMoney = (val, cur = 'ETB') =>
  `${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${cur}`;

const computeBmi = (wt, ht) => {
  const w = Number(wt);
  const h = Number(ht);
  if (!w || !h || h <= 0) return '—';
  const m = h > 3 ? h / 100 : h;
  return (w / (m * m)).toFixed(1);
};

const flagBadgeStyle = (flag) => {
  const f = String(flag || 'NORMAL').toUpperCase();
  if (['HIGH', 'CRITICAL', 'CRITICAL_HIGH', 'CRITICAL_LOW', 'ABNORMAL', 'POSITIVE', 'REACTIVE'].includes(f)) {
    return { background: 'rgba(244, 63, 94, 0.18)', color: '#fb7185', borderColor: 'rgba(244, 63, 94, 0.45)' };
  }
  if (['LOW', 'INDETERMINATE'].includes(f)) {
    return { background: 'rgba(245, 158, 11, 0.18)', color: '#fbbf24', borderColor: 'rgba(245, 158, 11, 0.45)' };
  }
  return { background: 'rgba(16, 185, 129, 0.16)', color: '#34d399', borderColor: 'rgba(16, 185, 129, 0.4)' };
};

const recordTypeBadgeMeta = (cat) => {
  const map = {
    CONSULTATION: { bg: 'rgba(139, 92, 246, 0.18)', color: '#c4b5fd', label: 'OPD Consultation' },
    VITALS: { bg: 'rgba(6, 182, 212, 0.18)', color: '#67e8f9', label: 'Vital Signs' },
    LAB_REPORT: { bg: 'rgba(16, 185, 129, 0.18)', color: '#6ee7b7', label: 'Laboratory' },
    ULTRASOUND: { bg: 'rgba(14, 165, 233, 0.18)', color: '#7dd3fc', label: 'Ultrasound' },
    CT: { bg: 'rgba(99, 102, 241, 0.2)', color: '#a5b4fc', label: 'CT Scan' },
    MRI: { bg: 'rgba(168, 85, 247, 0.2)', color: '#d8b4fe', label: 'MRI Scan' },
    RADIOLOGY: { bg: 'rgba(56, 189, 248, 0.18)', color: '#7dd3fc', label: 'Radiology' },
    PRESCRIPTION: { bg: 'rgba(245, 158, 11, 0.18)', color: '#fcd34d', label: 'Prescription' },
    ADMISSION: { bg: 'rgba(20, 184, 166, 0.18)', color: '#5eead4', label: 'Bed Admission' },
    DISCHARGE: { bg: 'rgba(34, 197, 94, 0.18)', color: '#86efac', label: 'Discharge' },
  };
  return map[cat] || { bg: 'rgba(148, 163, 184, 0.18)', color: '#cbd5e1', label: cat || 'Record' };
};

function ClinicReportHeaderBar({ clinicInfo, patient, reportTitle, reportRef, status, date }) {
  return (
    <div className="phm-detail-clinic-hdr">
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
        <img
          src={OFFICIAL_LOGO_SRC}
          alt="Bethzatha Medium Clinic Logo"
          className="phm-detail-clinic-hdr__logo"
        />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 900, fontSize: '0.94rem', letterSpacing: '0.02em' }}>
            {clinicInfo?.clinicNameEn || 'Bethzatha Medium Clinic'}
          </div>
          <div style={{ fontSize: '0.78rem', color: '#38bdf8', fontWeight: 700 }}>
            {reportTitle}
          </div>
          {patient && (
            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.12rem' }}>
              Patient: <strong>{patient.fullName}</strong> (<code>{patient.patientCode}</code>)
              {patient.sex ? ` · ${patient.sex}` : ''}
              {patient.ageYears != null ? ` · ${patient.ageYears}y` : ''}
            </div>
          )}
        </div>
      </div>
      <div className="phm-detail-clinic-hdr__right">
        {reportRef && <div>Ref: <code>{reportRef}</code></div>}
        {date && <div>Date: {fmtDateTime(date)}</div>}
        {status && (
          <div style={{ marginTop: '0.2rem' }}>
            <span className="glass-sidebar__badge">{status}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Structured Vital Signs Table with Units
 */
export function VitalSignsTable({ vitals = [] }) {
  if (!vitals.length) {
    return <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>No vital signs recorded.</div>;
  }
  return (
    <GlassTable
      columns={[
        { key: 'recordedAt', header: 'Date & Time', render: (v) => <span style={{ whiteSpace: 'nowrap', fontSize: '0.76rem' }}>{fmtDateTime(v.recordedAt || v.createdAt)}</span> },
        { key: 'bp', header: 'BP (mmHg)', render: (v) => <strong>{v.bloodPressureSystolic ?? '—'}/{v.bloodPressureDiastolic ?? '—'}</strong> },
        { key: 'temp', header: 'Temp (°C)', render: (v) => v.temperatureC != null ? `${v.temperatureC} °C` : '—' },
        { key: 'pulse', header: 'Pulse (bpm)', render: (v) => (v.pulseBpm ?? v.pulseRate) != null ? `${v.pulseBpm ?? v.pulseRate} bpm` : '—' },
        { key: 'rr', header: 'Resp (/min)', render: (v) => v.respiratoryRate != null ? `${v.respiratoryRate} /min` : '—' },
        { key: 'spo2', header: 'SpO2 (%)', render: (v) => (v.spo2Percent ?? v.oxygenSaturation) != null ? `${v.spo2Percent ?? v.oxygenSaturation}%` : '—' },
        { key: 'weight', header: 'Wt (kg)', render: (v) => v.weightKg != null ? `${v.weightKg} kg` : '—' },
        { key: 'height', header: 'Ht (cm)', render: (v) => v.heightCm != null ? `${v.heightCm} cm` : '—' },
        { key: 'bmi', header: 'BMI', render: (v) => computeBmi(v.weightKg, v.heightCm) },
        { key: 'recordedBy', header: 'Recorded By', render: (v) => v.recordedBy?.displayName || v.recordedBy?.username || '—' },
      ]}
      rows={vitals}
      rowKey="_id"
    />
  );
}

/**
 * Complete Laboratory / CT / MRI / Radiology Report Preview (Nested inside transparent modal)
 */
export function FullLabReportDetailView({ report, patient, clinicInfo, onOpenPdfModal }) {
  if (!report) return null;
  const items = report.items || [];
  const isImaging = Boolean(report.hasRadiology || report.hasCt || report.hasMri);
  const title = report.hasCt
    ? 'CT Scan Diagnostic Report'
    : report.hasMri
      ? 'MRI Diagnostic Report'
      : isImaging
        ? 'Radiology & Imaging Report'
        : 'Complete Laboratory Investigation Report';

  return (
    <div className="phm-detail-view" data-testid="phm-full-lab-detail">
      <ClinicReportHeaderBar
        clinicInfo={clinicInfo}
        patient={patient}
        reportTitle={title}
        reportRef={report.requestNumber}
        status={report.workflowStatus}
        date={report.completedAt || report.createdAt}
      />

      <div className="phm-detail-meta-grid">
        <div><span>Ordering Doctor:</span> <strong>Dr. {report.orderedByDoctorId?.displayName || report.orderedByDoctorId?.username || 'OPD'}</strong></div>
        <div><span>Visit #:</span> <code>{report.visitNumber || '—'}</code></div>
        <div><span>Requested:</span> <strong>{fmtDateTime(report.createdAt)}</strong></div>
        <div><span>Sample Collected:</span> <strong>{fmtDateTime(report.sampleCollectedAt)}</strong></div>
        <div><span>Specimen / Sample #:</span> <strong>{report.sampleType || '—'} {report.sampleNumber ? `(${report.sampleNumber})` : ''}</strong></div>
        <div><span>Completed / Approved:</span> <strong>{fmtDateTime(report.completedAt)}</strong></div>
        {report.sampleCollectedBy && (
          <div><span>Sample Collector:</span> <strong>{report.sampleCollectedBy.displayName || report.sampleCollectedBy.username}</strong></div>
        )}
        <div><span>Priority:</span> <strong>{report.priority || 'ROUTINE'}</strong></div>
      </div>

      {report.clinicalNotes && (
        <GlassCard style={{ padding: '0.65rem 0.85rem', fontSize: '0.82rem' }}>
          <strong>Clinical Indication / Notes:</strong> {report.clinicalNotes}
        </GlassCard>
      )}

      {onOpenPdfModal && (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <GlassButton size="sm" variant="secondary" leftIcon={<Printer size={13} />} onClick={() => onOpenPdfModal(report._id)}>
            Open Printable Report / PDF
          </GlassButton>
        </div>
      )}

      {items.map((it) => {
        const res = it.result;
        const specialist =
          res?.verifiedBy?.displayName ||
          res?.enteredBy?.displayName ||
          res?.verifiedBy?.username ||
          res?.enteredBy?.username ||
          '—';
        return (
          <GlassCard key={it._id} style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
              <div>
                <strong style={{ fontSize: '0.94rem' }}>{it.testNameSnapshotEn}</strong>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: '0.45rem' }}>
                  {it.departmentTypeSnapshot || it.modality || 'LABORATORY'}
                  {it.testCodeSnapshot ? ` · ${it.testCodeSnapshot}` : ''}
                </span>
              </div>
              <span className="glass-sidebar__badge">{res?.resultStatus || it.itemStatus}</span>
            </div>

            {res ? (
              <>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'flex', gap: '0.85rem', flexWrap: 'wrap' }}>
                  <span>Specialist: <strong>{specialist}</strong></span>
                  {res.enteredAt && <span>Result Date: <strong>{fmtDateTime(res.enteredAt)}</strong></span>}
                  {res.finalizedAt && <span>Approved Date: <strong>{fmtDateTime(res.finalizedAt)}</strong></span>}
                </div>

                {res.parameters?.length > 0 && (
                  <GlassTable
                    columns={[
                      { key: 'label', header: 'Test / Parameter', render: (pm) => <strong>{pm.label}</strong> },
                      { key: 'value', header: 'Result', render: (pm) => <strong style={{ fontSize: '0.88rem' }}>{pm.value ?? '—'}</strong> },
                      { key: 'unit', header: 'Unit', render: (pm) => pm.unit || '—' },
                      { key: 'referenceRange', header: 'Reference Range', render: (pm) => pm.referenceRange || '—' },
                      {
                        key: 'flag',
                        header: 'Indicator',
                        render: (pm) => (
                          <span className="glass-sidebar__badge" style={flagBadgeStyle(pm.flag)}>
                            {pm.flag || 'NORMAL'}
                          </span>
                        ),
                      },
                      { key: 'comment', header: 'Comments', render: (pm) => pm.comment || pm.interpretation || '—' },
                    ]}
                    rows={res.parameters}
                    rowKey="key"
                  />
                )}

                {res.radiologyFindings && (
                  <div className="phm-report-prose-box">
                    <div className="phm-report-prose-box__label">Anatomical &amp; Clinical Findings</div>
                    <div style={{ whiteSpace: 'pre-wrap' }}>{res.radiologyFindings}</div>
                  </div>
                )}

                {res.impression && (
                  <div className="phm-report-prose-box phm-report-prose-box--accent">
                    <div className="phm-report-prose-box__label">Impression / Conclusion</div>
                    <div style={{ whiteSpace: 'pre-wrap' }}>{res.impression}</div>
                  </div>
                )}

                {res.interpretation && (
                  <div className="phm-report-prose-box">
                    <div className="phm-report-prose-box__label">Clinical Interpretation</div>
                    <div style={{ whiteSpace: 'pre-wrap' }}>{res.interpretation}</div>
                  </div>
                )}

                {res.comments && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    <strong>Comments:</strong> {res.comments}
                  </div>
                )}
              </>
            ) : (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {report.reportAccessRestricted
                  ? 'Results restricted to selected ordering physician.'
                  : 'Laboratory/imaging result not finalized yet.'}
              </div>
            )}
          </GlassCard>
        );
      })}
    </div>
  );
}

/**
 * Complete Untruncated Ultrasound / Imaging Report Preview
 */
export function FullUltrasoundDetailView({ report, patient, clinicInfo }) {
  if (!report) return null;
  const doctorName = report.doctorId?.displayName || report.doctorId?.username || 'Sonographer / OPD Doctor';
  const safeHtml =
    report.reportMode === 'WORD_EDITOR' && report.editorHtml
      ? sanitizeReportHtml(report.editorHtml)
      : '';

  return (
    <div className="phm-detail-view" data-testid="phm-full-ultrasound-detail">
      <ClinicReportHeaderBar
        clinicInfo={clinicInfo}
        patient={patient}
        reportTitle={report.reportTitle || report.examinationType || 'Ultrasound Examination Report'}
        reportRef={report.reportNumber}
        status={report.reportStatus || report.status}
        date={report.examinationDate || report.finalizedAt || report.createdAt}
      />

      <div className="phm-detail-meta-grid">
        <div><span>Examination Type:</span> <strong>{report.examinationType || '—'}</strong></div>
        <div><span>Case / Report Ref:</span> <code>{report.reportNumber || '—'}</code></div>
        <div><span>Specialist / Radiologist:</span> <strong>Dr. {doctorName}</strong></div>
        <div><span>Report Date:</span> <strong>{fmtDateTime(report.examinationDate || report.createdAt)}</strong></div>
        <div><span>Approval / Sign-off:</span> <strong>{report.reportStatus || report.status}{report.finalizedAt ? ` (${fmtDateTime(report.finalizedAt)})` : ''}</strong></div>
        <div><span>Branch:</span> <strong>{report.branch || 'Main Clinic'}</strong></div>
      </div>

      {report.clinicalIndication && (
        <div className="phm-report-prose-box">
          <div className="phm-report-prose-box__label">Clinical Indications / History</div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{report.clinicalIndication}</div>
        </div>
      )}

      {report.technique && (
        <div className="phm-report-prose-box">
          <div className="phm-report-prose-box__label">Technique / Modality Protocol</div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{report.technique}</div>
        </div>
      )}

      {report.comparison && (
        <div className="phm-report-prose-box">
          <div className="phm-report-prose-box__label">Comparison</div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{report.comparison}</div>
        </div>
      )}

      {safeHtml ? (
        <div className="phm-report-prose-box">
          <div className="phm-report-prose-box__label">Full Ultrasound Report Content</div>
          <div
            className="phm-rich-html-body"
            dangerouslySetInnerHTML={{ __html: safeHtml }}
          />
        </div>
      ) : (
        <>
          {Array.isArray(report.structuredFindings) && report.structuredFindings.length > 0 && (
            <div className="phm-report-prose-box">
              <div className="phm-report-prose-box__label">Structured Anatomical Findings</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                {report.structuredFindings.map((sec, idx) => (
                  <div key={sec.key || idx}>
                    <strong>{sec.title || sec.label}:</strong>{' '}
                    <span style={{ whiteSpace: 'pre-wrap' }}>{sec.value || sec.text || '—'}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(report.measurements) && report.measurements.length > 0 && (
            <GlassCard style={{ padding: '0.75rem 0.9rem' }}>
              <div className="phm-report-prose-box__label" style={{ marginBottom: '0.45rem' }}>Measurements</div>
              <GlassTable
                columns={[
                  { key: 'label', header: 'Structure / Parameter', render: (m) => <strong>{m.label}</strong> },
                  { key: 'value', header: 'Measurement', render: (m) => `${m.value ?? '—'} ${m.unit || ''}`.trim() },
                ]}
                rows={report.measurements}
                rowKey="key"
              />
            </GlassCard>
          )}

          {report.findings && (
            <div className="phm-report-prose-box">
              <div className="phm-report-prose-box__label">Anatomical &amp; Clinical Findings</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{report.findings}</div>
            </div>
          )}
        </>
      )}

      {report.impression && (
        <div className="phm-report-prose-box phm-report-prose-box--accent">
          <div className="phm-report-prose-box__label">Impression / Conclusion</div>
          <div style={{ whiteSpace: 'pre-wrap', fontWeight: 600 }}>{report.impression}</div>
        </div>
      )}

      {report.recommendations && (
        <div className="phm-report-prose-box phm-report-prose-box--emerald">
          <div className="phm-report-prose-box__label">Recommendations</div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{report.recommendations}</div>
        </div>
      )}
    </div>
  );
}

/**
 * Complete Prescription Preview
 */
export function FullPrescriptionDetailView({ prescription, patient, clinicInfo }) {
  if (!prescription) return null;
  const doctorName =
    prescription.doctorId?.displayName ||
    prescription.prescribingDoctorName ||
    prescription.doctorId?.username ||
    'OPD Doctor';

  return (
    <div className="phm-detail-view" data-testid="phm-full-prescription-detail">
      <ClinicReportHeaderBar
        clinicInfo={clinicInfo}
        patient={patient}
        reportTitle="Medical Prescription Record"
        reportRef={prescription.prescriptionNumber}
        status={prescription.dispenseStatus || prescription.prescriptionStatus}
        date={prescription.issuedAt || prescription.createdAt}
      />

      <div className="phm-detail-meta-grid">
        <div><span>Prescribing Doctor:</span> <strong>Dr. {doctorName}</strong></div>
        <div><span>Visit #:</span> <code>{prescription.visitNumber || '—'}</code></div>
        <div><span>Date &amp; Time:</span> <strong>{fmtDateTime(prescription.issuedAt || prescription.createdAt)}</strong></div>
        <div><span>Channel / Method:</span> <strong>{prescription.prescriptionMethod || 'CLINIC_PHARMACY'}</strong></div>
        <div><span>Payment Status:</span> <strong>{prescription.paymentStatus || '—'}</strong></div>
        <div><span>Dispense Status:</span> <strong>{prescription.dispenseStatus || '—'}</strong></div>
        {prescription.dispensedBy && (
          <div><span>Dispensed By:</span> <strong>{prescription.dispensedBy.displayName || prescription.dispensedBy.username}</strong></div>
        )}
        {prescription.dispensedAt && (
          <div><span>Dispensed At:</span> <strong>{fmtDateTime(prescription.dispensedAt)}</strong></div>
        )}
      </div>

      {prescription.clinicalNotes && (
        <div className="phm-report-prose-box">
          <div className="phm-report-prose-box__label">Diagnosis / Clinical Indication &amp; Notes</div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{prescription.clinicalNotes}</div>
        </div>
      )}

      <GlassTable
        columns={[
          {
            key: 'medicineName',
            header: 'Medication',
            render: (it) => (
              <div>
                <strong>{it.medicineName}</strong>
                {it.strength ? <span style={{ color: 'var(--text-muted)' }}> {it.strength}</span> : null}
              </div>
            ),
          },
          { key: 'dosage', header: 'Dosage', render: (it) => it.dosage || '—' },
          { key: 'frequency', header: 'Frequency', render: (it) => it.frequency || '—' },
          { key: 'route', header: 'Route', render: (it) => it.route || 'ORAL' },
          { key: 'durationDays', header: 'Duration', render: (it) => it.durationDays ? `${it.durationDays} day(s)` : '—' },
          { key: 'quantity', header: 'Qty', render: (it) => <strong>{it.quantity ?? '—'}</strong> },
          { key: 'dispensed', header: 'Dispensed', render: (it) => `${it.dispensedQuantity || 0} / ${it.quantity || 0}` },
          { key: 'instructions', header: 'Instructions', render: (it) => it.instructions || it.unavailableNote || '—' },
        ]}
        rows={prescription.items || []}
        rowKey="_id"
        emptyMessage="No medications listed on this prescription."
      />
    </div>
  );
}

/**
 * Complete Single Clinic Admission & Bed Assignment Detail View
 */
export function FullAdmissionDetailView({ admission, patient, clinicInfo }) {
  if (!admission) return null;
  const cur = admission.currencySnapshot || clinicInfo?.currency || 'ETB';
  const doctorName = admission.admittingDoctorId?.displayName || admission.admittingDoctorId?.username || 'OPD Doctor';
  const dischargedByName = admission.dischargedBy?.displayName || admission.dischargedBy?.username || '—';

  return (
    <div className="phm-detail-view" data-testid="phm-full-admission-detail">
      <ClinicReportHeaderBar
        clinicInfo={clinicInfo}
        patient={patient}
        reportTitle="Clinic Admission & Bed Assignment Record"
        reportRef={admission.admissionNumber}
        status={`${admission.admissionStatus} · ${admission.paymentStatus}`}
        date={admission.admittedAt}
      />

      <div className="phm-detail-meta-grid">
        <div><span>Admission ID:</span> <code>{admission.admissionNumber}</code></div>
        <div><span>Room / Bed:</span> <strong>{admission.roomNumberSnapshot} ({admission.roomNameSnapshot || 'Ward'}) / Bed {admission.bedNumberSnapshot}</strong></div>
        <div><span>Admitted:</span> <strong>{fmtDateTime(admission.admittedAt)}</strong></div>
        <div><span>Expected Discharge:</span> <strong>{fmtDateTime(admission.expectedDischargeAt)}</strong></div>
        <div><span>Actual Discharge:</span> <strong>{admission.actualDischargeAt ? fmtDateTime(admission.actualDischargeAt) : 'Not discharged yet'}</strong></div>
        <div><span>Duration:</span> <strong>{admission.billableDays || 1} day(s)</strong></div>
        <div><span>Daily Bed Price:</span> <strong>{fmtMoney(admission.dailyRateSnapshot, cur)}</strong></div>
        <div><span>Total Bed Charge:</span> <strong>{fmtMoney(admission.totalAdmissionFee, cur)}</strong></div>
        <div><span>Amount Paid:</span> <strong style={{ color: '#34d399' }}>{fmtMoney(admission.amountPaid, cur)}</strong></div>
        <div>
          <span>Outstanding Balance:</span>{' '}
          <strong style={{ color: Number(admission.remainingBalance || 0) > 0 ? '#fbbf24' : '#34d399' }}>
            {fmtMoney(admission.remainingBalance, cur)}
          </strong>
        </div>
        <div><span>Admitting Doctor:</span> <strong>Dr. {doctorName}</strong></div>
        <div><span>Discharged By:</span> <strong>{dischargedByName}</strong></div>
      </div>

      {admission.reasonForAdmission && (
        <div className="phm-report-prose-box">
          <div className="phm-report-prose-box__label">Reason for Admission &amp; Clinical Notes</div>
          <div><strong>Reason:</strong> {admission.reasonForAdmission}</div>
          {admission.admissionNotes && <div style={{ marginTop: '0.25rem', whiteSpace: 'pre-wrap' }}>{admission.admissionNotes}</div>}
        </div>
      )}

      {admission.dischargeNotes && (
        <div className="phm-report-prose-box phm-report-prose-box--emerald">
          <div className="phm-report-prose-box__label">Discharge Summary / Notes</div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{admission.dischargeNotes}</div>
        </div>
      )}

      {admission.adminOverrideDischarge?.overridden && (
        <GlassNotification
          type="warning"
          title="Admin Discharge Override Recorded"
          message={`Reason: ${admission.adminOverrideDischarge.reason}`}
        />
      )}

      <GlassCard style={{ padding: '0.8rem 0.95rem' }}>
        <div className="phm-section-header phm-section-header--cyan" style={{ marginBottom: '0.5rem' }}>
          <span>Stay Extension History ({admission.extensionHistory?.length || 0})</span>
        </div>
        <GlassTable
          columns={[
            { key: 'extendedAt', header: 'Extended On', render: (e) => fmtDateTime(e.extendedAt) },
            { key: 'addedDays', header: 'Added Days', render: (e) => `+${e.addedDays} day(s)` },
            { key: 'newExpectedDischargeAt', header: 'New Expected Discharge', render: (e) => fmtDateTime(e.newExpectedDischargeAt) },
            { key: 'fee', header: 'Total Fee Update', render: (e) => `${fmtMoney(e.previousTotalFee, cur)} → ${fmtMoney(e.newTotalFee, cur)}` },
            { key: 'reason', header: 'Reason', render: (e) => e.reason || '—' },
            { key: 'by', header: 'Extended By', render: (e) => e.extendedBy?.displayName || e.extendedBy?.username || '—' },
          ]}
          rows={admission.extensionHistory || []}
          emptyMessage="No stay extensions recorded for this admission."
        />
      </GlassCard>

      <GlassCard style={{ padding: '0.8rem 0.95rem' }}>
        <div className="phm-section-header phm-section-header--emerald" style={{ marginBottom: '0.5rem' }}>
          <span>Bed Admission Payments ({admission.payments?.length || 0})</span>
        </div>
        <GlassTable
          columns={[
            { key: 'receipt', header: 'Receipt / Payment #', render: (p) => <code>{p.receiptId?.receiptNumber || p.paymentNumber}</code> },
            { key: 'collectedAt', header: 'Paid Date', render: (p) => fmtDateTime(p.collectedAt) },
            { key: 'paymentMethod', header: 'Method' },
            { key: 'amount', header: 'Amount', render: (p) => <strong style={{ color: '#34d399' }}>{fmtMoney(p.amount, cur)}</strong> },
            { key: 'by', header: 'Cashier', render: (p) => p.collectedBy?.displayName || p.collectedBy?.username || '—' },
          ]}
          rows={admission.payments || []}
          rowKey="_id"
          emptyMessage="No bed admission payments recorded yet."
        />
      </GlassCard>
    </div>
  );
}

/**
 * Complete OPD Consultation Detail View
 */
export function FullConsultationDetailView({ entry, patient, clinicInfo, onOpenLab, onOpenUltrasound, onOpenPrescription }) {
  if (!entry) return null;
  const c = entry.consultation;
  const v = entry.visit;
  const doctorName =
    c?.doctorId?.displayName ||
    v?.assignedDoctorId?.displayName ||
    c?.doctorId?.username ||
    'OPD Doctor';

  return (
    <div className="phm-detail-view" data-testid="phm-full-consultation-detail">
      <ClinicReportHeaderBar
        clinicInfo={clinicInfo}
        patient={patient}
        reportTitle="OPD Clinical Consultation Record"
        reportRef={v?.visitNumber}
        status={c?.clinicalStatus || v?.status}
        date={c?.finalizedAt || c?.createdAt || v?.createdAt}
      />

      <div className="phm-detail-meta-grid">
        <div><span>OPD Doctor:</span> <strong>Dr. {doctorName}</strong></div>
        <div><span>Visit #:</span> <code>{v?.visitNumber || '—'}</code></div>
        <div><span>Consultation Date:</span> <strong>{fmtDateTime(c?.createdAt || v?.createdAt)}</strong></div>
        <div><span>Status:</span> <strong>{c?.clinicalStatus || v?.status || '—'}</strong></div>
      </div>

      {entry.vitals?.length > 0 && (
        <GlassCard style={{ padding: '0.8rem 0.95rem' }}>
          <div className="phm-section-header phm-section-header--cyan" style={{ marginBottom: '0.45rem' }}>
            <span>Vital Signs ({entry.vitals.length})</span>
          </div>
          <VitalSignsTable vitals={entry.vitals} />
        </GlassCard>
      )}

      {c && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          {c.chiefComplaint && (
            <div className="phm-report-prose-box">
              <div className="phm-report-prose-box__label">Chief Complaint</div>
              <div>{c.chiefComplaint}</div>
            </div>
          )}
          {c.historyOfPresentIllness && (
            <div className="phm-report-prose-box">
              <div className="phm-report-prose-box__label">History of Present Illness</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{c.historyOfPresentIllness}</div>
            </div>
          )}
          {c.relevantMedicalHistory && (
            <div className="phm-report-prose-box">
              <div className="phm-report-prose-box__label">Relevant Medical History</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{c.relevantMedicalHistory}</div>
            </div>
          )}
          {c.physicalExamination && (
            <div className="phm-report-prose-box">
              <div className="phm-report-prose-box__label">Physical Examination</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{c.physicalExamination}</div>
            </div>
          )}
          {c.clinicalFindings && (
            <div className="phm-report-prose-box">
              <div className="phm-report-prose-box__label">Clinical Findings</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{c.clinicalFindings}</div>
            </div>
          )}
          {c.assessment && (
            <div className="phm-report-prose-box phm-report-prose-box--accent">
              <div className="phm-report-prose-box__label">Assessment</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{c.assessment}</div>
            </div>
          )}
          {c.treatmentPlan && (
            <div className="phm-report-prose-box phm-report-prose-box--emerald">
              <div className="phm-report-prose-box__label">Treatment Plan</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{c.treatmentPlan}</div>
            </div>
          )}
          {c.followUpInstructions && (
            <div className="phm-report-prose-box">
              <div className="phm-report-prose-box__label">Follow-up Recommendations</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{c.followUpInstructions}</div>
            </div>
          )}
        </div>
      )}

      {entry.diagnoses?.length > 0 && (
        <GlassCard style={{ padding: '0.75rem 0.9rem' }}>
          <div className="phm-section-header phm-section-header--rose" style={{ marginBottom: '0.45rem' }}>
            <span>Diagnoses ({entry.diagnoses.length})</span>
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {entry.diagnoses.map((d) => (
              <span key={d._id} className="glass-sidebar__badge">
                <strong>{d.diagnosisType}:</strong> {d.description || d.diagnosisName} {d.icd10Code ? `(${d.icd10Code})` : ''}
              </span>
            ))}
          </div>
        </GlassCard>
      )}

      {entry.labRequests?.length > 0 && (
        <GlassCard style={{ padding: '0.75rem 0.9rem' }}>
          <div className="phm-section-header phm-section-header--emerald" style={{ marginBottom: '0.45rem' }}>
            <span>Linked Investigations ({entry.labRequests.length})</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {entry.labRequests.map((lr) => (
              <div key={lr._id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.8rem' }}>
                  <code>{lr.requestNumber}</code> · {(lr.items || []).map((i) => i.testNameSnapshotEn).join(', ')} ({lr.workflowStatus})
                </span>
                {onOpenLab && (
                  <GlassButton size="sm" variant="secondary" leftIcon={<Eye size={12} />} onClick={() => onOpenLab(lr)}>
                    View Full Report
                  </GlassButton>
                )}
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {entry.ultrasoundReports?.length > 0 && (
        <GlassCard style={{ padding: '0.75rem 0.9rem' }}>
          <div className="phm-section-header phm-section-header--cyan" style={{ marginBottom: '0.45rem' }}>
            <span>Linked Ultrasound Reports ({entry.ultrasoundReports.length})</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {entry.ultrasoundReports.map((us) => (
              <div key={us._id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.8rem' }}>
                  <code>{us.reportNumber}</code> · <strong>{us.reportTitle || us.examinationType}</strong> ({us.reportStatus})
                </span>
                {onOpenUltrasound && (
                  <GlassButton size="sm" variant="secondary" leftIcon={<Eye size={12} />} onClick={() => onOpenUltrasound(us)}>
                    View Full Report
                  </GlassButton>
                )}
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {entry.prescriptions?.length > 0 && (
        <GlassCard style={{ padding: '0.75rem 0.9rem' }}>
          <div className="phm-section-header phm-section-header--amber" style={{ marginBottom: '0.45rem' }}>
            <span>Linked Prescriptions ({entry.prescriptions.length})</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {entry.prescriptions.map((rx) => (
              <div key={rx._id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.8rem' }}>
                  <code>{rx.prescriptionNumber}</code> · {(rx.items || []).map((i) => i.medicineName).join(', ')} ({rx.dispenseStatus})
                </span>
                {onOpenPrescription && (
                  <GlassButton size="sm" variant="secondary" leftIcon={<Eye size={12} />} onClick={() => onOpenPrescription(rx)}>
                    View Prescription
                  </GlassButton>
                )}
              </div>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  );
}

/**
 * Admissions & Bed Assignment Tab Content (each admission strictly separate)
 */
export function AdmissionsHistorySection({ admissions = [], currency = 'ETB', filterNeedle = '', onSelectAdmission }) {
  const filtered = useMemo(() => {
    if (!filterNeedle) return admissions;
    return admissions.filter((a) => {
      const hay = `${a.admissionNumber} ${a.roomNumberSnapshot} ${a.bedNumberSnapshot} ${a.admissionStatus} ${a.paymentStatus} ${a.reasonForAdmission || ''} ${a.dischargeNotes || ''}`.toLowerCase();
      return hay.includes(filterNeedle);
    });
  }, [admissions, filterNeedle]);

  if (!filtered.length) {
    return (
      <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', padding: '0.75rem 0' }}>
        {filterNeedle ? 'No admission records match your search.' : 'No clinic bed admissions recorded for this patient.'}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }} data-testid="phm-admissions-list">
      {filtered.map((adm) => {
        const cur = adm.currencySnapshot || currency;
        return (
          <GlassCard key={adm._id} style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <code>{adm.admissionNumber}</code>
                  <strong>Room {adm.roomNumberSnapshot} / Bed {adm.bedNumberSnapshot}</strong>
                  <span className="glass-sidebar__badge">{adm.admissionStatus}</span>
                  <span
                    className="glass-sidebar__badge"
                    style={{
                      color: adm.paymentStatus === 'PAID' ? '#34d399' : '#fbbf24',
                      background: adm.paymentStatus === 'PAID' ? 'rgba(16,185,129,0.16)' : 'rgba(245,158,11,0.16)',
                    }}
                  >
                    {adm.paymentStatus}
                  </span>
                </div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                  Admitted: {fmtDateTime(adm.admittedAt)} · Exp Out: {fmtDateTime(adm.expectedDischargeAt)}
                  {adm.actualDischargeAt ? ` · Discharged: ${fmtDateTime(adm.actualDischargeAt)}` : ''}
                </div>
              </div>
              <GlassButton size="sm" variant="secondary" leftIcon={<Eye size={13} />} onClick={() => onSelectAdmission(adm)}>
                View Full Details
              </GlassButton>
            </div>

            <div className="phm-detail-meta-grid" style={{ fontSize: '0.78rem' }}>
              <div><span>Duration:</span> <strong>{adm.billableDays || 1} day(s)</strong></div>
              <div><span>Daily Rate:</span> <strong>{fmtMoney(adm.dailyRateSnapshot, cur)}</strong></div>
              <div><span>Total Charge:</span> <strong>{fmtMoney(adm.totalAdmissionFee, cur)}</strong></div>
              <div><span>Paid:</span> <strong style={{ color: '#34d399' }}>{fmtMoney(adm.amountPaid, cur)}</strong></div>
              <div>
                <span>Balance:</span>{' '}
                <strong style={{ color: Number(adm.remainingBalance || 0) > 0 ? '#fbbf24' : '#34d399' }}>
                  {fmtMoney(adm.remainingBalance, cur)}
                </strong>
              </div>
              <div><span>Admitting Dr:</span> <strong>Dr. {adm.admittingDoctorId?.displayName || adm.admittingDoctorId?.username || 'OPD'}</strong></div>
            </div>

            {adm.extensionHistory?.length > 0 && (
              <div style={{ fontSize: '0.76rem', color: '#67e8f9' }}>
                <strong>Stay Extensions ({adm.extensionHistory.length}):</strong>{' '}
                {adm.extensionHistory.map((ex) => `+${ex.addedDays}d (${ex.reason || 'Extended'})`).join(' · ')}
              </div>
            )}
            {adm.dischargeNotes && (
              <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)' }}>
                <strong>Discharge Info:</strong> {adm.dischargeNotes}
              </div>
            )}
          </GlassCard>
        );
      })}
    </div>
  );
}

/**
 * Filterable Unified Chronological Clinical History Timeline (Newest First)
 */
export function UnifiedClinicalTimelinePanel({
  timeline = [],
  globalSearch = '',
  onSelectRecord,
}) {
  const [recordTypeFilter, setRecordTypeFilter] = useState('ALL');
  const [providerFilter, setProviderFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const providers = useMemo(() => {
    const set = new Set(timeline.map((t) => t.providerName).filter(Boolean));
    return ['ALL', ...[...set].sort((a, b) => a.localeCompare(b))];
  }, [timeline]);

  const statuses = useMemo(() => {
    const set = new Set(timeline.map((t) => t.status).filter(Boolean));
    return ['ALL', ...[...set].sort((a, b) => a.localeCompare(b))];
  }, [timeline]);

  const filtered = useMemo(() => {
    const needle = String(globalSearch || '').trim().toLowerCase();
    return timeline.filter((item) => {
      if (recordTypeFilter !== 'ALL' && item.category !== recordTypeFilter) return false;
      if (providerFilter !== 'ALL' && item.providerName !== providerFilter) return false;
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (fromDate) {
        const d = item.timestamp ? new Date(item.timestamp).toISOString().slice(0, 10) : '';
        if (!d || d < fromDate) return false;
      }
      if (toDate) {
        const d = item.timestamp ? new Date(item.timestamp).toISOString().slice(0, 10) : '';
        if (!d || d > toDate) return false;
      }
      if (needle) {
        const hay = `${item.title} ${item.previewText} ${item.recordType} ${item.providerName} ${item.status} ${item.visitNumber}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [timeline, recordTypeFilter, providerFilter, statusFilter, fromDate, toDate, globalSearch]);

  const hasFilters =
    recordTypeFilter !== 'ALL' || providerFilter !== 'ALL' || statusFilter !== 'ALL' || Boolean(fromDate) || Boolean(toDate);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }} data-testid="phm-unified-timeline">
      <div className="phm-timeline-filters">
        <select
          aria-label="Filter timeline by record type"
          value={recordTypeFilter}
          onChange={(e) => setRecordTypeFilter(e.target.value)}
          className="phm-filter-control"
        >
          <option value="ALL">All Record Types</option>
          <option value="CONSULTATION">OPD Consultations</option>
          <option value="VITALS">Vital Signs</option>
          <option value="LAB_REPORT">Laboratory Reports</option>
          <option value="ULTRASOUND">Ultrasound Reports</option>
          <option value="CT">CT Reports</option>
          <option value="MRI">MRI Reports</option>
          <option value="RADIOLOGY">Radiology Reports</option>
          <option value="PRESCRIPTION">Prescriptions</option>
          <option value="ADMISSION">Bed Admissions</option>
          <option value="DISCHARGE">Discharge Records</option>
        </select>
        <select
          aria-label="Filter timeline by provider"
          value={providerFilter}
          onChange={(e) => setProviderFilter(e.target.value)}
          className="phm-filter-control"
        >
          {providers.map((p) => (
            <option key={p} value={p}>{p === 'ALL' ? 'All Providers' : p}</option>
          ))}
        </select>
        <select
          aria-label="Filter timeline by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="phm-filter-control"
        >
          {statuses.map((st) => (
            <option key={st} value={st}>{st === 'ALL' ? 'All Statuses' : st}</option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Timeline from date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="phm-filter-control"
          title="From Date"
        />
        <input
          type="date"
          aria-label="Timeline to date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="phm-filter-control"
          title="To Date"
        />
        {hasFilters && (
          <GlassButton
            size="sm"
            variant="ghost"
            leftIcon={<RotateCcw size={12} />}
            onClick={() => {
              setRecordTypeFilter('ALL');
              setProviderFilter('ALL');
              setStatusFilter('ALL');
              setFromDate('');
              setToDate('');
            }}
          >
            Reset
          </GlassButton>
        )}
      </div>

      {filtered.length === 0 ? (
        <div style={{ fontSize: '0.83rem', color: 'var(--text-muted)', padding: '0.6rem 0' }}>
          No clinical history records match the active filters.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          {filtered.map((item) => {
            const badge = recordTypeBadgeMeta(item.category);
            return (
              <div key={item.id} className="phm-timeline-row" data-testid={`phm-tl-item-${item.category}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span className="glass-sidebar__badge" style={{ background: badge.bg, color: badge.color, fontSize: '0.68rem', fontWeight: 700 }}>
                        {badge.label}
                      </span>
                      <strong style={{ fontSize: '0.86rem' }}>{item.title}</strong>
                      <span className="glass-sidebar__badge" style={{ fontSize: '0.66rem' }}>{item.status}</span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.22rem' }}>
                      {item.previewText}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.2rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.22rem' }}>
                        <Clock size={11} /> {fmtDateTime(item.timestamp)}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.22rem' }}>
                        <User size={11} /> {item.providerName}
                      </span>
                      {item.visitNumber && <code>{item.visitNumber}</code>}
                    </div>
                  </div>
                  <GlassButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    leftIcon={<Eye size={13} />}
                    onClick={() => onSelectRecord(item)}
                  >
                    View Full Details
                  </GlassButton>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Nested Detail Header Bar (returns cleanly to previous scroll position)
 */
export function NestedDetailBackBar({ title, onBack }) {
  return (
    <div className="phm-nested-back-bar" data-testid="phm-nested-back-bar">
      <GlassButton type="button" size="sm" variant="secondary" leftIcon={<ArrowLeft size={14} />} onClick={onBack}>
        Back to History
      </GlassButton>
      <strong style={{ fontSize: '0.88rem', color: '#e2e8f0' }}>{title}</strong>
    </div>
  );
}
