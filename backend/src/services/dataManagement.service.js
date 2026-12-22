import argon2 from 'argon2';
import User from '../models/User.js';
import Patient from '../models/Patient.js';
import PatientVisit from '../models/PatientVisit.js';
import Appointment from '../models/Appointment.js';
import PatientTransferEvent from '../models/PatientTransferEvent.js';
import Notification from '../models/Notification.js';
import Consultation from '../models/Consultation.js';
import VitalSign from '../models/VitalSign.js';
import Diagnosis from '../models/Diagnosis.js';
import Allergy from '../models/Allergy.js';
import Prescription from '../models/Prescription.js';
import PrescriptionItem from '../models/PrescriptionItem.js';
import UltrasoundReport from '../models/UltrasoundReport.js';
import UltrasoundRequest from '../models/UltrasoundRequest.js';
import LaboratoryRequest from '../models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../models/LaboratoryRequestItem.js';
import LaboratoryResult from '../models/LaboratoryResult.js';
import Invoice from '../models/Invoice.js';
import InvoiceItem from '../models/InvoiceItem.js';
import Payment from '../models/Payment.js';
import Receipt from '../models/Receipt.js';
import Refund from '../models/Refund.js';
import Purchase from '../models/Purchase.js';
import InventoryBatch from '../models/InventoryBatch.js';
import StockTransaction from '../models/StockTransaction.js';
import AuditLog from '../models/AuditLog.js';
import { ROLES, isAdminRole } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { recordAuditLog } from './audit.service.js';
import { createDatabaseBackup } from './backup.service.js';

export const RESET_CATEGORIES = Object.freeze([
  'FINANCIAL_TRANSACTIONS',
  'PATIENT_RECORDS',
  'MEDICAL_HISTORY',
  'LABORATORY_HISTORY',
  'STOCK_QUANTITIES',
  'LOGIN_ACTIVITY',
]);

const LOGIN_ACTIVITY_ACTIONS = [
  'AUTH_LOGIN_SUCCESS',
  'AUTH_LOGIN_FAILED',
  'AUTH_LOGIN_BLOCKED_INACTIVE',
  'AUTH_LOGOUT',
];

const verifyAdminDoublePassword = async ({ actor, password, confirmPassword, actionOnFail, reqMeta }) => {
  if (!actor || !isAdminRole(actor.role)) {
    throw new ApiError(403, 'FORBIDDEN', 'Only System Admin or Developer may execute this operation.');
  }
  if (!password || !confirmPassword) {
    throw new ApiError(400, 'PASSWORD_CONFIRMATION_REQUIRED', 'Enter your administrative password twice.');
  }
  if (password !== confirmPassword) {
    throw new ApiError(400, 'PASSWORD_CONFIRMATION_MISMATCH', 'Both administrative password entries must match.');
  }

  const adminUser = await User.findById(actor._id).select('+passwordHash');
  if (!adminUser) {
    throw new ApiError(404, 'USER_NOT_FOUND', 'Authenticated Admin account not found.');
  }
  const ok = await argon2.verify(adminUser.passwordHash, password);
  if (!ok) {
    await recordAuditLog({
      actor,
      action: actionOnFail,
      entityType: 'System',
      entityId: 'security',
      status: 'FAILURE',
      metadata: { reason: 'INVALID_ADMIN_PASSWORD' },
      reqMeta,
    });
    throw new ApiError(401, 'INVALID_ADMIN_PASSWORD', 'Administrative password verification failed.');
  }
};

