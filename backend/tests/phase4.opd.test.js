import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { seedDefaultLabCatalog } from '../src/seeds/labCatalogSeed.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import VitalSign from '../src/models/VitalSign.js';
import Allergy from '../src/models/Allergy.js';
import Consultation from '../src/models/Consultation.js';
import Diagnosis from '../src/models/Diagnosis.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import Prescription from '../src/models/Prescription.js';
import PrescriptionItem from '../src/models/PrescriptionItem.js';
import Medicine from '../src/models/Medicine.js';
import InventoryBatch from '../src/models/InventoryBatch.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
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
  await Promise.all([
    User.deleteMany({}),
    Patient.deleteMany({}),
    PatientVisit.deleteMany({}),
    VitalSign.deleteMany({}),
    Allergy.deleteMany({}),
    Consultation.deleteMany({}),
    Diagnosis.deleteMany({}),
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    LaboratoryResult.deleteMany({}),
    Prescription.deleteMany({}),
    PrescriptionItem.deleteMany({}),
    Medicine.deleteMany({}),
    InventoryBatch.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultLabCatalog();
});

describe('Phase 4 OPD Consultation, Vitals, Lab Requests, Prescriptions & Longitudinal History', () => {
  it('completes OPD clinical workflow, preserves finalized revisions, sends lab & Rx orders, and isolates visits', async () => {
    const reception = await loginAs('Reception', 'Reception2026');
    const doctor = await loginAs('OPD doctor', 'Doctor2026');
    const lab = await loginAs('Laboratory', 'LabPass2026');

    // Reception registers patient -> Visit 1
    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        firstName: 'Abel',
        lastName: 'Girma',
        sex: 'MALE',
        ageYears: 34,
        phone: '0911998877',
        address: 'Kirkos, Addis Ababa',
        chiefComplaint: 'Persistent fever',
      });

    const patient = regRes.body.data.patient;
    const visit1 = regRes.body.data.visit;

    // Unauthorized users blocked from OPD clinical actions
    for (const nonDoc of [reception.token, lab.token]) {
      const vitDeny = await request(app)
        .post(`/api/v1/opd/visits/${visit1._id}/vitals`)
        .set('Authorization', `Bearer ${nonDoc}`)
        .send({ temperatureC: 38.5 });
      expect(vitDeny.status).toBe(403);

      const rxDeny = await request(app)
        .post('/api/v1/opd/prescriptions')
        .set('Authorization', `Bearer ${nonDoc}`)
        .send({
          visitId: visit1._id,
          items: [{ medicineName: 'Paracetamol', dosage: '500mg', frequency: 'TID', durationDays: 3, quantity: 9 }],
        });
      expect(rxDeny.status).toBe(403);
    }

    // OPD queue shows registered patient; Doctor accepts visit
    const qRes = await request(app)
      .get('/api/v1/opd/queue')
      .set('Authorization', `Bearer ${doctor.token}`);
    expect(qRes.status).toBe(200);
    expect(qRes.body.data.visits.some((v) => v._id === visit1._id)).toBe(true);

    const acceptRes = await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/accept`)
      .set('Authorization', `Bearer ${doctor.token}`);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.visit.status).toBe('IN_CONSULTATION');

    // Doctor records allergy & vital signs with auto BMI
    const allergyRes = await request(app)
      .post(`/api/v1/opd/patients/${patient._id}/allergies`)
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({ allergen: 'Penicillin', severity: 'SEVERE', reaction: 'Rash' });
    expect(allergyRes.status).toBe(201);

    const vitalRes = await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/vitals`)
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        bloodPressureSystolic: 120,
        bloodPressureDiastolic: 80,
        temperatureC: 38.4,
        weightKg: 70,
        heightCm: 175,
        pulseBpm: 88,
        respiratoryRate: 18,
        spo2Percent: 98,
        customMeasurements: [{ label: 'Random Blood Sugar', value: '105', unit: 'mg/dL' }],
      });
    expect(vitalRes.status).toBe(201);
    expect(vitalRes.body.data.vitalSign.bmi).toBe(22.9);

    // Doctor saves draft then finalizes consultation
    const draftRes = await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/consultation`)
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        chiefComplaint: 'Fever x 3 days',
        assessment: 'Acute febrile illness',
        clinicalStatus: 'DRAFT',
        diagnoses: [{ description: 'Acute febrile illness', icd10Code: 'R50.9', diagnosisType: 'PROVISIONAL', isPrimary: true }],
      });
    expect(draftRes.status).toBe(200);
    expect(draftRes.body.data.consultation.clinicalStatus).toBe('DRAFT');

    const finalRes = await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/consultation`)
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        chiefComplaint: 'Fever x 3 days',
        physicalExamination: 'Mild pharyngeal erythema',
        assessment: 'Suspected bacterial pharyngitis',
        treatmentPlan: 'Order CBC and prescribe antipyretic',
        clinicalStatus: 'FINALIZED',
        diagnoses: [{ description: 'Acute pharyngitis', icd10Code: 'J02.9', diagnosisType: 'CONFIRMED', isPrimary: true }],
      });
    expect(finalRes.status).toBe(200);
    expect(finalRes.body.data.consultation.clinicalStatus).toBe('FINALIZED');

    // Silent overwrite of finalized consultation blocked; amendment preserves original snapshot
    const silentOverwrite = await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/consultation`)
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({ assessment: 'Changed silently', clinicalStatus: 'FINALIZED' });
    expect(silentOverwrite.status).toBe(409);
    expect(silentOverwrite.body.errorCode).toBe('CONSULTATION_FINALIZED');

    const amendRes = await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/consultation/amend`)
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        assessment: 'Suspected bacterial pharyngitis - updated after review',
        correctionReason: 'Added clarified clinical note',
      });
    expect(amendRes.status).toBe(200);
    expect(amendRes.body.data.consultation.version).toBe(2);
    expect(amendRes.body.data.consultation.revisionHistory.length).toBe(1);

    // Doctor orders CBC + Ultrasound -> creates UNPAID lab invoice + LAB_PAYMENT_PENDING visit
    const catalogRes = await request(app)
      .get('/api/v1/opd/lab-catalog')
      .set('Authorization', `Bearer ${doctor.token}`);
    const cbc = catalogRes.body.data.tests.find((t) => t.code === 'CBC');
    const usAbd = catalogRes.body.data.tests.find((t) => t.code === 'US-ABD');

    const labReqRes = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        visitId: visit1._id,
        priority: 'URGENT',
        clinicalNotes: 'Rule out infection',
        testTypeIds: [cbc._id, usAbd._id],
      });
    expect(labReqRes.status).toBe(201);
    expect(labReqRes.body.data.invoice.status).toBe('UNPAID');
    expect(labReqRes.body.data.invoice.totalAmount).toBe(950); // 300 + 650

    // Reception confirms Lab payment -> unlocks LabRequest to PAYMENT_CONFIRMED
    const payLabRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-lab-phase4-001')
      .send({
        invoiceId: labReqRes.body.data.invoice._id,
        amount: 950,
        paymentMethod: 'CASH',
      });
    expect(payLabRes.status).toBe(201);
    const updatedLabReq = await LaboratoryRequest.findById(labReqRes.body.data.labRequest._id);
    expect(updatedLabReq.paymentStatus).toBe('PAID');
    expect(updatedLabReq.workflowStatus).toBe('PAYMENT_CONFIRMED');

    // Simulate finalized lab result -> Doctor views read-only finalized report
    const cbcItem = labReqRes.body.data.items.find((i) => i.testCodeSnapshot === 'CBC');
    await LaboratoryResult.create({
      labRequestId: updatedLabReq._id,
      labRequestItemId: cbcItem._id,
      visitId: visit1._id,
      patientId: patient._id,
      enteredBy: lab.user._id,
      verifiedBy: lab.user._id,
      parameters: [
        { key: 'wbc', label: 'WBC', value: '14.2', unit: '10^9/L', referenceRange: '4.0 - 11.0', flag: 'HIGH' },
      ],
      resultStatus: 'FINALIZED',
      finalizedAt: new Date(),
    });

    const labResultsRes = await request(app)
      .get(`/api/v1/opd/visits/${visit1._id}/lab-results`)
      .set('Authorization', `Bearer ${doctor.token}`);
    expect(labResultsRes.status).toBe(200);
    const cbcWithResult = labResultsRes.body.data.requests[0].items.find((i) => i.testCodeSnapshot === 'CBC');
    expect(cbcWithResult.result.parameters[0].flag).toBe('HIGH');

    // Doctor creates digital prescription -> Reception can read it
    const med = await Medicine.create({
      sku: 'MED-AZITH-500',
      genericName: 'Azithromycin',
      strength: '500mg',
      sellingPrice: 45,
      reorderLevel: 10,
    });
    await InventoryBatch.create({
      medicineId: med._id,
      batchNumber: 'AZITH-VERIFIED-01',
      initialQuantity: 20,
      remainingQuantity: 20,
      unitCost: 25,
      sellingPrice: 45,
      expiryDate: new Date('2029-12-31'),
      isVerified: true,
      status: 'ACTIVE',
      receivedBy: doctor.user._id,
    });
    const rxRes = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        visitId: visit1._id,
        clinicalNotes: 'Take with food',
        items: [
          {
            medicineId: med._id,
            medicineName: 'Azithromycin',
            strength: '500mg',
            dosage: '1 tablet',
            frequency: 'Once daily',
            durationDays: 3,
            quantity: 3,
            route: 'ORAL',
            instructions: 'Complete full course',
          },
        ],
      });
    expect(rxRes.status).toBe(201);
    expect(rxRes.body.data.invoice.invoiceCategory).toBe('PHARMACY');
    expect(rxRes.body.data.invoice.totalAmount).toBe(135);

    const recRxList = await request(app)
      .get(`/api/v1/opd/prescriptions?visitId=${visit1._id}`)
      .set('Authorization', `Bearer ${reception.token}`);
    expect(recRxList.status).toBe(200);
    expect(recRxList.body.data.prescriptions.length).toBe(1);

    // Create 2nd visit and confirm chronological history does not mix visits
    const v2Res = await request(app)
      .post('/api/v1/visits')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ patientId: patient._id, visitType: 'FOLLOW_UP' });
    const visit2 = v2Res.body.data.visit;

    const histRes = await request(app)
      .get(`/api/v1/opd/patients/${patient._id}/profile`)
      .set('Authorization', `Bearer ${doctor.token}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.visitTimeline.length).toBe(2);
    const tl1 = histRes.body.data.visitTimeline.find((t) => t.visit._id === visit1._id);
    const tl2 = histRes.body.data.visitTimeline.find((t) => t.visit._id === visit2._id);
    expect(tl1.vitals.length).toBe(1);
    expect(tl1.prescriptions.length).toBe(1);
    expect(tl2.vitals.length).toBe(0);
    expect(tl2.prescriptions.length).toBe(0);
  });
});
