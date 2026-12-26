import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import Setting, { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import { seedDefaultClinicRoomsAndBeds } from '../src/seeds/clinicBedsSeed.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import ClinicBed from '../src/models/ClinicBed.js';
import { ROLES, VISIT_STATUSES } from '../src/config/constants.js';

let replSet;
const users = {};
const tokens = {};
const patients = {};
const visits = {};
let beds = [];

const TEST_PWD = 'PendingPay123!';

const loginAs = async (username) => {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ username, password: TEST_PWD });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
};

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDatabase(replSet.getUri());
  const settings = await getOrCreateGlobalSettings();
  // Ensure default daily price is 400 ETB and partial payments are enabled for Scenario C
  settings.admissionDailyBedPrice = 400;
  settings.allowPartialPayments = true;
  await settings.save();

  await seedDefaultClinicRoomsAndBeds();
  const pwHash = await argon2.hash(TEST_PWD);

  const defs = [
    { key: 'admin', username: 'pend_admin', displayName: 'System Admin', role: ROLES.SYSTEM_ADMIN },
    { key: 'opd', username: 'pend_opd1', displayName: 'OPD Doctor', role: ROLES.OPD_DOCTOR },
    { key: 'rec', username: 'pend_rec1', displayName: 'Reception Cashier', role: ROLES.RECEPTIONIST },
  ];

  for (const d of defs) {
    const u = await User.create({
      username: d.username,
      usernameNormalized: d.username.toLowerCase(),
      displayName: d.displayName,
      role: d.role,
      passwordHash: pwHash,
      isActive: true,
      mustChangePassword: false,
    });
    users[d.key] = u;
    tokens[d.key] = await loginAs(d.username);
  }

  beds = await ClinicBed.find({ isActive: true }).sort({ code: 1 }).lean();
  expect(beds.length).toBeGreaterThanOrEqual(3);

  for (let i = 1; i <= 3; i += 1) {
    const p = await Patient.create({
      patientCode: `BMC-PBP00${i}`,
      fullName: `Pending Patient ${i}`,
      fullNameNormalized: `pending patient ${i}`,
      sex: i % 2 === 0 ? 'FEMALE' : 'MALE',
      ageYears: 30 + i,
      phone: `+25191188800${i}`,
      address: 'Addis Ababa',
      qrPayloadHash: `hash-pbp-00${i}`,
      registeredBy: users.rec._id,
      updatedBy: users.rec._id,
    });
    const v = await PatientVisit.create({
      visitNumber: `VIS-PBP-000${i}`,
      patientId: p._id,
      visitDateBucket: '2026-12-25',
      tokenNumber: i,
      status: VISIT_STATUSES.IN_CONSULTATION,
      assignedDoctorId: users.opd._id,
      registeredBy: users.rec._id,
    });
    patients[`p${i}`] = p;
    visits[`v${i}`] = v;
  }
}, 60000);

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) await replSet.stop();
});

