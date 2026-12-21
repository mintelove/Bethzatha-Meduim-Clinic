import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequest from '../src/models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';
import LaboratoryResult from '../src/models/LaboratoryResult.js';
import MedicineCategory from '../src/models/MedicineCategory.js';
import Medicine from '../src/models/Medicine.js';
import Supplier from '../src/models/Supplier.js';
import Purchase from '../src/models/Purchase.js';
import InventoryBatch from '../src/models/InventoryBatch.js';
import StockTransaction from '../src/models/StockTransaction.js';
import Prescription from '../src/models/Prescription.js';
import PrescriptionItem from '../src/models/PrescriptionItem.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import Refund from '../src/models/Refund.js';
import Notification from '../src/models/Notification.js';
import AuditLog from '../src/models/AuditLog.js';
import BackupRecord from '../src/models/BackupRecord.js';
import Counter from '../src/models/Counter.js';

let replSet;
let tempBackupDir;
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

const binaryParser = (res, cb) => {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

beforeAll(async () => {
  tempBackupDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bmc-phase9-bkp-'));
  process.env.BACKUP_DIR = tempBackupDir;
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDatabase(replSet.getUri());
}, 120000);

afterAll(async () => {
  delete process.env.BACKUP_DIR;
  await disconnectDatabase();
  if (replSet) await replSet.stop();
  if (tempBackupDir) await fs.rm(tempBackupDir, { recursive: true, force: true }).catch(() => {});
}, 60000);

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Patient.deleteMany({}),
    PatientVisit.deleteMany({}),
    Consultation.deleteMany({}),
    VitalSign.deleteMany({}),
    TestCategory.deleteMany({}),
    LaboratoryTestType.deleteMany({}),
    LaboratoryRequest.deleteMany({}),
    LaboratoryRequestItem.deleteMany({}),
    LaboratoryResult.deleteMany({}),
    MedicineCategory.deleteMany({}),
    Medicine.deleteMany({}),
    Supplier.deleteMany({}),
    Purchase.deleteMany({}),
    InventoryBatch.deleteMany({}),
    StockTransaction.deleteMany({}),
    Prescription.deleteMany({}),
    PrescriptionItem.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    Refund.deleteMany({}),
    Notification.deleteMany({}),
    AuditLog.deleteMany({}),
    BackupRecord.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultLabCatalog();
  await seedDefaultStoreCategories();
});

