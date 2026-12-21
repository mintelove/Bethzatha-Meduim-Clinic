import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { seedDefaultLabCatalog, syncBetezataLabCatalog } from '../src/seeds/labCatalogSeed.js';
import { seedDefaultStoreCategories } from '../src/seeds/storeCatalogSeed.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import Consultation from '../src/models/Consultation.js';
import VitalSign from '../src/models/VitalSign.js';
import Diagnosis from '../src/models/Diagnosis.js';
import Allergy from '../src/models/Allergy.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import UltrasoundRequest from '../src/models/UltrasoundRequest.js';
import UltrasoundReport from '../src/models/UltrasoundReport.js';
import MedicineCategory from '../src/models/MedicineCategory.js';
import Medicine from '../src/models/Medicine.js';
import InventoryBatch from '../src/models/InventoryBatch.js';
import StockTransaction from '../src/models/StockTransaction.js';
import Prescription from '../src/models/Prescription.js';
import PrescriptionItem from '../src/models/PrescriptionItem.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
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
    VitalSign.deleteMany({}),
    Diagnosis.deleteMany({}),
    Allergy.deleteMany({}),
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    LaboratoryResult.deleteMany({}),
    UltrasoundRequest.deleteMany({}),
    UltrasoundReport.deleteMany({}),
    MedicineCategory.deleteMany({}),
    Medicine.deleteMany({}),
    InventoryBatch.deleteMany({}),
    StockTransaction.deleteMany({}),
    Prescription.deleteMany({}),
    PrescriptionItem.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    Notification.deleteMany({}),
    PatientTransferEvent.deleteMany({}),
    AuditLog.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await getOrCreateGlobalSettings();
  await seedInitialUsers();
  await seedDefaultLabCatalog();
  await syncBetezataLabCatalog();
  await seedDefaultStoreCategories();
});

