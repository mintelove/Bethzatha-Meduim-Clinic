import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { seedDefaultLabCatalog, syncBetezataLabCatalog } from '../src/seeds/labCatalogSeed.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import TestCategory from '../src/models/TestCategory.js';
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
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    LaboratoryResult.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    TestCategory.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await getOrCreateGlobalSettings();
  await seedInitialUsers();
  await seedDefaultLabCatalog();
  await syncBetezataLabCatalog();
});

describe('Laboratory/Radiology Historical Search, Active Separation & RBAC Permission Rules', () => {
  it('supports patient-name autocomplete, date/range filtering, radiology narrative summary, active separation, and strict RBAC', async () => {
    const recToken = await loginAs('Reception', 'RecTestPass123!');
    const opdToken = await loginAs('OPD doctor', 'OpdTestPass123!');
    const labToken = await loginAs('Laboratory', 'LabTestPass123!');
    const adminToken = await loginAs('Admin', 'AdmTestPass123!');

    const opdUser = await User.findOne({ role: 'OPD_DOCTOR' }).lean();
    const labUser = await User.findOne({ role: 'LABORATORY' }).lean();

    const pat1Res = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Bereket Dawit',
        sex: 'MALE',
        ageYears: 34,
        phone: '+251911220011',
        address: 'Bole',
        createInitialVisit: true,
        includeRegistrationFee: false,
      });
    expect(pat1Res.status).toBe(201);
    const pat1 = pat1Res.body.data.patient;
    const visit1 = pat1Res.body.data.visit;

    const pat2Res = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Selamawit Bekele',
        sex: 'FEMALE',
        ageYears: 27,
        phone: '+251911220022',
        address: 'Yeka',
        createInitialVisit: true,
        includeRegistrationFee: false,
      });
    expect(pat2Res.status).toBe(201);
    const pat2 = pat2Res.body.data.patient;
    const visit2 = pat2Res.body.data.visit;

    const cbcTest = await LaboratoryTestType.findOne({ code: 'CBC' }).lean();
    let radCat = await TestCategory.findOne({ departmentType: 'RADIOLOGY' }).lean();
    if (!radCat) {
      radCat = await TestCategory.create({
        code: 'RAD',
        nameEn: 'Radiology Imaging',
        departmentType: 'RADIOLOGY',
        isActive: true,
      });
    }
    const xrayTest = await LaboratoryTestType.create({
      code: 'CXR-QA',
      categoryId: radCat._id,
      nameEn: 'Chest X-Ray PA',
      sampleType: 'IMAGING',
      price: 450,
      isActive: true,
    });

    // Request 1 (Patient 1 - Finalized Lab CBC on 2026-12-10, AMENDED v2)
    const req1 = await LaboratoryRequest.create({
      requestNumber: 'LAB-HIST-0001',
      visitId: visit1._id,
      patientId: pat1._id,
      orderedByDoctorId: opdUser._id,
      paymentStatus: 'PAID',
      workflowStatus: 'RESULTS_READY',
      sampleNumber: 'SMP-0001',
      completedAt: new Date('2026-12-10T10:15:00.000Z'),
      createdAt: new Date('2026-12-10T08:00:00.000Z'),
    });
    const req1Item = await LaboratoryRequestItem.create({
      labRequestId: req1._id,
      visitId: visit1._id,
      testTypeId: cbcTest._id,
      testCodeSnapshot: cbcTest.code,
      testNameSnapshotEn: cbcTest.nameEn,
      departmentTypeSnapshot: 'LABORATORY',
      unitPriceSnapshot: 300,
      itemStatus: 'COMPLETED',
    });
    const res1Doc = await LaboratoryResult.create({
      labRequestId: req1._id,
      labRequestItemId: req1Item._id,
      visitId: visit1._id,
      patientId: pat1._id,
      enteredBy: labUser._id,
      verifiedBy: labUser._id,
      parameters: [
        { key: 'wbc', label: 'Total WBC', value: '6.8', unit: '10^9/L', referenceRange: '4.0 - 11.0', flag: 'NORMAL' },
      ],
      interpretation: 'Normal hematology counts',
      version: 2,
      amendmentHistory: [
        {
          version: 1,
          amendedBy: labUser._id,
          amendedAt: new Date('2026-12-10T11:00:00.000Z'),
          reason: 'Unit typo fixed',
        },
      ],
      resultStatus: 'FINALIZED',
      finalizedAt: new Date('2026-12-10T10:15:00.000Z'),
    });

    // Request 2 (Patient 2 - Finalized Radiology X-Ray on 2026-12-15)
    const req2 = await LaboratoryRequest.create({
      requestNumber: 'RAD-HIST-0002',
      visitId: visit2._id,
      patientId: pat2._id,
      orderedByDoctorId: opdUser._id,
      paymentStatus: 'PAID',
      workflowStatus: 'RESULTS_READY',
      sampleNumber: 'SMP-0002',
      completedAt: new Date('2026-12-15T14:30:00.000Z'),
      createdAt: new Date('2026-12-15T12:00:00.000Z'),
    });
    const req2Item = await LaboratoryRequestItem.create({
      labRequestId: req2._id,
      visitId: visit2._id,
      testTypeId: xrayTest._id,
      testCodeSnapshot: xrayTest.code,
      testNameSnapshotEn: xrayTest.nameEn,
      departmentTypeSnapshot: 'RADIOLOGY',
      unitPriceSnapshot: 450,
      itemStatus: 'COMPLETED',
    });
    await LaboratoryResult.create({
      labRequestId: req2._id,
      labRequestItemId: req2Item._id,
      visitId: visit2._id,
      patientId: pat2._id,
      enteredBy: labUser._id,
      verifiedBy: labUser._id,
      examinationType: 'Chest X-Ray PA',
      clinicalIndication: 'Persistent cough',
      radiologyFindings: 'Clear bilateral lung fields, normal cardiomediastinal silhouette.',
      impression: 'Normal Chest Radiograph',
      recommendations: 'Clinical correlation advised.',
      resultStatus: 'FINALIZED',
      finalizedAt: new Date('2026-12-15T14:30:00.000Z'),
    });

    // Request 3 (Patient 1 - Active IN_TESTING request — must NEVER appear in history & only in ACTIVE)
    const req3Active = await LaboratoryRequest.create({
      requestNumber: 'LAB-ACT-0003',
      visitId: visit1._id,
      patientId: pat1._id,
      orderedByDoctorId: opdUser._id,
      paymentStatus: 'PAID',
      workflowStatus: 'IN_TESTING',
    });
    await LaboratoryRequestItem.create({
      labRequestId: req3Active._id,
      visitId: visit1._id,
      testTypeId: cbcTest._id,
      testCodeSnapshot: cbcTest.code,
      testNameSnapshotEn: cbcTest.nameEn,
      departmentTypeSnapshot: 'LABORATORY',
      unitPriceSnapshot: 300,
      itemStatus: 'IN_TESTING',
    });

    // 1. Patient name autocomplete (partial name "Berek")
    const patSuggestRes = await request(app)
      .get('/api/v1/lab/history/patients?q=Berek')
      .set('Authorization', `Bearer ${labToken}`);
    expect(patSuggestRes.status).toBe(200);
    expect(patSuggestRes.body.data.patients).toHaveLength(1);
    expect(patSuggestRes.body.data.patients[0].fullName).toBe('Bereket Dawit');
    expect(patSuggestRes.body.data.patients[0].finalizedReportsCount).toBe(1);

    // 2. Strict Patient Isolation + Separation from Active Requests
    const pat1ReportsRes = await request(app)
      .get(`/api/v1/lab/history/reports?patientId=${pat1._id}`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(pat1ReportsRes.status).toBe(200);
    expect(pat1ReportsRes.body.data.reports.map((r) => r.requestNumber)).toEqual(['LAB-HIST-0001']);
    expect(pat1ReportsRes.body.data.reports[0].reportStatusLabel).toBe('AMENDED');

    // Verify ACTIVE scope excludes finalized reports and includes only active work
    const activeRes = await request(app)
      .get('/api/v1/lab/requests?scope=ACTIVE')
      .set('Authorization', `Bearer ${labToken}`);
    expect(activeRes.status).toBe(200);
    expect(activeRes.body.data.requests.map((r) => r.requestNumber)).toEqual(['LAB-ACT-0003']);

    // 3. Single Date & Date Range Filtering
    const singleDateRes = await request(app)
      .get('/api/v1/lab/history/reports?date=2026-12-10')
      .set('Authorization', `Bearer ${labToken}`);
    expect(singleDateRes.status).toBe(200);
    expect(singleDateRes.body.data.reports.map((r) => r.requestNumber)).toEqual(['LAB-HIST-0001']);

    const rangeRes = await request(app)
      .get('/api/v1/lab/history/reports?startDate=2026-12-14&endDate=2026-12-16')
      .set('Authorization', `Bearer ${labToken}`);
    expect(rangeRes.status).toBe(200);
    expect(rangeRes.body.data.reports.map((r) => r.requestNumber)).toEqual(['RAD-HIST-0002']);

    // 4. Department (RADIOLOGY) & Report Status (AMENDED) Filtering + Radiology summary
    const radOnlyRes = await request(app)
      .get('/api/v1/lab/history/reports?departmentType=RADIOLOGY')
      .set('Authorization', `Bearer ${labToken}`);
    expect(radOnlyRes.status).toBe(200);
    expect(radOnlyRes.body.data.reports).toHaveLength(1);
    expect(radOnlyRes.body.data.reports[0].isRadiologyOnly).toBe(true);
    expect(radOnlyRes.body.data.reports[0].resultSummaryText).toContain('Normal Chest Radiograph');

    const amendedRes = await request(app)
      .get('/api/v1/lab/history/reports?reportStatus=AMENDED')
      .set('Authorization', `Bearer ${labToken}`);
    expect(amendedRes.status).toBe(200);
    expect(amendedRes.body.data.reports.map((r) => r.requestNumber)).toEqual(['LAB-HIST-0001']);

    // 5. Permission rules: OPD Doctor & Admin allowed, Receptionist blocked with 403
    const opdAllowed = await request(app)
      .get('/api/v1/lab/history/reports')
      .set('Authorization', `Bearer ${opdToken}`);
    expect(opdAllowed.status).toBe(200);

    const adminAllowed = await request(app)
      .get('/api/v1/lab/history/reports')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminAllowed.status).toBe(200);

    const recBlockedReports = await request(app)
      .get('/api/v1/lab/history/reports')
      .set('Authorization', `Bearer ${recToken}`);
    expect(recBlockedReports.status).toBe(403);

    const recBlockedPatients = await request(app)
      .get('/api/v1/lab/history/patients')
      .set('Authorization', `Bearer ${recToken}`);
    expect(recBlockedPatients.status).toBe(403);

    // 6. Verify read-only immutability: finalized record version & updatedAt unchanged
    const afterDoc = await LaboratoryResult.findById(res1Doc._id).lean();
    expect(afterDoc.version).toBe(res1Doc.version);
    expect(new Date(afterDoc.updatedAt).getTime()).toBe(new Date(res1Doc.updatedAt).getTime());
  });
});