describe('Phase 9 Complete E2E Clinic Journey, Security Audit, Backup Restoration & All Print PDFs', () => {
  it('completes the full 17-stage patient workflow, enforces medical & security guards, verifies backup restoration, and generates all 6 PDF reports', async () => {
    const admin = await loginAs('Admin', 'AdminPass2026');
    const reception = await loginAs('Reception', 'Reception2026');
    const doctor = await loginAs('OPD doctor', 'DoctorPass2026');
    const lab = await loginAs('Laboratory', 'LabPass2026');

    // SECURITY AUDIT 1: Initial password can no longer be used after change
    const oldPwdLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'Admin', password: INIT_PWD });
    expect(oldPwdLogin.status).toBe(401);

    // SECURITY AUDIT 2: Helmet headers & CORS enforcement
    const healthRes = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://evil-untrusted-origin.example');
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers['access-control-allow-origin']).toBeUndefined();

    // SECURITY AUDIT 3: NoSQL operator injection sanitized + Unsafe script logo URL blocked
    const nosqlLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: { $ne: '' }, password: INIT_PWD });
    expect([400, 401]).toContain(nosqlLogin.status);

    const xssLogo = await request(app)
      .patch('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ clinicLogoUrl: 'javascript:alert(1)' });
    expect(xssLogo.status).toBe(400);

    // Setup Clinic Stock: Azithromycin 500mg
    const med = (
      await request(app)
        .post('/api/v1/store/medicines')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({
          genericName: 'Azithromycin',
          strength: '500mg',
          dosageForm: 'TABLET',
          category: 'Antibiotics',
          unit: 'TAB',
          sellingPrice: 30,
          reorderLevel: 5,
        })
    ).body.data.medicine;
    const sup = (
      await request(app)
        .post('/api/v1/store/suppliers')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ name: 'Betezata Pharma Supplier', phone: '0911122334' })
    ).body.data.supplier;
    await request(app)
      .post('/api/v1/store/purchases')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        supplierId: sup._id,
        items: [
          {
            medicineId: med._id,
            batchNumber: 'AZM-2026-A',
            quantity: 30,
            purchaseCost: 12,
            sellingPrice: 30,
            expiryDate: new Date(Date.now() + 180 * 86400000).toISOString(),
          },
        ],
      });

    // STAGE 1: Reception registers patient -> OPD Queue
    const reg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        firstName: 'Abebech',
        lastName: 'Chala',
        sex: 'FEMALE',
        ageYears: 32,
        phone: '0911556677',
        address: 'Gulele, Addis Ababa',
      });
    expect(reg.status).toBe(201);
    const patient = reg.body.data.patient;
    const visit = reg.body.data.visit;
    const regInvoice = reg.body.data.invoice; // 300 ETB

    // Pay registration/consultation fee
    const regPay = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'p9-reg-pay')
      .send({ invoiceId: regInvoice._id, amount: regInvoice.totalAmount, paymentMethod: 'CASH' });
    expect(regPay.status).toBe(201);
    const receiptId = regPay.body.data.receipt._id;

    // STAGE 2 & 3: OPD accepts patient, records vitals & finalized consultation
    await request(app).post(`/api/v1/opd/visits/${visit._id}/accept`).set('Authorization', `Bearer ${doctor.token}`);
    await request(app)
      .post(`/api/v1/opd/visits/${visit._id}/vitals`)
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({ bloodPressureSystolic: 120, bloodPressureDiastolic: 80, temperatureC: 37.8, weightKg: 62, heightCm: 165 });

    const consultRes = await request(app)
      .post(`/api/v1/opd/visits/${visit._id}/consultation`)
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({ chiefComplaint: 'Cough and fever', assessment: 'Suspected pneumonia', clinicalStatus: 'FINALIZED' });
    expect(consultRes.status).toBe(200);

    // MEDICAL RECORD SECURITY: Reception CANNOT alter Doctor findings (403)
    const recepAlterConsult = await request(app)
      .post(`/api/v1/opd/visits/${visit._id}/consultation`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ chiefComplaint: 'Tampered by reception', clinicalStatus: 'FINALIZED' });
    expect(recepAlterConsult.status).toBe(403);

    // STAGE 4: Doctor orders CBC + Abdominal Ultrasound
    const catalog = (await request(app).get('/api/v1/lab/catalog').set('Authorization', `Bearer ${doctor.token}`)).body.data.tests;
    const cbc = catalog.find((t) => t.code === 'CBC');
    const usAbd = catalog.find((t) => t.code === 'US-ABD');

    const labOrder = (
      await request(app)
        .post('/api/v1/opd/lab-requests')
        .set('Authorization', `Bearer ${doctor.token}`)
        .send({ visitId: visit._id, testTypeIds: [cbc._id, usAbd._id], clinicalNotes: 'R/O pneumonia/effusion' })
    ).body.data;
    const labReqId = labOrder.labRequest._id;
    const labInvId = labOrder.invoice._id;

    // MEDICAL RECORD SECURITY: Laboratory CANNOT alter financial payments (403)
    const labPayTamper = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${lab.token}`)
      .set('Idempotency-Key', 'lab-tamper-pay')
      .send({ invoiceId: labInvId, amount: labOrder.invoice.totalAmount, paymentMethod: 'CASH' });
    expect(labPayTamper.status).toBe(403);

    // STAGE 5: Reception collects Lab Payment
    const labPay = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'p9-lab-pay')
      .send({ invoiceId: labInvId, amount: labOrder.invoice.totalAmount, paymentMethod: 'TELEBIRR' });
    expect(labPay.status).toBe(201);

    // STAGE 6-10: Laboratory authorization -> Sample -> Testing -> CBC & Radiology Results -> Finalize
    await request(app).post(`/api/v1/lab/requests/${labReqId}/collect-sample`).set('Authorization', `Bearer ${lab.token}`).send({ sampleType: 'BLOOD' });
    await request(app).post(`/api/v1/lab/requests/${labReqId}/start-testing`).set('Authorization', `Bearer ${lab.token}`);

    const cbcItem = labOrder.items.find((i) => i.testCodeSnapshot === 'CBC');
    const usItem = labOrder.items.find((i) => i.testCodeSnapshot === 'US-ABD');

    await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/results`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ labRequestItemId: cbcItem._id, parameters: [{ key: 'wbc', label: 'WBC', value: '14.5' }] });
    await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/results`)
      .set('Authorization', `Bearer ${lab.token}`)
      .send({ labRequestItemId: usItem._id, examinationType: 'Abdominal Ultrasound', radiologyFindings: 'No free fluid.', impression: 'Normal abdominal ultrasound.' });

    // MEDICAL RECORD SECURITY: Doctor CANNOT finalize lab report (403)
    const docFinalizeDeny = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/finalize`)
      .set('Authorization', `Bearer ${doctor.token}`);
    expect(docFinalizeDeny.status).toBe(403);

    const finalizeLab = await request(app)
      .post(`/api/v1/lab/requests/${labReqId}/finalize`)
      .set('Authorization', `Bearer ${lab.token}`);
    expect(finalizeLab.status).toBe(200);

    // STAGE 11-12: Doctor reviews lab results & creates Digital Prescription (6 tabs = 180 ETB)
    const opdResults = await request(app).get(`/api/v1/opd/visits/${visit._id}/lab-results`).set('Authorization', `Bearer ${doctor.token}`);
    expect(opdResults.body.data.requests[0].workflowStatus).toBe('RESULTS_READY');

    const rxRes = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        visitId: visit._id,
        items: [{ medicineId: med._id, medicineName: 'Azithromycin', dosage: '1 Tab', frequency: 'OD', durationDays: 6, quantity: 6 }],
      });
    expect(rxRes.status).toBe(201);
    const rxId = rxRes.body.data.prescription._id;
    const rxInvId = rxRes.body.data.invoice._id;

    // STAGE 13-17: Medicine Payment -> FEFO Dispensing -> Stock Deduction -> Visit COMPLETED
    const rxPay = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'p9-rx-pay')
      .send({ invoiceId: rxInvId, amount: rxRes.body.data.invoice.totalAmount, paymentMethod: 'CASH' });
    expect(rxPay.status).toBe(201);

    const dispRes = await request(app)
      .post(`/api/v1/store/prescriptions/${rxId}/dispense`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'p9-rx-disp')
      .send({});
    expect(dispRes.status).toBe(200);

    const finalVisit = await PatientVisit.findById(visit._id).lean();
    expect(finalVisit.status).toBe('COMPLETED');

    // Reconcile Stock Ledger & Financial Dashboard Totals
    const stockRec = await request(app).get('/api/v1/store/reconcile').set('Authorization', `Bearer ${admin.token}`);
    expect(stockRec.body.data.reconciliation.isReconciled).toBe(true);

    const expectedTotalRevenue = regInvoice.totalAmount + labOrder.invoice.totalAmount + rxRes.body.data.invoice.totalAmount;
    const t0 = Date.now();
    const adminDash = await request(app).get('/api/v1/admin/dashboard?preset=TODAY').set('Authorization', `Bearer ${admin.token}`);
    const dashMs = Date.now() - t0;
    expect(adminDash.status).toBe(200);
    expect(dashMs).toBeLessThan(2000);
    expect(adminDash.body.data.financialStats.todaysCollectedRevenue).toBe(expectedTotalRevenue);

    // ALL 6 PRINTABLE PDF OUTPUTS TESTED
    const pdfEndpoints = [
      `/api/v1/billing/receipts/${receiptId}/pdf`,
      `/api/v1/lab/requests/${labReqId}/report-pdf`,
      `/api/v1/opd/prescriptions/${rxId}/pdf`,
      `/api/v1/patients/${patient._id}/qr-card?format=pdf`,
      `/api/v1/admin/reports/financial?preset=TODAY&format=pdf`,
      `/api/v1/store/reports?type=CURRENT_STOCK&format=pdf`,
    ];
    for (const url of pdfEndpoints) {
      const token = url.includes('/admin/') || url.includes('/store/') ? admin.token : reception.token;
      const pdf = await request(app).get(url).set('Authorization', `Bearer ${token}`).buffer(true).parse(binaryParser);
      expect(pdf.status).toBe(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe('%PDF-');
    }

    // BACKUP & VERIFIED RESTORATION TEST
    const bkpCreate = await request(app)
      .post('/api/v1/admin/backups')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ notes: 'Phase 9 verified restore test' });
    expect(bkpCreate.status).toBe(201);
    const backupId = bkpCreate.body.data.backup._id;
    expect(bkpCreate.body.data.backup.totalDocuments).toBeGreaterThan(15);

    const bkpVerify = await request(app)
      .post(`/api/v1/admin/backups/${backupId}/verify-restore`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(bkpVerify.status).toBe(200);
    expect(bkpVerify.body.data.sha256Verified).toBe(true);
    expect(bkpVerify.body.data.restoredDocuments).toBe(bkpCreate.body.data.backup.totalDocuments);
  }, 90000);
});
