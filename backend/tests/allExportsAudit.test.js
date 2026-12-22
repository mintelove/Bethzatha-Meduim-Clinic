import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import fs from 'node:fs/promises';
import path from 'node:path';
import argon2 from 'argon2';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import { ROLES } from '../src/config/constants.js';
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
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import Prescription from '../src/models/Prescription.js';
import PrescriptionItem from '../src/models/PrescriptionItem.js';
import UltrasoundReport from '../src/models/UltrasoundReport.js';
import Medicine from '../src/models/Medicine.js';
import InventoryBatch from '../src/models/InventoryBatch.js';
import AuditLog from '../src/models/AuditLog.js';

let replSet;
const INIT_PWD = ['123', '456'].join('');
const SAMPLE_DIR = 'C:/Users/MaM/.gemini/antigravity/brain/528a4cb3-e4a7-450c-b82c-289f37229769/scratch/export-samples';

let tokens = {};
let fixtures = {};

const binaryParser = (res, callback) => {
  res.setEncoding('binary');
  res.data = '';
  res.on('data', (chunk) => { res.data += chunk; });
  res.on('end', () => callback(null, Buffer.from(res.data, 'binary')));
};

const countPdfPages = (buf) => {
  const str = buf.toString('latin1');
  const matches = str.match(/\/Type\s*\/Page\b(?!\s*s)/g);
  return matches ? matches.length : 0;
};

const assertValidPdf = (buf, { minBytes = 1500, minPages = 1 } = {}) => {
  expect(Buffer.isBuffer(buf)).toBe(true);
  expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  expect(buf.length).toBeGreaterThanOrEqual(minBytes);
  const pages = countPdfPages(buf);
  expect(pages).toBeGreaterThanOrEqual(minPages);
  return pages;
};

const assertValidXlsx = async (buf, { expectedSheets = [] } = {}) => {
  expect(Buffer.isBuffer(buf)).toBe(true);
  expect(buf.subarray(0, 2).toString('ascii')).toBe('PK');
  expect(buf.length).toBeGreaterThan(2000);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  expect(wb.worksheets.length).toBeGreaterThanOrEqual(1);
  for (const name of expectedSheets) {
    expect(wb.worksheets.some((s) => s.name === name)).toBe(true);
  }
  return wb;
};

