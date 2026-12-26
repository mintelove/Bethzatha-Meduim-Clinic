import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import TestCategory from '../src/models/TestCategory.js';
import PatientTransferEvent from '../src/models/PatientTransferEvent.js';
import { ROLES } from '../src/config/constants.js';

let replSet;
const users = {};
const tokens = {};
let labTest;
let radTest;

const TEST_PWD = 'ClinicPass123!';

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
  const pwHash = await argon2.hash(TEST_PWD);

  const defs = [
    { key: 'admin', username: 'default_admin', displayName: 'Default Clinic Admin', role: ROLES.SYSTEM_ADMIN },
    { key: 'dev', username: 'hidden_dev', displayName: 'Hidden Dev', role: ROLES.DEVELOPER },
    { key: 'rec1', username: 'rec1', displayName: 'Receptionist 1', role: ROLES.RECEPTIONIST },
    { key: 'rec2', username: 'rec2', displayName: 'Receptionist 2', role: ROLES.RECEPTIONIST },
    { key: 'opd1', username: 'opd1', displayName: 'OPD 1', role: ROLES.OPD_DOCTOR },
    { key: 'opd2', username: 'opd2', displayName: 'OPD 2', role: ROLES.OPD_DOCTOR },
    { key: 'lab1', username: 'lab1', displayName: 'Lab 1', role: ROLES.LABORATORY },
    { key: 'lab2', username: 'lab2', displayName: 'Lab 2', role: ROLES.LABORATORY },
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

  const labCat = await TestCategory.create({
    code: 'CHEM',
    nameEn: 'Chemistry',
    departmentType: 'LABORATORY',
    isActive: true,
  });
  const radCat = await TestCategory.create({
    code: 'XRAY',
    nameEn: 'Radiology',
    departmentType: 'RADIOLOGY',
    isActive: true,
  });

  labTest = await LaboratoryTestType.create({
    code: 'GLU',
    nameEn: 'Blood Glucose',
    categoryId: labCat._id,
    price: 0,
    sampleType: 'BLOOD',
    isActive: true,
    parameters: [{ key: 'glucose', label: 'Glucose', unit: 'mg/dL', inputType: 'NUMBER' }],
  });
  radTest = await LaboratoryTestType.create({
    code: 'CXR',
    nameEn: 'Chest X-Ray',
    categoryId: radCat._id,
    price: 0,
    sampleType: 'IMAGING',
    isActive: true,
  });
}, 60000);

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) await replSet.stop();
});

