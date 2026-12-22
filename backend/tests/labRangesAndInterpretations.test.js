import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import User from '../src/models/User.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import Counter from '../src/models/Counter.js';
import {
  inferInterpretationMode,
  resolveEffectiveRangeEnhanced,
} from '../src/utils/labInterpretationDefaults.js';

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
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    Patient.deleteMany({}),
    PatientVisit.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    LaboratoryResult.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
});

describe('Editable Reference Ranges & Clinical Interpretation Templates', () => {
  it('classifies WHOLE_TEST vs PER_PARAMETER interpretation modes accurately', () => {
    for (const name of [
      'CBC (Complete Blood Count)',
      'Bacteriology',
      'Urine Analysis',
      'Microscopy',
      'Parasitology',
    ]) {
      expect(inferInterpretationMode({ category: { nameEn: name } })).toBe('WHOLE_TEST');
    }

    for (const name of [
      'Clinical Chemistry',
      'Electrolytes',
      'HbA1c',
      'Coagulation Tests',
      'Hormonal Tests',
      'Serology',
      'Radiology Examinations',
    ]) {
      expect(inferInterpretationMode({ category: { nameEn: name } })).toBe('PER_PARAMETER');
    }
  });

  it('resolves sex, age group, custom age, pregnancy, and qualitative reference ranges', () => {
    const hgbTpl = {
      key: 'hgb',
      unit: 'g/dL',
      inputType: 'NUMBER',
      minNormal: 12,
      maxNormal: 16,
      referenceRangeText: '12.0 - 16.0',
      sexRanges: [
        { sex: 'MALE', ageGroup: 'ADULT', minAge: 18, minNormal: 13.5, maxNormal: 17.5, referenceRangeText: '13.5 - 17.5' },
        { sex: 'FEMALE', ageGroup: 'ADULT', minAge: 18, minNormal: 12.0, maxNormal: 15.5, referenceRangeText: '12.0 - 15.5' },
        { sex: 'FEMALE', ageGroup: 'ADULT', isPregnant: true, minNormal: 11.0, maxNormal: 14.0, referenceRangeText: '11.0 - 14.0 (Pregnancy)' },
        { sex: 'BOTH', ageGroup: 'CHILD', minAge: 0, maxAge: 17, minNormal: 11.5, maxNormal: 14.5, referenceRangeText: '11.5 - 14.5 (Child)' },
      ],
    };

    expect(resolveEffectiveRangeEnhanced(hgbTpl, { sex: 'MALE', ageYears: 30 }).referenceRangeText).toBe('13.5 - 17.5');
    expect(resolveEffectiveRangeEnhanced(hgbTpl, { sex: 'FEMALE', ageYears: 28 }).referenceRangeText).toBe('12.0 - 15.5');
    expect(resolveEffectiveRangeEnhanced(hgbTpl, { sex: 'FEMALE', ageYears: 28, isPregnant: true }).referenceRangeText).toBe('11.0 - 14.0 (Pregnancy)');
    expect(resolveEffectiveRangeEnhanced(hgbTpl, { sex: 'MALE', ageYears: 8 }).referenceRangeText).toBe('11.5 - 14.5 (Child)');

    const qualTpl = {
      key: 'hbsag',
      inputType: 'SELECT',
      qualitativeReference: 'Negative',
      referenceRangeText: 'Negative',
    };
    expect(resolveEffectiveRangeEnhanced(qualTpl, { sex: 'FEMALE', ageYears: 25 }).qualitativeReference).toBe('Negative');
  });

  it('enforces Lab/Radiology permissions, validates ranges, preserves historical reports, and generates PDF', async () => {
    const { token: adminToken } = await loginAs('Admin', 'AdminLab2026!');
    const { token: labToken } = await loginAs('Laboratory', 'LabStaff2026!');
    const { token: opdToken, user: opdUser } = await loginAs('OPD doctor', 'OpdDoc2026!');
    const { token: recToken } = await loginAs('Reception', 'RecStaff2026!');

    // Admin creates CBC + Chemistry + Radiology categories
    const cbcCat = (
      await request(app)
        .post('/api/v1/lab/catalog/categories')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ code: 'CBC', nameEn: 'CBC (Complete Blood Count)', departmentType: 'LABORATORY' })
    ).body.data.category;
    const chemCat = (
      await request(app)
        .post('/api/v1/lab/catalog/categories')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ code: 'CHEM', nameEn: 'Clinical Chemistry', departmentType: 'LABORATORY' })
    ).body.data.category;
    const radCat = (
      await request(app)
        .post('/api/v1/lab/catalog/categories')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ code: 'RAD', nameEn: 'Radiology', departmentType: 'RADIOLOGY' })
    ).body.data.category;

    // Receptionist blocked from catalog
    const recCat = await request(app)
      .get('/api/v1/lab/catalog')
      .set('Authorization', `Bearer ${recToken}`);
    expect(recCat.status).toBe(403);

    // Lab user blocked from category creation
    const labCatCreate = await request(app)
      .post('/api/v1/lab/catalog/categories')
      .set('Authorization', `Bearer ${labToken}`)
      .send({ code: 'NOPE', nameEn: 'Forbidden', departmentType: 'LABORATORY' });
    expect(labCatCreate.status).toBe(403);

    // Lab user blocked from setting price on test creation
    const labPriceAttempt = await request(app)
      .post('/api/v1/lab/catalog/tests')
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        code: 'CBC-PANEL',
        categoryId: cbcCat._id,
        nameEn: 'Complete Blood Count',
        sampleType: 'BLOOD',
        price: 999,
      });
    expect(labPriceAttempt.status).toBe(403);
    expect(labPriceAttempt.body.errorCode).toBe('PRICE_EDIT_ADMIN_ONLY');

    // Lab user blocked from invalid min > max reference range
    const badRange = await request(app)
      .post('/api/v1/lab/catalog/tests')
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        code: 'BAD-RNG',
        categoryId: chemCat._id,
        nameEn: 'Bad Range Test',
        sampleType: 'BLOOD',
        price: null,
        parameterTemplates: [
          { key: 'gluc', labelEn: 'Glucose', minNormal: 200, maxNormal: 70, inputType: 'NUMBER' },
        ],
      });
    expect(badRange.status).toBe(400);

    // Lab user creates CBC test (whole-test mode auto-inferred!) & Chemistry test (per-parameter mode!) & Radiology test
    const cbcTestRes = await request(app)
      .post('/api/v1/lab/catalog/tests')
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        code: 'CBC-STD',
        categoryId: cbcCat._id,
        nameEn: 'CBC Standard Panel',
        sampleType: 'BLOOD',
        price: null,
        parameterTemplates: [
          {
            key: 'hgb',
            labelEn: 'Hemoglobin',
            unit: 'g/dL',
            inputType: 'NUMBER',
            minNormal: 12,
            maxNormal: 16,
            referenceRangeText: '12.0 - 16.0',
            sexRanges: [
              { sex: 'FEMALE', ageGroup: 'ADULT', isPregnant: true, minNormal: 11, maxNormal: 14, referenceRangeText: '11.0 - 14.0' },
            ],
          },
        ],
      });
    expect(cbcTestRes.status).toBe(201);
    const cbcTest = cbcTestRes.body.data.test;
    expect(cbcTest.interpretationMode).toBe('WHOLE_TEST');
    expect(cbcTest.wholeTestInterpretationTemplates.normal.length).toBeGreaterThan(10);

    const chemTestRes = await request(app)
      .post('/api/v1/lab/catalog/tests')
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        code: 'FBS',
        categoryId: chemCat._id,
        nameEn: 'Fasting Blood Sugar',
        sampleType: 'BLOOD',
        price: null,
        parameterTemplates: [
          {
            key: 'glucose',
            labelEn: 'Glucose',
            unit: 'mg/dL',
            inputType: 'NUMBER',
            minNormal: 70,
            maxNormal: 110,
            referenceRangeText: '70 - 110',
          },
        ],
      });
    expect(chemTestRes.status).toBe(201);
    const chemTest = chemTestRes.body.data.test;
    expect(chemTest.interpretationMode).toBe('PER_PARAMETER');
    expect(chemTest.parameterTemplates[0].interpretationTemplates.normal.length).toBeGreaterThan(5);

    const radTestRes = await request(app)
      .post('/api/v1/lab/catalog/tests')
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        code: 'CXR',
        categoryId: radCat._id,
        nameEn: 'Chest X-Ray PA',
        sampleType: 'IMAGING',
        price: null,
        parameterTemplates: [{ key: 'lung_fields', labelEn: 'Lung Fields', inputType: 'TEXT', qualitativeReference: 'Normal' }],
      });
    expect(radTestRes.status).toBe(201);
    expect(radTestRes.body.data.test.interpretationMode).toBe('PER_PARAMETER');

    // Lab user cannot delete test types
    const delDenied = await request(app)
      .delete(`/api/v1/lab/catalog/tests/${chemTest._id}`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(delDenied.status).toBe(403);

    // Admin prices both tests, then run full order -> pay -> draft (with whole-test + per-param interpretations) -> finalize -> PDF
    await request(app)
      .patch(`/api/v1/lab/catalog/tests/${cbcTest._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 300 });
    await request(app)
      .patch(`/api/v1/lab/catalog/tests/${chemTest._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 200 });

    const reg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'lab-interp-reg-1')
      .send({
        fullName: 'Selam Bekele',
        sex: 'FEMALE',
        ageYears: 27,
        phone: '+251911556677',
        address: 'Kazanchis',
        assignedDoctorId: opdUser._id,
        includeRegistrationFee: true,
        includeConsultationFee: false,
        collectRegistrationPayment: { paymentMethod: 'CASH', amount: 100 },
      });
    expect(reg.status).toBe(201);
    const visitId = reg.body.data.visit._id;

    const reqRes = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${opdToken}`)
      .send({ visitId, testTypeIds: [cbcTest._id, chemTest._id] });
    expect(reqRes.status).toBe(201);
    const labReqId = reqRes.body.data.labRequest._id;
    const invId = reqRes.body.data.invoice._id;
    const items = reqRes.body.data.items;
    const cbcItem = items.find((i) => i.testCodeSnapshot === 'CBC-STD');
    const chemItem = items.find((i) => i.testCodeSnapshot === 'FBS');

    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'lab-interp-pay-1')
      .send({ invoiceId: invId, amount: 500, paymentMethod: 'CASH' });

    await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ sampleType: 'BLOOD' });

    // Save CBC draft with unified whole-test interpretation
    const saveCbc = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: cbcItem._id,
        parameters: [{ key: 'hgb', label: 'Hemoglobin', value: '13.5', unit: 'g/dL', referenceRange: '12.0 - 16.0' }],
        interpretation: 'Unified CBC interpretation: Within reference limits.',
      });
    expect(saveCbc.status).toBe(200);

    // Save Chemistry draft with per-parameter interpretation
    const saveChem = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        labRequestItemId: chemItem._id,
        parameters: [
          {
            key: 'glucose',
            label: 'Glucose',
            value: '92',
            unit: 'mg/dL',
            referenceRange: '70 - 110',
            interpretation: 'Glucose is within validated fasting reference range.',
          },
        ],
      });
    expect(saveChem.status).toBe(200);
    expect(saveChem.body.data.result.parameters[0].interpretation).toBe(
      'Glucose is within validated fasting reference range.'
    );

    const finRes = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/finalize`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ recipientMode: 'ALL' });
    expect(finRes.status).toBe(200);

    // Lab user updates reference range AFTER finalization -> historical report MUST stay untouched!
    const updRes = await request(app)
      .patch(`/api/v1/lab/catalog/tests/${chemTest._id}`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({
        parameterTemplates: [
          {
            key: 'glucose',
            labelEn: 'Glucose',
            unit: 'mg/dL',
            inputType: 'NUMBER',
            minNormal: 65,
            maxNormal: 100,
            referenceRangeText: '65 - 100',
          },
        ],
      });
    expect(updRes.status).toBe(200);

    const histResult = await LaboratoryResult.findOne({ labRequestItemId: chemItem._id }).lean();
    expect(histResult.parameters[0].referenceRange).toBe('70 - 110');
    expect(histResult.parameters[0].interpretation).toBe(
      'Glucose is within validated fasting reference range.'
    );

    // PDF report generation returns valid PDF buffer
    const pdfRes = await request(app)
      .get(`/api/v1/lab/requests/${labReqId}/report-pdf`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.length || Number(pdfRes.headers['content-length'])).toBeGreaterThan(500);
  });
});
