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
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import Notification from '../src/models/Notification.js';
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
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    Notification.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultLabCatalog();
});

describe('Phase 5 Laboratory & Radiology Payment Gate, Processing, Radiology Reports & PDF Delivery', () => {
  it('enforces strict unpaid sample/test block, completes payment -> sample -> lab & radiology results -> PDF -> OPD delivery', async () => {
    const adminToken = await loginAs('Admin', 'AdminPass2026');
    const receptionToken = await loginAs('Reception', 'Reception2026');
    const doctorToken = await loginAs('OPD doctor', 'DoctorPass2026');
    const labToken = await loginAs('Laboratory', 'LabPass2026');

    // Admin configures a custom test type; non-Admin rejected
    const nonAdminCat = await request(app)
      .post('/api/v1/lab/catalog/categories')
      .set('Authorization', `Bearer ${labToken}`)
      .send({ code: 'SERO', nameEn: 'Serology', departmentType: 'LABORATORY' });
    expect(nonAdminCat.status).toBe(403);

    const adminCat = await request(app)
      .post('/api/v1/lab/catalog/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'SERO', nameEn: 'Serology', departmentType: 'LABORATORY' });
    expect(adminCat.status).toBe(201);

    // Reception registers patient; Doctor accepts & orders CBC + Abdominal Ultrasound
    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        firstName: 'Rahel',
        lastName: 'Desta',
        sex: 'FEMALE',
        ageYears: 26,
        phone: '0911445566',
        address: 'Arada, Addis Ababa',
      });
    const visit = regRes.body.data.visit;
    await request(app)
      .post(`/api/v1/opd/visits/${visit._id}/accept`)
      .set('Authorization', `Bearer ${doctorToken}`);

    const catalogRes = await request(app)
      .get('/api/v1/lab/catalog')
      .set('Authorization', `Bearer ${doctorToken}`);
    const cbc = catalogRes.body.data.tests.find((t) => t.code === 'CBC');
    const usAbd = catalogRes.body.data.tests.find((t) => t.code === 'US-ABD');

    const reqRes = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        visitId: visit._id,
        priority: 'URGENT',
        clinicalNotes: 'Fever & RUQ tenderness',
        testTypeIds: [cbc._id, usAbd._id],
      });
    const labReqId = reqRes.body.data.labRequest._id;
    const invoiceId = reqRes.body.data.invoice._id;
    const cbcItem = reqRes.body.data.items.find((i) => i.testCodeSnapshot === 'CBC');
    const usItem = reqRes.body.data.items.find((i) => i.testCodeSnapshot === 'US-ABD');

    // CRITICAL GATE: Unpaid sample collection, testing, and result entry MUST FAIL (402)
    const unpaidSample = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ sampleType: 'BLOOD' });
    expect(unpaidSample.status).toBe(402);
    expect(unpaidSample.body.errorCode).toBe('PAYMENT_REQUIRED');

    const unpaidTesting = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/start-testing`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(unpaidTesting.status).toBe(402);

    const unpaidResult = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: cbcItem._id,
        parameters: [{ key: 'wbc', label: 'WBC', value: '8.0' }],
      });
    expect(unpaidResult.status).toBe(402);

    // Reception confirms full payment (CBC 300 + US-ABD 500 = 800 ETB)
    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'pay-lab-phase5-001')
      .send({ invoiceId, amount: 800, paymentMethod: 'CASH' });
    expect(payRes.status).toBe(201);

    // Doctor cannot collect sample or finalize lab report (403)
    const docCollectDeny = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/collect-sample`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ sampleType: 'BLOOD' });
    expect(docCollectDeny.status).toBe(403);

    // Laboratory collects sample -> starts testing -> enters CBC & Radiology results -> finalizes
    const collectRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ sampleType: 'BLOOD', sampleNotes: 'EDTA tube collected cleanly' });
    expect(collectRes.status).toBe(200);
    expect(collectRes.body.data.labRequest.sampleNumber).toMatch(/^SMP-/);
    expect(collectRes.body.data.labRequest.workflowStatus).toBe('SAMPLE_COLLECTED');

    const startRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/start-testing`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.labRequest.workflowStatus).toBe('IN_TESTING');

    // Save CBC numeric results -> WBC 15.2 auto-flagged HIGH
    const cbcSaveRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: cbcItem._id,
        parameters: [
          { key: 'wbc', label: 'WBC', value: '15.2', comment: 'Leukocytosis noted' },
          { key: 'hgb', label: 'Hemoglobin (Hgb)', value: '13.5' },
          { key: 'plt', label: 'Platelets', value: '240' },
        ],
        interpretation: 'Elevated WBC count consistent with acute infection.',
      });
    expect(cbcSaveRes.status).toBe(200);
    expect(cbcSaveRes.body.data.result.parameters[0].flag).toBe('HIGH');

    // Save Radiology structured report (no numeric fields forced)
    const radSaveRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: usItem._id,
        examinationType: 'Abdominal Ultrasound',
        clinicalIndication: 'RUQ tenderness',
        radiologyFindings: 'Liver normal size and echotexture. Gallbladder wall mildly thickened.',
        impression: 'Suggestive of acute cholecystitis.',
        recommendations: 'Surgical/clinical correlation advised.',
      });
    expect(radSaveRes.status).toBe(200);

    // Finalize report
    const finalizeRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/finalize`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(finalizeRes.status).toBe(200);
    expect(finalizeRes.body.data.labRequest.workflowStatus).toBe('RESULTS_READY');

    // Silent overwrite of finalized result blocked
    const overwriteAttempt = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: cbcItem._id,
        parameters: [{ key: 'wbc', label: 'WBC', value: '6.0' }],
      });
    expect(overwriteAttempt.status).toBe(409);

    // Notification delivered to OPD Doctor & Doctor can view results + download A4 PDF
    const notifRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.data.unreadCount).toBeGreaterThanOrEqual(1);

    const docViewRes = await request(app)
      .get(`/api/v1/opd/visits/${visit._id}/lab-results`)
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(docViewRes.status).toBe(200);
    expect(docViewRes.body.data.requests[0].workflowStatus).toBe('RESULTS_READY');

    const pdfRes = await request(app)
      .get(`/api/v1/lab/requests/${labReqId}/report-pdf`)
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
  });
});
