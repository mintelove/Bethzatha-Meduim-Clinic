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
import VitalSign from '../src/models/VitalSign.js';
import Consultation from '../src/models/Consultation.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import Prescription from '../src/models/Prescription.js';
import PrescriptionItem from '../src/models/PrescriptionItem.js';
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
    VitalSign.deleteMany({}),
    Consultation.deleteMany({}),
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    Prescription.deleteMany({}),
    PrescriptionItem.deleteMany({}),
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

describe('Clinic Workflow Upgrade: FullName Registration, Admin Fee & OPD Access, Pending Payment Alerts & Date Limits', () => {
  it('registers patients using single fullName, applies default 100 ETB registration fee once, and protects historical invoices on Admin fee changes', async () => {
    const admin = await loginAs('Admin', 'AdminPass@123');
    const reception = await loginAs('Reception', 'RecPass@123');

    // Initial registration using simplified payload (single fullName, no DOB/subCity/kebele/emergency fields)
    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        fullName: 'Abebe Kebede Lemma',
        sex: 'MALE',
        ageYears: 34,
        phone: '+251911223344',
        address: 'Addis Ababa',
        createInitialVisit: true,
        includeRegistrationFee: true,
        includeConsultationFee: false,
      });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.patient.fullName).toBe('Abebe Kebede Lemma');
    expect(regRes.body.data.patient.patientCode).toMatch(/^BMC-/);
    expect(regRes.body.data.invoice.totalAmount).toBe(100);
    const patient1Id = regRes.body.data.patient._id;
    const oldInvoiceId = regRes.body.data.invoice._id;

    // Duplicate registration fee on returning visit must NOT charge registration fee twice
    const returningVisitRes = await request(app)
      .post('/api/v1/visits')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        patientId: patient1Id,
        visitType: 'FOLLOW_UP',
        includeRegistrationFee: true,
        includeConsultationFee: false,
      });
    expect(returningVisitRes.status).toBe(201);
    expect(returningVisitRes.body.data.invoice).toBeNull();

    // Admin updates registrationFee to 150 ETB
    const settingsPatch = await request(app)
      .patch('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ registrationFee: 150 });
    expect(settingsPatch.status).toBe(200);
    expect(settingsPatch.body.data.settings.registrationFee).toBe(150);
    expect(settingsPatch.body.data.settings.registrationFeeUpdatedAt).toBeTruthy();

    // Historical invoice stays 100 ETB
    const oldInv = await Invoice.findById(oldInvoiceId).lean();
    expect(oldInv.totalAmount).toBe(100);

    // Future patient gets 150 ETB
    const reg2Res = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        fullName: 'Tigist Haile',
        sex: 'FEMALE',
        ageYears: 28,
        phone: '+251922334455',
        address: 'Hawassa',
        createInitialVisit: true,
        includeRegistrationFee: true,
        includeConsultationFee: false,
      });
    expect(reg2Res.status).toBe(201);
    expect(reg2Res.body.data.invoice.totalAmount).toBe(150);
  });

  it('grants Admin full OPD Doctor workflow access while blocking Reception/Lab, and delivers deduplicated OPD & Lab pending-payment alerts to Reception until settled', async () => {
    const admin = await loginAs('Admin', 'AdminPass@123');
    const reception = await loginAs('Reception', 'RecPass@123');
    const lab = await loginAs('Laboratory', 'LabPass@123');

    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        fullName: 'Dawit Bekele',
        sex: 'MALE',
        ageYears: 41,
        phone: '+251933445566',
        address: 'Adama',
        createInitialVisit: true,
        includeRegistrationFee: true,
        includeConsultationFee: false,
      });
    const visitId = regRes.body.data.visit._id;

    // Receptionist & Lab must be blocked from OPD endpoints
    const blockedOpd = await request(app)
      .post(`/api/v1/opd/visits/${visitId}/accept`)
      .set('Authorization', `Bearer ${reception.token}`);
    expect(blockedOpd.status).toBe(403);

    const blockedLabOpd = await request(app)
      .post(`/api/v1/opd/visits/${visitId}/accept`)
      .set('Authorization', `Bearer ${lab.token}`);
    expect(blockedLabOpd.status).toBe(403);

    // Admin performs OPD Doctor workflow
    const acceptRes = await request(app)
      .post(`/api/v1/opd/visits/${visitId}/accept`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.visit.status).toBe('IN_CONSULTATION');

    const consultRes = await request(app)
      .post(`/api/v1/opd/visits/${visitId}/consultation`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        chiefComplaint: 'Fever and fatigue',
        assessment: 'Suspected infection',
        diagnoses: [{ description: 'Acute febrile illness', certainty: 'PROVISIONAL' }],
      });
    expect(consultRes.status).toBe(200);

    const testType = await LaboratoryTestType.findOne({ isActive: true }).lean();
    const labReqRes = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        visitId,
        priority: 'ROUTINE',
        testTypeIds: [String(testType._id)],
      });
    expect(labReqRes.status).toBe(201);
    const labRequestId = labReqRes.body.data.labRequest._id;
    const labInvoiceId = labReqRes.body.data.invoice._id;
    const labInvoiceTotal = labReqRes.body.data.invoice.totalAmount;

    // Lab returns patient to Reception for unpaid lab fee (repeated twice -> deduplicated)
    const labReturn1 = await request(app)
      .post(`/api/v1/lab/requests/${labRequestId}/return-for-payment`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ reason: 'Unpaid laboratory investigation' });
    expect(labReturn1.status).toBe(200);

    const labReturn2 = await request(app)
      .post(`/api/v1/lab/requests/${labRequestId}/return-for-payment`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ reason: 'Unpaid laboratory investigation' });
    expect(labReturn2.status).toBe(200);

    const alertCount = await Notification.countDocuments({
      recipientRole: 'RECEPTIONIST',
      dedupeKey: `pending-pay:lab-return:${labInvoiceId}`,
    });
    expect(alertCount).toBe(1);

    // Reception dashboard exposes pending payment alerts & financial KPIs
    const recDash = await request(app)
      .get('/api/v1/reception/dashboard')
      .set('Authorization', `Bearer ${reception.token}`);
    expect(recDash.status).toBe(200);
    expect(recDash.body.data.pendingPaymentAlerts.length).toBeGreaterThanOrEqual(1);
    expect(recDash.body.data.financialStats.pendingPaymentsCount).toBeGreaterThanOrEqual(1);

    // Cashier settles lab invoice -> pending payment alert marks read automatically
    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'idem-upgrade-pay-1')
      .send({
        invoiceId: labInvoiceId,
        amount: labInvoiceTotal,
        paymentMethod: 'CASH',
      });
    expect(payRes.status).toBe(201);

    const unreadAfterPay = await Notification.countDocuments({
      recipientRole: 'RECEPTIONIST',
      type: 'PAYMENT',
      severity: 'WARNING',
      entityId: String(labInvoiceId),
      isRead: false,
    });
    expect(unreadAfterPay).toBe(0);

    // Reception dashboard now reflects today's collected payments
    const recDashAfter = await request(app)
      .get('/api/v1/reception/dashboard')
      .set('Authorization', `Bearer ${reception.token}`);
    expect(recDashAfter.status).toBe(200);
    expect(recDashAfter.body.data.financialStats.todayCollectedPayments).toBe(labInvoiceTotal);
    expect(recDashAfter.body.data.dailyTransactionTrends.length).toBeGreaterThanOrEqual(1);
  });

  it('strictly enforces Admin-configured receptionMaxReportDays on Reception APIs while Admin retains full access', async () => {
    const admin = await loginAs('Admin', 'AdminPass@123');
    const reception = await loginAs('Reception', 'RecPass@123');

    // Default limit is 7 days -> Reception requesting ALL or 20 days ago must get 403
    const oldDate = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);

    const allRejected = await request(app)
      .get('/api/v1/reception/dashboard?preset=ALL')
      .set('Authorization', `Bearer ${reception.token}`);
    expect(allRejected.status).toBe(403);
    expect(allRejected.body.errorCode).toBe('RECEPTION_DATE_LIMIT_EXCEEDED');

    const pastRejected = await request(app)
      .get(`/api/v1/billing/payments?preset=SINGLE_DATE&singleDate=${oldDate}`)
      .set('Authorization', `Bearer ${reception.token}`);
    expect(pastRejected.status).toBe(403);
    expect(pastRejected.body.errorCode).toBe('RECEPTION_DATE_LIMIT_EXCEEDED');

    // Admin has unrestricted access to the exact same queries
    const adminAllowed = await request(app)
      .get('/api/v1/reception/dashboard?preset=ALL')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminAllowed.status).toBe(200);

    // Admin extends limit to 30 days -> 20 days ago is now permitted for Reception
    const settingsRes = await request(app)
      .patch('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ receptionMaxReportDays: 30 });
    expect(settingsRes.status).toBe(200);
    expect(settingsRes.body.data.settings.receptionMaxReportDays).toBe(30);

    const nowAllowed = await request(app)
      .get(`/api/v1/billing/payments?preset=SINGLE_DATE&singleDate=${oldDate}`)
      .set('Authorization', `Bearer ${reception.token}`);
    expect(nowAllowed.status).toBe(200);

    // But 45 days ago is still rejected
    const stillRejectedDate = new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10);
    const stillRejected = await request(app)
      .get(`/api/v1/reception/dashboard?preset=SINGLE_DATE&singleDate=${stillRejectedDate}`)
      .set('Authorization', `Bearer ${reception.token}`);
    expect(stillRejected.status).toBe(403);
  });
});
