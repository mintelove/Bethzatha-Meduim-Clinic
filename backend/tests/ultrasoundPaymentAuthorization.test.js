import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import UltrasoundRequest from '../src/models/UltrasoundRequest.js';
import UltrasoundReport from '../src/models/UltrasoundReport.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import Notification from '../src/models/Notification.js';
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
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    UltrasoundRequest.deleteMany({}),
    UltrasoundReport.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    Notification.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await getOrCreateGlobalSettings();
  await seedInitialUsers();
});

describe('OPD Ultrasound Payment Authorization Workflow (500 ETB)', () => {
  it('enforces complete end-to-end 12-step flow, duplicate checks, unpaid blocks, exact 500 ETB fee, notifications, and report delivery', async () => {
    const recToken = await loginAs('Reception', 'RecUsAuth123!');
    const opdToken = await loginAs('OPD doctor', 'OpdUsAuth123!');
    const adminToken = await loginAs('Admin', 'AdmUsAuth123!');

    // 1. Register patient & accept consultation as OPD Doctor
    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Hanna Ultrasound Test',
        sex: 'FEMALE',
        ageYears: 29,
        phone: '+251911556677',
        address: 'Bole',
        createInitialVisit: true,
        includeRegistrationFee: false,
      });
    expect(regRes.status).toBe(201);
    const patientId = regRes.body.data.patient._id;
    const visitId = regRes.body.data.visit._id;

    await request(app)
      .post(`/api/v1/opd/visits/${visitId}/accept`)
      .set('Authorization', `Bearer ${opdToken}`);

    // 2. OPD Doctor requests Abdominal Ultrasound -> exact 500 ETB, AWAITING_PAYMENT, WAITING_FOR_PAYMENT
    const usRes = await request(app)
      .post('/api/v1/opd/ultrasound-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        visitId,
        examinationType: 'Abdominal Ultrasound',
        clinicalIndication: 'Epigastric pain',
        priority: 'URGENT',
        idempotencyKey: 'us-auth-idem-1',
      });
    expect(usRes.status).toBe(201);
    const usReq = usRes.body.data.ultrasoundRequest;
    const usInv = usRes.body.data.invoice;
    expect(usReq.feeAmount).toBe(500);
    expect(usReq.paymentStatus).toBe('AWAITING_PAYMENT');
    expect(usReq.examinationStatus).toBe('WAITING_FOR_PAYMENT');
    expect(usReq.status).toBe('AWAITING_PAYMENT');
    expect(usInv.invoiceCategory).toBe('ULTRASOUND');
    expect(usInv.totalAmount).toBe(500);

    // Must NOT create any LaboratoryRequest
    expect(await LaboratoryRequest.countDocuments({ visitId })).toBe(0);

    // Duplicate active request without same idempotencyKey MUST fail with 409
    const dupRes = await request(app)
      .post('/api/v1/opd/ultrasound-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        visitId,
        examinationType: 'Abdominal Ultrasound',
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.errorCode).toBe('DUPLICATE_ULTRASOUND_REQUEST');

    // Unpaid start & report creation MUST be blocked with 402
    const unpaidStart = await request(app)
      .post(`/api/v1/opd/ultrasound-requests/${usReq._id}/start`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(unpaidStart.status).toBe(402);

    const unpaidReport = await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        patientId,
        visitId,
        ultrasoundRequestId: usReq._id,
        examinationType: 'Abdominal Ultrasound',
        findings: 'Blocked unpaid findings',
        impression: 'Blocked',
        reportStatus: 'FINALIZED',
      });
    expect(unpaidReport.status).toBe(402);

    // 3. Reception Cashier lists invoices & sees ultrasoundRequest metadata attached
    const cashierInvRes = await request(app)
      .get('/api/v1/billing/invoices?category=ULTRASOUND')
      .set('Authorization', `Bearer ${recToken}`);
    expect(cashierInvRes.status).toBe(200);
    expect(cashierInvRes.body.data.invoices[0].ultrasoundRequest.requestNumber).toBe(usReq.requestNumber);

    // Partial/failed payment (300 ETB < 500 ETB) MUST fail with 409
    const underpayRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'us-underpay-1')
      .send({ invoiceId: usInv._id, amount: 300, paymentMethod: 'CASH' });
    expect(underpayRes.status).toBe(409);

    // 4. Reception collects exact 500 ETB -> official receipt issued
    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'us-pay-500-ok')
      .send({ invoiceId: usInv._id, amount: 500, paymentMethod: 'CASH' });
    expect(payRes.status).toBe(201);
    expect(payRes.body.data.invoice.status).toBe('PAID');
    expect(payRes.body.data.receipt.receiptNumber).toMatch(/^RCP-/);

    // Duplicate payment MUST fail with 409
    const dupPayRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'us-pay-500-dup-key')
      .send({ invoiceId: usInv._id, amount: 500, paymentMethod: 'CASH' });
    expect(dupPayRes.status).toBe(409);

    // 5. Requesting OPD Doctor AND Admin MUST receive exact payment notification
    const [opdNotifs, adminNotifs] = await Promise.all([
      request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${opdToken}`),
      request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${adminToken}`),
    ]);

    const expectedTitle = 'ULTRASOUND PAYMENT COMPLETED — PATIENT IS READY FOR EXAMINATION!';
    const opdPaidNotif = opdNotifs.body.data.notifications.find((n) => n.titleEn === expectedTitle);
    const adminPaidNotif = adminNotifs.body.data.notifications.find((n) => n.titleEn === expectedTitle);
    expect(opdPaidNotif).toBeTruthy();
    expect(opdPaidNotif.messageEn).toMatch(/Hanna Ultrasound Test/);
    expect(opdPaidNotif.messageEn).toMatch(/500\.00 ETB/);
    expect(opdPaidNotif.messageEn).toMatch(/Status:\s*PAID/i);
    expect(adminPaidNotif).toBeTruthy();

    // 6. Admin starts examination -> EXAMINATION_IN_PROGRESS
    const startRes = await request(app)
      .post(`/api/v1/opd/ultrasound-requests/${usReq._id}/start`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.ultrasoundRequest.status).toBe('EXAMINATION_IN_PROGRESS');
    expect(startRes.body.data.ultrasoundRequest.examinationStatus).toBe('EXAMINATION_IN_PROGRESS');

    // 7. Admin saves draft first, then finalizes report via PATCH -> REPORT_FINALIZED + notifies OPD Doctor
    const draftRes = await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        patientId,
        visitId,
        ultrasoundRequestId: usReq._id,
        examinationType: 'Abdominal Ultrasound',
        findings: 'Initial draft scan.',
        impression: 'Pending completion',
        reportStatus: 'DRAFT',
      });
    expect(draftRes.status).toBe(201);
    const reportId = draftRes.body.data.report._id;

    const finalizeRes = await request(app)
      .patch(`/api/v1/opd/ultrasound/${reportId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        findings: 'Normal liver, spleen, gallbladder, and kidneys.',
        impression: 'Normal abdominal ultrasound.',
        reportStatus: 'FINALIZED',
      });
    expect(finalizeRes.status).toBe(200);
    expect(finalizeRes.body.data.report.reportStatus).toBe('FINALIZED');

    const finalReqDoc = await UltrasoundRequest.findById(usReq._id).lean();
    expect(finalReqDoc.status).toBe('REPORT_FINALIZED');
    expect(finalReqDoc.examinationStatus).toBe('REPORT_FINALIZED');
    expect(finalReqDoc.statusHistory.map((h) => h.status)).toEqual(
      expect.arrayContaining(['REQUESTED', 'AWAITING_PAYMENT', 'PAID', 'EXAMINATION_IN_PROGRESS', 'REPORT_FINALIZED'])
    );

    const opdNotifsAfter = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${opdToken}`);
    expect(
      opdNotifsAfter.body.data.notifications.some((n) =>
        /Ultrasound Report Ready/i.test(n.titleEn)
      )
    ).toBe(true);

    // 8. Cancelled request voids unpaid invoice and blocks payment & examination
    const usCancelReq = await request(app)
      .post('/api/v1/opd/ultrasound-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        visitId,
        examinationType: 'Pelvic Ultrasound',
        clinicalIndication: 'Pelvic discomfort',
      });
    expect(usCancelReq.status).toBe(201);
    const cancelReqId = usCancelReq.body.data.ultrasoundRequest._id;
    const cancelInvId = usCancelReq.body.data.invoice._id;

    const cancelRes = await request(app)
      .post(`/api/v1/opd/ultrasound-requests/${cancelReqId}/cancel`)
      .set('Authorization', `Bearer ${opdToken}`)
      .send({ reason: 'Patient deferred pelvic exam' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.ultrasoundRequest.status).toBe('CANCELLED');
    expect(cancelRes.body.data.ultrasoundRequest.examinationStatus).toBe('CANCELLED');

    const voidedInv = await Invoice.findById(cancelInvId).lean();
    expect(voidedInv.status).toBe('VOIDED');

    const payCancelled = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'us-pay-cancelled')
      .send({ invoiceId: cancelInvId, amount: 500, paymentMethod: 'CASH' });
    expect(payCancelled.status).toBe(409);
  });
});
