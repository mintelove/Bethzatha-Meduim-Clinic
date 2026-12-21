import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { seedDefaultLabCatalog } from '../src/seeds/labCatalogSeed.js';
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
import UltrasoundReport from '../src/models/UltrasoundReport.js';
import MedicineCategory from '../src/models/MedicineCategory.js';
import Medicine from '../src/models/Medicine.js';
import Supplier from '../src/models/Supplier.js';
import Purchase from '../src/models/Purchase.js';
import InventoryBatch from '../src/models/InventoryBatch.js';
import StockTransaction from '../src/models/StockTransaction.js';
import Prescription from '../src/models/Prescription.js';
import PrescriptionItem from '../src/models/PrescriptionItem.js';
import Appointment from '../src/models/Appointment.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import Notification from '../src/models/Notification.js';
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
    UltrasoundReport.deleteMany({}),
    MedicineCategory.deleteMany({}),
    Medicine.deleteMany({}),
    Supplier.deleteMany({}),
    Purchase.deleteMany({}),
    InventoryBatch.deleteMany({}),
    StockTransaction.deleteMany({}),
    Prescription.deleteMany({}),
    PrescriptionItem.deleteMany({}),
    Appointment.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    Notification.deleteMany({}),
    AuditLog.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultLabCatalog();
  await seedDefaultStoreCategories();
});

