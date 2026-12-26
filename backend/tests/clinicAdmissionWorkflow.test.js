import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import { seedDefaultClinicRoomsAndBeds } from '../src/seeds/clinicBedsSeed.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import ClinicBed from '../src/models/ClinicBed.js';
import Admission from '../src/models/Admission.js';
import Invoice from '../src/models/Invoice.js';
import Prescription from '../src/models/Prescription.js';
import { ROLES, VISIT_STATUSES } from '../src/config/constants.js';
import { calculateBillableDays } from '../src/services/admission.service.js';

let replSet;
const users = {};
const tokens = {};
let patientA;
let visitA;
let patientB;
let visitB;
let bed1;
let bed2;

const TEST_PWD = 'ClinicAdm123!';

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
  await getOrCreateGlobalSettings();
  await seedDefaultClinicRoomsAndBeds();
  const pwHash = await argon2.hash(TEST_PWD);

  const defs = [
    { key: 'admin', username: 'adm_admin', displayName: 'Clinic Admin', role: ROLES.SYSTEM_ADMIN },
    { key: 'opd', username: 'adm_opd1', displayName: 'OPD Doctor 1', role: ROLES.OPD_DOCTOR },
    { key: 'rec', username: 'adm_rec1', displayName: 'Reception 1', role: ROLES.RECEPTIONIST },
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

  const beds = await ClinicBed.find({ isActive: true }).sort({ code: 1 }).lean();
  bed1 = beds[0];
  bed2 = beds[1];

  patientA = await Patient.create({
    patientCode: 'BMC-ADM001',
    fullName: 'Inpatient Alpha',
    fullNameNormalized: 'inpatient alpha',
    sex: 'MALE',
    ageYears: 40,
    phone: '+251911777001',
    address: 'Addis Ababa',
    qrPayloadHash: 'hash-adm-001',
    registeredBy: users.rec._id,
    updatedBy: users.rec._id,
  });
  visitA = await PatientVisit.create({
    visitNumber: 'VIS-ADM-0001',
    patientId: patientA._id,
    visitDateBucket: '2026-12-25',
    tokenNumber: 1,
    status: VISIT_STATUSES.IN_CONSULTATION,
    assignedDoctorId: users.opd._id,
    registeredBy: users.rec._id,
  });

  patientB = await Patient.create({
    patientCode: 'BMC-ADM002',
    fullName: 'Inpatient Beta',
    fullNameNormalized: 'inpatient beta',
    sex: 'FEMALE',
    ageYears: 29,
    phone: '+251911777002',
    address: 'Addis Ababa',
    qrPayloadHash: 'hash-adm-002',
    registeredBy: users.rec._id,
    updatedBy: users.rec._id,
  });
  visitB = await PatientVisit.create({
    visitNumber: 'VIS-ADM-0002',
    patientId: patientB._id,
    visitDateBucket: '2026-12-25',
    tokenNumber: 2,
    status: VISIT_STATUSES.IN_CONSULTATION,
    assignedDoctorId: users.opd._id,
    registeredBy: users.rec._id,
  });
}, 60000);

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) await replSet.stop();
});

