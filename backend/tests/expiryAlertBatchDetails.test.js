import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import MedicineCategory from '../src/models/MedicineCategory.js';
import Medicine from '../src/models/Medicine.js';
import Supplier from '../src/models/Supplier.js';
import InventoryBatch from '../src/models/InventoryBatch.js';
import { ROLES } from '../src/config/constants.js';

let replset;
let adminToken;
let recToken;
let medA;
let medB;
let batchA;
let batchB;

const addDaysIso = (days) => {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
};

describe('Expiry Alert View Details — Backend Batch Identification, Details, History & RBAC', () => {
  beforeAll(async () => {
    replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectDatabase(replset.getUri());
    await getOrCreateGlobalSettings();

    const passwordHash = await argon2.hash('ExpiryDetails123!');
    const adminUser = await User.create({
      username: 'exp_det_admin',
      usernameNormalized: 'exp_det_admin',
      displayName: 'Clinic Admin',
      role: ROLES.SYSTEM_ADMIN,
      passwordHash,
      isActive: true,
      mustChangePassword: false,
    });
    await User.create({
      username: 'exp_det_rec',
      usernameNormalized: 'exp_det_rec',
      displayName: 'Front Desk',
      role: ROLES.RECEPTIONIST,
      passwordHash,
      isActive: true,
      mustChangePassword: false,
    });

    const [aLogin, rLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ username: 'exp_det_admin', password: 'ExpiryDetails123!' }),
      request(app).post('/api/v1/auth/login').send({ username: 'exp_det_rec', password: 'ExpiryDetails123!' }),
    ]);
    adminToken = aLogin.body.data.accessToken;
    recToken = rLogin.body.data.accessToken;

    const catAbx = await MedicineCategory.create({ code: 'ABX', nameEn: 'Antibiotics', isActive: true });
    const catEndo = await MedicineCategory.create({ code: 'END', nameEn: 'Endocrine', isActive: true });

    const supA = await Supplier.create({
      supplierCode: 'SUP-A1',
      name: 'Addis Pharma Supply',
      contactPerson: 'Dawit Bekele',
      phone: '0911112233',
      address: 'Bole, Addis Ababa',
      isActive: true,
    });
    const supB = await Supplier.create({
      supplierCode: 'SUP-B2',
      name: 'EthioMed Wholesale',
      contactPerson: 'Sara Tadesse',
      phone: '0922334455',
      address: 'Piassa, Addis Ababa',
      isActive: true,
    });

    medA = await Medicine.create({
      sku: 'MED-A-500',
      medicineName: 'Amoxicillin 500mg',
      genericName: 'Amoxicillin',
      strength: '500mg',
      dosageForm: 'CAPSULE',
      category: 'Antibiotics',
      categoryId: catAbx._id,
      unit: 'CAP',
      purchasePrice: 120,
      sellingPrice: 185,
      reorderLevel: 10,
      isActive: true,
      createdBy: adminUser._id,
    });

    medB = await Medicine.create({
      sku: 'MED-B-850',
      medicineName: 'Metformin 850mg',
      genericName: 'Metformin',
      strength: '850mg',
      dosageForm: 'TABLET',
      category: 'Endocrine',
      categoryId: catEndo._id,
      unit: 'TAB',
      purchasePrice: 45,
      sellingPrice: 90,
      reorderLevel: 15,
      isActive: true,
      createdBy: adminUser._id,
    });

    // Create unique batch for Medicine A (critical — expires in 5 days)
    const createA = await request(app)
      .post('/api/v1/store/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        medicineId: String(medA._id),
        supplierId: String(supA._id),
        batchNumber: 'AMX-CRIT-01',
        quantity: 20,
        purchaseCost: 120,
        sellingPrice: 185,
        manufactureDate: addDaysIso(-180),
        expiryDate: addDaysIso(5),
        notes: 'Initial receipt for Medicine A',
      });
    expect(createA.status).toBe(201);
    batchA = await InventoryBatch.findById(createA.body.data.batch.batchId).lean();
    expect(batchA).toBeTruthy();

    // Create unique batch for Medicine B (urgent — expires in 22 days)
    const createB = await request(app)
      .post('/api/v1/store/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        medicineId: String(medB._id),
        supplierId: String(supB._id),
        batchNumber: 'MET-URG-02',
        quantity: 40,
        purchaseCost: 45,
        sellingPrice: 90,
        manufactureDate: addDaysIso(-90),
        expiryDate: addDaysIso(22),
        notes: 'Initial receipt for Medicine B',
      });
    expect(createB.status).toBe(201);
    batchB = await InventoryBatch.findById(createB.body.data.batch.batchId).lean();
    expect(batchB).toBeTruthy();
  }, 60000);

  afterAll(async () => {
    await disconnectDatabase();
    if (replset) await replset.stop();
  });

  it('returns exact medicineId and batchId in expiry alerts and serves isolated, accurate batch details and stock history without mutating quantities', async () => {
    // 1. Fetch Admin expiry alerts
    const alertsRes = await request(app)
      .get('/api/v1/admin/expiry-alerts?limit=10')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(alertsRes.status).toBe(200);
    const items = alertsRes.body.data.items;
    const alertA = items.find((i) => i.batchNumber === 'AMX-CRIT-01');
    const alertB = items.find((i) => i.batchNumber === 'MET-URG-02');
    expect(alertA).toBeTruthy();
    expect(alertB).toBeTruthy();
    expect(String(alertA.batchId)).toBe(String(batchA._id));
    expect(String(alertA.medicineId)).toBe(String(medA._id));
    expect(String(alertB.batchId)).toBe(String(batchB._id));
    expect(String(alertB.medicineId)).toBe(String(medB._id));

    // 2. Fetch details for Medicine A's batch
    const detA = await request(app)
      .get(`/api/v1/store/batches/${alertA.batchId}?medicineId=${alertA.medicineId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detA.status).toBe(200);
    expect(detA.body.data.batch.medicineName).toBe('Amoxicillin 500mg');
    expect(detA.body.data.batch.medicineObjectId).toBe(String(medA._id));
    expect(detA.body.data.batch.medicineCategory).toBe('Antibiotics');
    expect(detA.body.data.batch.batchNumber).toBe('AMX-CRIT-01');
    expect(detA.body.data.batch.expiryStatus).toBe('CRITICAL');
    expect(detA.body.data.batch.remainingQuantity).toBe(20);
    expect(detA.body.data.batch.receivedQuantity).toBe(20);
    expect(detA.body.data.batch.availableQuantity).toBe(20);
    expect(detA.body.data.batch.purchasePrice).toBe(120);
    expect(detA.body.data.batch.totalPurchaseValueAtRisk).toBe(2400);
    expect(detA.body.data.batch.sellingPrice).toBe(185);
    expect(detA.body.data.batch.supplier.name).toBe('Addis Pharma Supply');
    expect(detA.body.data.batch.branch).toBe('Main Clinic Store');
    expect(detA.body.data.stockHistory.length).toBeGreaterThanOrEqual(1);
    expect(detA.body.data.stockHistory.every((tx) => String(tx.batchId) === String(batchA._id))).toBe(true);

    // 3. Fetch details for Medicine B's batch (must NOT show Medicine A data)
    const detB = await request(app)
      .get(`/api/v1/store/batches/${alertB.batchId}?medicineId=${alertB.medicineId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detB.status).toBe(200);
    expect(detB.body.data.batch.medicineName).toBe('Metformin 850mg');
    expect(detB.body.data.batch.medicineObjectId).toBe(String(medB._id));
    expect(detB.body.data.batch.batchNumber).toBe('MET-URG-02');
    expect(detB.body.data.batch.expiryStatus).toBe('URGENT');
    expect(detB.body.data.batch.remainingQuantity).toBe(40);
    expect(detB.body.data.batch.purchasePrice).toBe(45);
    expect(detB.body.data.batch.totalPurchaseValueAtRisk).toBe(1800);
    expect(detB.body.data.batch.supplier.name).toBe('EthioMed Wholesale');
    expect(detB.body.data.stockHistory.every((tx) => String(tx.batchId) === String(batchB._id))).toBe(true);

    // 4. Verify read-only: opening details did not alter quantities in DB
    const dbA = await InventoryBatch.findById(batchA._id).lean();
    const dbB = await InventoryBatch.findById(batchB._id).lean();
    expect(dbA.remainingQuantity).toBe(20);
    expect(dbB.remainingQuantity).toBe(40);

    // 5. Security & validation checks:
    // Non-admin role is blocked (403)
    const forbiddenRes = await request(app)
      .get(`/api/v1/store/batches/${batchA._id}`)
      .set('Authorization', `Bearer ${recToken}`);
    expect(forbiddenRes.status).toBe(403);

    // Mismatched medicineId returns 404 (prevents cross-medicine spoofing)
    const mismatchRes = await request(app)
      .get(`/api/v1/store/batches/${batchA._id}?medicineId=${medB._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(mismatchRes.status).toBe(404);

    // Non-existent ObjectId returns 404
    const missingId = new mongoose.Types.ObjectId();
    const notFoundRes = await request(app)
      .get(`/api/v1/store/batches/${missingId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(notFoundRes.status).toBe(404);

    // Malformed batchId returns 400
    const badIdRes = await request(app)
      .get('/api/v1/store/batches/not-a-valid-object-id')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badIdRes.status).toBe(400);

    // 6. Verify STOCK_ALERTS availability filter returns out-of-stock / critical / low-stock medicines cleanly
    const stockAlertsRes = await request(app)
      .get('/api/v1/store/medicines?availability=STOCK_ALERTS&status=ALL&category=ALL&limit=100')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(stockAlertsRes.status).toBe(200);
    expect(Array.isArray(stockAlertsRes.body.data.medicines)).toBe(true);
  });
});