describe('Pending Bed Admission Payments & Billing Consistency (Scenarios A–G)', () => {
  let adm1Id;
  let inv1Id;
  let adm2Id;
  let adm3Id;
  let inv3Id;

  it('Scenario A: Active ADMITTED patient with 400 ETB unpaid balance appears immediately in Pending Payments tab and KPI summary', async () => {
    const admitRes = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({
        visitId: String(visits.v1._id),
        bedId: String(beds[0]._id),
        durationPreset: '1_DAY',
        durationDays: 1,
        reasonForAdmission: 'Acute observation for dehydration',
      });

    expect(admitRes.status).toBe(201);
    const adm1 = admitRes.body.data.admission;
    adm1Id = adm1._id;
    inv1Id = admitRes.body.data.invoice._id;
    expect(adm1.admissionStatus).toBe('ADMITTED');
    expect(adm1.paymentStatus).toBe('PENDING');
    expect(adm1.billableDays).toBe(1);
    expect(adm1.dailyRateSnapshot).toBe(400);
    expect(adm1.totalAdmissionFee).toBe(400);
    expect(adm1.remainingBalance).toBe(400);

    // Query with status=PAYMENT_PENDING (Admin Dashboard Pending Payments tab)
    const pendingRes = await request(app)
      .get('/api/v1/admissions?status=PAYMENT_PENDING')
      .set('Authorization', `Bearer ${tokens.admin}`);

    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.data.summary.currentlyAdmittedCount).toBe(1);
    expect(pendingRes.body.data.summary.pendingPaymentCount).toBe(1);
    expect(pendingRes.body.data.summary.totalPendingBalance).toBe(400);
    expect(pendingRes.body.data.admissions).toHaveLength(1);
    expect(pendingRes.body.data.admissions[0]._id).toBe(adm1Id);
    expect(pendingRes.body.data.admissions[0].admissionStatus).toBe('ADMITTED');
    expect(pendingRes.body.data.admissions[0].remainingBalance).toBe(400);

    // Alias status=PENDING_PAYMENTS returns exact same result
    const aliasRes = await request(app)
      .get('/api/v1/admissions?status=PENDING_PAYMENTS')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(aliasRes.status).toBe(200);
    expect(aliasRes.body.data.admissions).toHaveLength(1);
    expect(aliasRes.body.data.admissions[0]._id).toBe(adm1Id);
  });

  it('Scenario B: Extending stay to 3 days recalculates to 1,200 ETB, preserves original rate even if global/room price changes, and supports Recalculate endpoint', async () => {
    // Change global default bed price to 650 ETB AFTER Patient 1 was admitted at 400 ETB
    const priceRes = await request(app)
      .patch('/api/v1/admissions/pricing')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ dailyBedPrice: 650 });
    expect(priceRes.status).toBe(200);

    // Extend stay by 2 additional days -> total 3 days @ original agreed 400 ETB/day = 1,200 ETB
    const extendRes = await request(app)
      .post(`/api/v1/admissions/${adm1Id}/extend`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({ additionalDays: 2, reason: 'Requires additional IV monitoring' });

    expect(extendRes.status).toBe(200);
    expect(extendRes.body.data.admission.billableDays).toBe(3);
    expect(extendRes.body.data.admission.dailyRateSnapshot).toBe(400);
    expect(extendRes.body.data.admission.totalAdmissionFee).toBe(1200);
    expect(extendRes.body.data.admission.remainingBalance).toBe(1200);

    // Verify Recalculate endpoint works cleanly without inflating already accurate charges
    const recalcRes = await request(app)
      .post(`/api/v1/admissions/${adm1Id}/recalculate`)
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(recalcRes.status).toBe(200);
    expect(recalcRes.body.data.admission.totalAdmissionFee).toBe(1200);
    expect(recalcRes.body.data.admission.remainingBalance).toBe(1200);

    // Pending Payments tab reflects updated 1,200 ETB balance
    const pendingRes = await request(app)
      .get('/api/v1/admissions?status=PAYMENT_PENDING')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.data.summary.pendingPaymentCount).toBe(1);
    expect(pendingRes.body.data.summary.totalPendingBalance).toBe(1200);
    expect(pendingRes.body.data.admissions[0].billableDays).toBe(3);
    expect(pendingRes.body.data.admissions[0].totalAdmissionFee).toBe(1200);
    expect(pendingRes.body.data.admissions[0].remainingBalance).toBe(1200);

    // Restore global default price back to 400 ETB via API for subsequent test scenarios
    const restoreRes = await request(app)
      .patch('/api/v1/admissions/pricing')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ dailyBedPrice: 400 });
    expect(restoreRes.status).toBe(200);
  });

  it('Scenario C: Partial payment (400 ETB of 1,200 ETB) updates status to PARTIALLY_PAID and keeps 800 ETB in Pending Payments', async () => {
    // Authorized Admin records partial deposit (400 ETB of 1,200 ETB) when partial payments are enabled
    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .set('Idempotency-Key', `pbp-partial-${adm1Id}`)
      .send({
        invoiceId: inv1Id,
        amount: 400,
        paymentMethod: 'CASH',
        notes: 'Partial deposit for 1st day',
      });

    expect(payRes.status).toBe(201);

    const pendingRes = await request(app)
      .get('/api/v1/admissions?status=PAYMENT_PENDING')
      .set('Authorization', `Bearer ${tokens.admin}`);

    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.data.summary.pendingPaymentCount).toBe(1);
    expect(pendingRes.body.data.summary.totalPendingBalance).toBe(800);
    expect(pendingRes.body.data.admissions).toHaveLength(1);
    expect(pendingRes.body.data.admissions[0].amountPaid).toBe(400);
    expect(pendingRes.body.data.admissions[0].remainingBalance).toBe(800);
    expect(pendingRes.body.data.admissions[0].paymentStatus).toBe('PARTIALLY_PAID');
  });

  it('Scenario D: Completing full payment (800 ETB) sets balance to 0, marks PAID, and removes admission from Pending Payments', async () => {
    // OPD sends admission to Reception for payment (creates locked transfer for 800 ETB)
    const sendRes = await request(app)
      .post(`/api/v1/admissions/${adm1Id}/send-to-reception`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({});
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.admission.admissionStatus).toBe('PAYMENT_PENDING');
    expect(sendRes.body.data.admission.remainingBalance).toBe(800);

    // Reception collects exact remaining balance (800 ETB)
    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${tokens.rec}`)
      .set('Idempotency-Key', `pbp-final-${adm1Id}`)
      .send({
        invoiceId: inv1Id,
        amount: 800,
        paymentMethod: 'CASH',
        notes: 'Final bed admission settlement',
      });
    expect(payRes.status).toBe(201);

    // Pending Payments tab must now be empty and KPI count/balance must be 0
    const pendingRes = await request(app)
      .get('/api/v1/admissions?status=PAYMENT_PENDING')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.data.admissions).toHaveLength(0);
    expect(pendingRes.body.data.summary.pendingPaymentCount).toBe(0);
    expect(pendingRes.body.data.summary.totalPendingBalance).toBe(0);

    // Discharge Patient 1 cleanly so bed 0 is released
    const discRes = await request(app)
      .post(`/api/v1/admissions/${adm1Id}/discharge`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({ dischargeNotes: 'Recovered' });
    expect(discRes.status).toBe(200);
    expect(discRes.body.data.admission.admissionStatus).toBe('DISCHARGED');
  });

  it('Scenario E: Discharged patient with outstanding balance via Admin Override remains visible in Pending Payments and KPIs', async () => {
    const admitRes = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({
        visitId: String(visits.v2._id),
        bedId: String(beds[1]._id),
        durationPreset: '1_DAY',
        durationDays: 1,
        reasonForAdmission: 'Overnight observation',
      });
    expect(admitRes.status).toBe(201);
    adm2Id = admitRes.body.data.admission._id;

    // Non-admin discharge blocked while unpaid
    const blockedRes = await request(app)
      .post(`/api/v1/admissions/${adm2Id}/discharge`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({});
    expect(blockedRes.status).toBe(409);
    expect(blockedRes.body.errorCode).toBe('ADMISSION_PAYMENT_REQUIRED');

    // Admin overrides discharge with mandatory reason -> bed released, balance still unpaid
    const overrideRes = await request(app)
      .post(`/api/v1/admissions/${adm2Id}/discharge`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        adminOverride: true,
        overrideReason: 'Deferred guarantor settlement authorized by clinic director',
      });
    expect(overrideRes.status).toBe(200);
    expect(overrideRes.body.data.admission.admissionStatus).toBe('DISCHARGED');
    expect(overrideRes.body.data.admission.remainingBalance).toBe(400);
    expect(overrideRes.body.data.bed.status).toBe('AVAILABLE');

    // Discharged-with-balance admission MUST still appear in Pending Payments!
    const pendingRes = await request(app)
      .get('/api/v1/admissions?status=PAYMENT_PENDING')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.data.summary.currentlyAdmittedCount).toBe(0);
    expect(pendingRes.body.data.summary.pendingPaymentCount).toBe(1);
    expect(pendingRes.body.data.summary.totalPendingBalance).toBe(400);
    expect(pendingRes.body.data.admissions).toHaveLength(1);
    expect(pendingRes.body.data.admissions[0]._id).toBe(adm2Id);
    expect(pendingRes.body.data.admissions[0].admissionStatus).toBe('DISCHARGED');
  });

  it('Scenario F: Summary KPI cards, Admin Overview API, and Pending Payments table rows are 100% mathematically consistent', async () => {
    // Admit Patient 3 for 2 days = 800 ETB unpaid (active ADMITTED)
    const admit3Res = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({
        visitId: String(visits.v3._id),
        bedId: String(beds[2]._id),
        durationPreset: '2_DAYS',
        durationDays: 2,
        reasonForAdmission: 'Two-day inpatient care',
      });
    expect(admit3Res.status).toBe(201);
    adm3Id = admit3Res.body.data.admission._id;
    inv3Id = admit3Res.body.data.invoice._id;

    const [pendingRes, overviewRes] = await Promise.all([
      request(app)
        .get('/api/v1/admissions?status=PAYMENT_PENDING')
        .set('Authorization', `Bearer ${tokens.admin}`),
      request(app)
        .get('/api/v1/admissions/overview')
        .set('Authorization', `Bearer ${tokens.admin}`),
    ]);

    expect(pendingRes.status).toBe(200);
    expect(overviewRes.status).toBe(200);

    const rows = pendingRes.body.data.admissions;
    const summary = pendingRes.body.data.summary;
    const overview = overviewRes.body.data;

    // 2 unpaid admissions: Patient 2 (DISCHARGED, 400 ETB) + Patient 3 (ADMITTED, 800 ETB) = 1,200 ETB
    const sumRowBalances = rows.reduce((acc, r) => acc + Number(r.remainingBalance || 0), 0);
    expect(rows).toHaveLength(2);
    expect(summary.pendingPaymentCount).toBe(rows.length);
    expect(summary.totalPendingBalance).toBe(sumRowBalances);
    expect(sumRowBalances).toBe(1200);

    // Overview endpoint matches Admissions Dashboard KPIs 1:1
    expect(overview.pendingAdmissionPayments).toBe(summary.pendingPaymentCount);
    expect(overview.pendingAdmissionBalance).toBe(summary.totalPendingBalance);
    expect(overview.activeAdmissions).toBe(summary.currentlyAdmittedCount);
    expect(overview.activeAdmissions).toBe(1);
  });

  it('Scenario G: Receptionist Cashier queue displays matching BED_ADMISSION invoices and collecting payment syncs Pending Payments immediately', async () => {
    // Receptionist fetches pending BED_ADMISSION invoices
    const cashierRes = await request(app)
      .get('/api/v1/billing/invoices?category=BED_ADMISSION&status=UNPAID')
      .set('Authorization', `Bearer ${tokens.rec}`);

    expect(cashierRes.status).toBe(200);
    const invList = cashierRes.body.data.invoices || [];
    const inv3 = invList.find((inv) => String(inv._id) === String(inv3Id));
    expect(inv3).toBeTruthy();
    expect(inv3.totalAmount).toBe(800);
    expect(inv3.balanceAmount).toBe(800);

    // Receptionist collects full 800 ETB payment on Patient 3's bed admission invoice
    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${tokens.rec}`)
      .set('Idempotency-Key', `pbp-full-${adm3Id}`)
      .send({
        invoiceId: inv3Id,
        amount: 800,
        paymentMethod: 'CASH',
        notes: 'Full bed admission payment at cashier',
      });
    expect(payRes.status).toBe(201);

    // Pending Payments table & KPIs drop immediately from 2 (1,200 ETB) to 1 (400 ETB, only Patient 2 left)
    const afterRes = await request(app)
      .get('/api/v1/admissions?status=PAYMENT_PENDING')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(afterRes.status).toBe(200);
    expect(afterRes.body.data.admissions).toHaveLength(1);
    expect(afterRes.body.data.admissions[0]._id).toBe(adm2Id);
    expect(afterRes.body.data.summary.pendingPaymentCount).toBe(1);
    expect(afterRes.body.data.summary.totalPendingBalance).toBe(400);

    // Verify Patient 3 admission detail shows PAID and 0 remaining balance
    const detailRes = await request(app)
      .get(`/api/v1/admissions/${adm3Id}`)
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.admission.paymentStatus).toBe('PAID');
    expect(detailRes.body.data.admission.remainingBalance).toBe(0);
    expect(detailRes.body.data.payments).toHaveLength(1);
  });
});
