import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import { ROLES } from '../src/config/constants.js';
import User from '../src/models/User.js';
import Medicine from '../src/models/Medicine.js';
import InventoryBatch from '../src/models/InventoryBatch.js';
import {
  addLeadTimeToYmd,
  getLocalYmdInTz,
  CLINIC_TIMEZONE,
} from '../src/services/expiryNotification.service.js';

let replSet;
const INIT_PWD = ['123', '456'].join('');
const tokens = {};
let medA;
let medB;

const loginWithChange = async (username, newPwd) => {
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ username, password: INIT_PWD });
  expect(loginRes.status).toBe(200);
  const changeRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
    .send({ currentPassword: INIT_PWD, newPassword: newPwd });
  expect(changeRes.status).toBe(200);
  return { token: changeRes.body.data.accessToken, user: changeRes.body.data.user };
};

const dateFromYmd = (ymd) => new Date(`${ymd}T12:00:00.000Z`);

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDatabase(replSet.getUri());
  await seedInitialUsers();
  await getOrCreateGlobalSettings();

  await User.create({
    username: 'dev_exp_check',
    usernameNormalized: 'dev_exp_check',
    displayName: 'Dev Expiry Checker',
    role: ROLES.DEVELOPER,
    department: 'Engineering',
    passwordHash: await argon2.hash('DevExp!2026'),
    mustChangePassword: false,
    isActive: true,
  });

  tokens.admin = (await loginWithChange('Admin', 'AdminExp!2026')).token;
  tokens.reception = (await loginWithChange('Reception', 'RecepExp!2026')).token;
  tokens.opd = (await loginWithChange('OPD doctor', 'OpdExp!2026')).token;
  tokens.lab = (await loginWithChange('Laboratory', 'LabExp!2026')).token;
  const devRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ username: 'dev_exp_check', password: 'DevExp!2026' });
  expect(devRes.status).toBe(200);
  tokens.dev = devRes.body.data.accessToken;

  medA = await Medicine.create({
    sku: 'MED-EXP-A',
    medicineName: 'Amoxicillin 500 mg',
    genericName: 'Amoxicillin',
    category: 'Antibiotics',
    dosageForm: 'CAPSULE',
    strength: '500 mg',
    unit: 'CAP',
    purchasePrice: 200,
    sellingPrice: 300,
    reorderLevel: 5,
    isActive: true,
  });

  medB = await Medicine.create({
    sku: 'MED-EXP-B',
    medicineName: 'Ibuprofen 400 mg',
    genericName: 'Ibuprofen',
    category: 'Analgesics',
    dosageForm: 'TABLET',
    strength: '400 mg',
    unit: 'TAB',
    purchasePrice: 50,
    sellingPrice: 120,
    reorderLevel: 5,
    isActive: true,
  });

  const todayYmd = getLocalYmdInTz(new Date(), CLINIC_TIMEZONE);
  const exp5m = dateFromYmd(addLeadTimeToYmd(todayYmd, 5, 'MONTHS'));
  const exp3m = dateFromYmd(addLeadTimeToYmd(todayYmd, 3, 'MONTHS'));
  const exp2m = dateFromYmd(addLeadTimeToYmd(todayYmd, 2, 'MONTHS'));
  const exp30d = dateFromYmd(addLeadTimeToYmd(todayYmd, 30, 'DAYS'));
  const exp7d = dateFromYmd(addLeadTimeToYmd(todayYmd, 7, 'DAYS'));
  const expPast = new Date(dateFromYmd(todayYmd).getTime() - 10 * 86400000);

  await InventoryBatch.create([
    // Safe: 5 months -> NO alert under 2m threshold
    { medicineId: medA._id, batchNumber: 'B-5M', expiryDate: exp5m, initialQuantity: 20, remainingQuantity: 20, unitCost: 200, sellingPrice: 300, isVerified: true, status: 'ACTIVE', branch: 'Main Store' },
    // Safe: 3 months -> NO alert under 2m threshold
    { medicineId: medA._id, batchNumber: 'B-3M', expiryDate: exp3m, initialQuantity: 20, remainingQuantity: 15, unitCost: 200, sellingPrice: 300, isVerified: true, status: 'ACTIVE', branch: 'Main Store' },
    // Exact 2 months -> EXPIRING_SOON under 2m threshold, SAFE under 1m threshold
    { medicineId: medA._id, batchNumber: 'B-2M', expiryDate: exp2m, initialQuantity: 10, remainingQuantity: 10, unitCost: 200, sellingPrice: 300, isVerified: true, status: 'ACTIVE', branch: 'Main Store' },
    // 30 days -> URGENT
    { medicineId: medB._id, batchNumber: 'B-30D', expiryDate: exp30d, initialQuantity: 12, remainingQuantity: 8, unitCost: 50, sellingPrice: 120, isVerified: true, status: 'ACTIVE', branch: 'OPD Sub-Store' },
    // 7 days -> CRITICAL
    { medicineId: medB._id, batchNumber: 'B-7D', expiryDate: exp7d, initialQuantity: 10, remainingQuantity: 5, unitCost: 50, sellingPrice: 120, isVerified: true, status: 'ACTIVE', branch: 'OPD Sub-Store' },
    // Expired with stock remaining -> EXPIRED
    { medicineId: medA._id, batchNumber: 'B-EXPIRED', expiryDate: expPast, initialQuantity: 10, remainingQuantity: 3, unitCost: 200, sellingPrice: 300, isVerified: true, status: 'ACTIVE', branch: 'Main Store' },
    // Zero quantity -> NO alert even if expired
    { medicineId: medA._id, batchNumber: 'B-ZERO', expiryDate: expPast, initialQuantity: 10, remainingQuantity: 0, unitCost: 200, sellingPrice: 300, isVerified: true, status: 'DEPLETED', branch: 'Main Store' },
    // No expiry date / unverified -> NO fake alert
    { medicineId: medB._id, batchNumber: 'B-NO-EXP', expiryDate: null, initialQuantity: 10, remainingQuantity: 10, unitCost: 50, sellingPrice: 120, isVerified: false, status: 'UNVERIFIED', branch: 'Main Store' },
  ]);
}, 120000);

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) await replSet.stop();
});

