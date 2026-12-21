import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { seedDefaultStoreCategories } from '../src/seeds/storeCatalogSeed.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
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
    Notification.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultStoreCategories();
});

describe('Phase 6 Store, Medicine Catalog, Suppliers, Purchases, FEFO Dispensing & Stock Reconciliation', () => {
  it('completes medicine/supplier/purchase creation, FEFO dispensing, unpaid/expired/duplicate guards, low-stock alerts, reconciliation & PDF/Excel exports', async () => {
    const adminToken = await loginAs('Admin', 'AdminPass2026');
    const receptionToken = await loginAs('Reception', 'Reception2026');
    const doctorToken = await loginAs('OPD doctor', 'DoctorPass2026');

    // 1. Admin creates medicine category, medicine (reorderLevel = 15), and supplier
    const nonAdminMed = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ genericName: 'Amoxicillin', category: 'Antibiotics', sellingPrice: 12 });
    expect(nonAdminMed.status).toBe(403);

    const medRes = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        genericName: 'Amoxicillin',
        brandName: 'Amoxil',
        strength: '500mg',
        dosageForm: 'CAPSULE',
        category: 'Antibiotics',
        unit: 'CAP',
        sellingPrice: 10,
        reorderLevel: 15,
        description: 'Broad-spectrum penicillin antibiotic',
      });
    expect(medRes.status).toBe(201);
    const medId = medRes.body.data.medicine._id;

    const supRes = await request(app)
      .post('/api/v1/store/suppliers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'EPSS Pharma Supply',
        contactPerson: 'Dawit Bekele',
        phone: '0911223344',
        address: 'Addis Ababa',
      });
    expect(supRes.status).toBe(201);
    const supplierId = supRes.body.data.supplier._id;

    // 2. Register stock-in purchase with 2 non-expired batches at different expiry dates (FEFO check!)
    const earlierExpiry = new Date(Date.now() + 25 * 24 * 60 * 60 * 1000).toISOString();
    const laterExpiry = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();

    const poRes = await request(app)
      .post('/api/v1/store/purchases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        supplierId,
        items: [
          {
            medicineId: medId,
            batchNumber: 'AMX-LATE-02',
            quantity: 30,
            purchaseCost: 4,
            sellingPrice: 10,
            expiryDate: laterExpiry,
          },
          {
            medicineId: medId,
            batchNumber: 'AMX-SOON-01',
            quantity: 10,
            purchaseCost: 4,
            sellingPrice: 10,
            expiryDate: earlierExpiry,
          },
        ],
      });
    expect(poRes.status).toBe(201);

    // Also seed an expired batch directly to confirm expired stock is strictly excluded/blocked from FEFO
    const expiredBatch = await InventoryBatch.create({
      medicineId: medId,
      batchNumber: 'AMX-EXP-00',
      expiryDate: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      initialQuantity: 20,
      remainingQuantity: 20,
      unitCost: 4,
      sellingPrice: 10,
      status: 'ACTIVE',
    });
    await StockTransaction.create({
      transactionNumber: 'STK-TEST-EXP00',
      medicineId: medId,
      batchId: expiredBatch._id,
      transactionType: 'PURCHASE',
      previousQuantity: 0,
      quantityChange: 20,
      newQuantity: 20,
      referenceType: 'Purchase',
      referenceNumber: 'PO-SEED',
      responsibleUserId: (await User.findOne({ role: 'SYSTEM_ADMIN' }))._id,
      reason: 'Seeded expired batch test',
    });

    // 3. Register patient, OPD accepts & prescribes 26 caps (should take 10 from AMX-SOON-01 + 16 from AMX-LATE-02, leaving 14 total valid <= reorder 15!)
    const reg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ firstName: 'Dawit', lastName: 'Hailu', sex: 'MALE', ageYears: 34, phone: '0911776655', address: 'Kirkos' });
    const visitId = reg.body.data.visit._id;
    await request(app).post(`/api/v1/opd/visits/${visitId}/accept`).set('Authorization', `Bearer ${doctorToken}`);

    const rxRes = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        visitId,
        items: [
          {
            medicineId: medId,
            medicineName: 'Amoxicillin',
            dosage: '1 Cap',
            frequency: 'TID',
            durationDays: 7,
            quantity: 26,
            route: 'ORAL',
          },
        ],
      });
    expect(rxRes.status).toBe(201);
    const rxId = rxRes.body.data.prescription._id;
    const invoiceId = rxRes.body.data.invoice._id;

    // 4. Unpaid dispensing MUST BE REJECTED (402 PAYMENT_REQUIRED)
    const unpaidDispense = await request(app)
      .post(`/api/v1/store/prescriptions/${rxId}/dispense`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'disp-unpaid-1')
      .send({});
    expect(unpaidDispense.status).toBe(402);

    // 5. Confirm payment via Cashier
    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'pay-rx-phase6-1')
      .send({ invoiceId, amount: 260, paymentMethod: 'CASH' });
    expect(payRes.status).toBe(201);

    // Doctor cannot dispense (403)
    const docDispense = await request(app)
      .post(`/api/v1/store/prescriptions/${rxId}/dispense`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .set('Idempotency-Key', 'disp-doc-deny')
      .send({});
    expect(docDispense.status).toBe(403);

    // 6. Reception dispenses paid prescription -> verifies FEFO order & single deduction
    const dispRes = await request(app)
      .post(`/api/v1/store/prescriptions/${rxId}/dispense`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'disp-rx-001')
      .send({});
    expect(dispRes.status).toBe(200);
    expect(dispRes.body.data.dispensedBatches).toEqual([
      expect.objectContaining({ batchNumber: 'AMX-SOON-01', quantity: 10 }),
      expect.objectContaining({ batchNumber: 'AMX-LATE-02', quantity: 16 }),
    ]);

    // Expired batch was untouched (still 20), AMX-SOON-01 = 0, AMX-LATE-02 = 14
    const expAfter = await InventoryBatch.findById(expiredBatch._id).lean();
    expect(expAfter.remainingQuantity).toBe(20);

    // Duplicate dispensing blocked (409)
    const dupDispense = await request(app)
      .post(`/api/v1/store/prescriptions/${rxId}/dispense`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .set('Idempotency-Key', 'disp-rx-002')
      .send({});
    expect(dupDispense.status).toBe(409);

    // 7. Verify Low-Stock Alert Notification + Dashboard KPIs
    const dashRes = await request(app)
      .get('/api/v1/store/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.kpis.lowStockCount).toBe(1);
    expect(dashRes.body.data.kpis.expiredCount).toBe(1);

    const lowNotif = await Notification.findOne({ type: 'LOW_STOCK', entityId: medId.toString() }).lean();
    expect(lowNotif).toBeTruthy();

    // 8. Admin isolates expired batch with transaction + verifies 100% ledger reconciliation
    const expAdj = await request(app)
      .post('/api/v1/store/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        batchId: expiredBatch._id.toString(),
        transactionType: 'EXPIRED',
        quantityChange: -20,
        reason: 'Isolated and destroyed expired batch',
      });
    expect(expAdj.status).toBe(201);

    const recRes = await request(app)
      .get('/api/v1/store/reconcile')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(recRes.status).toBe(200);
    expect(recRes.body.data.reconciliation.isReconciled).toBe(true);
    expect(recRes.body.data.reconciliation.mismatchCount).toBe(0);

    // 9. Verify Inventory Reports (JSON, PDF, and Excel .xlsx exports)
    const jsonRpt = await request(app)
      .get('/api/v1/store/reports?type=VALUATION&format=json')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(jsonRpt.status).toBe(200);
    expect(jsonRpt.body.data.report.rows.length).toBeGreaterThanOrEqual(1);

    const pdfRpt = await request(app)
      .get('/api/v1/store/reports?type=CURRENT_STOCK&format=pdf')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pdfRpt.status).toBe(200);
    expect(pdfRpt.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRpt.body).subarray(0, 5).toString()).toBe('%PDF-');

    const xlsxRpt = await request(app)
      .get('/api/v1/store/reports?type=DISPENSING&format=xlsx')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(xlsxRpt.status).toBe(200);
    expect(xlsxRpt.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  });
});