describe('Role-Based Patient Search, Strict RBAC History Visibility & Live Status', () => {
  it('enforces backend role visibility boundaries across Receptionist, OPD Doctor, Laboratory, and Admin while tracking live status & timeline', async () => {
    const [adminToken, recToken, opdToken, labToken] = await Promise.all([
      loginAs('Admin', 'AdminPass!2026'),
      loginAs('Reception', 'RecPass!2026'),
      loginAs('OPD doctor', 'OpdPass!2026'),
      loginAs('Laboratory', 'LabPass!2026'),
    ]);

    const opdUser = await User.findOne({ usernameNormalized: 'opd doctor' }).lean();
    const cbcTest = await LaboratoryTestType.findOne({ isActive: true }).lean();
    const medCat = await MedicineCategory.findOne({}).lean();

    const sup = await Supplier.create({
      supplierCode: 'SUP-RBAC-1',
      name: 'RBAC Pharma Supply',
      phone: '0911220011',
    });
    const med = await Medicine.create({
      sku: 'RBAC-MED-01',
      medicineName: 'Amoxicillin 500mg',
      genericName: 'Amoxicillin',
      category: medCat?.name || 'Antibiotics',
      categoryId: medCat?._id || null,
      dosageForm: 'CAPSULE',
      strength: '500mg',
      unit: 'CAP',
      sellingPrice: 300,
      purchasePrice: 200,
      isActive: true,
    });
    await InventoryBatch.create({
      medicineId: med._id,
      supplierId: sup._id,
      batchNumber: 'BATCH-RBAC-1',
      expiryDate: new Date(Date.now() + 180 * 86400000),
      initialQuantity: 30,
      remainingQuantity: 30,
      unitCost: 200,
      sellingPrice: 300,
      isVerified: true,
      status: 'ACTIVE',
    });

    // 1. Register patient + pay registration fee -> Waiting for OPD
    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        fullName: 'Selamawit Bekele Rbac',
        sex: 'FEMALE',
        ageYears: 31,
        phone: '+251911776655',
        address: 'Bole, Addis Ababa',
        includeRegistrationFee: true,
        assignedDoctorId: String(opdUser._id),
        collectRegistrationPayment: {
          paymentMethod: 'CASH',
          idempotencyKey: 'rbac-reg-pay-1',
        },
      });
    expect(regRes.status).toBe(201);
    const patient = regRes.body.data.patient;
    const visit = regRes.body.data.visit;

    // Status should now be Waiting for OPD across Search
    const searchInit = await request(app)
      .get(`/api/v1/search?entity=PATIENTS&q=${encodeURIComponent(patient.patientCode)}`)
      .set('Authorization', `Bearer ${recToken}`);
    expect(searchInit.status).toBe(200);
    expect(searchInit.body.data.items).toHaveLength(1);
    expect(searchInit.body.data.items[0].currentStatus.code).toBe('WAITING_FOR_OPD');
    expect(searchInit.body.data.items[0].currentStatus.tone).toBe('info');
    expect(searchInit.body.data.items[0].latestActivity.isRecent).toBe(true);

    // 2. OPD Doctor accepts, records Allergy, Vitals, Consultation (confidential), Ultrasound (finalized), & Lab Request
    await request(app)
      .post(`/api/v1/opd/visits/${visit._id}/accept`)
      .set('Authorization', `Bearer ${opdToken}`);

    const allergyRes = await request(app)
      .post(`/api/v1/opd/patients/${patient._id}/allergies`)
      .set('Authorization', `Bearer ${opdToken}`)
      .send({ allergen: 'Penicillin_Confidential_Allergy', severity: 'SEVERE', reaction: 'Hives' });
    expect(allergyRes.status).toBe(201);

    const vitalRes = await request(app)
      .post(`/api/v1/opd/visits/${visit._id}/vitals`)
      .set('Authorization', `Bearer ${opdToken}`)
      .send({ temperatureC: 38.4, bloodPressureSystolic: 118, bloodPressureDiastolic: 76, pulseBpm: 92 });
    expect(vitalRes.status).toBe(201);

    const consultRes = await request(app)
      .post(`/api/v1/opd/visits/${visit._id}/consultation`)
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        chiefComplaint: 'Fever and abdominal discomfort',
        historyOfPresentIllness: 'CONFIDENTIAL_CLINICAL_NOTE_XYZ persistent fever 3 days',
        physicalExamination: 'Mild LUQ tenderness',
        assessment: 'Suspected enteric illness',
        treatmentPlan: 'CBC + Abdominal US + Antipyretics',
        followUpInstructions: 'Review in 72 hours',
        clinicalStatus: 'FINALIZED',
        diagnoses: [
          {
            description: 'CONFIDENTIAL_DIAGNOSIS_MALARIA',
            icd10Code: 'B54',
            diagnosisType: 'CONFIRMED',
            isPrimary: true,
          },
        ],
      });
    expect(consultRes.status).toBe(200);

    await request(app)
      .post('/api/v1/opd/ultrasound')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        patientId: patient._id,
        visitId: visit._id,
        examinationType: 'Abdominal Ultrasound',
        clinicalIndication: 'Abdominal pain',
        findings: 'Mild splenomegaly noted.',
        impression: 'CONFIDENTIAL_US_IMPRESSION_SPLENOMEGALY',
        reportStatus: 'FINALIZED',
      });

    const labOrderRes = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        visitId: visit._id,
        testTypeIds: [String(cbcTest._id)],
        priority: 'ROUTINE',
        clinicalNotes: 'Rule out anemia',
      });
    expect(labOrderRes.status).toBe(201);
    const labReqId = labOrderRes.body.data.labRequest._id;
    const labInv = labOrderRes.body.data.invoice;

    // Verify status -> Awaiting Investigation Payment (warning)
    const searchAwaitLab = await request(app)
      .get('/api/v1/search?entity=PATIENTS&q=0911776655')
      .set('Authorization', `Bearer ${labToken}`);
    expect(searchAwaitLab.status).toBe(200);
    expect(searchAwaitLab.body.data.items[0].currentStatus.code).toBe('AWAITING_INVESTIGATION_PAYMENT');
    expect(searchAwaitLab.body.data.items[0].currentStatus.tone).toBe('warning');
    // Laboratory search card MUST NOT expose financial fields
    expect(searchAwaitLab.body.data.items[0].roleSummary.outstandingBalance).toBeUndefined();

    // 3. Reception pays Lab invoice -> Lab collects sample & finalizes results
    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'rbac-lab-pay-1')
      .send({ invoiceId: labInv._id, amount: labInv.totalAmount, paymentMethod: 'CASH' });

    const collectRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ sampleType: 'BLOOD' });
    expect(collectRes.status).toBe(200);

    const startRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/start-testing`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(startRes.status).toBe(200);

    const reqDetail = await request(app)
      .get(`/api/v1/lab/requests/${labReqId}`)
      .set('Authorization', `Bearer ${labToken}`);
    const reqItem = reqDetail.body.data.items[0];

    const saveRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: reqItem._id,
        parameters: [{ key: 'hb', label: 'Hemoglobin', value: '6.5', unit: 'g/dL', referenceRange: '12-16', flag: 'LOW' }],
        interpretation: 'CONFIDENTIAL_LAB_RESULT_HB_6_5_LOW',
      });
    expect(saveRes.status).toBe(200);

    const finRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/finalize`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({});
    expect(finRes.status).toBe(200);

    const searchLabReady = await request(app)
      .get(`/api/v1/patients?q=${encodeURIComponent(patient.patientCode)}`)
      .set('Authorization', `Bearer ${opdToken}`);
    expect(searchLabReady.body.data.patients[0].currentStatus.code).toBe('RESULTS_READY');
    expect(searchLabReady.body.data.patients[0].currentStatus.tone).toBe('success');

    // 4. OPD prescribes clinic pharmacy medicine -> Pharmacy Payment Pending -> Reception pays & dispenses -> Visit Completed
    const rxRes = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({
        visitId: visit._id,
        prescriptionMethod: 'CLINIC_PHARMACY',
        items: [
          {
            medicineId: med._id,
            medicineName: med.medicineName,
            dosage: '1 capsule',
            frequency: 'Twice daily',
            durationDays: 5,
            quantity: 5,
            route: 'ORAL',
          },
        ],
      });
    expect(rxRes.status).toBe(201);
    const rx = rxRes.body.data.prescription;
    const rxInv = rxRes.body.data.invoice;

    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'rbac-rx-pay-1')
      .send({ invoiceId: rxInv._id, amount: rxInv.totalAmount, paymentMethod: 'CASH' });

    await request(app)
      .post(`/api/v1/store/prescriptions/${rx._id}/dispense`)
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'rbac-rx-disp-1')
      .send({ notes: 'Dispensed cleanly' });

    // Schedule future follow-up appointment -> Appointment Scheduled (purple)
    const futureDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        patientId: patient._id,
        doctorId: opdUser._id,
        appointmentDate: futureDate,
        appointmentTime: '10:30',
        reason: 'Follow-up Hb recheck',
      });

    // 5. Verify GET /api/v1/patients/:id/history strictly per role
    // A) RECEPTIONIST
    const recHistRes = await request(app)
      .get(`/api/v1/patients/${patient._id}/history`)
      .set('Authorization', `Bearer ${recToken}`);
    expect(recHistRes.status).toBe(200);
    const recData = recHistRes.body.data;
    expect(recData.accessScope).toBe('RECEPTION');
    expect(recData.currentStatus.code).toBe('APPOINTMENT_SCHEDULED');
    expect(recData.currentStatus.tone).toBe('purple');
    expect(recData.registrationPaymentStatus.status).toBe('PAID');
    expect(recData.invoices.length).toBeGreaterThanOrEqual(3);
    expect(recData.payments.length).toBeGreaterThanOrEqual(3);
    expect(recData.prescriptions.length).toBe(1);
    expect(recData.prescriptions[0].dispenseStatus).toBe('DISPENSED');
    expect(recData.appointments.length).toBe(1);
    expect(recData.activityTimeline.length).toBeGreaterThanOrEqual(6);
    // Strict negative checks on Receptionist
    expect(recData.consultations).toBeUndefined();
    expect(recData.vitalSigns).toBeUndefined();
    expect(recData.diagnoses).toBeUndefined();
    expect(recData.allergies).toBeUndefined();
    expect(recData.labRequests).toBeUndefined();
    expect(recData.ultrasoundReports).toBeUndefined();
    expect(recData.auditLogs).toBeUndefined();
    const recJsonStr = JSON.stringify(recData);
    expect(recJsonStr).not.toContain('CONFIDENTIAL_CLINICAL_NOTE_XYZ');
    expect(recJsonStr).not.toContain('CONFIDENTIAL_DIAGNOSIS_MALARIA');
    expect(recJsonStr).not.toContain('CONFIDENTIAL_LAB_RESULT_HB_6_5_LOW');
    expect(recJsonStr).not.toContain('CONFIDENTIAL_US_IMPRESSION_SPLENOMEGALY');
    expect(recJsonStr).not.toContain('Penicillin_Confidential_Allergy');

    // B) OPD DOCTOR
    const opdHistRes = await request(app)
      .get(`/api/v1/patients/${patient._id}/history`)
      .set('Authorization', `Bearer ${opdToken}`);
    expect(opdHistRes.status).toBe(200);
    const opdData = opdHistRes.body.data;
    expect(opdData.accessScope).toBe('OPD_CLINICAL');
    expect(opdData.consultations).toHaveLength(1);
    expect(opdData.consultations[0].historyOfPresentIllness).toContain('CONFIDENTIAL_CLINICAL_NOTE_XYZ');
    expect(opdData.diagnoses[0].description).toBe('CONFIDENTIAL_DIAGNOSIS_MALARIA');
    expect(opdData.allergies[0].allergen).toBe('Penicillin_Confidential_Allergy');
    expect(opdData.vitalSigns).toHaveLength(1);
    expect(opdData.ultrasoundReports).toHaveLength(1);
    expect(opdData.labRequests).toHaveLength(1);
    expect(opdData.labRequests[0].items[0].result.interpretation).toBe('CONFIDENTIAL_LAB_RESULT_HB_6_5_LOW');
    expect(opdData.prescriptions).toHaveLength(1);
    expect(opdData.auditLogs).toBeUndefined();
    expect(opdData.invoices).toBeUndefined();
    expect(opdData.payments).toBeUndefined();

    // C) LABORATORY / RADIOLOGY
    const labHistRes = await request(app)
      .get(`/api/v1/patients/${patient._id}/history`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(labHistRes.status).toBe(200);
    const labData = labHistRes.body.data;
    expect(labData.accessScope).toBe('LABORATORY_DIAGNOSTICS');
    expect(labData.labRequests).toHaveLength(1);
    expect(labData.labRequests[0].paymentVerified).toBe(true);
    expect(labData.labRequests[0].items[0].result.interpretation).toBe('CONFIDENTIAL_LAB_RESULT_HB_6_5_LOW');
    expect(labData.ultrasoundReports).toHaveLength(1);
    expect(labData.ultrasoundReports[0].impression).toBe('CONFIDENTIAL_US_IMPRESSION_SPLENOMEGALY');
    expect(labData.invoices).toBeUndefined();
    expect(labData.payments).toBeUndefined();
    expect(labData.receipts).toBeUndefined();
    expect(labData.outstandingBalance).toBeUndefined();
    expect(labData.consultations).toBeUndefined();
    expect(labData.vitalSigns).toBeUndefined();
    expect(labData.diagnoses).toBeUndefined();
    expect(labData.allergies).toBeUndefined();
    expect(labData.prescriptions).toBeUndefined();
    expect(labData.appointments).toBeUndefined();
    expect(labData.auditLogs).toBeUndefined();
    const labJsonStr = JSON.stringify(labData);
    expect(labJsonStr).not.toContain('CONFIDENTIAL_CLINICAL_NOTE_XYZ');
    expect(labJsonStr).not.toContain('CONFIDENTIAL_DIAGNOSIS_MALARIA');
    expect(labJsonStr).not.toContain('Penicillin_Confidential_Allergy');

    // Existing /patients/:id endpoint also omits invoices for Lab
    const labProfileRes = await request(app)
      .get(`/api/v1/patients/${patient._id}`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(labProfileRes.status).toBe(200);
    expect(labProfileRes.body.data.invoices).toBeUndefined();

    // D) SYSTEM ADMIN
    const admHistRes = await request(app)
      .get(`/api/v1/patients/${patient._id}/history`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(admHistRes.status).toBe(200);
    const admData = admHistRes.body.data;
    expect(admData.accessScope).toBe('ADMIN_FULL');
    expect(admData.consultations).toHaveLength(1);
    expect(admData.invoices.length).toBeGreaterThanOrEqual(3);
    expect(admData.labRequests).toHaveLength(1);
    expect(admData.prescriptions).toHaveLength(1);
    expect(admData.auditLogs.length).toBeGreaterThan(0);
    const viewedAudits = admData.auditLogs.filter((a) => a.action === 'PATIENT_HISTORY_VIEWED');
    expect(viewedAudits.length).toBeGreaterThanOrEqual(3);
  }, 60000);
});