describe('Betezata Medium Clinic — Complete End-to-End Workflows & Catalog Verification', () => {
  it('supports Admin acting directly as OPD Doctor, independent Ultrasound (500 ETB -> Admin PAID notification -> Report), Lab report persistence & strict catalog pricing', async () => {
    const adminToken = await loginAs('Admin', 'AdminPass123!');
    const receptionToken = await loginAs('Reception', 'RecPass123!');
    const opdToken = await loginAs('OPD doctor', 'OpdPass123!');
    const labToken = await loginAs('Laboratory', 'LabPass123!');

    // 1. Verify Lab Catalog exact pricing & package restriction rules
    const catalogRes = await request(app)
      .get('/api/v1/opd/lab-catalog')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(catalogRes.status).toBe(200);
    const activeTests = catalogRes.body.data.tests;
    const findCode = (c) => activeTests.find((t) => t.code === c);

    expect(findCode('CBC')?.price).toBe(300);
    expect(findCode('CBC')?.isPackage).toBe(true);
    expect(findCode('CBE-MORPH')?.price).toBe(300);
    expect(findCode('CBE-BF')?.price).toBe(500);
    expect(findCode('URINE-PKG')?.price).toBe(300);
    expect(findCode('PARA-PKG')?.price).toBe(300);
    expect(findCode('BACT-PKG')?.price).toBe(300);
    expect(findCode('US-ABD')?.price).toBe(500);
    expect(findCode('US-OB')?.price).toBe(500);

    // Register a patient and pay registration fee (100 ETB)
    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        fullName: 'Almaz Bekele Tadesse',
        sex: 'FEMALE',
        ageYears: 31,
        phone: '+251911223344',
        address: 'Bole, Addis Ababa',
        includeRegistrationFee: true,
        collectRegistrationPayment: {
          paymentMethod: 'CASH',
          idempotencyKey: 'reg-pay-cw-001',
        },
        chiefComplaint: 'RUQ abdominal discomfort',
      });
    expect(regRes.status).toBe(201);
    const patientId = regRes.body.data.patient._id;
    const visitId = regRes.body.data.visit._id;

    // 2. Receptionist MUST be blocked (403) from clinical OPD & Lab routes
    const forbidUs = await request(app)
      .post('/api/v1/opd/ultrasound-requests')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ visitId, examinationType: 'Abdominal Ultrasound' });
    expect(forbidUs.status).toBe(403);

    // 3. Admin acts as OPD Doctor without switching user: accepts visit & saves consultation
    const acceptRes = await request(app)
      .post(`/api/v1/opd/visits/${visitId}/accept`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.visit.status).toBe('IN_CONSULTATION');

    const consultRes = await request(app)
      .post(`/api/v1/opd/visits/${visitId}/consultation`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        chiefComplaint: 'RUQ pain',
        assessment: 'Rule out cholelithiasis and anemia',
        clinicalStatus: 'DRAFT',
      });
    expect(consultRes.status).toBe(200);

    // Unsupported/inactive test (legacy LFT) & sub-component check must return 400
    const inactiveLft = await LaboratoryTestType.findOne({ code: 'LFT' }).lean();
    if (inactiveLft) {
      const badLabRes = await request(app)
        .post('/api/v1/opd/lab-requests')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ visitId, testTypeIds: [inactiveLft._id.toString()] });
      expect(badLabRes.status).toBe(400);
    }

    const childComponent = await LaboratoryTestType.findOne({ code: 'CBC-WBC' }).lean();
    if (childComponent) {
      const badCompRes = await request(app)
        .post('/api/v1/opd/lab-requests')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ visitId, testTypeIds: [childComponent._id.toString()] });
      expect(badCompRes.status).toBe(400);
    }

    // 4. Independent Ultrasound-Only Request (500 ETB exact, NOT sent to Laboratory queue)
    const usReqRes = await request(app)
      .post('/api/v1/opd/ultrasound-requests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        visitId,
        examinationType: 'Abdominal Ultrasound',
        clinicalIndication: 'RUQ pain — rule out gallstones',
        priority: 'ROUTINE',
      });
    expect(usReqRes.status).toBe(201);
    const { ultrasoundRequest, invoice: usInvoice } = usReqRes.body.data;
    expect(ultrasoundRequest.feeAmount).toBe(500);
    expect(ultrasoundRequest.paymentStatus).toBe('AWAITING_PAYMENT');
    expect(ultrasoundRequest.examinationStatus).toBe('WAITING_FOR_PAYMENT');
    expect(usInvoice.invoiceCategory).toBe('ULTRASOUND');
    expect(usInvoice.totalAmount).toBe(500);

    // Assert NO LaboratoryRequest was created for Ultrasound-Only workflow
    const labCountBefore = await LaboratoryRequest.countDocuments({ visitId });
    expect(labCountBefore).toBe(0);

    // Unpaid Ultrasound cannot be saved/performed before 500 ETB Reception payment (402)
    const unpaidAttempt = await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        patientId,
        visitId,
        ultrasoundRequestId: ultrasoundRequest._id,
        examinationType: 'Abdominal Ultrasound',
        findings: 'Unpaid attempt',
        impression: 'Should fail',
        reportStatus: 'FINALIZED',
      });
    expect(unpaidAttempt.status).toBe(402);

    // Reception Cashier collects 500 ETB -> Admin receives explicit PAID notification
    const payUsRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'pay-us-500-001')
      .send({ invoiceId: usInvoice._id, amount: 500, paymentMethod: 'CASH' });
    expect(payUsRes.status, JSON.stringify(payUsRes.body)).toBe(201);
    expect(payUsRes.body.data.invoice.status).toBe('PAID');

    const adminNotifRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminNotifRes.status).toBe(200);
    const usPaidNotif = adminNotifRes.body.data.notifications.find(
      (n) => n.entityType === 'UltrasoundRequest' && /ULTRASOUND PAYMENT COMPLETED/i.test(n.titleEn)
    );
    expect(usPaidNotif).toBeTruthy();
    expect(usPaidNotif.messageEn).toMatch(/Almaz Bekele Tadesse/);
    expect(usPaidNotif.messageEn).toMatch(/500\.00 ETB/);
    expect(usPaidNotif.messageEn).toMatch(/Status:\s*PAID/i);

    // Admin now performs & finalizes the Ultrasound examination
    const usReportRes = await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        patientId,
        visitId,
        ultrasoundRequestId: ultrasoundRequest._id,
        examinationType: 'Abdominal Ultrasound',
        clinicalIndication: 'RUQ pain',
        findings: 'Liver normal size and echogenicity. Gallbladder distended, no calculi.',
        impression: 'Normal abdominal ultrasound.',
        reportStatus: 'FINALIZED',
      });
    expect(usReportRes.status).toBe(201);
    const completedUsReq = await UltrasoundRequest.findById(ultrasoundRequest._id).lean();
    expect(completedUsReq.status).toBe('REPORT_FINALIZED');
    expect(completedUsReq.examinationStatus).toBe('REPORT_FINALIZED');
    expect(completedUsReq.paymentStatus).toBe('PAID');

    // 5. Critical Fix — Lab Workflow & Finalized Lab Report Visibility in OPD (for both Admin & OPD Doctor)
    const cbcId = findCode('CBC')._id;
    const bfId = findCode('CBE-BF')._id; // 500 ETB
    const labReqRes = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ visitId, testTypeIds: [cbcId, bfId], clinicalNotes: 'Check CBC and BF' });
    expect(labReqRes.status).toBe(201);
    expect(labReqRes.body.data.invoice.totalAmount).toBe(800);
    const labReqId = labReqRes.body.data.labRequest._id;
    const labInvoiceId = labReqRes.body.data.invoice._id;

    // Pay Lab invoice
    const payLabRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'pay-lab-800-001')
      .send({ invoiceId: labInvoiceId, amount: 800, paymentMethod: 'CASH' });
    expect(payLabRes.status, JSON.stringify(payLabRes.body)).toBe(201);

    // Confirm listActiveOpdDoctors returns both OPD_DOCTOR and SYSTEM_ADMIN
    const opdDocsRes = await request(app)
      .get('/api/v1/lab/opd-doctors')
      .set('Authorization', `Bearer ${labToken}`);
    expect(opdDocsRes.status).toBe(200);
    expect(opdDocsRes.body.data.doctors.some((d) => d.role === 'SYSTEM_ADMIN')).toBe(true);
    expect(opdDocsRes.body.data.doctors.some((d) => d.role === 'OPD_DOCTOR')).toBe(true);

    const reqDetailRes = await request(app)
      .get(`/api/v1/lab/requests/${labReqId}`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(reqDetailRes.status).toBe(200);
    const items = reqDetailRes.body.data.items;

    // Sample collect -> start -> enter results for items -> finalize (with SELECTED targeting another doctor; ordering Admin MUST STILL SEE IT)
    const sampleRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ sampleType: 'BLOOD' });
    expect(sampleRes.status).toBe(200);

    const startRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/start-testing`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(startRes.status).toBe(200);

    for (const item of items) {
      const saveRes = await request(app)
        .post(`/api/v1/lab/requests/${labReqId}/results`)
        .set('Authorization', `Bearer ${labToken}`)
        .send({
          labRequestItemId: item._id,
          parameters: [
            {
              key: 'res1',
              label: item.testCodeSnapshot,
              value: item.testCodeSnapshot === 'CBC' ? '12.4' : 'Negative',
              unit: item.testCodeSnapshot === 'CBC' ? 'g/dL' : '',
              referenceRange: 'Normal',
              flag: 'NORMAL',
            },
          ],
          interpretation: 'Verified',
        });
      expect(saveRes.status).toBe(200);
    }

    const opdUser = opdDocsRes.body.data.doctors.find((d) => d.role === 'OPD_DOCTOR');
    const finalizeLabRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/finalize`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        recipientMode: 'SELECTED',
        recipientDoctorIds: [opdUser._id],
      });
    expect(finalizeLabRes.status).toBe(200);

    // Ordering Admin AND selected OPD Doctor must BOTH retrieve the finalized Lab results!
    for (const tokenToTest of [adminToken, opdToken]) {
      const visitLabRes = await request(app)
        .get(`/api/v1/opd/visits/${visitId}/lab-results`)
        .set('Authorization', `Bearer ${tokenToTest}`);
      expect(visitLabRes.status).toBe(200);
      const returnedItems = visitLabRes.body.data.requests[0].items;
      expect(returnedItems.every((i) => i.result && i.result.resultStatus === 'FINALIZED')).toBe(true);

      const recentRes = await request(app)
        .get('/api/v1/opd/lab-results/recent')
        .set('Authorization', `Bearer ${tokenToTest}`);
      expect(recentRes.status).toBe(200);
      expect(recentRes.body.data.requests.some((r) => String(r._id) === String(labReqId))).toBe(true);
    }

    // Complete visit & verify Patient Profile / History shows Lab + Ultrasound reports
    const completeVisitRes = await request(app)
      .post(`/api/v1/opd/visits/${visitId}/complete`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(completeVisitRes.status).toBe(200);
    expect(completeVisitRes.body.data.visit.status).toBe('COMPLETED');

    const profileRes = await request(app)
      .get(`/api/v1/opd/patients/${patientId}/profile`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.data.ultrasoundReports.length).toBe(1);
    expect(profileRes.body.data.ultrasoundRequests.length).toBe(1);
    expect(profileRes.body.data.visitTimeline[0].labRequests[0].items[0].result.resultStatus).toBe('FINALIZED');
  });
});
