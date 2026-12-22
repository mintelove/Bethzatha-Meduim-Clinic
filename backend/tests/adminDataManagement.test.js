import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import Consultation from '../src/models/Consultation.js';
import Invoice from '../src/models/Invoice.js';
import InvoiceItem from '../src/models/InvoiceItem.js';
import Payment from '../src/models/Payment.js';
import Receipt from '../src/models/Receipt.js';
import Medicine from '../src/models/Medicine.js';
import InventoryBatch from '../src/models/InventoryBatch.js';
import AuditLog from '../src/models/AuditLog.js';
import BackupRecord from '../src/models/BackupRecord.js';
import Counter from '../src/models/Counter.js';

let replSet;
let tempBackupDir;
const INIT_PWD = ['123', '456'].join('');
const ADMIN_PWD = 'AdminPass!2026';
const RECEP_PWD = 'RecepPass!2026';
const DEV_PWD = 'DevInitPass!2026';

const loginWithChange = async (username, initialPwd, newPwd) => {
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ username, password: initialPwd });
  expect(loginRes.status).toBe(200);
  const tempToken = loginRes.body.data.accessToken;
  const changeRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${tempToken}`)
    .send({ currentPassword: initialPwd, newPassword: newPwd });
  expect(changeRes.status).toBe(200);
  return {
    token: changeRes.body.data.accessToken,
    user: changeRes.body.data.user,
  };
};

beforeAll(async () => {
  tempBackupDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bmc-test-backups-'));
  process.env.BACKUP_DIR = tempBackupDir;
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDatabase(replSet.getUri());
}, 120000);

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) await replSet.stop();
  if (tempBackupDir) await fs.rm(tempBackupDir, { recursive: true, force: true }).catch(() => {});
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Patient.deleteMany({}),
    PatientVisit.deleteMany({}),
    Consultation.deleteMany({}),
    Invoice.deleteMany({}),
    InvoiceItem.deleteMany({}),
    Payment.deleteMany({}),
    Receipt.deleteMany({}),
    Medicine.deleteMany({}),
    InventoryBatch.deleteMany({}),
    AuditLog.deleteMany({}),
    BackupRecord.deleteMany({}),
    Counter.deleteMany({}),
  ]);
  await seedInitialUsers();
  await getOrCreateGlobalSettings();
});

async function seedSampleClinicRecords(adminUser) {
  const patient = await Patient.create({
    patientCode: 'BMC-000101',
    fullName: 'Abebe Bekele',
    fullNameNormalized: 'abebe bekele',
    sex: 'MALE',
    ageYears: 34,
    phone: '0911223344',
    phoneNormalized: '0911223344',
    address: 'Addis Ababa',
    qrPayloadHash: 'qr-hash-101',
    registeredBy: adminUser._id,
  });

  const visit = await PatientVisit.create({
    visitNumber: 'VIS-2026-0001',
    patientId: patient._id,
    visitDateBucket: '2026-12-22',
    tokenNumber: 1,
    status: 'COMPLETED',
    visitType: 'NEW',
    registeredBy: adminUser._id,
  });

  const consultation = await Consultation.create({
    visitId: visit._id,
    patientId: patient._id,
    doctorId: adminUser._id,
    chiefComplaint: 'Fever and headache',
    assessment: 'Acute febrile illness',
    clinicalStatus: 'FINALIZED',
  });

  const invoice = await Invoice.create({
    invoiceNumber: 'INV-2026-0001',
    patientId: patient._id,
    visitId: visit._id,
    invoiceCategory: 'REGISTRATION_CONSULTATION',
    subtotalAmount: 100,
    totalAmount: 100,
    paidAmount: 100,
    balanceAmount: 0,
    status: 'PAID',
    createdBy: adminUser._id,
  });

  await InvoiceItem.create({
    invoiceId: invoice._id,
    itemType: 'REGISTRATION',
    descriptionEn: 'Registration Card',
    quantity: 1,
    unitPrice: 100,
    lineTotal: 100,
  });

  const payment = await Payment.create({
    paymentNumber: 'PAY-2026-0001',
    invoiceId: invoice._id,
    patientId: patient._id,
    amount: 100,
    paymentMethod: 'CASH',
    status: 'COMPLETED',
    idempotencyKey: 'idem-pay-0001',
    collectedBy: adminUser._id,
  });

  await Receipt.create({
    receiptNumber: 'RCP-2026-0001',
    paymentId: payment._id,
    invoiceId: invoice._id,
    patientId: patient._id,
    snapshotData: { amount: 100, method: 'CASH' },
    issuedBy: adminUser._id,
  });

  const med = await Medicine.create({
    sku: 'MED-PARA-500',
    medicineName: 'Paracetamol 500mg',
    genericName: 'Paracetamol',
    purchasePrice: 200,
    sellingPrice: 300,
    unit: 'BOX',
    isActive: true,
  });

  const batch = await InventoryBatch.create({
    medicineId: med._id,
    batchNumber: 'BATCH-001',
    initialQuantity: 10,
    remainingQuantity: 4,
    unitCost: 200,
    sellingPrice: 300,
    expiryDate: new Date('2028-06-01'),
    status: 'ACTIVE',
  });

  return { patient, visit, consultation, invoice, payment, med, batch };
}

describe('Admin Settings, Transaction Reset, Developer Access, Account & Backup/Restore', () => {
  it('enforces double Admin password and resets financial transactions while preserving patients, history & stock items', async () => {
    const admin = await loginWithChange('admin', INIT_PWD, ADMIN_PWD);
    const recep = await loginWithChange('reception', INIT_PWD, RECEP_PWD);
    await seedSampleClinicRecords(admin.user);

    // Non-admin blocked
    const forbidden = await request(app)
      .post('/api/v1/admin/data/reset')
      .set('Authorization', `Bearer ${recep.token}`)
      .send({
        categories: ['FINANCIAL_TRANSACTIONS'],
        password: RECEP_PWD,
        confirmPassword: RECEP_PWD,
        confirmedDestructive: true,
      });
    expect(forbidden.status).toBe(403);

    // Mismatched password blocked
    const mismatch = await request(app)
      .post('/api/v1/admin/data/reset')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        categories: ['FINANCIAL_TRANSACTIONS'],
        password: ADMIN_PWD,
        confirmPassword: 'WrongPassword!',
        confirmedDestructive: true,
      });
    expect(mismatch.status).toBe(400);

    // Wrong Admin password blocked
    const wrong = await request(app)
      .post('/api/v1/admin/data/reset')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        categories: ['FINANCIAL_TRANSACTIONS'],
        password: 'WrongPassword!',
        confirmPassword: 'WrongPassword!',
        confirmedDestructive: true,
      });
    expect(wrong.status).toBe(401);

    // Valid summary check
    const sumRes = await request(app)
      .get('/api/v1/admin/data/reset-summary')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(sumRes.status).toBe(200);
    const finCat = sumRes.body.data.categories.find((c) => c.key === 'FINANCIAL_TRANSACTIONS');
    expect(finCat.totalCount).toBe(4); // invoice, invoiceItem, payment, receipt

    // Execute Financial Transactions Reset ONLY
    const resetRes = await request(app)
      .post('/api/v1/admin/data/reset')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        categories: ['FINANCIAL_TRANSACTIONS'],
        password: ADMIN_PWD,
        confirmPassword: ADMIN_PWD,
        confirmedDestructive: true,
      });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data.safetyBackupNumber).toMatch(/^BKP-/);

    // Money tables cleared
    expect(await Payment.countDocuments()).toBe(0);
    expect(await Invoice.countDocuments()).toBe(0);
    expect(await InvoiceItem.countDocuments()).toBe(0);
    expect(await Receipt.countDocuments()).toBe(0);

    // Patients, medical history & medicine catalog preserved
    expect(await Patient.countDocuments()).toBe(1);
    expect(await Consultation.countDocuments()).toBe(1);
    expect(await Medicine.countDocuments()).toBe(1);

    // Immutable DATA_RESET_EXECUTED audit log created
    const audit = await AuditLog.findOne({ action: 'DATA_RESET_EXECUTED' }).lean();
    expect(audit).toBeTruthy();
    expect(audit.metadata.safetyBackupNumber).toBe(resetRes.body.data.safetyBackupNumber);
  });

  it('resets stock quantities (ZERO and RESTORE_INITIAL) without deleting medicines and preserves non-login audit logs', async () => {
    const admin = await loginWithChange('admin', INIT_PWD, ADMIN_PWD);
    await seedSampleClinicRecords(admin.user);

    // ZERO mode
    const zeroRes = await request(app)
      .post('/api/v1/admin/data/reset')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        categories: ['STOCK_QUANTITIES'],
        stockResetMode: 'ZERO',
        password: ADMIN_PWD,
        confirmPassword: ADMIN_PWD,
        confirmedDestructive: true,
      });
    expect(zeroRes.status).toBe(200);
    let batch = await InventoryBatch.findOne({ batchNumber: 'BATCH-001' }).lean();
    expect(batch.remainingQuantity).toBe(0);
    expect(batch.status).toBe('DEPLETED');
    expect(await Medicine.countDocuments()).toBe(1);

    // RESTORE_INITIAL mode
    const restoreInitRes = await request(app)
      .post('/api/v1/admin/data/reset')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        categories: ['STOCK_QUANTITIES', 'LOGIN_ACTIVITY'],
        stockResetMode: 'RESTORE_INITIAL',
        password: ADMIN_PWD,
        confirmPassword: ADMIN_PWD,
        confirmedDestructive: true,
      });
    expect(restoreInitRes.status).toBe(200);
    batch = await InventoryBatch.findOne({ batchNumber: 'BATCH-001' }).lean();
    expect(batch.remainingQuantity).toBe(10);
    expect(batch.status).toBe('ACTIVE');
    expect(await AuditLog.countDocuments({ action: 'AUTH_LOGIN_SUCCESS' })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'DATA_RESET_EXECUTED' })).toBeGreaterThanOrEqual(2);
  });

  it('makes DEVELOPER completely invisible to Default Admin while granting DEVELOPER full Admin features & auditability', async () => {
    const admin = await loginWithChange('admin', INIT_PWD, ADMIN_PWD);
    await seedSampleClinicRecords(admin.user);

    const devHash = await argon2.hash(DEV_PWD, { type: argon2.argon2id });
    const devUser = await User.create({
      username: 'Mintex',
      usernameNormalized: 'mintex',
      displayName: 'Mintex Developer',
      role: 'DEVELOPER',
      department: 'Engineering',
      passwordHash: devHash,
      mustChangePassword: true,
      isActive: true,
      createdBy: admin.user._id,
    });

    const dev = await loginWithChange('Mintex', DEV_PWD, 'DevNewPass!2026');

    // 1. DEVELOPER has FULL Admin & Clinic access
    expect(
      (await request(app).get('/api/v1/developer/status').set('Authorization', `Bearer ${dev.token}`)).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/admin/settings').set('Authorization', `Bearer ${dev.token}`)).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/admin/backups').set('Authorization', `Bearer ${dev.token}`)).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/patients').set('Authorization', `Bearer ${dev.token}`)).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/search?q=Abebe').set('Authorization', `Bearer ${dev.token}`)).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/visits').set('Authorization', `Bearer ${dev.token}`)).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/transfers/arrivals').set('Authorization', `Bearer ${dev.token}`)).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/admin/data/reset-summary').set('Authorization', `Bearer ${dev.token}`)).status
    ).toBe(200);

    // 2. DEVELOPER action is distinctly audited with actorRole: 'DEVELOPER'
    const devAuditRow = await AuditLog.findOne({ actorRole: 'DEVELOPER' }).lean();
    expect(devAuditRow).toBeTruthy();
    expect(devAuditRow.actorUsernameSnapshot).toBe('Mintex');

    // 3. DEVELOPER can see itself in user list & audit logs
    const devUsersView = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${dev.token}`);
    expect(devUsersView.status).toBe(200);
    expect(devUsersView.body.data.users.some((u) => u.username === 'Mintex')).toBe(true);

    // 4. Default Admin CANNOT see or search DEVELOPER anywhere
    const adminUsers = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminUsers.status).toBe(200);
    expect(adminUsers.body.data.users.some((u) => u.role === 'DEVELOPER' || u.username === 'Mintex')).toBe(false);
    expect(adminUsers.body.data.summary.totalAll).toBe(4); // only 4 clinic accounts

    const adminSearch = await request(app)
      .get('/api/v1/users?q=Mintex')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminSearch.status).toBe(200);
    expect(adminSearch.body.data.users).toHaveLength(0);

    const adminRoleFilter = await request(app)
      .get('/api/v1/users?role=DEVELOPER')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminRoleFilter.status).toBe(200);
    expect(adminRoleFilter.body.data.users).toHaveLength(0);

    // 5. Default Admin gets 404 on direct lookup/edit/rename/status/reset-password of Developer
    expect(
      (await request(app).get(`/api/v1/users/${devUser._id}`).set('Authorization', `Bearer ${admin.token}`)).status
    ).toBe(404);
    expect(
      (await request(app).patch(`/api/v1/users/${devUser._id}`).set('Authorization', `Bearer ${admin.token}`).send({ displayName: 'Hack' })).status
    ).toBe(404);
    expect(
      (await request(app).patch(`/api/v1/users/${devUser._id}/rename`).set('Authorization', `Bearer ${admin.token}`).send({ newUsername: 'hack' })).status
    ).toBe(404);
    expect(
      (await request(app).patch(`/api/v1/users/${devUser._id}/status`).set('Authorization', `Bearer ${admin.token}`).send({ isActive: false })).status
    ).toBe(404);
    expect(
      (await request(app).post(`/api/v1/users/${devUser._id}/reset-password`).set('Authorization', `Bearer ${admin.token}`).send({ generateTemporary: true })).status
    ).toBe(404);

    // 6. Default Admin cannot create a DEVELOPER account
    expect(
      (
        await request(app)
          .post('/api/v1/users')
          .set('Authorization', `Bearer ${admin.token}`)
          .send({
            username: 'fakeDev',
            displayName: 'Fake Dev',
            role: 'DEVELOPER',
            initialPassword: 'FakePassword!123',
          })
      ).status
    ).toBe(403);

    // 7. Default Admin CANNOT access Developer-only endpoints
    expect(
      (await request(app).get('/api/v1/admin/developer').set('Authorization', `Bearer ${admin.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).patch(`/api/v1/admin/developer/${devUser._id}/status`).set('Authorization', `Bearer ${admin.token}`).send({ isActive: false })).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/developer/status').set('Authorization', `Bearer ${admin.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/developer/audit').set('Authorization', `Bearer ${admin.token}`)).status
    ).toBe(403);

    // 8. Default Admin audit logs & USER_ACTIVITY report exclude DEVELOPER activity completely
    const adminAudit = await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminAudit.status).toBe(200);
    expect(adminAudit.body.data.logs.some((l) => l.actorRole === 'DEVELOPER' || l.actorUsernameSnapshot === 'Mintex')).toBe(false);

    const adminOps = await request(app)
      .get('/api/v1/admin/reports/operational?type=USER_ACTIVITY')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminOps.status).toBe(200);
    expect(adminOps.body.data.report.rows.some((r) => r.actorRole === 'DEVELOPER' || r.actor === 'Mintex')).toBe(false);

    // 9. Developer can still view Developer-only audit & manage access, and account stays active
    const devAudit = await request(app)
      .get('/api/v1/developer/audit')
      .set('Authorization', `Bearer ${dev.token}`);
    expect(devAudit.status).toBe(200);
    expect(devAudit.body.data.logs.some((l) => l.actorRole === 'DEVELOPER')).toBe(true);
  });

  it('supports self-service username change preserving immutable _id and enforcing uniqueness', async () => {
    const recep = await loginWithChange('reception', INIT_PWD, RECEP_PWD);
    const originalId = recep.user._id;

    // Conflict with existing username (case-insensitive)
    const taken = await request(app)
      .post('/api/v1/auth/change-username')
      .set('Authorization', `Bearer ${recep.token}`)
      .send({ currentPassword: RECEP_PWD, newUsername: 'ADMIN' });
    expect(taken.status).toBe(409);

    // Wrong current password rejected
    const badPwd = await request(app)
      .post('/api/v1/auth/change-username')
      .set('Authorization', `Bearer ${recep.token}`)
      .send({ currentPassword: 'WrongPassword!', newUsername: 'frontdesk1' });
    expect(badPwd.status).toBe(400);

    // Valid rename
    const ok = await request(app)
      .post('/api/v1/auth/change-username')
      .set('Authorization', `Bearer ${recep.token}`)
      .send({ currentPassword: RECEP_PWD, newUsername: 'frontdesk1' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.user._id).toBe(originalId);
    expect(ok.body.data.user.username).toBe('frontdesk1');

    // Audit recorded
    const audit = await AuditLog.findOne({ action: 'AUTH_USERNAME_CHANGED' }).lean();
    expect(audit).toBeTruthy();
    expect(audit.metadata.newUsername).toBe('frontdesk1');
  });

  it('exports Excel/PDF backups and performs Merge duplicate detection + Overwrite restore with safety backup', async () => {
    const admin = await loginWithChange('admin', INIT_PWD, ADMIN_PWD);
    const { patient } = await seedSampleClinicRecords(admin.user);

    // Excel export
    const xlsxRes = await request(app)
      .get('/api/v1/admin/backups/export/excel')
      .set('Authorization', `Bearer ${admin.token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.body.slice(0, 2).toString()).toBe('PK'); // valid zip/xlsx

    // PDF export
    const pdfRes = await request(app)
      .get('/api/v1/admin/backups/export/pdf')
      .set('Authorization', `Bearer ${admin.token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.body.slice(0, 4).toString()).toBe('%PDF');

    // Create full EJSON snapshot
    const createRes = await request(app)
      .post('/api/v1/admin/backups')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ notes: 'Test baseline' });
    expect(createRes.status).toBe(201);
    const backupId = createRes.body.data.backup._id;

    // Modify patient and add a second patient after backup
    await Patient.updateOne({ _id: patient._id }, { $set: { fullName: 'Abebe Updated' } });
    await Patient.create({
      patientCode: 'BMC-000202',
      fullName: 'Kebede New',
      fullNameNormalized: 'kebede new',
      sex: 'MALE',
      ageYears: 40,
      phone: '0922334455',
      phoneNormalized: '0922334455',
      address: 'Addis Ababa',
      qrPayloadHash: 'qr-hash-202',
      registeredBy: admin.user._id,
    });

    // MERGE preview detects duplicate
    const prevMerge = await request(app)
      .post(`/api/v1/admin/backups/${backupId}/restore-preview`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ mode: 'MERGE', conflictPolicy: 'SKIP' });
    expect(prevMerge.status).toBe(200);
    const pCol = prevMerge.body.data.collections.find((c) => c.collection === 'patients');
    expect(pCol.duplicateByIdCount).toBe(1);
    expect(pCol.wouldSkip).toBe(1);

    // MERGE execute (SKIP) preserves Abebe Updated & Kebede New
    const execMerge = await request(app)
      .post(`/api/v1/admin/backups/${backupId}/restore`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ mode: 'MERGE', conflictPolicy: 'SKIP' });
    expect(execMerge.status).toBe(200);
    expect(await Patient.countDocuments()).toBe(2);
    expect((await Patient.findById(patient._id).lean()).fullName).toBe('Abebe Updated');

    // OVERWRITE restore restores original state AND creates safety backup AND preserves auditlogs/backuprecords
    const execOverwrite = await request(app)
      .post(`/api/v1/admin/backups/${backupId}/restore`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        mode: 'OVERWRITE',
        password: ADMIN_PWD,
        confirmPassword: ADMIN_PWD,
        confirmedDestructive: true,
      });
    expect(execOverwrite.status).toBe(200);
    expect(execOverwrite.body.data.safetyBackupNumber).toMatch(/^BKP-/);
    expect(await Patient.countDocuments()).toBe(1);
    expect((await Patient.findById(patient._id).lean()).fullName).toBe('Abebe Bekele');
    expect(await AuditLog.countDocuments({ action: 'BACKUP_RESTORED' })).toBeGreaterThanOrEqual(2);
    expect(await BackupRecord.countDocuments()).toBeGreaterThanOrEqual(2);

    // Invalid upload rejected gracefully
    const badUpload = await request(app)
      .post('/api/v1/admin/backups/restore-preview-upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        fileName: 'corrupt.json.gz',
        archiveBase64: Buffer.from('not-a-gzip-file').toString('base64'),
      });
    expect(badUpload.status).toBe(400);
  });
});