describe('Clinic Admission & Bed Assignment End-to-End Workflows (Test Cases A–F)', () => {
  let admissionAId;
  let invoiceAId;

  it('calculates 24-hour billable days and late-discharge grace window accurately', () => {
    const start = new Date('2026-12-25T08:00:00Z');
    expect(calculateBillableDays({ admittedAt: start, targetEndAt: new Date('2026-12-26T08:00:00Z'), graceMinutes: 60 })).toBe(1);
    expect(calculateBillableDays({ admittedAt: start, targetEndAt: new Date('2026-12-26T08:45:00Z'), graceMinutes: 60 })).toBe(1);
    expect(calculateBillableDays({ admittedAt: start, targetEndAt: new Date('2026-12-26T09:15:00Z'), graceMinutes: 60 })).toBe(2);
    expect(calculateBillableDays({ admittedAt: start, targetEndAt: new Date('2026-12-28T08:00:00Z'), graceMinutes: 60 })).toBe(3);
  });

  it('Test Case A: 1-day admission sets 400 ETB pending fee, marks bed OCCUPIED, and prevents double booking', async () => {
    const startIso = '2026-12-25T08:00:00.000Z';
    const res = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({
        patientId: String(patientA._id),
        visitId: String(visitA._id),
        bedId: String(bed1._id),
        durationPreset: '1_DAY',
        admittedAt: startIso,
        reasonForAdmission: 'Acute dehydration requiring IV fluids',
        admissionNotes: 'Monitor vitals q4h',
      })
      .expect(201);

    const { admission, invoice, bed } = res.body.data;
    admissionAId = admission._id;
    invoiceAId = invoice._id;

    expect(admission.billableDays).toBe(1);
    expect(admission.dailyRateSnapshot).toBe(400);
    expect(admission.totalAdmissionFee).toBe(400);
    expect(admission.remainingBalance).toBe(400);
    expect(admission.paymentStatus).toBe('PENDING');
    expect(admission.admissionStatus).toBe('ADMITTED');
    expect(invoice.invoiceCategory).toBe('BED_ADMISSION');
    expect(invoice.totalAmount).toBe(400);
    expect(bed.status).toBe('OCCUPIED');

    // Double-booking attempt on bed1 MUST fail with 409 BED_UNAVAILABLE
    const dupRes = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({
        patientId: String(patientB._id),
        visitId: String(visitB._id),
        bedId: String(bed1._id),
        durationPreset: '1_DAY',
        reasonForAdmission: 'Attempt double booking',
      })
      .expect(409);
    expect(dupRes.body.errorCode).toBe('BED_UNAVAILABLE');
  });

  it('Test Case B & C: extends stay to 2 days (800 ETB) and 3 days (1,200 ETB) without duplicate invoices', async () => {
    const ext2 = await request(app)
      .post(`/api/v1/admissions/${admissionAId}/extend`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({ additionalDays: 1, reason: 'Needs second day IV therapy' })
      .expect(200);

    expect(ext2.body.data.admission.billableDays).toBe(2);
    expect(ext2.body.data.admission.totalAdmissionFee).toBe(800);
    expect(ext2.body.data.additionalFee).toBe(400);
    expect(ext2.body.data.admission.remainingBalance).toBe(800);

    const ext3 = await request(app)
      .post(`/api/v1/admissions/${admissionAId}/extend`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({ additionalDays: 1, reason: 'Needs third day observation' })
      .expect(200);

    expect(ext3.body.data.admission.billableDays).toBe(3);
    expect(ext3.body.data.admission.totalAdmissionFee).toBe(1200);
    expect(ext3.body.data.admission.remainingBalance).toBe(1200);
    expect(ext3.body.data.admission.extensionHistory).toHaveLength(2);

    // Strictly ONE BED_ADMISSION invoice exists (zero duplicate billing)
    const invCount = await Invoice.countDocuments({
      visitId: visitA._id,
      invoiceCategory: 'BED_ADMISSION',
    });
    expect(invCount).toBe(1);
  });

  it('Test Case F: allows creating an additional prescription during admission linked to admissionId without closing visit', async () => {
    const rxRes = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({
        patientId: String(patientA._id),
        visitId: String(visitA._id),
        prescriptionMethod: 'EXTERNAL_MANUAL',
        clinicalNotes: 'Inpatient follow-up medication',
        items: [
          {
            medicineName: 'Amoxicillin 500mg',
            dosage: '1 capsule',
            frequency: 'TID',
            durationDays: 5,
            quantity: 15,
            route: 'ORAL',
          },
        ],
      })
      .expect(201);

    const rxDoc = await Prescription.findById(rxRes.body.data.prescription._id).lean();
    expect(String(rxDoc.admissionId)).toBe(String(admissionAId));
    expect(String(rxDoc.patientId)).toBe(String(patientA._id));

    const freshVisit = await PatientVisit.findById(visitA._id).lean();
    expect(freshVisit.status).toBe(VISIT_STATUSES.ADMITTED);
  });

  it('Admin rate change to 550 ETB applies to future admissions only, preserving 400 ETB snapshot on Admission A', async () => {
    await request(app)
      .patch('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ bedAdmissionDailyFee: 550 })
      .expect(200);

    const admA = await Admission.findById(admissionAId).lean();
    expect(admA.dailyRateSnapshot).toBe(400);
    expect(admA.totalAdmissionFee).toBe(1200);

    // New admission B picks up 550 ETB/day dynamically
    const admBRes = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({
        patientId: String(patientB._id),
        visitId: String(visitB._id),
        bedId: String(bed2._id),
        durationPreset: '1_DAY',
        reasonForAdmission: 'Post-procedure observation',
      })
      .expect(201);
    expect(admBRes.body.data.admission.dailyRateSnapshot).toBe(550);
    expect(admBRes.body.data.admission.totalAdmissionFee).toBe(550);

    // Restore default 400 ETB for clean state
    await request(app)
      .patch('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ bedAdmissionDailyFee: 400 })
      .expect(200);
  });

  it('Test Case D & E: blocks discharge while unpaid, settles at Reception with receipt, then confirms discharge and releases bed', async () => {
    // 1. Send Admission A to Reception for bed admission payment (use expectedDischargeAt as actualDischargeAt so no extra late day)
    const sendRes = await request(app)
      .post(`/api/v1/admissions/${admissionAId}/send-to-reception`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({ actualDischargeAt: '2026-12-28T08:00:00.000Z' })
      .expect(200);
    expect(sendRes.body.data.admission.admissionStatus).toBe('PAYMENT_PENDING');
    expect(sendRes.body.data.admission.remainingBalance).toBe(1200);

    // 2. Discharge MUST be blocked while balance > 0 for OPD Doctor
    const blockedRes = await request(app)
      .post(`/api/v1/admissions/${admissionAId}/discharge`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({ actualDischargeAt: '2026-12-28T08:00:00.000Z' })
      .expect(409);
    expect(blockedRes.body.errorCode).toBe('ADMISSION_PAYMENT_REQUIRED');

    // 3. Reception lists BED_ADMISSION invoice with admission details
    const invListRes = await request(app)
      .get('/api/v1/billing/invoices?category=BED_ADMISSION')
      .set('Authorization', `Bearer ${tokens.rec}`)
      .expect(200);
    const matchingInv = invListRes.body.data.invoices.find((i) => String(i._id) === String(invoiceAId));
    expect(matchingInv).toBeTruthy();
    expect(matchingInv.admission.admissionNumber).toBe(sendRes.body.data.admission.admissionNumber);

    // 4. Reception collects 1,200 ETB payment -> official receipt issued, admission PAID, bed STILL OCCUPIED until discharge
    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${tokens.rec}`)
      .set('Idempotency-Key', `adm-pay-${admissionAId}`)
      .send({
        invoiceId: String(invoiceAId),
        amount: 1200,
        paymentMethod: 'CASH',
      })
      .expect(201);
    expect(payRes.body.data.receipt.receiptNumber).toBeTruthy();
    expect(payRes.body.data.invoice.status).toBe('PAID');

    const paidAdm = await Admission.findById(admissionAId).lean();
    expect(paidAdm.paymentStatus).toBe('PAID');
    expect(paidAdm.admissionStatus).toBe('PAID');
    expect(paidAdm.remainingBalance).toBe(0);

    const bedBeforeDischarge = await ClinicBed.findById(bed1._id).lean();
    expect(bedBeforeDischarge.status).toBe('OCCUPIED');

    // 5. Confirm discharge -> DISCHARGED + bed released to AVAILABLE + history preserved
    const disRes = await request(app)
      .post(`/api/v1/admissions/${admissionAId}/discharge`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({
        actualDischargeAt: '2026-12-28T08:00:00.000Z',
        dischargeNotes: 'Recovered well; discharged home.',
      })
      .expect(200);
    expect(disRes.body.data.admission.admissionStatus).toBe('DISCHARGED');
    expect(disRes.body.data.admission.actualDischargeAt).toBeTruthy();
    expect(disRes.body.data.bed.status).toBe('AVAILABLE');
    expect(disRes.body.data.bed.currentAdmissionId).toBeNull();
  });
});
