import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { syncBetezataLabCatalog } from '../src/seeds/labCatalogSeed.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Counter from '../src/models/Counter.js';
import {
  classifyParameterResult,
  generateStructuredInterpretation,
} from '../src/services/clinicalInterpretationEngine.service.js';

let replSet;
const INIT_PWD = ['123', '456'].join('');

const loginAs = async (username, newPassword) => {
  const loginRes = await request(app).post('/api/v1/auth/login').send({ username, password: INIT_PWD });
  const tempToken = loginRes.body.data.accessToken;
  const changeRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${tempToken}`)
    .send({ currentPassword: INIT_PWD, newPassword });
  return { token: changeRes.body.data.accessToken, user: changeRes.body.data.user };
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
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    LaboratoryResult.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await syncBetezataLabCatalog();
  await getOrCreateGlobalSettings();
});

describe('Advanced Clinical Interpretation Engine v2', () => {
  it('classifies missing ranges safely, catches unit mismatches, and handles qualitative & sex-specific ranges', () => {
    // Missing reference range NEVER returns NORMAL
    const missing = classifyParameterResult({
      param: { key: 'x', label: 'Custom Assay', value: '5.5', unit: 'mg/dL' },
      template: { key: 'x', labelEn: 'Custom Assay', unit: 'mg/dL', inputType: 'NUMBER', minNormal: null, maxNormal: null },
    });
    expect(missing.flag).toBe('REFERENCE_RANGE_MISSING');
    expect(missing.warning).toMatch(/No validated reference range/i);

    // Incompatible unit returns INDETERMINATE
    const mismatch = classifyParameterResult({
      param: { key: 'glucose', label: 'FBS', value: '5.2', unit: 'mmol/L' },
      template: { key: 'glucose', labelEn: 'FBS', unit: 'mg/dL', inputType: 'NUMBER', minNormal: 70, maxNormal: 110 },
    });
    expect(mismatch.flag).toBe('INDETERMINATE');
    expect(mismatch.warning).toMatch(/Unit mismatch/i);

    // Qualitative classifications
    expect(classifyParameterResult({ param: { key: 'hiv', label: 'HIV', value: 'Non-reactive' }, template: { key: 'hiv', inputType: 'TEXT', referenceRangeText: 'Non-reactive' } }).flag).toBe('NON_REACTIVE');
    expect(classifyParameterResult({ param: { key: 'hiv', label: 'HIV', value: 'Reactive' }, template: { key: 'hiv', inputType: 'TEXT', referenceRangeText: 'Non-reactive' } }).flag).toBe('REACTIVE');
    expect(classifyParameterResult({ param: { key: 'h_pylori', label: 'H. pylori', value: 'Positive' }, template: { key: 'h_pylori', inputType: 'TEXT', referenceRangeText: 'Negative' } }).flag).toBe('POSITIVE');
    expect(classifyParameterResult({ param: { key: 'h_pylori', label: 'H. pylori', value: 'Negative' }, template: { key: 'h_pylori', inputType: 'TEXT', referenceRangeText: 'Negative' } }).flag).toBe('NEGATIVE');
    expect(classifyParameterResult({ param: { key: 'blood_group', label: 'Blood Group', value: 'O+' }, template: { key: 'blood_group', inputType: 'TEXT', referenceRangeText: 'ABO / Rh' } }).flag).toBe('NOT_APPLICABLE');

    // Sex-specific Hemoglobin: 12.5 g/dL is LOW for male, NORMAL for female
    const hgbTpl = {
      key: 'hgb',
      labelEn: 'Hemoglobin',
      unit: 'g/dL',
      inputType: 'NUMBER',
      minNormal: 12,
      maxNormal: 17.5,
      sexRanges: [
        { sex: 'MALE', minNormal: 13.5, maxNormal: 17.5, criticalMin: 7, criticalMax: 20, referenceRangeText: '13.5 - 17.5' },
        { sex: 'FEMALE', minNormal: 12.0, maxNormal: 16.0, criticalMin: 7, criticalMax: 20, referenceRangeText: '12.0 - 16.0' },
      ],
    };
    expect(classifyParameterResult({ param: { key: 'hgb', value: '12.5', unit: 'g/dL' }, template: hgbTpl, patient: { sex: 'MALE', ageYears: 30 } }).flag).toBe('LOW');
    expect(classifyParameterResult({ param: { key: 'hgb', value: '12.5', unit: 'g/dL' }, template: hgbTpl, patient: { sex: 'FEMALE', ageYears: 30 } }).flag).toBe('NORMAL');
    expect(classifyParameterResult({ param: { key: 'hgb', value: '6.2', unit: 'g/dL' }, template: hgbTpl, patient: { sex: 'FEMALE', ageYears: 30 } }).flag).toBe('CRITICAL_LOW');
  });

  it('generates structured WHOLE_TEST interpretations for CBC, Bacteriology, Urine, Microscopy, Parasitology and PER_PARAMETER for Chemistry/Hormones', async () => {
    const cbcCat = await TestCategory.findOne({ code: 'CBC' }).lean();
    const cbcTest = await LaboratoryTestType.findOne({ code: 'CBC' }).lean();
    const cbcGen = generateStructuredInterpretation({
      category: cbcCat,
      test: cbcTest,
      patient: { sex: 'MALE', ageYears: 38 },
      parameters: [
        { key: 'hgb', label: 'Hemoglobin', value: '6.4', unit: 'g/dL' },
        { key: 'wbc', label: 'Total WBC', value: '16.5', unit: '10^9/L' },
        { key: 'plt', label: 'Platelet Count', value: '110', unit: '10^9/L' },
      ],
      previousResult: {
        finalizedAt: new Date('2026-11-01'),
        parameters: [{ key: 'hgb', label: 'Hemoglobin', value: '9.8', unit: 'g/dL' }],
      },
    });
    expect(cbcGen.engineType).toBe('TEMPLATE_ENGINE_V2');
    expect(cbcGen.aiAssisted).toBe(false);
    expect(cbcGen.mode).toBe('WHOLE_TEST');
    expect(cbcGen.sections.abnormalFindings).toMatch(/Hemoglobin|Hgb/i);
    expect(cbcGen.sections.possibleClinicalAssociations).toMatch(/multiple blood cell lineages/i);
    expect(cbcGen.sections.recommendationsForReview).toMatch(/URGENT: Critical value/i);
    expect(cbcGen.sections.previousResultComparison).toMatch(/decreased from 9\.8 to 6\.4/i);
    expect(cbcGen.parameterInterpretations).toHaveLength(0);

    // Bacteriology (never invents unrecorded organisms)
    const bactCat = await TestCategory.findOne({ code: 'BACT' }).lean();
    const bactTest = await LaboratoryTestType.findOne({ code: 'BACT-PKG' }).lean();
    const bactGen = generateStructuredInterpretation({
      category: bactCat,
      test: bactTest,
      parameters: [
        { key: 'gram_stain', label: 'Gram Stain', value: 'No organisms seen' },
        { key: 'afb1', label: 'AFB Smear 1', value: 'No AFB seen' },
      ],
    });
    expect(bactGen.mode).toBe('WHOLE_TEST');
    expect(bactGen.sections.resultSummary).toMatch(/No pathogenic/i);

    // Urine Analysis combined leukocyte/nitrite
    const urnCat = await TestCategory.findOne({ code: 'URINE' }).lean();
    const urnTest = await LaboratoryTestType.findOne({ code: 'URINE-PKG' }).lean();
    const urnGen = generateStructuredInterpretation({
      category: urnCat,
      test: urnTest,
      parameters: [
        { key: 'urine_leukocytes', label: 'Leukocytes', value: 'Positive' },
        { key: 'urine_nitrate', label: 'Nitrate', value: 'Positive' },
      ],
    });
    expect(urnGen.mode).toBe('WHOLE_TEST');
    expect(urnGen.sections.abnormalFindings).toMatch(/leukocyte\/nitrite/i);

    // Microscopy epithelial contamination note
    const micCat = await TestCategory.findOne({ code: 'MICROSCOPY' }).lean();
    const micTest = await LaboratoryTestType.findOne({ code: 'MIC-EPI' }).lean();
    const micGen = generateStructuredInterpretation({
      category: micCat,
      test: micTest,
      parameters: [{ key: 'epithelial_cells', label: 'Epithelial Cells', value: 'Present ++' }],
    });
    expect(micGen.mode).toBe('WHOLE_TEST');
    expect(micGen.sections.possibleClinicalAssociations).toMatch(/contamination/i);

    // Parasitology negative shedding caveat
    const paraCat = await TestCategory.findOne({ code: 'STOOL_EXAM' }).lean();
    const paraTest = await LaboratoryTestType.findOne({ code: 'PARA-PKG' }).lean();
    const paraGen = generateStructuredInterpretation({
      category: paraCat,
      test: paraTest,
      parameters: [
        { key: 'stool_consistency', label: 'Stool Consistency', value: 'Watery' },
        { key: 'ova_parasite', label: 'O/P', value: 'No ova or parasite seen' },
      ],
    });
    expect(paraGen.mode).toBe('WHOLE_TEST');
    expect(paraGen.sections.resultSummary).toMatch(/no identifiable ova/i);

    // PER_PARAMETER Hormone test (TSH)
    const hormCat = await TestCategory.findOne({ code: 'HORM' }).lean();
    const tshTest = await LaboratoryTestType.findOne({ code: 'TSH' }).lean();
    const tshGen = generateStructuredInterpretation({
      category: hormCat,
      test: tshTest,
      parameters: [{ key: 'tsh', label: 'TSH', value: '9.2', unit: 'mIU/L' }],
    });
    expect(tshGen.mode).toBe('PER_PARAMETER');
    expect(tshGen.parameterInterpretations[0].flag).toBe('HIGH');
    expect(tshGen.parameterInterpretations[0].interpretation).toMatch(/Elevated TSH/i);
  });

  it('persists structured drafts, preserves historical reports on template edits, tracks version history, renders PDF, and enforces RBAC', async () => {
    const lab = await loginAs('laboratory', 'LabPass!2026');
    const admin = await loginAs('admin', 'AdminPass!2026');
    const recep = await loginAs('reception', 'RecepPass!2026');

    const patient = await Patient.create({
      patientCode: 'BMC-000901',
      fullName: 'Sara Mekonnen',
      fullNameNormalized: 'sara mekonnen',
      sex: 'FEMALE',
      ageYears: 29,
      phone: '0911000011',
      phoneNormalized: '0911000011',
      address: 'Addis Ababa',
      qrPayloadHash: 'qr-interp-901',
      registeredBy: admin.user._id,
    });
    const visit = await PatientVisit.create({
      visitNumber: 'VIS-2026-0901',
      patientId: patient._id,
      visitDateBucket: '2026-12-22',
      tokenNumber: 1,
      status: 'IN_TESTING',
      visitType: 'NEW',
      registeredBy: recep.user._id,
    });

    const cbcTest = await LaboratoryTestType.findOne({ code: 'CBC' }).lean();
    const invDoc = await Invoice.create({
      invoiceNumber: 'INV-2026-0901',
      patientId: patient._id,
      visitId: visit._id,
      invoiceCategory: 'LABORATORY',
      subtotalAmount: 300,
      totalAmount: 300,
      paidAmount: 300,
      balanceAmount: 0,
      status: 'PAID',
      createdBy: admin.user._id,
    });
    await InvoiceItem.create({
      invoiceId: invDoc._id,
      itemType: 'LAB_TEST',
      referenceModel: 'LaboratoryTestType',
      referenceId: cbcTest._id,
      descriptionEn: cbcTest.nameEn,
      quantity: 1,
      unitPrice: 300,
      lineTotal: 300,
    });
    await Payment.create({
      paymentNumber: 'PAY-2026-0901',
      invoiceId: invDoc._id,
      visitId: visit._id,
      patientId: patient._id,
      amount: 300,
      paymentMethod: 'CASH',
      status: 'COMPLETED',
      idempotencyKey: 'idem-interp-0901',
      collectedBy: recep.user._id,
    });
    const reqDoc = await LaboratoryRequest.create({
      requestNumber: 'LAB-2026-0901',
      visitId: visit._id,
      patientId: patient._id,
      invoiceId: invDoc._id,
      orderedByDoctorId: admin.user._id,
      paymentStatus: 'PAID',
      workflowStatus: 'IN_TESTING',
      sampleNumber: 'SMP-0901',
      totalAmount: 300,
    });
    const itemDoc = await LaboratoryRequestItem.create({
      labRequestId: reqDoc._id,
      visitId: visit._id,
      patientId: patient._id,
      testTypeId: cbcTest._id,
      testCodeSnapshot: cbcTest.code,
      testNameSnapshotEn: cbcTest.nameEn,
      departmentTypeSnapshot: 'LABORATORY',
      unitPriceSnapshot: 300,
    });

    // Receptionist blocked from generating structured interpretation & reading template history
    expect(
      (await request(app).post(`/api/v1/lab/requests/${reqDoc._id}/generate-interpretation`).set('Authorization', `Bearer ${recep.token}`).send({ labRequestItemId: String(itemDoc._id) })).status
    ).toBe(403);
    expect(
      (await request(app).get(`/api/v1/lab/catalog/tests/${cbcTest._id}/history`).set('Authorization', `Bearer ${recep.token}`)).status
    ).toBe(403);

    // Lab generates structured draft (does NOT auto-save)
    const genRes = await request(app)
      .post(`/api/v1/lab/requests/${reqDoc._id}/generate-interpretation`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({
        labRequestItemId: String(itemDoc._id),
        parameters: [
          { key: 'hgb', label: 'Hemoglobin', value: '10.2', unit: 'g/dL' },
          { key: 'wbc', label: 'Total WBC', value: '6.8', unit: '10^9/L' },
        ],
      });
    expect(genRes.status).toBe(200);
    const structured = genRes.body.data.interpretation;
    expect(structured.mode).toBe('WHOLE_TEST');
    expect(await LaboratoryResult.countDocuments()).toBe(0);

    // Save draft with stray per-param interpretation -> backend strips stray param text on WHOLE_TEST
    const saveRes = await request(app)
      .post(`/api/v1/lab/requests/${reqDoc._id}/results`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({
        labRequestItemId: String(itemDoc._id),
        parameters: [
          { key: 'hgb', label: 'Hemoglobin', value: '10.2', unit: 'g/dL', interpretation: 'should-be-stripped' },
          { key: 'wbc', label: 'Total WBC', value: '6.8', unit: '10^9/L' },
        ],
        interpretation: structured.formattedText,
        structuredInterpretation: structured,
      });
    expect(saveRes.status).toBe(200);
    expect(saveRes.body.data.result.parameters[0].interpretation).toBe('');
    expect(saveRes.body.data.result.structuredInterpretation.sections.abnormalFindings).toMatch(/10\.2/);

    // Finalize report
    const finRes = await request(app)
      .post(`/api/v1/lab/requests/${reqDoc._id}/finalize`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ recipientMode: 'ALL' });
    expect(finRes.status).toBe(200);

    // Update CBC template -> creates templateHistory snapshot v1, bumps to v2, NEVER alters finalized report!
    const patchRes = await request(app)
      .patch(`/api/v1/lab/catalog/tests/${cbcTest._id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        wholeTestInterpretationTemplates: {
          normal: 'Updated v2 normal template text.',
          commonAbnormal: 'Updated v2 abnormal template text.',
        },
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.test.templateVersion).toBe(2);

    const histRes = await request(app)
      .get(`/api/v1/lab/catalog/tests/${cbcTest._id}/history`)
      .set('Authorization', `Bearer ${lab.token}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.currentVersion).toBe(2);
    expect(histRes.body.data.history).toHaveLength(1);
    expect(histRes.body.data.history[0].version).toBe(1);

    // Historical finalized report remains completely unchanged!
    const persistedFinal = await LaboratoryResult.findOne({ labRequestItemId: itemDoc._id }).lean();
    expect(persistedFinal.interpretation).toBe(structured.formattedText);
    expect(persistedFinal.interpretation).not.toContain('Updated v2');

    // A4 PDF generates cleanly
    const pdfRes = await request(app)
      .get(`/api/v1/lab/requests/${reqDoc._id}/report-pdf`)
      .set('Authorization', `Bearer ${lab.token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.body.slice(0, 4).toString()).toBe('%PDF');
  });
});