export const getResetSummary = async () => {
  const [
    invoices,
    invoiceItems,
    payments,
    receipts,
    refunds,
    purchases,
    patients,
    visits,
    appointments,
    transfers,
    notifications,
    consultations,
    vitals,
    diagnoses,
    allergies,
    prescriptions,
    prescriptionItems,
    ultrasoundReports,
    labRequests,
    labRequestItems,
    labResults,
    ultrasoundRequests,
    batches,
    stockTransactions,
    loginActivity,
  ] = await Promise.all([
    Invoice.countDocuments(),
    InvoiceItem.countDocuments(),
    Payment.countDocuments(),
    Receipt.countDocuments(),
    Refund.countDocuments(),
    Purchase.countDocuments(),
    Patient.countDocuments(),
    PatientVisit.countDocuments(),
    Appointment.countDocuments(),
    PatientTransferEvent.countDocuments(),
    Notification.countDocuments(),
    Consultation.countDocuments(),
    VitalSign.countDocuments(),
    Diagnosis.countDocuments(),
    Allergy.countDocuments(),
    Prescription.countDocuments(),
    PrescriptionItem.countDocuments(),
    UltrasoundReport.countDocuments(),
    LaboratoryRequest.countDocuments(),
    LaboratoryRequestItem.countDocuments(),
    LaboratoryResult.countDocuments(),
    UltrasoundRequest.countDocuments(),
    InventoryBatch.countDocuments(),
    StockTransaction.countDocuments(),
    AuditLog.countDocuments({ action: { $in: LOGIN_ACTIVITY_ACTIONS } }),
  ]);

  return {
    categories: [
      {
        key: 'FINANCIAL_TRANSACTIONS',
        label: 'All Financial Transactions',
        isPrimary: true,
        description:
          'Clears Reception, OPD, Lab, Radiology, Pharmacy sales, Purchases/Expenses, Invoices, Payments, Receipts, and Refunds. Preserves patients, medical history, and stock items.',
        totalCount: invoices + invoiceItems + payments + receipts + refunds + purchases,
        breakdown: { invoices, invoiceItems, payments, receipts, refunds, purchases },
      },
      {
        key: 'PATIENT_RECORDS',
        label: 'Patient Records',
        isPrimary: false,
        description:
          'Removes registered patients, visits, appointments, transfer events, and related notifications.',
        totalCount: patients + visits + appointments + transfers + notifications,
        breakdown: { patients, visits, appointments, transfers, notifications },
      },
      {
        key: 'MEDICAL_HISTORY',
        label: 'Patient Medical History',
        isPrimary: false,
        description:
          'Removes consultations, vital signs, diagnoses, allergies, prescriptions, and ultrasound reports.',
        totalCount:
          consultations + vitals + diagnoses + allergies + prescriptions + prescriptionItems + ultrasoundReports,
        breakdown: {
          consultations,
          vitals,
          diagnoses,
          allergies,
          prescriptions,
          prescriptionItems,
          ultrasoundReports,
        },
      },
      {
        key: 'LABORATORY_HISTORY',
        label: 'Laboratory & Radiology History',
        isPrimary: false,
        description:
          'Removes laboratory requests, requested items, results, and ultrasound requests. Preserves test catalog and reference ranges.',
        totalCount: labRequests + labRequestItems + labResults + ultrasoundRequests,
        breakdown: { labRequests, labRequestItems, labResults, ultrasoundRequests },
      },
      {
        key: 'STOCK_QUANTITIES',
        label: 'Medical Stock Quantities',
        isPrimary: false,
        description:
          'Resets ONLY batch quantities (to zero or initial quantity). Never deletes medicines, categories, suppliers, names, prices, or units.',
        totalCount: batches,
        breakdown: { inventoryBatches: batches, stockTransactions },
        supportsMode: true,
      },
      {
        key: 'LOGIN_ACTIVITY',
        label: 'User Login Activity Records',
        isPrimary: false,
        description:
          'Clears login/logout audit entries only. All security, credential, backup, restore, and reset audit logs remain permanently preserved.',
        totalCount: loginActivity,
        breakdown: { loginAuditEntries: loginActivity },
      },
    ],
  };
};

