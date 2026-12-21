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
import Diagnosis from '../src/models/Diagnosis.js';
import VitalSign from '../src/models/VitalSign.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import UltrasoundReport from '../src/models/UltrasoundReport.js';
import Prescription from '../src/models/Prescription.js';
import PrescriptionItem from '../src/models/PrescriptionItem.js';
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
    Diagnosis.deleteMany({}),
    VitalSign.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    LaboratoryResult.deleteMany({}),
    UltrasoundReport.deleteMany({}),
    Prescription.deleteMany({}),
    PrescriptionItem.deleteMany({}),
    Notification.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await getOrCreateGlobalSettings();
  await seedInitialUsers();
});

describe('Patient Reactivation, Full Medical History & Previous Lab Reports (16-Step E2E)', () => {
  it('supports returning patient card reactivation (0 ETB), OPD start consultation from history, duplicate guards, RBAC, and immutable Lab history search', async () => {
    const recToken = await loginAs('Reception', 'RecReact123!');
    const opdToken = await loginAs('OPD doctor', 'OpdReact123!');
    const labToken = await loginAs('Laboratory', 'LabReact123!');

    const category = await TestCategory.create({
      code: 'HEM',
      nameEn: 'Hematology',
      nameAm: 'ሄማቶሎጂ',
      departmentType: 'LABORATORY',
    });
    const testType = await LaboratoryTestType.create({
      categoryId: category._id,
      code: 'CBC-QA',
      nameEn: 'Complete Blood Count',
      nameAm: 'CBC',
      price: 300,
      sampleType: 'BLOOD',
      parameterTemplates: [
        { key: 'hgb', labelEn: 'Hemoglobin', unit: 'g/dL', minNormal: 12, maxNormal: 16, referenceRangeText: '12 - 16', inputType: 'NUMBER' },
        { key: 'wbc', labelEn: 'WBC', unit: 'x10^9/L', minNormal: 4, maxNormal: 11, referenceRangeText: '4 - 11', inputType: 'NUMBER' },
      ],
      isActive: true,
    });

    // 1. Register initial returning patient with 100 ETB registration fee & pay
    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Abebe Returning QA',
        sex: 'MALE',
        ageYears: 38,
        phone: '+251911223344',
        address: 'Yeka, Addis Ababa',
        createInitialVisit: true,
        includeRegistrationFee: true,
        includeConsultationFee: false,
        requireRegistrationPaymentGate: true,
        collectRegistrationPayment: {
          paymentMethod: 'CASH',
          amount: 100,
          idempotencyKey: 'reg-pay-react-001',
        },
      });
    expect(regRes.status).toBe(201);
    const patient = regRes.body.data.patient;
    const visit1 = regRes.body.data.visit;
    expect(patient.patientCode).toMatch(/^BMC-/);

    // 2. Complete Visit #1: vitals, consultation, diagnosis, lab report #1, complete visit
    await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/accept`)
      .set('Authorization', `Bearer ${opdToken}`)
      .expect(200);

    await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/vitals`)
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        bloodPressureSystolic: 122,
        bloodPressureDiastolic: 78,
        temperatureC: 36.8,
        pulseBpm: 74,
        spo2Percent: 98,
        weightKg: 70,
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/consultation`)
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        chiefComplaint: 'Initial fever evaluation',
        assessment: 'Mild anemia suspected',
        treatmentPlan: 'Monitor hemoglobin and hydrate',
        clinicalStatus: 'FINALIZED',
        diagnoses: [{ description: 'Mild Iron Deficiency', diagnosisType: 'PROVISIONAL', isPrimary: true }],
      })
      .expect(200);

    const labReq1Res = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({ visitId: visit1._id, testTypeIds: [testType._id], clinicalNotes: 'Baseline CBC' })
      .expect(201);
    const labReq1 = labReq1Res.body.data.labRequest;
    const inv1 = labReq1Res.body.data.invoice;

    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'pay-lab-1-qa')
      .send({ invoiceId: inv1._id, amount: inv1.totalAmount, paymentMethod: 'CASH' })
      .expect(201);

    await request(app)
      .post(`/api/v1/lab/requests/${labReq1._id}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ sampleType: 'BLOOD' })
      .expect(200);

    await request(app)
      .post(`/api/v1/lab/requests/${labReq1._id}/start-testing`)
      .set('Authorization', `Bearer ${labToken}`)
      .expect(200);

    const labItem1 = labReq1Res.body.data.items[0];
    await request(app)
      .post(`/api/v1/lab/requests/${labReq1._id}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: labItem1._id,
        parameters: [
          { key: 'hgb', label: 'Hemoglobin', value: '11.4', unit: 'g/dL', referenceRange: '12 - 16', flag: 'LOW' },
          { key: 'wbc', label: 'WBC', value: '6.8', unit: 'x10^9/L', referenceRange: '4 - 11', flag: 'NORMAL' },
        ],
        interpretation: 'Baseline mild low hemoglobin',
      })
      .expect(200);

    await request(app)
      .post(`/api/v1/lab/requests/${labReq1._id}/finalize`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ recipientMode: 'ALL' })
      .expect(200);

    const originalResult1 = await LaboratoryResult.findOne({ labRequestId: labReq1._id }).lean();
    expect(originalResult1).toBeTruthy();

    await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/complete`)
      .set('Authorization', `Bearer ${opdToken}`)
      .expect(200);

    // Backdate Visit #1 lab request completion so newest-first ordering is deterministic
    const olderDate = new Date(Date.now() - 2 * 86400000);
    await LaboratoryRequest.updateOne(
      { _id: labReq1._id },
      { $set: { completedAt: olderDate, createdAt: olderDate } }
    );

    const regInvoicesBefore = await InvoiceItem.countDocuments({ itemType: 'REGISTRATION' });
    expect(regInvoicesBefore).toBe(1);

    // 3. Reception searches returning patient by FULL NAME and by LOCAL PHONE (0911223344)
    const searchByName = await request(app)
      .get('/api/v1/patients?q=Abebe+Returning')
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(searchByName.body.data.patients).toHaveLength(1);
    const foundByName = searchByName.body.data.patients[0];
    expect(foundByName.registrationDate).toBeTruthy();
    expect(foundByName.roleSummary.lastVisitDate).toBeTruthy();
    expect(foundByName.roleSummary.previousVisitSummary).toContain(visit1.visitNumber);
    expect(foundByName.roleSummary.hasActiveVisit).toBe(false);

    const searchByPhone = await request(app)
      .get('/api/v1/patients?q=0911223344')
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(searchByPhone.body.data.patients).toHaveLength(1);
    expect(searchByPhone.body.data.patients[0].patientCode).toBe(patient.patientCode);

    // 4. RBAC: OPD Doctor & Lab cannot call Reception reactivate endpoint
    await request(app)
      .post(`/api/v1/patients/${patient._id}/reactivate`)
      .set('Authorization', `Bearer ${opdToken}`)
      .send({})
      .expect(403);
    await request(app)
      .post(`/api/v1/patients/${patient._id}/reactivate`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({})
      .expect(403);

    // 5. Receptionist reactivates returning patient card -> 0 ETB registration fee, new Visit #2
    const reactRes = await request(app)
      .post(`/api/v1/patients/${patient._id}/reactivate`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        visitType: 'FOLLOW_UP',
        priority: 'NORMAL',
        chiefComplaint: 'Follow-up CBC check',
        includeConsultationFee: false,
      })
      .expect(201);

    expect(reactRes.body.data.registrationFeeAmount).toBe(0);
    expect(reactRes.body.data.patient.patientCode).toBe(patient.patientCode);
    const visit2 = reactRes.body.data.visit;
    expect(visit2._id).not.toBe(visit1._id);
    expect(visit2.visitNumber).not.toBe(visit1.visitNumber);
    expect(visit2.status).toBe('OPD_WAITING');

    const regInvoicesAfter = await InvoiceItem.countDocuments({ itemType: 'REGISTRATION' });
    expect(regInvoicesAfter).toBe(1); // NO new registration fee invoice created!

    // 6. Duplicate active visit guard on reactivate & /visits
    const dupReact = await request(app)
      .post(`/api/v1/patients/${patient._id}/reactivate`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({})
      .expect(409);
    expect(dupReact.body.errorCode).toBe('ACTIVE_VISIT_EXISTS');

    await request(app)
      .post('/api/v1/visits')
      .set('Authorization', `Bearer ${recToken}`)
      .send({ patientId: patient._id, includeRegistrationFee: true })
      .expect(409);

    // 7. RBAC: Receptionist history hides clinical consultations & lab results
    const recHistory = await request(app)
      .get(`/api/v1/patients/${patient._id}/history`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(recHistory.body.data.accessScope).toBe('RECEPTION');
    expect(recHistory.body.data.consultations).toBeUndefined();
    expect(recHistory.body.data.labRequests).toBeUndefined();

    // 8. OPD Doctor searches patient & opens full history popup data
    const opdHistory = await request(app)
      .get(`/api/v1/patients/${patient._id}/history`)
      .set('Authorization', `Bearer ${opdToken}`)
      .expect(200);
    expect(opdHistory.body.data.accessScope).toBe('OPD_CLINICAL');
    expect(opdHistory.body.data.consultations).toHaveLength(1);
    expect(opdHistory.body.data.diagnoses).toHaveLength(1);
    expect(opdHistory.body.data.vitalSigns).toHaveLength(1);
    expect(opdHistory.body.data.labRequests).toHaveLength(1);
    expect(opdHistory.body.data.servicePaymentSummary.paidLabRequestsCount).toBe(1);

    // 9. RBAC: Receptionist & Lab cannot start OPD consultation from history
    await request(app)
      .post(`/api/v1/opd/patients/${patient._id}/start-consultation`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({})
      .expect(403);
    await request(app)
      .post(`/api/v1/opd/patients/${patient._id}/start-consultation`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({})
      .expect(403);

    // 10. OPD Doctor clicks "Start New Consultation / Investigation" -> accepts Visit #2 (no duplicate!)
    const startFromHist = await request(app)
      .post(`/api/v1/opd/patients/${patient._id}/start-consultation`)
      .set('Authorization', `Bearer ${opdToken}`)
      .send({})
      .expect(200);
    expect(startFromHist.body.data.reusedActiveVisit).toBe(true);
    expect(startFromHist.body.data.acceptedFromQueue).toBe(true);
    expect(startFromHist.body.data.visit._id).toBe(visit2._id);
    expect(startFromHist.body.data.visit.status).toBe('IN_CONSULTATION');

    const totalVisitsNow = await PatientVisit.countDocuments({ patientId: patient._id });
    expect(totalVisitsNow).toBe(2); // Visit #1 (completed) + Visit #2 (accepted), ZERO duplicates

    // 11. OPD orders Lab Request #2 under Visit #2, Reception pays, Lab finalizes Report #2
    const labReq2Res = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({ visitId: visit2._id, testTypeIds: [testType._id], clinicalNotes: 'Follow-up CBC' })
      .expect(201);
    const labReq2 = labReq2Res.body.data.labRequest;
    const inv2 = labReq2Res.body.data.invoice;
    expect(labReq2.requestNumber).not.toBe(labReq1.requestNumber);

    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'pay-lab-2-qa')
      .send({ invoiceId: inv2._id, amount: inv2.totalAmount, paymentMethod: 'CASH' })
      .expect(201);

    await request(app)
      .post(`/api/v1/lab/requests/${labReq2._id}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ sampleType: 'BLOOD' })
      .expect(200);
    await request(app)
      .post(`/api/v1/lab/requests/${labReq2._id}/start-testing`)
      .set('Authorization', `Bearer ${labToken}`)
      .expect(200);

    const labItem2 = labReq2Res.body.data.items[0];
    await request(app)
      .post(`/api/v1/lab/requests/${labReq2._id}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: labItem2._id,
        parameters: [
          { key: 'hgb', label: 'Hemoglobin', value: '13.9', unit: 'g/dL', referenceRange: '12 - 16', flag: 'NORMAL' },
          { key: 'wbc', label: 'WBC', value: '7.1', unit: 'x10^9/L', referenceRange: '4 - 11', flag: 'NORMAL' },
        ],
        interpretation: 'Improved hemoglobin level',
      })
      .expect(200);

    await request(app)
      .post(`/api/v1/lab/requests/${labReq2._id}/finalize`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ recipientMode: 'ALL' })
      .expect(200);

    // 12. Lab searches previous reports by LOCAL PHONE (0911223344) & Patient ID & Name
    const labPatSearch = await request(app)
      .get('/api/v1/lab/history/patients?q=0911223344')
      .set('Authorization', `Bearer ${labToken}`)
      .expect(200);
    expect(labPatSearch.body.data.patients).toHaveLength(1);
    expect(labPatSearch.body.data.patients[0].finalizedReportsCount).toBe(2);

    const labReportsByPhone = await request(app)
      .get('/api/v1/lab/history/reports?q=0911223344')
      .set('Authorization', `Bearer ${labToken}`)
      .expect(200);
    const reports = labReportsByPhone.body.data.reports;
    expect(reports).toHaveLength(2);
    // Newest-to-oldest order: Report #2 first, Report #1 second
    expect(reports[0]._id).toBe(labReq2._id);
    expect(reports[1]._id).toBe(labReq1._id);
    expect(reports[0].items[0].result.parameters[0].value).toBe('13.9');
    expect(reports[1].items[0].result.parameters[0].value).toBe('11.4');
    expect(reports[1].items[0].result.parameters[0].flag).toBe('LOW');

    // Verify Report #1 was NEVER mutated or overwritten
    const checkResult1 = await LaboratoryResult.findOne({ labRequestId: labReq1._id }).lean();
    expect(checkResult1.parameters[0].value).toBe(originalResult1.parameters[0].value);
    expect(checkResult1.interpretation).toBe('Baseline mild low hemoglobin');

    // 13. Complete Visit #2, then verify OPD starting consultation from history creates Visit #3 (0 ETB)
    await request(app)
      .post(`/api/v1/opd/visits/${visit2._id}/complete`)
      .set('Authorization', `Bearer ${opdToken}`)
      .expect(200);

    const startVisit3 = await request(app)
      .post(`/api/v1/opd/patients/${patient._id}/start-consultation`)
      .set('Authorization', `Bearer ${opdToken}`)
      .send({ chiefComplaint: 'Third follow-up from history' })
      .expect(201);
    expect(startVisit3.body.data.reusedActiveVisit).toBe(false);
    expect(startVisit3.body.data.registrationFeeAmount).toBe(0);
    expect(startVisit3.body.data.visit.status).toBe('IN_CONSULTATION');
    expect(startVisit3.body.data.visit.visitNumber).not.toBe(visit2.visitNumber);

    // Zero duplicate Patient records, zero extra registration invoices
    expect(await Patient.countDocuments({ phoneNormalized: '+251911223344' })).toBe(1);
    expect(await InvoiceItem.countDocuments({ itemType: 'REGISTRATION' })).toBe(1);
    expect(await PatientVisit.countDocuments({ patientId: patient._id })).toBe(3);

    // 14. Global patient search (/api/v1/search?entity=PATIENTS) by partial name, local phone, intl phone, and ID
    const globalPartial = await request(app)
      .get('/api/v1/search?entity=PATIENTS&q=Return')
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(globalPartial.body.data.items).toHaveLength(1);
    expect(globalPartial.body.data.items[0].patientCode).toBe(patient.patientCode);
    expect(globalPartial.body.data.items[0].roleSummary.hasActiveVisit).toBe(true);
    expect(globalPartial.body.data.items[0].roleSummary.lastVisitDate).toBeTruthy();

    const globalLocalPhone = await request(app)
      .get('/api/v1/search?entity=PATIENTS&q=0911223344')
      .set('Authorization', `Bearer ${opdToken}`)
      .expect(200);
    expect(globalLocalPhone.body.data.items).toHaveLength(1);
    expect(globalLocalPhone.body.data.items[0].patientCode).toBe(patient.patientCode);

    const globalIntlPhone = await request(app)
      .get('/api/v1/search?entity=PATIENTS&q=%2B251911223344')
      .set('Authorization', `Bearer ${opdToken}`)
      .expect(200);
    expect(globalIntlPhone.body.data.items).toHaveLength(1);

    const globalById = await request(app)
      .get(`/api/v1/search?entity=PATIENTS&q=${encodeURIComponent(patient.patientCode)}`)
      .set('Authorization', `Bearer ${recToken}`)
      .expect(200);
    expect(globalById.body.data.items).toHaveLength(1);
  }, 60000);
});
