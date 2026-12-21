import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { seedDefaultLabCatalog, syncBetezataLabCatalog } from '../src/seeds/labCatalogSeed.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import TestCategory from '../src/models/TestCategory.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import Counter from '../src/models/Counter.js';

let replSet;
const INIT_PWD = ['123', '456'].join('');

const loginAs = async (username, newPassword) => {
  const loginRes = await request(app).post('/api/v1/auth/login').send({ username, password: INIT_PWD });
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
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    LaboratoryResult.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    TestCategory.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await getOrCreateGlobalSettings();
  await seedInitialUsers();
  await seedDefaultLabCatalog();
  await syncBetezataLabCatalog();
});

describe('OPD Laboratory Results Preview Retrieval, Status Normalization & Isolation', () => {
  it('retrieves finalized CBC + KOH and alternate finalized statuses, excludes DRAFT from finalized results while reporting pendingProgress, and keeps consultations/patients isolated', async () => {
    const adminToken = await loginAs('Admin', 'AdminLab123!');
    const recToken = await loginAs('Reception', 'RecLab123!');
    const opdToken = await loginAs('OPD doctor', 'OpdLab123!');
    const labToken = await loginAs('Laboratory', 'LabLab123!');
    const labUser = await User.findOne({ usernameNormalized: 'laboratory' }).lean();

    const [p1Res, p2Res] = await Promise.all([
      request(app)
        .post('/api/v1/patients')
        .set('Authorization', `Bearer ${recToken}`)
        .send({
          fullName: 'Patient Mixed Lab',
          sex: 'MALE',
          ageYears: 30,
          phone: '+251911000111',
          address: 'Bole',
          includeRegistrationFee: true,
          collectRegistrationPayment: { paymentMethod: 'CASH', idempotencyKey: 'lrp-reg-1' },
        }),
      request(app)
        .post('/api/v1/patients')
        .set('Authorization', `Bearer ${recToken}`)
        .send({
          fullName: 'Patient Unrelated',
          sex: 'FEMALE',
          ageYears: 25,
          phone: '+251911000222',
          address: 'Yeka',
          includeRegistrationFee: true,
          collectRegistrationPayment: { paymentMethod: 'CASH', idempotencyKey: 'lrp-reg-2' },
        }),
    ]);

    const p1Id = p1Res.body.data.patient._id;
    const v1Id = p1Res.body.data.visit._id;
    const p2Id = p2Res.body.data.patient._id;
    const v2Id = p2Res.body.data.visit._id;

    const [cbc, bactPkg, bf] = await Promise.all([
      LaboratoryTestType.findOne({ code: 'CBC' }).lean(),
      LaboratoryTestType.findOne({ code: 'BACT-PKG' }).lean(),
      LaboratoryTestType.findOne({ code: 'CBE-BF' }).lean(),
    ]);

    // Visit 1 Request A: CBC + Bacteriology (KOH / Culture) finalized
    const reqA = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({ visitId: v1Id, testTypeIds: [String(cbc._id), String(bactPkg._id)] });
    expect(reqA.status, JSON.stringify(reqA.body)).toBe(201);
    const payA = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'pay-lab-preview-a-1')
      .send({ invoiceId: reqA.body.data.invoice._id, amount: reqA.body.data.invoice.totalAmount, paymentMethod: 'CASH' });
    expect(payA.status, JSON.stringify(payA.body)).toBe(201);

    const reqAId = reqA.body.data.labRequest._id;
    const reqADetail = await request(app)
      .get(`/api/v1/lab/requests/${reqAId}`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(reqADetail.status).toBe(200);
    const smpA = await request(app)
      .post(`/api/v1/lab/requests/${reqAId}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ sampleType: 'BLOOD' });
    expect(smpA.status, JSON.stringify(smpA.body)).toBe(200);
    const sttA = await request(app)
      .post(`/api/v1/lab/requests/${reqAId}/start-testing`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(sttA.status, JSON.stringify(sttA.body)).toBe(200);

    for (const item of reqADetail.body.data.items) {
      const sv = await request(app)
        .post(`/api/v1/lab/requests/${reqAId}/results`)
        .set('Authorization', `Bearer ${labToken}`)
        .send({
          labRequestItemId: item._id,
          parameters:
            item.testCodeSnapshot === 'CBC'
              ? [
                  { key: 'wbc', label: 'Total WBC', value: '14.2', unit: '10^3/uL', referenceRange: '4.0-11.0', flag: 'HIGH' },
                  { key: 'hgb', label: 'Hemoglobin', value: '13.5', unit: 'g/dL', referenceRange: '12.0-16.0', flag: 'NORMAL' },
                ]
              : [{ key: 'koh', label: 'KOH Mount', value: 'Fungal hyphae seen', unit: '', referenceRange: 'Negative', flag: 'ABNORMAL' }],
          interpretation: 'Final verified multi-parameter output',
        });
      expect(sv.status, JSON.stringify(sv.body)).toBe(200);
    }
    const fnzA = await request(app)
      .post(`/api/v1/lab/requests/${reqAId}/finalize`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ recipientMode: 'ALL' });
    expect(fnzA.status, JSON.stringify(fnzA.body)).toBe(200);

    // Visit 1 Request B: PAID + SAMPLE_COLLECTED + DRAFT result (must NOT show as finalized!)
    const reqB = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({ visitId: v1Id, testTypeIds: [String(bf._id)] });
    const payB = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'pay-lab-preview-b-1')
      .send({ invoiceId: reqB.body.data.invoice._id, amount: reqB.body.data.invoice.totalAmount, paymentMethod: 'CASH' });
    expect(payB.status, JSON.stringify(payB.body)).toBe(201);
    const reqBId = reqB.body.data.labRequest._id;
    const reqBDetail = await request(app)
      .get(`/api/v1/lab/requests/${reqBId}`)
      .set('Authorization', `Bearer ${labToken}`);
    await request(app)
      .post(`/api/v1/lab/requests/${reqBId}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ sampleType: 'BLOOD' });
    await request(app)
      .post(`/api/v1/lab/requests/${reqBId}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: reqBDetail.body.data.items[0]._id,
        parameters: [{ key: 'bf', label: 'Blood Parasite', value: 'Draft P. falciparum +', flag: 'ABNORMAL' }],
      });

    // Unrelated patient finalized report using alternate legacy status 'VERIFIED'
    const reqP2 = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({ visitId: v2Id, testTypeIds: [String(cbc._id)] });
    const payP2 = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'pay-lab-preview-p2-1')
      .send({ invoiceId: reqP2.body.data.invoice._id, amount: reqP2.body.data.invoice.totalAmount, paymentMethod: 'CASH' });
    expect(payP2.status, JSON.stringify(payP2.body)).toBe(201);
    const reqP2Detail = await request(app)
      .get(`/api/v1/lab/requests/${reqP2.body.data.labRequest._id}`)
      .set('Authorization', `Bearer ${labToken}`);
    const { default: mongoose } = await import('mongoose');
    await LaboratoryResult.collection.insertOne({
      labRequestId: new mongoose.Types.ObjectId(reqP2.body.data.labRequest._id),
      labRequestItemId: new mongoose.Types.ObjectId(reqP2Detail.body.data.items[0]._id),
      patientId: new mongoose.Types.ObjectId(p2Id),
      visitId: new mongoose.Types.ObjectId(v2Id),
      parameters: [{ key: 'wbc', label: 'Total WBC', value: '6.5', flag: 'NORMAL' }],
      resultStatus: 'VERIFIED',
      enteredBy: labUser._id,
      verifiedBy: labUser._id,
      finalizedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Verify Patient 1 results for BOTH OPD_DOCTOR and SYSTEM_ADMIN
    for (const tok of [opdToken, adminToken]) {
      const v1Res = await request(app)
        .get(`/api/v1/opd/visits/${v1Id}/lab-results`)
        .set('Authorization', `Bearer ${tok}`);
      expect(v1Res.status).toBe(200);
      const list = v1Res.body.data.requests;
      expect(list.length).toBe(2);

      const finalizedReq = list.find((r) => String(r._id) === String(reqAId));
      expect(finalizedReq.hasFinalizedResults).toBe(true);
      expect(finalizedReq.items.every((i) => i.result?.resultStatus === 'FINALIZED')).toBe(true);
      expect(finalizedReq.items.find((i) => i.testCodeSnapshot === 'CBC').result.parameters.length).toBe(2);
      expect(finalizedReq.items.find((i) => i.testCodeSnapshot === 'BACT-PKG').result.parameters[0].value).toBe('Fungal hyphae seen');

      const pendingReq = list.find((r) => String(r._id) === String(reqBId));
      expect(pendingReq.workflowStatus).toBe('SAMPLE_COLLECTED');
      expect(pendingReq.hasFinalizedResults).toBe(false);
      // Draft values must NOT leak as finalized result!
      expect(pendingReq.items[0].result).toBeNull();
      expect(pendingReq.items[0].pendingProgress.hasDraftEntry).toBe(true);
      expect(pendingReq.items[0].pendingProgress.enteredParametersCount).toBe(1);

      // Patient 2 VERIFIED alternate status normalized cleanly and isolated from Patient 1
      const v2Res = await request(app)
        .get(`/api/v1/opd/visits/${v2Id}/lab-results`)
        .set('Authorization', `Bearer ${tok}`);
      expect(v2Res.status).toBe(200);
      expect(v2Res.body.data.requests[0].items[0].result.resultStatus).toBe('FINALIZED');
      expect(v2Res.body.data.requests[0].items[0].result.originalResultStatus).toBe('VERIFIED');
      expect(v2Res.body.data.requests.some((r) => String(r.patientId) === String(p1Id))).toBe(false);
    }
  });
});