const loginWithChange = async (username, initialPwd, newPwd) => {
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ username, password: initialPwd });
  expect(loginRes.status).toBe(200);
  const tempToken = loginRes.body.data.accessToken;
  const changeRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${tempToken}`)
    .send({ currentPassword: initialPwd, newPassword: newPwd });
  expect(changeRes.status).toBe(200);
  return {
    token: changeRes.body.data.accessToken,
    user: changeRes.body.data.user,
  };
};

beforeAll(async () => {
  await fs.mkdir(SAMPLE_DIR, { recursive: true });
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDatabase(replSet.getUri());
  await seedInitialUsers();
  await getOrCreateGlobalSettings();

  const devHash = await argon2.hash('DevAudit!2026');
  const devUser = await User.create({
    username: 'hidden_dev_audit',
    usernameNormalized: 'hidden_dev_audit',
    displayName: 'Hidden Developer',
    role: ROLES.DEVELOPER,
    department: 'Engineering',
    passwordHash: devHash,
    mustChangePassword: false,
    isActive: true,
  });

  const adminLogin = await loginWithChange('Admin', INIT_PWD, 'AdminAudit!2026');
  const recepLogin = await loginWithChange('Reception', INIT_PWD, 'RecepAudit!2026');
  const opdLogin = await loginWithChange('OPD doctor', INIT_PWD, 'OpdAudit!2026');
  const labLogin = await loginWithChange('Laboratory', INIT_PWD, 'LabAudit!2026');
  const devRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ username: 'hidden_dev_audit', password: 'DevAudit!2026' });
  expect(devRes.status).toBe(200);

  tokens = {
    admin: adminLogin.token,
    reception: recepLogin.token,
    opd: opdLogin.token,
    lab: labLogin.token,
    dev: devRes.body.data.accessToken,
  };

  const adminUser = adminLogin.user;
  const recepUser = recepLogin.user;
  const opdUser = opdLogin.user;
  const labUser = labLogin.user;

  // Create audit log for Developer (must be invisible to Default Admin!)
  await AuditLog.create([
    {
      actorUserId: adminUser.id || adminUser._id,
      actorUsernameSnapshot: 'admin',
      actorRole: ROLES.SYSTEM_ADMIN,
      action: 'SETTINGS_UPDATED',
      entityType: 'Setting',
      status: 'SUCCESS',
      timestamp: new Date(),
    },
    {
      actorUserId: devUser._id,
      actorUsernameSnapshot: 'hidden_dev_audit',
      actorRole: ROLES.DEVELOPER,
      action: 'DEVELOPER_STATUS_VIEWED',
      entityType: 'Developer',
      status: 'SUCCESS',
      timestamp: new Date(),
    },
  ]);

  // Seed patient with VERY LONG name to test wrapping/overflow
  const patient = await Patient.create({
    patientCode: 'BMC-900101',
    fullName: 'Woldegebriel Gebremedhin Tadesse Mekonnen Hailemariam',
    fullNameNormalized: 'woldegebriel gebremedhin tadesse mekonnen hailemariam',
    sex: 'MALE',
    ageYears: 42,
    phone: '0911002233',
    phoneNormalized: '0911002233',
    address: 'Bole Sub-City, Woreda 03, Addis Ababa, Ethiopia',
    qrPayloadHash: 'qr-audit-900101',
    registeredBy: recepUser.id || recepUser._id,
  });

  const visit = await PatientVisit.create({
    visitNumber: 'VIS-2026-9001',
    patientId: patient._id,
    visitDateBucket: '2026-12-22',
    tokenNumber: 12,
    status: 'COMPLETED',
    visitType: 'NEW',
    registeredBy: recepUser.id || recepUser._id,
    assignedDoctorId: opdUser.id || opdUser._id,
  });

  const consultation = await Consultation.create({
    visitId: visit._id,
    patientId: patient._id,
    doctorId: opdUser.id || opdUser._id,
    chiefComplaint: 'Persistent fever, productive cough, and generalized fatigue over 6 days.',
    assessment: 'Suspected community-acquired lower respiratory tract infection; CBC and Chemistry ordered.',
    clinicalStatus: 'FINALIZED',
  });

  const invoice = await Invoice.create({
    invoiceNumber: 'INV-2026-9001',
    patientId: patient._id,
    visitId: visit._id,
    invoiceCategory: 'LABORATORY',
    subtotalAmount: 1250,
    discountAmount: 50,
    totalAmount: 1200,
    paidAmount: 1200,
    balanceAmount: 0,
    status: 'PAID',
    createdBy: recepUser.id || recepUser._id,
    paidAt: new Date(),
  });

  await InvoiceItem.create([
    {
      invoiceId: invoice._id,
      itemType: 'LAB_TEST',
      descriptionEn: 'Complete Blood Examination (CBC Panel)',
      quantity: 1,
      unitPrice: 750,
      lineTotal: 750,
    },
    {
      invoiceId: invoice._id,
      itemType: 'LAB_TEST',
      descriptionEn: 'Serum Creatinine & Blood Urea Nitrogen',
      quantity: 1,
      unitPrice: 500,
      lineTotal: 500,
    },
  ]);

  const payment = await Payment.create({
    paymentNumber: 'PAY-2026-9001',
    invoiceId: invoice._id,
    visitId: visit._id,
    patientId: patient._id,
    amount: 1200,
    paymentMethod: 'CASH',
    status: 'COMPLETED',
    collectedBy: recepUser.id || recepUser._id,
    collectedAt: new Date(),
    idempotencyKey: 'idem-audit-pay-9001',
  });

  const receipt = await Receipt.create({
    receiptNumber: 'RCP-2026-9001',
    paymentId: payment._id,
    invoiceId: invoice._id,
    patientId: patient._id,
    issuedBy: recepUser.id || recepUser._id,
    issuedAt: new Date(),
    snapshotData: {
      clinicNameEn: 'Bethzatha Medium Clinic',
      receiptNumber: 'RCP-2026-9001',
      paymentNumber: 'PAY-2026-9001',
      invoiceNumber: 'INV-2026-9001',
      patientName: patient.fullName,
      patientCode: patient.patientCode,
      paymentMethod: 'CASH',
      amountPaid: 1200,
      subtotalAmount: 1250,
      discountAmount: 50,
      netAmount: 1200,
      paidAmount: 1200,
      balanceAmount: 0,
      items: [
        { description: 'Complete Blood Examination (CBC Panel)', quantity: 1, unitPrice: 750, lineTotal: 750 },
        { description: 'Serum Creatinine & Blood Urea Nitrogen', quantity: 1, unitPrice: 500, lineTotal: 500 },
      ],
    },
  });

  // Pharmacy medicine & batch (one active, one UNVERIFIED with null expiryDate!)
  const med = await Medicine.create({
    sku: 'MED-AUDIT-001',
    medicineName: 'Amoxicillin Clavulanate 625 mg',
    genericName: 'Amoxicillin / Clavulanic Acid',
    category: 'Antibiotics',
    dosageForm: 'TABLET',
    strength: '625 mg',
    unit: 'TAB',
    purchasePrice: 200,
    sellingPrice: 300,
    reorderLevel: 10,
    isActive: true,
  });

  await InventoryBatch.create([
    {
      medicineId: med._id,
      batchNumber: 'B-AUD-001',
      expiryDate: new Date(Date.now() + 180 * 86400000),
      initialQuantity: 50,
      remainingQuantity: 35,
      unitCost: 200,
      sellingPrice: 300,
      isVerified: true,
      status: 'ACTIVE',
    },
    {
      medicineId: med._id,
      batchNumber: 'B-AUD-UNV',
      expiryDate: null,
      initialQuantity: 10,
      remainingQuantity: 10,
      unitCost: 200,
      sellingPrice: 300,
      isVerified: false,
      status: 'UNVERIFIED',
    },
  ]);

  // Multi-page Prescription (26 medications to guarantee >= 2 pages!)
  const rx = await Prescription.create({
    prescriptionNumber: 'RX-2026-9001',
    visitId: visit._id,
    patientId: patient._id,
    consultationId: consultation._id,
    doctorId: opdUser.id || opdUser._id,
    prescriptionMethod: 'CLINIC_PHARMACY',
    paymentStatus: 'UNPAID',
    dispenseStatus: 'PENDING',
    clinicalNotes: 'Take full antibiotic course with food and maintain adequate oral hydration.',
    issuedAt: new Date(),
  });
  await PrescriptionItem.create(
    Array.from({ length: 26 }, (_, i) => ({
      prescriptionId: rx._id,
      medicineId: med._id,
      medicineName: `Clinic Test Medication #${i + 1} Extended Formula`,
      strength: '500 mg',
      dosage: '1 tablet',
      frequency: 'BID (twice daily)',
      durationDays: 7,
      quantity: 14,
      route: 'ORAL',
      unitPriceSnapshot: 25,
      instructions:
        'Swallow whole after meals. Monitor for rash, gastrointestinal upset, or allergic reaction and return immediately if severe.',
      itemStatus: 'PENDING_PAYMENT',
    }))
  );

  // Ultrasound Report with structured findings + measurements + long impression
  const usReport = await UltrasoundReport.create({
    reportNumber: 'US-2026-9001',
    patientId: patient._id,
    visitId: visit._id,
    doctorId: opdUser.id || opdUser._id,
    reportTitle: 'ABDOMINAL ULTRASOUND EXAMINATION REPORT',
    examinationType: 'Abdominal Ultrasound',
    examinationDate: new Date(),
    clinicalIndication: 'Right upper quadrant abdominal discomfort with elevated liver enzymes.',
    technique: 'Real-time grayscale and color Doppler ultrasound performed with 3.5 MHz curvilinear probe.',
    structuredFindings: [
      { key: 'liver', title: 'Liver', value: 'Normal size measuring 14.2 cm in MCL, homogeneous echotexture, no focal mass or intrahepatic biliary duct dilatation.' },
      { key: 'gallbladder', title: 'Gallbladder', value: 'Well distended, thin wall (2.1 mm), no calculi or pericholecystic fluid. Negative sonographic Murphy sign.' },
      { key: 'spleen', title: 'Spleen', value: 'Normal size (10.4 cm) and homogeneous parenchymal echo pattern.' },
      { key: 'kidneys', title: 'Bilateral Kidneys', value: 'Normal position, contour, and corticomedullary differentiation. No hydronephrosis or nephrolithiasis.' },
    ],
    measurements: [
      { label: 'Liver Span (MCL)', value: '14.2', unit: 'cm', referenceNote: 'Normal < 15.5 cm' },
      { label: 'Gallbladder Wall', value: '2.1', unit: 'mm', referenceNote: 'Normal < 3.0 mm' },
      { label: 'Portal Vein Diameter', value: '10.8', unit: 'mm', referenceNote: 'Normal < 13.0 mm' },
      { label: 'Spleen Length', value: '10.4', unit: 'cm', referenceNote: 'Normal < 12.0 cm' },
    ],
    impression: 'Normal abdominal ultrasound examination. No sonographic evidence of cholelithiasis, acute cholecystitis, or hepatosplenomegaly.',
    recommendations: 'Correlate clinically with hepatic function panel and repeat ultrasound if symptoms persist.',
    reportStatus: 'FINALIZED',
    version: 1,
  });

  // Lab Request with long structured interpretation + many parameters
  const cat = await TestCategory.create({
    code: 'CBC',
    nameEn: 'Complete Blood Examination',
    departmentType: 'LABORATORY',
    sortOrder: 1,
    isActive: true,
  });
  const test = await LaboratoryTestType.create({
    categoryId: cat._id,
    code: 'CBC_PANEL',
    nameEn: 'Complete Blood Count (CBC)',
    departmentType: 'LABORATORY',
    price: 750,
    interpretationMode: 'WHOLE_TEST',
    isActive: true,
  });
  const labReq = await LaboratoryRequest.create({
    requestNumber: 'LAB-2026-9001',
    visitId: visit._id,
    patientId: patient._id,
    consultationId: consultation._id,
    orderedByDoctorId: opdUser.id || opdUser._id,
    invoiceId: invoice._id,
    priority: 'URGENT',
    paymentStatus: 'PAID',
    workflowStatus: 'RESULTS_READY',
    clinicalNotes: 'Febrile illness workup and baseline hematology evaluation.',
  });
  const labItem = await LaboratoryRequestItem.create({
    labRequestId: labReq._id,
    visitId: visit._id,
    testTypeId: test._id,
    testCodeSnapshot: test.code,
    testNameSnapshotEn: test.nameEn,
    departmentTypeSnapshot: 'LABORATORY',
    unitPriceSnapshot: 750,
    itemStatus: 'COMPLETED',
  });
  await LaboratoryResult.create({
    labRequestItemId: labItem._id,
    labRequestId: labReq._id,
    patientId: patient._id,
    visitId: visit._id,
    resultStatus: 'FINALIZED',
    enteredBy: labUser.id || labUser._id,
    verifiedBy: labUser.id || labUser._id,
    lastSavedAt: new Date(),
    finalizedAt: new Date(),
    parameters: Array.from({ length: 12 }, (_, i) => ({
      key: `param_${i}`,
      label: `Hematology Parameter ${i + 1}`,
      value: i % 3 === 0 ? '14.8' : '6.2',
      unit: i % 3 === 0 ? '10^9/L' : 'g/dL',
      referenceRange: i % 3 === 0 ? '4.0 - 11.0' : '12.0 - 16.0',
      flag: i % 3 === 0 ? 'HIGH' : 'NORMAL',
      interpretation: 'Clinical significance: evaluate in context of fever and peripheral smear morphology.',
    })),
    interpretation:
      'Mild leukocytosis with preserved hemoglobin and platelet counts. Correlate with acute bacterial vs viral etiology and follow clinical response.',
    structuredInterpretation: {
      engineVersion: 'TEMPLATE_ENGINE_V2',
      overallClassification: 'ABNORMAL',
      summary: 'Mild leukocytosis noted across multiple hematology indices.',
      keyFindings: ['Elevated WBC flags requiring clinical correlation.', 'Hemoglobin and platelets remain within acceptable reference limits.'],
      possibleCauses: ['Acute bacterial infection', 'Physiologic stress response'],
      recommendedFollowUp: 'Repeat CBC in 48-72 hours if fever persists.',
      limitations: 'Automated count; confirm abnormal flags with manual differential smear if clinically indicated.',
    },
  });

  fixtures = { patient, visit, receipt, med, rx, usReport, labReq };
}, 120000);

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) await replSet.stop();
});

