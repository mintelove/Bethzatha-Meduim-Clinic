/**
 * Generates and opens a clean, professional A4 printable Paper Prescription
 * for Bethzatha Medium Clinic (clinic logo, patient info, doctor info, date,
 * written prescription details, and doctor signature area).
 * Does NOT create any pharmacy sale, payment, or inventory deduction.
 */
export function printPaperPrescription({
  prescriptionNumber = '',
  patient = {},
  doctorName = 'OPD Doctor',
  dateLabel = new Date().toLocaleDateString(),
  manualText = '',
  clinicalNotes = '',
  clinicName = 'Bethzatha Medium Clinic',
} = {}) {
  const esc = (val) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const logoUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/assets/logo/official-clinic-logo.png`
      : '/assets/logo/official-clinic-logo.png';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Prescription ${esc(prescriptionNumber || '')}</title>
  <style>
    @page { size: A4 portrait; margin: 16mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
      color: #0f172a;
      background: #ffffff;
    }
    .sheet {
      max-width: 180mm;
      margin: 0 auto;
      padding: 12mm;
      border: 1.5px solid #cbd5e1;
      border-radius: 6px;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 2.5px solid #0f766e;
      padding-bottom: 12px;
      margin-bottom: 16px;
      gap: 14px;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand img { width: 58px; height: 58px; object-fit: contain; }
    .brand h1 { margin: 0; font-size: 20px; color: #0f172a; letter-spacing: 0.3px; }
    .brand p { margin: 2px 0 0; font-size: 11px; color: #475569; text-transform: uppercase; letter-spacing: 0.8px; }
    .doc-tag {
      text-align: right;
      font-size: 11px;
      color: #475569;
    }
    .doc-tag strong { display: block; font-size: 13px; color: #0f766e; margin-bottom: 2px; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 18px;
      padding: 12px 14px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      font-size: 12.5px;
      margin-bottom: 18px;
    }
    .meta-grid .label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; letter-spacing: 0.5px; }
    .meta-grid .val { font-weight: 700; color: #0f172a; margin-top: 2px; }
    .rx-symbol { font-size: 26px; font-weight: 800; color: #0f766e; margin: 4px 0 8px; }
    .rx-body {
      min-height: 120mm;
      padding: 14px 16px;
      border: 1px solid #cbd5e1;
      border-left: 4px solid #0f766e;
      border-radius: 6px;
      white-space: pre-wrap;
      line-height: 1.85;
      font-size: 13.5px;
      background: #ffffff;
    }
    .notes {
      margin-top: 12px;
      padding: 10px 12px;
      background: #f8fafc;
      border-radius: 6px;
      font-size: 12px;
      color: #334155;
      border: 1px dashed #cbd5e1;
    }
    .footer {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-top: 26px;
      padding-top: 14px;
      border-top: 1px solid #e2e8f0;
      font-size: 11.5px;
      color: #475569;
    }
    .sig-box { width: 220px; text-align: center; }
    .sig-line { border-bottom: 1.5px solid #0f172a; height: 34px; margin-bottom: 6px; }
    .disclaimer { font-size: 10px; color: #64748b; margin-top: 12px; text-align: center; }
    @media print {
      .sheet { border: none; padding: 0; }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="brand">
        <img src="${esc(logoUrl)}" alt="${esc(clinicName)}" />
        <div>
          <h1>${esc(clinicName)}</h1>
          <p>Medical Prescription &bull; External Pharmacy Copy</p>
        </div>
      </div>
      <div class="doc-tag">
        <strong>PAPER PRESCRIPTION</strong>
        ${prescriptionNumber ? `Ref: ${esc(prescriptionNumber)}<br/>` : ''}
        Date: ${esc(dateLabel)}
      </div>
    </div>

    <div class="meta-grid">
      <div>
        <div class="label">Patient Name</div>
        <div class="val">${esc(patient.fullName || '—')}</div>
      </div>
      <div>
        <div class="label">Patient ID</div>
        <div class="val">${esc(patient.patientCode || '—')}</div>
      </div>
      <div>
        <div class="label">Age / Sex</div>
        <div class="val">${patient.ageYears != null ? `${esc(patient.ageYears)} yrs` : '—'} &bull; ${esc(patient.sex || '—')}</div>
      </div>
      <div>
        <div class="label">Prescribing Doctor</div>
        <div class="val">${esc(doctorName)}</div>
      </div>
    </div>

    <div class="rx-symbol">&#8478;</div>
    <div class="rx-body">${esc(manualText || '')}</div>

    ${clinicalNotes ? `<div class="notes"><strong>Additional Instructions / Clinical Notes:</strong> ${esc(clinicalNotes)}</div>` : ''}

    <div class="footer">
      <div>
        <div><strong>Date Issued:</strong> ${esc(dateLabel)}</div>
        <div><strong>Clinic:</strong> ${esc(clinicName)}</div>
      </div>
      <div class="sig-box">
        <div class="sig-line"></div>
        <div><strong>${esc(doctorName)}</strong></div>
        <div>Prescribing Physician Signature &amp; Stamp</div>
      </div>
    </div>

    <div class="disclaimer">
      Issued as a patient paper prescription for external pharmacy fulfillment. No clinic pharmacy sale or inventory deduction was recorded.
    </div>
  </div>
  <script>
    window.addEventListener('load', function () {
      setTimeout(function () { window.print(); }, 250);
    });
  </script>
</body>
</html>`;

  const win = typeof window !== 'undefined' ? window.open('', '_blank', 'width=860,height=980') : null;
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  }
  return html;
}