export const executeDataReset = async (
  { categories = [], stockResetMode = 'ZERO', password, confirmPassword, confirmedDestructive = false },
  actor,
  reqMeta = {}
) => {
  if (!confirmedDestructive) {
    throw new ApiError(400, 'CONFIRMATION_REQUIRED', 'Explicit destructive confirmation is required.');
  }

  const validCats = [...new Set(categories)].filter((c) => RESET_CATEGORIES.includes(c));
  if (validCats.length === 0) {
    throw new ApiError(400, 'NO_RESET_CATEGORY_SELECTED', 'Select at least one data category to reset.');
  }

  await verifyAdminDoublePassword({
    actor,
    password,
    confirmPassword,
    actionOnFail: 'DATA_RESET_FAILED_AUTH',
    reqMeta,
  });

  // Always create a safety snapshot BEFORE executing destructive resets
  const safetyBackup = await createDatabaseBackup({
    actor,
    notes: `Automatic safety backup before data reset (${validCats.join(', ')})`,
    reqMeta,
  });

  const affectedCounts = {};
  const mode = stockResetMode === 'RESTORE_INITIAL' ? 'RESTORE_INITIAL' : 'ZERO';

  if (validCats.includes('FINANCIAL_TRANSACTIONS')) {
    const [payDel, rcpDel, refDel, invItemDel, invDel, purDel] = await Promise.all([
      Payment.deleteMany({}),
      Receipt.deleteMany({}),
      Refund.deleteMany({}),
      InvoiceItem.deleteMany({}),
      Invoice.deleteMany({}),
      Purchase.deleteMany({}),
    ]);

    // Unlink invoice references from preserved clinical requests so patient/medical history stays clean
    await Promise.all([
      LaboratoryRequest.updateMany({}, { $set: { invoiceId: null, paymentStatus: 'UNPAID' } }),
      UltrasoundRequest.updateMany({}, { $set: { invoiceId: null } }),
      Prescription.updateMany({}, { $set: { invoiceId: null } }),
      InventoryBatch.updateMany({}, { $set: { purchaseId: null } }),
    ]);

    affectedCounts.FINANCIAL_TRANSACTIONS = {
      payments: payDel.deletedCount || 0,
      receipts: rcpDel.deletedCount || 0,
      refunds: refDel.deletedCount || 0,
      invoiceItems: invItemDel.deletedCount || 0,
      invoices: invDel.deletedCount || 0,
      purchases: purDel.deletedCount || 0,
    };
  }

  if (validCats.includes('LABORATORY_HISTORY')) {
    const [lrRes, lrItem, lrReq, usReq] = await Promise.all([
      LaboratoryResult.deleteMany({}),
      LaboratoryRequestItem.deleteMany({}),
      LaboratoryRequest.deleteMany({}),
      UltrasoundRequest.deleteMany({}),
    ]);
    affectedCounts.LABORATORY_HISTORY = {
      labResults: lrRes.deletedCount || 0,
      labRequestItems: lrItem.deletedCount || 0,
      labRequests: lrReq.deletedCount || 0,
      ultrasoundRequests: usReq.deletedCount || 0,
    };
  }

  if (validCats.includes('MEDICAL_HISTORY')) {
    const [cons, vit, diag, alg, rxIt, rx, usRep] = await Promise.all([
      Consultation.deleteMany({}),
      VitalSign.deleteMany({}),
      Diagnosis.deleteMany({}),
      Allergy.deleteMany({}),
      PrescriptionItem.deleteMany({}),
      Prescription.deleteMany({}),
      UltrasoundReport.deleteMany({}),
    ]);
    affectedCounts.MEDICAL_HISTORY = {
      consultations: cons.deletedCount || 0,
      vitals: vit.deletedCount || 0,
      diagnoses: diag.deletedCount || 0,
      allergies: alg.deletedCount || 0,
      prescriptionItems: rxIt.deletedCount || 0,
      prescriptions: rx.deletedCount || 0,
      ultrasoundReports: usRep.deletedCount || 0,
    };
  }

  if (validCats.includes('PATIENT_RECORDS')) {
    const [pat, vis, appt, tr, notif] = await Promise.all([
      Patient.deleteMany({}),
      PatientVisit.deleteMany({}),
      Appointment.deleteMany({}),
      PatientTransferEvent.deleteMany({}),
      Notification.deleteMany({}),
    ]);
    affectedCounts.PATIENT_RECORDS = {
      patients: pat.deletedCount || 0,
      visits: vis.deletedCount || 0,
      appointments: appt.deletedCount || 0,
      transfers: tr.deletedCount || 0,
      notifications: notif.deletedCount || 0,
    };
  }

  if (validCats.includes('STOCK_QUANTITIES')) {
    let modifiedBatches = 0;
    if (mode === 'RESTORE_INITIAL') {
      const now = new Date();
      const allBatches = await InventoryBatch.find({}).lean();
      for (const b of allBatches) {
        const isExpired = b.expiryDate && new Date(b.expiryDate) < now;
        await InventoryBatch.updateOne(
          { _id: b._id },
          {
            $set: {
              remainingQuantity: b.initialQuantity,
              status: isExpired ? 'EXPIRED' : 'ACTIVE',
            },
          }
        );
        modifiedBatches += 1;
      }
    } else {
      const upd = await InventoryBatch.updateMany(
        {},
        { $set: { remainingQuantity: 0, status: 'DEPLETED' } }
      );
      modifiedBatches = upd.modifiedCount || 0;
    }

    affectedCounts.STOCK_QUANTITIES = {
      batchesUpdated: modifiedBatches,
      mode,
      stockItemsPreserved: true,
    };
  }

  if (validCats.includes('LOGIN_ACTIVITY')) {
    const del = await AuditLog.deleteMany({ action: { $in: LOGIN_ACTIVITY_ACTIONS } });
    affectedCounts.LOGIN_ACTIVITY = {
      loginAuditEntriesDeleted: del.deletedCount || 0,
    };
  }

  // Immutable audit entry — always preserved!
  const auditEntry = await recordAuditLog({
    actor,
    action: 'DATA_RESET_EXECUTED',
    entityType: 'System',
    entityId: 'reset',
    status: 'SUCCESS',
    metadata: {
      categories: validCats,
      stockResetMode: validCats.includes('STOCK_QUANTITIES') ? mode : null,
      affectedCounts,
      safetyBackupNumber: safetyBackup.backupNumber,
    },
    reqMeta,
  });

  return {
    categories: validCats,
    stockResetMode: validCats.includes('STOCK_QUANTITIES') ? mode : null,
    affectedCounts,
    safetyBackupNumber: safetyBackup.backupNumber,
    auditLogId: auditEntry?._id || null,
    executedAt: new Date().toISOString(),
  };
};

