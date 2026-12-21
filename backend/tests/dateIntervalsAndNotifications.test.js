import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import {
  resolveDateIntervals,
  mergeCalendarIntervals,
  dayBoundsUtc,
  getLocalYmd,
} from '../src/utils/dateFilter.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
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
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    Notification.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await getOrCreateGlobalSettings();
  await seedInitialUsers();
});

describe('Ethiopia Timezone (Africa/Addis_Ababa) Multi-Interval Date Filters & Fallback Metadata', () => {
  it('computes accurate Africa/Addis_Ababa UTC day bounds and merges overlapping/adjacent intervals', () => {
    // 2026-12-18 22:30 UTC == 2026-12-19 01:30 EAT (Africa/Addis_Ababa is UTC+3)
    const lateUtc = new Date('2026-12-18T22:30:00.000Z');
    expect(getLocalYmd(lateUtc, 'Africa/Addis_Ababa')).toBe('2026-12-19');

    const { startUtc, endUtc } = dayBoundsUtc('2026-12-19', 'Africa/Addis_Ababa');
    expect(startUtc.toISOString()).toBe('2026-12-18T21:00:00.000Z');
    expect(endUtc.toISOString()).toBe('2026-12-19T20:59:59.999Z');
    expect(lateUtc >= startUtc && lateUtc <= endUtc).toBe(true);

    const merged = mergeCalendarIntervals([
      { startDate: '2026-12-10', endDate: '2026-12-12' },
      { startDate: '2026-12-01', endDate: '2026-12-03' },
      { startDate: '2026-12-04', endDate: '2026-12-05' }, // adjacent -> merges with Dec 1-3
      { startDate: '2026-12-11', endDate: '2026-12-14' }, // overlapping -> merges with Dec 10-12
    ]);
    expect(merged).toEqual([
      { startDate: '2026-12-01', endDate: '2026-12-05' },
      { startDate: '2026-12-10', endDate: '2026-12-14' },
    ]);

    const resolved = resolveDateIntervals({
      preset: 'MULTIPLE_RANGES',
      dateRanges: '2026-12-01..2026-12-02,2026-12-15..2026-12-16',
    });
    expect(resolved.intervals).toEqual([
      { startDate: '2026-12-01', endDate: '2026-12-02' },
      { startDate: '2026-12-15', endDate: '2026-12-16' },
    ]);
    expect(resolved.utcRanges).toHaveLength(2);

    expect(() =>
      resolveDateIntervals({
        preset: 'CUSTOM_RANGE',
        startDate: '2026-12-20',
        endDate: '2026-12-10',
      })
    ).toThrow(/cannot be later/i);
  });

  it('filters patients, reception queue, OPD queue, lab/radiology requests, invoices, and stores fallback payment metadata', async () => {
    const adminAuth = await loginAs('Admin', 'AdminDate123!');
    const recAuth = await loginAs('Reception', 'RecDate123!');
    const opdAuth = await loginAs('OPD doctor', 'OpdDate123!');
    const labAuth = await loginAs('Laboratory', 'LabDate123!');

    // Create 3 patients on distinct Ethiopia local dates:
    // P1: 2026-12-02 EAT (2026-12-01T22:30:00Z -> UTC Dec 1, EAT Dec 2!)
    // P2: 2026-12-08 EAT (excluded by intervals [Dec 2..2, Dec 15..16])
    // P3: 2026-12-15 EAT
    const p1Date = new Date('2026-12-01T22:30:00.000Z');
    const p2Date = new Date('2026-12-08T10:00:00.000Z');
    const p3Date = new Date('2026-12-15T12:00:00.000Z');

    const [p1, p2, p3] = await Patient.create([
      { patientCode: 'BMC-DT-01', qrPayloadHash: 'qr-dt-01', fullName: 'Date Boundary P1', sex: 'FEMALE', ageYears: 25, phone: '0911000011', address: 'Addis', registeredBy: recAuth.user._id, createdAt: p1Date, updatedAt: p1Date },
      { patientCode: 'BMC-DT-02', qrPayloadHash: 'qr-dt-02', fullName: 'Date Middle P2', sex: 'MALE', ageYears: 35, phone: '0911000022', address: 'Addis', registeredBy: recAuth.user._id, createdAt: p2Date, updatedAt: p2Date },
      { patientCode: 'BMC-DT-03', qrPayloadHash: 'qr-dt-03', fullName: 'Date Late P3', sex: 'FEMALE', ageYears: 40, phone: '0911000033', address: 'Addis', registeredBy: recAuth.user._id, createdAt: p3Date, updatedAt: p3Date },
    ]);

    const [v1, v2, v3] = await PatientVisit.create([
      { visitNumber: 'VIS-DT-01', tokenNumber: 1, patientId: p1._id, registeredBy: recAuth.user._id, visitDateBucket: '2026-12-02', status: 'OPD_WAITING', createdAt: p1Date, updatedAt: p1Date },
      { visitNumber: 'VIS-DT-02', tokenNumber: 2, patientId: p2._id, registeredBy: recAuth.user._id, visitDateBucket: '2026-12-08', status: 'OPD_WAITING', createdAt: p2Date, updatedAt: p2Date },
      { visitNumber: 'VIS-DT-03', tokenNumber: 3, patientId: p3._id, registeredBy: recAuth.user._id, visitDateBucket: '2026-12-15', status: 'OPD_WAITING', createdAt: p3Date, updatedAt: p3Date },
    ]);

    const catLab = await TestCategory.create({ code: 'LAB-DT', nameEn: 'Hematology', nameAm: '', departmentType: 'LABORATORY' });
    const catRad = await TestCategory.create({ code: 'RAD-DT', nameEn: 'X-Ray', nameAm: '', departmentType: 'RADIOLOGY' });
    const tLab = await LaboratoryTestType.create({ categoryId: catLab._id, code: 'CBC-DT', nameEn: 'CBC', price: 300, departmentType: 'LABORATORY', isActive: true });
    const tRad = await LaboratoryTestType.create({ categoryId: catRad._id, code: 'CXR-DT', nameEn: 'Chest X-Ray', price: 450, departmentType: 'RADIOLOGY', isActive: true });

    const [inv1, inv2, inv3] = await Invoice.create([
      { invoiceNumber: 'INV-DT-01', patientId: p1._id, visitId: v1._id, invoiceCategory: 'LABORATORY', subtotalAmount: 300, totalAmount: 300, balanceAmount: 300, status: 'UNPAID', createdBy: opdAuth.user._id, createdAt: p1Date, updatedAt: p1Date },
      { invoiceNumber: 'INV-DT-02', patientId: p2._id, visitId: v2._id, invoiceCategory: 'LABORATORY', subtotalAmount: 300, totalAmount: 300, balanceAmount: 300, status: 'UNPAID', createdBy: opdAuth.user._id, createdAt: p2Date, updatedAt: p2Date },
      { invoiceNumber: 'INV-DT-03', patientId: p3._id, visitId: v3._id, invoiceCategory: 'LABORATORY', subtotalAmount: 450, totalAmount: 450, balanceAmount: 450, status: 'UNPAID', createdBy: opdAuth.user._id, createdAt: p3Date, updatedAt: p3Date },
    ]);

    await InvoiceItem.create([
      { invoiceId: inv1._id, itemType: 'LAB_TEST', referenceId: tLab._id, descriptionEn: 'CBC', quantity: 1, unitPrice: 300, lineTotal: 300 },
      { invoiceId: inv2._id, itemType: 'LAB_TEST', referenceId: tLab._id, descriptionEn: 'CBC', quantity: 1, unitPrice: 300, lineTotal: 300 },
      { invoiceId: inv3._id, itemType: 'LAB_TEST', referenceId: tRad._id, descriptionEn: 'Chest X-Ray', quantity: 1, unitPrice: 450, lineTotal: 450 },
    ]);

    const [r1, r2, r3] = await LaboratoryRequest.create([
      { requestNumber: 'LAB-DT-01', patientId: p1._id, visitId: v1._id, invoiceId: inv1._id, orderedByDoctorId: opdAuth.user._id, paymentStatus: 'UNPAID', workflowStatus: 'REQUESTED', createdAt: p1Date, updatedAt: p1Date },
      { requestNumber: 'LAB-DT-02', patientId: p2._id, visitId: v2._id, invoiceId: inv2._id, orderedByDoctorId: opdAuth.user._id, paymentStatus: 'UNPAID', workflowStatus: 'REQUESTED', createdAt: p2Date, updatedAt: p2Date },
      { requestNumber: 'LAB-DT-03', patientId: p3._id, visitId: v3._id, invoiceId: inv3._id, orderedByDoctorId: opdAuth.user._id, paymentStatus: 'UNPAID', workflowStatus: 'REQUESTED', createdAt: p3Date, updatedAt: p3Date },
    ]);

    await LaboratoryRequestItem.create([
      { labRequestId: r1._id, visitId: v1._id, testTypeId: tLab._id, testCodeSnapshot: 'CBC-DT', testNameSnapshotEn: 'CBC', departmentTypeSnapshot: 'LABORATORY', unitPriceSnapshot: 300 },
      { labRequestId: r2._id, visitId: v2._id, testTypeId: tLab._id, testCodeSnapshot: 'CBC-DT', testNameSnapshotEn: 'CBC', departmentTypeSnapshot: 'LABORATORY', unitPriceSnapshot: 300 },
      { labRequestId: r3._id, visitId: v3._id, testTypeId: tRad._id, testCodeSnapshot: 'CXR-DT', testNameSnapshotEn: 'Chest X-Ray', departmentTypeSnapshot: 'RADIOLOGY', unitPriceSnapshot: 450 },
    ]);

    // 1. Single date boundary test: 2026-12-02 EAT MUST include P1 (stored as Dec 1 22:30 UTC!)
    const ptSingle = await request(app)
      .get('/api/v1/patients?preset=SINGLE_DATE&singleDate=2026-12-02')
      .set('Authorization', `Bearer ${recAuth.token}`);
    expect(ptSingle.status).toBe(200);
    expect(ptSingle.body.data.patients.map((p) => p.patientCode)).toEqual(['BMC-DT-01']);

    // 2. Multiple disjoint intervals: [2026-12-02..2026-12-02] OR [2026-12-15..2026-12-16]
    const multiQs = 'preset=MULTIPLE_RANGES&dateRanges=2026-12-02..2026-12-02,2026-12-15..2026-12-16';

    const visitsMulti = await request(app)
      .get(`/api/v1/visits?${multiQs}`)
      .set('Authorization', `Bearer ${recAuth.token}`);
    expect(visitsMulti.status).toBe(200);
    expect(visitsMulti.body.data.visits.map((v) => v.visitNumber).sort()).toEqual(['VIS-DT-01', 'VIS-DT-03']);

    const opdMulti = await request(app)
      .get(`/api/v1/opd/queue?${multiQs}`)
      .set('Authorization', `Bearer ${opdAuth.token}`);
    expect(opdMulti.status).toBe(200);
    expect(opdMulti.body.data.visits.map((v) => v.visitNumber).sort()).toEqual(['VIS-DT-01', 'VIS-DT-03']);

    const labMulti = await request(app)
      .get(`/api/v1/lab/requests?scope=ACTIVE&${multiQs}`)
      .set('Authorization', `Bearer ${labAuth.token}`);
    expect(labMulti.status).toBe(200);
    expect(labMulti.body.data.requests.map((r) => r.requestNumber).sort()).toEqual(['LAB-DT-01', 'LAB-DT-03']);

    const radMulti = await request(app)
      .get(`/api/v1/lab/requests?scope=ACTIVE&departmentType=RADIOLOGY&${multiQs}`)
      .set('Authorization', `Bearer ${labAuth.token}`);
    expect(radMulti.status).toBe(200);
    expect(radMulti.body.data.requests.map((r) => r.requestNumber)).toEqual(['LAB-DT-03']);

    const invMulti = await request(app)
      .get(`/api/v1/billing/invoices?${multiQs}`)
      .set('Authorization', `Bearer ${recAuth.token}`);
    expect(invMulti.status).toBe(200);
    expect(invMulti.body.data.invoices.map((i) => i.invoiceNumber).sort()).toEqual(['INV-DT-01', 'INV-DT-03']);

    // 3. Invalid interval returns 400
    const badRange = await request(app)
      .get('/api/v1/lab/requests?preset=CUSTOM_RANGE&startDate=2026-12-20&endDate=2026-12-10')
      .set('Authorization', `Bearer ${labAuth.token}`);
    expect(badRange.status).toBe(400);

    // 4. Confirm payment for inv1 and verify Notification.metadata stores complete fallback toast fields
    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recAuth.token}`)
      .set('Idempotency-Key', 'meta-fallback-test-1')
      .send({ invoiceId: inv1._id, amount: 300, paymentMethod: 'CASH' });
    expect(payRes.status).toBe(201);

    const [labNotif, opdNotif] = await Promise.all([
      Notification.findOne({ recipientRole: 'LABORATORY', dedupeKey: `pay-lab:${inv1._id}` }).lean(),
      Notification.findOne({ recipientUserId: opdAuth.user._id, dedupeKey: `pay-lab-opd:${inv1._id}:${opdAuth.user._id}` }).lean(),
    ]);
    expect(labNotif?.metadata).toMatchObject({
      patientName: 'Date Boundary P1',
      patientCode: 'BMC-DT-01',
      amountPaid: 300,
      paymentStatus: 'PAID',
      invoiceCategory: 'LABORATORY',
    });
    expect(labNotif.metadata.investigationNames).toEqual(['CBC']);
    expect(opdNotif?.metadata).toMatchObject({
      patientName: 'Date Boundary P1',
      patientCode: 'BMC-DT-01',
      amountPaid: 300,
      paymentStatus: 'PAID',
    });

    // Admin can query payments across multi-ranges
    const payAdmin = await request(app)
      .get('/api/v1/billing/payments?preset=ALL')
      .set('Authorization', `Bearer ${adminAuth.token}`);
    expect(payAdmin.status).toBe(200);
    expect(payAdmin.body.data.payments).toHaveLength(1);
  }, 60000);
});
