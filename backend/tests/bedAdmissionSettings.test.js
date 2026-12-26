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
import ClinicRoom from '../src/models/ClinicRoom.js';
import ClinicBed from '../src/models/ClinicBed.js';
import Admission from '../src/models/Admission.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import AuditLog from '../src/models/AuditLog.js';
import Counter from '../src/models/Counter.js';
import Notification from '../src/models/Notification.js';
import PatientTransferEvent from '../src/models/PatientTransferEvent.js';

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
  if (replSet) await replSet.stop();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Patient.deleteMany({}),
    PatientVisit.deleteMany({}),
    ClinicRoom.deleteMany({}),
    ClinicBed.deleteMany({}),
    Admission.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    AuditLog.deleteMany({}),
    Counter.deleteMany({}),
    Notification.deleteMany({}),
    PatientTransferEvent.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
});

describe('Clinic Admission & Bed Assignment Settings — 3-Tier Pricing, CRUD, Safe Delete, RBAC & Overview', () => {
  it('enforces Admin-only permissions for room/bed/pricing management and implements exact Bed -> Room -> Global pricing priority without retroactive changes', async () => {
    const adminToken = await loginAs('Admin', 'AdmPass2026');
    const docToken = await loginAs('OPD doctor', 'DocPass2026');
    const recToken = await loginAs('Reception', 'RecPass2026');

    // RBAC: OPD Doctor and Reception cannot modify global pricing or create rooms
    const docPricingDenied = await request(app)
      .patch('/api/v1/admissions/pricing')
      .set('Authorization', `Bearer ${docToken}`)
      .send({ dailyBedPrice: 999 });
    expect(docPricingDenied.status).toBe(403);

    const recRoomDenied = await request(app)
      .post('/api/v1/admissions/rooms')
      .set('Authorization', `Bearer ${recToken}`)
      .send({ roomNumber: 'ROOM-99', name: 'Unauthorized Room', initialBedsCount: 1 });
    expect(recRoomDenied.status).toBe(403);

    // Admin creates Room 01 (inherits Global 400 ETB, 2 beds auto-generated)
    const r1Res = await request(app)
      .post('/api/v1/admissions/rooms')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        roomNumber: 'ROOM-01',
        name: 'General Admission Room 01',
        wardType: 'GENERAL',
        initialBedsCount: 2,
      });
    expect(r1Res.status).toBe(201);
    expect(r1Res.body.data.beds.length).toBe(2);

    // Admin creates Room 02 with room-specific price 500 ETB and 2 beds
    const r2Res = await request(app)
      .post('/api/v1/admissions/rooms')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        roomNumber: 'ROOM-02',
        name: 'Private Suite 02',
        wardType: 'PRIVATE',
        dailyPrice: 500,
        initialBedsCount: 2,
      });
    expect(r2Res.status).toBe(201);
    const room2Id = r2Res.body.data.room._id;
    const room2Bed1 = r2Res.body.data.beds[0];
    const room2Bed2 = r2Res.body.data.beds[1];

    // Admin sets Bed-specific price override (650 ETB) on Room 02 Bed 2
    const bedOverrideRes = await request(app)
      .patch(`/api/v1/admissions/beds/${room2Bed2._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ dailyPrice: 650, notes: 'VIP monitor bed' });
    expect(bedOverrideRes.status).toBe(200);

    // Verify effective prices returned by GET /admissions/rooms
    const roomsListRes = await request(app)
      .get('/api/v1/admissions/rooms?includeInactive=true')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(roomsListRes.status).toBe(200);

    const room1 = roomsListRes.body.data.rooms.find((r) => r.roomNumber === 'ROOM-01');
    const room2 = roomsListRes.body.data.rooms.find((r) => r.roomNumber === 'ROOM-02');
    expect(room1.effectiveRoomPrice).toBe(400);
    expect(room1.priceSource).toBe('GLOBAL');
    expect(room1.beds[0].effectiveDailyPrice).toBe(400);
    expect(room1.beds[0].priceSource).toBe('GLOBAL');

    expect(room2.effectiveRoomPrice).toBe(500);
    expect(room2.priceSource).toBe('ROOM');
    const r2b1Info = room2.beds.find((b) => b._id === room2Bed1._id);
    const r2b2Info = room2.beds.find((b) => b._id === room2Bed2._id);
    expect(r2b1Info.effectiveDailyPrice).toBe(500);
    expect(r2b1Info.priceSource).toBe('ROOM');
    expect(r2b2Info.effectiveDailyPrice).toBe(650);
    expect(r2b2Info.priceSource).toBe('BED');

    // Register 2 patients and admit them to verify Room (500) and Bed (650) billing
    const p1 = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({ fullName: 'Meron Assefa', sex: 'FEMALE', ageYears: 29, phone: '0911111111', address: 'Bole' });
    const p2 = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({ fullName: 'Dawit Hailu', sex: 'MALE', ageYears: 42, phone: '0922222222', address: 'Yeka' });

    // Admit p1 to Room 02 Bed 1 (Room price 500 ETB x 2 days = 1,000 ETB)
    const adm1 = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        visitId: p1.body.data.visit._id,
        bedId: room2Bed1._id,
        durationPreset: '2_DAYS',
        reasonForAdmission: 'IV fluid hydration',
      });
    expect(adm1.status).toBe(201);
    expect(adm1.body.data.admission.dailyRateSnapshot).toBe(500);
    expect(adm1.body.data.admission.totalAdmissionFee).toBe(1000);
    expect(adm1.body.data.admission.paymentStatus).toBe('PENDING');

    // Admit p2 to Room 02 Bed 2 (Bed override 650 ETB x 2 days = 1,300 ETB)
    const adm2 = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        visitId: p2.body.data.visit._id,
        bedId: room2Bed2._id,
        durationPreset: '2_DAYS',
        reasonForAdmission: 'Monitored inpatient observation',
      });
    expect(adm2.status).toBe(201);
    expect(adm2.body.data.admission.dailyRateSnapshot).toBe(650);
    expect(adm2.body.data.admission.totalAdmissionFee).toBe(1300);

    // Admin updates Room 02 price from 500 -> 750 ETB and Global price from 400 -> 450 ETB
    await request(app)
      .patch(`/api/v1/admissions/rooms/${room2Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ dailyPrice: 750 });
    await request(app)
      .patch('/api/v1/admissions/pricing')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ dailyBedPrice: 450, lateGraceMinutes: 45 });

    // Extending adm1 MUST preserve its original agreed 500 ETB/day (3 days = 1,500 ETB, NOT 2,250 ETB)
    const ext1 = await request(app)
      .post(`/api/v1/admissions/${adm1.body.data.admission._id}/extend`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({ additionalDays: 1, reason: 'Extra day recovery' });
    expect(ext1.status).toBe(200);
    expect(ext1.body.data.admission.dailyRateSnapshot).toBe(500);
    expect(ext1.body.data.admission.billableDays).toBe(3);
    expect(ext1.body.data.admission.totalAdmissionFee).toBe(1500);

    // Check Admin Dashboard Overview counts
    const ovRes = await request(app)
      .get('/api/v1/admissions/overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ovRes.status).toBe(200);
    expect(ovRes.body.data.activeAdmissions).toBe(2);
    expect(ovRes.body.data.occupiedBeds).toBe(2);
    expect(ovRes.body.data.pendingAdmissionPayments).toBe(2);
    expect(ovRes.body.data.pendingAdmissionBalance).toBe(2800); // 1500 + 1300
    expect(ovRes.body.data.defaultDailyPrice).toBe(450);
  });

  it('blocks maintenance/inactive rooms & beds from admission and prevents unsafe deletion of rooms/beds with history while allowing safe deletion of unused ones', async () => {
    const adminToken = await loginAs('Admin', 'AdmPass2026');
    const docToken = await loginAs('OPD doctor', 'DocPass2026');
    const recToken = await loginAs('Reception', 'RecPass2026');

    const maintRoomRes = await request(app)
      .post('/api/v1/admissions/rooms')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        roomNumber: 'MAINT-01',
        name: 'Renovation Room',
        roomStatus: 'MAINTENANCE',
        initialBedsCount: 1,
      });
    expect(maintRoomRes.status).toBe(201);
    const maintRoomId = maintRoomRes.body.data.room._id;
    const maintBedId = maintRoomRes.body.data.beds[0]._id;

    const pt = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({ fullName: 'Hanna Bekele', sex: 'FEMALE', ageYears: 25, phone: '0933333333', address: 'Kirkos' });

    // Admitting into maintenance bed/room is blocked (409)
    const blockedMaint = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        visitId: pt.body.data.visit._id,
        bedId: maintBedId,
        durationPreset: '1_DAY',
        reasonForAdmission: 'Test maintenance block',
      });
    expect(blockedMaint.status).toBe(409);

    // Unused maintenance room can be deleted safely (200)
    const safeDel = await request(app)
      .delete(`/api/v1/admissions/rooms/${maintRoomId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(safeDel.status).toBe(200);

    // Create active room, admit patient, then verify unsafe delete AND disable are blocked while occupied
    const activeRoom = await request(app)
      .post('/api/v1/admissions/rooms')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ roomNumber: 'ACT-01', name: 'Active Room', initialBedsCount: 1 });
    const actRoomId = activeRoom.body.data.room._id;
    const actBedId = activeRoom.body.data.beds[0]._id;

    const adm = await request(app)
      .post('/api/v1/admissions')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        visitId: pt.body.data.visit._id,
        bedId: actBedId,
        durationPreset: '1_DAY',
        reasonForAdmission: 'Observation stay',
      });
    expect(adm.status).toBe(201);

    // Disabling room with occupied bed is blocked (409)
    const disableOccupied = await request(app)
      .patch(`/api/v1/admissions/rooms/${actRoomId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ roomStatus: 'INACTIVE' });
    expect(disableOccupied.status).toBe(409);

    // Deleting bed or room with admission is blocked (409 UNSAFE_DELETE_USE_DEACTIVATE)
    const delBedBlocked = await request(app)
      .delete(`/api/v1/admissions/beds/${actBedId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delBedBlocked.status).toBe(409);
    expect(delBedBlocked.body.errorCode).toBe('UNSAFE_DELETE_USE_DEACTIVATE');

    const delRoomBlocked = await request(app)
      .delete(`/api/v1/admissions/rooms/${actRoomId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRoomBlocked.status).toBe(409);
    expect(delRoomBlocked.body.errorCode).toBe('UNSAFE_DELETE_USE_DEACTIVATE');

    // Discharge via Admin Override -> now room can be deactivated (200), but deletion STILL blocked due to historical record (409)
    const disch = await request(app)
      .post(`/api/v1/admissions/${adm.body.data.admission._id}/discharge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ adminOverride: true, overrideReason: 'Test override discharge' });
    expect(disch.status).toBe(200);

    const delHistoricalBlocked = await request(app)
      .delete(`/api/v1/admissions/rooms/${actRoomId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delHistoricalBlocked.status).toBe(409);

    const deactivateAfterDischarge = await request(app)
      .patch(`/api/v1/admissions/rooms/${actRoomId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ roomStatus: 'INACTIVE' });
    expect(deactivateAfterDischarge.status).toBe(200);
    expect(deactivateAfterDischarge.body.data.room.isActive).toBe(false);
  });
});
