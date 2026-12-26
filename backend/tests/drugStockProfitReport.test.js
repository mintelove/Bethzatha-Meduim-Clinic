import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import ExcelJS from 'exceljs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import MedicineCategory from '../src/models/MedicineCategory.js';
import Medicine from '../src/models/Medicine.js';
import Supplier from '../src/models/Supplier.js';
import InventoryBatch from '../src/models/InventoryBatch.js';
import StockTransaction from '../src/models/StockTransaction.js';
import Invoice from '../src/models/Invoice.js';
import Payment from '../src/models/Payment.js';
import Prescription from '../src/models/Prescription.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import { ROLES, VISIT_STATUSES } from '../src/config/constants.js';

let replSet;
const users = {};
const tokens = {};
let supplier;
let meds = {};

const TEST_PWD = 'DrugProfit123!';

const loginAs = async (username) => {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ username, password: TEST_PWD });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
};

const createPurchaseBatch = async ({ medicineId, batchNumber, quantity, purchaseCost, sellingPrice, expiryDate, branch }) => {
  const res = await request(app)
    .post('/api/v1/store/purchases')
    .set('Authorization', `Bearer ${tokens.admin}`)
    .send({
      supplierId: String(supplier._id),
      purchaseDate: new Date().toISOString(),
      receivedDate: new Date().toISOString(),
      items: [
        {
          medicineId: String(medicineId),
          batchNumber,
          quantity,
          purchaseCost,
          sellingPrice,
          expiryDate,
        },
      ],
    });
  expect(res.status).toBe(201);
  const batchId = res.body.data.purchase.items[0].batchId;
  if (branch) {
    await InventoryBatch.findByIdAndUpdate(batchId, { $set: { branch } });
  }
  return batchId;
};

const makeWalkInSale = async ({ items, idempotencyKey }) => {
  const res = await request(app)
    .post('/api/v1/store/pos/sales')
    .set('Authorization', `Bearer ${tokens.rec}`)
    .set('Idempotency-Key', idempotencyKey)
    .send({
      customerType: 'WALK_IN',
      walkInCustomerName: 'Test Customer',
      paymentMethod: 'CASH',
      items,
    });
  expect(res.status).toBe(201);
  return res.body.data;
};

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDatabase(replSet.getUri());
  const settings = await getOrCreateGlobalSettings();
  settings.currency = 'ETB';
  settings.timezone = 'Africa/Addis_Ababa';
  await settings.save();

  const pwHash = await argon2.hash(TEST_PWD);
  const defs = [
    { key: 'admin', username: 'dp_admin', displayName: 'Profit Admin', role: ROLES.SYSTEM_ADMIN },
    { key: 'rec', username: 'dp_rec', displayName: 'Profit Cashier', role: ROLES.RECEPTIONIST },
    { key: 'opd', username: 'dp_opd', displayName: 'Profit Doctor', role: ROLES.OPD_DOCTOR },
    { key: 'lab', username: 'dp_lab', displayName: 'Profit Lab', role: ROLES.LABORATORY },
  ];

  for (const d of defs) {
    const u = await User.create({
      username: d.username,
      usernameNormalized: d.username.toLowerCase(),
      displayName: d.displayName,
      role: d.role,
      passwordHash: pwHash,
      isActive: true,
      mustChangePassword: false,
    });
    users[d.key] = u;
    tokens[d.key] = await loginAs(d.username);
  }

  const [catAnalgesic, catAntibiotic] = await MedicineCategory.insertMany([
    { code: 'ANALGESIC', nameEn: 'Analgesic', isActive: true },
    { code: 'ANTIBIOTIC', nameEn: 'Antibiotic', isActive: true },
  ]);

  supplier = await Supplier.create({
    supplierCode: 'SUP-DP-01',
    name: 'Ethio Pharma Supply',
    phone: '+251111223344',
    isActive: true,
  });

  meds.paracetamol = await Medicine.create({
    sku: 'MED-PARA-500',
    genericName: 'Paracetamol',
    medicineName: 'Paracetamol',
    strength: '500mg',
    dosageForm: 'TABLET',
    categoryId: catAnalgesic._id,
    category: 'Analgesic',
    unit: 'TAB',
    purchasePrice: 300,
    sellingPrice: 400,
    reorderLevel: 5,
    isActive: true,
  });

  meds.amoxicillin = await Medicine.create({
    sku: 'MED-AMOX-500',
    genericName: 'Amoxicillin',
    medicineName: 'Amoxicillin',
    strength: '500mg',
    dosageForm: 'CAPSULE',
    categoryId: catAntibiotic._id,
    category: 'Antibiotic',
    unit: 'CAP',
    purchasePrice: 250,
    sellingPrice: 350,
    reorderLevel: 5,
    isActive: true,
  });

  meds.ibuprofen = await Medicine.create({
    sku: 'MED-IBU-400',
    genericName: 'Ibuprofen',
    medicineName: 'Ibuprofen',
    strength: '400mg',
    dosageForm: 'TABLET',
    categoryId: catAnalgesic._id,
    category: 'Analgesic',
    unit: 'TAB',
    purchasePrice: 200,
    sellingPrice: 300,
    reorderLevel: 5,
    isActive: true,
  });

  meds.multibatch = await Medicine.create({
    sku: 'MED-AZITH-500',
    genericName: 'Azithromycin',
    medicineName: 'Azithromycin',
    strength: '500mg',
    dosageForm: 'TABLET',
    categoryId: catAntibiotic._id,
    category: 'Antibiotic',
    unit: 'PACK',
    purchasePrice: 220,
    sellingPrice: 350,
    reorderLevel: 5,
    isActive: true,
  });

  meds.breakeven = await Medicine.create({
    sku: 'MED-ORS-01',
    genericName: 'ORS Sachet',
    medicineName: 'ORS Sachet',
    strength: '20g',
    dosageForm: 'OTHER',
    categoryId: catAnalgesic._id,
    category: 'Analgesic',
    unit: 'PACK',
    purchasePrice: 300,
    sellingPrice: 300,
    reorderLevel: 5,
    isActive: true,
  });

  meds.lossDrug = await Medicine.create({
    sku: 'MED-LOSS-01',
    genericName: 'Discounted Syrup',
    medicineName: 'Discounted Syrup',
    strength: '100ml',
    dosageForm: 'SYRUP',
    categoryId: catAntibiotic._id,
    category: 'Antibiotic',
    unit: 'BOTTLE',
    purchasePrice: 350,
    sellingPrice: 300,
    reorderLevel: 5,
    isActive: true,
  });
}, 60000);

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) await replSet.stop();
});

