import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import {
  getClinicTodayBucket,
  resetQueueExpirationCooldown,
} from '../src/services/queueLifecycle.service.js';
import { dayBoundsUtc, shiftYmd } from '../src/utils/dateFilter.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import Appointment from '../src/models/Appointment.js';
import Counter from '../src/models/Counter.js';
import argon2 from 'argon2';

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
    Appointment.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await getOrCreateGlobalSettings();
  await seedInitialUsers();
});

describe('OPD Appointment Scheduling, Calculated Statuses, Early/Late Check-In & Completion Flow', () => {
  it('supports scheduling, calculated vs stored statuses, search/date filters, cancellation permissions, early/late check-in, duplicate guard, completion sync, and expired re-check-in', async () => {
    const recAuth = await loginAs('Reception', 'RecApt123!');
    const opdAuth = await loginAs('OPD doctor', 'OpdApt123!');

    // Create a second OPD doctor for ownership/permission checks
    const doc2Hash = await argon2.hash('Doc2Apt123!');
    const doc2 = await User.create({
      username: 'opd_doc_2',
      displayName: 'Dr. Second',
      role: 'OPD_DOCTOR',
      passwordHash: doc2Hash,
      mustChangePassword: false,
      isActive: true,
    });
    const doc2Login = await request(app).post('/api/v1/auth/login').send({ username: 'opd_doc_2', password: 'Doc2Apt123!' });
    const doc2Token = doc2Login.body.data.accessToken;

    const today = getClinicTodayBucket();
    const tomorrow = shiftYmd(today, 1);
    const nextWeek = shiftYmd(today, 7);
    const yesterday = shiftYmd(today, -1);

    // Register two patients (no initial OPD visit so they start clean)
    const regP1 = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({ fullName: 'Hanna Tesfaye', sex: 'FEMALE', ageYears: 30, phone: '0911000101', address: 'Bole', createInitialVisit: false });
    const regP2 = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({ fullName: 'Dawit Bekele', sex: 'MALE', ageYears: 42, phone: '0911000202', address: 'CMC', createInitialVisit: false });
    const p1 = regP1.body.data.patient;
    const p2 = regP2.body.data.patient;

    // 1. Invalid calendar date rejected
    const badDate = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${opdAuth.token}`)
      .send({ patientId: p1._id, doctorId: opdAuth.user._id, appointmentDate: '2026-02-31', appointmentTime: '10:00', reason: 'Invalid date' });
    expect(badDate.status).toBe(400);
    expect(badDate.body.errorCode).toBe('INVALID_APPOINTMENT_DATETIME');

    // 2. Schedule future (tomorrow), today, and overdue (yesterday) appointments
    const futureRes = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${opdAuth.token}`)
      .send({ patientId: p1._id, doctorId: opdAuth.user._id, appointmentDate: tomorrow, appointmentTime: '10:00', reason: 'Follow-up BP', notes: 'Bring log' });
    expect(futureRes.status).toBe(201);
    expect(futureRes.body.data.appointment.status).toBe('SCHEDULED');
    expect(futureRes.body.data.appointment.calculatedStatus).toBe('UPCOMING');
    const aptFuture = futureRes.body.data.appointment;

    const todayRes = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${opdAuth.token}`)
      .send({ patientId: p2._id, doctorId: opdAuth.user._id, appointmentDate: today, appointmentTime: '11:00', reason: 'Today check' });
    expect(todayRes.status).toBe(201);
    expect(todayRes.body.data.appointment.calculatedStatus).toBe('DUE_TODAY');
    const aptToday = todayRes.body.data.appointment;

    const overdueRes = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({ patientId: p2._id, doctorId: doc2._id, appointmentDate: yesterday, appointmentTime: '09:00', reason: 'Missed yesterday' });
    expect(overdueRes.status).toBe(201);
    expect(overdueRes.body.data.appointment.status).toBe('SCHEDULED');
    expect(overdueRes.body.data.appointment.calculatedStatus).toBe('OVERDUE');
    const aptOverdue = overdueRes.body.data.appointment;

    // 3. Reception filters by calculated status, date range, and q=date/name/code/phone
    const listAll = await request(app).get('/api/v1/appointments').set('Authorization', `Bearer ${recAuth.token}`);
    expect(listAll.status).toBe(200);
    expect(listAll.body.data.counts.upcoming).toBe(1);
    expect(listAll.body.data.counts.dueToday).toBe(1);
    expect(listAll.body.data.counts.overdue).toBe(1);

    const listUpcoming = await request(app).get('/api/v1/appointments?status=UPCOMING').set('Authorization', `Bearer ${recAuth.token}`);
    expect(listUpcoming.body.data.appointments).toHaveLength(1);
    expect(listUpcoming.body.data.appointments[0]._id).toBe(aptFuture._id);

    const listOverdue = await request(app).get('/api/v1/appointments?status=OVERDUE').set('Authorization', `Bearer ${recAuth.token}`);
    expect(listOverdue.body.data.appointments).toHaveLength(1);
    expect(listOverdue.body.data.appointments[0]._id).toBe(aptOverdue._id);

    const searchByDate = await request(app).get(`/api/v1/appointments?q=${tomorrow}`).set('Authorization', `Bearer ${recAuth.token}`);
    expect(searchByDate.body.data.appointments).toHaveLength(1);

    const searchByPhone = await request(app).get('/api/v1/appointments?q=0911000202').set('Authorization', `Bearer ${recAuth.token}`);
    expect(searchByPhone.body.data.appointments).toHaveLength(2);

    // 4. Role permissions: OPD cannot check in, cannot edit/cancel another doctor's appointment
    const opdCheckIn = await request(app).post(`/api/v1/appointments/${aptFuture._id}/check-in`).set('Authorization', `Bearer ${opdAuth.token}`).send({});
    expect(opdCheckIn.status).toBe(403);

    const doc2CancelOther = await request(app)
      .patch(`/api/v1/appointments/${aptFuture._id}`)
      .set('Authorization', `Bearer ${doc2Token}`)
      .send({ status: 'CANCELLED' });
    expect(doc2CancelOther.status).toBe(403);

    // OPD doctor reschedules own appointment -> stored RESCHEDULED, calculated UPCOMING
    const resched = await request(app)
      .patch(`/api/v1/appointments/${aptFuture._id}`)
      .set('Authorization', `Bearer ${opdAuth.token}`)
      .send({ appointmentDate: nextWeek, appointmentTime: '14:30' });
    expect(resched.status).toBe(200);
    expect(resched.body.data.appointment.status).toBe('RESCHEDULED');
    expect(resched.body.data.appointment.calculatedStatus).toBe('UPCOMING');

    // 5. Early check-in for future appointment (p1) -> succeeds, 0 ETB, EARLY timing
    const earlyCheckIn = await request(app)
      .post(`/api/v1/appointments/${aptFuture._id}/check-in`)
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({});
    expect(earlyCheckIn.status).toBe(201);
    expect(earlyCheckIn.body.data.arrivalTiming).toBe('EARLY');
    expect(earlyCheckIn.body.data.appointment.status).toBe('CHECKED_IN');
    const visit1 = earlyCheckIn.body.data.visit;
    expect(String(visit1.patientId?._id || visit1.patientId)).toBe(String(p1._id));

    // Cannot cancel CHECKED_IN appointment directly
    const cancelCheckedIn = await request(app)
      .patch(`/api/v1/appointments/${aptFuture._id}`)
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({ status: 'CANCELLED' });
    expect(cancelCheckedIn.status).toBe(409);
    expect(cancelCheckedIn.body.errorCode).toBe('APPOINTMENT_ALREADY_CHECKED_IN');

    // 6. Late/Overdue check-in for p2 -> succeeds, LATE timing
    const lateCheckIn = await request(app)
      .post(`/api/v1/appointments/${aptOverdue._id}/check-in`)
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({ doctorId: opdAuth.user._id });
    expect(lateCheckIn.status).toBe(201);
    expect(lateCheckIn.body.data.arrivalTiming).toBe('LATE');
    const visit2 = lateCheckIn.body.data.visit;

    // 7. Duplicate active OPD queue guard: checking in p2's OTHER today appointment while visit2 is active is BLOCKED with details
    const dupCheckIn = await request(app)
      .post(`/api/v1/appointments/${aptToday._id}/check-in`)
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({});
    expect(dupCheckIn.status).toBe(409);
    expect(dupCheckIn.body.errorCode).toBe('ACTIVE_VISIT_EXISTS');
    expect(dupCheckIn.body.details.existingVisitNumber).toBe(visit2.visitNumber);

    // Explicit safe linking attaches appointment to the existing active visit (zero duplicate queue entries!)
    const linkRes = await request(app)
      .post(`/api/v1/appointments/${aptToday._id}/check-in`)
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({ linkExistingVisit: true });
    expect(linkRes.status).toBe(200);
    expect(linkRes.body.data.linkedExistingVisit).toBe(true);
    expect(String(linkRes.body.data.visit._id)).toBe(String(visit2._id));
    expect(linkRes.body.data.appointment.status).toBe('CHECKED_IN');

    // 8. Completion flow: completing visit1 automatically transitions aptFuture -> COMPLETED and locks it
    const completeVisit = await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/complete`)
      .set('Authorization', `Bearer ${opdAuth.token}`);
    expect(completeVisit.status).toBe(200);

    const aptAfterComplete = await Appointment.findById(aptFuture._id).lean();
    expect(aptAfterComplete.status).toBe('COMPLETED');

    const editCompleted = await request(app)
      .patch(`/api/v1/appointments/${aptFuture._id}`)
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({ status: 'CANCELLED' });
    expect(editCompleted.status).toBe(409);
    expect(editCompleted.body.errorCode).toBe('APPOINTMENT_LOCKED');

    // 9. Re-check-in after expired previous-day visit (visit2 backdated to yesterday)
    const yCreated = new Date(dayBoundsUtc(yesterday).startUtc.getTime() + 9 * 3600 * 1000);
    await PatientVisit.collection.updateOne(
      { _id: (await PatientVisit.findById(visit2._id).select('_id'))._id },
      { $set: { visitDateBucket: yesterday, createdAt: yCreated } }
    );
    resetQueueExpirationCooldown();

    const listAfterExp = await request(app)
      .get(`/api/v1/appointments?q=${aptOverdue.appointmentNumber}`)
      .set('Authorization', `Bearer ${recAuth.token}`);
    expect(listAfterExp.body.data.appointments[0].linkedVisitExpired).toBe(true);
    expect(listAfterExp.body.data.appointments[0].canReCheckIn).toBe(true);

    const reCheckIn = await request(app)
      .post(`/api/v1/appointments/${aptOverdue._id}/check-in`)
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({});
    expect(reCheckIn.status).toBe(201);
    expect(String(reCheckIn.body.data.visit._id)).not.toBe(String(visit2._id));
    expect(await Patient.countDocuments({})).toBe(2);

    // 10. Accepting a CHECKED_IN appointment's visit from OPD queue moves appointment -> IN_PROGRESS
    const acceptFromQueue = await request(app)
      .post(`/api/v1/opd/visits/${reCheckIn.body.data.visit._id}/accept`)
      .set('Authorization', `Bearer ${opdAuth.token}`);
    expect(acceptFromQueue.status).toBe(200);
    const aptAfterAccept = await Appointment.findById(aptOverdue._id).lean();
    expect(aptAfterAccept.status).toBe('IN_PROGRESS');

    // Cannot cancel or reschedule IN_PROGRESS appointment
    const cancelInProg = await request(app)
      .patch(`/api/v1/appointments/${aptOverdue._id}`)
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({ status: 'CANCELLED' });
    expect(cancelInProg.status).toBe(409);
    expect(cancelInProg.body.errorCode).toBe('APPOINTMENT_IN_PROGRESS');

    // Complete IN_PROGRESS appointment -> COMPLETED
    const compInProg = await request(app)
      .post(`/api/v1/opd/visits/${reCheckIn.body.data.visit._id}/complete`)
      .set('Authorization', `Bearer ${opdAuth.token}`);
    expect(compInProg.status).toBe(200);
    expect((await Appointment.findById(aptOverdue._id).lean()).status).toBe('COMPLETED');

    // 11. Authorized Direct OPD Workflow (no Reception check-in required first)
    const adminAuth = await loginAs('Admin', 'AdmApt123!');
    const directApptRes = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${opdAuth.token}`)
      .send({ patientId: p1._id, doctorId: opdAuth.user._id, appointmentDate: tomorrow, appointmentTime: '15:00', reason: 'Direct consult' });
    expect(directApptRes.status).toBe(201);
    const directApt = directApptRes.body.data.appointment;

    // Receptionist forbidden from direct clinical start
    const recDirect = await request(app)
      .post(`/api/v1/appointments/${directApt._id}/start-consultation`)
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({ mode: 'consultation' });
    expect(recDirect.status).toBe(403);

    // Another OPD doctor forbidden from starting someone else's appointment
    const otherDocDirect = await request(app)
      .post(`/api/v1/appointments/${directApt._id}/start-consultation`)
      .set('Authorization', `Bearer ${doc2Token}`)
      .send({ mode: 'consultation' });
    expect(otherDocDirect.status).toBe(403);

    // Assigned OPD doctor starts directly -> creates encounter IN_CONSULTATION & sets appointment IN_PROGRESS
    const docDirect = await request(app)
      .post(`/api/v1/appointments/${directApt._id}/start-consultation`)
      .set('Authorization', `Bearer ${opdAuth.token}`)
      .send({ mode: 'investigations' });
    expect(docDirect.status).toBe(201);
    expect(docDirect.body.data.reusedExistingVisit).toBe(false);
    expect(docDirect.body.data.appointment.status).toBe('IN_PROGRESS');
    expect(docDirect.body.data.visit.status).toBe('IN_CONSULTATION');

    // Repeating direct start reuses exact same active today encounter (no duplicates!)
    const docResume = await request(app)
      .post(`/api/v1/appointments/${directApt._id}/start-consultation`)
      .set('Authorization', `Bearer ${opdAuth.token}`)
      .send({ mode: 'consultation' });
    expect(docResume.status).toBe(200);
    expect(docResume.body.data.reusedExistingVisit).toBe(true);
    expect(String(docResume.body.data.visit._id)).toBe(String(docDirect.body.data.visit._id));

    // Admin acting as OPD Doctor can directly start another doctor's scheduled appointment
    const adminApptRes = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${recAuth.token}`)
      .send({ patientId: p2._id, doctorId: doc2._id, appointmentDate: tomorrow, appointmentTime: '16:00', reason: 'Admin direct check' });
    const adminDirect = await request(app)
      .post(`/api/v1/appointments/${adminApptRes.body.data.appointment._id}/start-consultation`)
      .set('Authorization', `Bearer ${adminAuth.token}`)
      .send({ mode: 'consultation' });
    expect(adminDirect.status).toBe(201);
    expect(adminDirect.body.data.appointment.status).toBe('IN_PROGRESS');
    expect(await Patient.countDocuments({})).toBe(2);
  }, 60000);
});
