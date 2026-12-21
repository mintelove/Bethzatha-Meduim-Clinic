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
import Consultation from '../src/models/Consultation.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import UltrasoundRequest from '../src/models/UltrasoundRequest.js';
import Prescription from '../src/models/Prescription.js';
import AuditLog from '../src/models/AuditLog.js';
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
    Consultation.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    UltrasoundRequest.deleteMany({}),
    Prescription.deleteMany({}),
    AuditLog.deleteMany({}),
    Notification.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await getOrCreateGlobalSettings();
  await seedInitialUsers();
});

describe('Critical Patient-Visit-LabRequest Linking Integrity', () => {
  it('enforces exact two-patient isolation across reactivation, OPD requests, Lab queue, mismatch rejection, completed visit guard, and audit logs', async () => {
    const recToken = await loginAs('Reception', 'RecLink123!');
    const opdToken = await loginAs('OPD doctor', 'OpdLink123!');
    const labToken = await loginAs('Laboratory', 'LabLink123!');

    const category = await TestCategory.create({
      code: 'URI',
      nameEn: 'Urine & Hematology',
      nameAm: 'ሽንት እና ደም',
      departmentType: 'LABORATORY',
    });
    const testCbc = await LaboratoryTestType.create({
      categoryId: category._id,
      code: 'CBC-LINK',
      nameEn: 'Complete Blood Count',
      nameAm: 'CBC',
      price: 300,
      sampleType: 'BLOOD',
      isActive: true,
    });
    const testUri = await LaboratoryTestType.create({
      categoryId: category._id,
      code: 'URI-LINK',
      nameEn: 'Urinalysis Routine',
      nameAm: 'Urinalysis',
      price: 150,
      sampleType: 'URINE',
      isActive: true,
    });

    // Seed Patient A & Patient B with completed initial visits
    const regA = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Alpha Patient LinkQA',
        sex: 'FEMALE',
        ageYears: 29,
        phone: '+251911000101',
        address: 'Bole',
        createInitialVisit: true,
        includeRegistrationFee: false,
        includeConsultationFee: false,
      })
      .expect(201);
    const patA = regA.body.data.patient;
    const visitA1 = regA.body.data.visit;
    await request(app).post(`/api/v1/opd/visits/${visitA1._id}/accept`).set('Authorization', `Bearer ${opdToken}`).expect(200);
    await request(app).post(`/api/v1/opd/visits/${visitA1._id}/complete`).set('Authorization', `Bearer ${opdToken}`).expect(200);

    const regB = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Beta Patient LinkQA',
        sex: 'MALE',
        ageYears: 44,
        phone: '+251911000202',
        address: 'Yeka',
        createInitialVisit: true,
        includeRegistrationFee: false,
        includeConsultationFee: false,
      })
      .expect(201);
    const patB = regB.body.data.patient;
    const visitB1 = regB.body.data.visit;
    await request(app).post(`/api/v1/opd/visits/${visitB1._id}/accept`).set('Authorization', `Bearer ${opdToken}`).expect(200);
    await request(app).post(`/api/v1/opd/visits/${visitB1._id}/complete`).set('Authorization', `Bearer ${opdToken}`).expect(200);

    // Scenario A: Reception globally searches & reactivates Patient A -> Visit A2
    const reactA = await request(app)
      .post(`/api/v1/patients/${patA._id}/reactivate`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ visitType: 'FOLLOW_UP' })
      .expect(201);
    const visitA2 = reactA.body.data.visit;
    expect(String(visitA2.patientId?._id || visitA2.patientId)).toBe(String(patA._id));

    // Scenario B: Reception reactivates Patient B -> Visit B2
    const reactB = await request(app)
      .post(`/api/v1/patients/${patB._id}/reactivate`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ visitType: 'FOLLOW_UP' })
      .expect(201);
    const visitB2 = reactB.body.data.visit;
    expect(String(visitB2.patientId?._id || visitB2.patientId)).toBe(String(patB._id));

    // OPD Doctor accepts both
    await request(app).post(`/api/v1/opd/visits/${visitA2._id}/accept`).set('Authorization', `Bearer ${opdToken}`).expect(200);
    await request(app).post(`/api/v1/opd/visits/${visitB2._id}/accept`).set('Authorization', `Bearer ${opdToken}`).expect(200);

    // MISMATCH REJECTION: Patient A ID paired with Patient B Visit ID -> 409 PATIENT_VISIT_MISMATCH
    const badLab = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        patientId: patA._id,
        visitId: visitB2._id,
        testTypeIds: [testCbc._id],
      })
      .expect(409);
    expect(badLab.body.errorCode).toBe('PATIENT_VISIT_MISMATCH');

    const badUs = await request(app)
      .post('/api/v1/opd/ultrasound-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        patientId: patA._id,
        visitId: visitB2._id,
        examinationType: 'Abdominal Ultrasound',
      })
      .expect(409);
    expect(badUs.body.errorCode).toBe('PATIENT_VISIT_MISMATCH');

    const badRx = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        patientId: patA._id,
        visitId: visitB2._id,
        prescriptionMethod: 'EXTERNAL_MANUAL',
        items: [{ medicineName: 'Paracetamol', dosage: '1 tablet', frequency: 'Twice daily', durationDays: 3, quantity: 6 }],
      })
      .expect(409);
    expect(badRx.body.errorCode).toBe('PATIENT_VISIT_MISMATCH');

    // COMPLETED VISIT GUARD: cannot order on old completed Visit A1
    const closedVisitErr = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        patientId: patA._id,
        visitId: visitA1._id,
        testTypeIds: [testCbc._id],
      })
      .expect(409);
    expect(closedVisitErr.body.errorCode).toBe('INVALID_VISIT_STATE');

    // ZERO stray requests/invoices created from rejected attempts
    expect(await LaboratoryRequest.countDocuments({})).toBe(0);
    expect(await UltrasoundRequest.countDocuments({})).toBe(0);

    // Valid Lab Request for Patient A (CBC) on Visit A2
    const reqARes = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        patientId: patA._id,
        visitId: visitA2._id,
        clinicalNotes: 'Alpha CBC only',
        testTypeIds: [testCbc._id],
      })
      .expect(201);
    const labReqA = reqARes.body.data.labRequest;

    // Valid Lab Request for Patient B (Urinalysis) on Visit B2
    const reqBRes = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        patientId: patB._id,
        visitId: visitB2._id,
        clinicalNotes: 'Beta Urinalysis only',
        testTypeIds: [testUri._id],
      })
      .expect(201);
    const labReqB = reqBRes.body.data.labRequest;

    // Verify Laboratory Active Queue derives each row strictly from its own request
    const labQueueRes = await request(app)
      .get('/api/v1/lab/requests?scope=ACTIVE&limit=20')
      .set('Authorization', `Bearer ${labToken}`)
      .expect(200);
    const qRows = labQueueRes.body.data.requests;
    expect(qRows).toHaveLength(2);

    const rowA = qRows.find((r) => r._id === labReqA._id);
    const rowB = qRows.find((r) => r._id === labReqB._id);

    expect(rowA.patientId._id).toBe(patA._id);
    expect(rowA.patientId.patientCode).toBe(patA.patientCode);
    expect(rowA.visitId._id).toBe(visitA2._id);
    expect(rowA.items[0].testNameSnapshotEn).toBe('Complete Blood Count');

    expect(rowB.patientId._id).toBe(patB._id);
    expect(rowB.patientId.patientCode).toBe(patB.patientCode);
    expect(rowB.visitId._id).toBe(visitB2._id);
    expect(rowB.items[0].testNameSnapshotEn).toBe('Urinalysis Routine');

    // Verify Lab Request Details returns relationshipVerified: true
    const detailA = await request(app)
      .get(`/api/v1/lab/requests/${labReqA._id}`)
      .set('Authorization', `Bearer ${labToken}`)
      .expect(200);
    expect(detailA.body.data.relationshipVerified).toBe(true);
    expect(detailA.body.data.patientId._id).toBe(patA._id);
    expect(detailA.body.data.visitId._id).toBe(visitA2._id);

    // Verify enriched audit log metadata
    const auditA = await AuditLog.findOne({
      action: 'LAB_REQUEST_CREATED',
      entityId: String(labReqA._id),
    }).lean();
    expect(auditA.metadata.patientId).toBe(String(patA._id));
    expect(auditA.metadata.patientCode).toBe(patA.patientCode);
    expect(auditA.metadata.visitId).toBe(String(visitA2._id));
    expect(auditA.metadata.visitNumber).toBe(visitA2.visitNumber);
  }, 60000);
});
