import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import { ROLES } from '../src/config/constants.js';
import User from '../src/models/User.js';
import Medicine from '../src/models/Medicine.js';
import InventoryBatch from '../src/models/InventoryBatch.js';

let replSet;
const INIT_PWD = ['123', '456'].join('');
const tokens = {};
let medicineId;

const loginWithChange = async (username, newPwd) => {
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ username, password: INIT_PWD });
  expect(loginRes.status).toBe(200);
  const changeRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
    .send({ currentPassword: INIT_PWD, newPassword: newPwd });
  expect(changeRes.status).toBe(200);
  return { token: changeRes.body.data.accessToken, user: changeRes.body.data.user };
};

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDatabase(replSet.getUri());
  await seedInitialUsers();
  await getOrCreateGlobalSettings();

  await User.create({
    username: 'dev_rec_check',
    usernameNormalized: 'dev_rec_check',
    displayName: 'Dev Verifier',
    role: ROLES.DEVELOPER,
    department: 'Engineering',
    passwordHash: await argon2.hash('DevRec!2026'),
    mustChangePassword: false,
    isActive: true,
  });

  tokens.admin = (await loginWithChange('Admin', 'AdminRec!2026')).token;
  tokens.reception = (await loginWithChange('Reception', 'RecepRec!2026')).token;
  tokens.opd = (await loginWithChange('OPD doctor', 'OpdRec!2026')).token;
  tokens.lab = (await loginWithChange('Laboratory', 'LabRec!2026')).token;
  const devRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ username: 'dev_rec_check', password: 'DevRec!2026' });
  expect(devRes.status).toBe(200);
  tokens.dev = devRes.body.data.accessToken;

  const med = await Medicine.create({
    sku: 'MED-REC-001',
    medicineName: 'Paracetamol 500 mg',
    genericName: 'Paracetamol',
    category: 'Analgesics',
    dosageForm: 'TABLET',
    strength: '500 mg',
    unit: 'TAB',
    purchasePrice: 10,
    sellingPrice: 20,
    reorderLevel: 5,
    isActive: true,
  });
  medicineId = med._id.toString();

  await InventoryBatch.create({
    medicineId: med._id,
    batchNumber: 'B-REC-001',
    expiryDate: new Date(Date.now() + 180 * 86400000),
    initialQuantity: 50,
    remainingQuantity: 50,
    unitCost: 10,
    sellingPrice: 20,
    isVerified: true,
    status: 'ACTIVE',
  });
}, 120000);

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) await replSet.stop();
});

