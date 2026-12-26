import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import { seedDefaultUltrasoundTemplates } from '../src/seeds/ultrasoundTemplateSeed.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import UltrasoundTemplate from '../src/models/UltrasoundTemplate.js';
import UltrasoundReport from '../src/models/UltrasoundReport.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import AuditLog from '../src/models/AuditLog.js';
import Counter from '../src/models/Counter.js';

let replSet;
const INIT_PWD = ['123', '456'].join('');

const loginAs = async (username, newPassword) => {
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ username, password: INIT_PWD });
  const tempToken = loginRes.body.data.accessToken;
  const changeRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${tempToken}`)
    .send({ currentPassword: INIT_PWD, newPassword });
  return changeRes.body.data.accessToken;
};

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDatabase(replSet.getUri());
}, 120000);

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) await replSet.stop();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Patient.deleteMany({}),
    PatientVisit.deleteMany({}),
    UltrasoundTemplate.deleteMany({}),
    UltrasoundReport.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    AuditLog.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultUltrasoundTemplates();
});

describe('Three-Mode Ultrasound Reporting (ETU Option A, Word Option B, Structured Option C)', () => {
  it('returns all 22 ETU standard ultrasound templates via /opd/ultrasound/types', async () => {
    const docToken = await loginAs('OPD doctor', 'DocPass2026');
    const res = await request(app)
      .get('/api/v1/opd/ultrasound/types')
      .set('Authorization', `Bearer ${docToken}`);

    expect(res.status).toBe(200);
    const std = res.body.data.standardTemplates || [];
    expect(std.length).toBe(22);
    const keys = std.map((t) => t.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        'abdominal_us',
        'abdominopelvic_us_female',
        'abdominopelvic_us_male',
        'pelvic_us_female',
        'pelvic_us_male',
        'obstetric_us',
        'obstetric_bpp_us',
        'early_pregnancy_us',
        'scrotal_us',
        'breast_us',
        'neck_thyroid_us',
        'chest_us',
        'knee_us',
        'transfontanel_us',
        'carotid_doppler_us',
        'renal_doppler_us',
        'lower_limb_venous_doppler',
        'lower_limb_arterial_doppler',
        'lower_limb_venous_arterial_doppler',
        'upper_limb_venous_doppler',
        'upper_limb_arterial_doppler',
        'upper_limb_venous_arterial_doppler',
      ])
    );
  });

  it('persists Option A draft, switches to Option B on the same report without duplicates, sanitizes unsafe Word HTML, finalizes, and generates A4 PDF', async () => {
    const recToken = await loginAs('Reception', 'RecPass2026');
    const docToken = await loginAs('OPD doctor', 'DocPass2026');

    const reg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Selamawit Bekele',
        sex: 'FEMALE',
        ageYears: 34,
        phone: '0911223344',
        address: 'Bole, Addis Ababa',
      });
    const patientId = reg.body.data.patient._id;
    const visitId = reg.body.data.visit._id;

    // 1. Create Option A (Standard ETU Template) draft
    const draftA = await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        patientId,
        visitId,
        reportMode: 'STANDARD_TEMPLATE',
        standardTemplateKey: 'abdominal_us',
        standardTemplateCategory: 'Abdominal & Pelvic',
        templateNameSnapshot: 'Abdominal Ultrasound',
        reportTitle: 'ABDOMINAL ULTRASOUND',
        examinationType: 'Abdominal Ultrasound',
        clinicalIndication: 'RUQ abdominal pain',
        technique: '3.5–5.0 MHz curved-array transducer',
        comparison: 'Prior scan 2025-11-10',
        findings: 'LIVER:\nNormal size and uniform echogenicity.\n\nGALLBLADDER:\nThin-walled without calculus.',
        impression: 'Normal Abdominal Ultrasound study.',
        recommendations: 'Clinical correlation.',
        clinicianReviewedTemplate: true,
        reportStatus: 'DRAFT',
      });
    expect(draftA.status).toBe(201);
    const reportId = draftA.body.data.report._id;
    expect(draftA.body.data.report.reportMode).toBe('STANDARD_TEMPLATE');
    expect(draftA.body.data.report.comparison).toBe('Prior scan 2025-11-10');

    // 2. Switch same report ID to Option B (Word Editor) with pasted HTML containing unsafe script & event handler
    const dirtyWordHtml = `
      <!--[if gte mso 9]><xml><w:WordDocument></w:WordDocument></xml><![endif]-->
      <h2>ABDOMINAL ULTRASOUND REPORT</h2>
      <p><strong>FINDINGS:</strong> Liver measures 13.4 cm, homogeneous parenchyma.</p>
      <ul><li>Gallbladder wall thin, no calculi.</li><li>Kidneys normal bilaterally.</li></ul>
      <script>alert('xss')</script>
      <img src="javascript:alert(1)" onerror="alert(2)" />
      <p onclick="evil()"><strong>IMPRESSION:</strong> Unremarkable study.</p>
    `;

    const updatedB = await request(app)
      .patch(`/api/v1/opd/ultrasound/${reportId}`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        reportMode: 'WORD_EDITOR',
        richReportHtml: dirtyWordHtml,
        reportStatus: 'FINALIZED',
      });

    expect(updatedB.status).toBe(200);
    expect(updatedB.body.data.report._id).toBe(reportId);
    expect(updatedB.body.data.report.reportMode).toBe('WORD_EDITOR');
    expect(updatedB.body.data.report.reportStatus).toBe('FINALIZED');

    const savedHtml = updatedB.body.data.report.richReportHtml;
    expect(savedHtml).toContain('<h2>ABDOMINAL ULTRASOUND REPORT</h2>');
    expect(savedHtml).toContain('Liver measures 13.4 cm');
    expect(savedHtml).not.toContain('<script');
    expect(savedHtml).not.toContain('onerror');
    expect(savedHtml).not.toContain('onclick');
    expect(savedHtml).not.toContain('javascript:');

    // Strictly 1 report record exists (zero duplicate creation when switching modes)
    const count = await UltrasoundReport.countDocuments({ patientId, visitId });
    expect(count).toBe(1);

    // 3. Generate A4 PDF for finalized Word-style report
    const pdfRes = await request(app)
      .get(`/api/v1/opd/ultrasound/${reportId}/pdf`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('finalizes Option A standard template report, generates A4 PDF, and preserves comparison & mode in amendment history', async () => {
    const recToken = await loginAs('Reception', 'RecPass2026');
    const docToken = await loginAs('OPD doctor', 'DocPass2026');

    const reg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Abebe Girma',
        sex: 'MALE',
        ageYears: 58,
        phone: '0911445566',
        address: 'Yeka, Addis Ababa',
      });
    const patientId = reg.body.data.patient._id;
    const visitId = reg.body.data.visit._id;

    const finalA = await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        patientId,
        visitId,
        reportMode: 'STANDARD_TEMPLATE',
        standardTemplateKey: 'carotid_doppler_us',
        standardTemplateCategory: 'Vascular & Doppler',
        templateNameSnapshot: 'Carotid Doppler Ultrasound',
        reportTitle: 'EXTRACRANIAL CAROTID ARTERY DOPPLER ULTRASOUND',
        examinationType: 'Carotid Doppler Ultrasound',
        clinicalIndication: 'Dizziness, TIA workup',
        technique: 'High-resolution gray-scale and Color/Spectral Doppler',
        comparison: 'None available.',
        findings: 'GRAY-SCALE & B-MODE MORPHOLOGY:\nNormal bilateral CCA and ICA without plaque.\n\nCOLOR & SPECTRAL FLOW ANALYSIS:\nNormal peak systolic velocities bilaterally.',
        impression: 'Normal Extracranial Carotid Doppler Ultrasound.',
        recommendations: 'Clinical correlation recommended.',
        clinicianReviewedTemplate: true,
        reportStatus: 'FINALIZED',
      });

    expect(finalA.status).toBe(201);
    const reportId = finalA.body.data.report._id;

    const pdfRes = await request(app)
      .get(`/api/v1/opd/ultrasound/${reportId}/pdf`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.body.subarray(0, 5).toString()).toBe('%PDF-');

    const amendRes = await request(app)
      .post(`/api/v1/opd/ultrasound/${reportId}/amend`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        reason: 'Clarify mild right bulb intimal thickening',
        comparison: 'Reviewed prior CTA from 2025',
        impression: 'Mild right carotid bulb intimal thickening without significant stenosis.',
      });
    expect(amendRes.status).toBe(200);
    expect(amendRes.body.data.report.amendmentHistory.length).toBe(1);
    expect(amendRes.body.data.report.amendmentHistory[0].previousComparison).toBe('None available.');
    expect(amendRes.body.data.report.amendmentHistory[0].previousReportMode).toBe('STANDARD_TEMPLATE');
  });
});
