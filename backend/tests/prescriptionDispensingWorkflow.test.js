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
    AuditLog.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultStoreCategories();
});

describe('End-to-End OPD Digital Prescription -> Reception Payment -> FEFO Dispensing -> Visit Completion', () => {
  it('completes full multi-medicine Rx flow, blocks duplicate Rx/unpaid dispense/duplicate pay/expired stock, deducts FEFO batches, completes visit & preserves history', async () => {
    const adminToken = await loginAs('Admin', 'AdmPass2026');
    const recToken = await loginAs('Reception', 'RecPass2026');
    const docToken = await loginAs('OPD doctor', 'DocPass2026');

    // Setup medicine catalog, supplier, and 2 verified FEFO batches + 1 expired batch
    const catsRes = await request(app)
      .get('/api/v1/store/categories')
      .set('Authorization', `Bearer ${adminToken}`);
    const abxCat = catsRes.body.data.categories[0];

    const med1Res = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        genericName: 'Amoxicillin',
        brandName: 'Amoxil',
        strength: '500 mg',
        dosageForm: 'CAPSULE',
        category: abxCat.nameEn,
        unit: 'CAP',
        purchasePrice: 200,
        sellingPrice: 300,
        reorderLevel: 5,
      });
    expect(med1Res.status).toBe(201);
    const med2Res = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        genericName: 'Paracetamol',
        brandName: 'Panadol',
        strength: '500 mg',
        dosageForm: 'TABLET',
        category: abxCat.nameEn,
        unit: 'TAB',
        purchasePrice: 100,
        sellingPrice: 150,
        reorderLevel: 5,
      });
    expect(med2Res.status).toBe(201);
    const med1 = med1Res.body.data.medicine;
    const med2 = med2Res.body.data.medicine;

    const supRes = await request(app)
      .post('/api/v1/store/suppliers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Betezata Pharma Supply', phone: '0112233445' });
    const supplierId = supRes.body.data.supplier._id;

    // Earlier-expiring batch (FEFO priority 1) & later-expiring batch (FEFO priority 2)
    await request(app)
      .post('/api/v1/store/purchases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        supplierId,
        items: [
          {
            medicineId: med1._id,
            batchNumber: 'BATCH-FEFO-EARLY',
            quantity: 10,
            purchaseCost: 200,
            sellingPrice: 300,
            expiryDate: new Date(Date.now() + 90 * 86400000).toISOString(),
          },
          {
            medicineId: med2._id,
            batchNumber: 'BATCH-PCM-01',
            quantity: 20,
            purchaseCost: 100,
            sellingPrice: 150,
            expiryDate: new Date(Date.now() + 180 * 86400000).toISOString(),
          },
        ],
      });
    await request(app)
      .post('/api/v1/store/purchases')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        supplierId,
        items: [
          {
            medicineId: med1._id,
            batchNumber: 'BATCH-FEFO-LATER',
            quantity: 15,
            purchaseCost: 200,
            sellingPrice: 300,
            expiryDate: new Date(Date.now() + 365 * 86400000).toISOString(),
          },
        ],
      });

    // Inject an already-expired batch of med1 to prove expired batches are excluded
    await InventoryBatch.create({
      medicineId: med1._id,
      batchNumber: 'BATCH-EXPIRED-99',
      expiryDate: new Date(Date.now() - 5 * 86400000),
      initialQuantity: 50,
      remainingQuantity: 50,
      unitCost: 100,
      sellingPrice: 300,
      isVerified: true,
      status: 'EXPIRED',
    });

    // 1. Register 2 patients (Patient A examined & given Rx; Patient B waiting next)
    const regA = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({ fullName: 'Tigist Haile', sex: 'FEMALE', ageYears: 29, phone: '0911776655', address: 'Bole' });
    const regB = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recToken}`)
      .send({ fullName: 'Yonas Kebede', sex: 'MALE', ageYears: 34, phone: '0911776656', address: 'Kazanchis' });

    const patA = regA.body.data.patient;
    const visitAId = regA.body.data.visit._id;
    const visitBId = regB.body.data.visit._id;

    // 2. OPD Doctor accepts Patient A
    await request(app)
      .post(`/api/v1/opd/visits/${visitAId}/accept`)
      .set('Authorization', `Bearer ${docToken}`);

    // 3. Submit insufficient stock quantity (> 25 verified units) -> blocked 409
    const overStockRx = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        visitId: visitAId,
        prescriptionMethod: 'CLINIC_PHARMACY',
        idempotencyKey: 'rx-overstock-1',
        items: [
          {
            medicineId: med1._id,
            medicineName: 'Amoxicillin 500 mg',
            dosage: '1 capsule',
            frequency: 'Three times daily',
            durationDays: 10,
            quantity: 30,
            route: 'ORAL',
          },
        ],
      });
    expect(overStockRx.status).toBe(409);

    // 4. OPD Doctor submits valid multi-medicine clinic Rx (12 x 300 + 8 x 150 = 4,800 ETB)
    const rxPayload = {
      visitId: visitAId,
      prescriptionMethod: 'CLINIC_PHARMACY',
      idempotencyKey: 'rx-valid-flow-1',
      clinicalNotes: 'Take Amoxicillin after food',
      items: [
        {
          medicineId: med1._id,
          medicineName: 'Amoxicillin 500 mg',
          strength: '500 mg',
          dosage: '1 capsule',
          frequency: 'Three times daily',
          durationDays: 4,
          quantity: 12,
          route: 'ORAL',
        },
        {
          medicineId: med2._id,
          medicineName: 'Paracetamol 500 mg',
          strength: '500 mg',
          dosage: '1 tablet',
          frequency: 'As needed (PRN)',
          durationDays: 3,
          quantity: 8,
          route: 'ORAL',
        },
      ],
    };

    const rxRes = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${docToken}`)
      .send(rxPayload);
    expect(rxRes.status).toBe(201);
    const rxDoc = rxRes.body.data.prescription;
    const invoiceDoc = rxRes.body.data.invoice;
    expect(invoiceDoc.totalAmount).toBe(4800);

    // Duplicate identical prescription on same visit with new idempotency key is blocked (409)
    const dupRx = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${docToken}`)
      .send({ ...rxPayload, idempotencyKey: 'rx-dup-attempt-2' });
    expect(dupRx.status).toBe(409);

    // 5. Patient A disappears from active OPD consultation queue & Patient B is nextWaitingVisit
    const opdDash = await request(app)
      .get('/api/v1/opd/dashboard')
      .set('Authorization', `Bearer ${docToken}`);
    expect(opdDash.status).toBe(200);
    expect(opdDash.body.data.activeLiveQueue.some((v) => String(v._id) === String(visitAId))).toBe(false);
    expect(String(opdDash.body.data.nextWaitingVisit?._id)).toBe(String(visitBId));

    // 6. Reception dashboard receives incoming activePrescription & New Prescriptions count
    const recDash = await request(app)
      .get('/api/v1/reception/dashboard')
      .set('Authorization', `Bearer ${recToken}`);
    expect(recDash.status).toBe(200);
    expect(recDash.body.data.financialStats.newPrescriptionsCount).toBe(1);
    expect(recDash.body.data.activePrescriptions[0].prescriptionNumber).toBe(rxDoc.prescriptionNumber);
    expect(recDash.body.data.activePrescriptions[0].totalAmount).toBe(4800);

    // 7. Dispensing BEFORE payment must fail (402 PAYMENT_REQUIRED)
    const unpaidDispense = await request(app)
      .post(`/api/v1/store/prescriptions/${rxDoc._id}/dispense`)
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'disp-unpaid-fail-1')
      .send({});
    expect(unpaidDispense.status).toBe(402);

    // 8. Wrong payment amount (partial when disallowed) fails (409) & valid payment succeeds (201)
    const badPay = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'pay-partial-fail')
      .send({ invoiceId: invoiceDoc._id, amount: 1000, paymentMethod: 'CASH' });
    expect(badPay.status).toBe(409);

    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'pay-rx-full-1')
      .send({ invoiceId: invoiceDoc._id, amount: 4800, paymentMethod: 'CASH' });
    expect(payRes.status).toBe(201);

    // Duplicate payment attempt blocked (409)
    const dupPay = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'pay-rx-dup-2')
      .send({ invoiceId: invoiceDoc._id, amount: 4800, paymentMethod: 'CASH' });
    expect(dupPay.status).toBe(409);

    // 9. One-click dispense after payment succeeds -> FEFO deducts EARLY batch (10) + LATER batch (2), leaves expired batch untouched (50)
    const dispRes = await request(app)
      .post(`/api/v1/store/prescriptions/${rxDoc._id}/dispense`)
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'disp-valid-1')
      .send({ notes: 'Patient counseled on 8-hourly dosing' });
    expect(dispRes.status).toBe(200);
    expect(dispRes.body.data.visitCompleted).toBe(true);
    expect(dispRes.body.data.visitStatus).toBe('COMPLETED');
    expect(dispRes.body.data.receipt.receiptNumber).toMatch(/^RCP-/);

    const earlyBatch = await InventoryBatch.findOne({ medicineId: med1._id, batchNumber: 'BATCH-FEFO-EARLY' }).lean();
    const laterBatch = await InventoryBatch.findOne({ medicineId: med1._id, batchNumber: 'BATCH-FEFO-LATER' }).lean();
    const expiredBatch = await InventoryBatch.findOne({ medicineId: med1._id, batchNumber: 'BATCH-EXPIRED-99' }).lean();
    const pcmBatch = await InventoryBatch.findOne({ medicineId: med2._id, batchNumber: 'BATCH-PCM-01' }).lean();
    expect(earlyBatch.remainingQuantity).toBe(0);
    expect(earlyBatch.status).toBe('DEPLETED');
    expect(laterBatch.remainingQuantity).toBe(13);
    expect(expiredBatch.remainingQuantity).toBe(50);
    expect(pcmBatch.remainingQuantity).toBe(12);

    // Duplicate dispense blocked (409)
    const dupDisp = await request(app)
      .post(`/api/v1/store/prescriptions/${rxDoc._id}/dispense`)
      .set('Authorization', `Bearer ${recToken}`)
      .set('Idempotency-Key', 'disp-valid-retry-2')
      .send({});
    expect(dupDisp.status).toBe(409);

    // 10. Visit is completed, Today's Pharmacy Sales updated, audit logs complete, and OPD Doctor sees full completed visit in patient search/history
    const visitAfter = await PatientVisit.findById(visitAId).lean();
    expect(visitAfter.status).toBe('COMPLETED');

    const recDashAfter = await request(app)
      .get('/api/v1/reception/dashboard')
      .set('Authorization', `Bearer ${recToken}`);
    expect(recDashAfter.body.data.financialStats.todayPharmacySalesTotal).toBe(4800);
    expect(recDashAfter.body.data.financialStats.completedVisitsToday).toBe(1);
    expect(recDashAfter.body.data.activePrescriptions.length).toBe(0);

    const visitAudit = await AuditLog.findOne({ entityType: 'PatientVisit', entityId: visitAId, action: 'VISIT_COMPLETED' }).lean();
    expect(visitAudit).toBeTruthy();

    const patSearch = await request(app)
      .get(`/api/v1/patients?q=${encodeURIComponent(patA.patientCode)}`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(patSearch.body.data.patients[0].fullName).toBe('Tigist Haile');

    const historyRes = await request(app)
      .get(`/api/v1/opd/patients/${patA._id}/profile`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.visitTimeline[0].visit.status).toBe('COMPLETED');
    expect(historyRes.body.data.visitTimeline[0].prescriptions[0].dispenseStatus).toBe('DISPENSED');
  });
});
