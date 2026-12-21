import http from 'node:http';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { initSocketServer } from '../src/config/socket.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { seedDefaultLabCatalog } from '../src/seeds/labCatalogSeed.js';
import { seedDefaultStoreCategories } from '../src/seeds/storeCatalogSeed.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import { dispatchNotification } from '../src/services/notification.service.js';
import { ROLES } from '../src/config/constants.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import Appointment from '../src/models/Appointment.js';
import Notification from '../src/models/Notification.js';
import SmsLog from '../src/models/SmsLog.js';
import Counter from '../src/models/Counter.js';

let replSet;
let httpServer;
let baseUrl;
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
  httpServer = http.createServer(app);
  initSocketServer(httpServer);
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const addr = httpServer.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
}, 120000);

afterAll(async () => {
  if (httpServer) {
    httpServer.closeAllConnections?.();
    await new Promise((resolve) => httpServer.close(resolve));
  }
  await disconnectDatabase();
  if (replSet) await replSet.stop();
}, 60000);

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Patient.deleteMany({}),
    PatientVisit.deleteMany({}),
    Appointment.deleteMany({}),
    Notification.deleteMany({}),
    SmsLog.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultLabCatalog();
  await seedDefaultStoreCategories();
});

describe('Phase 8 Live Queue, Socket.IO Notifications, Appointments, SMS, QR Cards & Advanced Search', () => {
  it('delivers multi-session Socket.IO queue & role-targeted notifications, QR scanning, appointments, reminders, SMS & search', async () => {
    const admin = await loginAs('Admin', 'AdminPass2026');
    const reception = await loginAs('Reception', 'Reception2026');
    const doctor = await loginAs('OPD doctor', 'DoctorPass2026');
    const lab = await loginAs('Laboratory', 'LabPass2026');

    // 1. Connect TWO separate real Socket.IO sessions (Reception & OPD Doctor)
    const recepSocket = ioClient(baseUrl, { auth: { token: reception.token }, transports: ['websocket'] });
    const docSocket = ioClient(baseUrl, { auth: { token: doctor.token }, transports: ['websocket'] });

    await Promise.all([
      new Promise((r) => recepSocket.on('connect', r)),
      new Promise((r) => docSocket.on('connect', r)),
    ]);

    const docNotifications = [];
    const recepNotifications = [];
    const queueEvents = [];
    docSocket.on('notification:new', (p) => docNotifications.push(p.notification));
    recepSocket.on('notification:new', (p) => recepNotifications.push(p.notification));
    docSocket.on('queue:updated', (p) => queueEvents.push(p));

    // Reception registers a new patient -> Doctor receives real-time QUEUE notification + queue:updated!
    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        firstName: 'Hanna',
        lastName: 'Birhanu',
        sex: 'FEMALE',
        ageYears: 24,
        phone: '0911665544',
        address: 'Lideta, Addis Ababa',
      });
    expect(regRes.status).toBe(201);
    const patient = regRes.body.data.patient;
    const visit = regRes.body.data.visit;

    await new Promise((r) => setTimeout(r, 350));
    expect(queueEvents.some((e) => e.action === 'VISIT_CREATED')).toBe(true);
    expect(docNotifications.some((n) => n.type === 'QUEUE' && n.recipientRole === 'OPD_DOCTOR')).toBe(true);
    // Role targeting check: Reception did NOT receive the OPD Doctor QUEUE notification!
    expect(recepNotifications.some((n) => n.recipientRole === 'OPD_DOCTOR')).toBe(false);

    // Duplicate notification deduplication check
    await dispatchNotification({
      recipientRole: ROLES.SYSTEM_ADMIN,
      type: 'LOW_STOCK',
      titleEn: 'Test Alert',
      messageEn: 'First',
      dedupeKey: 'test-dedupe-01',
    });
    await dispatchNotification({
      recipientRole: ROLES.SYSTEM_ADMIN,
      type: 'LOW_STOCK',
      titleEn: 'Test Alert',
      messageEn: 'Second duplicate',
      dedupeKey: 'test-dedupe-01',
    });
    const dedupedCount = await Notification.countDocuments({ dedupeKey: 'test-dedupe-01' });
    expect(dedupedCount).toBe(1);

    // 2. QR Patient Card: verify opaque payload contains NO medical history, requires auth, and verifies cleanly
    const qrCardRes = await request(app)
      .get(`/api/v1/patients/${patient._id}/qr-card`)
      .set('Authorization', `Bearer ${reception.token}`);
    expect(qrCardRes.status).toBe(200);
    const qrPayload = qrCardRes.body.data.qrPayload;
    expect(qrPayload).not.toContain('diagnosis');
    expect(qrPayload).not.toContain('Hanna');

    const unauthScan = await request(app)
      .post('/api/v1/patients/qr-lookup')
      .send({ qrData: qrPayload });
    expect(unauthScan.status).toBe(401);

    const authScan = await request(app)
      .post('/api/v1/patients/qr-lookup')
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({ qrData: qrPayload });
    expect(authScan.status).toBe(200);
    expect(authScan.body.data.patient.patientCode).toBe(patient.patientCode);

    // 3. Appointment scheduling, slot conflict protection, rescheduling, reminders & SMS provider checks
    // Compute +03:00 Addis Ababa date/time (+2h ahead of now) so buildScheduledAt lands cleanly inside 48h reminder window
    const targetEat = new Date(Date.now() + 2 * 3600000 + 3 * 3600000);
    const soonDate = targetEat.toISOString().slice(0, 10);
    const soonTime = targetEat.toISOString().slice(11, 16);

    try {
      const aptRes = await request(app)
        .post('/api/v1/appointments')
        .set('Authorization', `Bearer ${reception.token}`)
        .send({
          patientId: patient._id,
          doctorId: doctor.user._id,
          appointmentDate: soonDate,
          appointmentTime: '23:30',
          reason: 'Follow-up blood pressure check',
          sendConfirmationSms: true,
        });
      expect(aptRes.status).toBe(201);
      const aptId = aptRes.body.data.appointment._id;
      // With no SMS gateway env vars configured, SMS adapter strictly skips instead of faking delivery
      expect(aptRes.body.data.smsResult.configured).toBe(false);
      expect(aptRes.body.data.smsResult.status).toBe('SKIPPED_NO_PROVIDER');

      // Slot conflict blocked (409)
      const conflictApt = await request(app)
        .post('/api/v1/appointments')
        .set('Authorization', `Bearer ${reception.token}`)
        .send({
          patientId: patient._id,
          doctorId: doctor.user._id,
          appointmentDate: soonDate,
          appointmentTime: '23:30',
          reason: 'Overlapping slot',
        });
      expect(conflictApt.status).toBe(409);

      // Reschedule into upcoming 24h window so reminder dispatcher picks it up cleanly
      const resched = await request(app)
        .patch(`/api/v1/appointments/${aptId}`)
        .set('Authorization', `Bearer ${reception.token}`)
        .send({ appointmentDate: soonDate, appointmentTime: soonTime });
      expect(resched.status).toBe(200);
      expect(resched.body.data.appointment.status).toBe('RESCHEDULED');

      // Test Reminder Scheduling + Real Local HTTP SMS Webhook Gateway
      const smsPayloads = [];
      const mockGateway = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          smsPayloads.push(JSON.parse(Buffer.concat(chunks).toString()));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        });
      });
      await new Promise((r) => mockGateway.listen(0, '127.0.0.1', r));
      const gwPort = mockGateway.address().port;

      try {
        process.env.SMS_PROVIDER = 'CUSTOM_WEBHOOK';
        process.env.SMS_WEBHOOK_URL = `http://127.0.0.1:${gwPort}/sms`;

        const remRes = await request(app)
          .post('/api/v1/appointments/reminders/dispatch')
          .set('Authorization', `Bearer ${reception.token}`)
          .send({ withinHours: 48, sendSms: true });
        expect(remRes.status).toBe(200);
        expect(smsPayloads.length).toBe(1);
        expect(smsPayloads[0].to).toBe('0911665544');
      } finally {
        delete process.env.SMS_PROVIDER;
        delete process.env.SMS_WEBHOOK_URL;
        mockGateway.closeAllConnections?.();
        await new Promise((r) => mockGateway.close(r));
      }

      // 4. Advanced Indexed Search + RBAC Checks
      const patSearch = await request(app)
        .get('/api/v1/search?entity=PATIENTS&q=Hanna')
        .set('Authorization', `Bearer ${reception.token}`);
      expect(patSearch.status).toBe(200);
      expect(patSearch.body.data.items.length).toBe(1);

      const denyStockSearch = await request(app)
        .get('/api/v1/search?entity=STOCK_TRANSACTIONS')
        .set('Authorization', `Bearer ${lab.token}`);
      expect(denyStockSearch.status).toBe(403);

      const adminStockSearch = await request(app)
        .get('/api/v1/search?entity=STOCK_TRANSACTIONS')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(adminStockSearch.status).toBe(200);
    } finally {
      recepSocket.disconnect();
      docSocket.disconnect();
    }
  }, 60000);
});
