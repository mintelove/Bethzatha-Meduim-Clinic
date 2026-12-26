import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import { seedDefaultClinicRoomsAndBeds } from '../src/seeds/clinicBedsSeed.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import Consultation from '../src/models/Consultation.js';
import VitalSign from '../src/models/VitalSign.js';
import Diagnosis from '../src/models/Diagnosis.js';
import Allergy from '../src/models/Allergy.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import UltrasoundReport from '../src/models/UltrasoundReport.js';
import Prescription from '../src/models/Prescription.js';
import PrescriptionItem from '../src/models/PrescriptionItem.js';
import ClinicBed from '../src/models/ClinicBed.js';
import Admission from '../src/models/Admission.js';
import { ROLES, VISIT_STATUSES } from '../src/config/constants.js';

let replSet;
const users = {};
const tokens = {};
let patientMain;
let patientLegacy;

const TEST_PWD = 'OpdHist123!';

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
  await seedDefaultClinicRoomsAndBeds();

  const pwHash = await argon2.hash(TEST_PWD);
  const defs = [
    { key: 'admin', username: 'oh_admin', displayName: 'Clinic Admin', role: ROLES.SYSTEM_ADMIN },
    { key: 'opd', username: 'oh_opd1', displayName: 'Dr. Dawit Bekele', role: ROLES.OPD_DOCTOR },
    { key: 'rec', username: 'oh_rec1', displayName: 'Front Desk', role: ROLES.RECEPTIONIST },
    { key: 'lab', username: 'oh_lab1', displayName: 'Lab Specialist', role: ROLES.LABORATORY },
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

  patientMain = await Patient.create({
    patientCode: 'BMC-OPDH01',
    fullName: 'Abebe Tesfaye Kebede',
    fullNameNormalized: 'abebe tesfaye kebede',
    sex: 'MALE',
    ageYears: 42,
    phone: '+251911654321',
    phoneNormalized: '251911654321',
    address: 'Addis Ababa',
    qrPayloadHash: 'hash-opdh-01',
    registeredBy: users.rec._id,
    updatedBy: users.rec._id,
    isActive: true,
  });

  // Legacy patient missing explicit isActive field (unset in MongoDB)
  patientLegacy = await Patient.create({
    patientCode: 'BMC-OPDH02',
    fullName: 'Tigist Haile Mariam',
    fullNameNormalized: 'tigist haile mariam',
    sex: 'FEMALE',
    ageYears: 29,
    phone: '+251922111222',
    phoneNormalized: '251922111222',
    address: 'Addis Ababa',
    qrPayloadHash: 'hash-opdh-02',
    registeredBy: users.rec._id,
    updatedBy: users.rec._id,
  });
  await Patient.collection.updateOne({ _id: patientLegacy._id }, { $unset: { isActive: '' } });
}, 60000);

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) await replSet.stop();
});

