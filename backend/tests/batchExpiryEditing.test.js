import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import MedicineCategory from '../src/models/MedicineCategory.js';
import Medicine from '../src/models/Medicine.js';
import Supplier from '../src/models/Supplier.js';
import InventoryBatch from '../src/models/InventoryBatch.js';
import AuditLog from '../src/models/AuditLog.js';
import StockTransaction from '../src/models/StockTransaction.js';
import { ROLES } from '../src/config/constants.js';

let replset;
let adminToken;
let recToken;
let medicine;
let supplier;

const addDaysIso = (days) => {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
};

describe('Admin Batch Expiry Date Editing, RBAC, Audit Trail & Dashboard Expiry Alert Recalculation', () => {
  beforeAll(async () => {
    replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectDatabase(replset.getUri());
    await getOrCreateGlobalSettings();

    const passwordHash = await argon2.hash('BatchTest123!');
    const adminUser = await User.create({
      username: 'batch_admin',
      usernameNormalized: 'batch_admin',
      displayName: 'Clinic Admin',
      role: ROLES.SYSTEM_ADMIN,
      passwordHash,
      isActive: true,
      mustChangePassword: false,
    });
    await User.create({
      username: 'batch_rec',
      usernameNormalized: 'batch_rec',
      displayName: 'Front Desk',
      role: ROLES.RECEPTIONIST,
      passwordHash,
      isActive: true,
      mustChangePassword: false,
    });

    const [aLogin, rLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ username: 'batch_admin', password: 'BatchTest123!' }),
      request(app).post('/api/v1/auth/login').send({ username: 'batch_rec', password: 'BatchTest123!' }),
    ]);
    adminToken = aLogin.body.data.accessToken;
    recToken = rLogin.body.data.accessToken;

    const cat = await MedicineCategory.create({
      code: 'ABX',
      nameEn: 'Antibiotics',
      isActive: true,
    });

    medicine = await Medicine.create({
      sku: 'MED-AMOX-500',
      medicineName: 'Amoxicillin 500mg',
      genericName: 'Amoxicillin',
      strength: '500mg',
      dosageForm: 'CAPSULE',
      category: 'Antibiotics',
      categoryId: cat._id,
      unit: 'CAP',
      purchasePrice: 120,
      sellingPrice: 180,
      reorderLevel: 10,
      isActive: true,
      createdBy: adminUser._id,
    });

    supplier = await Supplier.create({
      supplierCode: 'SUP-001',
      name: 'Addis Pharma Supply',
      phone: '0911001122',
      isActive: true,
    });
  }, 60000);

  afterAll(async () => {
    await disconnectDatabase();
    if (replset) await replset.stop();
  });

  it('creates batch, edits expiry date without duplicating or altering qty/price, logs audit trail, enforces RBAC, and recalculates expiry alerts live', async () => {
    const soonExpiry = addDaysIso(15); // within default 2-month alert window
    const farFutureExpiry = addDaysIso(730); // ~2 years ahead (outside alert window)
    const pastExpiry = addDaysIso(-10); // expired

    // 1. Create a medicine batch expiring in 15 days
    const createRes = await request(app)
      .post('/api/v1/store/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        medicineId: medicine._id.toString(),
        supplierId: supplier._id.toString(),
        batchNumber: 'AMX-2026-01',
        quantity: 25,
        purchaseCost: 120,
        sellingPrice: 180,
        expiryDate: soonExpiry,
      });
    expect(createRes.status).toBe(201);

    const batchesBefore = await InventoryBatch.find({ medicineId: medicine._id }).lean();
    expect(batchesBefore).toHaveLength(1);
    const batchId = batchesBefore[0]._id.toString();
    expect(new Date(batchesBefore[0].expiryDate).toISOString().slice(0, 10)).toBe(soonExpiry);

    // 2. Verify Admin Dashboard Expiry Alerts detects the batch initially
    const alertsBefore = await request(app)
      .get('/api/v1/admin/expiry-alerts')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(alertsBefore.status).toBe(200);
    expect(alertsBefore.body.data.summary.totalAlertBatchesCount).toBe(1);

    // 3. RBAC: Non-admin (Receptionist) cannot edit batch expiry
    const forbidRes = await request(app)
      .patch(`/api/v1/store/batches/${batchId}`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ expiryDate: farFutureExpiry });
    expect(forbidRes.status).toBe(403);

    // 4. Validation: Invalid expiry date rejected
    const badDateRes = await request(app)
      .patch(`/api/v1/store/batches/${batchId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expiryDate: 'not-a-date' });
    expect(badDateRes.status).toBe(400);

    // 5. Admin edits ONLY the expiry date to far future (outside alert window)
    const editRes = await request(app)
      .patch(`/api/v1/store/batches/${batchId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        expiryDate: farFutureExpiry,
        reason: 'Corrected carton expiry date after physical check',
      });
    expect(editRes.status).toBe(200);
    const updated = editRes.body.data.batch;
    expect(updated._id).toBe(batchId);
    expect(new Date(updated.expiryDate).toISOString().slice(0, 10)).toBe(farFutureExpiry);
    expect(updated.remainingQuantity).toBe(25); // Unchanged!
    expect(updated.unitCost).toBe(120); // Unchanged!
    expect(updated.status).toBe('ACTIVE');
    expect(updated.isExpired).toBe(false);
    expect(updated.isNearExpiry).toBe(false);

    // 6. Verify batch was NOT duplicated in MongoDB and persisted on reload
    const batchesAfter = await InventoryBatch.find({ medicineId: medicine._id }).lean();
    expect(batchesAfter).toHaveLength(1);
    expect(batchesAfter[0]._id.toString()).toBe(batchId);
    expect(new Date(batchesAfter[0].expiryDate).toISOString().slice(0, 10)).toBe(farFutureExpiry);

    // 7. Verify Audit Trail recorded previousExpiryDate -> newExpiryDate + medicineName + admin
    const auditEntry = await AuditLog.findOne({ action: 'BATCH_UPDATED', entityId: batchesAfter[0]._id }).lean();
    expect(auditEntry).toBeTruthy();
    expect(auditEntry.metadata.medicineName).toContain('Amoxicillin');
    expect(auditEntry.metadata.previousExpiryDate.slice(0, 10)).toBe(soonExpiry);
    expect(auditEntry.metadata.newExpiryDate.slice(0, 10)).toBe(farFutureExpiry);
    expect(auditEntry.metadata.reason).toContain('Corrected carton expiry date');

    // 8. Verify Admin Dashboard Expiry Alerts recalculated and cleared the outdated alert!
    const alertsAfterFuture = await request(app)
      .get('/api/v1/admin/expiry-alerts')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(alertsAfterFuture.status).toBe(200);
    expect(alertsAfterFuture.body.data.summary.totalAlertBatchesCount).toBe(0);

    // 9. Edit expiry date to a past date -> immediately flags as EXPIRED in alerts
    const expireRes = await request(app)
      .patch(`/api/v1/store/batches/${batchId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expiryDate: pastExpiry });
    expect(expireRes.status).toBe(200);
    expect(expireRes.body.data.batch.status).toBe('EXPIRED');
    expect(expireRes.body.data.batch.isExpired).toBe(true);

    const alertsAfterPast = await request(app)
      .get('/api/v1/admin/expiry-alerts')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(alertsAfterPast.body.data.summary.expiredBatchesCount).toBe(1);

    // 10. Edit back to valid future date + explicit quantity edit -> creates immutable ADJUSTMENT ledger tx
    const qtyRes = await request(app)
      .patch(`/api/v1/store/batches/${batchId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expiryDate: farFutureExpiry, remainingQuantity: 30, reason: 'Physical stock recount' });
    expect(qtyRes.status).toBe(200);
    expect(qtyRes.body.data.batch.status).toBe('ACTIVE');
    expect(qtyRes.body.data.batch.remainingQuantity).toBe(30);

    const adjTx = await StockTransaction.findOne({
      batchId: batchesAfter[0]._id,
      transactionType: 'ADJUSTMENT',
    }).lean();
    expect(adjTx).toBeTruthy();
    expect(adjTx.quantityChange).toBe(5);
    expect(adjTx.newQuantity).toBe(30);
  });
});