describe('Account Recipient Routing & Return-to-Original-Sender', () => {
  it('excludes DEVELOPER, separates Default Admin, and includes all active department accounts', async () => {
    const res = await request(app)
      .get('/api/v1/transfers/recipients?workflow=REGISTRATION_TO_OPD')
      .set('Authorization', `Bearer ${tokens.rec1}`)
      .expect(200);

    const { options, defaultAdmin, groups } = res.body.data;
    expect(defaultAdmin._id).toBe(String(users.admin._id));
    expect(groups.opd.map((u) => u._id).sort()).toEqual(
      [String(users.opd1._id), String(users.opd2._id)].sort()
    );
    expect(options.some((o) => o.mode === 'ALL_OPD')).toBe(true);
    expect(options.some((o) => o.mode === 'DEFAULT_ADMIN' && o.userId === String(users.admin._id))).toBe(true);
    expect(options.some((o) => o.userId === String(users.dev._id))).toBe(false);
    expect(options.some((o) => o.role === ROLES.DEVELOPER)).toBe(false);
  });

  it('Workflow A: Receptionist 1 -> OPD 2 -> Return to Original Sender -> Receptionist 1', async () => {
    const reg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${tokens.rec1}`)
      .send({
        fullName: 'Routing Patient A',
        sex: 'MALE',
        ageYears: 32,
        phone: '+251911000111',
        address: 'Addis Ababa',
        assignedDoctorId: String(users.opd2._id),
        recipientMode: 'SPECIFIC_USER',
        includeRegistrationFee: false,
        includeConsultationFee: false,
      })
      .expect(201);

    const visitId = reg.body.data.visit._id;
    const visitDoc = await PatientVisit.findById(visitId).lean();
    expect(String(visitDoc.originalSenderUserId)).toBe(String(users.rec1._id));
    expect(String(visitDoc.assignedDoctorId)).toBe(String(users.opd2._id));

    const dirRes = await request(app)
      .get(`/api/v1/transfers/recipients?workflow=OPD_TO_RECEPTION&visitId=${visitId}`)
      .set('Authorization', `Bearer ${tokens.opd2}`)
      .expect(200);
    expect(dirRes.body.data.originalSender._id).toBe(String(users.rec1._id));
    expect(dirRes.body.data.options[0].mode).toBe('RETURN_TO_SENDER');

    const retRes = await request(app)
      .post(`/api/v1/opd/visits/${visitId}/return-for-payment`)
      .set('Authorization', `Bearer ${tokens.opd2}`)
      .send({
        reason: 'Follow-up registration fee adjustment',
        recipientMode: 'RETURN_TO_SENDER',
      })
      .expect(200);

    expect(retRes.body.data.notification).toBeTruthy();
    const tr = await PatientTransferEvent.findOne({
      visitId,
      toDepartment: 'RECEPTION',
      routingStatus: 'RETURNED',
    }).lean();
    expect(tr).toBeTruthy();
    expect(String(tr.toUserId)).toBe(String(users.rec1._id));
    expect(String(tr.originalSenderUserId)).toBe(String(users.rec1._id));
    expect(tr.returnedAt).toBeTruthy();
  });

  it('Workflow B & D: OPD 2 -> Lab 1 (isolated from Lab 2), Return to Original Sender -> OPD 2, and ALL_LAB broadcast', async () => {
    const patient = await Patient.create({
      patientCode: 'BMC-RT0002',
      fullName: 'Routing Patient B',
      fullNameNormalized: 'routing patient b',
      sex: 'FEMALE',
      ageYears: 28,
      phone: '+251911000222',
      address: 'Addis Ababa',
      qrPayloadHash: 'hash-rt-2',
      registeredBy: users.rec1._id,
      updatedBy: users.rec1._id,
    });
    const visit = await PatientVisit.create({
      visitNumber: 'VIS-RT-0002',
      patientId: patient._id,
      visitDateBucket: '2026-12-24',
      tokenNumber: 91,
      status: 'IN_CONSULTATION',
      assignedDoctorId: users.opd2._id,
      originalSenderUserId: users.rec1._id,
      registeredBy: users.rec1._id,
    });

    // Specific Lab 1 request
    const labOrderRes = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${tokens.opd2}`)
      .send({
        patientId: String(patient._id),
        visitId: String(visit._id),
        recipientMode: 'SPECIFIC_USER',
        recipientUserId: String(users.lab1._id),
        testTypeIds: [String(labTest._id)],
      })
      .expect(201);

    const labReqId = labOrderRes.body.data.labRequest._id;
    const labReqItem = await LaboratoryRequestItem.findOne({ labRequestId: labReqId }).lean();
    expect(String(labOrderRes.body.data.labRequest.assignedRecipientUserId)).toBe(String(users.lab1._id));

    // Lab 1 sees it; Lab 2 does NOT see it
    const lab1List = await request(app)
      .get('/api/v1/lab/requests')
      .set('Authorization', `Bearer ${tokens.lab1}`)
      .expect(200);
    const lab2List = await request(app)
      .get('/api/v1/lab/requests')
      .set('Authorization', `Bearer ${tokens.lab2}`)
      .expect(200);
    expect(lab1List.body.data.requests.some((r) => String(r._id) === String(labReqId))).toBe(true);
    expect(lab2List.body.data.requests.some((r) => String(r._id) === String(labReqId))).toBe(false);

    // Save result & finalize with RETURN_TO_SENDER -> OPD 2
    await LaboratoryResult.create({
      labRequestId: labReqId,
      labRequestItemId: labReqItem._id,
      patientId: patient._id,
      visitId: visit._id,
      testTypeId: labTest._id,
      parameters: [{ key: 'glucose', label: 'Glucose', value: '95', unit: 'mg/dL', flag: 'NORMAL' }],
      enteredBy: users.lab1._id,
    });

    const finRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/finalize`)
      .set('Authorization', `Bearer ${tokens.lab1}`)
      .send({ recipientMode: 'RETURN_TO_SENDER' })
      .expect(200);

    const savedReq = await LaboratoryRequest.findById(labReqId).lean();
    expect(savedReq.reportRecipientMode).toBe('RETURN_TO_SENDER');
    expect(savedReq.deliveredToDoctorIds.map(String)).toEqual([String(users.opd2._id)]);
    expect(savedReq.returnedToSenderAt).toBeTruthy();
    expect(finRes.body.data.labRequest.deliverySummaryText).toMatch(/OPD 2/);

    // Workflow D: ALL_LAB broadcast visible to both Lab 1 & Lab 2
    const allLabRes = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${tokens.opd1}`)
      .send({
        patientId: String(patient._id),
        visitId: String(visit._id),
        recipientMode: 'ALL_LAB',
        testTypeIds: [String(radTest._id)],
      })
      .expect(201);
    const allLabId = allLabRes.body.data.labRequest._id;
    const lab2ListAfter = await request(app)
      .get('/api/v1/lab/requests')
      .set('Authorization', `Bearer ${tokens.lab2}`)
      .expect(200);
    expect(lab2ListAfter.body.data.requests.some((r) => String(r._id) === String(allLabId))).toBe(true);
  });

  it('Workflow E: forwarding to DEFAULT_ADMIN routes strictly to SYSTEM_ADMIN (not DEVELOPER)', async () => {
    const visit = await PatientVisit.findOne({ visitNumber: 'VIS-RT-0002' }).lean();
    const fwdRes = await request(app)
      .post('/api/v1/transfers/forward')
      .set('Authorization', `Bearer ${tokens.opd1}`)
      .send({
        visitId: String(visit._id),
        recipientMode: 'DEFAULT_ADMIN',
        reason: 'Escalated clinical review for Default Admin',
        workflow: 'GENERAL_FORWARD',
      })
      .expect(201);

    const toUid = String(fwdRes.body.data.transfer.toUserId?._id || fwdRes.body.data.transfer.toUserId);
    expect(toUid).toBe(String(users.admin._id));
    expect(fwdRes.body.data.transfer.toRole).toBe(ROLES.SYSTEM_ADMIN);
    expect(toUid).not.toBe(String(users.dev._id));
  });
});
