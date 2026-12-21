import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { seedDefaultStoreCategories } from '../src/seeds/storeCatalogSeed.js';
import { seedInitialPharmacyCatalog } from '../src/seeds/initialMedicinesSeed.js';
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
import Refund from '../src/models/Refund.js';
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
    Refund.deleteMany({}),
    Notification.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
  await seedDefaultStoreCategories();
});

describe('Pharmacy, Drug Stock Management, Digital & Handwritten Prescriptions', () => {
  it('enforces Admin-only CRUD, 14 categories, direct batch additions, negative/expiry protection & read-only OPD/Reception stock', async () => {
    const admin = await loginAs('Admin', 'AdminPharm2026');
    const doctor = await loginAs('OPD doctor', 'DocPharm2026');
    const reception = await loginAs('Reception', 'RecPharm2026');

    // 1. All 14 default pharmacy categories seeded
    const catListRes = await request(app)
      .get('/api/v1/store/categories')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(catListRes.status).toBe(200);
    expect(catListRes.body.data.categories.length).toBeGreaterThanOrEqual(14);
    expect(catListRes.body.data.categories.some((c) => c.nameEn === 'Antimalarial Medicines')).toBe(true);

    // 2. Reception & OPD Doctor are strictly blocked from modifying categories, medicines, batches, or adjustments
    for (const actorToken of [reception.token, doctor.token]) {
      expect(
        (await request(app)
          .post('/api/v1/store/categories')
          .set('Authorization', `Bearer ${actorToken}`)
          .send({ code: 'UNAUTH', nameEn: 'Blocked' })).status
      ).toBe(403);
      expect(
        (await request(app)
          .post('/api/v1/store/medicines')
          .set('Authorization', `Bearer ${actorToken}`)
          .send({ genericName: 'Blocked Med', category: 'Antibiotics', sellingPrice: 10 })).status
      ).toBe(403);
      expect(
        (await request(app)
          .post('/api/v1/store/batches')
          .set('Authorization', `Bearer ${actorToken}`)
          .send({ medicineId: '65f000000000000000000001', batchNumber: 'B1', quantity: 5, expiryDate: '2028-01-01' })).status
      ).toBe(403);
    }

    // 3. Admin creates category, renames it, and updates expiry warning period (30 / 60 / 90)
    const createCatRes = await request(app)
      .post('/api/v1/store/categories')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ code: 'PEDMED', nameEn: 'Pediatric Formulas', description: 'Initial child formulation category' });
    expect(createCatRes.status).toBe(201);
    const customCatId = createCatRes.body.data.category._id;

    // 4. Admin creates medicine & renames category (category string on medicine syncs automatically)
    const createMedRes = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        genericName: 'Paracetamol',
        brandName: 'Panadol',
        manufacturer: 'Julphar Pharmaceuticals',
        strength: '500 mg',
        dosageForm: 'TABLET',
        category: 'Pediatric Formulas',
        unit: 'TAB',
        sellingPrice: 5,
        purchasePrice: 2.5,
        reorderLevel: 20,
        description: 'Analgesic & antipyretic',
      });
    expect(createMedRes.status).toBe(201);
    const medId = createMedRes.body.data.medicine._id;

    const renameCatRes = await request(app)
      .patch(`/api/v1/store/categories/${customCatId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ nameEn: 'Analgesic Formulations' });
    expect(renameCatRes.status).toBe(200);

    const syncedMed = await Medicine.findById(medId).lean();
    expect(syncedMed.category).toBe('Analgesic Formulations');

    // Admin sets 90-day expiry warning window
    const expWinRes = await request(app)
      .patch('/api/v1/store/settings/expiry-window')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ expiryAlertDays: 90 });
    expect(expWinRes.status).toBe(200);
    expect(expWinRes.body.data.settings.expiryAlertDays).toBe(90);

    // 5. Admin records direct batch (+40 units, expiring in 45 days -> triggers NEAR_EXPIRY at 90d threshold)
    const nearExpDate = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString();
    const batchRes = await request(app)
      .post('/api/v1/store/batches')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        medicineId: medId,
        batchNumber: 'PCM-90D-01',
        quantity: 40,
        purchaseCost: 2.5,
        sellingPrice: 5,
        expiryDate: nearExpDate,
      });
    expect(batchRes.status).toBe(201);

    // 6. Negative stock adjustment MUST fail cleanly
    const batchDoc = await InventoryBatch.findOne({ medicineId: medId, batchNumber: 'PCM-90D-01' }).lean();
    const negAdj = await request(app)
      .post('/api/v1/store/adjustments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        batchId: String(batchDoc._id),
        transactionType: 'ADJUSTMENT',
        quantityChange: -999,
        reason: 'Attempt invalid negative write-off',
      });
    expect(negAdj.status).toBe(409);
    expect(negAdj.body.errorCode).toBe('NEGATIVE_STOCK_BLOCKED');

    // 7. Valid Admin adjustment (-5 count adjustment) records immutable ledger & maintains reconciliation
    const okAdj = await request(app)
      .post('/api/v1/store/adjustments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        batchId: String(batchDoc._id),
        transactionType: 'ADJUSTMENT',
        quantityChange: -5,
        reason: 'Physical cycle count adjustment',
      });
    expect(okAdj.status).toBe(201);
    expect(okAdj.body.data.batch.remainingQuantity).toBe(35);

    // 8. OPD Doctor & Reception read-only stock view shows 35 available, NEAR_EXPIRY, IN_STOCK, NO purchasePrice leak
    for (const readerToken of [doctor.token, reception.token]) {
      const stockRes = await request(app)
        .get('/api/v1/stock/overview?availability=IN_STOCK')
        .set('Authorization', `Bearer ${readerToken}`);
      expect(stockRes.status).toBe(200);
      const item = stockRes.body.data.items.find((i) => i._id === medId);
      expect(item).toBeTruthy();
      expect(item.availableQuantity).toBe(35);
      expect(item.stockStatus).toBe('IN_STOCK');
      expect(item.warnings).toContain('NEAR_EXPIRY');
      expect(item.purchasePrice).toBeUndefined();
    }

    // 9. Safe delete of medicine WITH historical batches deactivates instead of wiping history;
    //    delete of unused medicine removes cleanly
    const unusedMedRes = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ genericName: 'Unused Placebo', category: 'Other Medicines', sellingPrice: 1 });
    const unusedId = unusedMedRes.body.data.medicine._id;

    const delUnused = await request(app)
      .delete(`/api/v1/store/medicines/${unusedId}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(delUnused.status).toBe(200);
    expect(delUnused.body.data.deleted).toBe(true);

    const delWithHistory = await request(app)
      .delete(`/api/v1/store/medicines/${medId}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(delWithHistory.status).toBe(200);
    expect(delWithHistory.body.data.deactivated).toBe(true);
    expect((await Medicine.findById(medId).lean()).isActive).toBe(false);
  });

  it('completes BOTH OPD digital prescription and Reception manual/handwritten prescription end-to-end with FEFO dispensing & zero pre-dispense deduction', async () => {
    const admin = await loginAs('Admin', 'AdminPharm2026');
    const doctor = await loginAs('OPD doctor', 'DocPharm2026');
    const reception = await loginAs('Reception', 'RecPharm2026');

    // Setup medicine + 2 batches (older non-expired FEFO + newer + 1 expired blocked)
    const medRes = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        genericName: 'Amoxicillin',
        brandName: 'Amoxil',
        strength: '500 mg',
        dosageForm: 'CAPSULE',
        category: 'Antibiotics',
        unit: 'CAP',
        sellingPrice: 12,
        purchasePrice: 6,
        reorderLevel: 10,
      });
    const medId = medRes.body.data.medicine._id;

    await request(app)
      .post('/api/v1/store/batches')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        medicineId: medId,
        batchNumber: 'AMX-EXP-SOON',
        quantity: 12,
        purchaseCost: 6,
        sellingPrice: 12,
        expiryDate: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString(),
      });
    await request(app)
      .post('/api/v1/store/batches')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        medicineId: medId,
        batchNumber: 'AMX-EXP-LATE',
        quantity: 20,
        purchaseCost: 6,
        sellingPrice: 12,
        expiryDate: new Date(Date.now() + 240 * 24 * 60 * 60 * 1000).toISOString(),
      });
    await InventoryBatch.create({
      medicineId: medId,
      batchNumber: 'AMX-ALREADY-EXPIRED',
      expiryDate: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      initialQuantity: 50,
      remainingQuantity: 50,
      status: 'ACTIVE',
    });

    // Register patient & visit
    const reg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        fullName: 'Selamawit Bekele',
        sex: 'FEMALE',
        ageYears: 29,
        phone: '+251911887766',
        address: 'Bole, Addis Ababa',
      });
    const patientId = reg.body.data.patient._id;
    const visitId = reg.body.data.visit._id;

    // A) OPD DIGITAL PRESCRIPTION (15 caps) -> stock MUST stay 32 valid until dispensed!
    await request(app)
      .post(`/api/v1/opd/visits/${visitId}/accept`)
      .set('Authorization', `Bearer ${doctor.token}`);

    const digitalRxRes = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        visitId,
        clinicalNotes: 'Take after meals',
        items: [
          {
            medicineId: medId,
            medicineName: 'Amoxicillin',
            strength: '500 mg',
            dosage: '1 Cap',
            frequency: 'TID',
            durationDays: 5,
            quantity: 15,
            route: 'ORAL',
          },
        ],
      });
    expect(digitalRxRes.status).toBe(201);
    const digitalRxId = digitalRxRes.body.data.prescription._id;
    const digitalInvoiceId = digitalRxRes.body.data.invoice._id;
    expect(digitalRxRes.body.data.prescription.sourceType).toBe('DIGITAL');

    // Reception received direct notification pointing to /reception/dispensing?prescriptionId=...
    const rxNotif = await Notification.findOne({
      recipientRole: 'RECEPTIONIST',
      type: 'PRESCRIPTION',
      entityId: String(digitalRxId),
    }).lean();
    expect(rxNotif).toBeTruthy();
    expect(rxNotif.targetRoute).toContain(`/reception/dispensing?prescriptionId=${digitalRxId}`);

    // Stock STILL 32 before dispensing!
    const stockBefore = await InventoryBatch.find({ medicineId: medId, expiryDate: { $gt: new Date() } }).lean();
    expect(stockBefore.reduce((s, b) => s + b.remainingQuantity, 0)).toBe(32);

    // Unpaid dispense blocked (402)
    expect(
      (await request(app)
        .post(`/api/v1/store/prescriptions/${digitalRxId}/dispense`)
        .set('Authorization', `Bearer ${reception.token}`)
        .set('Idempotency-Key', 'e2e-unpaid-dig')
        .send({})).status
    ).toBe(402);

    // Cashier payment confirmed -> dispense succeeds -> FEFO deducts 12 from AMX-EXP-SOON + 3 from AMX-EXP-LATE!
    const payDig = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-dig-001')
      .send({ invoiceId: digitalInvoiceId, amount: 180, paymentMethod: 'CASH' });
    expect(payDig.status).toBe(201);

    const dispDig = await request(app)
      .post(`/api/v1/store/prescriptions/${digitalRxId}/dispense`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'disp-dig-001')
      .send({});
    expect(dispDig.status).toBe(200);
    expect(dispDig.body.data.dispensedBatches).toEqual([
      expect.objectContaining({ batchNumber: 'AMX-EXP-SOON', quantity: 12 }),
      expect.objectContaining({ batchNumber: 'AMX-EXP-LATE', quantity: 3 }),
    ]);

    // Duplicate dispense blocked (409)
    expect(
      (await request(app)
        .post(`/api/v1/store/prescriptions/${digitalRxId}/dispense`)
        .set('Authorization', `Bearer ${reception.token}`)
        .set('Idempotency-Key', 'disp-dig-002')
        .send({})).status
    ).toBe(409);

    // B) RECEPTION MANUAL / HANDWRITTEN PRESCRIPTION (6 caps matched Amoxicillin + 1 external unavailable Vitamin C)
    const manualRes = await request(app)
      .post('/api/v1/store/prescriptions/manual')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        patientId,
        visitId,
        prescribingDoctorName: 'Dr. Dawit Mekonnen (Handwritten)',
        clinicalNotes: 'Paper Rx brought from OPD',
        items: [
          {
            medicineId: medId,
            medicineName: 'Amoxicillin',
            strength: '500 mg',
            dosage: '1 Cap',
            frequency: 'BID',
            durationDays: 3,
            quantity: 6,
            route: 'ORAL',
            isAvailableInClinic: true,
          },
          {
            medicineId: null,
            medicineName: 'Vitamin C Chewable',
            strength: '500 mg',
            dosage: '1 Tab',
            frequency: 'OD',
            durationDays: 10,
            quantity: 10,
            route: 'ORAL',
            isAvailableInClinic: false,
            unavailableNote: 'Medicine Not Found / External Pharmacy',
          },
        ],
      });
    expect(manualRes.status).toBe(201);
    const manualRx = manualRes.body.data.prescription;
    const manualInv = manualRes.body.data.invoice;
    expect(manualRx.sourceType).toBe('MANUAL');
    expect(manualRx.enteredBy).toBe(reception.user._id);
    expect(manualRx.doctorId).toBeNull();
    expect(manualRx.prescribingDoctorName).toBe('Dr. Dawit Mekonnen (Handwritten)');
    // Invoice ONLY charges for matched stocked medicine (6 * 12 = 72 ETB), never external item!
    expect(manualInv.totalAmount).toBe(72);

    // Stock MUST STILL be 17 valid units (20 - 3) BEFORE payment & dispensing!
    const lateBatchBeforeManual = await InventoryBatch.findOne({ batchNumber: 'AMX-EXP-LATE' }).lean();
    expect(lateBatchBeforeManual.remainingQuantity).toBe(17);

    // Doctor cannot dispense manual prescription (403)
    expect(
      (await request(app)
        .post(`/api/v1/store/prescriptions/${manualRx._id}/dispense`)
        .set('Authorization', `Bearer ${doctor.token}`)
        .set('Idempotency-Key', 'doc-block-man')
        .send({})).status
    ).toBe(403);

    // Reception pays manual Rx invoice -> dispenses -> AMX-EXP-LATE drops from 17 to 11; expired batch stays 50!
    const payMan = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-man-001')
      .send({ invoiceId: manualInv._id, amount: 72, paymentMethod: 'CASH' });
    expect(payMan.status).toBe(201);

    const dispMan = await request(app)
      .post(`/api/v1/store/prescriptions/${manualRx._id}/dispense`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'disp-man-001')
      .send({});
    expect(dispMan.status).toBe(200);
    expect(dispMan.body.data.prescription.dispenseStatus).toBe('DISPENSED');

    const lateBatchAfterManual = await InventoryBatch.findOne({ batchNumber: 'AMX-EXP-LATE' }).lean();
    expect(lateBatchAfterManual.remainingQuantity).toBe(11);
    const expiredUntouched = await InventoryBatch.findOne({ batchNumber: 'AMX-ALREADY-EXPIRED' }).lean();
    expect(expiredUntouched.remainingQuantity).toBe(50);

    // C) Admin Extended Reports (TOP_DISPENSED, MEDICINE_SALES, OUT_OF_STOCK) + Ledger Reconciliation
    const topRpt = await request(app)
      .get('/api/v1/store/reports?type=TOP_DISPENSED&format=json')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(topRpt.status).toBe(200);
    expect(topRpt.body.data.report.rows[0].dispensedUnits).toBe(21); // 15 + 6

    const salesRpt = await request(app)
      .get('/api/v1/store/reports?type=MEDICINE_SALES&format=json')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(salesRpt.status).toBe(200);
    expect(salesRpt.body.data.report.summary.totalCollectedRevenue).toBe(252); // 180 + 72
  });

  it('populates 45 initial medicines across 15 categories at 300 ETB and 10 unverified units idempotently, blocks unverified dispensing, and activates upon Admin batch verification', async () => {
    const admin = await loginAs('Admin', 'AdminPharm2026');
    const doctor = await loginAs('OPD doctor', 'DocPharm2026');
    const reception = await loginAs('Reception', 'RecPharm2026');

    const firstSeed = await seedInitialPharmacyCatalog({ actorId: admin.user._id });
    expect(firstSeed.createdMedicines).toBe(45);
    expect(firstSeed.createdInitialBatches).toBe(45);

    const secondSeed = await seedInitialPharmacyCatalog({ actorId: admin.user._id });
    expect(secondSeed.createdMedicines).toBe(0);
    expect(secondSeed.reusedMedicines).toBe(45);
    expect(secondSeed.createdInitialBatches).toBe(0);

    // Dashboard reflects 45 meds, 15 categories, 450 unverified initial units, 45 unverified batches
    const dashRes = await request(app)
      .get('/api/v1/store/dashboard')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.kpis.totalMedicineTypes).toBe(45);
    expect(dashRes.body.data.kpis.totalCategories).toBe(15);
    expect(dashRes.body.data.kpis.totalStockQuantity).toBe(450);
    expect(dashRes.body.data.kpis.unverifiedStockQuantity).toBe(450);
    expect(dashRes.body.data.kpis.unverifiedCount).toBe(45);

    // Every medicine is priced at 300 ETB with 10 unverified initial units and missing expiry
    const catalogRes = await request(app)
      .get('/api/v1/store/medicines?limit=100')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.body.data.medicines.length).toBe(45);
    for (const m of catalogRes.body.data.medicines) {
      expect(m.sellingPrice).toBe(300);
      expect(m.totalQuantity).toBe(10);
      expect(m.unverifiedQuantity).toBe(10);
      expect(m.availableQuantity).toBe(0);
      expect(m.stockStatus).toBe('UNVERIFIED_SAMPLE');
    }

    // Attempt to prescribe or dispense an unverified batch -> MUST BE BLOCKED!
    const paracetamol = catalogRes.body.data.medicines.find((m) => m.genericName === 'Paracetamol');
    expect(paracetamol).toBeTruthy();

    const reg = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ fullName: 'Unverified Guard Patient', sex: 'MALE', ageYears: 27, phone: '+251911001122', address: 'Bole' });
    const visitId = reg.body.data.visit._id;
    await request(app).post(`/api/v1/opd/visits/${visitId}/accept`).set('Authorization', `Bearer ${doctor.token}`);

    // OPD Clinic Pharmacy prescription MUST reject unverified medicine (409)
    const blockedOpdRx = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        visitId,
        prescriptionMethod: 'CLINIC_PHARMACY',
        items: [{ medicineId: paracetamol._id, medicineName: 'Paracetamol', dosage: '1 Tab', frequency: 'TID', durationDays: 2, quantity: 4, route: 'ORAL' }],
      });
    expect(blockedOpdRx.status).toBe(409);
    expect(blockedOpdRx.body.errorCode).toBe('INSUFFICIENT_VERIFIED_STOCK');

    // Reception / OPD CANNOT verify batches (403)
    expect(
      (await request(app)
        .patch(`/api/v1/store/batches/${paracetamol.unverifiedBatch._id}/verify`)
        .set('Authorization', `Bearer ${reception.token}`)
        .send({ batchNumber: 'REAL-PCM-01', expiryDate: '2028-12-31' })).status
    ).toBe(403);

    // Admin verifies actual batch & future expiry -> OPD can now select Paracetamol for clinic prescription!
    const verifyRes = await request(app)
      .patch(`/api/v1/store/batches/${paracetamol.unverifiedBatch._id}/verify`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ batchNumber: 'REAL-PCM-01', expiryDate: '2028-12-31' });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.batch.status).toBe('ACTIVE');
    expect(verifyRes.body.data.batch.isVerified).toBe(true);

    const rxRes = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        visitId,
        prescriptionMethod: 'CLINIC_PHARMACY',
        items: [{ medicineId: paracetamol._id, medicineName: 'Paracetamol', dosage: '1 Tab', frequency: 'TID', durationDays: 2, quantity: 4, route: 'ORAL' }],
      });
    expect(rxRes.status).toBe(201);
    const rxId = rxRes.body.data.prescription._id;
    const invId = rxRes.body.data.invoice._id;

    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-unverified-01')
      .send({ invoiceId: invId, amount: 1200, paymentMethod: 'CASH' });

    // Even after payment, if batch is quarantined/unverified before dispense, backend STILL blocks dispensing!
    await InventoryBatch.updateOne(
      { _id: paracetamol.unverifiedBatch._id },
      { $set: { status: 'UNVERIFIED', isVerified: false, isUnverified: true } }
    );
    const blockedDispense = await request(app)
      .post(`/api/v1/store/prescriptions/${rxId}/dispense`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'disp-unverified-01')
      .send({});
    expect(blockedDispense.status).toBe(409);
    expect(blockedDispense.body.errorCode).toBe('INSUFFICIENT_STOCK');
    expect(blockedDispense.body.message).toContain('unverified sample batches');

    // Admin re-verifies -> dispensing immediately succeeds!
    await request(app)
      .patch(`/api/v1/store/batches/${paracetamol.unverifiedBatch._id}/verify`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ batchNumber: 'REAL-PCM-01', expiryDate: '2028-12-31' });

    const dispAfterVerify = await request(app)
      .post(`/api/v1/store/prescriptions/${rxId}/dispense`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'disp-verified-01')
      .send({});
    expect(dispAfterVerify.status).toBe(200);
    expect(dispAfterVerify.body.data.dispensedBatches).toEqual([
      expect.objectContaining({ batchNumber: 'REAL-PCM-01', quantity: 4 }),
    ]);

    const recRes = await request(app)
      .get('/api/v1/store/reconcile')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(recRes.status).toBe(200);
    expect(recRes.body.data.reconciliation.isReconciled).toBe(true);
  });

  it('enforces 200/300 ETB pricing, initialStock, category reassign/delete guard, exact multi-batch COGS profit & strict Admin RBAC', async () => {
    const admin = await loginAs('Admin', 'AdminProfit2026');
    const doctor = await loginAs('OPD doctor', 'DocProfit2026');
    const reception = await loginAs('Reception', 'RecProfit2026');
    const lab = await loginAs('Laboratory', 'LabProfit2026');

    // 1. Seed initial 45 medicines -> verify 200 purchase, 300 sell, 100 profit/unit
    await seedInitialPharmacyCatalog();
    const adminCatalog = await request(app)
      .get('/api/v1/store/medicines?limit=100')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminCatalog.status).toBe(200);
    expect(adminCatalog.body.data.medicines[0].purchasePrice).toBe(200);
    expect(adminCatalog.body.data.medicines[0].sellingPrice).toBe(300);
    expect(adminCatalog.body.data.medicines[0].profitPerUnit).toBe(100);
    const batchCheck = await request(app)
      .get(`/api/v1/store/batches?medicineId=${adminCatalog.body.data.medicines[0]._id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(batchCheck.status).toBe(200);
    expect(batchCheck.body.data.batches[0].unitCost).toBe(200);

    // Non-admin viewers MUST NOT see purchasePrice or profitPerUnit
    const docCatalog = await request(app)
      .get('/api/v1/store/medicines?limit=5')
      .set('Authorization', `Bearer ${doctor.token}`);
    expect(docCatalog.status).toBe(200);
    expect(docCatalog.body.data.medicines[0].purchasePrice).toBeUndefined();
    expect(docCatalog.body.data.medicines[0].profitPerUnit).toBeUndefined();

    // Non-admin roles MUST get 403 on profit endpoints
    for (const token of [doctor.token, reception.token, lab.token]) {
      const denyProfit = await request(app)
        .get('/api/v1/store/profit?preset=THIS_MONTH')
        .set('Authorization', `Bearer ${token}`);
      expect(denyProfit.status).toBe(403);
    }

    // 2. Category management: create custom category, add medicine with initialStock, block delete when in use, reassign, then delete
    const catA = await request(app)
      .post('/api/v1/store/categories')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ code: 'CUSTA', nameEn: 'Custom Cat A', description: 'Source group' });
    expect(catA.status).toBe(201);

    const catB = await request(app)
      .post('/api/v1/store/categories')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ code: 'CUSTB', nameEn: 'Custom Cat B', description: 'Target group' });
    expect(catB.status).toBe(201);

    const medWithStock = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        medicineName: 'Cefuroxime 500 mg',
        genericName: 'Cefuroxime',
        strength: '500 mg',
        dosageForm: 'TABLET',
        category: 'Custom Cat A',
        unit: 'TAB',
        purchasePrice: 200,
        sellingPrice: 300,
        reorderLevel: 5,
        initialStock: {
          quantity: 5,
          batchNumber: 'BATCH-CEFU-1',
          expiryDate: '2027-06-30',
        },
      });
    expect(medWithStock.status).toBe(201);
    const cefuId = medWithStock.body.data.medicine._id;

    // Cannot delete non-empty category
    const blockedDel = await request(app)
      .delete(`/api/v1/store/categories/${catA.body.data.category._id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(blockedDel.status).toBe(409);
    expect(blockedDel.body.errorCode).toBe('CATEGORY_IN_USE');

    // Reassign medicines from Custom Cat A -> Custom Cat B, then delete Custom Cat A
    const reassignRes = await request(app)
      .post(`/api/v1/store/categories/${catA.body.data.category._id}/reassign`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ targetCategoryId: catB.body.data.category._id });
    expect(reassignRes.status).toBe(200);
    expect(reassignRes.body.data.movedCount).toBe(1);

    const safeDel = await request(app)
      .delete(`/api/v1/store/categories/${catA.body.data.category._id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(safeDel.status).toBe(200);

    // 3. Record 2nd batch purchase at different cost (220 ETB, later expiry 2028-12-31)
    const supRes = await request(app)
      .post('/api/v1/store/suppliers')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'Cost Test Pharma', phone: '+251911776655' });
    expect(supRes.status).toBe(201);

    const poRes = await request(app)
      .post('/api/v1/store/purchases')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        supplierId: supRes.body.data.supplier._id,
        items: [
          {
            medicineId: cefuId,
            batchNumber: 'BATCH-CEFU-2',
            quantity: 10,
            purchaseCost: 220,
            sellingPrice: 300,
            expiryDate: '2028-12-31',
          },
        ],
      });
    expect(poRes.status).toBe(201);

    // 4. Create 2 patients & prescriptions: Patient 1 pays & dispenses 8 units (5@200 + 3@220 = 1660 COGS, 2400 revenue, 740 profit); Patient 2 stays UNPAID (excluded)
    const p1 = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ fullName: 'Profit Paid Patient', sex: 'FEMALE', ageYears: 30, phone: '+251911880001', address: 'Yeka' });
    await request(app).post(`/api/v1/opd/visits/${p1.body.data.visit._id}/accept`).set('Authorization', `Bearer ${doctor.token}`);

    const rxPaid = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        visitId: p1.body.data.visit._id,
        items: [{ medicineId: cefuId, medicineName: 'Cefuroxime', dosage: '1', frequency: 'BID', durationDays: 4, quantity: 8, route: 'ORAL' }],
      });

    const payRes = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-profit-01')
      .send({ invoiceId: rxPaid.body.data.invoice._id, amount: 2400, paymentMethod: 'CASH' });
    expect(payRes.status).toBe(201);

    const dispRes = await request(app)
      .post(`/api/v1/store/prescriptions/${rxPaid.body.data.prescription._id}/dispense`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'disp-profit-01')
      .send({});
    expect(dispRes.status).toBe(200);

    // Unpaid prescription (MUST NOT affect realized profit)
    const p2 = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ fullName: 'Profit Unpaid Patient', sex: 'MALE', ageYears: 40, phone: '+251911880002', address: 'Bole' });
    await request(app).post(`/api/v1/opd/visits/${p2.body.data.visit._id}/accept`).set('Authorization', `Bearer ${doctor.token}`);
    await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${doctor.token}`)
      .send({
        visitId: p2.body.data.visit._id,
        items: [{ medicineId: cefuId, medicineName: 'Cefuroxime', dosage: '1', frequency: 'BID', durationDays: 2, quantity: 4, route: 'ORAL' }],
      });

    // 5. Verify exact multi-batch COGS & Gross Profit
    const profitRes = await request(app)
      .get('/api/v1/store/profit?preset=THIS_MONTH')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(profitRes.status).toBe(200);
    expect(profitRes.body.data.summary.totalUnitsSold).toBe(8);
    expect(profitRes.body.data.summary.totalSalesRevenue).toBe(2400);
    expect(profitRes.body.data.summary.totalCostOfGoodsSold).toBe(1660);
    expect(profitRes.body.data.summary.grossProfit).toBe(740);

    // Medicine drilldown shows both batches & realized dispensing rows
    const medProfitRes = await request(app)
      .get(`/api/v1/store/profit/medicines/${cefuId}?preset=THIS_MONTH`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(medProfitRes.status).toBe(200);
    expect(medProfitRes.body.data.totals.totalUnitsDispensed).toBe(8);
    expect(medProfitRes.body.data.totals.grossProfit).toBe(740);
    expect(medProfitRes.body.data.batches.length).toBe(2);

    // Reversal / refund of payment -> excluded from realized profit (grossProfit drops back to 0)
    const revRes = await request(app)
      .post(`/api/v1/billing/payments/${payRes.body.data.payment._id}/reverse`)
      .set('Authorization', `Bearer ${admin.token}`)
      .set('Idempotency-Key', 'rev-profit-01')
      .send({ reason: 'Wrong item dispensed refund test' });
    expect([200, 201]).toContain(revRes.status);

    const afterRefundProfit = await request(app)
      .get('/api/v1/store/profit?preset=THIS_MONTH')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(afterRefundProfit.status).toBe(200);
    expect(afterRefundProfit.body.data.summary.totalSalesRevenue).toBe(0);
    expect(afterRefundProfit.body.data.summary.grossProfit).toBe(0);
  });
});