export const getDeveloperAccessStatus = async () => {
  const accounts = await User.find({ role: ROLES.DEVELOPER })
    .select('username displayName role department isActive mustChangePassword lastLoginAt passwordChangedAt createdAt updatedAt')
    .lean();

  const recentEvents = await AuditLog.find({
    $or: [
      { actorRole: ROLES.DEVELOPER },
      { action: { $in: ['DEVELOPER_ACCOUNT_PROVISIONED', 'DEVELOPER_ACCESS_UPDATED'] } },
    ],
  })
    .sort({ timestamp: -1 })
    .limit(20)
    .select('timestamp actorUsernameSnapshot actorRole action status metadata')
    .lean();

  return {
    accounts,
    recentEvents,
  };
};

export const toggleDeveloperAccess = async (devUserId, isActive, actor, reqMeta = {}) => {
  const devUser = await User.findById(devUserId);
  if (!devUser || devUser.role !== ROLES.DEVELOPER) {
    throw new ApiError(404, 'DEVELOPER_ACCOUNT_NOT_FOUND', 'Developer account not found.');
  }

  devUser.isActive = Boolean(isActive);
  devUser.updatedBy = actor._id;
  if (!devUser.isActive) {
    // Immediately invalidate active tokens upon revocation
    devUser.tokenVersion = Number(devUser.tokenVersion || 0) + 1;
  }
  await devUser.save();

  await recordAuditLog({
    actor,
    action: 'DEVELOPER_ACCESS_UPDATED',
    entityType: 'User',
    entityId: String(devUser._id),
    targetUserId: devUser._id,
    status: 'SUCCESS',
    metadata: {
      username: devUser.username,
      isActive: devUser.isActive,
    },
    reqMeta,
  });

  return devUser.toJSON();
};