describe('Drug Stock Profit Report — Profit Gain from Drug Stock (End-to-End)', () => {
  it('1. Calculates exact profit for Paracetamol (500), Amoxicillin (300), Ibuprofen (200) = 1,000 ETB and excludes unsold stock / purchases', async () => {
    const expFuture = '2028-06-30';
    // Stock-in purchases (20 units each) — must NOT count as revenue or profit until sold
    await createPurchaseBatch({
      medicineId: meds.paracetamol._id,
      batchNumber: 'PARA-B1',
      quantity: 20,
      purchaseCost: 300,
      sellingPrice: 400,
      expiryDate: expFuture,
      branch: 'Main Clinic',
    });
    await createPurchaseBatch({
      medicineId: meds.amoxicillin._id,
      batchNumber: 'AMOX-B1',
      quantity: 20,
      purchaseCost: 250,
      sellingPrice: 350,
      expiryDate: expFuture,
      branch: 'Main Clinic',
    });
    await createPurchaseBatch({
      medicineId: meds.ibuprofen._id,
      batchNumber: 'IBU-B1',
      quantity: 20,
      purchaseCost: 200,
      sellingPrice: 300,
      expiryDate: expFuture,
      branch: 'Main Clinic',
    });

    // Before any sales -> 0 revenue, 0 cost, 0 profit (unsold inventory & purchases excluded)
    const beforeRes = await request(app)
      .get('/api/v1/admin/reports/drug-stock-profit?preset=TODAY')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(beforeRes.status).toBe(200);
    expect(beforeRes.body.data.report.summary.totalDrugSalesRevenue).toBe(0);
    expect(beforeRes.body.data.report.summary.totalDrugPurchaseCost).toBe(0);
    expect(beforeRes.body.data.report.summary.profitGainFromDrugStock).toBe(0);

    // Sell Paracetamol x5 (rev 2000, cost 1500, profit 500)
    await makeWalkInSale({
      items: [{ medicineId: String(meds.paracetamol._id), quantity: 5 }],
      idempotencyKey: 'dp-sale-para-1',
    });
    // Sell Amoxicillin x3 (rev 1050, cost 750, profit 300)
    await makeWalkInSale({
      items: [{ medicineId: String(meds.amoxicillin._id), quantity: 3 }],
      idempotencyKey: 'dp-sale-amox-1',
    });
    // Sell Ibuprofen x2 (rev 600, cost 400, profit 200)
    await makeWalkInSale({
      items: [{ medicineId: String(meds.ibuprofen._id), quantity: 2 }],
      idempotencyKey: 'dp-sale-ibu-1',
    });

    const res = await request(app)
      .get('/api/v1/admin/reports/drug-stock-profit?preset=TODAY')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(200);
    const { summary, transactions } = res.body.data.report;

    expect(summary.totalDrugSalesRevenue).toBe(3650);
    expect(summary.totalDrugPurchaseCost).toBe(2650);
    expect(summary.profitGainFromDrugStock).toBe(1000);
    expect(summary.profitGainFromDrugStock).toBe(summary.totalDrugSalesRevenue - summary.totalDrugPurchaseCost);
    expect(summary.totalQuantitySold).toBe(10);
    expect(summary.completedTransactionsCount).toBe(3);
    expect(transactions).toHaveLength(3);

    const paraRow = transactions.find((r) => r.batchNumber === 'PARA-B1');
    expect(paraRow.totalSellingRevenue).toBe(2000);
    expect(paraRow.totalPurchaseCost).toBe(1500);
    expect(paraRow.profitGain).toBe(500);
    expect(paraRow.profitState).toBe('PROFIT');
  });

  it('2. Handles multi-batch FEFO deductions with distinct batch costs and preserves historical profit after price changes', async () => {
    // Batch A expires sooner (2027-06-30), cost 220 ETB, qty 2
    const batchAId = await createPurchaseBatch({
      medicineId: meds.multibatch._id,
      batchNumber: 'AZ-BATCH-A',
      quantity: 2,
      purchaseCost: 220,
      sellingPrice: 350,
      expiryDate: '2027-06-30',
      branch: 'Main Clinic',
    });
    // Batch B expires later (2028-06-30), cost 280 ETB, qty 5
    const batchBId = await createPurchaseBatch({
      medicineId: meds.multibatch._id,
      batchNumber: 'AZ-BATCH-B',
      quantity: 5,
      purchaseCost: 280,
      sellingPrice: 350,
      expiryDate: '2028-06-30',
      branch: 'Main Clinic',
    });

    // Sell qty 4 -> FEFO deducts 2 from Batch A (profit 260) + 2 from Batch B (profit 140) = 400 ETB
    await makeWalkInSale({
      items: [{ medicineId: String(meds.multibatch._id), quantity: 4 }],
      idempotencyKey: 'dp-sale-multibatch-1',
    });

    // Now change Medicine & InventoryBatch purchase prices retroactively to 999 ETB!
    await Medicine.findByIdAndUpdate(meds.multibatch._id, { $set: { purchasePrice: 999, sellingPrice: 1200 } });
    await InventoryBatch.updateMany(
      { _id: { $in: [batchAId, batchBId] } },
      { $set: { unitCost: 999, sellingPrice: 1200 } }
    );

    const res = await request(app)
      .get('/api/v1/admin/reports/drug-stock-profit?preset=TODAY&drugName=Azithromycin')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(200);
    const { summary, transactions } = res.body.data.report;

    expect(transactions).toHaveLength(2);
    expect(transactions.every((t) => t.isMultiBatchSplit)).toBe(true);
    expect(summary.totalDrugSalesRevenue).toBe(1400);
    expect(summary.totalDrugPurchaseCost).toBe(1000); // 2*220 + 2*280 = 440 + 560 = 1000
    expect(summary.profitGainFromDrugStock).toBe(400); // Historical cost preserved!
    expect(summary.completedTransactionsCount).toBe(1); // 1 distinct sale transaction across 2 batches
    expect(summary.completedBatchLinesCount).toBe(2);
  });

  it('3. Accurately classifies Zero-Profit (Break-even) and Loss transactions and supports Branch, Category & Date filters', async () => {
    await createPurchaseBatch({
      medicineId: meds.breakeven._id,
      batchNumber: 'ORS-BR2',
      quantity: 10,
      purchaseCost: 300,
      sellingPrice: 300,
      expiryDate: '2028-06-30',
      branch: 'Branch 2',
    });
    await createPurchaseBatch({
      medicineId: meds.lossDrug._id,
      batchNumber: 'LOSS-BR2',
      quantity: 10,
      purchaseCost: 350,
      sellingPrice: 300,
      expiryDate: '2028-06-30',
      branch: 'Branch 2',
    });

    await makeWalkInSale({
      items: [{ medicineId: String(meds.breakeven._id), quantity: 2 }],
      idempotencyKey: 'dp-sale-breakeven-1',
    });
    await makeWalkInSale({
      items: [{ medicineId: String(meds.lossDrug._id), quantity: 2 }],
      idempotencyKey: 'dp-sale-loss-1',
    });

    // Filter strictly to Branch 2
    const br2Res = await request(app)
      .get('/api/v1/admin/reports/drug-stock-profit?preset=TODAY&branch=Branch%202')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(br2Res.status).toBe(200);
    const { summary, transactions } = br2Res.body.data.report;

    expect(transactions).toHaveLength(2);
    expect(summary.zeroProfitCount).toBe(1);
    expect(summary.lossCount).toBe(1);
    expect(summary.totalLossAmount).toBe(100);
    expect(summary.totalDrugSalesRevenue).toBe(1200); // 600 + 600
    expect(summary.totalDrugPurchaseCost).toBe(1300); // 600 + 700
    expect(summary.profitGainFromDrugStock).toBe(-100);

    const beRow = transactions.find((r) => r.batchNumber === 'ORS-BR2');
    const lossRow = transactions.find((r) => r.batchNumber === 'LOSS-BR2');
    expect(beRow.profitState).toBe('ZERO_PROFIT');
    expect(beRow.profitGain).toBe(0);
    expect(lossRow.profitState).toBe('LOSS');
    expect(lossRow.profitGain).toBe(-100);

    // Date filter: YESTERDAY should return 0 records (all sales occurred today)
    const yesterdayRes = await request(app)
      .get('/api/v1/admin/reports/drug-stock-profit?preset=YESTERDAY')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(yesterdayRes.status).toBe(200);
    expect(yesterdayRes.body.data.report.transactions).toHaveLength(0);
    expect(yesterdayRes.body.data.report.summary.profitGainFromDrugStock).toBe(0);
  });

  it('4. Excludes Refunded and Cancelled transactions from positive profit and reverses profit accurately', async () => {
    const saleToRefund = await makeWalkInSale({
      items: [{ medicineId: String(meds.paracetamol._id), quantity: 2 }],
      idempotencyKey: 'dp-sale-refund-1',
    });

    // Reverse the payment via Billing refund API
    const reverseRes = await request(app)
      .post(`/api/v1/billing/payments/${saleToRefund.payment._id}/reverse`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .set('Idempotency-Key', 'dp-refund-exec-1')
      .send({ reason: 'Customer returned unopened medicine' });
    expect(reverseRes.status).toBe(201);

    // Also create a cancelled prescription dispensing record
    const patient = await Patient.create({
      patientCode: 'BMC-DPCAN1',
      fullName: 'Cancelled Rx Patient',
      fullNameNormalized: 'cancelled rx patient',
      sex: 'MALE',
      ageYears: 30,
      phone: '+251911999111',
      address: 'Addis Ababa',
      qrPayloadHash: 'hash-dp-can-1',
      registeredBy: users.rec._id,
      updatedBy: users.rec._id,
    });
    const visit = await PatientVisit.create({
      visitNumber: 'VIS-DP-CAN1',
      patientId: patient._id,
      visitDateBucket: '2026-12-25',
      tokenNumber: 99,
      status: VISIT_STATUSES.COMPLETED,
      assignedDoctorId: users.opd._id,
      registeredBy: users.rec._id,
    });
    const cancelledRx = await Prescription.create({
      prescriptionNumber: 'RX-DP-CAN-0001',
      visitId: visit._id,
      patientId: patient._id,
      doctorId: users.opd._id,
      dispenseStatus: 'CANCELLED',
      paymentStatus: 'UNPAID',
    });
    const paraBatch = await InventoryBatch.findOne({ batchNumber: 'PARA-B1' }).lean();
    await StockTransaction.create({
      transactionNumber: 'STK-DP-CAN-0001',
      medicineId: meds.paracetamol._id,
      batchId: paraBatch._id,
      transactionType: 'DISPENSING',
      previousQuantity: 10,
      quantityChange: -3,
      newQuantity: 7,
      unitCostSnapshot: 300,
      costDataStatus: 'RECORDED',
      sellingPriceSnapshot: 400,
      batchNumberSnapshot: 'PARA-B1',
      branch: 'Main Clinic',
      referenceType: 'Prescription',
      referenceId: cancelledRx._id.toString(),
      referenceNumber: cancelledRx.prescriptionNumber,
      responsibleUserId: users.rec._id,
      occurredAt: new Date(),
    });

    // Query Refunded & Cancelled rows
    const refundedRes = await request(app)
      .get('/api/v1/admin/reports/drug-stock-profit?preset=TODAY&status=REFUNDED')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(refundedRes.status).toBe(200);
    expect(refundedRes.body.data.report.transactions).toHaveLength(1);
    expect(refundedRes.body.data.report.transactions[0].includedInProfitTotals).toBe(false);
    expect(refundedRes.body.data.report.transactions[0].reversedProfitAmount).toBe(-200);
    expect(refundedRes.body.data.report.summary.profitGainFromDrugStock).toBe(0);

    const cancelledRes = await request(app)
      .get('/api/v1/admin/reports/drug-stock-profit?preset=TODAY&status=CANCELLED')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(cancelledRes.status).toBe(200);
    expect(cancelledRes.body.data.report.transactions).toHaveLength(1);
    expect(cancelledRes.body.data.report.transactions[0].includedInProfitTotals).toBe(false);
    expect(cancelledRes.body.data.report.summary.profitGainFromDrugStock).toBe(0);
  });

  it('5. Flags missing historical cost data transparently without inventing profit and safely migrates only verifiable Purchase batches', async () => {
    // Unverifiable legacy batch (NO Purchase record)
    const unverifiedBatch = await InventoryBatch.create({
      medicineId: meds.ibuprofen._id,
      batchNumber: 'LEGACY-NOCOST',
      initialQuantity: 10,
      remainingQuantity: 8,
      unitCost: 0,
      sellingPrice: 300,
      isVerified: false,
      status: 'ACTIVE',
      branch: 'Main Clinic',
    });
    const invMissing = await Invoice.create({
      invoiceNumber: 'INV-DP-MISS-1',
      invoiceCategory: 'PHARMACY_WALK_IN',
      subtotalAmount: 600,
      totalAmount: 600,
      paidAmount: 600,
      balanceAmount: 0,
      status: 'PAID',
      createdBy: users.rec._id,
    });
    await Payment.create({
      paymentNumber: 'PAY-DP-MISS-1',
      invoiceId: invMissing._id,
      amount: 600,
      paymentMethod: 'CASH',
      status: 'COMPLETED',
      collectedBy: users.rec._id,
      idempotencyKey: 'pay-dp-miss-1',
    });
    await StockTransaction.create({
      transactionNumber: 'STK-DP-MISS-1',
      medicineId: meds.ibuprofen._id,
      batchId: unverifiedBatch._id,
      transactionType: 'DISPENSING',
      previousQuantity: 10,
      quantityChange: -2,
      newQuantity: 8,
      unitCostSnapshot: null,
      costDataStatus: 'MISSING',
      sellingPriceSnapshot: 300,
      batchNumberSnapshot: 'LEGACY-NOCOST',
      branch: 'Main Clinic',
      referenceType: 'WalkInSale',
      referenceId: invMissing._id.toString(),
      referenceNumber: invMissing.invoiceNumber,
      responsibleUserId: users.rec._id,
      occurredAt: new Date(),
    });

    // Legacy tx on a batch WITH an immutable Purchase record (AMOX-B1 = 250 ETB)
    const amoxBatch = await InventoryBatch.findOne({ batchNumber: 'AMOX-B1' }).lean();
    const invBackfill = await Invoice.create({
      invoiceNumber: 'INV-DP-BACKFILL-1',
      invoiceCategory: 'PHARMACY_WALK_IN',
      subtotalAmount: 350,
      totalAmount: 350,
      paidAmount: 350,
      balanceAmount: 0,
      status: 'PAID',
      createdBy: users.rec._id,
    });
    await Payment.create({
      paymentNumber: 'PAY-DP-BACKFILL-1',
      invoiceId: invBackfill._id,
      amount: 350,
      paymentMethod: 'CASH',
      status: 'COMPLETED',
      collectedBy: users.rec._id,
      idempotencyKey: 'pay-dp-backfill-1',
    });
    await StockTransaction.create({
      transactionNumber: 'STK-DP-BACKFILL-1',
      medicineId: meds.amoxicillin._id,
      batchId: amoxBatch._id,
      transactionType: 'DISPENSING',
      previousQuantity: 15,
      quantityChange: -1,
      newQuantity: 14,
      unitCostSnapshot: null,
      costDataStatus: 'MISSING',
      sellingPriceSnapshot: 350,
      batchNumberSnapshot: 'AMOX-B1',
      branch: 'Main Clinic',
      referenceType: 'WalkInSale',
      referenceId: invBackfill._id.toString(),
      referenceNumber: invBackfill.invoiceNumber,
      responsibleUserId: users.rec._id,
      occurredAt: new Date(),
    });

    // Before migration: both appear as Missing Cost Data and are excluded from realized profit math
    const beforeMig = await request(app)
      .get('/api/v1/admin/reports/drug-stock-profit?preset=TODAY')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(beforeMig.status).toBe(200);
    const sBefore = beforeMig.body.data.report.summary;
    expect(sBefore.missingCostTransactionsCount).toBe(2);
    expect(sBefore.profitGainFromDrugStock).toBe(
      Number((sBefore.totalDrugSalesRevenue - sBefore.totalDrugPurchaseCost).toFixed(2))
    );

    // Dry run migration preview
    const dryRes = await request(app)
      .post('/api/v1/admin/reports/drug-stock-profit/migrate-costs')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ dryRun: true });
    expect(dryRes.status).toBe(200);
    expect(dryRes.body.data.backfillableFromPurchaseCount).toBe(1);
    expect(dryRes.body.data.unverifiedMissingCostCount).toBe(1);

    // Execute safe migration -> backfills AMOX-B1 (250 ETB) ONLY; keeps LEGACY-NOCOST as MISSING
    const execRes = await request(app)
      .post('/api/v1/admin/reports/drug-stock-profit/migrate-costs')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ dryRun: false });
    expect(execRes.status).toBe(200);
    expect(execRes.body.data.backfilledCount).toBe(1);
    expect(execRes.body.data.markedMissingCount).toBe(1);

    const afterMig = await request(app)
      .get('/api/v1/admin/reports/drug-stock-profit?preset=TODAY')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(afterMig.status).toBe(200);
    expect(afterMig.body.data.report.summary.missingCostTransactionsCount).toBe(1);
    const backfilledRow = afterMig.body.data.report.transactions.find((r) => r.transactionId === 'STK-DP-BACKFILL-1');
    const stillMissingRow = afterMig.body.data.report.transactions.find((r) => r.transactionId === 'STK-DP-MISS-1');
    expect(backfilledRow.costDataStatus).toBe('BACKFILLED_FROM_BATCH');
    expect(backfilledRow.purchasePricePerUnit).toBe(250);
    expect(backfilledRow.profitGain).toBe(100);
    expect(stillMissingRow.hasCostData).toBe(false);
    expect(stillMissingRow.profitGain).toBeNull();
  });

  it('6. Generates valid Excel (.xlsx) and PDF (.pdf) exports whose totals match the JSON report 1:1', async () => {
    const jsonRes = await request(app)
      .get('/api/v1/admin/reports/drug-stock-profit?preset=TODAY')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(jsonRes.status).toBe(200);
    const expectedProfit = jsonRes.body.data.report.summary.profitGainFromDrugStock;

    // Excel export
    const xlsxRes = await request(app)
      .get('/api/v1/admin/reports/drug-stock-profit?preset=TODAY&format=xlsx')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .responseType('blob');
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml.sheet');

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxRes.body);
    const sheetNames = wb.worksheets.map((w) => w.name);
    expect(sheetNames).toContain('Profit Gain Summary');
    expect(sheetNames).toContain('Drug Profit Transactions');

    const sumSheet = wb.getWorksheet('Profit Gain Summary');
    let foundProfitVal = null;
    sumSheet.eachRow((row) => {
      if (row.getCell(1).value === 'Profit Gain from Drug Stock') {
        foundProfitVal = Number(row.getCell(2).value);
      }
    });
    expect(foundProfitVal).toBe(expectedProfit);

    // PDF export
    const pdfRes = await request(app)
      .get('/api/v1/admin/reports/drug-stock-profit?preset=TODAY&format=pdf')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .responseType('blob');
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRes.body).subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('7. Enforces strict Admin-only RBAC — blocks Receptionist, OPD Doctor, and Laboratory users', async () => {
    for (const roleKey of ['rec', 'opd', 'lab']) {
      const getRes = await request(app)
        .get('/api/v1/admin/reports/drug-stock-profit')
        .set('Authorization', `Bearer ${tokens[roleKey]}`);
      expect(getRes.status).toBe(403);

      const migRes = await request(app)
        .post('/api/v1/admin/reports/drug-stock-profit/migrate-costs')
        .set('Authorization', `Bearer ${tokens[roleKey]}`)
        .send({ dryRun: true });
      expect(migRes.status).toBe(403);
    }
  });
});
