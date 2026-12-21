import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Refund from '../src/models/Refund.js';
import Receipt from '../src/models/Receipt.js';
import Counter from '../src/models/Counter.js';
import Setting, { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import Medicine from '../src/models/Medicine.js';
import InventoryBatch from '../src/models/InventoryBatch.js';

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
  if (replSet) {
    await replSet.stop();
  }
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Patient.deleteMany({}),
    PatientVisit.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Refund.deleteMany({}),
    Receipt.deleteMany({}),
    Counter.deleteMany({}),
    Setting.deleteMany({}),
    Medicine.deleteMany({}),
    InventoryBatch.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
});

describe('Phase 3 Patient Registration, Returning Visits, Queue, Cashier, Receipts & Stock', () => {
  it('registers a patient with unique ID, prevents duplicates, supports returning visits & queue transitions', async () => {
    const receptionToken = await loginAs('Reception', 'Reception2026');
    const doctorToken = await loginAs('OPD doctor', 'Doctor2026');
    const labToken = await loginAs('Laboratory', 'LabPass2026');

    // Lab role cannot register patient
    const forbiddenReg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        firstName: 'Hanna',
        lastName: 'Bekele',
        sex: 'FEMALE',
        ageYears: 29,
        phone: '0911223344',
        address: 'Bole, Addis Ababa',
      });
    expect(forbiddenReg.status).toBe(403);

    // Register patient -> BMC-000001 + Visit #1 + Token #1 + Invoice
    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        firstName: 'Hanna',
        middleName: 'Tadesse',
        lastName: 'Bekele',
        sex: 'FEMALE',
        ageYears: 29,
        phone: '+251 911 223 344',
        address: 'Bole Sub-City, Addis Ababa',
        chiefComplaint: 'Fever and headache',
      });

    expect(regRes.status).toBe(201);
    const patient = regRes.body.data.patient;
    const visit1 = regRes.body.data.visit;
    expect(patient.patientCode).toBe('BMC-000001');
    expect(visit1.tokenNumber).toBe(1);
    expect(visit1.status).toBe('OPD_WAITING');

    // Duplicate registration blocked
    const dupRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        firstName: 'Hanna',
        middleName: 'Tadesse',
        lastName: 'Bekele',
        sex: 'FEMALE',
        ageYears: 29,
        phone: '0911223344'.replace(/^0/, '+251'),
        address: 'Bole',
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.errorCode).toBe('DUPLICATE_PATIENT');

    // Search by Patient ID, name, and phone
    for (const q of ['BMC-000001', 'Hanna', '911223344']) {
      const searchRes = await request(app)
        .get(`/api/v1/patients?q=${encodeURIComponent(q)}`)
        .set('Authorization', `Bearer ${receptionToken}`);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data.patients.length).toBe(1);
      expect(searchRes.body.data.patients[0]._id).toBe(patient._id);
    }

    // Create returning second visit linked to exact same permanent patientId
    const visit2Res = await request(app)
      .post('/api/v1/visits')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        patientId: patient._id,
        visitType: 'FOLLOW_UP',
        priority: 'URGENT',
        chiefComplaint: 'Follow-up review',
      });
    expect(visit2Res.status).toBe(201);
    expect(visit2Res.body.data.visit.tokenNumber).toBe(2);
    expect(visit2Res.body.data.visit.patientId).toBe(patient._id);

    // Patient profile shows both visits
    const profileRes = await request(app)
      .get(`/api/v1/patients/${patient._id}`)
      .set('Authorization', `Bearer ${receptionToken}`);
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.data.visits.length).toBe(2);

    // QR Card PDF generation
    const qrPdfRes = await request(app)
      .get(`/api/v1/patients/${patient._id}/qr-card?format=pdf`)
      .set('Authorization', `Bearer ${receptionToken}`);
    expect(qrPdfRes.status).toBe(200);
    expect(qrPdfRes.headers['content-type']).toContain('application/pdf');

    // Reception cannot transition visit to IN_CONSULTATION; OPD Doctor can
    const recOpdAttempt = await request(app)
      .patch(`/api/v1/visits/${visit1._id}/status`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ status: 'IN_CONSULTATION' });
    expect(recOpdAttempt.status).toBe(403);

    const docAccept = await request(app)
      .patch(`/api/v1/visits/${visit1._id}/status`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ status: 'IN_CONSULTATION' });
    expect(docAccept.status).toBe(200);
    expect(docAccept.body.data.visit.status).toBe('IN_CONSULTATION');
  });

  it('processes transactional cashier payments, idempotency, overpayment/partial-payment rules, receipts PDF & Admin reversals', async () => {
    const adminToken = await loginAs('Admin', 'Admin2026');
    const receptionToken = await loginAs('Reception', 'Reception2026');
    const doctorToken = await loginAs('OPD doctor', 'Doctor2026');

    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        firstName: 'Dawit',
        lastName: 'Mekonnen',
        sex: 'MALE',
        ageYears: 35,
        phone: '0922334455',
        address: 'Yeka, Addis Ababa',
      });

    const invoice = regRes.body.data.invoice;
    expect(invoice.totalAmount).toBe(300); // 100 reg + 200 consult
    expect(invoice.status).toBe('UNPAID');

    // Doctor cannot collect payments
    const docPay = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${doctorToken}`)
      .set('Idempotency-Key', 'pay-doc-forbidden-001')
      .send({
        invoiceId: invoice._id,
        amount: 300,
        paymentMethod: 'CASH',
      });
    expect(docPay.status).toBe(403);

    // Partial payment rejected when allowPartialPayments is false
    const partialDenied = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'pay-partial-denied-001')
      .send({
        invoiceId: invoice._id,
        amount: 100,
        paymentMethod: 'CASH',
      });
    expect(partialDenied.status).toBe(409);
    expect(partialDenied.body.errorCode).toBe('PARTIAL_PAYMENT_NOT_ALLOWED');

    // Overpayment rejected
    const overpayDenied = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'pay-overpay-denied-001')
      .send({
        invoiceId: invoice._id,
        amount: 500,
        paymentMethod: 'CASH',
      });
    expect(overpayDenied.status).toBe(409);
    expect(overpayDenied.body.errorCode).toBe('OVERPAYMENT_BLOCKED');

    // Valid full payment with Idempotency-Key
    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'pay-valid-full-0001')
      .send({
        invoiceId: invoice._id,
        amount: 300,
        paymentMethod: 'TELEBIRR',
        externalTransactionRef: 'TLB-998877',
      });
    expect(payRes.status).toBe(201);
    expect(payRes.body.data.invoice.status).toBe('PAID');
    expect(payRes.body.data.invoice.balanceAmount).toBe(0);
    const receiptId = payRes.body.data.receipt._id;
    const paymentId = payRes.body.data.payment._id;

    // Duplicate payment with same Idempotency-Key replays existing payment cleanly
    const replayRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'pay-valid-full-0001')
      .send({
        invoiceId: invoice._id,
        amount: 300,
        paymentMethod: 'TELEBIRR',
      });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.idempotentReplay).toBe(true);
    expect(await Payment.countDocuments({ invoiceId: invoice._id })).toBe(1);

    // Receipt PDF generation
    const pdfRes = await request(app)
      .get(`/api/v1/billing/receipts/${receiptId}/pdf`)
      .set('Authorization', `Bearer ${receptionToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');

    // Receptionist cannot reverse completed payment; Admin can create Refund reversal record
    const recReverse = await request(app)
      .post(`/api/v1/billing/payments/${paymentId}/reverse`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'rev-rec-denied-001')
      .send({ reason: 'Entered wrong method' });
    expect(recReverse.status).toBe(403);

    const adminReverse = await request(app)
      .post(`/api/v1/billing/payments/${paymentId}/reverse`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', 'rev-admin-ok-001')
      .send({ reason: 'Patient billing correction approved' });
    expect(adminReverse.status).toBe(201);
    expect(adminReverse.body.data.invoice.status).toBe('REFUNDED');
    expect(await Payment.countDocuments({ _id: paymentId })).toBe(1); // Never deleted!
  });

  it('provides read-only stock overview with category filtering and low-stock/near-expiry warnings', async () => {
    const receptionToken = await loginAs('Reception', 'Reception2026');

    const med = await Medicine.create({
      sku: 'MED-AMOX-500',
      genericName: 'Amoxicillin',
      brandName: 'Amoxil',
      category: 'Antibiotics',
      dosageForm: 'CAPSULE',
      strength: '500mg',
      unit: 'CAP',
      sellingPrice: 12.5,
      reorderLevel: 50,
    });

    await InventoryBatch.create({
      medicineId: med._id,
      batchNumber: 'BATCH-01',
      expiryDate: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000), // 20 days -> NEAR_EXPIRY
      initialQuantity: 30,
      remainingQuantity: 30, // <= 50 -> LOW_STOCK
      unitCost: 8,
    });

    const res = await request(app)
      .get('/api/v1/stock/overview?category=Antibiotics&warningOnly=true')
      .set('Authorization', `Bearer ${receptionToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.items.length).toBe(1);
    expect(res.body.data.items[0].availableQuantity).toBe(30);
    expect(res.body.data.items[0].warnings).toEqual(
      expect.arrayContaining(['LOW_STOCK', 'NEAR_EXPIRY'])
    );
  });
});
