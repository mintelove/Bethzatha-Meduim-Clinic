import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { seedDefaultLabCatalog } from '../src/seeds/labCatalogSeed.js';
import Setting, { getOrCreateGlobalSettings } from '../src/models/Setting.js';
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
  return {
    token: changeRes.body.data.accessToken,
    user: changeRes.body.data.user,
  };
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
    Setting.deleteMany({}),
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
}, 30000);

describe('Workflow Persistence, Draft Safety, Report Recipients & Centralized Notifications', () => {
  it('persists partial & full Lab and Radiology drafts per visit/request, enforces draft version concurrency, and protects finalized amendments', async () => {
    const reception = await loginAs('Reception', 'RecPass@123');
    const opd1 = await loginAs('OPD doctor', 'DocPass@123');
    const lab = await loginAs('Laboratory', 'LabPass@123');

    const reg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        fullName: 'Selamawit Tadesse',
        sex: 'FEMALE',
        ageYears: 31,
        phone: '+251911220011',
        address: 'Addis Ababa',
      });
    expect(reg.status).toBe(201);
    const patient = reg.body.data.patient;
    const visit1 = reg.body.data.visit;

    // Create a second visit for the SAME patient -> isolate drafts across visits
    const regV2 = await request(app)
      .post('/api/v1/visits')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        patientId: patient._id,
        visitType: 'FOLLOW_UP',
        assignedDoctorId: opd1.user._id,
      });
    expect(regV2.status).toBe(201);
    const visit2 = regV2.body.data.visit;

    const cbcTest = await LaboratoryTestType.findOne({ code: 'CBC' }).lean();
    const usTest = await LaboratoryTestType.findOne({ sampleType: 'IMAGING' }).lean();
    expect(cbcTest).toBeTruthy();
    expect(usTest).toBeTruthy();

    // Order Lab on Visit 1 & Radiology on Visit 2
    const req1Res = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opd1.token}`)
      .send({ visitId: visit1._id, testTypeIds: [String(cbcTest._id)] });
    expect(req1Res.status).toBe(201);
    const req1Id = req1Res.body.data.labRequest._id;
    const item1Id = req1Res.body.data.items[0]._id;
    const inv1 = req1Res.body.data.invoice;

    const req2Res = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opd1.token}`)
      .send({ visitId: visit2._id, testTypeIds: [String(usTest._id)] });
    expect(req2Res.status).toBe(201);
    const req2Id = req2Res.body.data.labRequest._id;
    const item2Id = req2Res.body.data.items[0]._id;
    const inv2 = req2Res.body.data.invoice;

    // Pay both invoices via Cashier
    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-req1')
      .send({ invoiceId: inv1._id, amount: inv1.totalAmount, paymentMethod: 'CASH' });
    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-req2')
      .send({ invoiceId: inv2._id, amount: inv2.totalAmount, paymentMethod: 'CASH' });

    // Collect Lab sample on req1
    const sampleRes = await request(app)
      .post(`/api/v1/lab/requests/${req1Id}/collect-sample`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ sampleType: 'BLOOD' });
    expect(sampleRes.status).toBe(200);

    // Save partial Lab draft (some parameters empty, version = 1)
    const draft1 = await request(app)
      .post(`/api/v1/lab/requests/${req1Id}/results`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({
        labRequestItemId: item1Id,
        isAutoSave: true,
        parameters: [
          { key: 'wbc', label: 'WBC', value: '12.4', unit: '10^3/uL', referenceRange: '4.0 - 11.0' },
          { key: 'hgb', label: 'Hemoglobin', value: '', unit: 'g/dL', referenceRange: '12 - 16' },
        ],
        interpretation: 'Pending hemoglobin check',
      });
    expect(draft1.status).toBe(200);
    expect(draft1.body.data.result.version).toBe(1);
    expect(draft1.body.data.result.resultStatus).toBe('DRAFT');

    // Update draft (version -> 2)
    const draft2 = await request(app)
      .post(`/api/v1/lab/requests/${req1Id}/results`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({
        labRequestItemId: item1Id,
        expectedVersion: 1,
        parameters: [
          { key: 'wbc', label: 'WBC', value: '12.4', unit: '10^3/uL', referenceRange: '4.0 - 11.0' },
          { key: 'hgb', label: 'Hemoglobin', value: '13.5', unit: 'g/dL', referenceRange: '12 - 16' },
        ],
        interpretation: 'Mild leukocytosis',
      });
    expect(draft2.status).toBe(200);
    expect(draft2.body.data.result.version).toBe(2);

    // Stale expectedVersion: 1 must conflict with 409 DRAFT_CONFLICT
    const conflict = await request(app)
      .post(`/api/v1/lab/requests/${req1Id}/results`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({
        labRequestItemId: item1Id,
        expectedVersion: 1,
        parameters: [{ key: 'wbc', label: 'WBC', value: '9.9' }],
      });
    expect(conflict.status).toBe(409);
    expect(conflict.body.errorCode).toBe('DRAFT_CONFLICT');

    // Reopening request restores exact v2 draft, isolated to Visit 1
    const reopened1 = await request(app)
      .get(`/api/v1/lab/requests/${req1Id}`)
      .set('Authorization', `Bearer ${lab.token}`);
    expect(reopened1.status).toBe(200);
    expect(reopened1.body.data.items[0].result.version).toBe(2);
    expect(reopened1.body.data.items[0].result.parameters[1].value).toBe('13.5');

    const reopened2 = await request(app)
      .get(`/api/v1/lab/requests/${req2Id}`)
      .set('Authorization', `Bearer ${lab.token}`);
    expect(reopened2.body.data.items[0].result).toBeNull();

    // Radiology partial draft (findings entered, impression empty) MUST persist!
    const radDraft = await request(app)
      .post(`/api/v1/lab/requests/${req2Id}/results`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({
        labRequestItemId: item2Id,
        radiologyFindings: 'Normal liver size and echogenicity',
        impression: '',
      });
    expect(radDraft.status).toBe(200);
    expect(radDraft.body.data.result.radiologyFindings).toBe('Normal liver size and echogenicity');

    // Finalizing incomplete radiology must fail until impression is provided
    const incompleteFinalize = await request(app)
      .post(`/api/v1/lab/requests/${req2Id}/finalize`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ recipientMode: 'ALL' });
    expect(incompleteFinalize.status).toBe(400);

    // Complete radiology draft & finalize, then verify locked vs amend
    await request(app)
      .post(`/api/v1/lab/requests/${req2Id}/results`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({
        labRequestItemId: item2Id,
        radiologyFindings: 'Normal liver size and echogenicity',
        impression: 'Normal abdominal ultrasound',
      });
    const fin2 = await request(app)
      .post(`/api/v1/lab/requests/${req2Id}/finalize`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ recipientMode: 'ALL' });
    expect(fin2.status).toBe(200);

    const overwriteBlocked = await request(app)
      .post(`/api/v1/lab/requests/${req2Id}/results`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({
        labRequestItemId: item2Id,
        radiologyFindings: 'Tampered',
        impression: 'Tampered',
      });
    expect(overwriteBlocked.status).toBe(409);

    const amended = await request(app)
      .post(`/api/v1/lab/requests/${req2Id}/amend`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({
        labRequestItemId: item2Id,
        reason: 'Addendum note verified by radiologist',
        radiologyFindings: 'Normal liver; mild gallbladder sludge noted.',
        impression: 'Mild gallbladder sludge',
      });
    expect(amended.status).toBe(200);
    expect(amended.body.data.result.amendmentHistory.length).toBe(1);
    expect(amended.body.data.result.version).toBeGreaterThan(2);
  });

  it('routes reports exclusively to selected OPD doctors vs all active OPD doctors, notifies Reception->OPD, OPD->Lab & Cashier->Lab with exact visit/request links', async () => {
    const admin = await loginAs('Admin', 'AdminPass@123');
    const reception = await loginAs('Reception', 'RecPass@123');
    const opd1 = await loginAs('OPD doctor', 'Doc1Pass@123');
    const lab = await loginAs('Laboratory', 'LabPass@123');

    // Dynamically create a second active OPD doctor account (OPD 2)
    const createOpd2 = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        username: 'opd2',
        displayName: 'OPD 2 (Dr. Kebede)',
        role: 'OPD_DOCTOR',
        initialPassword: 'Opd2Password@123',
      });
    expect(createOpd2.status).toBe(201);

    const opd2Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'opd2', password: 'Opd2Password@123' });
    const opd2Chg = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${opd2Login.body.data.accessToken}`)
      .send({ currentPassword: 'Opd2Password@123', newPassword: 'Opd2Strong@999' });
    const opd2 = { token: opd2Chg.body.data.accessToken, user: opd2Chg.body.data.user };

    // Dynamic OPD doctors dropdown endpoint returns both OPD 1 and OPD 2
    const docsRes = await request(app)
      .get('/api/v1/lab/opd-doctors')
      .set('Authorization', `Bearer ${lab.token}`);
    expect(docsRes.status).toBe(200);
    expect(docsRes.body.data.doctors.length).toBe(2);

    // Reception registers Patient assigned specifically to OPD 1 -> ONLY OPD 1 gets assigned patient alert!
    const regAssigned = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        fullName: 'Samuel Girma',
        sex: 'MALE',
        ageYears: 38,
        phone: '+251911554433',
        address: 'Yeka',
        assignedDoctorId: opd1.user._id,
      });
    expect(regAssigned.status).toBe(201);
    const visitId = regAssigned.body.data.visit._id;
    const patientId = regAssigned.body.data.patient._id;

    const opd1NotifsBefore = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${opd1.token}`);
    const opd2NotifsBefore = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${opd2.token}`);
    expect(
      opd1NotifsBefore.body.data.notifications.some(
        (n) => n.type === 'QUEUE' && n.targetRoute.includes(`/opd/consultation/${visitId}`)
      )
    ).toBe(true);
    expect(
      opd2NotifsBefore.body.data.notifications.some(
        (n) => n.type === 'QUEUE' && n.relatedVisitId?._id === visitId
      )
    ).toBe(false);

    // OPD 1 requests 2 separate Lab orders: Order A -> Selected OPD 1 only; Order B -> All OPD Doctors
    const cbcTest = await LaboratoryTestType.findOne({ code: 'CBC' }).lean();
    const rA = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opd1.token}`)
      .send({ visitId, testTypeIds: [String(cbcTest._id)] });
    const rB = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opd1.token}`)
      .send({ visitId, testTypeIds: [String(cbcTest._id)] });

    const reqAId = rA.body.data.labRequest._id;
    const itemAId = rA.body.data.items[0]._id;
    const invA = rA.body.data.invoice;
    const reqBId = rB.body.data.labRequest._id;
    const itemBId = rB.body.data.items[0]._id;
    const invB = rB.body.data.invoice;

    // Lab notifications contain direct /lab/requests/<id> links
    const labNotifs = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${lab.token}`);
    expect(
      labNotifs.body.data.notifications.some((n) => n.targetRoute.includes(`/lab/requests/${reqAId}`))
    ).toBe(true);

    // Cashier confirms payment for both
    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-sel-a')
      .send({ invoiceId: invA._id, amount: invA.totalAmount, paymentMethod: 'CASH' });
    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-all-b')
      .send({ invoiceId: invB._id, amount: invB.totalAmount, paymentMethod: 'CASH' });

    // Collect samples & enter results
    for (const [rq, it] of [
      [reqAId, itemAId],
      [reqBId, itemBId],
    ]) {
      await request(app)
        .post(`/api/v1/lab/requests/${rq}/collect-sample`)
        .set('Authorization', `Bearer ${lab.token}`)
        .send({ sampleType: 'BLOOD' });
      await request(app)
        .post(`/api/v1/lab/requests/${rq}/results`)
        .set('Authorization', `Bearer ${lab.token}`)
        .send({
          labRequestItemId: it,
          parameters: [{ key: 'wbc', label: 'WBC', value: '6.8', unit: '10^3/uL' }],
        });
    }

    // Finalize Request A -> SELECTED OPD 1 ONLY
    const finA = await request(app)
      .post(`/api/v1/lab/requests/${reqAId}/finalize`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ recipientMode: 'SELECTED', recipientDoctorIds: [opd1.user._id] });
    expect(finA.status).toBe(200);
    expect(finA.body.message).toMatch(/successfully sent/i);

    // Duplicate finalize is idempotent and does not duplicate delivery rows
    const finADup = await request(app)
      .post(`/api/v1/lab/requests/${reqAId}/finalize`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ recipientMode: 'SELECTED', recipientDoctorIds: [opd1.user._id] });
    expect(finADup.status).toBe(200);
    expect(finADup.body.data.labRequest.reportDeliveries.length).toBe(1);

    // Finalize Request B -> ALL active OPD Doctors
    const finB = await request(app)
      .post(`/api/v1/lab/requests/${reqBId}/finalize`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ recipientMode: 'ALL' });
    expect(finB.status).toBe(200);
    expect(finB.body.message).toMatch(/all active OPD doctors/i);

    // Verify notification isolation: OPD 1 got A & B, OPD 2 got B ONLY (never A!)
    const opd1After = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${opd1.token}`);
    const opd2After = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${opd2.token}`);

    expect(
      opd1After.body.data.notifications.some(
        (n) => n.type === 'LAB_READY' && n.entityId === reqAId
      )
    ).toBe(true);
    expect(
      opd2After.body.data.notifications.some(
        (n) => n.type === 'LAB_READY' && n.entityId === reqAId
      )
    ).toBe(false);
    expect(
      opd2After.body.data.notifications.some(
        (n) => n.type === 'LAB_READY' && n.entityId === reqBId
      )
    ).toBe(true);

    // Verify access restriction on Request A for OPD 2 vs OPD 1
    const opd2RestrictedDirect = await request(app)
      .get(`/api/v1/lab/requests/${reqAId}`)
      .set('Authorization', `Bearer ${opd2.token}`);
    expect(opd2RestrictedDirect.status).toBe(403);

    const opd2ResultsList = await request(app)
      .get(`/api/v1/opd/visits/${visitId}/lab-results`)
      .set('Authorization', `Bearer ${opd2.token}`);
    const reqARowForOpd2 = opd2ResultsList.body.data.requests.find((r) => r._id === reqAId);
    const reqBRowForOpd2 = opd2ResultsList.body.data.requests.find((r) => r._id === reqBId);
    expect(reqARowForOpd2.reportAccessRestricted).toBe(true);
    expect(reqARowForOpd2.items[0].result).toBeNull();
    expect(reqBRowForOpd2.reportAccessRestricted).toBe(false);
    expect(reqBRowForOpd2.items[0].result.parameters[0].value).toBe('6.8');

    // Security check: OPD 2 cannot mark OPD 1's private notification read
    const opd1PrivateNotif = opd1After.body.data.notifications.find(
      (n) => n.type === 'LAB_READY' && n.entityId === reqAId
    );
    const crossRead = await request(app)
      .patch(`/api/v1/notifications/${opd1PrivateNotif._id}/read`)
      .set('Authorization', `Bearer ${opd2.token}`);
    expect(crossRead.body.data.notification).toBeNull();

    // Direct patient profile check works for patientId
    const profRes = await request(app)
      .get(`/api/v1/opd/patients/${patientId}/profile`)
      .set('Authorization', `Bearer ${opd1.token}`);
    expect(profRes.status).toBe(200);
  });
});
