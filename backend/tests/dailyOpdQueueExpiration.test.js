import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import {
  expirePreviousDayOpdQueueEntries,
  getClinicTodayBucket,
  resetQueueExpirationCooldown,
} from '../src/services/queueLifecycle.service.js';
import { dayBoundsUtc, shiftYmd } from '../src/utils/dateFilter.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import Consultation from '../src/models/Consultation.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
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
  resetQueueExpirationCooldown();
  await Promise.all([
    User.deleteMany({}),
    Patient.deleteMany({}),
    PatientVisit.deleteMany({}),
    Consultation.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await getOrCreateGlobalSettings();
  await seedInitialUsers();
});

describe('OPD Queue Daily Expiration & Patient Reactivation (Africa/Addis_Ababa)', () => {
  it('auto-expires previous-day unfinished OPD queue entries without deleting clinical records, allows Day 2 reactivation (0 ETB reg fee), and blocks duplicate same-day active entries', async () => {
    const recAuth = await loginAs('Reception', 'RecExp123!');
    const opdAuth = await loginAs('OPD doctor', 'OpdExp123!');

    const todayBucket = getClinicTodayBucket();
    const yesterdayBucket = shiftYmd(todayBucket, -1);

    // Day 1: Register Patient A and send to OPD (no consultation started)
    const regA = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({
        fullName: 'Daily Expiry Patient',
        sex: 'FEMALE',
        ageYears: 32,
        phone: '0911550001',
        address: 'Bole',
        createInitialVisit: true,
        includeRegistrationFee: false,
        includeConsultationFee: false,
      });
    expect(regA.status).toBe(201);
    const patientA = regA.body.data.patient;
    const visitDay1 = regA.body.data.visit;

    // Also attach a historical LabRequest to prove expiration never deletes clinical records
    const cat = await TestCategory.create({ code: 'HEM-EXP', nameEn: 'Hematology', nameAm: '', departmentType: 'LABORATORY' });
    const tst = await LaboratoryTestType.create({ categoryId: cat._id, code: 'CBC-EXP', nameEn: 'CBC', price: 300, departmentType: 'LABORATORY', isActive: true });
    const inv = await Invoice.create({ invoiceNumber: 'INV-EXP-1', patientId: patientA._id, visitId: visitDay1._id, invoiceCategory: 'LABORATORY', subtotalAmount: 300, totalAmount: 300, balanceAmount: 300, status: 'UNPAID', createdBy: opdAuth.user._id });
    const labReq = await LaboratoryRequest.create({ requestNumber: 'LAB-EXP-1', patientId: patientA._id, visitId: visitDay1._id, invoiceId: inv._id, orderedByDoctorId: opdAuth.user._id, paymentStatus: 'UNPAID', workflowStatus: 'REQUESTED' });

    // Simulate Day 1 -> Day 2 rollover by backdating Day 1 visit (bypassing Mongoose timestamps)
    const yesterdayCreatedAt = new Date(dayBoundsUtc(yesterdayBucket).startUtc.getTime() + 9 * 3600 * 1000);
    await PatientVisit.collection.updateOne(
      { _id: (await PatientVisit.findById(visitDay1._id).select('_id'))._id },
      {
        $set: {
          visitDateBucket: yesterdayBucket,
          createdAt: yesterdayCreatedAt,
        },
      }
    );
    resetQueueExpirationCooldown();

    // Day 2: Active OPD Queue MUST NOT contain Patient A's expired Day 1 visit
    const opdTodayRes = await request(app)
      .get('/api/v1/opd/queue?assignedScope=ALL')
      .set('Authorization', `Bearer ${opdAuth.token}`);
    expect(opdTodayRes.status).toBe(200);
    expect(opdTodayRes.body.data.visits).toHaveLength(0);

    // Day 1 visit in DB is now EXPIRED (status + queueStatus) and historical data is untouched
    const expiredVisitDb = await PatientVisit.findById(visitDay1._id).lean();
    expect(expiredVisitDb.status).toBe('EXPIRED');
    expect(expiredVisitDb.queueStatus).toBe('EXPIRED');
    expect(expiredVisitDb.expiredAt).toBeTruthy();
    expect(await Patient.findById(patientA._id).lean()).toBeTruthy();
    expect(await LaboratoryRequest.findById(labReq._id).lean()).toBeTruthy();
    expect(await Invoice.findById(inv._id).lean()).toBeTruthy();

    // Historical date query still retrieves the expired Day 1 visit
    const opdHistRes = await request(app)
      .get(`/api/v1/opd/queue?assignedScope=ALL&preset=SINGLE_DATE&singleDate=${yesterdayBucket}`)
      .set('Authorization', `Bearer ${opdAuth.token}`);
    expect(opdHistRes.status).toBe(200);
    expect(opdHistRes.body.data.visits).toHaveLength(1);
    expect(opdHistRes.body.data.visits[0].status).toBe('EXPIRED');
    expect(opdHistRes.body.data.visits[0].queueStatus).toBe('EXPIRED');

    // Trying to accept or order labs on the expired Day 1 visit is rejected (409 QUEUE_ENTRY_EXPIRED)
    const acceptExpired = await request(app)
      .post(`/api/v1/opd/visits/${visitDay1._id}/accept`)
      .set('Authorization', `Bearer ${opdAuth.token}`);
    expect(acceptExpired.status).toBe(409);
    expect(acceptExpired.body.errorCode).toBe('QUEUE_ENTRY_EXPIRED');

    // Reception patient search shows hasActiveVisit = false (enabling Reactivate Patient Card!)
    const searchRes = await request(app)
      .get(`/api/v1/patients?q=${encodeURIComponent(patientA.patientCode)}`)
      .set('Authorization', `Bearer ${recAuth.token}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.patients[0].roleSummary.hasActiveVisit).toBe(false);

    // Day 2: Receptionist reactivates Patient A using original patientId -> creates new Day 2 queue entry (0 ETB reg fee)
    const reactRes = await request(app)
      .post(`/api/v1/patients/${patientA._id}/reactivate`)
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({ visitType: 'FOLLOW_UP', chiefComplaint: 'Returning Day 2' });
    expect(reactRes.status).toBe(201);
    expect(reactRes.body.data.registrationFeeAmount).toBe(0);
    const visitDay2 = reactRes.body.data.visit;
    expect(visitDay2.visitDateBucket).toBe(todayBucket);
    expect(String(visitDay2.patientId?._id || visitDay2.patientId)).toBe(String(patientA._id));
    expect(visitDay2._id).not.toBe(visitDay1._id);

    // Duplicate same-day reactivation MUST be blocked (409 ACTIVE_VISIT_EXISTS)
    const dupReact = await request(app)
      .post(`/api/v1/patients/${patientA._id}/reactivate`)
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({ visitType: 'FOLLOW_UP' });
    expect(dupReact.status).toBe(409);
    expect(dupReact.body.errorCode).toBe('ACTIVE_VISIT_EXISTS');

    // Day 2 active OPD Queue now shows ONLY the new Day 2 visit (queueStatus ACTIVE)
    const opdAfterReact = await request(app)
      .get('/api/v1/opd/queue?assignedScope=ALL')
      .set('Authorization', `Bearer ${opdAuth.token}`);
    expect(opdAfterReact.status).toBe(200);
    expect(opdAfterReact.body.data.visits).toHaveLength(1);
    expect(String(opdAfterReact.body.data.visits[0]._id)).toBe(String(visitDay2._id));
    expect(opdAfterReact.body.data.visits[0].queueStatus).toBe('ACTIVE');

    // Original patient record count is still 1 (no duplicate registration created)
    expect(await Patient.countDocuments({})).toBe(1);
  }, 60000);
});