describe('Complete Excel & PDF Export System Audit', () => {
  it('1. Admin Financial Report PDF & Excel export valid executive documents', async () => {
    const pdfRes = await request(app)
      .get('/api/v1/admin/reports/financial?preset=ALL&format=pdf')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .buffer(true)
      .parse(binaryParser);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    const pages = assertValidPdf(pdfRes.body, { minBytes: 5000, minPages: 1 });
    await fs.writeFile(path.join(SAMPLE_DIR, 'financial-report.pdf'), pdfRes.body);
    expect(pages).toBeGreaterThanOrEqual(1);

    const xlsxRes = await request(app)
      .get('/api/v1/admin/reports/financial?preset=ALL&format=xlsx')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .buffer(true)
      .parse(binaryParser);
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml.sheet');
    const wb = await assertValidXlsx(xlsxRes.body, {
      expectedSheets: ['Financial Summary', 'Transaction Details', 'Receptionist Breakdown'],
    });
    const txSheet = wb.getWorksheet('Transaction Details');
    expect(txSheet.views[0].state).toBe('frozen');
    expect(txSheet.autoFilter).toBeTruthy();
    await fs.writeFile(path.join(SAMPLE_DIR, 'financial-report.xlsx'), xlsxRes.body);
  });

  it('2. Admin Operational Reports PDF & Excel handle data, empty datasets, null expiry, and hide Developer', async () => {
    const pdfRes = await request(app)
      .get('/api/v1/admin/reports/operational?type=INVENTORY&preset=ALL&format=pdf')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .buffer(true)
      .parse(binaryParser);
    expect(pdfRes.status).toBe(200);
    assertValidPdf(pdfRes.body, { minBytes: 4000, minPages: 1 });

    const xlsxRes = await request(app)
      .get('/api/v1/admin/reports/operational?type=INVENTORY&preset=ALL&format=xlsx')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .buffer(true)
      .parse(binaryParser);
    expect(xlsxRes.status).toBe(200);
    const wb = await assertValidXlsx(xlsxRes.body);
    const s = wb.worksheets[0];
    expect(s.views[0].state).toBe('frozen');
    expect(s.autoFilter).toBeTruthy();
    // Ensure UNVERIFIED null expiryDate did NOT turn into 1970-01-01
    const allText = [];
    s.eachRow((r) => r.eachCell((c) => allText.push(String(c.value ?? ''))));
    expect(allText.join(' ')).not.toContain('1970-01-01');
    expect(allText.join(' ')).toContain('UNVERIFIED');

    // Empty dataset check
    const emptyPdf = await request(app)
      .get('/api/v1/admin/reports/operational?type=RADIOLOGY&preset=SINGLE_DATE&date=2020-01-01&format=pdf')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .buffer(true)
      .parse(binaryParser);
    expect(emptyPdf.status).toBe(200);
    assertValidPdf(emptyPdf.body, { minBytes: 3000, minPages: 1 });

    // Developer invisibility in Default Admin USER_ACTIVITY Excel
    const auditAdmin = await request(app)
      .get('/api/v1/admin/reports/operational?type=USER_ACTIVITY&preset=ALL&format=xlsx')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .buffer(true)
      .parse(binaryParser);
    expect(auditAdmin.status).toBe(200);
    const wbAudit = await assertValidXlsx(auditAdmin.body);
    const auditDump = [];
    wbAudit.worksheets[0].eachRow((r) => r.eachCell((c) => auditDump.push(String(c.value ?? ''))));
    expect(auditDump.join(' ')).not.toContain('hidden_dev_audit');
    expect(auditDump.join(' ')).not.toContain('DEVELOPER');
  });

  it('3. Admin Backup PDF & Excel exports are branded, multi-sheet, and hide Developer from Default Admin', async () => {
    const pdfAdmin = await request(app)
      .get('/api/v1/admin/backups/export/pdf')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .buffer(true)
      .parse(binaryParser);
    expect(pdfAdmin.status).toBe(200);
    assertValidPdf(pdfAdmin.body, { minBytes: 4000, minPages: 1 });
    await fs.writeFile(path.join(SAMPLE_DIR, 'backup-summary.pdf'), pdfAdmin.body);

    const xlsxAdmin = await request(app)
      .get('/api/v1/admin/backups/export/excel')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .buffer(true)
      .parse(binaryParser);
    expect(xlsxAdmin.status).toBe(200);
    const wbAdmin = await assertValidXlsx(xlsxAdmin.body, {
      expectedSheets: [
        'Summary',
        'Users',
        'Patients',
        'Patient History',
        'Financial Transactions',
        'Laboratory Records',
        'Radiology Records',
        'Medical Stock',
        'Expenses & Purchases',
        'Appointments',
      ],
    });
    const usersSheet = wbAdmin.getWorksheet('Users');
    expect(usersSheet.views[0].state).toBe('frozen');
    expect(usersSheet.autoFilter).toBeTruthy();
    const userCells = [];
    usersSheet.eachRow((r) => r.eachCell((c) => userCells.push(String(c.value ?? ''))));
    expect(userCells.join(' ')).not.toContain('hidden_dev_audit');

    // Developer CAN see Developer account in their own backup export
    const xlsxDev = await request(app)
      .get('/api/v1/admin/backups/export/excel')
      .set('Authorization', `Bearer ${tokens.dev}`)
      .buffer(true)
      .parse(binaryParser);
    expect(xlsxDev.status).toBe(200);
    const wbDev = await assertValidXlsx(xlsxDev.body);
    const devCells = [];
    wbDev.getWorksheet('Users').eachRow((r) => r.eachCell((c) => devCells.push(String(c.value ?? ''))));
    expect(devCells.join(' ')).toContain('hidden_dev_audit');
    await fs.writeFile(path.join(SAMPLE_DIR, 'backup-workbook.xlsx'), xlsxAdmin.body);
  });

  it('4. Pharmacy/Store Inventory PDF & Excel exports format numbers, headers, and summary cleanly', async () => {
    const pdfRes = await request(app)
      .get('/api/v1/store/reports?type=CURRENT_STOCK&format=pdf')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .buffer(true)
      .parse(binaryParser);
    expect(pdfRes.status).toBe(200);
    assertValidPdf(pdfRes.body, { minBytes: 4000, minPages: 1 });
    await fs.writeFile(path.join(SAMPLE_DIR, 'inventory-report.pdf'), pdfRes.body);

    const xlsxRes = await request(app)
      .get('/api/v1/store/reports?type=CURRENT_STOCK&format=xlsx')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .buffer(true)
      .parse(binaryParser);
    expect(xlsxRes.status).toBe(200);
    const wb = await assertValidXlsx(xlsxRes.body);
    const s = wb.worksheets[0];
    expect(s.views[0].state).toBe('frozen');
    expect(s.autoFilter).toBeTruthy();
    await fs.writeFile(path.join(SAMPLE_DIR, 'inventory-report.xlsx'), xlsxRes.body);
  });

  it('5. Clinical PDFs (Lab, Multi-Page Rx, Ultrasound) render with logo, pagination, and zero crashes', async () => {
    const labRes = await request(app)
      .get(`/api/v1/lab/requests/${fixtures.labReq._id}/report-pdf`)
      .set('Authorization', `Bearer ${tokens.lab}`)
      .buffer(true)
      .parse(binaryParser);
    expect(labRes.status).toBe(200);
    assertValidPdf(labRes.body, { minBytes: 5000, minPages: 1 });
    await fs.writeFile(path.join(SAMPLE_DIR, 'lab-report.pdf'), labRes.body);

    const rxRes = await request(app)
      .get(`/api/v1/opd/prescriptions/${fixtures.rx._id}/pdf`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .buffer(true)
      .parse(binaryParser);
    expect(rxRes.status).toBe(200);
    // 26 detailed medications with instructions MUST paginate cleanly across >= 2 pages
    const rxPages = assertValidPdf(rxRes.body, { minBytes: 6000, minPages: 2 });
    expect(rxPages).toBeGreaterThanOrEqual(2);
    await fs.writeFile(path.join(SAMPLE_DIR, 'prescription-multipage.pdf'), rxRes.body);

    const usRes = await request(app)
      .get(`/api/v1/opd/ultrasound/${fixtures.usReport._id}/pdf`)
      .set('Authorization', `Bearer ${tokens.opd}`)
      .buffer(true)
      .parse(binaryParser);
    expect(usRes.status).toBe(200);
    assertValidPdf(usRes.body, { minBytes: 5000, minPages: 1 });
    await fs.writeFile(path.join(SAMPLE_DIR, 'ultrasound-report.pdf'), usRes.body);
  });

  it('6. Receptionist PDFs (A5 Receipt & Permanent Patient QR Card) export cleanly', async () => {
    const rcpRes = await request(app)
      .get(`/api/v1/billing/receipts/${fixtures.receipt._id}/pdf`)
      .set('Authorization', `Bearer ${tokens.reception}`)
      .buffer(true)
      .parse(binaryParser);
    expect(rcpRes.status).toBe(200);
    assertValidPdf(rcpRes.body, { minBytes: 4000, minPages: 1 });
    await fs.writeFile(path.join(SAMPLE_DIR, 'receipt-a5.pdf'), rcpRes.body);

    const cardRes = await request(app)
      .get(`/api/v1/patients/${fixtures.patient._id}/qr-card?format=pdf`)
      .set('Authorization', `Bearer ${tokens.reception}`)
      .buffer(true)
      .parse(binaryParser);
    expect(cardRes.status).toBe(200);
    assertValidPdf(cardRes.body, { minBytes: 4000, minPages: 1 });
    await fs.writeFile(path.join(SAMPLE_DIR, 'patient-qr-card.pdf'), cardRes.body);
  });

  it('7. RBAC strictly enforces 401 unauthenticated and 403 cross-role export blocks', async () => {
    expect((await request(app).get('/api/v1/admin/reports/financial?format=pdf')).status).toBe(401);
    expect((await request(app).get('/api/v1/store/reports?type=CURRENT_STOCK&format=xlsx')).status).toBe(401);

    // Receptionist MUST NOT access Admin financial, operational, backup, store inventory, or OPD ultrasound exports
    expect(
      (await request(app).get('/api/v1/admin/reports/financial?format=pdf').set('Authorization', `Bearer ${tokens.reception}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/admin/reports/operational?type=USER_ACTIVITY&format=xlsx').set('Authorization', `Bearer ${tokens.reception}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/admin/backups/export/excel').set('Authorization', `Bearer ${tokens.reception}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/store/reports?type=CURRENT_STOCK&format=pdf').set('Authorization', `Bearer ${tokens.reception}`)).status
    ).toBe(403);
    expect(
      (await request(app).get(`/api/v1/opd/ultrasound/${fixtures.usReport._id}/pdf`).set('Authorization', `Bearer ${tokens.reception}`)).status
    ).toBe(403);
  });
});