describe('Default Admin & Developer Reception Module Access + RBAC', () => {
  let patientId;
  let visitId;
  let invoiceId;
  let receiptId;

  it('Default Admin can access Reception dashboard, register a patient, search, create visit, collect payment, and print receipt PDF', async () => {
    const dashRes = await request(app)
      .get('/api/v1/reception/dashboard')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(dashRes.status).toBe(200);

    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        fullName: 'Selamawit Girma',
        sex: 'FEMALE',
        ageYears: 29,
        phone: '0911554433',
        address: 'Addis Ababa',
      });
    expect(regRes.status).toBe(201);
    patientId = regRes.body.data.patient._id;
    visitId = regRes.body.data.visit?._id || null;
    invoiceId = regRes.body.data.invoice?._id || null;

    const searchRes = await request(app)
      .get('/api/v1/patients?q=Selamawit')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.patients.some((p) => p._id === patientId)).toBe(true);

    if (!visitId) {
      const visitRes = await request(app)
        .post('/api/v1/visits')
        .set('Authorization', `Bearer ${tokens.admin}`)
        .send({
          patientId,
          visitType: 'NEW',
          priority: 'NORMAL',
        });
      expect(visitRes.status).toBe(201);
      visitId = visitRes.body.data.visit._id;
    }

    if (!invoiceId) {
      const invRes = await request(app)
        .post('/api/v1/billing/invoices')
        .set('Authorization', `Bearer ${tokens.admin}`)
        .send({
          patientId,
          visitId,
          invoiceCategory: 'REGISTRATION_CONSULTATION',
          items: [
            {
              itemType: 'REGISTRATION',
              descriptionEn: 'New Patient Registration Card',
              quantity: 1,
              unitPrice: 100,
            },
          ],
        });
      expect(invRes.status).toBe(201);
      invoiceId = invRes.body.data.invoice._id;
    }

    receiptId = regRes.body.data.receipt?._id || null;
    const regAlreadyPaid = regRes.body.data.invoice?.status === 'PAID';
    if (!regAlreadyPaid) {
      const fullAmount = Number(regRes.body.data.invoice?.balanceAmount ?? regRes.body.data.invoice?.totalAmount ?? 100);
      const payRes = await request(app)
        .post('/api/v1/billing/payments')
        .set('Authorization', `Bearer ${tokens.admin}`)
        .set('Idempotency-Key', 'admin-rec-pay-001')
        .send({
          invoiceId,
          amount: fullAmount,
          paymentMethod: 'CASH',
        });
      expect(payRes.status, JSON.stringify(payRes.body)).toBe(201);
      receiptId = payRes.body.data.receipt._id;
    }
    expect(receiptId).toBeTruthy();

    const pdfRes = await request(app)
      .get(`/api/v1/billing/receipts/${receiptId}/pdf`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .buffer(true)
      .parse((res, cb) => {
        res.setEncoding('binary');
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => cb(null, Buffer.from(data, 'binary')));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.body.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('Default Admin can execute manual Rx entry, paid dispensing, and Walk-In Pharmacy POS sale', async () => {
    const manualRes = await request(app)
      .post('/api/v1/store/prescriptions/manual')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        patientId,
        visitId,
        prescribingDoctorName: 'Dr. External Physician',
        items: [
          {
            medicineId,
            medicineName: 'Paracetamol 500 mg',
            strength: '500 mg',
            dosage: '1 tablet',
            frequency: 'TID',
            durationDays: 3,
            quantity: 2,
            route: 'ORAL',
          },
        ],
      });
    expect(manualRes.status).toBe(201);
    const rxId = manualRes.body.data.prescription._id;
    const rxInvId = manualRes.body.data.invoice._id;

    // Pay the Rx invoice before dispensing
    const rxPay = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .set('Idempotency-Key', 'admin-rec-rx-pay-001')
      .send({
        invoiceId: rxInvId,
        amount: 40,
        paymentMethod: 'CASH',
      });
    expect(rxPay.status).toBe(201);

    const dispenseRes = await request(app)
      .post(`/api/v1/store/prescriptions/${rxId}/dispense`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .set('Idempotency-Key', 'admin-rec-disp-001')
      .send({ notes: 'Admin dispensing verification' });
    expect(dispenseRes.status).toBe(200);

    const posRes = await request(app)
      .post('/api/v1/store/pos/sales')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .set('Idempotency-Key', 'admin-rec-pos-001')
      .send({
        customerType: 'WALK_IN',
        walkInCustomerName: 'Walk-in Buyer',
        paymentMethod: 'CASH',
        items: [{ medicineId, quantity: 2 }],
      });
    expect(posRes.status).toBe(201);
  });

  it('Developer retains full Reception access while unauthorized roles remain blocked (403)', async () => {
    expect(
      (await request(app).get('/api/v1/reception/dashboard').set('Authorization', `Bearer ${tokens.dev}`)).status
    ).toBe(200);

    // Unauthorized roles (OPD_DOCTOR & LABORATORY) MUST remain blocked
    for (const badToken of [tokens.opd, tokens.lab]) {
      expect(
        (await request(app).get('/api/v1/reception/dashboard').set('Authorization', `Bearer ${badToken}`)).status
      ).toBe(403);
      expect(
        (await request(app).post('/api/v1/patients').set('Authorization', `Bearer ${badToken}`).send({
          fullName: 'Blocked Patient', sex: 'MALE', ageYears: 20, phone: '0911998877', address: 'X',
        })).status
      ).toBe(403);
      expect(
        (await request(app).post('/api/v1/store/pos/sales').set('Authorization', `Bearer ${badToken}`).set('Idempotency-Key', `blk-${Math.random()}`).send({
          customerType: 'WALK_IN', paymentMethod: 'CASH', items: [{ medicineId, quantity: 1 }],
        })).status
      ).toBe(403);
    }

    // Receptionist MUST remain blocked from Admin-only reports, profit, and Developer endpoints
    expect(
      (await request(app).get('/api/v1/admin/reports/financial?preset=ALL').set('Authorization', `Bearer ${tokens.reception}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/store/profit').set('Authorization', `Bearer ${tokens.reception}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/admin/developer').set('Authorization', `Bearer ${tokens.reception}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/admin/developer').set('Authorization', `Bearer ${tokens.admin}`)).status
    ).toBe(403);
  });
});
