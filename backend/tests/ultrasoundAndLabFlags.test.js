import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { seedDefaultLabCatalog } from '../src/seeds/labCatalogSeed.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import UltrasoundReport from '../src/models/UltrasoundReport.js';
import Notification from '../src/models/Notification.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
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
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    LaboratoryResult.deleteMany({}),
    UltrasoundReport.deleteMany({}),
    Notification.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultLabCatalog();
});

describe('Lab Color-Coded Flags (Patient Sex Ranges + Criticals) & OPD Ultrasound Examination Module', () => {
  it('computes HIGH, LOW, NORMAL, CRITICAL_HIGH, CRITICAL_LOW, PENDING and patient sex-specific hemoglobin flags accurately', async () => {
    const recToken = await loginAs('Reception', 'RecPass2026');
    const docToken = await loginAs('OPD doctor', 'DocPass2026');
    const labToken = await loginAs('Laboratory', 'LabPass2026');

    // Female patient -> Hemoglobin range 12.0 - 16.0
    const femaleReg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Sara Kebede',
        sex: 'FEMALE',
        ageYears: 27,
        phone: '0911122334',
        address: 'Bole, Addis Ababa',
      });
    const femaleVisitId = femaleReg.body.data.visit._id;

    // Male patient -> Hemoglobin range 13.5 - 17.5
    const maleReg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Daniel Bekele',
        sex: 'MALE',
        ageYears: 35,
        phone: '0911445566',
        address: 'Piassa, Addis Ababa',
      });
    const maleVisitId = maleReg.body.data.visit._id;

    const catRes = await request(app).get('/api/v1/opd/lab-catalog').set('Authorization', `Bearer ${docToken}`);
    const cbc = catRes.body.data.tests.find((t) => t.code === 'CBC');
    const vdrl = catRes.body.data.tests.find((t) => t.code === 'SER-VDRL');

    // Order CBC + VDRL for Female patient (pay, collect, start testing)
    const reqFemale = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${docToken}`)
      .send({ visitId: femaleVisitId, priority: 'ROUTINE', testTypeIds: [cbc._id, vdrl._id] });

    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'flag-test-pay-f1')
      .send({ invoiceId: reqFemale.body.data.invoice._id, amount: 450, paymentMethod: 'CASH' });

    await request(app)
      .post(`/api/v1/lab/requests/${reqFemale.body.data.labRequest._id}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ sampleType: 'BLOOD' });

    await request(app)
      .post(`/api/v1/lab/requests/${reqFemale.body.data.labRequest._id}/start-testing`)
      .set('Authorization', `Bearer ${labToken}`);

    const fCbcItem = reqFemale.body.data.items.find((i) => i.testCodeSnapshot === 'CBC');
    const fVdrlItem = reqFemale.body.data.items.find((i) => i.testCodeSnapshot === 'SER-VDRL');

    // Save Female CBC:
    // wbc 35.0 (>=30 criticalMax) -> CRITICAL_HIGH
    // hgb 12.8 (NORMAL for FEMALE 12.0-16.0!)
    // hematocrit 32 (<36) -> LOW
    // plt 45 (<=50 criticalMin) -> CRITICAL_LOW
    // esr 35 (>20) -> HIGH
    // lymphocytes '' -> PENDING
    const saveFemaleCbc = await request(app)
      .post(`/api/v1/lab/requests/${reqFemale.body.data.labRequest._id}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: fCbcItem._id,
        parameters: [
          { key: 'wbc', label: 'Total WBC', value: '35.0' },
          { key: 'hgb', label: 'Hemoglobin', value: '12.8' },
          { key: 'hematocrit', label: 'Hematocrit', value: '32' },
          { key: 'plt', label: 'Platelet Count', value: '45' },
          { key: 'esr', label: 'ESR', value: '35' },
          { key: 'lymphocytes', label: 'Lymphocytes (L)', value: '' },
        ],
      });
    expect(saveFemaleCbc.status).toBe(200);
    const savedMap = Object.fromEntries(saveFemaleCbc.body.data.result.parameters.map((p) => [p.key, p]));
    expect(savedMap.wbc.flag).toBe('CRITICAL_HIGH');
    expect(savedMap.hgb.flag).toBe('NORMAL');
    expect(savedMap.hgb.referenceRange).toBe('12.0 - 16.0');
    expect(savedMap.hematocrit.flag).toBe('LOW');
    expect(savedMap.plt.flag).toBe('CRITICAL_LOW');
    expect(savedMap.esr.flag).toBe('HIGH');
    expect(savedMap.lymphocytes.flag).toBe('PENDING');

    // Qualitative test VDRL without numeric range should NOT auto-classify as HIGH/LOW
    const saveVdrl = await request(app)
      .post(`/api/v1/lab/requests/${reqFemale.body.data.labRequest._id}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: fVdrlItem._id,
        parameters: [{ key: 'vdrl', label: 'VDRL (RPR)', value: 'Non-reactive', flag: 'PENDING' }],
      });
    expect(saveVdrl.status).toBe(200);
    expect(saveVdrl.body.data.result.parameters[0].flag).toBe('PENDING');

    // Order CBC for Male patient: hgb 12.8 MUST be LOW for MALE (13.5 - 17.5)!
    const reqMale = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${docToken}`)
      .send({ visitId: maleVisitId, priority: 'ROUTINE', testTypeIds: [cbc._id] });

    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'flag-test-pay-m1')
      .send({ invoiceId: reqMale.body.data.invoice._id, amount: 300, paymentMethod: 'CASH' });

    await request(app)
      .post(`/api/v1/lab/requests/${reqMale.body.data.labRequest._id}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ sampleType: 'BLOOD' });

    const mCbcItem = reqMale.body.data.items[0];
    const saveMaleCbc = await request(app)
      .post(`/api/v1/lab/requests/${reqMale.body.data.labRequest._id}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: mCbcItem._id,
        parameters: [{ key: 'hgb', label: 'Hemoglobin', value: '12.8' }],
      });
    expect(saveMaleCbc.status).toBe(200);
    expect(saveMaleCbc.body.data.result.parameters[0].flag).toBe('LOW');
    expect(saveMaleCbc.body.data.result.parameters[0].referenceRange).toBe('13.5 - 17.5');

    // Finalize female report & confirm notification targetRoute navigates to exact visit & labRequest results tab
    const docUser = await User.findOne({ username: 'OPD doctor' }).lean();
    const finRes = await request(app)
      .post(`/api/v1/lab/requests/${reqFemale.body.data.labRequest._id}/finalize`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ recipientMode: 'SELECTED', recipientDoctorIds: [String(docUser._id)] });
    expect(finRes.status).toBe(200);

    const notif = await Notification.findOne({
      recipientUserId: docUser._id,
      type: 'LAB_READY',
    }).lean();
    expect(notif).toBeTruthy();
    expect(notif.targetRoute).toContain(`/opd/consultation/${femaleVisitId}`);
    expect(notif.targetRoute).toContain(`labRequestId=${reqFemale.body.data.labRequest._id}`);
    expect(notif.targetRoute).toContain('tab=results');
  });

  it('enforces OPD/Admin RBAC on Ultrasound Examination workflow, saves drafts/finalized reports, audits amendments, exports PDF, and updates patient history & OPD dashboard', async () => {
    const adminToken = await loginAs('Admin', 'AdminPass2026');
    const recToken = await loginAs('Reception', 'RecPass2026');
    const docToken = await loginAs('OPD doctor', 'DocPass2026');
    const labToken = await loginAs('Laboratory', 'LabPass2026');

    const reg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Almaz Girma',
        sex: 'FEMALE',
        ageYears: 32,
        phone: '0911998877',
        address: 'Kirkos, Addis Ababa',
      });
    const patientId = reg.body.data.patient._id;
    const visitId = reg.body.data.visit._id;

    // Receptionist and Laboratory MUST get 403 on OPD Ultrasound endpoints
    const recUs = await request(app).get('/api/v1/opd/ultrasound').set('Authorization', `Bearer ${recToken}`);
    expect(recUs.status).toBe(403);
    const labUs = await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${labToken}`)
      .send({ patientId, visitId, examinationType: 'Abdominal Ultrasound' });
    expect(labUs.status).toBe(403);

    // Admin adds custom ultrasound exam type in Clinic Settings
    const settingsUpd = await request(app)
      .patch('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        ultrasoundExamTypes: [
          'Abdominal Ultrasound',
          'Pelvic Ultrasound',
          'Obstetric Ultrasound',
          'Doppler Vascular Ultrasound',
        ],
      });
    expect(settingsUpd.status).toBe(200);

    const typesRes = await request(app).get('/api/v1/opd/ultrasound/types').set('Authorization', `Bearer ${docToken}`);
    expect(typesRes.status).toBe(200);
    expect(typesRes.body.data.types).toContain('Doppler Vascular Ultrasound');

    // Doctor creates DRAFT ultrasound report
    const draftRes = await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        patientId,
        visitId,
        examinationType: 'Abdominal Ultrasound',
        clinicalIndication: 'Epigastric pain',
        findings: 'Initial draft liver measurement 13.5 cm.',
        impression: '',
        reportStatus: 'DRAFT',
      });
    expect(draftRes.status).toBe(201);
    const reportId = draftRes.body.data.report._id;
    expect(draftRes.body.data.report.reportStatus).toBe('DRAFT');
    expect(draftRes.body.data.report.reportNumber).toMatch(/^US-/);

    // Doctor updates draft & finalizes it
    const finalizeRes = await request(app)
      .patch(`/api/v1/opd/ultrasound/${reportId}`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        findings: 'Liver normal size and echotexture. Gallbladder clear without stones.',
        impression: 'Normal abdominal ultrasound study.',
        recommendations: 'Correlate clinically.',
        reportStatus: 'FINALIZED',
      });
    expect(finalizeRes.status).toBe(200);
    expect(finalizeRes.body.data.report.reportStatus).toBe('FINALIZED');
    expect(finalizeRes.body.data.report.version).toBe(2);

    // Direct overwrite of finalized ultrasound report MUST fail (409 REPORT_FINALIZED)
    const blockOverwrite = await request(app)
      .patch(`/api/v1/opd/ultrasound/${reportId}`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({ findings: 'Silent overwrite attempt' });
    expect(blockOverwrite.status).toBe(409);
    expect(blockOverwrite.body.errorCode).toBe('REPORT_FINALIZED');

    // Authorized amendment preserves previous values in amendmentHistory
    const amendRes = await request(app)
      .post(`/api/v1/opd/ultrasound/${reportId}/amend`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        reason: 'Add mild splenomegaly note after re-measuring',
        findings: 'Mild splenomegaly measuring 13.8 cm; liver and gallbladder unremarkable.',
        impression: 'Mild splenomegaly.',
      });
    expect(amendRes.status).toBe(200);
    expect(amendRes.body.data.report.version).toBe(3);
    expect(amendRes.body.data.report.amendmentHistory).toHaveLength(1);
    expect(amendRes.body.data.report.amendmentHistory[0].previousImpression).toBe(
      'Normal abdominal ultrasound study.'
    );

    // PDF export succeeds
    const pdfRes = await request(app)
      .get(`/api/v1/opd/ultrasound/${reportId}/pdf`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(pdfRes.status).toBe(200);
    expect(Buffer.from(pdfRes.body).subarray(0, 5).toString()).toBe('%PDF-');

    // Appears in patient clinical history & OPD dashboard overview
    const histRes = await request(app)
      .get(`/api/v1/opd/patients/${patientId}/profile`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.ultrasoundReports).toHaveLength(1);
    expect(histRes.body.data.visitTimeline[0].ultrasoundReports).toHaveLength(1);

    const dashRes = await request(app)
      .get('/api/v1/opd/dashboard')
      .set('Authorization', `Bearer ${docToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.commandCenter.recentUltrasoundReports[0].reportNumber).toBe(
      amendRes.body.data.report.reportNumber
    );
  });
});
