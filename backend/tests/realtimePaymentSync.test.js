import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import * as socketConfig from '../src/config/socket.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import Consultation from '../src/models/Consultation.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import Notification from '../src/models/Notification.js';
import PatientTransferEvent from '../src/models/PatientTransferEvent.js';
import AuditLog from '../src/models/AuditLog.js';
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
  vi.restoreAllMocks();
  await disconnectDatabase();
  if (replSet) await replSet.stop();
});

beforeEach(async () => {
  vi.restoreAllMocks();
  await Promise.all([
    User.deleteMany({}),
    Patient.deleteMany({}),
    PatientVisit.deleteMany({}),
    Consultation.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    Notification.deleteMany({}),
    PatientTransferEvent.deleteMany({}),
    AuditLog.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await getOrCreateGlobalSettings();
  await seedInitialUsers();
});

describe('Real-Time Payment Synchronization & Scoped Socket Emissions', () => {
  it('emits enriched room-scoped payment:confirmed + queue:updated ONLY on fresh commit, creates Lab & OPD notifications, ignores failed/duplicate replays, and isolates patients', async () => {
    const recAuth = await loginAs('Reception', 'RecSync123!');
    const opdAuth = await loginAs('OPD doctor', 'OpdSync123!');
    const labAuth = await loginAs('Laboratory', 'LabSync123!');

    const category = await TestCategory.create({
      code: 'HEM-SYNC',
      nameEn: 'Hematology',
      nameAm: 'ደም',
      departmentType: 'LABORATORY',
    });
    const testCbc = await LaboratoryTestType.create({
      categoryId: category._id,
      code: 'CBC-SYNC',
      nameEn: 'Complete Blood Count',
      nameAm: 'CBC',
      price: 300,
      departmentType: 'LABORATORY',
      isActive: true,
    });
    const testMalaria = await LaboratoryTestType.create({
      categoryId: category._id,
      code: 'BF-SYNC',
      nameEn: 'Blood Film (Malaria)',
      nameAm: 'ወባ',
      price: 60,
      departmentType: 'LABORATORY',
      isActive: true,
    });

    // Register Patient A and Patient B
    const regA = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({
        fullName: 'Realtime Alpha Patient',
        sex: 'FEMALE',
        ageYears: 31,
        phone: '0911220001',
        address: 'Addis',
        createInitialVisit: true,
        includeRegistrationFee: false,
        includeConsultationFee: false,
      });
    expect(regA.status).toBe(201);
    const patientA = regA.body.data.patient;
    const visitA = regA.body.data.visit;

    const regB = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({
        fullName: 'Realtime Beta Patient',
        sex: 'MALE',
        ageYears: 45,
        phone: '0911220002',
        address: 'Addis',
        createInitialVisit: true,
        includeRegistrationFee: false,
        includeConsultationFee: false,
      });
    expect(regB.status).toBe(201);
    const patientB = regB.body.data.patient;
    const visitB = regB.body.data.visit;

    // OPD opens consultations and orders separate lab tests for Patient A and Patient B
    await request(app)
      .post(`/api/v1/opd/visits/${visitA._id}/accept`)
      .set('Authorization', `Bearer ${opdAuth.token}`);
    await request(app)
      .post(`/api/v1/opd/visits/${visitB._id}/accept`)
      .set('Authorization', `Bearer ${opdAuth.token}`);

    const labOrderA = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdAuth.token}`)
      .send({
        patientId: patientA._id,
        visitId: visitA._id,
        testTypeIds: [testCbc._id, testMalaria._id],
        clinicalNotes: 'Check CBC and BF',
      });
    expect(labOrderA.status).toBe(201);
    const labReqA = labOrderA.body.data.labRequest;
    const invoiceA = labOrderA.body.data.invoice || { _id: labReqA.invoiceId };

    const labOrderB = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdAuth.token}`)
      .send({
        patientId: patientB._id,
        visitId: visitB._id,
        testTypeIds: [testCbc._id],
        clinicalNotes: 'Check CBC B',
      });
    expect(labOrderB.status).toBe(201);
    const labReqB = labOrderB.body.data.labRequest;

    // Lab sends Patient A back for payment so it's explicitly AWAITING_PAYMENT
    const retRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqA._id}/return-for-payment`)
      .set('Authorization', `Bearer ${labAuth.token}`)
      .send({ reason: 'Awaiting payment' });
    expect(retRes.status).toBe(200);

    // Spy on Socket.IO emissions right before payment attempts
    const emitted = [];
    const mockIO = {
      to: vi.fn((rooms) => ({
        emit: vi.fn((event, payload) => {
          emitted.push({ rooms, event, payload });
        }),
      })),
      emit: vi.fn((event, payload) => {
        emitted.push({ rooms: ['*GLOBAL*'], event, payload });
      }),
    };
    vi.spyOn(socketConfig, 'getIO').mockReturnValue(mockIO);

    // 1. Failed payment (overpayment) MUST NOT emit payment:confirmed
    const failPay = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recAuth.token}`)
      .set('Idempotency-Key', 'sync-fail-overpay-1')
      .send({
        invoiceId: invoiceA._id,
        amount: 9999,
        paymentMethod: 'CASH',
      });
    expect(failPay.status).toBeGreaterThanOrEqual(400);
    expect(emitted.filter((e) => e.event === 'payment:confirmed')).toHaveLength(0);

    // 2. Valid full payment for Patient A emits enriched room-scoped payment:confirmed + queue:updated
    const payA = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recAuth.token}`)
      .set('Idempotency-Key', 'sync-pay-alpha-1')
      .send({
        invoiceId: invoiceA._id,
        amount: 360,
        paymentMethod: 'CASH',
      });
    expect(payA.status).toBe(201);

    const paymentEvents = emitted.filter((e) => e.event === 'payment:confirmed');
    expect(paymentEvents).toHaveLength(1);
    const { rooms, payload } = paymentEvents[0];
    expect(rooms).not.toContain('*GLOBAL*');
    expect(rooms).toEqual(
      expect.arrayContaining([
        'role:LABORATORY',
        'role:SYSTEM_ADMIN',
        'role:RECEPTIONIST',
        'role:OPD_DOCTOR',
        `user:${String(opdAuth.user._id)}`,
      ])
    );

    expect(payload).toMatchObject({
      eventId: `pay:${payA.body.data.payment._id}`,
      paymentId: String(payA.body.data.payment._id),
      invoiceId: String(invoiceA._id),
      invoiceCategory: 'LABORATORY',
      category: 'LABORATORY',
      status: 'PAID',
      paymentStatus: 'PAID',
      amountPaid: 360,
      balanceAmount: 0,
      patientId: String(patientA._id),
      patientName: 'Realtime Alpha Patient',
      patientCode: patientA.patientCode,
      visitId: String(visitA._id),
      visitNumber: visitA.visitNumber,
      labRequestId: String(labReqA._id),
      labRequestNumber: labReqA.requestNumber,
      labWorkflowStatus: 'PAYMENT_CONFIRMED',
      orderedByDoctorId: String(opdAuth.user._id),
    });
    expect(payload.investigationNames).toEqual(
      expect.arrayContaining(['Complete Blood Count', 'Blood Film (Malaria)'])
    );

    const queueEvents = emitted.filter((e) => e.event === 'queue:updated');
    expect(queueEvents.length).toBeGreaterThanOrEqual(1);
    expect(queueEvents[0].payload).toMatchObject({
      visitId: String(visitA._id),
      labRequestId: String(labReqA._id),
    });

    // Persistent notifications exist for BOTH Laboratory and requesting OPD Doctor
    const [labNotif, opdNotif] = await Promise.all([
      Notification.findOne({ recipientRole: 'LABORATORY', dedupeKey: `pay-lab:${invoiceA._id}` }).lean(),
      Notification.findOne({
        recipientUserId: opdAuth.user._id,
        dedupeKey: `pay-lab-opd:${invoiceA._id}:${opdAuth.user._id}`,
      }).lean(),
    ]);
    expect(labNotif).toBeTruthy();
    expect(opdNotif).toBeTruthy();
    expect(opdNotif.messageEn).toContain('Realtime Alpha Patient');
    expect(opdNotif.messageEn).toContain('360.00 ETB');

    // 3. Duplicate idempotent replay MUST NOT emit another payment:confirmed
    const replayPay = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recAuth.token}`)
      .set('Idempotency-Key', 'sync-pay-alpha-1')
      .send({
        invoiceId: invoiceA._id,
        amount: 360,
        paymentMethod: 'CASH',
      });
    expect(replayPay.status).toBe(200);
    expect(replayPay.body.data.idempotentReplay).toBe(true);
    expect(emitted.filter((e) => e.event === 'payment:confirmed')).toHaveLength(1);

    // 4. Multi-patient isolation: Patient A is PAID/PAYMENT_CONFIRMED; Patient B stays UNPAID/REQUESTED
    const [freshReqA, freshReqB] = await Promise.all([
      LaboratoryRequest.findById(labReqA._id).lean(),
      LaboratoryRequest.findById(labReqB._id).lean(),
    ]);
    expect(freshReqA.paymentStatus).toBe('PAID');
    expect(freshReqA.workflowStatus).toBe('PAYMENT_CONFIRMED');
    expect(freshReqB.paymentStatus).toBe('UNPAID');
    expect(freshReqB.workflowStatus).toBe('REQUESTED');
  }, 60000);
});
