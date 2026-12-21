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
    AuditLog.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultUltrasoundTemplates();
});

describe('Ultrasound Report Templates, Validation, RBAC & Finalized Report Preservation', () => {
  it('seeds all 9 default ultrasound templates without pre-filled clinical findings and enforces role permissions', async () => {
    const adminToken = await loginAs('Admin', 'AdmPass2026');
    const docToken = await loginAs('OPD doctor', 'DocPass2026');
    const recToken = await loginAs('Reception', 'RecPass2026');
    const labToken = await loginAs('Laboratory', 'LabPass2026');

    const opdTpls = await request(app)
      .get('/api/v1/opd/ultrasound/templates')
      .set('Authorization', `Bearer ${docToken}`);
    expect(opdTpls.status).toBe(200);
    expect(opdTpls.body.data.templates.length).toBe(9);

    const examTypes = opdTpls.body.data.templates.map((t) => t.examinationType);
    expect(examTypes).toEqual(
      expect.arrayContaining([
        'Abdominal Ultrasound',
        'Pelvic Ultrasound',
        'Obstetric Ultrasound',
        'Renal Ultrasound',
        'Thyroid Ultrasound',
        'Breast Ultrasound',
        'Prostate Ultrasound',
        'Soft Tissue Ultrasound',
        'Other / Custom Examination',
      ])
    );

    // Every section placeholder uses "Enter finding..." guide rather than pre-filled "Normal" values
    for (const tpl of opdTpls.body.data.templates) {
      for (const sec of tpl.sections) {
        expect(sec.placeholder.toLowerCase()).toContain('enter finding');
      }
      for (const m of tpl.measurements) {
        expect(m.placeholder.toLowerCase()).toContain('enter measurement');
      }
    }

    // RBAC checks
    const recDenied = await request(app)
      .get('/api/v1/opd/ultrasound/templates')
      .set('Authorization', `Bearer ${recToken}`);
    expect(recDenied.status).toBe(403);

    const labDenied = await request(app)
      .get('/api/v1/opd/ultrasound/templates')
      .set('Authorization', `Bearer ${labToken}`);
    expect(labDenied.status).toBe(403);

    const docAdminCreateDenied = await request(app)
      .post('/api/v1/admin/ultrasound-templates')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        name: 'Unauthorized Template',
        examinationType: 'Doppler Ultrasound',
        reportTitle: 'DOPPLER REPORT',
        sections: [{ key: 'flow', title: 'Flow', required: true }],
      });
    expect(docAdminCreateDenied.status).toBe(403);

    const adminCreate = await request(app)
      .post('/api/v1/admin/ultrasound-templates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Carotid Doppler Ultrasound Template',
        examinationType: 'Carotid Doppler Ultrasound',
        reportTitle: 'CAROTID DOPPLER ULTRASOUND REPORT',
        sections: [
          { key: 'right_cca', title: 'Right Carotid System', placeholder: 'Enter finding — plaque, stenosis', required: true },
          { key: 'left_cca', title: 'Left Carotid System', placeholder: 'Enter finding — plaque, stenosis', required: true },
        ],
        measurements: [
          { key: 'rt_ica_psv', label: 'Right ICA PSV', unit: 'cm/s', referenceNote: 'Ref: < 125 cm/s', required: false },
        ],
      });
    expect(adminCreate.status).toBe(201);
    expect(adminCreate.body.data.template.examinationType).toBe('Carotid Doppler Ultrasound');

    // Synced exam type is returned to OPD
    const typesRes = await request(app)
      .get('/api/v1/opd/ultrasound/types')
      .set('Authorization', `Bearer ${docToken}`);
    expect(typesRes.status).toBe(200);
    expect(typesRes.body.data.types).toContain('Carotid Doppler Ultrasound');
  });

  it('validates required template sections and placeholders on finalize, saves/resumes drafts, generates PDF, and preserves finalized reports when Admin updates templates', async () => {
    const adminToken = await loginAs('Admin', 'AdmPass2026');
    const recToken = await loginAs('Reception', 'RecPass2026');
    const docToken = await loginAs('OPD doctor', 'DocPass2026');

    const reg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Meron Tadesse',
        sex: 'FEMALE',
        ageYears: 31,
        phone: '0911998877',
        address: 'Kirkos, Addis Ababa',
      });
    const patientId = reg.body.data.patient._id;
    const visitId = reg.body.data.visit._id;

    const tplsRes = await request(app)
      .get('/api/v1/opd/ultrasound/templates')
      .set('Authorization', `Bearer ${docToken}`);
    const abdominal = tplsRes.body.data.templates.find((t) => t.examinationType === 'Abdominal Ultrasound');

    // Finalizing with an untouched placeholder value fails validation (400)
    const untouchedPlaceholderSections = abdominal.sections.map((s) => ({
      key: s.key,
      title: s.title,
      value: s.placeholder,
      placeholder: s.placeholder,
      required: s.required,
      accentColor: s.accentColor,
    }));
    const placeholderFail = await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        patientId,
        visitId,
        templateId: abdominal._id,
        templateNameSnapshot: abdominal.name,
        examinationType: abdominal.examinationType,
        structuredFindings: untouchedPlaceholderSections,
        impression: 'Normal abdominal study.',
        reportStatus: 'FINALIZED',
      });
    expect(placeholderFail.status).toBe(400);

    // Finalizing with missing required section (Left Kidney blank) fails (400)
    const missingRequiredSections = abdominal.sections.map((s) => ({
      key: s.key,
      title: s.title,
      value: s.key === 'left_kidney' ? '' : `Observed ${s.title} verified finding.`,
      placeholder: s.placeholder,
      required: s.required,
      accentColor: s.accentColor,
    }));
    const requiredFail = await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        patientId,
        visitId,
        templateId: abdominal._id,
        templateNameSnapshot: abdominal.name,
        examinationType: abdominal.examinationType,
        structuredFindings: missingRequiredSections,
        impression: 'Incomplete.',
        reportStatus: 'FINALIZED',
      });
    expect(requiredFail.status).toBe(400);

    // Partial draft saves cleanly (201)
    const draftRes = await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        patientId,
        visitId,
        templateId: abdominal._id,
        templateNameSnapshot: abdominal.name,
        templateVersionSnapshot: abdominal.version,
        reportTitle: abdominal.reportTitle,
        examinationType: abdominal.examinationType,
        clinicalIndication: 'RUQ abdominal pain',
        technique: '3.5 MHz curvilinear probe',
        structuredFindings: missingRequiredSections,
        measurements: [
          { key: 'liver_span', label: 'Liver Midclavicular Span', value: '13.8', unit: 'cm', referenceNote: 'Ref: < 15.5 cm' },
        ],
        reportStatus: 'DRAFT',
      });
    expect(draftRes.status).toBe(201);
    const reportId = draftRes.body.data.report._id;
    expect(draftRes.body.data.report.reportStatus).toBe('DRAFT');

    // Finalize draft after completing all required sections
    const completeSections = abdominal.sections.map((s) => ({
      key: s.key,
      title: s.title,
      value: `Verified ${s.title}: unremarkable appearance.`,
      placeholder: s.placeholder,
      required: s.required,
      accentColor: s.accentColor,
    }));
    const finalRes = await request(app)
      .patch(`/api/v1/opd/ultrasound/${reportId}`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        structuredFindings: completeSections,
        impression: 'Unremarkable abdominal ultrasound findings.',
        recommendations: 'Correlate clinically.',
        reportStatus: 'FINALIZED',
      });
    expect(finalRes.status).toBe(200);
    expect(finalRes.body.data.report.reportStatus).toBe('FINALIZED');
    expect(finalRes.body.data.report.structuredFindings.length).toBe(abdominal.sections.length);

    // PDF generation succeeds cleanly
    const pdfRes = await request(app)
      .get(`/api/v1/opd/ultrasound/${reportId}/pdf`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.subarray(0, 5).toString()).toBe('%PDF-');

    // Admin renames and edits the template -> finalized patient report stays untouched
    const adminUpdate = await request(app)
      .patch(`/api/v1/admin/ultrasound-templates/${abdominal._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Abdominal Ultrasound v2 Renamed',
        sections: [
          { key: 'new_only', title: 'Updated Section Only', placeholder: 'Enter finding', required: true },
        ],
      });
    expect(adminUpdate.status).toBe(200);
    expect(adminUpdate.body.data.template.version).toBe(2);

    const savedReportAfter = await request(app)
      .get(`/api/v1/opd/ultrasound/${reportId}`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(savedReportAfter.status).toBe(200);
    expect(savedReportAfter.body.data.report.templateNameSnapshot).toBe('Standard Abdominal Ultrasound Report');
    expect(savedReportAfter.body.data.report.structuredFindings.length).toBe(abdominal.sections.length);

    // Direct overwrite of finalized report is blocked (409), while amend creates audit snapshot
    const overwriteAttempt = await request(app)
      .patch(`/api/v1/opd/ultrasound/${reportId}`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({ impression: 'Silent tamper' });
    expect(overwriteAttempt.status).toBe(409);

    const amendRes = await request(app)
      .post(`/api/v1/opd/ultrasound/${reportId}/amend`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        reason: 'Add incidental simple renal cyst note',
        impression: 'Small simple cortical cyst; otherwise unremarkable.',
      });
    expect(amendRes.status).toBe(200);
    expect(amendRes.body.data.report.amendmentHistory.length).toBe(1);
    expect(amendRes.body.data.report.amendmentHistory[0].previousImpression).toBe(
      'Unremarkable abdominal ultrasound findings.'
    );
  });
});
