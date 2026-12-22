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
import PatientTransferEvent from '../src/models/PatientTransferEvent.js';
import UltrasoundRequest from '../src/models/UltrasoundRequest.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import AuditLog from '../src/models/AuditLog.js';
import Counter from '../src/models/Counter.js';
import { isPaymentTriggerTransfer } from '../src/utils/transferHighlight.js';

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
    Patient.deleteMany({}),
    PatientVisit.deleteMany({}),
    PatientTransferEvent.deleteMany({}),
    UltrasoundRequest.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    AuditLog.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  const s = await getOrCreateGlobalSettings();
  // Enable partial payments globally to prove transferred payments STILL stay locked for Receptionists!
  s.allowPartialPayments = true;
  await s.save();
});

describe('Transfer Reason Highlight & Backend Payment Amount Lock', () => {
  it('distinguishes payment-triggering transfers from settled/paid confirmations', () => {
    expect(
      isPaymentTriggerTransfer({
        workflowStatus: 'PENDING_PAYMENT',
        reason: 'Ultrasound payment required (500.00 ETB)',
      })
    ).toBe(true);
    expect(
      isPaymentTriggerTransfer({
        workflowStatus: 'NEW_ARRIVAL',
        reason: 'Pending laboratory payment (300 ETB · INV-1)',
      })
    ).toBe(true);
    expect(
      isPaymentTriggerTransfer({
        workflowStatus: 'PAID',
        reason: 'Ultrasound Paid (500.00 ETB): Abdominal Ultrasound',
      })
    ).toBe(false);
    expect(
      isPaymentTriggerTransfer({
        workflowStatus: 'WAITING',
        reason: 'Lab payment confirmed (INV-1) — sample collection authorized',
      })
    ).toBe(false);
    expect(
      isPaymentTriggerTransfer({
        workflowStatus: 'RESULTS_READY',
        reason: 'Lab report finalized (LAB-1): Ready for review',
      })
    ).toBe(false);
  });

  it('locks transferred payment amount on backend even when allowPartialPayments is true and updates transfer to PAID', async () => {
    const { token: recToken } = await loginAs('Reception', 'RecTestPass1!');
    const { token: opdToken, user: opdUser } = await loginAs('OPD doctor', 'OpdTestPass1!');

    // 1. Register patient & send to OPD
    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'lock-test-reg-1')
      .send({
        fullName: 'Abebe Tesfaye',
        sex: 'MALE',
        ageYears: 34,
        phone: '+251911223344',
        address: 'Bole',
        chiefComplaint: 'Abdominal pain',
        assignedDoctorId: opdUser._id,
        priority: 'NORMAL',
        includeRegistrationFee: true,
        includeConsultationFee: false,
        collectRegistrationPayment: { paymentMethod: 'CASH', amount: 100 },
      });
    expect(regRes.status).toBe(201);
    const visitId = regRes.body.data.visit._id;

    // 2. OPD Doctor sees latest transfer reason via /transfers/visit/:visitId
    const opdTrRes = await request(app)
      .get(`/api/v1/transfers/visit/${visitId}`)
      .set('Authorization', `Bearer ${opdToken}`);
    expect(opdTrRes.status).toBe(200);
    expect(opdTrRes.body.data.transfer).toBeTruthy();
    expect(opdTrRes.body.data.transfer.isPaymentRequired).toBe(false);
    expect(opdTrRes.body.data.transfer.reason).toContain('queued to OPD');

    // 3. OPD sends patient to Reception for Ultrasound Payment (500 ETB)
    const usRes = await request(app)
      .post('/api/v1/opd/ultrasound-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        visitId,
        examinationType: 'Abdominal Ultrasound',
        clinicalIndication: 'RUQ tenderness',
      });
    expect(usRes.status).toBe(201);
    const invoiceId = usRes.body.data.invoice._id;
    expect(Number(usRes.body.data.invoice.totalAmount)).toBe(500);

    // 4. Reception arrivals feed contains authoritative locked amount + structured metadata
    const arrRes = await request(app)
      .get('/api/v1/transfers/arrivals?department=RECEPTION')
      .set('Authorization', `Bearer ${recToken}`);
    expect(arrRes.status).toBe(200);
    const payArrival = arrRes.body.data.newArrivals.find(
      (t) => t.metadata?.reasonCode === 'ULTRASOUND_PAYMENT'
    );
    expect(payArrival).toBeTruthy();
    expect(payArrival.isPaymentRequired).toBe(true);
    expect(payArrival.isPaymentLocked).toBe(true);
    expect(payArrival.authoritativeAmount).toBe(500);
    expect(payArrival.metadata.paymentLocked).toBe(true);

    // 5. Invoice details endpoint exposes paymentTransfer + isAmountLocked
    const invDetailsRes = await request(app)
      .get(`/api/v1/billing/invoices/${invoiceId}`)
      .set('Authorization', `Bearer ${recToken}`);
    expect(invDetailsRes.status).toBe(200);
    expect(invDetailsRes.body.data.isAmountLocked).toBe(true);
    expect(invDetailsRes.body.data.authoritativeAmount).toBe(500);
    expect(invDetailsRes.body.data.paymentTransfer).toBeTruthy();

    // 6. Receptionist tries to pay LESS (250 ETB) despite allowPartialPayments=true -> BLOCKED 403
    const lowerTamper = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'tamper-lower-250')
      .send({ invoiceId, amount: 250, paymentMethod: 'CASH' });
    expect(lowerTamper.status).toBe(403);
    expect(lowerTamper.body.errorCode).toBe('PAYMENT_AMOUNT_LOCKED');

    // 7. Receptionist tries to pay MORE (600 ETB) -> BLOCKED 403
    const higherTamper = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'tamper-higher-600')
      .send({ invoiceId, amount: 600, paymentMethod: 'CASH' });
    expect(higherTamper.status).toBe(403);
    expect(higherTamper.body.errorCode).toBe('PAYMENT_AMOUNT_LOCKED');

    // Verify tamper attempts were recorded in AuditLog
    const tamperLogs = await AuditLog.find({ action: 'PAYMENT_AMOUNT_TAMPER_BLOCKED' }).lean();
    expect(tamperLogs.length).toBe(2);
    expect(tamperLogs.map((l) => l.metadata.attemptedAmount).sort()).toEqual([250, 600]);

    // 8. Exact authoritative amount (500 ETB) succeeds and settles transfer to PAID
    const okPay = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'valid-us-pay-500')
      .send({ invoiceId, amount: 500, paymentMethod: 'CASH' });
    expect(okPay.status).toBe(201);
    expect(okPay.body.data.invoice.status).toBe('PAID');

    const settledTransfer = await PatientTransferEvent.findById(payArrival._id).lean();
    expect(settledTransfer.workflowStatus).toBe('PAID');
    expect(settledTransfer.isNewArrival).toBe(false);
    expect(settledTransfer.metadata.requiresPayment).toBe(false);
    expect(settledTransfer.reason).toContain('Ultrasound payment required'); // audit reason preserved
  });
});
