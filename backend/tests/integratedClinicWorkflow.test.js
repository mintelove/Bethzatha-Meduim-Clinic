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
import Appointment from '../src/models/Appointment.js';
import Medicine from '../src/models/Medicine.js';
import Purchase from '../src/models/Purchase.js';
import Supplier from '../src/models/Supplier.js';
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

const loginAs = async (username, newPassword, initialPassword = INIT_PWD) => {
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ username, password: initialPassword });
  const tempToken = loginRes.body.data.accessToken;
  const changeRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${tempToken}`)
    .send({ currentPassword: initialPassword, newPassword });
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
    Appointment.deleteMany({}),
    Medicine.deleteMany({}),
    Purchase.deleteMany({}),
    Supplier.deleteMany({}),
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

describe('Integrated Clinic Workflows (Tests A–F): Reg Payment Gate, Returning Check-In, Clinic/External Rx, Walk-In POS & RBAC', () => {
  it('completes Tests A–F end-to-end across Admin, Receptionist, OPD 1, and OPD 2', async () => {
    const admin = await loginAs('Admin', 'AdminE2E2026!');
    const opd1 = await loginAs('OPD doctor', 'Opd1E2E2026!');
    const reception = await loginAs('Reception', 'RecE2E2026!');

    // Create OPD 2 doctor via Admin User Management & activate via first password change
    const createOpd2 = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        username: 'opd2',
        displayName: 'OPD 2',
        role: 'OPD_DOCTOR',
        initialPassword: 'InitOpd2Pass1',
      });
    expect(createOpd2.status).toBe(201);
    const opd2 = await loginAs('opd2', 'Opd2E2E2026!', 'InitOpd2Pass1');

    // Setup Medicines: Med A (Verified 15 units @ 300 ETB), Med B (Verified 10 units @ 300 ETB), Med C (Unverified 10 units)
    const medARes = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        medicineName: 'Amoxicillin 500 mg',
        genericName: 'Amoxicillin',
        strength: '500 mg',
        dosageForm: 'CAPSULE',
        category: 'Antibiotics',
        unit: 'CAP',
        purchasePrice: 200,
        sellingPrice: 300,
        reorderLevel: 5,
        initialStock: { quantity: 15, batchNumber: 'VER-AMOX-1', expiryDate: '2028-10-01' },
      });
    expect(medARes.status).toBe(201);

    const medBRes = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        medicineName: 'Paracetamol 500 mg',
        genericName: 'Paracetamol',
        strength: '500 mg',
        dosageForm: 'TABLET',
        category: 'Analgesics and Pain Relief',
        unit: 'TAB',
        purchasePrice: 200,
        sellingPrice: 300,
        reorderLevel: 5,
        initialStock: { quantity: 10, batchNumber: 'VER-PCM-1', expiryDate: '2028-11-01' },
      });
    expect(medBRes.status).toBe(201);

    const medCRes = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        medicineName: 'Ciprofloxacin Unverified 500 mg',
        genericName: 'Ciprofloxacin',
        strength: '500 mg',
        dosageForm: 'TABLET',
        category: 'Antibiotics',
        unit: 'TAB',
        purchasePrice: 200,
        sellingPrice: 300,
        reorderLevel: 5,
      });
    expect(medCRes.status).toBe(201);

    const medA = medARes.body.data.medicine;
    const medB = medBRes.body.data.medicine;
    const medC = medCRes.body.data.medicine;
    await InventoryBatch.create({
      medicineId: medC._id,
      batchNumber: 'UNVER-CIPRO-1',
      initialQuantity: 10,
      remainingQuantity: 10,
      unitCost: 200,
      sellingPrice: 300,
      expiryDate: null,
      isVerified: false,
      isUnverified: true,
      status: 'UNVERIFIED',
      receivedBy: admin.user._id,
    });

    // TEST A: New Patient Registration -> 100 ETB Mandatory Gate -> Send to OPD 1
    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        fullName: 'Kebede Tadesse',
        sex: 'MALE',
        ageYears: 36,
        phone: '+251911445566',
        address: 'Kirkos, Addis Ababa',
        includeRegistrationFee: true,
        includeConsultationFee: false,
        requireRegistrationPaymentGate: true,
      });
    expect(regRes.status).toBe(201);
    const patient = regRes.body.data.patient;
    const visit1 = regRes.body.data.visit;
    const regInvoice = regRes.body.data.invoice;
    expect(patient.patientCode).toMatch(/^BMC-\d{6}$/);
    expect(regInvoice.totalAmount).toBe(100);
    expect(visit1.status).toBe('AWAITING_REGISTRATION_PAYMENT');

    // Before payment: CANNOT send to OPD, CANNOT accept into OPD, NOT in OPD queue
    const blockedSend = await request(app)
      .post(`/api/v1/visits/${visit1._id}/send-to-opd`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ assignedDoctorId: opd1.user._id });
    expect(blockedSend.status).toBe(409);
    expect(blockedSend.body.errorCode).toBe('REGISTRATION_PAYMENT_REQUIRED');

    const blockedOpdAccept = await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/accept`)
      .set('Authorization', `Bearer ${opd1.token}`);
    expect(blockedOpdAccept.status).toBe(409);

    const opd1PreQueue = await request(app)
      .get('/api/v1/opd/queue')
      .set('Authorization', `Bearer ${opd1.token}`);
    expect(opd1PreQueue.body.data.visits.some((v) => v._id === visit1._id)).toBe(false);

    // Collect 100 ETB Registration Payment -> Send to OPD 1 -> OPD 1 receives it, OPD 2 does NOT see patient assigned to OPD 1
    const payReg = await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'testA-reg-pay')
      .send({ invoiceId: regInvoice._id, amount: 100, paymentMethod: 'CASH' });
    expect(payReg.status).toBe(201);

    const sendOpd1 = await request(app)
      .post(`/api/v1/visits/${visit1._id}/send-to-opd`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ assignedDoctorId: opd1.user._id });
    expect(sendOpd1.status).toBe(200);
    expect(sendOpd1.body.data.visit.status).toBe('OPD_WAITING');
    expect(sendOpd1.body.data.visit.assignedDoctorId._id).toBe(opd1.user._id);

    const [opd1QueueAfter, opd2QueueAfter] = await Promise.all([
      request(app).get('/api/v1/opd/queue').set('Authorization', `Bearer ${opd1.token}`),
      request(app).get('/api/v1/opd/queue').set('Authorization', `Bearer ${opd2.token}`),
    ]);
    expect(opd1QueueAfter.body.data.visits.some((v) => v._id === visit1._id)).toBe(true);
    expect(opd2QueueAfter.body.data.visits.some((v) => v._id === visit1._id)).toBe(false);

    // OPD 1 accepts patient & writes consultation
    await request(app).post(`/api/v1/opd/visits/${visit1._id}/accept`).set('Authorization', `Bearer ${opd1.token}`);
    await request(app)
      .post(`/api/v1/opd/visits/${visit1._id}/consultation`)
      .set('Authorization', `Bearer ${opd1.token}`)
      .send({ chiefComplaint: 'Acute bacterial pharyngitis', assessment: 'Tonsillitis', treatmentPlan: 'Antibiotics', clinicalStatus: 'FINALIZED' });

    // TEST C: Clinic Digital Prescription (multi-medicine verified stock + Reception pay + FEFO dispense + history)
    // Verify unverified Med C is blocked in CLINIC_PHARMACY mode
    const blockedUnverRx = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${opd1.token}`)
      .send({
        visitId: visit1._id,
        prescriptionMethod: 'CLINIC_PHARMACY',
        items: [{ medicineId: medC._id, medicineName: medC.medicineName, dosage: '1', frequency: 'BID', durationDays: 5, quantity: 2, route: 'ORAL' }],
      });
    expect(blockedUnverRx.status).toBe(409);

    const clinicRxRes = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${opd1.token}`)
      .send({
        visitId: visit1._id,
        prescriptionMethod: 'CLINIC_PHARMACY',
        idempotencyKey: 'rx-clinic-multi-01',
        items: [
          { medicineId: medA._id, medicineName: medA.medicineName, dosage: '1 Cap', frequency: 'TID', durationDays: 5, quantity: 6, route: 'ORAL' },
          { medicineId: medB._id, medicineName: medB.medicineName, dosage: '1 Tab', frequency: 'PRN', durationDays: 3, quantity: 4, route: 'ORAL' },
        ],
      });
    expect(clinicRxRes.status).toBe(201);
    const clinicRxId = clinicRxRes.body.data.prescription._id;
    const clinicRxInvId = clinicRxRes.body.data.invoice._id;
    expect(clinicRxRes.body.data.invoice.totalAmount).toBe(3000); // 10 * 300

    // Before payment: dispensing is blocked
    const unpaidDisp = await request(app)
      .post(`/api/v1/store/prescriptions/${clinicRxId}/dispense`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'disp-blocked-01')
      .send({});
    expect(unpaidDisp.status).toBe(402);

    // Reception pays & dispenses
    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-clinic-rx-01')
      .send({ invoiceId: clinicRxInvId, amount: 3000, paymentMethod: 'CASH' });

    const dispOk = await request(app)
      .post(`/api/v1/store/prescriptions/${clinicRxId}/dispense`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'disp-clinic-rx-01')
      .send({});
    expect(dispOk.status).toBe(200);
    expect(dispOk.body.data.prescription.dispenseStatus).toBe('DISPENSED');

    // Stock deducted accurately (Med A: 15 -> 9, Med B: 10 -> 6)
    const [batchA, batchB] = await Promise.all([
      InventoryBatch.findOne({ batchNumber: 'VER-AMOX-1' }).lean(),
      InventoryBatch.findOne({ batchNumber: 'VER-PCM-1' }).lean(),
    ]);
    expect(batchA.remainingQuantity).toBe(9);
    expect(batchB.remainingQuantity).toBe(6);

    // TEST D: External / Manual Prescription -> ZERO stock deduction, ZERO invoice
    const extRxRes = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${opd1.token}`)
      .send({
        visitId: visit1._id,
        prescriptionMethod: 'EXTERNAL_MANUAL',
        idempotencyKey: 'rx-external-01',
        items: [
          { medicineName: 'Vitamin D3 Drops', strength: '1000 IU', dosage: '5 drops', frequency: 'OD', durationDays: 30, quantity: 1, route: 'ORAL' },
          { medicineName: 'Azithromycin Syrup', strength: '200 mg/5 mL', dosage: '5 mL', frequency: 'OD', durationDays: 3, quantity: 1, route: 'ORAL' },
        ],
      });
    expect(extRxRes.status).toBe(201);
    expect(extRxRes.body.data.prescription.prescriptionMethod).toBe('EXTERNAL_MANUAL');
    expect(extRxRes.body.data.prescription.paymentStatus).toBe('EXTERNAL_PHARMACY');
    expect(extRxRes.body.data.invoice).toBeNull();

    // External prescription CANNOT be dispensed by clinic
    const extDispBlocked = await request(app)
      .post(`/api/v1/store/prescriptions/${extRxRes.body.data.prescription._id}/dispense`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'disp-ext-block')
      .send({});
    expect(extDispBlocked.status).toBe(409);

    // TEST B: Returning Appointment Patient Check-In -> Zero Registration Fee -> Assigned to OPD 2 -> Sees Previous History
    const todayStr = new Date().toISOString().slice(0, 10);
    const apptRes = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${opd1.token}`)
      .send({
        patientId: patient._id,
        doctorId: opd2.user._id,
        appointmentDate: todayStr,
        appointmentTime: '14:30',
        reason: 'Antibiotic review & symptom follow-up',
      });
    expect(apptRes.status).toBe(201);

    const checkInRes = await request(app)
      .post(`/api/v1/appointments/${apptRes.body.data.appointment._id}/check-in`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ doctorId: opd2.user._id });
    expect(checkInRes.status).toBe(201);
    const visit2 = checkInRes.body.data.visit;
    expect(visit2.visitType).toBe('FOLLOW_UP');
    expect(visit2.assignedDoctorId._id).toBe(opd2.user._id);

    // Verify ZERO registration invoice was created for Visit 2!
    const visit2Invoices = await Invoice.find({ visitId: visit2._id }).lean();
    expect(visit2Invoices.length).toBe(0);

    // OPD 2 sees Visit 2 in OPD 2 queue and reads full chronological medical history (Visit 1 + Clinic Rx + External Rx + Appointments)
    const opd2QueueV2 = await request(app).get('/api/v1/opd/queue').set('Authorization', `Bearer ${opd2.token}`);
    expect(opd2QueueV2.body.data.visits.some((v) => v._id === visit2._id)).toBe(true);

    const historyRes = await request(app)
      .get(`/api/v1/opd/patients/${patient._id}/profile`)
      .set('Authorization', `Bearer ${opd2.token}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.visitTimeline.length).toBe(2);
    expect(historyRes.body.data.appointments.length).toBe(1);
    const v1History = historyRes.body.data.visitTimeline.find((e) => String(e.visit._id) === String(visit1._id));
    expect(v1History.prescriptions.some((r) => r.prescriptionMethod === 'CLINIC_PHARMACY' && r.dispenseStatus === 'DISPENSED')).toBe(true);
    expect(v1History.prescriptions.some((r) => r.prescriptionMethod === 'EXTERNAL_MANUAL' && r.paymentStatus === 'EXTERNAL_PHARMACY')).toBe(true);

    // TEST E: Walk-in Pharmacy POS Sale (No Patient Registration) -> Deducts Stock, Creates Receipt, Included in Profit & Financial Report
    const posRes = await request(app)
      .post('/api/v1/store/pos/sales')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'walkin-pos-01')
      .send({
        customerType: 'WALK_IN',
        walkInCustomerName: 'Walk-in Buyer Meron',
        walkInCustomerPhone: '+251922001100',
        paymentMethod: 'CASH',
        items: [{ medicineId: medA._id, quantity: 3 }],
      });
    expect(posRes.status).toBe(201);
    expect(posRes.body.data.invoice.invoiceCategory).toBe('PHARMACY_WALK_IN');
    expect(posRes.body.data.invoice.totalAmount).toBe(900);
    expect(posRes.body.data.receipt.snapshotData.patientName).toBe('Walk-in Buyer Meron');

    const batchAAfterPos = await InventoryBatch.findOne({ batchNumber: 'VER-AMOX-1' }).lean();
    expect(batchAAfterPos.remainingQuantity).toBe(6); // 9 - 3 = 6

    // Check Admin Financial Report & Profit Analytics reflect separate PHARMACY vs PHARMACY_WALK_IN vs REGISTRATION revenue without double counting
    const [finReport, profitReport] = await Promise.all([
      request(app).get('/api/v1/admin/reports/financial?preset=THIS_MONTH').set('Authorization', `Bearer ${admin.token}`),
      request(app).get('/api/v1/store/profit?preset=THIS_MONTH').set('Authorization', `Bearer ${admin.token}`),
    ]);
    expect(finReport.status).toBe(200);
    expect(finReport.body.data.report.overall.totalCollectedRevenue).toBe(4000); // 100 reg + 3000 clinic rx + 900 walk-in POS
    expect(finReport.body.data.report.medicine.clinicPrescriptionRevenue).toBe(3000);
    expect(finReport.body.data.report.medicine.walkInPharmacyRevenue).toBe(900);
    expect(finReport.body.data.report.medicine.registrationConsultationRevenue).toBe(100);

    expect(profitReport.status).toBe(200);
    // 10 rx units (3000 - 2000 = 1000 profit) + 3 walk-in units (900 - 600 = 300 profit) = 13 units, 3900 rev, 2600 cogs, 1300 profit
    expect(profitReport.body.data.summary.totalUnitsSold).toBe(13);
    expect(profitReport.body.data.summary.totalSalesRevenue).toBe(3900);
    expect(profitReport.body.data.summary.totalCostOfGoodsSold).toBe(2600);
    expect(profitReport.body.data.summary.grossProfit).toBe(1300);

    // TEST F: Security & Role Separation
    // Reception CANNOT create/modify medicines, categories, or view profit reports
    expect(
      (await request(app)
        .post('/api/v1/store/medicines')
        .set('Authorization', `Bearer ${reception.token}`)
        .send({ genericName: 'Hacked', category: 'Antibiotics', sellingPrice: 10 })).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/store/profit?preset=THIS_MONTH').set('Authorization', `Bearer ${reception.token}`)).status
    ).toBe(403);
    // OPD CANNOT dispense prescriptions or perform Walk-in POS sales
    expect(
      (await request(app)
        .post(`/api/v1/store/prescriptions/${clinicRxId}/dispense`)
        .set('Authorization', `Bearer ${opd1.token}`)
        .set('Idempotency-Key', 'opd-disp-block')
        .send({})).status
    ).toBe(403);
    expect(
      (await request(app)
        .post('/api/v1/store/pos/sales')
        .set('Authorization', `Bearer ${opd1.token}`)
        .set('Idempotency-Key', 'opd-pos-block')
        .send({ customerType: 'WALK_IN', items: [{ medicineId: medA._id, quantity: 1 }] })).status
    ).toBe(403);
  });

  it('supports persistent multi-medicine prescription drafts and 5-medicine clinic Rx from OPD to paid FEFO dispensing', async () => {
    const admin = await loginAs('Admin', 'AdminMulti2026!');
    const opd = await loginAs('OPD doctor', 'OpdMulti2026!');
    const reception = await loginAs('Reception', 'RecMulti2026!');

    const futureExp = new Date(Date.now() + 365 * 86400000).toISOString();
    const meds = [];
    for (let i = 1; i <= 5; i += 1) {
      const mRes = await request(app)
        .post('/api/v1/store/medicines')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({
          genericName: `MultiMed ${i}`,
          medicineName: `MultiMed ${i} 500mg`,
          strength: '500mg',
          dosageForm: 'TABLET',
          category: 'Antibiotics',
          unit: 'TAB',
          sellingPrice: 100 * i,
          purchasePrice: 50 * i,
          initialStock: {
            batchNumber: `BATCH-M${i}`,
            quantity: 20,
            expiryDate: futureExp,
          },
        });
      expect(mRes.status).toBe(201);
      meds.push(mRes.body.data.medicine);
    }

    const regRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .send({
        fullName: 'Five Med Patient',
        sex: 'FEMALE',
        ageYears: 31,
        phone: '+251911555555',
        address: 'Bole, Addis Ababa',
        includeRegistrationFee: true,
        includeConsultationFee: false,
        requireRegistrationPaymentGate: true,
      });
    expect(regRes.status).toBe(201);
    const regInv = regRes.body.data.invoice;
    const visit = regRes.body.data.visit;
    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-reg-5m')
      .send({ invoiceId: regInv._id, amount: 100, paymentMethod: 'CASH' });
    await request(app)
      .post(`/api/v1/visits/${visit._id}/send-to-opd`)
      .set('Authorization', `Bearer ${reception.token}`)
      .send({ assignedDoctorId: opd.user._id });
    await request(app).post(`/api/v1/opd/visits/${visit._id}/accept`).set('Authorization', `Bearer ${opd.token}`);

    // Test 6: Save multi-medicine draft (2 items), reload via GET, verify excluded from Reception pending queue
    const saveDraft = await request(app)
      .post('/api/v1/opd/prescriptions/draft')
      .set('Authorization', `Bearer ${opd.token}`)
      .send({
        visitId: visit._id,
        prescriptionMethod: 'CLINIC_PHARMACY',
        clinicalNotes: 'Draft note 5M',
        items: [
          { medicineId: meds[0]._id, medicineName: meds[0].medicineName, strength: '500mg', dosage: '1 Tab', frequency: 'TID', durationDays: 5, quantity: 3, route: 'ORAL' },
          { medicineId: meds[1]._id, medicineName: meds[1].medicineName, strength: '500mg', dosage: '1 Tab', frequency: 'BID', durationDays: 5, quantity: 2, route: 'ORAL' },
        ],
      });
    expect(saveDraft.status).toBe(200);
    expect(saveDraft.body.data.draft.draftItems).toHaveLength(2);

    const getDraft = await request(app)
      .get(`/api/v1/opd/visits/${visit._id}/prescription-draft`)
      .set('Authorization', `Bearer ${opd.token}`);
    expect(getDraft.status).toBe(200);
    expect(getDraft.body.data.draft.draftItems).toHaveLength(2);
    expect(getDraft.body.data.draft.clinicalNotes).toBe('Draft note 5M');

    const recQueueWhileDraft = await request(app)
      .get('/api/v1/store/prescriptions')
      .set('Authorization', `Bearer ${reception.token}`);
    expect(recQueueWhileDraft.body.data.prescriptions).toHaveLength(0);

    // Test 2 & 3: Submit 5 medicines in ONE prescription
    // Total: 1*100 + 2*200 + 3*300 + 4*400 + 5*500 = 100 + 400 + 900 + 1600 + 2500 = 5500 ETB
    const rx5Res = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${opd.token}`)
      .send({
        visitId: visit._id,
        prescriptionMethod: 'CLINIC_PHARMACY',
        idempotencyKey: 'rx-5-meds-01',
        clinicalNotes: 'Full 5 medicine therapy',
        items: meds.map((m, idx) => ({
          medicineId: m._id,
          medicineName: m.medicineName,
          strength: '500mg',
          dosage: '1 Tab',
          frequency: 'OD',
          durationDays: 5,
          quantity: idx + 1,
          route: 'ORAL',
        })),
      });
    expect(rx5Res.status).toBe(201);
    expect(rx5Res.body.data.items).toHaveLength(5);
    expect(rx5Res.body.data.invoice.totalAmount).toBe(5500);

    // Draft must be removed once prescription is submitted
    const getDraftAfter = await request(app)
      .get(`/api/v1/opd/visits/${visit._id}/prescription-draft`)
      .set('Authorization', `Bearer ${opd.token}`);
    expect(getDraftAfter.body.data.draft).toBeNull();

    // Reception pays combined 5500 ETB & dispenses all 5 medicines FEFO
    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-5m-rx')
      .send({ invoiceId: rx5Res.body.data.invoice._id, amount: 5500, paymentMethod: 'CASH' });

    const disp5 = await request(app)
      .post(`/api/v1/store/prescriptions/${rx5Res.body.data.prescription._id}/dispense`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'disp-5m-rx')
      .send({ notes: 'All 5 dispensed together' });
    expect(disp5.status).toBe(200);
    expect(disp5.body.data.prescription.dispenseStatus).toBe('DISPENSED');

    for (let i = 0; i < 5; i += 1) {
      const b = await InventoryBatch.findOne({ batchNumber: `BATCH-M${i + 1}` }).lean();
      expect(b.remainingQuantity).toBe(20 - (i + 1));
    }

    const completedVisit5 = await PatientVisit.findById(visit._id).lean();
    expect(completedVisit5.status).toBe('COMPLETED');
    expect(completedVisit5.completedAt).toBeTruthy();
  });

  it('enforces missing selling price guard and separates OPD vs Reception visit completion across advice, external & mixed visits', async () => {
    const admin = await loginAs('Admin', 'AdminComplete2026!');
    const opd = await loginAs('OPD doctor', 'OpdComplete2026!');
    const reception = await loginAs('Reception', 'RecComplete2026!');

    const futureExp = new Date(Date.now() + 365 * 86400000).toISOString();
    const zeroPriceMed = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        medicineName: 'Zero Price Med',
        genericName: 'ZeroMed',
        strength: '100mg',
        dosageForm: 'TABLET',
        category: 'Antibiotics',
        unit: 'TAB',
        sellingPrice: 0,
        purchasePrice: 0,
        initialStock: { batchNumber: 'BATCH-ZP-1', quantity: 10, expiryDate: futureExp },
      });
    expect(zeroPriceMed.status).toBe(201);

    const validMed = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        medicineName: 'Valid Price Med 500mg',
        genericName: 'ValidMed',
        strength: '500mg',
        dosageForm: 'TABLET',
        category: 'Antibiotics',
        unit: 'TAB',
        sellingPrice: 325,
        purchasePrice: 200,
        initialStock: { batchNumber: 'BATCH-VP-1', quantity: 20, expiryDate: futureExp },
      });
    expect(validMed.status).toBe(201);

    const regPatientVisit = async (name, phone) => {
      const reg = await request(app)
        .post('/api/v1/patients')
        .set('Authorization', `Bearer ${reception.token}`)
        .send({
          fullName: name,
          sex: 'MALE',
          ageYears: 30,
          phone,
          address: 'Addis',
          includeRegistrationFee: true,
          includeConsultationFee: false,
          requireRegistrationPaymentGate: true,
        });
      await request(app)
        .post('/api/v1/billing/payments')
        .set('Authorization', `Bearer ${reception.token}`)
        .set('Idempotency-Key', `pay-${phone}`)
        .send({ invoiceId: reg.body.data.invoice._id, amount: 100, paymentMethod: 'CASH' });
      await request(app)
        .post(`/api/v1/visits/${reg.body.data.visit._id}/send-to-opd`)
        .set('Authorization', `Bearer ${reception.token}`)
        .send({ assignedDoctorId: opd.user._id });
      await request(app)
        .post(`/api/v1/opd/visits/${reg.body.data.visit._id}/accept`)
        .set('Authorization', `Bearer ${opd.token}`);
      return reg.body.data.visit;
    };

    // 1. Advice-only visit: OPD Doctor can complete directly
    const adviceVisit = await regPatientVisit('Advice Only Patient', '+251911700001');
    const adviceComplete = await request(app)
      .post(`/api/v1/opd/visits/${adviceVisit._id}/complete`)
      .set('Authorization', `Bearer ${opd.token}`);
    expect(adviceComplete.status).toBe(200);
    expect(adviceComplete.body.data.visit.status).toBe('COMPLETED');
    expect(adviceComplete.body.data.visit.completedAt).toBeTruthy();

    // 2. External-only visit: OPD Doctor creates external Rx and completes visit without Reception dispensing
    const extVisit = await regPatientVisit('External Only Patient', '+251911700002');
    const extOnlyRx = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${opd.token}`)
      .send({
        visitId: extVisit._id,
        prescriptionMethod: 'EXTERNAL_MANUAL',
        idempotencyKey: 'rx-ext-only-comp',
        items: [{ medicineName: 'Outside Syrup', strength: '100ml', dosage: '5ml', frequency: 'BID', durationDays: 5, quantity: 1, route: 'ORAL' }],
      });
    expect(extOnlyRx.status).toBe(201);
    const extComplete = await request(app)
      .post(`/api/v1/opd/visits/${extVisit._id}/complete`)
      .set('Authorization', `Bearer ${opd.token}`);
    expect(extComplete.status).toBe(200);
    expect(extComplete.body.data.visit.status).toBe('COMPLETED');

    // 3. Mixed visit: rejects 0 selling price (409 MEDICINE_PRICE_MISSING), blocks OPD complete while clinic Rx pending, and completes on Reception dispense
    const mixedVisit = await regPatientVisit('Mixed Flow Patient', '+251911700003');
    const blockedZeroPrice = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${opd.token}`)
      .send({
        visitId: mixedVisit._id,
        prescriptionMethod: 'CLINIC_PHARMACY',
        items: [{ medicineId: zeroPriceMed.body.data.medicine._id, medicineName: 'Zero Price Med', dosage: '1', frequency: 'OD', durationDays: 3, quantity: 2, route: 'ORAL' }],
      });
    expect(blockedZeroPrice.status).toBe(409);
    expect(blockedZeroPrice.body.errorCode).toBe('MEDICINE_PRICE_MISSING');

    const clinicRx = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${opd.token}`)
      .send({
        visitId: mixedVisit._id,
        prescriptionMethod: 'CLINIC_PHARMACY',
        idempotencyKey: 'rx-mixed-clinic',
        items: [{ medicineId: validMed.body.data.medicine._id, medicineName: 'Valid Price Med 500mg', dosage: '1 tablet', frequency: 'Twice daily', durationDays: 5, quantity: 2, route: 'INJECTION' }],
      });
    expect(clinicRx.status).toBe(201);
    expect(clinicRx.body.data.invoice.totalAmount).toBe(650);

    const stockOverviewCheck = await request(app)
      .get('/api/v1/stock/overview?limit=100')
      .set('Authorization', `Bearer ${opd.token}`);
    expect(stockOverviewCheck.status).toBe(200);
    const validStockItem = stockOverviewCheck.body.data.items.find(
      (it) => it._id === validMed.body.data.medicine._id
    );
    expect(validStockItem.medicineName).toBe('Valid Price Med 500mg');
    expect(validStockItem.sellingPrice).toBe(325);
    expect(validStockItem.earliestBatchNumber).toBe('BATCH-VP-1');

    const mixExtRx = await request(app)
      .post('/api/v1/opd/prescriptions')
      .set('Authorization', `Bearer ${opd.token}`)
      .send({
        visitId: mixedVisit._id,
        prescriptionMethod: 'EXTERNAL_MANUAL',
        idempotencyKey: 'rx-mixed-ext',
        items: [{ medicineName: 'Nasal Spray', dosage: '1 spray', frequency: 'Twice daily', durationDays: 5, quantity: 1, route: 'NASAL' }],
      });
    expect(mixExtRx.status).toBe(201);

    const blockedComplete = await request(app)
      .post(`/api/v1/opd/visits/${mixedVisit._id}/complete`)
      .set('Authorization', `Bearer ${opd.token}`);
    expect(blockedComplete.status).toBe(409);
    expect(blockedComplete.body.errorCode).toBe('PENDING_CLINIC_PRESCRIPTION');

    await request(app)
      .post('/api/v1/billing/payments')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'pay-mixed-rx')
      .send({ invoiceId: clinicRx.body.data.invoice._id, amount: 650, paymentMethod: 'CASH' });

    const dispMixed = await request(app)
      .post(`/api/v1/store/prescriptions/${clinicRx.body.data.prescription._id}/dispense`)
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'disp-mixed-rx')
      .send({});
    expect(dispMixed.status).toBe(200);

    const finishedMix = await PatientVisit.findById(mixedVisit._id).lean();
    expect(finishedMix.status).toBe('COMPLETED');
    expect(finishedMix.completedAt).toBeTruthy();
  });

  it('supports atomic registration payment popup confirmation, idempotency replay, payment failure rollback & idempotent batch initialization', async () => {
    const admin = await loginAs('Admin', 'AdminPopup2026!');
    const opd1 = await loginAs('OPD doctor', 'OpdPopup2026!');
    const reception = await loginAs('Reception', 'RecPopup2026!');

    // 1. Payment failure (disabled method & mismatched fee) must roll back Patient, Visit, Invoice, Payment, Receipt, Notification
    const badMethodRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'atomic-reg-bad-method')
      .send({
        fullName: 'Rollback Method Patient',
        sex: 'MALE',
        ageYears: 30,
        phone: '+251911880001',
        address: 'Addis Ababa',
        assignedDoctorId: opd1.user._id,
        includeRegistrationFee: true,
        includeConsultationFee: false,
        collectRegistrationPayment: {
          paymentMethod: 'CRYPTO_INVALID',
          amount: 100,
        },
      });
    expect(badMethodRes.status).toBe(400);
    expect(badMethodRes.body.errorCode).toBe('PAYMENT_METHOD_DISABLED');
    expect(await Patient.countDocuments({ fullName: 'Rollback Method Patient' })).toBe(0);

    const badAmountRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', 'atomic-reg-bad-amount')
      .send({
        fullName: 'Rollback Amount Patient',
        sex: 'FEMALE',
        ageYears: 24,
        phone: '+251911880002',
        address: 'Addis Ababa',
        assignedDoctorId: opd1.user._id,
        includeRegistrationFee: true,
        includeConsultationFee: false,
        collectRegistrationPayment: {
          paymentMethod: 'CASH',
          amount: 50,
        },
      });
    expect(badAmountRes.status).toBe(400);
    expect(badAmountRes.body.errorCode).toBe('REGISTRATION_PAYMENT_AMOUNT_MISMATCH');
    expect(await Patient.countDocuments({ fullName: 'Rollback Amount Patient' })).toBe(0);
    expect(await Payment.countDocuments()).toBe(0);

    // 2. Valid atomic confirmation creates Patient, PAID Invoice, Payment, Receipt & queues directly to OPD_WAITING + notifies doctor
    const idemKey = 'atomic-reg-ok-001';
    const okRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', idemKey)
      .send({
        fullName: 'Popup Confirmed Patient',
        sex: 'FEMALE',
        ageYears: 28,
        phone: '+251911880003',
        address: 'Bole, Addis Ababa',
        assignedDoctorId: opd1.user._id,
        includeRegistrationFee: true,
        includeConsultationFee: false,
        collectRegistrationPayment: {
          paymentMethod: 'CASH',
          amount: 100,
          externalTransactionRef: 'CASH-REG-100',
        },
      });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.patient.patientCode).toMatch(/^BMC-/);
    expect(okRes.body.data.visit.status).toBe('OPD_WAITING');
    expect(String(okRes.body.data.visit.assignedDoctorId)).toBe(String(opd1.user._id));
    expect(okRes.body.data.invoice.status).toBe('PAID');
    expect(okRes.body.data.payment.amount).toBe(100);
    expect(okRes.body.data.receipt.receiptNumber).toMatch(/^RCP-/);

    // 3. Replaying same Idempotency-Key returns 200 replay without duplicate patient or payment
    const replayRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${reception.token}`)
      .set('Idempotency-Key', idemKey)
      .send({
        fullName: 'Popup Confirmed Patient',
        sex: 'FEMALE',
        ageYears: 28,
        phone: '+251911880003',
        address: 'Bole, Addis Ababa',
        assignedDoctorId: opd1.user._id,
        includeRegistrationFee: true,
        includeConsultationFee: false,
        collectRegistrationPayment: {
          paymentMethod: 'CASH',
          amount: 100,
        },
      });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.idempotentReplay).toBe(true);
    expect(await Patient.countDocuments({ fullName: 'Popup Confirmed Patient' })).toBe(1);
    expect(await Payment.countDocuments()).toBe(1);

    const opdNotif = await Notification.findOne({
      recipientUserId: opd1.user._id,
      relatedPatientId: okRes.body.data.patient._id,
    }).lean();
    expect(opdNotif).toBeTruthy();

    // 4. Medicine Batch Initialization endpoint: sets default dates without altering qty/prices/unverified status, preserves verified custom batch, creates 0-stock review batch for batchless med, and is idempotent
    const cat = await request(app).get('/api/v1/store/categories').set('Authorization', `Bearer ${admin.token}`);
    const antibioticsCat = cat.body.data.categories[0];

    const unverifiedMed = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        sku: 'TST-UNV-1',
        medicineName: 'Amoxicillin 500 mg',
        genericName: 'Amoxicillin',
        strength: '500 mg',
        categoryId: antibioticsCat._id,
        category: antibioticsCat.nameEn,
        dosageForm: 'CAPSULE',
        unit: 'CAP',
        purchasePrice: 200,
        sellingPrice: 300,
        reorderLevel: 5,
      });
    await InventoryBatch.create({
      medicineId: unverifiedMed.body.data.medicine._id,
      batchNumber: 'UNVERIFIED-INIT-TST-1',
      initialQuantity: 10,
      remainingQuantity: 10,
      unitCost: 200,
      sellingPrice: 300,
      isVerified: false,
      status: 'UNVERIFIED',
      manufactureDate: null,
      expiryDate: null,
    });

    const verifiedCustomMed = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        sku: 'MED-0047-TST',
        medicineName: 'Ambroxol Syrup',
        genericName: 'Ambroxol Syrup',
        strength: '30 mg/5 mL',
        categoryId: antibioticsCat._id,
        category: antibioticsCat.nameEn,
        dosageForm: 'SYRUP',
        unit: 'BOTTLE',
        purchasePrice: 200,
        sellingPrice: 300,
        reorderLevel: 5,
      });
    await InventoryBatch.create({
      medicineId: verifiedCustomMed.body.data.medicine._id,
      batchNumber: '020120',
      initialQuantity: 10,
      remainingQuantity: 10,
      unitCost: 200,
      sellingPrice: 300,
      isVerified: true,
      status: 'ACTIVE',
      manufactureDate: new Date('2026-12-10T00:00:00.000Z'),
      expiryDate: new Date('2027-10-15T00:00:00.000Z'),
    });

    const batchlessMed = await request(app)
      .post('/api/v1/store/medicines')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        sku: 'TST-NOBATCH-1',
        medicineName: 'Empty Batch Med',
        genericName: 'Empty Batch Med',
        strength: '10 mg',
        categoryId: antibioticsCat._id,
        category: antibioticsCat.nameEn,
        dosageForm: 'TABLET',
        unit: 'TAB',
        purchasePrice: 200,
        sellingPrice: 300,
        reorderLevel: 5,
      });

    const initRun1 = await request(app)
      .post('/api/v1/store/batches/initialize-defaults')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(initRun1.status).toBe(200);
    expect(initRun1.body.data.updatedBatchesCount).toBe(1);
    expect(initRun1.body.data.createdZeroStockCount).toBe(1);
    expect(initRun1.body.data.flaggedExistingDifferentDatesCount).toBe(1);
    expect(initRun1.body.data.flaggedExistingDifferentDates[0].batchNumber).toBe('020120');

    const updatedUnv = await InventoryBatch.findOne({ batchNumber: 'UNVERIFIED-INIT-TST-1' }).lean();
    expect(updatedUnv.remainingQuantity).toBe(10);
    expect(updatedUnv.sellingPrice).toBe(300);
    expect(updatedUnv.isVerified).toBe(false);
    expect(updatedUnv.status).toBe('UNVERIFIED');
    expect(updatedUnv.manufactureDate.toISOString().slice(0, 10)).toBe('2026-01-01');
    expect(updatedUnv.expiryDate.toISOString().slice(0, 10)).toBe('2028-06-01');

    const preservedCustom = await InventoryBatch.findOne({ batchNumber: '020120' }).lean();
    expect(preservedCustom.manufactureDate.toISOString().slice(0, 10)).toBe('2026-12-10');
    expect(preservedCustom.expiryDate.toISOString().slice(0, 10)).toBe('2027-10-15');
    expect(preservedCustom.isVerified).toBe(true);

    const zeroReviewBatch = await InventoryBatch.findOne({
      medicineId: batchlessMed.body.data.medicine._id,
    }).lean();
    expect(zeroReviewBatch.batchNumber).toBe('INIT-TST-NOBATCH-1-01');
    expect(zeroReviewBatch.remainingQuantity).toBe(0);
    expect(zeroReviewBatch.isVerified).toBe(false);
    expect(zeroReviewBatch.status).toBe('UNVERIFIED');

    // Second run must be 100% idempotent
    const initRun2 = await request(app)
      .post('/api/v1/store/batches/initialize-defaults')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(initRun2.status).toBe(200);
    expect(initRun2.body.data.updatedBatchesCount).toBe(0);
    expect(initRun2.body.data.createdZeroStockCount).toBe(0);
    expect(initRun2.body.data.preservedDefaultsCount).toBe(2);
    expect(initRun2.body.data.flaggedExistingDifferentDatesCount).toBe(1);
  });
});
