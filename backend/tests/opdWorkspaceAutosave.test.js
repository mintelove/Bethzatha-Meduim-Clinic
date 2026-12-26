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
import Consultation from '../src/models/Consultation.js';
import ConsultationDraft from '../src/models/ConsultationDraft.js';
import VitalSign from '../src/models/VitalSign.js';
import Prescription from '../src/models/Prescription.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import UltrasoundReport from '../src/models/UltrasoundReport.js';
import { ROLES, VISIT_STATUSES } from '../src/config/constants.js';

let replset;
let doctorToken;
let recToken;
let patientA;
let patientB;
let visitA;
let visitB;

describe('OPD Consultation Automatic Draft Saving — All Tabs, Isolation, Concurrency & Safety', () => {
  beforeAll(async () => {
    replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectDatabase(replset.getUri());
    await getOrCreateGlobalSettings();

    const passwordHash = await argon2.hash('OpdAutosave123!');
    const doctor = await User.create({
      username: 'opd_autosave_doc',
      usernameNormalized: 'opd_autosave_doc',
      displayName: 'Dr. Selamawit',
      role: ROLES.OPD_DOCTOR,
      passwordHash,
      isActive: true,
      mustChangePassword: false,
    });
    const rec = await User.create({
      username: 'opd_autosave_rec',
      usernameNormalized: 'opd_autosave_rec',
      displayName: 'Receptionist Test',
      role: ROLES.RECEPTIONIST,
      passwordHash,
      isActive: true,
      mustChangePassword: false,
    });

    const [dLogin, rLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ username: 'opd_autosave_doc', password: 'OpdAutosave123!' }),
      request(app).post('/api/v1/auth/login').send({ username: 'opd_autosave_rec', password: 'OpdAutosave123!' }),
    ]);
    doctorToken = dLogin.body.data.accessToken;
    recToken = rLogin.body.data.accessToken;

    patientA = await Patient.create({
      patientCode: 'PAT-AUTO-A',
      fullName: 'Abebe Kebede',
      fullNameNormalized: 'abebe kebede',
      sex: 'MALE',
      ageYears: 34,
      phone: '0911000001',
      phoneNormalized: '0911000001',
      address: 'Bole',
      qrPayloadHash: 'qr-hash-auto-a',
      registeredBy: rec._id,
    });
    patientB = await Patient.create({
      patientCode: 'PAT-AUTO-B',
      fullName: 'Tigist Hailu',
      fullNameNormalized: 'tigist hailu',
      sex: 'FEMALE',
      ageYears: 29,
      phone: '0911000002',
      phoneNormalized: '0911000002',
      address: 'Piassa',
      qrPayloadHash: 'qr-hash-auto-b',
      registeredBy: rec._id,
    });

    visitA = await PatientVisit.create({
      visitNumber: 'VIS-AUTO-A1',
      patientId: patientA._id,
      visitDateBucket: '2026-12-26',
      tokenNumber: 1,
      status: VISIT_STATUSES.OPD_WAITING,
      registeredBy: rec._id,
      assignedDoctorId: doctor._id,
    });
    visitB = await PatientVisit.create({
      visitNumber: 'VIS-AUTO-B1',
      patientId: patientB._id,
      visitDateBucket: '2026-12-26',
      tokenNumber: 2,
      status: VISIT_STATUSES.OPD_WAITING,
      registeredBy: rec._id,
      assignedDoctorId: doctor._id,
    });
  }, 60000);

  afterAll(async () => {
    await disconnectDatabase();
    if (replset) await replset.stop();
  });

  it('persists partial updates across all 7 OPD tabs without duplicates, enforces sequence guard, isolates patients, and never finalizes clinical records', async () => {
    // 1. Save Vital Signs draft
    const vitalsRes = await request(app)
      .put(`/api/v1/opd/visits/${visitA._id}/draft`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        patientId: String(patientA._id),
        activeTab: 'vitals',
        section: 'vitals',
        clientSeq: 1,
        data: {
          bloodPressureSystolic: '125',
          bloodPressureDiastolic: '82',
          temperatureC: '37.2',
          pulseBpm: '78',
          notes: 'Mild fever noted',
        },
      });
    expect(vitalsRes.status).toBe(200);
    expect(vitalsRes.body.data.draft.vitals.bloodPressureSystolic).toBe('125');

    // 2. Simultaneously update Consultation, Ultrasound, Investigations, Prescription, Admission, and Allergy
    const parallelRes = await Promise.all([
      request(app)
        .put(`/api/v1/opd/visits/${visitA._id}/draft`)
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({
          patientId: String(patientA._id),
          section: 'consultation',
          clientSeq: 2,
          data: {
            chiefComplaint: 'Persistent cough',
            historyOfPresentIllness: 'Cough for 5 days with low-grade fever',
            diagnoses: [{ description: 'Acute bronchitis', icd10Code: 'J20', diagnosisType: 'PROVISIONAL', isPrimary: true }],
          },
        }),
      request(app)
        .put(`/api/v1/opd/visits/${visitA._id}/draft`)
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({
          patientId: String(patientA._id),
          section: 'ultrasound',
          clientSeq: 2,
          data: {
            reportMode: 'WORD_EDITOR',
            examinationType: 'Abdominal Ultrasound',
            richReportHtml: '<p>Liver normal in size and echotexture.</p>',
            impression: 'Normal abdominal ultrasound',
          },
        }),
      request(app)
        .put(`/api/v1/opd/visits/${visitA._id}/draft`)
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({
          patientId: String(patientA._id),
          section: 'investigations',
          clientSeq: 2,
          data: {
            selectedTestIds: ['test-1'],
            labPriority: 'URGENT',
            labNotes: 'Rule out pneumonia',
            usRequestForm: { examinationType: 'Abdominal Ultrasound', clinicalIndication: 'RUQ pain', priority: 'ROUTINE' },
          },
        }),
      request(app)
        .put(`/api/v1/opd/visits/${visitA._id}/draft`)
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({
          patientId: String(patientA._id),
          section: 'prescription',
          clientSeq: 2,
          data: {
            rxMode: 'CLINIC_PHARMACY',
            rxNotes: 'Take after food',
            rxItems: [{ medicineName: 'Amoxicillin 500mg', dosage: '1 cap', frequency: 'TID', durationDays: 7, quantity: 1 }],
          },
        }),
      request(app)
        .put(`/api/v1/opd/visits/${visitA._id}/draft`)
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({
          patientId: String(patientA._id),
          section: 'admission',
          clientSeq: 2,
          data: { reasonForAdmission: 'Observation for fever', admissionNotes: 'Monitor vitals q4h' },
        }),
      request(app)
        .put(`/api/v1/opd/visits/${visitA._id}/draft`)
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({
          patientId: String(patientA._id),
          section: 'allergy',
          clientSeq: 2,
          data: { allergen: 'Penicillin', category: 'MEDICATION', severity: 'SEVERE', reaction: 'Rash' },
        }),
    ]);
    for (const r of parallelRes) {
      expect(r.status).toBe(200);
    }

    // 3. Strictly ONE ConsultationDraft record exists for Patient A's visit (no duplicates!)
    const draftCountA = await ConsultationDraft.countDocuments({ visitId: visitA._id });
    expect(draftCountA).toBe(1);

    // 4. Verify ALL 7 sections are preserved intact after concurrent updates
    const loadedA = await request(app)
      .get(`/api/v1/opd/visits/${visitA._id}/draft`)
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(loadedA.status).toBe(200);
    const dA = loadedA.body.data.draft;
    expect(dA.vitals.bloodPressureSystolic).toBe('125');
    expect(dA.consultation.chiefComplaint).toBe('Persistent cough');
    expect(dA.ultrasound.impression).toBe('Normal abdominal ultrasound');
    expect(dA.investigations.labNotes).toBe('Rule out pneumonia');
    expect(dA.prescription.rxNotes).toBe('Take after food');
    expect(dA.admission.reasonForAdmission).toBe('Observation for fever');
    expect(dA.allergy.allergen).toBe('Penicillin');

    // 5. Stale out-of-order request (clientSeq: 1 < current 2) must NOT overwrite newer data
    const staleRes = await request(app)
      .put(`/api/v1/opd/visits/${visitA._id}/draft`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        patientId: String(patientA._id),
        section: 'consultation',
        clientSeq: 1,
        data: { chiefComplaint: 'OLD STALE TEXT' },
      });
    expect(staleRes.status).toBe(200);
    expect(staleRes.body.data.stale).toBe(true);
    expect(staleRes.body.data.draft.consultation.chiefComplaint).toBe('Persistent cough');

    // 6. Patient B draft is completely isolated from Patient A
    await request(app)
      .put(`/api/v1/opd/visits/${visitB._id}/draft`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        patientId: String(patientB._id),
        section: 'vitals',
        clientSeq: 1,
        data: { bloodPressureSystolic: '110', temperatureC: '36.6' },
      });
    const loadedB = await request(app)
      .get(`/api/v1/opd/visits/${visitB._id}/draft`)
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(loadedB.body.data.draft.vitals.bloodPressureSystolic).toBe('110');
    expect(loadedB.body.data.draft.consultation).toBeNull();
    expect(loadedB.body.data.draft.prescription).toBeNull();

    // 7. Clearing ONE section (vitals) leaves all other tabs intact
    const clearRes = await request(app)
      .delete(`/api/v1/opd/visits/${visitA._id}/draft/vitals`)
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.data.draft.vitals).toBeNull();
    expect(clearRes.body.data.draft.consultation.chiefComplaint).toBe('Persistent cough');
    expect(clearRes.body.data.draft.prescription.rxNotes).toBe('Take after food');

    // 8. Safety verification: autosave NEVER finalized or created clinical records or altered visit status
    const refreshedVisitA = await PatientVisit.findById(visitA._id).lean();
    expect(refreshedVisitA.status).toBe(VISIT_STATUSES.OPD_WAITING);
    expect(await VitalSign.countDocuments({ visitId: visitA._id })).toBe(0);
    expect(await Consultation.countDocuments({ visitId: visitA._id })).toBe(0);
    expect(await LaboratoryRequest.countDocuments({ visitId: visitA._id })).toBe(0);
    expect(await UltrasoundReport.countDocuments({ visitId: visitA._id })).toBe(0);
    expect(await Prescription.countDocuments({ visitId: visitA._id })).toBe(0);

    // 9. Authorization & validation checks
    const forbidden = await request(app)
      .get(`/api/v1/opd/visits/${visitA._id}/draft`)
      .set('Authorization', `Bearer ${recToken}`);
    expect(forbidden.status).toBe(403);

    const mismatch = await request(app)
      .put(`/api/v1/opd/visits/${visitA._id}/draft`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        patientId: String(patientB._id),
        section: 'vitals',
        data: { temperatureC: '39.0' },
      });
    expect(mismatch.status).toBe(400);
  });
});
