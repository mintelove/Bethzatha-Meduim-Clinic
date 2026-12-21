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
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import Notification from '../src/models/Notification.js';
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
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    LaboratoryResult.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    Notification.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultLabCatalog();
});

describe('Betezata Clinic Package-Aware Investigation Catalog, Pricing, RBAC & Immutability', () => {
  it('seeds CBC, Urine Analysis, Parasitology, and Bacteriology as complete packages with locked sub-components and exact exceptions', async () => {
    const syncSecond = await syncBetezataLabCatalog();
    expect(syncSecond).toEqual({
      createdCategories: 0,
      updatedCategories: 0,
      createdTests: 0,
      updatedTests: 0,
      migratedCbeToCbc: false,
      deactivatedLegacyCategories: 0,
      deactivatedLegacyTests: 0,
    });

    const categories = await TestCategory.find({ isActive: true }).lean();
    const labCategories = categories.filter((c) => c.departmentType === 'LABORATORY');
    expect(labCategories).toHaveLength(8);
    expect(labCategories.map((c) => c.code).sort()).toEqual([
      'BACT',
      'CBC',
      'CHEM',
      'HORM',
      'MICROSCOPY',
      'SEROLOGY',
      'STOOL_EXAM',
      'URINE',
    ]);

    const cbcCat = labCategories.find((c) => c.code === 'CBC');
    expect(cbcCat.nameEn).toBe('CBC (Complete Blood Count)');
    const stoolCat = labCategories.find((c) => c.code === 'STOOL_EXAM');
    expect(stoolCat.nameEn).toBe('Parasitology');

    const tests = await LaboratoryTestType.find({ isActive: true })
      .populate('categoryId', 'code departmentType')
      .lean();
    const byCode = Object.fromEntries(tests.map((t) => [t.code, t]));

    // 4 complete packages at 300 ETB each
    for (const pkgCode of ['CBC', 'URINE-PKG', 'PARA-PKG', 'BACT-PKG']) {
      expect(byCode[pkgCode]).toBeTruthy();
      expect(byCode[pkgCode].isPackage).toBe(true);
      expect(byCode[pkgCode].individuallySelectable).toBe(true);
      expect(byCode[pkgCode].price).toBe(300);
      expect(byCode[pkgCode].includedComponents.length).toBeGreaterThanOrEqual(3);
      expect(byCode[pkgCode].parameterTemplates.length).toBeGreaterThanOrEqual(3);
    }

    // CBC package includes all 6 components and all 9 structured lab parameters
    expect(byCode.CBC.includedComponents).toEqual([
      'Total WBC',
      'Differential Count (L, E, M, B)',
      'Hemoglobin',
      'Hematocrit',
      'ESR',
      'Platelet Count',
    ]);
    expect(byCode.CBC.parameterTemplates).toHaveLength(9);

    // CBC internal components are non-selectable and priced at 0
    for (const compCode of ['CBE-WBC', 'CBE-DIFF', 'CBE-HGB', 'CBE-HCT', 'ESR', 'CBE-PLT']) {
      expect(byCode[compCode].individuallySelectable).toBe(false);
      expect(byCode[compCode].isPackage).toBe(false);
      expect(String(byCode[compCode].parentPackageId)).toBe(String(byCode.CBC._id));
      expect(byCode[compCode].price).toBe(0);
    }

    // CBC exceptions remain individually selectable with exact prices
    expect(byCode['CBE-MORPH'].individuallySelectable).toBe(true);
    expect(byCode['CBE-MORPH'].isPackage).toBe(false);
    expect(byCode['CBE-MORPH'].price).toBe(300);

    expect(byCode['CBE-BF'].individuallySelectable).toBe(true);
    expect(byCode['CBE-BF'].isPackage).toBe(false);
    expect(byCode['CBE-BF'].price).toBe(500);

    // Urine Analysis, Parasitology, and Bacteriology components are locked inside their packages
    expect(byCode['URN-COLOR'].individuallySelectable).toBe(false);
    expect(String(byCode['URN-COLOR'].parentPackageId)).toBe(String(byCode['URINE-PKG']._id));
    expect(byCode['STL-CONS'].individuallySelectable).toBe(false);
    expect(String(byCode['STL-CONS'].parentPackageId)).toBe(String(byCode['PARA-PKG']._id));
    expect(byCode['BAC-KOH'].individuallySelectable).toBe(false);
    expect(String(byCode['BAC-KOH'].parentPackageId)).toBe(String(byCode['BACT-PKG']._id));

    // Serology / Blood Chemistry / Hormones prices remain intact
    expect(byCode['SER-VDRL'].price).toBe(150);
    expect(byCode['SER-WIDAL'].price).toBe(200);
    expect(byCode['SER-WF'].price).toBe(100);
    expect(byCode['SER-HCG'].price).toBe(60);
    expect(byCode['CHM-CHOL'].price).toBe(350);
    expect(byCode.TSH.price).toBe(1000);
  });

  it('enforces package billing (1,700 ETB scenario), blocks individual component selection & duplicates, delivers package metadata to Reception & Lab, and preserves history', async () => {
    const adminToken = await loginAs('Admin', 'AdminPass2026');
    const receptionToken = await loginAs('Reception', 'Reception2026');
    const doctorToken = await loginAs('OPD doctor', 'DoctorPass2026');
    const labToken = await loginAs('Laboratory', 'LabPass2026');

    // Receptionist MUST get 403 on clinical catalog endpoints
    const recOpdCatalog = await request(app)
      .get('/api/v1/opd/lab-catalog')
      .set('Authorization', `Bearer ${receptionToken}`);
    expect(recOpdCatalog.status).toBe(403);

    // Reception registers patient; Doctor accepts visit
    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        fullName: 'Dawit Mekonnen',
        sex: 'MALE',
        ageYears: 34,
        phone: '0911554433',
        address: 'Yeka, Addis Ababa',
      });
    const visitId = regRes.body.data.visit._id;

    await request(app)
      .post(`/api/v1/opd/visits/${visitId}/accept`)
      .set('Authorization', `Bearer ${doctorToken}`);

    const catRes = await request(app)
      .get('/api/v1/opd/lab-catalog')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(catRes.status).toBe(200);

    const byCode = Object.fromEntries(catRes.body.data.tests.map((t) => [t.code, t]));

    // 1. Attempting to order internal package components MUST be rejected (400 COMPONENT_NOT_INDIVIDUALLY_SELECTABLE)
    for (const lockedCode of ['CBE-WBC', 'URN-COLOR', 'STL-OP', 'BAC-KOH']) {
      const blockedRes = await request(app)
        .post('/api/v1/opd/lab-requests')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({
          visitId,
          priority: 'ROUTINE',
          testTypeIds: [byCode[lockedCode]._id],
        });
      expect(blockedRes.status).toBe(400);
      expect(blockedRes.body.errorCode).toBe('COMPONENT_NOT_INDIVIDUALLY_SELECTABLE');
    }

    // 2. Duplicate package/test selection MUST be rejected (400 DUPLICATE_TEST_SELECTION)
    const dupRes = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        visitId,
        priority: 'ROUTINE',
        testTypeIds: [byCode.CBC._id, byCode.CBC._id],
      });
    expect(dupRes.status).toBe(400);
    expect(dupRes.body.errorCode).toBe('DUPLICATE_TEST_SELECTION');

    // 3. Combined 1,700 ETB scenario:
    // CBC Package (300) + Urine Analysis Package (300) + Bacteriology Package (300) + Peripheral Morphology (300) + Blood Parasite BF (500) = 1,700 ETB
    const order1 = await request(app)
      .post('/api/v1/opd/lab-requests')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        visitId,
        priority: 'URGENT',
        clinicalNotes: 'Fever workup',
        testTypeIds: [
          byCode.CBC._id,
          byCode['URINE-PKG']._id,
          byCode['BACT-PKG']._id,
          byCode['CBE-MORPH']._id,
          byCode['CBE-BF']._id,
        ],
      });
    expect(order1.status).toBe(201);
    expect(order1.body.data.invoice.totalAmount).toBe(1700);
    expect(order1.body.data.items).toHaveLength(5);

    const labReqId = order1.body.data.labRequest._id;
    const invoiceId = order1.body.data.invoice._id;

    // 4. Reception Cashier receives exact package names and 1,700 ETB itemized lines
    const invDetails = await request(app)
      .get(`/api/v1/billing/invoices/${invoiceId}`)
      .set('Authorization', `Bearer ${receptionToken}`);
    expect(invDetails.status).toBe(200);
    expect(invDetails.body.data.invoice.totalAmount).toBe(1700);
    expect(invDetails.body.data.items).toHaveLength(5);
    const invDesc = invDetails.body.data.items.map((i) => i.descriptionEn);
    expect(invDesc.some((d) => d.includes('CBC (Complete Blood Count)'))).toBe(true);
    expect(invDesc.some((d) => d.includes('Urine Analysis (Complete Package)'))).toBe(true);
    expect(invDesc.some((d) => d.includes('Bacteriology (Complete Package)'))).toBe(true);
    expect(invDesc).toContain('Peripheral Morphology');
    expect(invDesc).toContain('Blood Parasite (BF)');

    // Reception confirms payment of 1,700 ETB
    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'pay-pkg-1700-001')
      .send({ invoiceId, amount: 1700, paymentMethod: 'CASH' });
    expect(payRes.status).toBe(201);

    // 5. Laboratory collects sample and sees complete package structure + included components + parameters
    await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ sampleType: 'BLOOD' });

    await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/start-testing`)
      .set('Authorization', `Bearer ${labToken}`);

    const labDetail = await request(app)
      .get(`/api/v1/lab/requests/${labReqId}`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(labDetail.status).toBe(200);

    const labCbc = labDetail.body.data.items.find((i) => i.testCodeSnapshot === 'CBC');
    expect(labCbc.isPackageSnapshot).toBe(true);
    expect(labCbc.includedComponentsSnapshot).toContain('Total WBC');
    expect(labCbc.includedComponentsSnapshot).toContain('Platelet Count');
    expect(labCbc.testTypeId.parameterTemplates).toHaveLength(9);

    // 6. Admin dynamically edits CBC package price (300 -> 450) & unlocks an internal component via Admin Catalog
    const updateCbc = await request(app)
      .patch(`/api/v1/lab/catalog/tests/${byCode.CBC._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        price: 450,
        includedComponents: [
          'Total WBC',
          'Differential Count (L, E, M, B)',
          'Hemoglobin',
          'Hematocrit',
          'ESR',
          'Platelet Count',
          'Reticulocyte Count',
        ],
      });
    expect(updateCbc.status).toBe(200);
    expect(updateCbc.body.data.test.price).toBe(450);

    // Historical invoice & request item snapshot MUST still be 1,700 & 300!
    const histInvoice = await Invoice.findById(invoiceId).lean();
    const histCbcItem = await LaboratoryRequestItem.findById(labCbc._id).lean();
    expect(histInvoice.totalAmount).toBe(1700);
    expect(histCbcItem.unitPriceSnapshot).toBe(300);
    expect(histCbcItem.includedComponentsSnapshot).toHaveLength(6);

    // OPD catalog immediately reflects Admin's updated CBC package price & custom component
    const updatedOpdCat = await request(app)
      .get('/api/v1/opd/lab-catalog')
      .set('Authorization', `Bearer ${doctorToken}`);
    const updatedCbc = updatedOpdCat.body.data.tests.find((t) => t.code === 'CBC');
    expect(updatedCbc.price).toBe(450);
    expect(updatedCbc.resolvedIncludedComponents).toContain('Reticulocyte Count');

    // Also test legacy CBE -> CBC in-place migration when running sync on legacy category
    const cbcCatDoc = await TestCategory.findOne({ code: 'CBC' });
    cbcCatDoc.code = 'CBE';
    cbcCatDoc.nameEn = 'CBE (Complete Blood Examination)';
    await cbcCatDoc.save();

    const migrated = await syncBetezataLabCatalog();
    expect(migrated.migratedCbeToCbc).toBe(true);
    const restoredCbc = await TestCategory.findById(cbcCatDoc._id).lean();
    expect(restoredCbc.code).toBe('CBC');
    expect(restoredCbc.nameEn).toBe('CBC (Complete Blood Count)');
  });
});
