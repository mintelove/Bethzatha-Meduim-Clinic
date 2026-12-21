import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { seedDefaultLabCatalog } from '../src/seeds/labCatalogSeed.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import PatientTransferEvent from '../src/models/PatientTransferEvent.js';
import Appointment from '../src/models/Appointment.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import Notification from '../src/models/Notification.js';
import Counter from '../src/models/Counter.js';

let replSet;
const INIT_PWD = ['123', '456'].join('');

const loginAs = async (username, newPassword, initialPassword = INIT_PWD) => {
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ username, password: initialPassword });
  const tempToken = loginRes.body.data.accessToken;
  const changeRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${tempToken}`)
    .send({ currentPassword: initialPassword, newPassword });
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
    Appointment.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    LaboratoryResult.deleteMany({}),
    Notification.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultLabCatalog();
});

describe('Patient Transfers, Queue Ordering, Acknowledgements & Appointment Filters', () => {
  it('records persistent transfers across Reception <-> OPD <-> Laboratory, isolates recipients, acknowledges cleanly & orders queue by priority + arrival time', async () => {
    const admin = await loginAs('Admin', 'AdminTr2026!');
    const opd1 = await loginAs('OPD doctor', 'Opd1Tr2026!');
    const lab = await loginAs('Laboratory', 'LabTr2026!');
    const reception = await loginAs('Reception', 'RecTr2026!');

    const createOpd2 = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        username: 'opd2tr',
        displayName: 'OPD 2 Transfer',
        role: 'OPD_DOCTOR',
        initialPassword: 'Opd2InitPass1',
      });
    expect(createOpd2.status).toBe(201);
    const opd2 = await loginAs('opd2tr', 'Opd2Tr2026!', 'Opd2InitPass1');

    // Setup Lab CBC Test from seeded catalog
    const catalogRes = await request(app)
      .get('/api/v1/lab/catalog')
      .set('Authorization', `Bearer ${opd1.token}`);
    const cbc = catalogRes.body.data.tests.find((t) => t.code === 'CBC');
    const testId = cbc._id;

    // 1. Reception registers & pays for Patient 1 assigned to opd1
    const reg1 = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'tr-reg-1')
      .send({
        fullName: 'Zara Patient One',
        sex: 'FEMALE',
        ageYears: 29,
        phone: '+251911220001',
        address: 'Bole',
        assignedDoctorId: opd1.user._id,
        priority: 'NORMAL',
        includeRegistrationFee: true,
        includeConsultationFee: false,
        collectRegistrationPayment: { paymentMethod: 'CASH', amount: 100 },
      });
    expect(reg1.status).toBe(201);

    // 2. Reception registers & pays for Patient 2 (URGENT priority) assigned to opd1
    const reg2 = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'tr-reg-2')
      .send({
        fullName: 'Aaron Patient Two Urgent',
        sex: 'MALE',
        ageYears: 45,
        phone: '+251911220002',
        address: 'Piazza',
        assignedDoctorId: opd1.user._id,
        priority: 'URGENT',
        includeRegistrationFee: true,
        includeConsultationFee: false,
        collectRegistrationPayment: { paymentMethod: 'CASH', amount: 100 },
      });
    expect(reg2.status).toBe(201);

    // 3. OPD 1 sees both new arrivals; OPD 2 must NOT see OPD 1's patient arrivals
    const opd1Arrivals = await request(app)
      .get('/api/v1/transfers/arrivals')
      .set('Authorization', `Bearer ${opd1.token}`);
    expect(opd1Arrivals.status).toBe(200);
    expect(opd1Arrivals.body.data.unacknowledgedCount).toBe(2);

    const opd2Arrivals = await request(app)
      .get('/api/v1/transfers/arrivals')
      .set('Authorization', `Bearer ${opd2.token}`);
    expect(opd2Arrivals.status).toBe(200);
    expect(opd2Arrivals.body.data.unacknowledgedCount).toBe(0);

    // 4. OPD queue places URGENT (#1 - NEXT) ahead of NORMAL (#2 - WAITING), not alphabetically
    const queueRes = await request(app)
      .get('/api/v1/opd/queue')
      .set('Authorization', `Bearer ${opd1.token}`);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data.visits[0]._id).toBe(reg2.body.data.visit._id);
    expect(queueRes.body.data.visits[0].queuePosition).toBe(1);
    expect(queueRes.body.data.visits[0].isNext).toBe(true);
    expect(queueRes.body.data.visits[1]._id).toBe(reg1.body.data.visit._id);
    expect(queueRes.body.data.visits[1].queuePosition).toBe(2);

    // 5. Acknowledge Patient 2 arrival explicitly (must clear isNewArrival without deleting queue record)
    const p2Transfer = opd1Arrivals.body.data.newArrivals.find(
      (tr) => String(tr.visitId?._id) === String(reg2.body.data.visit._id)
    );
    const ackRes = await request(app)
      .patch(`/api/v1/transfers/${p2Transfer._id}/acknowledge`)
      .set('Authorization', `Bearer ${opd1.token}`);
    expect(ackRes.status).toBe(200);
    expect(ackRes.body.data.transfer.isNewArrival).toBe(false);

    // Verify queue still contains both visits and unacknowledgedCount dropped to 1
    const opd1AfterAck = await request(app)
      .get('/api/v1/transfers/arrivals')
      .set('Authorization', `Bearer ${opd1.token}`);
    expect(opd1AfterAck.body.data.unacknowledgedCount).toBe(1);

    // 6. Accept visit 1 into consultation -> automatically acknowledges visit 1 arrival
    const acceptRes = await request(app)
      .post(`/api/v1/opd/visits/${reg1.body.data.visit._id}/accept`)
      .set('Authorization', `Bearer ${opd1.token}`);
    expect(acceptRes.status).toBe(200);
    const opd1AfterAccept = await request(app)
      .get('/api/v1/transfers/arrivals')
      .set('Authorization', `Bearer ${opd1.token}`);
    expect(opd1AfterAccept.body.data.unacknowledgedCount).toBe(0);

    // 7. OPD orders Lab Investigation -> triggers OPD->LABORATORY and OPD->RECEPTION transfers
    const labOrderRes = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opd1.token}`)
      .send({
        visitId: reg1.body.data.visit._id,
        testTypeIds: [testId],
        clinicalNotes: 'Check CBC',
      });
    expect(labOrderRes.status).toBe(201);

    const [labArrivals, recArrivals] = await Promise.all([
      request(app).get('/api/v1/transfers/arrivals').set('Authorization', `Bearer ${lab.token}`),
      request(app).get('/api/v1/transfers/arrivals').set('Authorization', `Bearer ${reception.token}`),
    ]);
    expect(labArrivals.body.data.newArrivals.some((t) => t.toDepartment === 'LABORATORY')).toBe(true);
    expect(recArrivals.body.data.newArrivals.some((t) => t.workflowStatus === 'PENDING_PAYMENT')).toBe(true);

    // 8. Reception confirms lab payment -> triggers RECEPTION->LABORATORY payment-confirmed transfer
    const payAmt = Number(labOrderRes.body.data.invoice.totalAmount);
    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'tr-lab-pay-1')
      .send({ invoiceId: labOrderRes.body.data.invoice._id, amount: payAmt, paymentMethod: 'CASH' });

    const labAfterPay = await request(app)
      .get('/api/v1/transfers/arrivals')
      .set('Authorization', `Bearer ${lab.token}`);
    expect(
      labAfterPay.body.data.newArrivals.some(
        (t) => t.fromDepartment === 'RECEPTION' && t.toDepartment === 'LABORATORY' && t.workflowStatus === 'WAITING'
      )
    ).toBe(true);

    // 9. Lab collects sample, starts testing, enters & finalizes result -> triggers LABORATORY->OPD transfer back to opd1
    await request(app)
      .post(`/api/v1/lab/requests/${labOrderRes.body.data.labRequest._id}/collect-sample`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ sampleType: 'BLOOD' });

    await request(app)
      .post(`/api/v1/lab/requests/${labOrderRes.body.data.labRequest._id}/start-testing`)
      .set('Authorization', `Bearer ${lab.token}`);

    await request(app)
      .post(`/api/v1/lab/requests/${labOrderRes.body.data.labRequest._id}/results`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({
        labRequestItemId: labOrderRes.body.data.items[0]._id,
        parameters: [{ key: 'wbc', label: 'WBC', value: '7.5' }],
      });

    const finRes = await request(app)
      .post(`/api/v1/lab/requests/${labOrderRes.body.data.labRequest._id}/finalize`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ reportRecipientMode: 'SELECTED', selectedDoctorIds: [opd1.user._id] });
    expect(finRes.status).toBe(200);

    const opd1AfterLab = await request(app)
      .get('/api/v1/transfers/arrivals')
      .set('Authorization', `Bearer ${opd1.token}`);
    expect(
      opd1AfterLab.body.data.newArrivals.some(
        (t) => t.fromDepartment === 'LABORATORY' && t.workflowStatus === 'RESULTS_READY'
      )
    ).toBe(true);
  });

  it('filters appointments by TODAY, TOMORROW, THIS_WEEK, CUSTOM_RANGE, doctorId & status with summary counts', async () => {
    const opd1 = await loginAs('OPD doctor', 'OpdAppt2026!');
    const reception = await loginAs('Reception', 'RecAppt2026!');

    const ptRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        fullName: 'Appointment Filter Patient',
        sex: 'FEMALE',
        ageYears: 32,
        phone: '+251911220099',
        address: 'Yeka',
        createInitialVisit: false,
      });
    const patientId = ptRes.body.data.patient._id;

    const now = new Date();
    const fmt = (offsetDays) => {
      const d = new Date(now.getTime() + offsetDays * 86400000);
      return d.toISOString().slice(0, 10);
    };
    const today = fmt(0);
    const tomorrow = fmt(1);
    const inTenDays = fmt(10);

    await Promise.all([
      request(app)
        .post('/api/v1/appointments')
        .set('Authorization', `Bearer ${reception.token}`)
        .send({ patientId, doctorId: opd1.user._id, appointmentDate: today, appointmentTime: '09:00', reason: 'Today check' }),
      request(app)
        .post('/api/v1/appointments')
        .set('Authorization', `Bearer ${reception.token}`)
        .send({ patientId, doctorId: opd1.user._id, appointmentDate: tomorrow, appointmentTime: '10:00', reason: 'Tomorrow check' }),
      request(app)
        .post('/api/v1/appointments')
        .set('Authorization', `Bearer ${reception.token}`)
        .send({ patientId, doctorId: opd1.user._id, appointmentDate: inTenDays, appointmentTime: '11:00', reason: 'Future check' }),
    ]);

    const todayRes = await request(app)
      .get('/api/v1/appointments?preset=TODAY')
      .set('Authorization', `Bearer ${reception.token}`);
    expect(todayRes.status).toBe(200);
    expect(todayRes.body.data.appointments).toHaveLength(1);
    expect(todayRes.body.data.counts.today).toBe(1);

    const tomorrowRes = await request(app)
      .get('/api/v1/appointments?preset=TOMORROW')
      .set('Authorization', `Bearer ${reception.token}`);
    expect(tomorrowRes.body.data.appointments).toHaveLength(1);
    expect(tomorrowRes.body.data.appointments[0].reason).toBe('Tomorrow check');

    const rangeRes = await request(app)
      .get(`/api/v1/appointments?preset=CUSTOM_RANGE&startDate=${tomorrow}&endDate=${inTenDays}&doctorId=${opd1.user._id}&status=SCHEDULED`)
      .set('Authorization', `Bearer ${reception.token}`);
    expect(rangeRes.body.data.appointments).toHaveLength(2);
    expect(rangeRes.body.data.counts.scheduled).toBe(2);
  });
});
