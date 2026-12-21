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
    AuditLog.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultLabCatalog();
  await seedDefaultStoreCategories();
});

describe('Phase 7 Admin Dashboard, Financial Integrity, Operational Reports, Settings & Audit Logs', () => {
  it('reconciles dashboard revenue against paid vs unpaid invoices, supports all date filters, PDF/Excel exports, settings & role locks', async () => {
    const adminToken = await loginAs('Admin', 'AdminPass2026');
    const receptionToken = await loginAs('Reception', 'Reception2026');
    const doctorToken = await loginAs('OPD doctor', 'DoctorPass2026');
    const labToken = await loginAs('Laboratory', 'LabPass2026');

    // Role restriction: Doctor, Lab, Reception CANNOT access Admin analytics, reports, or settings (403)
    for (const token of [receptionToken, doctorToken, labToken]) {
      const denyDash = await request(app)
        .get('/api/v1/admin/dashboard')
        .set('Authorization', `Bearer ${token}`);
      expect(denyDash.status).toBe(403);
      const denyFin = await request(app)
        .get('/api/v1/admin/reports/financial')
        .set('Authorization', `Bearer ${token}`);
      expect(denyFin.status).toBe(403);
      const denySet = await request(app)
        .patch('/api/v1/admin/settings')
        .set('Authorization', `Bearer ${token}`)
        .send({ currency: 'USD' });
      expect(denySet.status).toBe(403);
    }

    // Create medicine + supplier + stock
    const med = (
      await request(app)
        .post('/api/v1/store/medicines')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ genericName: 'Paracetamol', category: 'Analgesics & Antipyretics', sellingPrice: 15, reorderLevel: 10 })
    ).body.data.medicine;
    const sup = (
      await request(app)
        .post('/api/v1/store/suppliers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'MedSupply', phone: '0911001122' })
    ).body.data.supplier;
    await request(app)
      .post('/api/v1/store/purchases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        supplierId: sup._id,
        items: [{ medicineId: med._id, batchNumber: 'PCM-01', quantity: 50, purchaseCost: 5, sellingPrice: 15, expiryDate: new Date(Date.now() + 90 * 86400000).toISOString() }],
      });

    // Register 1 patient, accept in OPD, save consultation, order PAID Lab + UNPAID Lab + PAID Pharmacy
    const reg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ firstName: 'Selam', lastName: 'Tadesse', sex: 'FEMALE', ageYears: 30, phone: '0911334455', address: 'Bole' });
    const visitId = reg.body.data.visit._id;
    const regInvoiceId = reg.body.data.invoice._id; // 300 ETB UNPAID intentionally to test exclusion!
    expect(reg.body.data.invoice.totalAmount).toBe(300);

    await request(app).post(`/api/v1/opd/visits/${visitId}/accept`).set('Authorization', `Bearer ${doctorToken}`);
    await request(app)
      .post(`/api/v1/opd/visits/${visitId}/consultation`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ chiefComplaint: 'Fever', clinicalStatus: 'FINALIZED' });

    const cbc = (await request(app).get('/api/v1/lab/catalog').set('Authorization', `Bearer ${doctorToken}`)).body.data.tests.find((t) => t.code === 'CBC');
    const labOrder = (
      await request(app)
        .post('/api/v1/opd/lab-requests')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({ visitId, testTypeIds: [cbc._id] })
    ).body.data;
    const labInvoiceId = labOrder.invoice._id; // 300 ETB
    const labTotal = labOrder.invoice.totalAmount;
    expect(labTotal).toBe(300);

    const rxOrder = (
      await request(app)
        .post('/api/v1/opd/prescriptions')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({
          visitId,
          items: [{ medicineId: med._id, medicineName: 'Paracetamol', dosage: '1 Tab', frequency: 'TID', durationDays: 5, quantity: 10 }],
        })
    ).body.data;
    const rxInvoiceId = rxOrder.invoice._id; // 150 ETB

    // Pay Lab (300 ETB) and Pharmacy (150 ETB) = 450 ETB COLLECTED; Registration Invoice (300 ETB) remains UNPAID!
    const payLab = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'p7-pay-lab')
      .send({ invoiceId: labInvoiceId, amount: 300, paymentMethod: 'CASH' });
    expect(payLab.status).toBe(201);

    const payRx = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'p7-pay-rx')
      .send({ invoiceId: rxInvoiceId, amount: 150, paymentMethod: 'TELEBIRR' });
    expect(payRx.status).toBe(201);

    // Dispense Paid Rx
    await request(app)
      .post(`/api/v1/store/prescriptions/${rxOrder.prescription._id}/dispense`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'p7-disp-rx')
      .send({});

    // Check Admin Dashboard Reconciliation: Collected = 400 ETB, Unpaid Registration (300 ETB) MUST NOT be counted as revenue!
    const dash = await request(app)
      .get('/api/v1/admin/dashboard?preset=TODAY')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dash.status).toBe(200);
    const d = dash.body.data;
    expect(d.patientStats.totalPatients).toBe(1);
    expect(d.opdStats.totalConsultations).toBe(1);
    expect(d.labStats.totalTests).toBe(1);
    expect(d.financialStats.todaysCollectedRevenue).toBe(450);
    expect(d.financialStats.laboratoryRevenue).toBe(300);
    expect(d.financialStats.medicineRevenue).toBe(150);
    expect(d.financialStats.outstandingInvoicesCount).toBe(1);
    expect(d.financialStats.outstandingInvoicesBalance).toBe(300);
    expect(d.charts.dailyRevenue.length).toBe(14);
    expect(d.charts.weeklyRevenue.length).toBe(8);
    expect(d.charts.monthlyRevenue.length).toBe(12);
    expect(d.charts.revenueByCategory.length).toBe(5);

    // Verify all 8 date presets work cleanly
    for (const preset of ['TODAY', 'YESTERDAY', 'THIS_WEEK', 'LAST_WEEK', 'THIS_MONTH', 'LAST_MONTH', 'SINGLE_DATE', 'CUSTOM_RANGE']) {
      const r = await request(app)
        .get(`/api/v1/admin/dashboard?preset=${preset}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(r.status).toBe(200);
    }

    // Verify Yesterday returns 0 revenue
    const yestFin = await request(app)
      .get('/api/v1/admin/reports/financial?preset=YESTERDAY')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(yestFin.body.data.report.overall.totalCollectedRevenue).toBe(0);

    // Verify Today's Financial Report distinguishes Invoiced (750) vs Collected (450)
    const fin = await request(app)
      .get('/api/v1/admin/reports/financial?preset=TODAY')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(fin.status).toBe(200);
    const rep = fin.body.data.report;
    expect(rep.overall.totalInvoicedAmount).toBe(750);
    expect(rep.overall.totalCollectedRevenue).toBe(450);
    expect(rep.overall.paidInvoicesCount).toBe(2);
    expect(rep.overall.unpaidInvoicesCount).toBe(1);
    expect(rep.laboratory.collectedRevenue).toBe(300);
    expect(rep.medicine.collectedRevenue).toBe(150);
    expect(rep.laboratory.revenueByTestType).toEqual([
      expect.objectContaining({
        testName: 'CBC (Complete Blood Count) (Complete Package)',
        quantity: 1,
        collectedRevenue: 300,
      }),
    ]);
    expect(rep.medicine.revenueByMedicine).toEqual([
      expect.objectContaining({ medicineName: 'Paracetamol', quantity: 10, collectedRevenue: 150 }),
    ]);

    // Verify PDF & Excel exports for Financial & Operational reports
    const finPdf = await request(app)
      .get('/api/v1/admin/reports/financial?preset=TODAY&format=pdf')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(finPdf.status).toBe(200);
    expect(Buffer.from(finPdf.body).subarray(0, 5).toString()).toBe('%PDF-');

    const binaryParser = (res, cb) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    };
    const opsXlsx = await request(app)
      .get('/api/v1/admin/reports/operational?type=PATIENT_REGISTRATION&preset=TODAY&format=xlsx')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(opsXlsx.status).toBe(200);
    expect(opsXlsx.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    expect(Buffer.from(opsXlsx.body).subarray(0, 2).toString()).toBe('PK');

    // Clinic Settings update & Audit Log verification
    const setRes = await request(app)
      .patch('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        address: 'Bole Medhanialem, Addis Ababa',
        phone: '+251-11-662-0000',
        patientIdPrefix: 'BMC',
        appointmentSlotMinutes: 20,
      });
    expect(setRes.status).toBe(200);
    expect(setRes.body.data.settings.appointmentSlotMinutes).toBe(20);

    // Audit Log filtered by module Setting + action
    const auditRes = await request(app)
      .get('/api/v1/audit-logs?entityType=Setting&action=CLINIC_SETTINGS_UPDATED')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.logs.length).toBe(1);

    // Audit Logs must NOT be editable or deletable
    const editAuditDeny = await request(app)
      .delete('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(editAuditDeny.status).toBe(404);
  }, 60000);
});