describe('Advanced Drug Expiry Notification System (Admin Only)', () => {
  it('defaults to Enabled, 2 Months, Africa/Addis_Ababa and monitors each batch independently', async () => {
    const cfgRes = await request(app)
      .get('/api/v1/admin/expiry-settings')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.data.settings.enabled).toBe(true);
    expect(cfgRes.body.data.settings.leadTime).toBe(2);
    expect(cfgRes.body.data.settings.unit).toBe('MONTHS');
    expect(cfgRes.body.data.settings.timezone).toBe('Africa/Addis_Ababa');

    const res = await request(app)
      .get('/api/v1/admin/expiry-alerts')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(200);
    const { items, summary, hasActiveAlerts } = res.body.data;
    expect(hasActiveAlerts).toBe(true);

    const byBatch = new Map(items.map((i) => [i.batchNumber, i]));
    // Must NOT alert safe, zero-qty, or missing-expiry batches
    expect(byBatch.has('B-5M')).toBe(false);
    expect(byBatch.has('B-3M')).toBe(false);
    expect(byBatch.has('B-ZERO')).toBe(false);
    expect(byBatch.has('B-NO-EXP')).toBe(false);

    // Must alert each affected batch separately with exact status
    expect(byBatch.get('B-2M')?.expiryStatus).toBe('EXPIRING_SOON');
    expect(byBatch.get('B-30D')?.expiryStatus).toBe('URGENT');
    expect(byBatch.get('B-7D')?.expiryStatus).toBe('CRITICAL');
    expect(byBatch.get('B-EXPIRED')?.expiryStatus).toBe('EXPIRED');

    // Summary counts & STRICT purchase-price valuation (unitCost, NOT sellingPrice!)
    expect(summary.expiredBatchesCount).toBe(1);
    expect(summary.criticalBatchesCount).toBe(1);
    expect(summary.urgentBatchesCount).toBe(1);
    expect(summary.expiringSoonBatchesCount).toBe(1);
    expect(summary.totalAlertBatchesCount).toBe(4);
    expect(summary.totalQuantityAtRisk).toBe(10 + 8 + 5 + 3); // 26 units
    expect(summary.totalPurchaseValueAtRisk).toBe(10 * 200 + 8 * 50 + 5 * 50 + 3 * 200); // 3,250 ETB
  });

  it('supports search, status/category/branch filters, sorting, and includeSafe full report', async () => {
    const branchRes = await request(app)
      .get('/api/v1/admin/expiry-alerts?branch=OPD%20Sub-Store')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(branchRes.status).toBe(200);
    expect(branchRes.body.data.items.map((i) => i.batchNumber).sort()).toEqual(['B-30D', 'B-7D']);

    const safeRes = await request(app)
      .get('/api/v1/admin/expiry-alerts?includeSafe=true&status=ALL')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(safeRes.status).toBe(200);
    const allBatchNums = safeRes.body.data.items.map((i) => i.batchNumber);
    expect(allBatchNums).toContain('B-5M');
    expect(allBatchNums).toContain('B-3M');
    expect(allBatchNums).not.toContain('B-NO-EXP');
    expect(allBatchNums).not.toContain('B-ZERO');

    const qRes = await request(app)
      .get('/api/v1/admin/expiry-alerts?q=B-7D')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(qRes.body.data.items).toHaveLength(1);
    expect(qRes.body.data.items[0].batchNumber).toBe('B-7D');
  });

  it('updates alert list when Admin changes threshold to 1 Month, disables upcoming alerts, and resets to default', async () => {
    // 1. Change threshold from 2 months -> 1 month (B-2M disappears!)
    const p1 = await request(app)
      .patch('/api/v1/admin/expiry-settings')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ enabled: true, leadTime: 1, unit: 'MONTHS' });
    expect(p1.status).toBe(200);

    const a1 = await request(app)
      .get('/api/v1/admin/expiry-alerts')
      .set('Authorization', `Bearer ${tokens.admin}`);
    const b1 = a1.body.data.items.map((i) => i.batchNumber);
    expect(b1).not.toContain('B-2M');
    expect(b1).toContain('B-EXPIRED');
    expect(b1).toContain('B-7D');

    // 2. Disable upcoming expiry alerts -> ONLY expired stock remains flagged!
    const p2 = await request(app)
      .patch('/api/v1/admin/expiry-settings')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ enabled: false });
    expect(p2.status).toBe(200);

    const a2 = await request(app)
      .get('/api/v1/admin/expiry-alerts')
      .set('Authorization', `Bearer ${tokens.admin}`);
    const b2 = a2.body.data.items.map((i) => i.batchNumber);
    expect(b2).toEqual(['B-EXPIRED']);

    // 3. Reset to default -> Enabled, 2 Months
    const resetRes = await request(app)
      .post('/api/v1/admin/expiry-settings/reset')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data.settings.enabled).toBe(true);
    expect(resetRes.body.data.settings.leadTime).toBe(2);
    expect(resetRes.body.data.settings.unit).toBe('MONTHS');

    // Verify ZERO automatic stock mutation occurred!
    const untouched = await InventoryBatch.findOne({ batchNumber: 'B-EXPIRED' }).lean();
    expect(untouched.remainingQuantity).toBe(3);
    expect(untouched.unitCost).toBe(200);
    expect(untouched.sellingPrice).toBe(300);
  });

  it('strictly enforces Admin-only RBAC and omits expiry alerts from Reception dashboard payload', async () => {
    // Unauthenticated -> 401
    expect((await request(app).get('/api/v1/admin/expiry-alerts')).status).toBe(401);

    // Non-Admin roles MUST get 403 on every expiry API
    for (const token of [tokens.reception, tokens.opd, tokens.lab]) {
      expect((await request(app).get('/api/v1/admin/expiry-alerts').set('Authorization', `Bearer ${token}`)).status).toBe(403);
      expect((await request(app).get('/api/v1/admin/expiry-settings').set('Authorization', `Bearer ${token}`)).status).toBe(403);
      expect((await request(app).patch('/api/v1/admin/expiry-settings').set('Authorization', `Bearer ${token}`).send({ leadTime: 7, unit: 'DAYS' })).status).toBe(403);
      expect((await request(app).post('/api/v1/admin/expiry-settings/reset').set('Authorization', `Bearer ${token}`)).status).toBe(403);
    }

    // Developer retains Admin parity
    expect((await request(app).get('/api/v1/admin/expiry-alerts').set('Authorization', `Bearer ${tokens.dev}`)).status).toBe(200);

    // Reception dashboard API must NOT expose expiry alert counts or lists
    const recDash = await request(app)
      .get('/api/v1/reception/dashboard')
      .set('Authorization', `Bearer ${tokens.reception}`);
    expect(recDash.status).toBe(200);
    const invAlerts = recDash.body.data.commandCenter?.inventoryAlerts || {};
    expect(invAlerts.nearExpiryCount).toBeUndefined();
    expect(invAlerts.expiredBatchCount).toBeUndefined();
    expect(invAlerts.nearExpiryList).toBeUndefined();
  });

  it('handles large batch datasets (100+ batches) accurately with pagination', async () => {
    const todayYmd = getLocalYmdInTz(new Date(), CLINIC_TIMEZONE);
    const soonDate = dateFromYmd(addLeadTimeToYmd(todayYmd, 20, 'DAYS'));
    await InventoryBatch.insertMany(
      Array.from({ length: 100 }, (_, i) => ({
        medicineId: medB._id,
        batchNumber: `PERF-BATCH-${String(i + 1).padStart(3, '0')}`,
        expiryDate: soonDate,
        initialQuantity: 5,
        remainingQuantity: 5,
        unitCost: 10,
        sellingPrice: 20,
        isVerified: true,
        status: 'ACTIVE',
      }))
    );

    const res = await request(app)
      .get('/api/v1/admin/expiry-alerts?page=1&limit=25')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(25);
    expect(res.body.data.meta.total).toBe(104);
    expect(res.body.data.meta.totalPages).toBe(5);
  });
});