describe('PART 1 & 2 — OPD New Consultation After Search + Complete Patient History', () => {
  let firstVisitId;
  let firstConsultId;
  let secondVisitId;

  it('1. Searches patient reliably by full name, partial name, multi-word name skipping middle name, and Patient ID', async () => {
    for (const q of ['Abebe Tesfaye Kebede', 'Tesfaye', 'Abebe Kebede', 'BMC-OPDH01']) {
      const res = await request(app)
        .get(`/api/v1/search?entity=PATIENTS&q=${encodeURIComponent(q)}`)
        .set('Authorization', `Bearer ${tokens.opd}`);
      expect(res.status).toBe(200);
      const found = (res.body.data.items || []).some((p) => p.patientCode === 'BMC-OPDH01');
      expect(found).toBe(true);
    }
  });

  it('2. Starts new consultation for legacy patient with unset isActive, prevents duplicate open visits, and allows new visit after finalized consultation', async () => {
    // Legacy patient with unset isActive works cleanly
    const legacyRes = await request(app)
      .post(`/api/v1/opd/patients/${patientLegacy._id}/start-consultation`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({});
    expect(legacyRes.status).toBe(201);
    expect(legacyRes.body.data.visit._id).toBeTruthy();

    // First consultation for patientMain -> creates Visit 1 (201)
    const start1 = await request(app)
      .post(`/api/v1/opd/patients/${patientMain._id}/start-consultation`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({});
    expect(start1.status).toBe(201);
    expect(start1.body.data.reusedActiveVisit).toBe(false);
    firstVisitId = start1.body.data.visit._id;

    // Duplicate click while Visit 1 is still open & unfinalized -> reuses Visit 1 (200, no duplicate created!)
    const dupClick = await request(app)
      .post(`/api/v1/opd/patients/${patientMain._id}/start-consultation`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({});
    expect(dupClick.status).toBe(200);
    expect(dupClick.body.data.reusedActiveVisit).toBe(true);
    expect(dupClick.body.data.visit._id).toBe(firstVisitId);

    // Finalize Consultation on Visit 1
    const firstConsult = await Consultation.create({
      visitId: firstVisitId,
      patientId: patientMain._id,
      doctorId: users.opd._id,
      chiefComplaint: 'Severe abdominal pain and fever',
      historyOfPresentIllness: '3-day history of epigastric pain radiating to right upper quadrant',
      physicalExamination: 'RUQ tenderness, positive Murphy sign',
      assessment: 'Suspected acute cholecystitis',
      treatmentPlan: 'IV fluids, ultrasound, CBC, broad-spectrum antibiotics',
      followUpInstructions: 'Return in 48 hours for surgical review',
      clinicalStatus: 'FINALIZED',
      finalizedAt: new Date(),
    });
    firstConsultId = firstConsult._id;

    // Now doctor searches & clicks Start New Consultation again -> MUST create Visit 2 (201), NOT trap in finalized Visit 1!
    const start2 = await request(app)
      .post(`/api/v1/opd/patients/${patientMain._id}/start-consultation`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({});
    expect(start2.status).toBe(201);
    expect(start2.body.data.reusedActiveVisit).toBe(false);
    secondVisitId = start2.body.data.visit._id;
    expect(secondVisitId).not.toBe(firstVisitId);

    // Non-existent patient returns 404 cleanly
    const missingId = new mongoose.Types.ObjectId();
    const missRes = await request(app)
      .post(`/api/v1/opd/patients/${missingId}/start-consultation`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .send({});
    expect(missRes.status).toBe(404);

    // Receptionist forbidden from starting OPD consultation
    const forbiddenRes = await request(app)
      .post(`/api/v1/opd/patients/${patientMain._id}/start-consultation`)
      .set('Authorization', `Bearer ${tokens.rec}`)
      .send({});
    expect(forbiddenRes.status).toBe(403);
  });

  it('3. Returns complete medical history (Consultations, Vitals, Lab, CT, Untruncated Ultrasound, Prescriptions, 2 Separate Bed Admissions, Extensions & Timeline)', async () => {
    const longUltrasoundFindings =
      'LIVER: Normal size (14.2 cm craniocaudal), homogeneous parenchymal echotexture, no focal mass or intrahepatic biliary ductal dilatation. GALLBLADDER: Distended with thickened edematous wall measuring 5.4 mm and multiple mobile echogenic calculi casting posterior acoustic shadows, largest measuring 14 mm impacted at the neck. PANCREAS, SPLEEN & KIDNEYS: Unremarkable with preserved corticomedullary differentiation and no hydronephrosis. FREE FLUID: Minimal pericholecystic fluid rim noted.';

    await Promise.all([
      Consultation.create({
        visitId: secondVisitId,
        patientId: patientMain._id,
        doctorId: users.opd._id,
        chiefComplaint: 'Follow-up post-discharge review',
        assessment: 'Improving clinically on oral antibiotics',
        treatmentPlan: 'Continue therapy 5 more days',
        clinicalStatus: 'FINALIZED',
        finalizedAt: new Date(),
      }),
      VitalSign.create({
        visitId: firstVisitId,
        patientId: patientMain._id,
        bloodPressureSystolic: 128,
        bloodPressureDiastolic: 82,
        temperatureC: 38.6,
        pulseBpm: 96,
        respiratoryRate: 20,
        spo2Percent: 98,
        weightKg: 74,
        heightCm: 175,
        recordedBy: users.opd._id,
        recordedAt: new Date(),
      }),
      Diagnosis.create({
        consultationId: firstConsultId,
        visitId: firstVisitId,
        patientId: patientMain._id,
        doctorId: users.opd._id,
        diagnosisType: 'CONFIRMED',
        description: 'Acute Calculous Cholecystitis',
        icd10Code: 'K80.0',
      }),
      Allergy.create({
        patientId: patientMain._id,
        allergen: 'Penicillin',
        category: 'MEDICATION',
        severity: 'SEVERE',
        reaction: 'Urticaria',
        status: 'ACTIVE',
        recordedBy: users.opd._id,
      }),
      UltrasoundReport.create({
        reportNumber: 'US-20261225-0001',
        visitId: firstVisitId,
        patientId: patientMain._id,
        doctorId: users.opd._id,
        examinationType: 'Abdominal Ultrasound',
        reportTitle: 'Abdominal & Hepatobiliary Ultrasound',
        clinicalIndication: 'RUQ pain and fever',
        technique: 'Curvilinear 3.5 MHz transducer real-time B-mode & color Doppler',
        findings: longUltrasoundFindings,
        impression: 'Acute calculous cholecystitis with pericholecystic fluid.',
        recommendations: 'Urgent surgical consultation and parenteral antibiotics.',
        reportStatus: 'FINALIZED',
        examinationDate: new Date(),
        finalizedAt: new Date(),
      }),
    ]);

    // Lab report (CBC) + CT report
    const labReq = await LaboratoryRequest.create({
      requestNumber: 'LAB-20261225-0001',
      visitId: firstVisitId,
      patientId: patientMain._id,
      orderedByDoctorId: users.opd._id,
      workflowStatus: 'RESULTS_READY',
      paymentStatus: 'PAID',
      sampleNumber: 'SMP-0001',
      sampleType: 'EDTA Whole Blood',
      completedAt: new Date(),
    });
    const labItem = await LaboratoryRequestItem.create({
      labRequestId: labReq._id,
      visitId: firstVisitId,
      patientId: patientMain._id,
      testTypeId: new mongoose.Types.ObjectId(),
      testCodeSnapshot: 'CBC',
      testNameSnapshotEn: 'Complete Blood Count',
      departmentTypeSnapshot: 'LABORATORY',
      unitPriceSnapshot: 250,
      itemStatus: 'COMPLETED',
    });
    await LaboratoryResult.create({
      labRequestId: labReq._id,
      labRequestItemId: labItem._id,
      visitId: firstVisitId,
      patientId: patientMain._id,
      testTypeId: labItem.testTypeId,
      resultStatus: 'FINALIZED',
      enteredBy: users.lab._id,
      verifiedBy: users.lab._id,
      finalizedAt: new Date(),
      interpretation: 'Marked leukocytosis consistent with acute bacterial inflammation.',
      parameters: [
        { key: 'wbc', label: 'WBC', value: '16.4', unit: '10^9/L', referenceRange: '4.0 - 11.0', flag: 'HIGH' },
      ],
    });

    const ctReq = await LaboratoryRequest.create({
      requestNumber: 'RAD-20261225-0002',
      visitId: firstVisitId,
      patientId: patientMain._id,
      orderedByDoctorId: users.opd._id,
      workflowStatus: 'RESULTS_READY',
      paymentStatus: 'PAID',
      completedAt: new Date(),
    });
    const ctItem = await LaboratoryRequestItem.create({
      labRequestId: ctReq._id,
      visitId: firstVisitId,
      patientId: patientMain._id,
      testTypeId: new mongoose.Types.ObjectId(),
      testCodeSnapshot: 'CT-ABD',
      testNameSnapshotEn: 'Abdominal CT Scan with Contrast',
      departmentTypeSnapshot: 'RADIOLOGY',
      unitPriceSnapshot: 2500,
      itemStatus: 'COMPLETED',
    });
    await LaboratoryResult.create({
      labRequestId: ctReq._id,
      labRequestItemId: ctItem._id,
      visitId: firstVisitId,
      patientId: patientMain._id,
      testTypeId: ctItem.testTypeId,
      resultStatus: 'FINALIZED',
      enteredBy: users.lab._id,
      verifiedBy: users.lab._id,
      finalizedAt: new Date(),
      radiologyFindings: 'Gallbladder wall thickening and pericholecystic stranding without perforation.',
      impression: 'Uncomplicated acute cholecystitis.',
    });

    // Prescription
    const rx = await Prescription.create({
      prescriptionNumber: 'RX-20261225-0001',
      visitId: firstVisitId,
      patientId: patientMain._id,
      doctorId: users.opd._id,
      prescriptionMethod: 'CLINIC_PHARMACY',
      prescriptionStatus: 'SUBMITTED',
      paymentStatus: 'PAID',
      dispenseStatus: 'DISPENSED',
      clinicalNotes: 'Take with meals; complete full 7-day course',
    });
    await PrescriptionItem.create({
      prescriptionId: rx._id,
      medicineName: 'Ciprofloxacin',
      strength: '500mg',
      dosage: '1 tablet',
      frequency: 'BID',
      route: 'ORAL',
      durationDays: 7,
      quantity: 14,
      dispensedQuantity: 14,
      instructions: 'Take after meals with plenty of water',
    });

    // Two separate Clinic Bed Admissions (1 discharged with extension, 1 active)
    const beds = await ClinicBed.find({ isActive: true }).limit(2).lean();
    await Admission.create({
      admissionNumber: 'ADM-20261220-0001',
      patientId: patientMain._id,
      visitId: firstVisitId,
      roomId: beds[0].roomId,
      bedId: beds[0]._id,
      roomNumberSnapshot: 'R101',
      roomNameSnapshot: 'Observation Room 1',
      bedNumberSnapshot: 'B1',
      bedCodeSnapshot: 'R101-B1',
      admittedAt: new Date('2026-12-20T08:00:00Z'),
      expectedDischargeAt: new Date('2026-12-22T08:00:00Z'),
      actualDischargeAt: new Date('2026-12-22T07:30:00Z'),
      billableDays: 2,
      dailyRateSnapshot: 400,
      totalAdmissionFee: 800,
      amountPaid: 800,
      remainingBalance: 0,
      paymentStatus: 'PAID',
      admissionStatus: 'DISCHARGED',
      reasonForAdmission: 'IV antibiotics & observation',
      dischargeNotes: 'Stable for outpatient follow-up',
      admittingDoctorId: users.opd._id,
      dischargedBy: users.opd._id,
      extensionHistory: [
        {
          previousExpectedDischargeAt: new Date('2026-12-21T08:00:00Z'),
          newExpectedDischargeAt: new Date('2026-12-22T08:00:00Z'),
          previousBillableDays: 1,
          newBillableDays: 2,
          additionalDays: 1,
          additionalFee: 400,
          newTotalFee: 800,
          reason: 'Persistent low-grade fever',
          extendedBy: users.opd._id,
          extendedAt: new Date('2026-12-21T07:00:00Z'),
        },
      ],
    });
    await Admission.create({
      admissionNumber: 'ADM-20261225-0002',
      patientId: patientMain._id,
      visitId: secondVisitId,
      roomId: beds[1].roomId,
      bedId: beds[1]._id,
      roomNumberSnapshot: 'R102',
      roomNameSnapshot: 'General Ward 1',
      bedNumberSnapshot: 'B2',
      bedCodeSnapshot: 'R102-B2',
      admittedAt: new Date(),
      expectedDischargeAt: new Date(Date.now() + 86400000),
      billableDays: 1,
      dailyRateSnapshot: 400,
      totalAdmissionFee: 400,
      amountPaid: 0,
      remainingBalance: 400,
      paymentStatus: 'PENDING',
      admissionStatus: 'ADMITTED',
      reasonForAdmission: 'Re-observation for pain control',
      admittingDoctorId: users.opd._id,
    });

    const histRes = await request(app)
      .get(`/api/v1/patients/${patientMain._id}/history`)
      .set('Authorization', `Bearer ${tokens.opd}`);
    expect(histRes.status).toBe(200);
    const h = histRes.body.data;

    expect(h.accessScope).toBe('OPD_CLINICAL');
    expect(h.clinicInfo.clinicNameEn).toBeTruthy();
    expect(h.consultations).toHaveLength(2);
    expect(h.vitalSigns).toHaveLength(1);
    expect(h.allergies).toHaveLength(1);
    expect(h.labRequests).toHaveLength(2);
    expect(h.ctReports).toHaveLength(1);
    expect(h.ctReports[0].hasCt).toBe(true);
    expect(h.ultrasoundReports).toHaveLength(1);
    expect(h.ultrasoundReports[0].findings).toBe(longUltrasoundFindings); // Untruncated!
    expect(h.prescriptions).toHaveLength(1);
    expect(h.prescriptions[0].items[0].instructions).toContain('Take after meals');
    expect(h.admissions).toHaveLength(2); // Separate admissions preserved!
    expect(h.admissions.some((a) => a.extensionHistory?.length === 1)).toBe(true);
    expect(h.admissions.some((a) => a.admissionStatus === 'DISCHARGED')).toBe(true);
    expect(h.unifiedTimeline.length).toBeGreaterThanOrEqual(7);

    // Chronological order check (newest first)
    for (let i = 1; i < h.unifiedTimeline.length; i += 1) {
      const prevT = new Date(h.unifiedTimeline[i - 1].timestamp).getTime();
      const currT = new Date(h.unifiedTimeline[i].timestamp).getTime();
      expect(prevT).toBeGreaterThanOrEqual(currT);
    }

    // RBAC check: Receptionist cannot see OPD clinical consultations/ultrasounds
    const recHist = await request(app)
      .get(`/api/v1/patients/${patientMain._id}/history`)
      .set('Authorization', `Bearer ${tokens.rec}`);
    expect(recHist.status).toBe(200);
    expect(recHist.body.data.accessScope).toBe('RECEPTION');
    expect(recHist.body.data.consultations).toBeUndefined();
    expect(recHist.body.data.ultrasoundReports).toBeUndefined();
  });
});
