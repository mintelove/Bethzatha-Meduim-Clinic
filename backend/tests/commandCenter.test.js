import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import { seedDefaultStoreCategories } from '../src/seeds/storeCatalogSeed.js';
import User from '../src/models/User.js';
import Patient from '../src/models/Patient.js';
import PatientVisit from '../src/models/PatientVisit.js';
import Appointment from '../src/models/Appointment.js';
import MedicineCategory from '../src/models/MedicineCategory.js';
import Medicine from '../src/models/Medicine.js';
import InventoryBatch from '../src/models/InventoryBatch.js';
import Invoice from '../src/models/Invoice.js';
import Payment from '../src/models/Payment.js';
import Counter from '../src/models/Counter.js';
import Notification from '../src/models/Notification.js';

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
    .send({
      currentPassword: INIT_PWD,
      newPassword,
      confirmPassword: newPassword,
    });
  return changeRes.body.data.accessToken;
};

describe('Clinical Command Center Backend Telemetry & RBAC', () => {
  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    process.env.MONGODB_URI = replSet.getUri();
    process.env.DB_NAME = 'betezata_cmd_test';
    process.env.JWT_ACCESS_SECRET = 'cmd_test_access_secret_123456';
    process.env.JWT_REFRESH_SECRET = 'cmd_test_refresh_secret_123456';
    await connectDatabase(replSet.getUri(), 'betezata_cmd_test');
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (replSet) await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      Patient.deleteMany({}),
      PatientVisit.deleteMany({}),
      Appointment.deleteMany({}),
      MedicineCategory.deleteMany({}),
      Medicine.deleteMany({}),
      InventoryBatch.deleteMany({}),
      Invoice.deleteMany({}),
      Payment.deleteMany({}),
      Counter.deleteMany({}),
      Notification.deleteMany({}),
    ]);
  });

  it('returns accurate patient flow, appointments, inventory intelligence, collected revenue comparisons & isolates RBAC', async () => {
    await seedInitialUsers();
    await seedDefaultStoreCategories();

    const adminToken = await loginAs('Admin', 'CmdAdmin!99');
    const recToken = await loginAs('Reception', 'CmdRec!99');
    const opdToken = await loginAs('OPD doctor', 'CmdOpd!99');
    const labToken = await loginAs('Laboratory', 'CmdLab!99');

    const adminUser = await User.findOne({ usernameNormalized: 'admin' }).lean();
    const opdUser = await User.findOne({ usernameNormalized: 'opd doctor' }).lean();

    const todayStr = new Date().toISOString().slice(0, 10);

    const pat = await Patient.create({
      patientCode: 'BMC-100001',
      firstName: 'Hanna',
      lastName: 'Tesfaye',
      fullName: 'Hanna Tesfaye',
      fullNameNormalized: 'hanna tesfaye',
      sex: 'FEMALE',
      ageYears: 29,
      phone: '0911223344',
      phoneNormalized: '0911223344',
      address: 'Addis Ababa',
      qrPayloadHash: 'test_qr_hash_cmd_100001',
      registeredBy: adminUser._id,
    });

    const vis = await PatientVisit.create({
      visitNumber: 'VIS-20261212-0001',
      patientId: pat._id,
      visitDateBucket: todayStr,
      tokenNumber: 1,
      status: 'IN_CONSULTATION',
      assignedDoctorId: opdUser._id,
      registeredBy: adminUser._id,
    });

    // Appointments: 1 active, 1 cancelled, 1 completed -> activeCount MUST equal 1!
    await Appointment.create([
      {
        appointmentNumber: 'APT-0001',
        patientId: pat._id,
        doctorId: opdUser._id,
        appointmentDate: todayStr,
        appointmentTime: '09:30',
        scheduledAt: new Date(`${todayStr}T09:30:00+03:00`),
        reason: 'Follow-up Check',
        status: 'CONFIRMED',
        createdBy: adminUser._id,
      },
      {
        appointmentNumber: 'APT-0002',
        patientId: pat._id,
        doctorId: opdUser._id,
        appointmentDate: todayStr,
        appointmentTime: '10:30',
        scheduledAt: new Date(`${todayStr}T10:30:00+03:00`),
        reason: 'Cancelled Check',
        status: 'CANCELLED',
        createdBy: adminUser._id,
      },
      {
        appointmentNumber: 'APT-0003',
        patientId: pat._id,
        doctorId: opdUser._id,
        appointmentDate: todayStr,
        appointmentTime: '11:30',
        scheduledAt: new Date(`${todayStr}T11:30:00+03:00`),
        reason: 'Completed Check',
        status: 'COMPLETED',
        createdBy: adminUser._id,
      },
    ]);

    // Unpaid invoice (500 ETB) + Paid invoice + Payment (200 ETB) -> collected revenue must be 200, NOT 700!
    const paidInv = await Invoice.create({
      invoiceNumber: 'INV-CMD-001',
      patientId: pat._id,
      visitId: vis._id,
      invoiceCategory: 'LABORATORY',
      subtotalAmount: 200,
      discountAmount: 0,
      totalAmount: 200,
      paidAmount: 200,
      balanceAmount: 0,
      status: 'PAID',
      createdBy: adminUser._id,
    });
    await Invoice.create({
      invoiceNumber: 'INV-CMD-002',
      patientId: pat._id,
      visitId: vis._id,
      invoiceCategory: 'PHARMACY',
      subtotalAmount: 500,
      discountAmount: 0,
      totalAmount: 500,
      paidAmount: 0,
      balanceAmount: 500,
      status: 'UNPAID',
      createdBy: adminUser._id,
    });
    await Payment.create({
      paymentNumber: 'PAY-CMD-001',
      invoiceId: paidInv._id,
      visitId: vis._id,
      patientId: pat._id,
      amount: 200,
      paymentMethod: 'CASH',
      status: 'COMPLETED',
      collectedBy: adminUser._id,
      idempotencyKey: 'cmd-test-pay-001',
    });

    await Notification.create([
      {
        recipientRole: 'SYSTEM_ADMIN',
        type: 'LOW_STOCK',
        titleEn: 'Admin Low Stock Alert',
        messageEn: 'Amoxicillin stock critical',
        severity: 'CRITICAL',
        targetRoute: '/admin/store',
      },
      {
        recipientRole: 'RECEPTIONIST',
        type: 'PAYMENT',
        titleEn: 'Reception Queue Notice',
        messageEn: 'New invoice awaiting cashier',
        severity: 'INFO',
        targetRoute: '/reception/cashier',
      },
    ]);

    // Expired stock batch (100 units expired) + Active low stock (3 units <= reorder 10)
    const cat = await MedicineCategory.findOne({}).lean();
    const med = await Medicine.create({
      sku: 'MED-CMD-1',
      genericName: 'Amoxicillin 500mg',
      categoryId: cat._id,
      dosageForm: 'CAPSULE',
      strength: '500mg',
      unit: 'BOX',
      sellingPrice: 120,
      reorderLevel: 10,
      isActive: true,
    });
    await InventoryBatch.create([
      {
        medicineId: med._id,
        batchNumber: 'EXP-BATCH',
        expiryDate: new Date(Date.now() - 86400000),
        initialQuantity: 100,
        remainingQuantity: 100,
        unitCost: 50,
        sellingPrice: 120,
        status: 'EXPIRED',
      },
      {
        medicineId: med._id,
        batchNumber: 'LOW-BATCH',
        expiryDate: new Date(Date.now() + 90 * 86400000),
        initialQuantity: 3,
        remainingQuantity: 3,
        unitCost: 50,
        sellingPrice: 120,
        status: 'ACTIVE',
      },
    ]);

    // 1. Admin Dashboard Command Center assertions
    const adminRes = await request(app)
      .get('/api/v1/admin/dashboard?preset=TODAY')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.status).toBe(200);
    const d = adminRes.body.data;
    expect(d.financialStats.rangeCollectedRevenue).toBe(200);
    expect(d.financialStats.outstandingInvoicesBalance).toBe(500);
    expect(d.patientFlowStages.stages.length).toBe(7);
    expect(d.patientFlowStages.stages.find((s) => s.key === 'CONSULTATION').count).toBe(1);
    expect(d.appointmentsSummary.activeCount).toBe(1);
    expect(d.appointmentsSummary.cancelledCount).toBe(1);
    expect(d.appointmentsSummary.completedCount).toBe(1);
    expect(d.inventoryIntelligence.lowStockList[0].availableQty).toBe(3); // Never counts expired 100!
    expect(d.inventoryIntelligence.expiredBatchCount).toBe(1);
    expect(d.recentTransactions.length).toBe(1);
    expect(d.recentPatientActivity.length).toBe(1);
    expect(d.recentRegistrations.length).toBe(1);
    expect(d.recentNotifications.length).toBe(1);
    expect(d.recentNotifications[0].titleEn).toBe('Admin Low Stock Alert');
    expect(d.charts.dailyRevenue.length).toBe(14);
    expect(d.charts.dailyRevenue[13].value).toBe(200);
    expect(d.charts.yearlyRevenue.length).toBe(5);

    // Date-filter check: YESTERDAY must return 0 today revenue & 0 registrations and end chart at yesterday
    const yestRes = await request(app)
      .get('/api/v1/admin/dashboard?preset=YESTERDAY')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(yestRes.status).toBe(200);
    expect(yestRes.body.data.financialStats.rangeCollectedRevenue).toBe(0);
    expect(yestRes.body.data.charts.dailyRevenue.length).toBe(14);
    expect(yestRes.body.data.charts.dailyRevenue[13].value).toBe(0);
    expect(yestRes.body.data.recentRegistrations.length).toBe(0);

    // 2. RBAC checks across all other roles
    for (const tok of [recToken, opdToken, labToken]) {
      const blocked = await request(app)
        .get('/api/v1/admin/dashboard')
        .set('Authorization', `Bearer ${tok}`);
      expect(blocked.status).toBe(403);
    }

    const recDash = await request(app)
      .get('/api/v1/reception/dashboard')
      .set('Authorization', `Bearer ${recToken}`);
    expect(recDash.status).toBe(200);
    expect(recDash.body.data.commandCenter.appointmentsSummary.activeCount).toBe(1);
    expect(recDash.body.data.commandCenter.recentNotifications.length).toBe(1);
    expect(recDash.body.data.commandCenter.recentNotifications[0].titleEn).toBe('Reception Queue Notice');
    expect(recDash.body.data.commandCenter.financialStats).toBeUndefined();

    const opdDash = await request(app)
      .get('/api/v1/opd/dashboard')
      .set('Authorization', `Bearer ${opdToken}`);
    expect(opdDash.status).toBe(200);
    expect(opdDash.body.data.commandCenter.patientFlowStages.stages.length).toBe(7);
    expect(opdDash.body.data.commandCenter.financialStats).toBeUndefined();

    const labDash = await request(app)
      .get('/api/v1/lab/dashboard')
      .set('Authorization', `Bearer ${labToken}`);
    expect(labDash.status).toBe(200);
    expect(labDash.body.data.commandCenter.sevenDayTrend.length).toBe(7);
  }, 60000);
});
