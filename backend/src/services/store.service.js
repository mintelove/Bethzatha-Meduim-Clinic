import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import {
  CLINIC_EXCEL_COLORS,
  addClinicExcelBanner,
  sanitizeSheetName,
  styleExcelDataRow,
  styleExcelHeaderAndFreeze,
} from '../utils/exportDesignSystem.js';
import {
  createA4PdfDocument,
  drawA4ClinicHeader,
  drawA4KpiSummaryGrid,
  drawA4SectionTitle,
  drawA4TransactionTable,
  attachA4Footers,
  fmtEtb,
  fmtNum as fmtA4Num,
  getStatusTone,
  resolveOrientation,
} from '../utils/a4FinancialPrintSystem.js';
import Medicine from '../models/Medicine.js';
import MedicineCategory from '../models/MedicineCategory.js';
import Supplier from '../models/Supplier.js';
import Purchase from '../models/Purchase.js';
import InventoryBatch from '../models/InventoryBatch.js';
import StockTransaction from '../models/StockTransaction.js';
import Prescription from '../models/Prescription.js';
import PrescriptionItem from '../models/PrescriptionItem.js';
import Invoice from '../models/Invoice.js';
import InvoiceItem from '../models/InvoiceItem.js';
import Payment from '../models/Payment.js';
import Receipt from '../models/Receipt.js';
import Patient from '../models/Patient.js';
import PatientVisit from '../models/PatientVisit.js';
import PatientTransferEvent from '../models/PatientTransferEvent.js';
import Notification from '../models/Notification.js';
import { getOrCreateGlobalSettings } from '../models/Setting.js';
import { getNextSequence } from '../models/Counter.js';
import { ROLES, VISIT_STATUSES, QUEUE_STATUSES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { recordAuditLog } from './audit.service.js';
import { markLinkedAppointmentsCompleted } from './appointment.service.js';
import { dispatchNotification } from './notification.service.js';
import { acknowledgeTransfersByVisit } from './transfer.service.js';
import { classifyStockStatus } from './stock.service.js';
import { resolveDateWindow, getLocalYmd } from './admin.service.js';
import {
  normalizeExpirySettings,
  getLocalYmdInTz,
  classifyBatchExpiryStatus,
} from './expiryNotification.service.js';
import { resolveDateIntervals, buildDateIntervalsMongoClause } from '../utils/dateFilter.js';
import { getIO } from '../config/socket.js';

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const roundMoney = (val) => Math.round((Number(val) + Number.EPSILON) * 100) / 100;
const getDateBucket = (date = new Date()) => getLocalYmd(date, 'Africa/Addis_Ababa');
const formatCompactDate = (date = new Date()) => getDateBucket(date).replace(/-/g, '');

const emitEvent = (event, payload) => {
  const io = getIO();
  if (io) io.emit(event, payload);
};

const buildDateRangeFilter = (startDate, endDate, extra = {}) => {
  const resolved = resolveDateIntervals(
    { startDate, endDate, ...extra },
    { defaultPreset: null, defaultTimezone: 'Africa/Addis_Ababa' }
  );
  if (!resolved || !resolved.utcRanges?.length) return null;
  if (resolved.utcRanges.length === 1) {
    return { $gte: resolved.utcRanges[0].startUtc, $lte: resolved.utcRanges[0].endUtc };
  }
  return { $gte: resolved.utcRanges[0].startUtc, $lte: resolved.utcRanges[resolved.utcRanges.length - 1].endUtc };
};

/**
 * Helper to generate unique sequential stock ledger transaction entries inside a session.
 */
const createLedgerEntry = async (
  {
    medicineId,
    batchId,
    transactionType,
    previousQuantity,
    quantityChange,
    newQuantity,
    unitCostSnapshot = null,
    costDataStatus = 'RECORDED',
    sellingPriceSnapshot = 0,
    batchNumberSnapshot = '',
    branch = 'Main Clinic',
    allocationGroupId = '',
    allocationSequence = 1,
    referenceType,
    referenceId = '',
    referenceNumber = '',
    responsibleUserId,
    reason = '',
    occurredAt = new Date(),
  },
  session
) => {
  const bucket = getDateBucket(occurredAt);
  const compact = formatCompactDate(occurredAt);
  const seq = await getNextSequence(`stocktx:${bucket}`, session);
  const transactionNumber = `STK-${compact}-${String(seq).padStart(4, '0')}`;

  const [tx] = await StockTransaction.create(
    [
      {
        transactionNumber,
        medicineId,
        batchId,
        transactionType,
        previousQuantity,
        quantityChange,
        newQuantity,
        unitCostSnapshot,
        costDataStatus,
        sellingPriceSnapshot,
        batchNumberSnapshot,
        branch: String(branch || '').trim() || 'Main Clinic',
        allocationGroupId,
        allocationSequence,
        referenceType,
        referenceId: String(referenceId || ''),
        referenceNumber,
        responsibleUserId,
        reason,
        occurredAt,
      },
    ],
    { session }
  );
  return tx;
};

/**
 * Computes per-medicine live batch aggregates (usable vs expired vs near-expiry) cleanly.
 */
const computeMedicineStockStats = async (medicineIds = [], settings) => {
  const filter = medicineIds.length ? { medicineId: { $in: medicineIds } } : {};
  const batches = await InventoryBatch.find(filter).lean();

  const now = new Date();
  const nearExpiryThreshold = new Date(
    now.getTime() + settings.expiryAlertDays * 24 * 60 * 60 * 1000
  );

  const statsMap = new Map();
  const ensureEntry = (id) => {
    const key = id.toString();
    if (!statsMap.has(key)) {
      statsMap.set(key, {
        availableQuantity: 0,
        unverifiedQuantity: 0,
        expiredQuantity: 0,
        quarantinedQuantity: 0,
        nearExpiryQuantity: 0,
        costValuation: 0,
        sellingValuation: 0,
        earliestExpiry: null,
        primaryManufactureDate: null,
        activeBatchesCount: 0,
        primaryBatchNumber: '',
        primaryBatchId: null,
        unverifiedBatchId: null,
        unverifiedBatchNumber: '',
        unverifiedManufactureDate: null,
        unverifiedExpiryDate: null,
      });
    }
    return statsMap.get(key);
  };

  for (const b of batches) {
    const entry = ensureEntry(b.medicineId);
    if (b.remainingQuantity <= 0) continue;

    if (b.status === 'UNVERIFIED' || b.isVerified === false || !b.expiryDate) {
      entry.unverifiedQuantity += b.remainingQuantity;
      if (!entry.unverifiedBatchId) {
        entry.unverifiedBatchId = b._id;
        entry.unverifiedBatchNumber = b.batchNumber;
        entry.unverifiedManufactureDate = b.manufactureDate || null;
        entry.unverifiedExpiryDate = b.expiryDate || null;
      }
      continue;
    }

    const exp = new Date(b.expiryDate);
    if (b.status === 'QUARANTINED') {
      entry.quarantinedQuantity += b.remainingQuantity;
    } else if (b.status === 'EXPIRED' || exp <= now) {
      entry.expiredQuantity += b.remainingQuantity;
    } else if (b.status === 'ACTIVE') {
      entry.availableQuantity += b.remainingQuantity;
      entry.activeBatchesCount += 1;
      if (!entry.primaryBatchId) {
        entry.primaryBatchId = b._id;
        entry.primaryBatchNumber = b.batchNumber;
        entry.primaryManufactureDate = b.manufactureDate || null;
      }
      entry.costValuation = roundMoney(
        entry.costValuation + b.remainingQuantity * (b.unitCost || 0)
      );
      if (b.sellingPrice != null) {
        entry.sellingValuation = roundMoney(
          entry.sellingValuation + b.remainingQuantity * b.sellingPrice
        );
      }
      if (exp <= nearExpiryThreshold) {
        entry.nearExpiryQuantity += b.remainingQuantity;
      }
      if (!entry.earliestExpiry || exp < entry.earliestExpiry) {
        entry.earliestExpiry = exp;
        if (b.manufactureDate) {
          entry.primaryManufactureDate = b.manufactureDate;
        }
      }
    }
  }

  return statsMap;
};

const emitAlertNotificationOnceDaily = async ({
  type,
  entityId,
  titleEn,
  titleAm,
  messageEn,
  messageAm,
  severity,
}) => {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const existing = await Notification.findOne({
    type,
    entityId: String(entityId),
    createdAt: { $gte: since },
  }).lean();
  if (existing) return null;

  const doc = await Notification.create({
    recipientUserId: null,
    recipientRole: ROLES.SYSTEM_ADMIN,
    type,
    titleEn,
    titleAm,
    messageEn,
    messageAm,
    severity,
    entityType: 'Medicine',
    entityId: String(entityId),
  });
  emitEvent('notification:new', { notification: doc.toObject() });
  return doc;
};

/* -------------------------------------------------------------------------- */
/* 1. STORE DASHBOARD & ALERTS                                                */
/* -------------------------------------------------------------------------- */

export const getStoreDashboardSummary = async () => {
  const settings = await getOrCreateGlobalSettings();
  const now = new Date();
  const nearExpiryThreshold = new Date(
    now.getTime() + settings.expiryAlertDays * 24 * 60 * 60 * 1000
  );
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [
    activeMedicines,
    totalCategories,
    allBatches,
    recentPurchases,
    recentDispensing,
    recentPurchasesCount,
    recentDispensingCount,
  ] = await Promise.all([
    Medicine.find({ isActive: true }).sort({ genericName: 1 }).lean(),
    MedicineCategory.countDocuments({ isActive: true }),
    InventoryBatch.find({ remainingQuantity: { $gt: 0 } })
      .populate('medicineId', 'sku genericName brandName strength unit sellingPrice reorderLevel')
      .sort({ expiryDate: 1 })
      .lean(),
    Purchase.find({})
      .sort({ receivedDate: -1 })
      .limit(5)
      .populate('supplierId', 'name supplierCode')
      .populate('receivedBy', 'username displayName')
      .lean(),
    StockTransaction.find({ transactionType: 'DISPENSING' })
      .sort({ occurredAt: -1 })
      .limit(5)
      .populate('medicineId', 'sku genericName unit')
      .populate('batchId', 'batchNumber expiryDate')
      .populate('responsibleUserId', 'username displayName')
      .lean(),
    Purchase.countDocuments({ receivedDate: { $gte: thirtyDaysAgo } }),
    StockTransaction.countDocuments({
      transactionType: 'DISPENSING',
      occurredAt: { $gte: thirtyDaysAgo },
    }),
  ]);

  const statsMap = await computeMedicineStockStats(
    activeMedicines.map((m) => m._id),
    settings
  );

  let verifiedStockQuantity = 0;
  let unverifiedStockQuantity = 0;
  let totalCostValue = 0;
  let totalSellingValue = 0;
  let outOfStockCount = 0;
  const lowStockAlerts = [];

  for (const med of activeMedicines) {
    const stat = statsMap.get(med._id.toString()) || {
      availableQuantity: 0,
      unverifiedQuantity: 0,
      costValuation: 0,
      sellingValuation: 0,
    };
    verifiedStockQuantity += stat.availableQuantity;
    unverifiedStockQuantity += stat.unverifiedQuantity;
    const totalForMed = stat.availableQuantity + stat.unverifiedQuantity;
    totalCostValue = roundMoney(totalCostValue + stat.costValuation);
    totalSellingValue = roundMoney(
      totalSellingValue + totalForMed * (med.sellingPrice || 0)
    );
    if (totalForMed === 0) outOfStockCount += 1;
    if (stat.availableQuantity <= med.reorderLevel) {
      lowStockAlerts.push({
        medicineId: med._id,
        sku: med.sku,
        genericName: med.genericName,
        unit: med.unit,
        availableQuantity: stat.availableQuantity,
        unverifiedQuantity: stat.unverifiedQuantity,
        reorderLevel: med.reorderLevel,
        status: stat.availableQuantity === 0 ? 'OUT_OF_STOCK' : 'LOW_STOCK',
      });
    }
  }

  const nearExpiryAlerts = [];
  const expiredAlerts = [];
  const unverifiedAlerts = [];
  for (const b of allBatches) {
    if (b.status === 'UNVERIFIED' || b.isVerified === false || !b.expiryDate) {
      unverifiedAlerts.push({
        batchId: b._id,
        batchNumber: b.batchNumber,
        remainingQuantity: b.remainingQuantity,
        medicine: b.medicineId,
      });
      continue;
    }
    const exp = new Date(b.expiryDate);
    if (b.status === 'EXPIRED' || (b.status === 'ACTIVE' && exp <= now)) {
      expiredAlerts.push({
        batchId: b._id,
        batchNumber: b.batchNumber,
        expiryDate: b.expiryDate,
        remainingQuantity: b.remainingQuantity,
        medicine: b.medicineId,
      });
    } else if (b.status === 'ACTIVE' && exp > now && exp <= nearExpiryThreshold) {
      nearExpiryAlerts.push({
        batchId: b._id,
        batchNumber: b.batchNumber,
        expiryDate: b.expiryDate,
        remainingQuantity: b.remainingQuantity,
        daysToExpiry: Math.ceil((exp.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)),
        medicine: b.medicineId,
      });
    }
  }

  return {
    kpis: {
      totalMedicineTypes: activeMedicines.length,
      totalCategories,
      totalStockQuantity: verifiedStockQuantity + unverifiedStockQuantity,
      verifiedStockQuantity,
      unverifiedStockQuantity,
      lowStockCount: lowStockAlerts.length,
      outOfStockCount,
      expiringCount: nearExpiryAlerts.length,
      expiredCount: expiredAlerts.length,
      unverifiedCount: unverifiedAlerts.length,
      recentPurchasesCount,
      recentDispensingCount,
      inventoryValuation: {
        costValue: totalCostValue,
        sellingValue: totalSellingValue,
        currency: settings.currency,
      },
    },
    alerts: {
      lowStockAlerts,
      nearExpiryAlerts,
      expiredAlerts,
      unverifiedAlerts,
      expiryAlertDays: settings.expiryAlertDays,
    },
    recentPurchases,
    recentDispensing,
  };
};

/* -------------------------------------------------------------------------- */
/* 2. MEDICINE CATALOG & CATEGORIES                                           */
/* -------------------------------------------------------------------------- */

export const listMedicineCategories = async ({ q, status = 'ALL' } = {}) => {
  const filter = {};
  if (status === 'ACTIVE') filter.isActive = true;
  if (status === 'INACTIVE') filter.isActive = false;
  if (q && q.trim()) {
    const regex = new RegExp(escapeRegex(q.trim()), 'i');
    filter.$or = [{ nameEn: regex }, { nameAm: regex }, { code: regex }, { description: regex }];
  }

  const [categories, activeMeds] = await Promise.all([
    MedicineCategory.find(filter).sort({ nameEn: 1 }).lean(),
    Medicine.find({ isActive: true }).select('_id category reorderLevel').lean(),
  ]);

  const activeMedIds = activeMeds.map((m) => m._id);
  const batchSums = activeMedIds.length
    ? await InventoryBatch.aggregate([
        {
          $match: {
            medicineId: { $in: activeMedIds },
            status: 'ACTIVE',
            isVerified: { $ne: false },
          },
        },
        {
          $group: {
            _id: '$medicineId',
            qty: { $sum: '$remainingQuantity' },
          },
        },
      ])
    : [];

  const qtyByMed = new Map(batchSums.map((b) => [String(b._id), Number(b.qty || 0)]));

  const medCounts = await Medicine.aggregate([
    {
      $group: {
        _id: '$category',
        medicineCount: { $sum: 1 },
        activeMedicineCount: { $sum: { $cond: ['$isActive', 1, 0] } },
      },
    },
  ]);

  const stockStatsByCat = new Map();
  for (const med of activeMeds) {
    const key = med.category;
    const prev = stockStatsByCat.get(key) || { totalStock: 0, lowStockCount: 0 };
    const qty = qtyByMed.get(String(med._id)) || 0;
    const reorder = Number(med.reorderLevel ?? 0);
    prev.totalStock += qty;
    if (qty <= reorder) prev.lowStockCount += 1;
    stockStatsByCat.set(key, prev);
  }

  const countMap = new Map(medCounts.map((c) => [c._id, c]));
  return categories.map((cat) => {
    const stats = countMap.get(cat.nameEn) || { medicineCount: 0, activeMedicineCount: 0 };
    const sStats = stockStatsByCat.get(cat.nameEn) || { totalStock: 0, lowStockCount: 0 };
    return {
      ...cat,
      icon: cat.icon || 'pill',
      color: cat.color || '#168BFF',
      medicineCount: stats.medicineCount,
      activeMedicineCount: stats.activeMedicineCount,
      totalStock: sStats.totalStock,
      lowStockCount: sStats.lowStockCount,
    };
  });
};

const generateUniqueCategoryCode = async (nameEn) => {
  const base =
    String(nameEn || 'CAT')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24) || 'CAT';
  const existingCodes = new Set(
    (await MedicineCategory.find({}).select('code').lean()).map((c) => String(c.code || '').toUpperCase())
  );
  if (!existingCodes.has(base) && base.length >= 2) return base;
  for (let i = 2; i < 99; i += 1) {
    const candidate = `${base.slice(0, 25)}_${i}`;
    if (!existingCodes.has(candidate)) return candidate;
  }
  return `CAT_${Date.now().toString().slice(-6)}`;
};

export const createMedicineCategory = async (payload, actor, reqMeta = {}) => {
  const code = payload.code?.trim()
    ? payload.code.trim().toUpperCase()
    : await generateUniqueCategoryCode(payload.nameEn);
  const exists = await MedicineCategory.findOne({
    $or: [{ code }, { nameEn: payload.nameEn.trim() }],
  });
  if (exists) {
    throw new ApiError(409, 'CATEGORY_EXISTS', 'Medicine category code or name already exists.');
  }
  const cat = await MedicineCategory.create({
    code,
    nameEn: payload.nameEn.trim(),
    nameAm: payload.nameAm?.trim() || '',
    description: payload.description?.trim() || '',
    icon: payload.icon?.trim() || 'pill',
    color: payload.color?.trim() || '#168BFF',
    isActive: payload.isActive !== false,
  });
  await recordAuditLog({
    actor,
    action: 'MEDICINE_CATEGORY_CREATED',
    entityType: 'MedicineCategory',
    entityId: cat._id,
    metadata: { code: cat.code, nameEn: cat.nameEn, icon: cat.icon, color: cat.color },
    reqMeta,
  });
  return cat.toObject();
};

export const updateMedicineCategory = async (categoryId, payload, actor, reqMeta = {}) => {
  const cat = await MedicineCategory.findById(categoryId);
  if (!cat) {
    throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Medicine category not found.');
  }

  const oldName = cat.nameEn;
  if (payload.code && payload.code.trim().toUpperCase() !== cat.code) {
    const normalizedCode = payload.code.trim().toUpperCase();
    const dup = await MedicineCategory.findOne({ code: normalizedCode, _id: { $ne: cat._id } });
    if (dup) {
      throw new ApiError(409, 'CATEGORY_EXISTS', `Category code "${normalizedCode}" already exists.`);
    }
    cat.code = normalizedCode;
  }
  if (payload.nameEn && payload.nameEn.trim() !== cat.nameEn) {
    const normalizedName = payload.nameEn.trim();
    const dup = await MedicineCategory.findOne({ nameEn: normalizedName, _id: { $ne: cat._id } });
    if (dup) {
      throw new ApiError(409, 'CATEGORY_EXISTS', `Category name "${normalizedName}" already exists.`);
    }
    cat.nameEn = normalizedName;
  }
  if (payload.nameAm !== undefined) cat.nameAm = payload.nameAm.trim();
  if (payload.description !== undefined) cat.description = payload.description.trim();
  if (payload.icon !== undefined) cat.icon = payload.icon.trim() || 'pill';
  if (payload.color !== undefined) cat.color = payload.color.trim() || '#168BFF';
  if (payload.isActive !== undefined) cat.isActive = payload.isActive;

  await cat.save();
  if (cat.nameEn !== oldName) {
    await Medicine.updateMany({ categoryId: cat._id }, { $set: { category: cat.nameEn } });
    await Medicine.updateMany({ category: oldName }, { $set: { category: cat.nameEn, categoryId: cat._id } });
  }

  await recordAuditLog({
    actor,
    action: 'MEDICINE_CATEGORY_UPDATED',
    entityType: 'MedicineCategory',
    entityId: cat._id,
    metadata: { oldName, newName: cat.nameEn, icon: cat.icon, color: cat.color, isActive: cat.isActive },
    reqMeta,
  });
  return cat.toObject();
};

export const deleteMedicineCategory = async (categoryId, actor, reqMeta = {}) => {
  const cat = await MedicineCategory.findById(categoryId);
  if (!cat) {
    throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Medicine category not found.');
  }

  const linkedMedicinesCount = await Medicine.countDocuments({
    $or: [{ categoryId: cat._id }, { category: cat.nameEn }],
  });
  if (linkedMedicinesCount > 0) {
    throw new ApiError(
      409,
      'CATEGORY_IN_USE',
      `Category "${cat.nameEn}" currently contains ${linkedMedicinesCount} medicine(s) and cannot be deleted. Reassign medicines or deactivate the category instead.`
    );
  }

  await MedicineCategory.deleteOne({ _id: cat._id });
  await recordAuditLog({
    actor,
    action: 'MEDICINE_CATEGORY_DELETED',
    entityType: 'MedicineCategory',
    entityId: cat._id,
    metadata: { code: cat.code, nameEn: cat.nameEn },
    reqMeta,
  });
  return { deleted: true, categoryId: cat._id };
};

export const reassignMedicineCategory = async (sourceCategoryId, targetCategoryId, actor, reqMeta = {}) => {
  if (String(sourceCategoryId) === String(targetCategoryId)) {
    throw new ApiError(400, 'SAME_CATEGORY', 'Source and target categories must differ.');
  }
  const [sourceCat, targetCat] = await Promise.all([
    MedicineCategory.findById(sourceCategoryId),
    MedicineCategory.findById(targetCategoryId),
  ]);
  if (!sourceCat || !targetCat) {
    throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Source or target medicine category not found.');
  }

  const updateRes = await Medicine.updateMany(
    { $or: [{ categoryId: sourceCat._id }, { category: sourceCat.nameEn }] },
    { $set: { category: targetCat.nameEn, categoryId: targetCat._id } }
  );

  await recordAuditLog({
    actor,
    action: 'MEDICINE_CATEGORY_REASSIGNED',
    entityType: 'MedicineCategory',
    entityId: sourceCat._id,
    metadata: {
      fromCategory: sourceCat.nameEn,
      toCategory: targetCat.nameEn,
      movedCount: updateRes.modifiedCount,
    },
    reqMeta,
  });

  emitEvent('stock:updated', { action: 'CATEGORY_REASSIGNED' });
  return {
    movedCount: updateRes.modifiedCount,
    sourceCategory: sourceCat.toObject(),
    targetCategory: targetCat.toObject(),
  };
};

export const listStoreMedicines = async ({
  q,
  category = 'ALL',
  status = 'ALL',
  availability = 'ALL',
  page = 1,
  limit = 50,
  viewerRole = ROLES.SYSTEM_ADMIN,
}) => {
  const settings = await getOrCreateGlobalSettings();
  const filter = {};
  if (status === 'ACTIVE') filter.isActive = true;
  if (status === 'INACTIVE') filter.isActive = false;
  if (category && category !== 'ALL') filter.category = category;
  if (q) {
    const regex = new RegExp(escapeRegex(q.trim()), 'i');
    filter.$or = [
      { sku: regex },
      { genericName: regex },
      { brandName: regex },
      { strength: regex },
      { category: regex },
      { manufacturer: regex },
    ];
  }

  const [allMatched, distinctCats] = await Promise.all([
    Medicine.find(filter).sort({ genericName: 1 }).lean(),
    Medicine.distinct('category'),
  ]);

  const statsMap = await computeMedicineStockStats(
    allMatched.map((m) => m._id),
    settings
  );

  let enriched = allMatched.map((m) => {
    const stat = statsMap.get(m._id.toString()) || {
      availableQuantity: 0,
      unverifiedQuantity: 0,
      expiredQuantity: 0,
      nearExpiryQuantity: 0,
      earliestExpiry: null,
      primaryManufactureDate: null,
      activeBatchesCount: 0,
      primaryBatchNumber: '',
      primaryBatchId: null,
      unverifiedBatchId: null,
      unverifiedBatchNumber: '',
      unverifiedManufactureDate: null,
      unverifiedExpiryDate: null,
    };
    const totalQuantity = stat.availableQuantity + stat.unverifiedQuantity;
    const stockStatus = classifyStockStatus(stat.availableQuantity, m.reorderLevel);
    const warnings = [];
    if (stat.unverifiedQuantity > 0) warnings.push('UNVERIFIED_BATCH');
    if (stockStatus === 'OUT_OF_STOCK') warnings.push('OUT_OF_STOCK');
    else if (stockStatus === 'CRITICAL_STOCK') warnings.push('CRITICAL_STOCK');
    else if (stockStatus === 'LOW_STOCK') warnings.push('LOW_STOCK');
    if (stat.nearExpiryQuantity > 0) warnings.push('NEAR_EXPIRY');
    if (stat.expiredQuantity > 0) warnings.push('EXPIRED_BATCH_PRESENT');

    const isAdminViewer = [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(viewerRole);
    const { purchasePrice: rawPurchasePrice, ...medWithoutCost } = m;
    const medBase = isAdminViewer ? m : medWithoutCost;
    const hasPurchasePrice =
      rawPurchasePrice !== null &&
      rawPurchasePrice !== undefined &&
      Number.isFinite(Number(rawPurchasePrice));

    return {
      ...medBase,
      ...(isAdminViewer
        ? {
            purchasePrice: hasPurchasePrice ? roundMoney(rawPurchasePrice) : null,
            hasPurchasePrice,
            profitPerUnit: hasPurchasePrice
              ? roundMoney((m.sellingPrice || 0) - Number(rawPurchasePrice))
              : null,
          }
        : {}),
      availableQuantity: stat.availableQuantity,
      unverifiedQuantity: stat.unverifiedQuantity,
      totalQuantity,
      expiredQuantity: stat.expiredQuantity,
      nearExpiryQuantity: stat.nearExpiryQuantity,
      earliestExpiry: stat.earliestExpiry,
      primaryManufactureDate: stat.primaryManufactureDate || stat.unverifiedManufactureDate || null,
      displayExpiryDate: stat.earliestExpiry || stat.unverifiedExpiryDate || null,
      activeBatchesCount: stat.activeBatchesCount,
      primaryBatchNumber: stat.primaryBatchNumber || stat.unverifiedBatchNumber || '',
      unverifiedBatch: stat.unverifiedBatchId
        ? {
            _id: stat.unverifiedBatchId,
            batchNumber: stat.unverifiedBatchNumber,
            remainingQuantity: stat.unverifiedQuantity,
            manufactureDate: stat.unverifiedManufactureDate || null,
            expiryDate: stat.unverifiedExpiryDate || null,
          }
        : null,
      stockStatus:
        stat.availableQuantity === 0 && stat.unverifiedQuantity > 0
          ? 'UNVERIFIED_SAMPLE'
          : stockStatus,
      warnings,
      currency: settings.currency,
      expiryAlertDays: settings.expiryAlertDays,
    };
  });

  if (availability && availability !== 'ALL') {
    if (availability === 'NEAR_EXPIRY') {
      enriched = enriched.filter((m) => m.nearExpiryQuantity > 0);
    } else if (availability === 'EXPIRED') {
      enriched = enriched.filter((m) => m.expiredQuantity > 0);
    } else if (availability === 'UNVERIFIED' || availability === 'UNVERIFIED_SAMPLE') {
      enriched = enriched.filter((m) => m.unverifiedQuantity > 0);
    } else if (availability === 'STOCK_ALERTS') {
      enriched = enriched.filter(
        (m) =>
          m.isActive !== false &&
          (m.availableQuantity <= 0 ||
            m.availableQuantity <= Number(m.reorderLevel || 0) ||
            ['OUT_OF_STOCK', 'CRITICAL_STOCK', 'LOW_STOCK', 'UNVERIFIED_SAMPLE'].includes(
              m.stockStatus
            ))
      );
    } else if (availability === 'LOW_STOCK') {
      enriched = enriched.filter(
        (m) =>
          m.stockStatus === 'LOW_STOCK' ||
          m.stockStatus === 'CRITICAL_STOCK' ||
          (m.availableQuantity > 0 && m.availableQuantity <= Number(m.reorderLevel || 0))
      );
    } else if (availability === 'OUT_OF_STOCK') {
      enriched = enriched.filter(
        (m) => m.stockStatus === 'OUT_OF_STOCK' || m.availableQuantity <= 0
      );
    } else {
      enriched = enriched.filter((m) => m.stockStatus === availability);
    }
  }

  const total = enriched.length;
  const skip = (page - 1) * limit;
  const pagedMedicines = enriched.slice(skip, skip + limit);

  return {
    medicines: pagedMedicines,
    categories: distinctCats.filter(Boolean).sort(),
    expiryAlertDays: settings.expiryAlertDays,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

export const createStoreMedicine = async (payload, actor, reqMeta = {}) => {
  let sku = payload.sku?.trim().toUpperCase();
  if (!sku) {
    const seq = await getNextSequence('medicine:sku');
    sku = `MED-${String(seq).padStart(4, '0')}`;
  }
  const dup = await Medicine.findOne({ sku });
  if (dup) {
    throw new ApiError(409, 'MEDICINE_SKU_EXISTS', `Medicine SKU "${sku}" already exists.`);
  }

  let categoryId = payload.categoryId || null;
  if (!categoryId && payload.category) {
    const catDoc = await MedicineCategory.findOne({ nameEn: payload.category }).lean();
    if (catDoc) categoryId = catDoc._id;
  }

  const resolvedPurchasePrice =
    payload.purchasePrice !== undefined &&
    payload.purchasePrice !== null &&
    payload.purchasePrice !== ''
      ? roundMoney(payload.purchasePrice)
      : null;
  const resolvedSellingPrice =
    payload.sellingPrice !== undefined ? roundMoney(payload.sellingPrice) : 300;
  const displayMedName = (payload.medicineName || payload.genericName).trim();

  const med = await Medicine.create({
    sku,
    medicineName: displayMedName,
    genericName: payload.genericName.trim(),
    genericNameAm: payload.genericNameAm?.trim() || '',
    brandName: payload.brandName?.trim() || '',
    manufacturer: payload.manufacturer?.trim() || '',
    category: payload.category.trim(),
    categoryId,
    dosageForm: payload.dosageForm,
    strength: payload.strength?.trim() || '',
    unit: payload.unit,
    sellingPrice: resolvedSellingPrice,
    purchasePrice: resolvedPurchasePrice,
    reorderLevel: payload.reorderLevel ?? 20,
    description: payload.description?.trim() || '',
    requiresPrescription: payload.requiresPrescription ?? true,
    isActive: payload.isActive ?? true,
  });

  if (payload.initialStock && Number(payload.initialStock.quantity) > 0) {
    try {
      await addDirectStockBatch(
        {
          medicineId: String(med._id),
          supplierId: payload.initialStock.supplierId || null,
          batchNumber: payload.initialStock.batchNumber,
          quantity: Number(payload.initialStock.quantity),
          purchaseCost:
            payload.initialStock.purchasePrice !== undefined
              ? Number(payload.initialStock.purchasePrice)
              : resolvedPurchasePrice,
          sellingPrice:
            payload.initialStock.sellingPrice !== undefined
              ? Number(payload.initialStock.sellingPrice)
              : resolvedSellingPrice,
          manufactureDate: payload.initialStock.manufactureDate || null,
          expiryDate: payload.initialStock.expiryDate,
          notes: `Initial stock received during medicine creation (${med.sku})`,
        },
        actor,
        reqMeta
      );
    } catch (err) {
      await Medicine.deleteOne({ _id: med._id }).catch(() => {});
      throw err;
    }
  }

  await recordAuditLog({
    actor,
    action: 'MEDICINE_CREATED',
    entityType: 'Medicine',
    entityId: med._id,
    metadata: {
      sku: med.sku,
      genericName: med.genericName,
      purchasePrice: med.purchasePrice,
      sellingPrice: med.sellingPrice,
      initialQuantity: payload.initialStock?.quantity || 0,
    },
    reqMeta,
  });

  emitEvent('stock:updated', { action: 'MEDICINE_CREATED', medicineId: med._id.toString() });
  return med.toObject();
};

export const updateStoreMedicine = async (medicineId, payload, actor, reqMeta = {}) => {
  const med = await Medicine.findById(medicineId);
  if (!med) {
    throw new ApiError(404, 'MEDICINE_NOT_FOUND', 'Medicine not found.');
  }

  if (payload.sku && payload.sku.trim().toUpperCase() !== med.sku) {
    const normalized = payload.sku.trim().toUpperCase();
    const exists = await Medicine.findOne({ sku: normalized, _id: { $ne: med._id } });
    if (exists) {
      throw new ApiError(409, 'MEDICINE_SKU_EXISTS', `SKU "${normalized}" is already in use.`);
    }
    med.sku = normalized;
  }

  const updatable = [
    'medicineName',
    'genericName',
    'genericNameAm',
    'brandName',
    'manufacturer',
    'category',
    'categoryId',
    'dosageForm',
    'strength',
    'unit',
    'reorderLevel',
    'description',
    'requiresPrescription',
    'isActive',
  ];
  for (const key of updatable) {
    if (payload[key] !== undefined) med[key] = payload[key];
  }
  if (payload.category !== undefined && payload.categoryId === undefined) {
    const catDoc = await MedicineCategory.findOne({ nameEn: payload.category.trim() }).lean();
    if (catDoc) med.categoryId = catDoc._id;
  }
  if (payload.sellingPrice !== undefined) {
    med.sellingPrice = roundMoney(payload.sellingPrice);
  }
  if (payload.purchasePrice !== undefined) {
    med.purchasePrice =
      payload.purchasePrice === null || payload.purchasePrice === ''
        ? null
        : roundMoney(payload.purchasePrice);
  }

  await med.save();
  await recordAuditLog({
    actor,
    action: 'MEDICINE_UPDATED',
    entityType: 'Medicine',
    entityId: med._id,
    metadata: { sku: med.sku, sellingPrice: med.sellingPrice, isActive: med.isActive },
    reqMeta,
  });

  emitEvent('stock:updated', { action: 'MEDICINE_UPDATED', medicineId: med._id.toString() });
  return med.toObject();
};

export const deleteStoreMedicine = async (medicineId, actor, reqMeta = {}) => {
  const med = await Medicine.findById(medicineId);
  if (!med) {
    throw new ApiError(404, 'MEDICINE_NOT_FOUND', 'Medicine not found.');
  }

  const [batchCount, txCount, rxCount] = await Promise.all([
    InventoryBatch.countDocuments({ medicineId: med._id }),
    StockTransaction.countDocuments({ medicineId: med._id }),
    PrescriptionItem.countDocuments({ medicineId: med._id }),
  ]);

  if (batchCount > 0 || txCount > 0 || rxCount > 0) {
    med.isActive = false;
    await med.save();
    await recordAuditLog({
      actor,
      action: 'MEDICINE_DEACTIVATED',
      entityType: 'Medicine',
      entityId: med._id,
      metadata: { sku: med.sku, reason: 'Protected historical batches/transactions/prescriptions exist' },
      reqMeta,
    });
    emitEvent('stock:updated', { action: 'MEDICINE_DEACTIVATED', medicineId: med._id.toString() });
    return { deactivated: true, deleted: false, medicine: med.toObject() };
  }

  await Medicine.deleteOne({ _id: med._id });
  await recordAuditLog({
    actor,
    action: 'MEDICINE_DELETED',
    entityType: 'Medicine',
    entityId: med._id,
    metadata: { sku: med.sku, genericName: med.genericName },
    reqMeta,
  });
  emitEvent('stock:updated', { action: 'MEDICINE_DELETED', medicineId: med._id.toString() });
  return { deactivated: false, deleted: true, medicineId: med._id };
};

/* -------------------------------------------------------------------------- */
/* 3. SUPPLIERS                                                               */
/* -------------------------------------------------------------------------- */

export const listSuppliers = async ({ q, status = 'ALL' }) => {
  const filter = {};
  if (status === 'ACTIVE') filter.isActive = true;
  if (status === 'INACTIVE') filter.isActive = false;
  if (q) {
    const regex = new RegExp(escapeRegex(q.trim()), 'i');
    filter.$or = [{ name: regex }, { supplierCode: regex }, { phone: regex }, { contactPerson: regex }];
  }
  return Supplier.find(filter).sort({ name: 1 }).lean();
};

export const createSupplier = async (payload, actor, reqMeta = {}) => {
  let supplierCode = payload.supplierCode?.trim().toUpperCase();
  if (!supplierCode) {
    const seq = await getNextSequence('supplier:code');
    supplierCode = `SUP-${String(seq).padStart(4, '0')}`;
  }
  const dup = await Supplier.findOne({ supplierCode });
  if (dup) {
    throw new ApiError(409, 'SUPPLIER_EXISTS', `Supplier code "${supplierCode}" already exists.`);
  }

  const supplier = await Supplier.create({
    supplierCode,
    name: payload.name.trim(),
    contactPerson: payload.contactPerson?.trim() || '',
    phone: payload.phone.trim(),
    address: payload.address?.trim() || '',
    notes: payload.notes?.trim() || '',
    isActive: payload.isActive ?? true,
  });

  await recordAuditLog({
    actor,
    action: 'SUPPLIER_CREATED',
    entityType: 'Supplier',
    entityId: supplier._id,
    metadata: { supplierCode: supplier.supplierCode, name: supplier.name },
    reqMeta,
  });

  return supplier.toObject();
};

export const updateSupplier = async (supplierId, payload, actor, reqMeta = {}) => {
  const supplier = await Supplier.findById(supplierId);
  if (!supplier) {
    throw new ApiError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found.');
  }

  for (const key of ['name', 'contactPerson', 'phone', 'address', 'notes', 'isActive']) {
    if (payload[key] !== undefined) supplier[key] = payload[key];
  }
  await supplier.save();

  await recordAuditLog({
    actor,
    action: 'SUPPLIER_UPDATED',
    entityType: 'Supplier',
    entityId: supplier._id,
    metadata: { supplierCode: supplier.supplierCode, isActive: supplier.isActive },
    reqMeta,
  });

  return supplier.toObject();
};

/* -------------------------------------------------------------------------- */
/* 4. STOCK-IN PURCHASE REGISTRATION & BATCH CREATION                         */
/* -------------------------------------------------------------------------- */

export const createPurchase = async (payload, actor, reqMeta = {}) => {
  const supplier = await Supplier.findById(payload.supplierId).lean();
  if (!supplier) {
    throw new ApiError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found.');
  }
  if (!supplier.isActive) {
    throw new ApiError(409, 'SUPPLIER_INACTIVE', 'Cannot record purchase from an inactive supplier.');
  }

  const now = new Date();
  const purchaseDate = payload.purchaseDate ? new Date(payload.purchaseDate) : now;
  const receivedDate = payload.receivedDate ? new Date(payload.receivedDate) : now;

  const session = await mongoose.startSession();
  let createdPurchase = null;

  try {
    await session.withTransaction(async () => {
      const dateBucket = getDateBucket(receivedDate);
      const compactDate = formatCompactDate(receivedDate);
      const poSeq = await getNextSequence(`purchase:${dateBucket}`, session);
      const purchaseNumber = `PO-${compactDate}-${String(poSeq).padStart(4, '0')}`;

      const purchaseId = new mongoose.Types.ObjectId();
      const builtItems = [];
      let totalCost = 0;

      for (const item of payload.items) {
        const med = await Medicine.findById(item.medicineId).session(session);
        if (!med) {
          throw new ApiError(404, 'MEDICINE_NOT_FOUND', 'Referenced medicine does not exist.');
        }

        const expiryDate = new Date(item.expiryDate);
        if (Number.isNaN(expiryDate.getTime()) || expiryDate <= now) {
          throw new ApiError(
            400,
            'EXPIRED_STOCK_PURCHASE_BLOCKED',
            `Batch "${item.batchNumber}" for ${med.genericName} has an expired or invalid expiry date.`
          );
        }

        const manufactureDate = item.manufactureDate ? new Date(item.manufactureDate) : null;
        if (manufactureDate && manufactureDate >= expiryDate) {
          throw new ApiError(
            400,
            'INVALID_BATCH_DATES',
            `Manufacture date must be earlier than expiry date for batch "${item.batchNumber}".`
          );
        }

        const existingBatch = await InventoryBatch.findOne({
          medicineId: med._id,
          batchNumber: item.batchNumber.trim(),
        }).session(session);

        if (existingBatch) {
          throw new ApiError(
            409,
            'DUPLICATE_BATCH_NUMBER',
            `Batch "${item.batchNumber}" already exists for ${med.genericName}. Use a distinct batch number per shipment.`
          );
        }

        const resolvedItemCost =
          item.purchaseCost !== undefined &&
          item.purchaseCost !== null &&
          item.purchaseCost !== ''
            ? roundMoney(item.purchaseCost)
            : null;
        const [batch] = await InventoryBatch.create(
          [
            {
              medicineId: med._id,
              batchNumber: item.batchNumber.trim(),
              manufactureDate,
              expiryDate,
              initialQuantity: item.quantity,
              remainingQuantity: item.quantity,
              unitCost: resolvedItemCost,
              sellingPrice: roundMoney(item.sellingPrice),
              supplierId: supplier._id,
              purchaseId,
              receivedAt: receivedDate,
              status: 'ACTIVE',
            },
          ],
          { session }
        );

        // Sync medicine catalog sellingPrice to latest approved batch selling price if updated
        if (roundMoney(item.sellingPrice) !== med.sellingPrice) {
          med.sellingPrice = roundMoney(item.sellingPrice);
          await med.save({ session });
        }

        await createLedgerEntry(
          {
            medicineId: med._id,
            batchId: batch._id,
            transactionType: 'PURCHASE',
            previousQuantity: 0,
            quantityChange: item.quantity,
            newQuantity: item.quantity,
            unitCostSnapshot: resolvedItemCost,
            costDataStatus: resolvedItemCost !== null ? 'RECORDED' : 'MISSING',
            sellingPriceSnapshot: roundMoney(item.sellingPrice),
            referenceType: 'Purchase',
            referenceId: purchaseId.toString(),
            referenceNumber: purchaseNumber,
            responsibleUserId: actor._id,
            reason: `Stock-in purchase from ${supplier.name}`,
            occurredAt: receivedDate,
          },
          session
        );

        const lineTotalCost =
          resolvedItemCost !== null ? roundMoney(item.quantity * resolvedItemCost) : null;
        if (lineTotalCost !== null) {
          totalCost = roundMoney(totalCost + lineTotalCost);
        }
        builtItems.push({
          medicineId: med._id,
          medicineNameSnapshot: `${med.genericName}${med.strength ? ` ${med.strength}` : ''}`,
          batchId: batch._id,
          batchNumber: batch.batchNumber,
          quantity: item.quantity,
          purchaseCost: resolvedItemCost,
          sellingPrice: roundMoney(item.sellingPrice),
          lineTotalCost,
          manufactureDate,
          expiryDate,
        });
      }

      const [purchase] = await Purchase.create(
        [
          {
            _id: purchaseId,
            purchaseNumber,
            supplierId: supplier._id,
            purchaseDate,
            receivedDate,
            receivedBy: actor._id,
            supplierInvoiceRef: payload.supplierInvoiceRef?.trim() || '',
            notes: payload.notes?.trim() || '',
            totalCost,
            items: builtItems,
          },
        ],
        { session }
      );

      await recordAuditLog({
        actor,
        action: 'STORE_PURCHASE_CREATED',
        entityType: 'Purchase',
        entityId: purchase._id,
        metadata: {
          purchaseNumber,
          supplierName: supplier.name,
          itemCount: builtItems.length,
          totalCost,
        },
        reqMeta,
      });

      createdPurchase = purchase.toObject();
    });
  } finally {
    await session.endSession();
  }

  emitEvent('stock:updated', { action: 'PURCHASE', purchaseNumber: createdPurchase.purchaseNumber });
  return createdPurchase;
};

export const listPurchases = async ({ startDate, endDate, supplierId, page = 1, limit = 25 }) => {
  const filter = {};
  if (supplierId) filter.supplierId = supplierId;
  const dateRange = buildDateRangeFilter(startDate, endDate);
  if (dateRange) filter.receivedDate = dateRange;

  const skip = (page - 1) * limit;
  const [purchases, total] = await Promise.all([
    Purchase.find(filter)
      .sort({ receivedDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('supplierId', 'name supplierCode phone')
      .populate('receivedBy', 'username displayName')
      .lean(),
    Purchase.countDocuments(filter),
  ]);

  return {
    purchases,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

/* -------------------------------------------------------------------------- */
/* 5 & 6. BATCHES, ADJUSTMENTS, STOCK LEDGER & RECONCILIATION                 */
/* -------------------------------------------------------------------------- */

export const listBatches = async ({ medicineId, status = 'ALL', expiryState = 'ALL' }) => {
  const settings = await getOrCreateGlobalSettings();
  const filter = {};
  if (medicineId) filter.medicineId = medicineId;
  if (status && status !== 'ALL') filter.status = status;

  const batches = await InventoryBatch.find(filter)
    .sort({ expiryDate: 1, receivedAt: 1 })
    .populate('medicineId', 'sku genericName brandName strength unit sellingPrice reorderLevel')
    .populate('supplierId', 'name supplierCode')
    .lean();

  const now = new Date();
  const nearExpiryThreshold = new Date(
    now.getTime() + settings.expiryAlertDays * 24 * 60 * 60 * 1000
  );

  let enriched = batches.map((b) => {
    const isUnverified = b.status === 'UNVERIFIED' || b.isVerified === false || !b.expiryDate;
    if (isUnverified) {
      return {
        ...b,
        isUnverified: true,
        isExpired: false,
        isNearExpiry: false,
        daysToExpiry: null,
      };
    }
    const exp = new Date(b.expiryDate);
    const isExpired = b.status === 'EXPIRED' || exp <= now;
    const isNearExpiry = !isExpired && b.remainingQuantity > 0 && exp <= nearExpiryThreshold;
    const daysToExpiry = Math.ceil((exp.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
    return {
      ...b,
      isUnverified: false,
      isExpired,
      isNearExpiry,
      daysToExpiry,
    };
  });

  if (expiryState === 'EXPIRED') {
    enriched = enriched.filter((b) => b.isExpired && b.remainingQuantity > 0);
  } else if (expiryState === 'NEAR_EXPIRY') {
    enriched = enriched.filter((b) => b.isNearExpiry);
  } else if (expiryState === 'UNVERIFIED') {
    enriched = enriched.filter((b) => b.isUnverified && b.remainingQuantity > 0);
  } else if (expiryState === 'USABLE') {
    enriched = enriched.filter((b) => !b.isUnverified && !b.isExpired && b.status === 'ACTIVE' && b.remainingQuantity > 0);
  }

  return enriched;
};

/**
 * Retrieves full read-only details and stock history for a single inventory batch.
 * Validates batchId (and optional medicineId match) strictly on the backend and
 * never modifies stock quantities or any database document.
 */
export const getBatchDetails = async (batchId, { medicineId } = {}) => {
  if (!mongoose.Types.ObjectId.isValid(batchId)) {
    throw new ApiError(400, 'INVALID_BATCH_ID', 'Invalid batch identifier.');
  }
  if (medicineId && !mongoose.Types.ObjectId.isValid(medicineId)) {
    throw new ApiError(400, 'INVALID_MEDICINE_ID', 'Invalid medicine identifier.');
  }

  const batch = await InventoryBatch.findById(batchId)
    .populate(
      'medicineId',
      'sku medicineName genericName brandName category strength dosageForm unit purchasePrice sellingPrice reorderLevel manufacturer isActive'
    )
    .populate('supplierId', 'name supplierCode contactPerson phone address')
    .populate('purchaseId', 'purchaseNumber supplierInvoiceRef receivedDate totalCost')
    .populate('verifiedBy', 'username displayName')
    .lean();

  if (!batch) {
    throw new ApiError(404, 'BATCH_NOT_FOUND', 'The requested medicine batch could not be found.');
  }

  const med = batch.medicineId && typeof batch.medicineId === 'object' ? batch.medicineId : null;
  const resolvedMedicineId = med?._id ? String(med._id) : String(batch.medicineId || '');

  if (medicineId && resolvedMedicineId !== String(medicineId)) {
    throw new ApiError(
      404,
      'BATCH_NOT_FOUND',
      'The requested batch does not belong to the specified medicine.'
    );
  }

  const settingsDoc = await getOrCreateGlobalSettings();
  const cfg = normalizeExpirySettings(settingsDoc);
  const currency = settingsDoc.currency || 'ETB';

  const isUnverified = batch.status === 'UNVERIFIED' || batch.isVerified === false || !batch.expiryDate;
  let expiryYmd = null;
  let daysRemaining = null;
  let expiryStatus = 'UNVERIFIED';
  let isExpired = false;
  let isNearExpiry = false;

  if (!isUnverified && batch.expiryDate) {
    const expDate = new Date(batch.expiryDate);
    if (!Number.isNaN(expDate.getTime())) {
      expiryYmd = getLocalYmdInTz(expDate, cfg.timezone);
      const classified = classifyBatchExpiryStatus({
        expiryYmd,
        todayYmd: cfg.todayYmd,
        thresholdYmd: cfg.thresholdYmd,
        alertsEnabled: cfg.enabled,
      });
      expiryStatus = classified.expiryStatus;
      daysRemaining = classified.daysRemaining;
      isExpired = batch.status === 'EXPIRED' || daysRemaining < 0;
      isNearExpiry = !isExpired && classified.isAlert;
    }
  }

  const remainingQuantity = Number(batch.remainingQuantity || 0);
  const receivedQuantity = Number(batch.initialQuantity || 0);
  const purchasePrice =
    batch.unitCost !== null && batch.unitCost !== undefined && Number.isFinite(Number(batch.unitCost))
      ? Number(batch.unitCost)
      : Number(med?.purchasePrice || 0);
  const sellingPrice =
    batch.sellingPrice !== null && batch.sellingPrice !== undefined && Number.isFinite(Number(batch.sellingPrice))
      ? Number(batch.sellingPrice)
      : Number(med?.sellingPrice || 0);
  const totalPurchaseValueAtRisk = roundMoney(remainingQuantity * purchasePrice);
  const dispensableQuantity =
    isExpired || isUnverified || batch.status !== 'ACTIVE' ? 0 : remainingQuantity;

  const medicineName =
    (med?.medicineName && med.medicineName.trim()) ||
    `${med?.genericName || 'Medicine'}${med?.strength ? ` ${med.strength}` : ''}`.trim();

  const stockHistory = await StockTransaction.find({ batchId: batch._id })
    .sort({ occurredAt: -1, createdAt: -1 })
    .limit(100)
    .populate('responsibleUserId', 'username displayName role')
    .lean();

  return {
    batch: {
      ...batch,
      batchId: batch._id,
      medicineId: med || batch.medicineId,
      medicineObjectId: resolvedMedicineId,
      medicineName,
      medicineSku: med?.sku || '',
      medicineCategory: med?.category || 'General',
      genericName: med?.genericName || medicineName,
      brandName: med?.brandName || '',
      strength: med?.strength || '',
      dosageForm: med?.dosageForm || '',
      unit: med?.unit || 'UNIT',
      manufacturer: med?.manufacturer || '',
      expiryYmd,
      daysRemaining,
      daysToExpiry: daysRemaining,
      expiryStatus,
      isUnverified,
      isExpired,
      isNearExpiry,
      availableQuantity: remainingQuantity,
      receivedQuantity,
      remainingQuantity,
      dispensableQuantity,
      purchasePrice: roundMoney(purchasePrice),
      unitCost: roundMoney(purchasePrice),
      sellingPrice: roundMoney(sellingPrice),
      totalPurchaseValueAtRisk,
      branch: (batch.branch && batch.branch.trim()) || 'Main Clinic Store',
      supplier: batch.supplierId && typeof batch.supplierId === 'object' ? batch.supplierId : null,
      purchase: batch.purchaseId && typeof batch.purchaseId === 'object' ? batch.purchaseId : null,
      currency,
    },
    stockHistory,
    settings: cfg,
  };
};

export const verifyStockBatch = async (batchId, payload, actor, reqMeta = {}) => {
  const now = new Date();
  const expiryDate = new Date(payload.expiryDate);
  if (Number.isNaN(expiryDate.getTime()) || expiryDate <= now) {
    throw new ApiError(
      400,
      'EXPIRED_DATE_NOT_ALLOWED',
      'Verified expiry date must be a valid future date.'
    );
  }

  const manufactureDate = payload.manufactureDate ? new Date(payload.manufactureDate) : null;
  if (manufactureDate && manufactureDate >= expiryDate) {
    throw new ApiError(
      400,
      'INVALID_BATCH_DATES',
      'Manufacture date must be earlier than expiry date.'
    );
  }

  const batch = await InventoryBatch.findById(batchId);
  if (!batch) {
    throw new ApiError(404, 'BATCH_NOT_FOUND', 'Inventory batch not found.');
  }

  const cleanBatchNumber = payload.batchNumber.trim();
  const duplicate = await InventoryBatch.findOne({
    medicineId: batch.medicineId,
    batchNumber: cleanBatchNumber,
    _id: { $ne: batch._id },
  }).lean();
  if (duplicate) {
    throw new ApiError(
      409,
      'DUPLICATE_BATCH_NUMBER',
      `Batch number "${cleanBatchNumber}" is already assigned to another batch of this medicine.`
    );
  }

  batch.batchNumber = cleanBatchNumber;
  batch.expiryDate = expiryDate;
  batch.manufactureDate = manufactureDate;
  if (payload.purchaseCost !== undefined) batch.unitCost = roundMoney(payload.purchaseCost);
  if (payload.sellingPrice !== undefined) batch.sellingPrice = roundMoney(payload.sellingPrice);
  batch.isVerified = true;
  batch.verifiedBy = actor._id;
  batch.verifiedAt = now;
  batch.status = batch.remainingQuantity > 0 ? 'ACTIVE' : 'DEPLETED';
  await batch.save();

  if (payload.sellingPrice !== undefined) {
    await Medicine.findByIdAndUpdate(batch.medicineId, {
      $set: { sellingPrice: roundMoney(payload.sellingPrice) },
    });
  }

  await recordAuditLog({
    actor,
    action: 'BATCH_VERIFIED',
    entityType: 'InventoryBatch',
    entityId: batch._id,
    metadata: {
      medicineId: String(batch.medicineId),
      batchNumber: batch.batchNumber,
      expiryDate: batch.expiryDate,
    },
    reqMeta,
  });

  emitEvent('stock:updated', { action: 'BATCH_VERIFIED', batchId: String(batch._id) });
  return batch.toObject();
};

export const updateStockBatch = async (batchId, payload, actor, reqMeta = {}) => {
  const session = await mongoose.startSession();
  let updatedBatchId = null;
  let auditMetadata = null;

  try {
    await session.withTransaction(async () => {
      const batch = await InventoryBatch.findById(batchId).session(session);
      if (!batch) {
        throw new ApiError(404, 'BATCH_NOT_FOUND', 'Inventory batch not found.');
      }

      const med = await Medicine.findById(batch.medicineId).session(session).lean();
      const now = new Date();

      const previousBatchNumber = batch.batchNumber;
      const previousExpiryDate = batch.expiryDate ? new Date(batch.expiryDate) : null;
      const previousManufactureDate = batch.manufactureDate ? new Date(batch.manufactureDate) : null;
      const previousUnitCost = Number(batch.unitCost ?? 0);
      const previousSellingPrice = batch.sellingPrice !== null && batch.sellingPrice !== undefined
        ? Number(batch.sellingPrice)
        : null;
      const previousRemainingQuantity = Number(batch.remainingQuantity ?? 0);
      const previousSupplierId = batch.supplierId ? String(batch.supplierId) : null;

      // Validate & update batchNumber if provided
      if (payload.batchNumber !== undefined) {
        const cleanBatchNumber = String(payload.batchNumber).trim();
        if (!cleanBatchNumber) {
          throw new ApiError(400, 'INVALID_BATCH_NUMBER', 'Batch number cannot be empty.');
        }
        if (cleanBatchNumber !== batch.batchNumber) {
          const duplicate = await InventoryBatch.findOne({
            medicineId: batch.medicineId,
            batchNumber: cleanBatchNumber,
            _id: { $ne: batch._id },
          })
            .session(session)
            .lean();
          if (duplicate) {
            throw new ApiError(
              409,
              'DUPLICATE_BATCH_NUMBER',
              `Batch number "${cleanBatchNumber}" is already assigned to another batch of this medicine.`
            );
          }
          batch.batchNumber = cleanBatchNumber;
        }
      }

      // Validate & update expiryDate if provided
      let resolvedExpiryDate = previousExpiryDate;
      if (payload.expiryDate !== undefined) {
        const parsedExp = new Date(payload.expiryDate);
        if (Number.isNaN(parsedExp.getTime())) {
          throw new ApiError(400, 'INVALID_EXPIRY_DATE', 'Expiry date must be a valid calendar date.');
        }
        resolvedExpiryDate = parsedExp;
        batch.expiryDate = parsedExp;
      }

      // Validate & update manufactureDate if provided
      let resolvedMfgDate = previousManufactureDate;
      if (payload.manufactureDate !== undefined) {
        if (payload.manufactureDate === null || payload.manufactureDate === '') {
          resolvedMfgDate = null;
          batch.manufactureDate = null;
        } else {
          const parsedMfg = new Date(payload.manufactureDate);
          if (Number.isNaN(parsedMfg.getTime())) {
            throw new ApiError(400, 'INVALID_MANUFACTURE_DATE', 'Manufacture date must be a valid calendar date.');
          }
          resolvedMfgDate = parsedMfg;
          batch.manufactureDate = parsedMfg;
        }
      }

      if (resolvedMfgDate && resolvedExpiryDate && resolvedMfgDate >= resolvedExpiryDate) {
        throw new ApiError(
          400,
          'INVALID_BATCH_DATES',
          'Manufacture date must be earlier than expiry date.'
        );
      }

      // Preserve purchase/selling prices unless explicitly provided
      const incomingCost =
        payload.unitCost !== undefined
          ? payload.unitCost
          : payload.purchaseCost !== undefined
            ? payload.purchaseCost
            : undefined;
      if (incomingCost !== undefined) {
        batch.unitCost = roundMoney(incomingCost);
      }

      if (payload.sellingPrice !== undefined) {
        batch.sellingPrice =
          payload.sellingPrice === null || payload.sellingPrice === ''
            ? null
            : roundMoney(payload.sellingPrice);
      }

      // Preserve supplier unless explicitly provided
      if (payload.supplierId !== undefined) {
        if (payload.supplierId === null || payload.supplierId === '') {
          batch.supplierId = null;
        } else {
          const supplierExists = await Supplier.findById(payload.supplierId).session(session).lean();
          if (!supplierExists) {
            throw new ApiError(404, 'SUPPLIER_NOT_FOUND', 'Selected supplier was not found.');
          }
          batch.supplierId = supplierExists._id;
        }
      }

      if (payload.branch !== undefined) {
        batch.branch = String(payload.branch || '').trim();
      }

      // Preserve stock quantity unless explicitly edited; if edited, record immutable ADJUSTMENT ledger entry
      let quantityDelta = 0;
      if (payload.remainingQuantity !== undefined) {
        const nextQty = Number(payload.remainingQuantity);
        if (!Number.isInteger(nextQty) || nextQty < 0) {
          throw new ApiError(400, 'INVALID_QUANTITY', 'Remaining quantity must be a whole number >= 0.');
        }
        quantityDelta = nextQty - previousRemainingQuantity;
        if (quantityDelta !== 0) {
          batch.remainingQuantity = nextQty;
          if (nextQty > batch.initialQuantity) {
            batch.initialQuantity = nextQty;
          }
          const bucket = getDateBucket(now);
          const compact = formatCompactDate(now);
          const seq = await getNextSequence(`stocktx:${bucket}`, session);
          const txNumber = `STK-${compact}-${String(seq).padStart(4, '0')}`;
          await StockTransaction.create(
            [
              {
                transactionNumber: txNumber,
                medicineId: batch.medicineId,
                batchId: batch._id,
                transactionType: 'ADJUSTMENT',
                quantityChange: quantityDelta,
                previousQuantity: previousRemainingQuantity,
                newQuantity: nextQty,
                unitCostSnapshot: batch.unitCost,
                sellingPriceSnapshot: batch.sellingPrice ?? med?.sellingPrice ?? 0,
                batchNumberSnapshot: batch.batchNumber,
                referenceType: 'ManualAdjustment',
                referenceId: String(batch._id),
                referenceNumber: batch.batchNumber,
                reason:
                  String(payload.reason || '').trim() ||
                  `Admin batch edit quantity adjustment (${previousRemainingQuantity} -> ${nextQty})`,
                responsibleUserId: actor._id,
                occurredAt: now,
              },
            ],
            { session }
          );
        }
      }

      // Recalculate batch status & verification state accurately based on updated expiryDate & remainingQuantity
      if (resolvedExpiryDate) {
        batch.isVerified = true;
        batch.verifiedBy = actor._id;
        batch.verifiedAt = now;
      }

      if (batch.remainingQuantity <= 0) {
        batch.status = 'DEPLETED';
      } else if (batch.status !== 'QUARANTINED') {
        if (!resolvedExpiryDate) {
          batch.status = 'UNVERIFIED';
        } else if (resolvedExpiryDate <= now) {
          batch.status = 'EXPIRED';
        } else {
          batch.status = 'ACTIVE';
        }
      }

      await batch.save({ session });
      updatedBatchId = batch._id;

      auditMetadata = {
        batchId: String(batch._id),
        medicineId: String(batch.medicineId),
        medicineName: med?.medicineName || med?.genericName || 'Unknown Medicine',
        previousBatchNumber,
        newBatchNumber: batch.batchNumber,
        previousExpiryDate: previousExpiryDate ? previousExpiryDate.toISOString() : null,
        newExpiryDate: batch.expiryDate ? new Date(batch.expiryDate).toISOString() : null,
        previousUnitCost,
        newUnitCost: Number(batch.unitCost ?? 0),
        previousSellingPrice,
        newSellingPrice:
          batch.sellingPrice !== null && batch.sellingPrice !== undefined ? Number(batch.sellingPrice) : null,
        previousRemainingQuantity,
        newRemainingQuantity: Number(batch.remainingQuantity ?? 0),
        quantityDelta,
        previousSupplierId,
        newSupplierId: batch.supplierId ? String(batch.supplierId) : null,
        updatedBy: actor?.displayName || actor?.username || String(actor?._id || ''),
        updatedAt: now.toISOString(),
        reason: String(payload.reason || '').trim() || 'Admin batch update',
      };
    });
  } finally {
    await session.endSession();
  }

  await recordAuditLog({
    actor,
    action: 'BATCH_UPDATED',
    entityType: 'InventoryBatch',
    entityId: updatedBatchId,
    metadata: auditMetadata,
    reqMeta,
  });

  emitEvent('stock:updated', {
    action: 'BATCH_UPDATED',
    batchId: String(updatedBatchId),
    medicineId: auditMetadata?.medicineId || null,
  });

  const [freshBatch, settings] = await Promise.all([
    InventoryBatch.findById(updatedBatchId)
      .populate('medicineId', 'sku medicineName genericName brandName strength unit sellingPrice reorderLevel')
      .populate('supplierId', 'name supplierCode')
      .lean(),
    getOrCreateGlobalSettings(),
  ]);

  const now = new Date();
  const nearExpiryThreshold = new Date(
    now.getTime() + Number(settings?.expiryAlertDays || 60) * 24 * 60 * 60 * 1000
  );
  const exp = freshBatch?.expiryDate ? new Date(freshBatch.expiryDate) : null;
  const isUnverified = !exp || freshBatch.status === 'UNVERIFIED' || freshBatch.isVerified === false;
  const isExpired = !isUnverified && (freshBatch.status === 'EXPIRED' || exp <= now);
  const isNearExpiry =
    !isUnverified && !isExpired && Number(freshBatch.remainingQuantity || 0) > 0 && exp <= nearExpiryThreshold;
  const daysToExpiry = exp ? Math.ceil((exp.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)) : null;

  return {
    ...freshBatch,
    isUnverified,
    isExpired,
    isNearExpiry,
    daysToExpiry,
  };
};

export const addDirectStockBatch = async (payload, actor, reqMeta = {}) => {
  let supplierId = payload.supplierId || null;
  if (!supplierId) {
    let directSupplier = await Supplier.findOne({ supplierCode: 'DIRECT-STOCK' }).lean();
    if (!directSupplier) {
      directSupplier = await Supplier.create({
        supplierCode: 'DIRECT-STOCK',
        name: 'Clinic Direct Stock Entry',
        phone: '+251-11-000-0000',
        notes: 'System supplier record for direct Admin batch receipts',
        isActive: true,
      });
    }
    supplierId = directSupplier._id;
  }

  const med = await Medicine.findById(payload.medicineId).lean();
  if (!med) {
    throw new ApiError(404, 'MEDICINE_NOT_FOUND', 'Medicine not found.');
  }

  const purchase = await createPurchase(
    {
      supplierId: String(supplierId),
      purchaseDate: payload.purchaseDate || new Date().toISOString(),
      receivedDate: new Date().toISOString(),
      supplierInvoiceRef: 'DIRECT-BATCH',
      notes: payload.notes || `Direct batch entry (${payload.batchNumber})`,
      items: [
        {
          medicineId: String(med._id),
          batchNumber: payload.batchNumber.trim(),
          quantity: payload.quantity,
          purchaseCost:
            payload.purchaseCost !== undefined
              ? payload.purchaseCost
              : med.purchasePrice !== undefined
                ? med.purchasePrice
                : null,
          sellingPrice: payload.sellingPrice ?? med.sellingPrice,
          manufactureDate: payload.manufactureDate || null,
          expiryDate: payload.expiryDate,
        },
      ],
    },
    actor,
    reqMeta
  );

  return { purchase, batch: purchase.items?.[0] || null };
};

export const updateExpiryAlertWindow = async (expiryAlertDays, actor, reqMeta = {}) => {
  const settings = await getOrCreateGlobalSettings();
  const prev = settings.expiryAlertDays;
  settings.expiryAlertDays = Number(expiryAlertDays);
  settings.updatedBy = actor._id;
  await settings.save();

  await recordAuditLog({
    actor,
    action: 'EXPIRY_ALERT_WINDOW_UPDATED',
    entityType: 'Setting',
    entityId: settings._id,
    metadata: { previousDays: prev, expiryAlertDays: settings.expiryAlertDays },
    reqMeta,
  });

  emitEvent('stock:updated', { action: 'EXPIRY_WINDOW_UPDATED', expiryAlertDays: settings.expiryAlertDays });
  return settings.toObject();
};

export const recordBatchAdjustment = async (payload, actor, reqMeta = {}) => {
  const session = await mongoose.startSession();
  let result = null;

  try {
    await session.withTransaction(async () => {
      const batch = await InventoryBatch.findById(payload.batchId).session(session);
      if (!batch) {
        throw new ApiError(404, 'BATCH_NOT_FOUND', 'Inventory batch not found.');
      }

      const med = await Medicine.findById(batch.medicineId).session(session);
      const prevQty = batch.remainingQuantity;
      const newQty = prevQty + payload.quantityChange;

      if (newQty < 0) {
        throw new ApiError(
          409,
          'NEGATIVE_STOCK_BLOCKED',
          `Adjustment would reduce batch "${batch.batchNumber}" below zero (${prevQty}).`
        );
      }

      batch.remainingQuantity = newQty;
      if (payload.transactionType === 'EXPIRED') {
        batch.status = 'EXPIRED';
      } else if (payload.transactionType === 'DAMAGED') {
        batch.status = newQty === 0 ? 'DEPLETED' : 'QUARANTINED';
      } else if (newQty === 0) {
        batch.status = 'DEPLETED';
      } else if (batch.status === 'DEPLETED' && newQty > 0 && new Date(batch.expiryDate) > new Date()) {
        batch.status = 'ACTIVE';
      }
      await batch.save({ session });

      const refType =
        payload.transactionType === 'RETURN'
          ? 'Return'
          : payload.transactionType === 'EXPIRED'
          ? 'ExpiryCheck'
          : 'ManualAdjustment';

      const tx = await createLedgerEntry(
        {
          medicineId: batch.medicineId,
          batchId: batch._id,
          transactionType: payload.transactionType,
          previousQuantity: prevQty,
          quantityChange: payload.quantityChange,
          newQuantity: newQty,
          unitCostSnapshot: batch.unitCost,
          sellingPriceSnapshot: batch.sellingPrice ?? med?.sellingPrice ?? 0,
          referenceType: refType,
          referenceId: batch._id.toString(),
          referenceNumber: batch.batchNumber,
          responsibleUserId: actor._id,
          reason: payload.reason,
        },
        session
      );

      await recordAuditLog({
        actor,
        action: `STOCK_${payload.transactionType}`,
        entityType: 'InventoryBatch',
        entityId: batch._id,
        metadata: {
          batchNumber: batch.batchNumber,
          previousQuantity: prevQty,
          quantityChange: payload.quantityChange,
          newQuantity: newQty,
          reason: payload.reason,
        },
        reqMeta,
      });

      result = { batch: batch.toObject(), transaction: tx.toObject() };
    });
  } finally {
    await session.endSession();
  }

  emitEvent('stock:updated', { action: payload.transactionType, batchId: payload.batchId });
  return result;
};

export const listStockTransactions = async ({
  medicineId,
  transactionType = 'ALL',
  startDate,
  endDate,
  page = 1,
  limit = 30,
}) => {
  const filter = {};
  if (medicineId) filter.medicineId = medicineId;
  if (transactionType && transactionType !== 'ALL') filter.transactionType = transactionType;
  const dateRange = buildDateRangeFilter(startDate, endDate);
  if (dateRange) filter.occurredAt = dateRange;

  const skip = (page - 1) * limit;
  const [transactions, total] = await Promise.all([
    StockTransaction.find(filter)
      .sort({ occurredAt: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('medicineId', 'sku genericName strength unit')
      .populate('batchId', 'batchNumber expiryDate')
      .populate('responsibleUserId', 'username displayName')
      .lean(),
    StockTransaction.countDocuments(filter),
  ]);

  return {
    transactions,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

export const reconcileStockLedger = async () => {
  const [batches, ledgerSums] = await Promise.all([
    InventoryBatch.find({})
      .populate('medicineId', 'sku genericName unit')
      .lean(),
    StockTransaction.aggregate([
      {
        $group: {
          _id: '$batchId',
          netLedgerQuantity: { $sum: '$quantityChange' },
          txCount: { $sum: 1 },
        },
      },
    ]),
  ]);

  const ledgerMap = new Map(ledgerSums.map((s) => [s._id.toString(), s]));
  const mismatches = [];

  for (const b of batches) {
    const agg = ledgerMap.get(b._id.toString()) || { netLedgerQuantity: 0, txCount: 0 };
    if (agg.netLedgerQuantity !== b.remainingQuantity) {
      mismatches.push({
        batchId: b._id,
        batchNumber: b.batchNumber,
        medicine: b.medicineId,
        batchRemainingQuantity: b.remainingQuantity,
        ledgerNetQuantity: agg.netLedgerQuantity,
        difference: b.remainingQuantity - agg.netLedgerQuantity,
      });
    }
  }

  return {
    isReconciled: mismatches.length === 0,
    totalBatchesChecked: batches.length,
    mismatchCount: mismatches.length,
    mismatches,
    checkedAt: new Date(),
  };
};

/* -------------------------------------------------------------------------- */
/* 7. PRESCRIPTION DISPENSING & FEFO DEDUCTION                                */
/* -------------------------------------------------------------------------- */

const verifyPharmacyPaymentGate = async (prescription, session = null) => {
  if (!prescription) {
    throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
  }
  if (prescription.dispenseStatus === 'CANCELLED') {
    throw new ApiError(409, 'PRESCRIPTION_CANCELLED', 'Cancelled prescription cannot be dispensed.');
  }
  if (prescription.dispenseStatus === 'DISPENSED') {
    throw new ApiError(409, 'ALREADY_DISPENSED', 'Prescription has already been fully dispensed.');
  }
  if (!prescription.invoiceId) {
    throw new ApiError(
      402,
      'PHARMACY_INVOICE_MISSING',
      'No verified clinic medicine invoice exists for this prescription. Generate invoice and confirm payment first.'
    );
  }

  const invoice = await Invoice.findById(prescription.invoiceId).session(session);
  if (!invoice) {
    throw new ApiError(402, 'PHARMACY_INVOICE_MISSING', 'Linked pharmacy invoice was not found.');
  }
  if (
    invoice.patientId.toString() !== prescription.patientId.toString() ||
    invoice.visitId.toString() !== prescription.visitId.toString()
  ) {
    throw new ApiError(409, 'INVOICE_OWNERSHIP_MISMATCH', 'Invoice does not match patient and visit.');
  }
  if (invoice.totalAmount > 0) {
    if (invoice.status !== 'PAID' || invoice.balanceAmount > 0) {
      throw new ApiError(
        402,
        'PAYMENT_REQUIRED',
        `Medicine invoice ${invoice.invoiceNumber} is ${invoice.status}. Full payment must be confirmed by Cashier before dispensing.`
      );
    }

    const completedPaymentCount = await Payment.countDocuments({
      invoiceId: invoice._id,
      status: 'COMPLETED',
    }).session(session);
    if (completedPaymentCount === 0) {
      throw new ApiError(
        402,
        'PAYMENT_UNVERIFIED',
        'No completed payment transaction found for this pharmacy invoice.'
      );
    }
  }

  return invoice;
};

export const listPrescriptionsForDispensing = async ({
  q,
  dispenseStatus = 'ALL',
  paymentStatus = 'ALL',
  sourceType = 'ALL',
  page = 1,
  limit = 25,
}) => {
  const settings = await getOrCreateGlobalSettings();
  const filter = {
    prescriptionStatus: { $ne: 'DRAFT' },
    prescriptionMethod: { $ne: 'EXTERNAL_MANUAL' },
    paymentStatus: { $ne: 'EXTERNAL_PHARMACY' },
  };
  if (dispenseStatus && dispenseStatus !== 'ALL') filter.dispenseStatus = dispenseStatus;
  if (paymentStatus && paymentStatus !== 'ALL') filter.paymentStatus = paymentStatus;
  if (sourceType && sourceType !== 'ALL') filter.sourceType = sourceType;
  if (q) {
    const trimmed = q.trim();
    const regex = new RegExp(escapeRegex(trimmed), 'i');
    const matchingPatients = await Patient.find({
      $or: [{ fullName: regex }, { patientCode: regex }, { phone: regex }],
    })
      .select('_id')
      .lean();
    const patIds = matchingPatients.map((p) => p._id);
    filter.$or = [
      { prescriptionNumber: regex },
      { prescribingDoctorName: regex },
      ...(patIds.length ? [{ patientId: { $in: patIds } }] : []),
    ];
  }

  const skip = (page - 1) * limit;
  const [prescriptions, total] = await Promise.all([
    Prescription.find(filter)
      .sort({ issuedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('patientId', 'patientCode fullName sex ageYears phone')
      .populate('visitId', 'visitNumber tokenNumber status')
      .populate('doctorId', 'username displayName')
      .populate('enteredBy', 'username displayName')
      .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
      .populate('dispensedBy', 'username displayName')
      .lean(),
    Prescription.countDocuments(filter),
  ]);

  const rxIds = prescriptions.map((r) => r._id);
  const items = rxIds.length
    ? await PrescriptionItem.find({ prescriptionId: { $in: rxIds } })
        .populate('medicineId', 'sku genericName brandName sellingPrice unit reorderLevel')
        .lean()
    : [];

  const medIds = [
    ...new Set(items.filter((i) => i.medicineId).map((i) => i.medicineId._id.toString())),
  ];
  const now = new Date();
  const validBatches = medIds.length
    ? await InventoryBatch.find({
        medicineId: { $in: medIds },
        status: 'ACTIVE',
        isVerified: { $ne: false },
        remainingQuantity: { $gt: 0 },
        expiryDate: { $gt: now },
      })
        .sort({ expiryDate: 1, receivedAt: 1 })
        .lean()
    : [];

  const batchByMed = new Map();
  for (const b of validBatches) {
    const k = b.medicineId.toString();
    if (!batchByMed.has(k)) batchByMed.set(k, []);
    batchByMed.get(k).push(b);
  }

  const enriched = prescriptions.map((rx) => ({
    ...rx,
    allowPartialDispensing: settings.allowPartialDispensing,
    items: items
      .filter((it) => it.prescriptionId.toString() === rx._id.toString())
      .map((it) => {
        const batches = it.medicineId
          ? batchByMed.get(it.medicineId._id.toString()) || []
          : [];
        const availableNonExpired = batches.reduce((s, b) => s + b.remainingQuantity, 0);
        return {
          ...it,
          availableNonExpired,
          fefoBatches: batches,
        };
      }),
  }));

  return {
    prescriptions: enriched,
    allowPartialDispensing: settings.allowPartialDispensing,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

export const getPrescriptionForDispensing = async (prescriptionId) => {
  const settings = await getOrCreateGlobalSettings();
  const rx = await Prescription.findById(prescriptionId)
    .populate('patientId', 'patientCode fullName sex ageYears phone')
    .populate('visitId', 'visitNumber tokenNumber status')
    .populate('doctorId', 'username displayName')
    .populate('enteredBy', 'username displayName')
    .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
    .populate('dispensedBy', 'username displayName')
    .lean();

  if (!rx) {
    throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
  }

  const items = await PrescriptionItem.find({ prescriptionId: rx._id })
    .populate('medicineId', 'sku genericName brandName sellingPrice unit reorderLevel')
    .lean();

  const medIds = [
    ...new Set(items.filter((i) => i.medicineId).map((i) => i.medicineId._id.toString())),
  ];
  const selectedList = Array.isArray(rx.selectedMedicines) ? rx.selectedMedicines : [];
  const selectedMedIds = selectedList.map((s) => s.medicineId).filter(Boolean).map((id) => id.toString());
  const allMedIds = [...new Set([...medIds, ...selectedMedIds])];
  const now = new Date();
  const [allBatches, liveSelectedMeds, latestPayment, latestReceipt] = await Promise.all([
    allMedIds.length
      ? InventoryBatch.find({ medicineId: { $in: allMedIds }, remainingQuantity: { $gt: 0 } })
          .sort({ expiryDate: 1, receivedAt: 1 })
          .lean()
      : Promise.resolve([]),
    selectedMedIds.length
      ? Medicine.find({ _id: { $in: selectedMedIds } })
          .select('sku medicineName genericName strength sellingPrice unit isActive')
          .lean()
      : Promise.resolve([]),
    rx.invoiceId?._id
      ? Payment.findOne({ invoiceId: rx.invoiceId._id, status: 'COMPLETED' })
          .sort({ collectedAt: -1 })
          .populate('collectedBy', 'username displayName')
          .lean()
      : Promise.resolve(null),
    rx.invoiceId?._id
      ? Receipt.findOne({ invoiceId: rx.invoiceId._id }).sort({ issuedAt: -1 }).lean()
      : Promise.resolve(null),
  ]);

  const liveSelectedMedMap = new Map(liveSelectedMeds.map((m) => [m._id.toString(), m]));
  const enrichedSelectedMedicines = selectedList.map((s) => {
    const medDoc = s.medicineId ? liveSelectedMedMap.get(String(s.medicineId)) : null;
    const medBatches = s.medicineId
      ? allBatches.filter(
          (b) =>
            b.medicineId.toString() === String(s.medicineId) &&
            b.status === 'ACTIVE' &&
            b.isVerified !== false &&
            new Date(b.expiryDate) > now
        )
      : [];
    const liveAvailableQty = medBatches.reduce((sum, b) => sum + Number(b.remainingQuantity || 0), 0);
    const liveSellingPrice = medDoc ? roundMoney(medDoc.sellingPrice || 0) : 0;
    const doctorPrice = roundMoney(s.sellingPriceAtCheck || 0);
    const doctorQty = Number(s.availableQtyAtCheck || 0);
    const reqQty = Math.max(1, Number(s.requestedQty || 1));
    return {
      ...s,
      source: s.source || 'PHARMACY_SEARCH',
      liveMedicineName: medDoc ? medDoc.medicineName || medDoc.genericName : s.medicineName,
      liveSellingPrice,
      liveAvailableQty,
      isActive: medDoc ? medDoc.isActive !== false : false,
      priceChanged: Boolean(medDoc && liveSellingPrice !== doctorPrice),
      stockChanged: liveAvailableQty !== doctorQty,
      isOutOfStock: !medDoc || medDoc.isActive === false || liveAvailableQty < reqQty,
      lineTotalLive: roundMoney(liveSellingPrice * reqQty),
    };
  });

  const enrichedItems = items.map((it) => {
    const medBatches = it.medicineId
      ? allBatches.filter((b) => b.medicineId.toString() === it.medicineId._id.toString())
      : [];
    const usableBatches = medBatches.filter(
      (b) => b.status === 'ACTIVE' && b.isVerified !== false && new Date(b.expiryDate) > now
    );
    const expiredQuantity = medBatches
      .filter((b) => b.status === 'EXPIRED' || new Date(b.expiryDate) <= now)
      .reduce((s, b) => s + b.remainingQuantity, 0);
    const unitPrice = roundMoney(it.unitPriceSnapshot || it.medicineId?.sellingPrice || 0);
    const lineTotal = roundMoney(unitPrice * Number(it.quantity || 0));
    return {
      ...it,
      unitPrice,
      lineTotal,
      availableNonExpired: usableBatches.reduce((s, b) => s + b.remainingQuantity, 0),
      expiredQuantity,
      fefoBatches: usableBatches,
    };
  });

  const computedTotal = roundMoney(enrichedItems.reduce((sum, it) => sum + it.lineTotal, 0));

  return {
    ...rx,
    currency: settings.currency || 'ETB',
    enabledPaymentMethods: settings.enabledPaymentMethods || ['CASH'],
    allowPartialDispensing: settings.allowPartialDispensing,
    payment: latestPayment,
    receipt: latestReceipt,
    totalAmount: roundMoney(rx.invoiceId?.totalAmount ?? computedTotal),
    items: enrichedItems,
    selectedMedicines: enrichedSelectedMedicines,
    selectedMedicinesLiveTotal: roundMoney(
      enrichedSelectedMedicines.reduce((sum, s) => sum + Number(s.lineTotalLive || 0), 0)
    ),
    hasPriceChange: enrichedSelectedMedicines.some((s) => s.priceChanged),
    hasStockChange: enrichedSelectedMedicines.some((s) => s.stockChanged),
    hasSelectedOutOfStock: enrichedSelectedMedicines.some((s) => s.isOutOfStock),
  };
};

export const createManualPrescription = async (payload, actor, reqMeta = {}) => {
  const [patient, visit] = await Promise.all([
    Patient.findById(payload.patientId).lean(),
    PatientVisit.findById(payload.visitId),
  ]);

  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Patient visit not found.');
  }
  if (visit.patientId.toString() !== patient._id.toString()) {
    throw new ApiError(409, 'VISIT_OWNERSHIP_MISMATCH', 'Selected visit does not belong to the patient.');
  }

  const now = new Date();
  const medIds = [...new Set(payload.items.map((i) => i.medicineId).filter(Boolean))];
  const meds = medIds.length
    ? await Medicine.find({ _id: { $in: medIds }, isActive: true }).lean()
    : [];
  const medMap = new Map(meds.map((m) => [m._id.toString(), m]));

  // Verify live non-expired stock for any catalog-matched clinic item
  const validBatches = medIds.length
    ? await InventoryBatch.find({
        medicineId: { $in: medIds },
        status: 'ACTIVE',
        isVerified: { $ne: false },
        remainingQuantity: { $gt: 0 },
        expiryDate: { $gt: now },
      }).lean()
    : [];
  const stockByMed = new Map();
  for (const b of validBatches) {
    const k = b.medicineId.toString();
    stockByMed.set(k, (stockByMed.get(k) || 0) + b.remainingQuantity);
  }

  const resolvedItems = payload.items.map((item) => {
    const med = item.medicineId ? medMap.get(String(item.medicineId)) : null;
    if (item.medicineId && !med) {
      throw new ApiError(
        409,
        'MEDICINE_UNAVAILABLE',
        `Matched medicine "${item.medicineName}" is inactive or not found in catalog.`
      );
    }

    const availableQty = med ? stockByMed.get(med._id.toString()) || 0 : 0;
    const isMatched = Boolean(med && item.isAvailableInClinic !== false);
    if (isMatched && availableQty < item.quantity) {
      throw new ApiError(
        409,
        'INSUFFICIENT_STOCK',
        `Insufficient non-expired stock for "${med.genericName} ${med.strength || ''}". Available: ${availableQty}, Requested: ${item.quantity}.`
      );
    }

    return {
      medicineId: isMatched ? med._id : null,
      medicineName: med ? med.genericName : item.medicineName,
      strength: item.strength || med?.strength || '',
      dosage: item.dosage || 'As handwritten',
      frequency: item.frequency || 'As directed',
      durationDays: item.durationDays || 1,
      quantity: item.quantity,
      route: item.route || 'ORAL',
      instructions: item.instructions || '',
      unitPriceSnapshot: isMatched ? roundMoney(med.sellingPrice) : 0,
      isAvailableInClinic: isMatched,
      unavailableNote: !isMatched
        ? item.unavailableNote || 'Medicine not stocked / external pharmacy required'
        : '',
    };
  });

  const billableItems = resolvedItems.filter((i) => i.medicineId && i.unitPriceSnapshot > 0);
  const totalAmount = roundMoney(
    billableItems.reduce((sum, i) => sum + i.unitPriceSnapshot * i.quantity, 0)
  );
  const hasClinicItems = resolvedItems.some((i) => i.medicineId);

  const session = await mongoose.startSession();
  let output = null;

  try {
    await session.withTransaction(async () => {
      const dateBucket = getDateBucket();
      const compactDate = formatCompactDate();
      const rxSeq = await getNextSequence(`rx:${dateBucket}`, session);
      const prescriptionNumber = `RX-${compactDate}-${String(rxSeq).padStart(4, '0')}`;

      let invoice = null;
      if (hasClinicItems && totalAmount >= 0) {
        const invSeq = await getNextSequence(`invoice:${dateBucket}`, session);
        const invoiceNumber = `INV-${compactDate}-${String(invSeq).padStart(4, '0')}`;
        const [invDoc] = await Invoice.create(
          [
            {
              invoiceNumber,
              visitId: visit._id,
              patientId: patient._id,
              invoiceCategory: 'PHARMACY',
              subtotalAmount: totalAmount,
              discountAmount: 0,
              totalAmount,
              paidAmount: 0,
              refundedAmount: 0,
              balanceAmount: totalAmount,
              status: totalAmount === 0 ? 'PAID' : 'UNPAID',
              createdBy: actor._id,
            },
          ],
          { session }
        );
        invoice = invDoc;

        if (billableItems.length > 0) {
          await InvoiceItem.insertMany(
            billableItems.map((i) => ({
              invoiceId: invoice._id,
              itemType: 'MEDICINE',
              referenceModel: 'Medicine',
              referenceId: i.medicineId,
              descriptionEn: `${i.medicineName} ${i.strength}`.trim(),
              quantity: i.quantity,
              unitPrice: i.unitPriceSnapshot,
              lineTotal: roundMoney(i.unitPriceSnapshot * i.quantity),
            })),
            { session }
          );
        }
      }

      const [prescription] = await Prescription.create(
        [
          {
            prescriptionNumber,
            visitId: visit._id,
            patientId: patient._id,
            doctorId: null,
            sourceType: 'MANUAL',
            prescribingDoctorName: payload.prescribingDoctorName.trim(),
            enteredBy: actor._id,
            manualPrescriptionDate: payload.manualPrescriptionDate
              ? new Date(payload.manualPrescriptionDate)
              : now,
            invoiceId: invoice?._id || null,
            clinicalNotes: payload.clinicalNotes || '',
            paymentStatus: !hasClinicItems
              ? 'EXTERNAL_PHARMACY'
              : totalAmount === 0
              ? 'PAID'
              : 'UNPAID',
            dispenseStatus: 'PENDING',
          },
        ],
        { session }
      );

      const items = await PrescriptionItem.insertMany(
        resolvedItems.map((i) => ({
          prescriptionId: prescription._id,
          ...i,
          itemStatus: !i.medicineId
            ? 'OUT_OF_STOCK'
            : totalAmount === 0
            ? 'READY_TO_DISPENSE'
            : 'PENDING_PAYMENT',
        })),
        { session }
      );

      await recordAuditLog({
        actor,
        action: 'MANUAL_PRESCRIPTION_CREATED',
        entityType: 'Prescription',
        entityId: prescription._id,
        metadata: {
          prescriptionNumber,
          sourceType: 'MANUAL',
          prescribingDoctorName: prescription.prescribingDoctorName,
          enteredBy: actor.username,
          itemCount: items.length,
          invoiceNumber: invoice?.invoiceNumber || null,
        },
        reqMeta,
      });

      output = {
        prescription: prescription.toObject(),
        items,
        invoice: invoice ? invoice.toObject() : null,
      };
    });
  } finally {
    await session.endSession();
  }

  emitEvent('pharmacy:prescription_created', {
    prescriptionId: output.prescription._id.toString(),
    sourceType: 'MANUAL',
  });

  if (output.invoice && output.invoice.totalAmount > 0) {
    await dispatchNotification({
      recipientRole: ROLES.RECEPTIONIST,
      type: 'PAYMENT',
      severity: 'WARNING',
      titleEn: `⚠ Pending Manual Rx Payment (${output.prescription.prescriptionNumber})`,
      titleAm: `⚠ የሚጠበቅ የእጅ ጽሑፍ መድሃኒት ክፍያ (${output.prescription.prescriptionNumber})`,
      messageEn: `${patient.fullName} (${patient.patientCode}) · Handwritten Rx by ${output.prescription.prescribingDoctorName} · ${Number(output.invoice.totalAmount).toFixed(2)} ETB (${output.invoice.invoiceNumber}).`,
      messageAm: `${patient.fullName} (${patient.patientCode}) · በ${output.prescription.prescribingDoctorName} የተጻፈ · ${Number(output.invoice.totalAmount).toFixed(2)} ብር.`,
      entityType: 'Invoice',
      entityId: output.invoice._id,
      relatedPatientId: patient._id,
      relatedVisitId: visit._id,
      sourceDepartment: 'RECEPTION',
      targetRoute: `/reception/cashier?invoiceId=${output.invoice._id}`,
      dedupeKey: `pending-pay:manual-rx:${output.invoice._id}`,
    });
  }

  return output;
};

export const ensurePrescriptionInvoice = async (prescriptionId, actor, reqMeta = {}) => {
  const session = await mongoose.startSession();
  let invoiceData = null;

  try {
    await session.withTransaction(async () => {
      const rx = await Prescription.findById(prescriptionId).session(session);
      if (!rx) {
        throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
      }
      if (rx.prescriptionMethod === 'EXTERNAL_MANUAL' || rx.paymentStatus === 'EXTERNAL_PHARMACY') {
        throw new ApiError(
          409,
          'EXTERNAL_PRESCRIPTION_NOT_CLINIC_DISPENSABLE',
          'External / manual prescriptions cannot be dispensed from clinic pharmacy stock.'
        );
      }

      if (rx.invoiceId) {
        const existingInv = await Invoice.findById(rx.invoiceId).session(session).lean();
        if (existingInv) {
          invoiceData = { invoice: existingInv, created: false };
          return;
        }
      }

      const items = await PrescriptionItem.find({ prescriptionId: rx._id }).session(session);
      const stockedItems = items.filter((i) => i.medicineId);
      if (stockedItems.length === 0) {
        throw new ApiError(
          400,
          'NO_CLINIC_STOCK_MEDICINES',
          'Prescription contains only uncataloged external medicines and cannot generate a store invoice.'
        );
      }

      const meds = await Medicine.find({
        _id: { $in: stockedItems.map((i) => i.medicineId) },
        isActive: true,
      }).session(session);
      const medMap = new Map(meds.map((m) => [m._id.toString(), m]));

      let subtotal = 0;
      const invItemPayloads = [];
      for (const item of stockedItems) {
        const med = medMap.get(item.medicineId.toString());
        if (!med) continue;
        const unitPrice = roundMoney(med.sellingPrice);
        item.unitPriceSnapshot = unitPrice;
        await item.save({ session });
        const lineTotal = roundMoney(unitPrice * item.quantity);
        subtotal = roundMoney(subtotal + lineTotal);
        invItemPayloads.push({
          itemType: 'MEDICINE',
          referenceModel: 'Medicine',
          referenceId: med._id,
          descriptionEn: `${med.genericName} ${item.strength || med.strength}`.trim(),
          quantity: item.quantity,
          unitPrice,
          lineTotal,
        });
      }

      const dateBucket = getDateBucket();
      const compactDate = formatCompactDate();
      const invSeq = await getNextSequence(`invoice:${dateBucket}`, session);
      const invoiceNumber = `INV-${compactDate}-${String(invSeq).padStart(4, '0')}`;

      const [invoice] = await Invoice.create(
        [
          {
            invoiceNumber,
            visitId: rx.visitId,
            patientId: rx.patientId,
            invoiceCategory: 'PHARMACY',
            subtotalAmount: subtotal,
            discountAmount: 0,
            totalAmount: subtotal,
            paidAmount: 0,
            refundedAmount: 0,
            balanceAmount: subtotal,
            status: subtotal === 0 ? 'PAID' : 'UNPAID',
            createdBy: actor._id,
          },
        ],
        { session }
      );

      await InvoiceItem.insertMany(
        invItemPayloads.map((p) => ({ ...p, invoiceId: invoice._id })),
        { session }
      );

      rx.invoiceId = invoice._id;
      rx.paymentStatus = subtotal === 0 ? 'PAID' : 'UNPAID';
      await rx.save({ session });

      await recordAuditLog({
        actor,
        action: 'PHARMACY_INVOICE_GENERATED',
        entityType: 'Invoice',
        entityId: invoice._id,
        metadata: { invoiceNumber, prescriptionNumber: rx.prescriptionNumber, totalAmount: subtotal },
        reqMeta,
      });

      invoiceData = { invoice: invoice.toObject(), created: true };
    });
  } finally {
    await session.endSession();
  }

  return invoiceData;
};

export const dispensePrescription = async (
  prescriptionId,
  payload,
  idempotencyKey,
  actor,
  reqMeta = {}
) => {
  if (!idempotencyKey) {
    throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required to prevent duplicate dispensing.');
  }

  const settings = await getOrCreateGlobalSettings();
  const now = new Date();
  const session = await mongoose.startSession();
  let result = null;
  const affectedMedicines = new Set();

  try {
    await session.withTransaction(async () => {
      const rx = await Prescription.findById(prescriptionId).session(session);
      if (!rx) {
        throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
      }
      if (rx.prescriptionMethod === 'EXTERNAL_MANUAL' || rx.paymentStatus === 'EXTERNAL_PHARMACY') {
        throw new ApiError(
          409,
          'EXTERNAL_PRESCRIPTION_NOT_CLINIC_DISPENSABLE',
          'External / manual prescriptions cannot be dispensed from clinic pharmacy stock.'
        );
      }
      if (rx.dispenseIdempotencyKeys?.includes(idempotencyKey)) {
        throw new ApiError(
          409,
          'DUPLICATE_DISPENSE_REQUEST',
          'This dispensing request has already been processed.'
        );
      }

      await verifyPharmacyPaymentGate(rx, session);

      const rxItems = await PrescriptionItem.find({ prescriptionId: rx._id }).session(session);
      const requestedMap = new Map(
        (payload?.items || []).map((i) => [i.prescriptionItemId, i])
      );

      const stockedItems = rxItems.filter(
        (it) => it.medicineId && it.itemStatus !== 'CANCELLED' && it.dispensedQuantity < it.quantity
      );
      if (stockedItems.length === 0) {
        throw new ApiError(
          409,
          'NO_DISPENSABLE_ITEMS',
          'No remaining clinic-stocked medicine items to dispense.'
        );
      }

      const dispenseSummary = [];

      for (const item of stockedItems) {
        const reqOverride = requestedMap.get(item._id.toString());
        if (payload?.items?.length && !reqOverride) {
          if (!settings.allowPartialDispensing) {
            throw new ApiError(
              409,
              'PARTIAL_DISPENSING_NOT_ALLOWED',
              'Partial prescription dispensing is disabled by clinic policy.'
            );
          }
          continue;
        }

        const remainingForItem = item.quantity - item.dispensedQuantity;
        const qtyToDispense = reqOverride?.quantityToDispense ?? remainingForItem;

        if (qtyToDispense > remainingForItem) {
          throw new ApiError(
            409,
            'OVER_DISPENSING_BLOCKED',
            `Requested dispense quantity (${qtyToDispense}) exceeds remaining prescribed quantity (${remainingForItem}) for ${item.medicineName}.`
          );
        }

        if (qtyToDispense < remainingForItem && !settings.allowPartialDispensing) {
          throw new ApiError(
            409,
            'PARTIAL_DISPENSING_NOT_ALLOWED',
            'Partial prescription dispensing is disabled by clinic policy.'
          );
        }

        const med = await Medicine.findById(item.medicineId).session(session);
        if (!med || !med.isActive) {
          throw new ApiError(409, 'MEDICINE_UNAVAILABLE', `Medicine "${item.medicineName}" is inactive or missing.`);
        }

        // Strict FEFO non-expired verified batch selection
        let candidateBatches = await InventoryBatch.find({
          medicineId: med._id,
          status: 'ACTIVE',
          isVerified: { $ne: false },
          remainingQuantity: { $gt: 0 },
          expiryDate: { $gt: now },
        })
          .sort({ expiryDate: 1, receivedAt: 1 })
          .session(session);

        if (reqOverride?.preferredBatchId) {
          const preferred = candidateBatches.find(
            (b) => b._id.toString() === reqOverride.preferredBatchId
          );
          if (!preferred) {
            throw new ApiError(
              409,
              'INVALID_OR_EXPIRED_BATCH',
              `Selected batch is inactive, depleted, or expired and cannot be dispensed.`
            );
          }
          candidateBatches = [
            preferred,
            ...candidateBatches.filter((b) => b._id.toString() !== reqOverride.preferredBatchId),
          ];
        }

        const totalValidAvailable = candidateBatches.reduce((s, b) => s + b.remainingQuantity, 0);
        if (totalValidAvailable < qtyToDispense) {
          const [expiredCount, unverifiedCount] = await Promise.all([
            InventoryBatch.countDocuments({
              medicineId: med._id,
              remainingQuantity: { $gt: 0 },
              isVerified: { $ne: false },
              $or: [{ status: 'EXPIRED' }, { expiryDate: { $lte: now } }],
            }).session(session),
            InventoryBatch.countDocuments({
              medicineId: med._id,
              remainingQuantity: { $gt: 0 },
              $or: [{ status: 'UNVERIFIED' }, { isVerified: false }, { expiryDate: null }],
            }).session(session),
          ]);

          const blockers = [];
          if (expiredCount > 0) blockers.push('expired batches excluded');
          if (unverifiedCount > 0) blockers.push('unverified sample batches awaiting Admin batch/expiry verification cannot be dispensed');

          throw new ApiError(
            409,
            'INSUFFICIENT_STOCK',
            `Insufficient verified non-expired stock for ${med.genericName}: requested ${qtyToDispense}, verified available ${totalValidAvailable}${
              blockers.length ? ` (${blockers.join('; ')})` : ''
            }.`
          );
        }

        let remainingToTake = qtyToDispense;
        let allocSeq = 0;
        const allocGroupId = `RX:${rx._id.toString()}:${med._id.toString()}`;
        const lockedUnitSellPrice = roundMoney(
          item.unitPriceSnapshot > 0
            ? item.unitPriceSnapshot
            : candidateBatches[0]?.sellingPrice ?? med.sellingPrice ?? 0
        );
        for (const batch of candidateBatches) {
          if (remainingToTake <= 0) break;
          allocSeq += 1;
          const take = Math.min(remainingToTake, batch.remainingQuantity);
          const prevQty = batch.remainingQuantity;
          const nextQty = prevQty - take;

          // Atomic conditional decrement guaranteeing no negative or expired stock deduction
          const updatedBatch = await InventoryBatch.findOneAndUpdate(
            {
              _id: batch._id,
              status: 'ACTIVE',
              remainingQuantity: { $gte: take },
              expiryDate: { $gt: now },
            },
            {
              $inc: { remainingQuantity: -take },
              ...(nextQty === 0 ? { $set: { status: 'DEPLETED' } } : {}),
            },
            { new: true, session }
          );

          if (!updatedBatch) {
            throw new ApiError(
              409,
              'CONCURRENT_STOCK_CONFLICT',
              `Concurrent stock update or expiry detected on batch ${batch.batchNumber}. Retry dispensing.`
            );
          }

          const hasRecordedBatchCost =
            batch.unitCost !== null &&
            batch.unitCost !== undefined &&
            Number.isFinite(Number(batch.unitCost)) &&
            (Number(batch.unitCost) > 0 || Boolean(batch.purchaseId));

          await createLedgerEntry(
            {
              medicineId: med._id,
              batchId: batch._id,
              transactionType: 'DISPENSING',
              previousQuantity: prevQty,
              quantityChange: -take,
              newQuantity: nextQty,
              unitCostSnapshot: hasRecordedBatchCost ? roundMoney(batch.unitCost) : null,
              costDataStatus: hasRecordedBatchCost ? 'RECORDED' : 'MISSING',
              sellingPriceSnapshot:
                item.unitPriceSnapshot > 0
                  ? roundMoney(item.unitPriceSnapshot)
                  : roundMoney(batch.sellingPrice ?? med.sellingPrice ?? lockedUnitSellPrice),
              batchNumberSnapshot: batch.batchNumber || '',
              branch: (batch.branch || '').trim() || 'Main Clinic',
              allocationGroupId: allocGroupId,
              allocationSequence: allocSeq,
              referenceType: 'Prescription',
              referenceId: rx._id.toString(),
              referenceNumber: rx.prescriptionNumber,
              responsibleUserId: actor._id,
              reason: payload?.notes || `Dispensed against ${rx.prescriptionNumber}`,
              occurredAt: now,
            },
            session
          );

          item.dispensedBatches.push({
            batchId: batch._id,
            batchNumber: batch.batchNumber,
            expiryDate: batch.expiryDate,
            quantity: take,
            dispensedAt: now,
          });
          dispenseSummary.push({
            medicineId: med._id,
            medicineName: med.genericName,
            batchNumber: batch.batchNumber,
            expiryDate: batch.expiryDate,
            quantity: take,
          });

          remainingToTake -= take;
        }

        item.dispensedQuantity += qtyToDispense;
        item.itemStatus =
          item.dispensedQuantity >= item.quantity ? 'DISPENSED' : 'PARTIALLY_DISPENSED';
        await item.save({ session });
        affectedMedicines.add(med._id.toString());
      }

      const refreshedItems = await PrescriptionItem.find({ prescriptionId: rx._id }).session(session);
      const allStockDone = refreshedItems
        .filter((i) => i.medicineId && i.itemStatus !== 'CANCELLED')
        .every((i) => i.dispensedQuantity >= i.quantity);

      rx.dispenseStatus = allStockDone ? 'DISPENSED' : 'PARTIALLY_DISPENSED';
      rx.workflowStatus = allStockDone ? 'DISPENSED' : 'PAID';
      rx.dispensedBy = actor._id;
      rx.dispensedAt = now;
      rx.dispenseIdempotencyKeys.push(idempotencyKey);
      if (!Array.isArray(rx.history)) rx.history = [];
      rx.history.push({
        action: allStockDone ? 'DISPENSED' : 'PARTIALLY_DISPENSED',
        status: rx.workflowStatus,
        actorId: actor._id,
        actorName: actor.displayName || actor.username || 'Reception',
        actorRole: actor.role || '',
        timestamp: now,
        note: payload?.notes || `Medicines ${rx.dispenseStatus.toLowerCase()} by Reception/Pharmacy.`,
      });
      await rx.save({ session });

      const otherPendingClinicRx = await Prescription.countDocuments({
        visitId: rx.visitId,
        _id: { $ne: rx._id },
        prescriptionStatus: { $ne: 'DRAFT' },
        prescriptionMethod: 'CLINIC_PHARMACY',
        paymentStatus: { $ne: 'EXTERNAL_PHARMACY' },
        dispenseStatus: { $in: ['PENDING', 'PARTIALLY_DISPENSED'] },
      }).session(session);
      const shouldCompleteVisit = allStockDone && otherPendingClinicRx === 0;
      const nextVisitStatus = shouldCompleteVisit
        ? VISIT_STATUSES.COMPLETED
        : VISIT_STATUSES.DISPENSING;

      await PatientVisit.findByIdAndUpdate(
        rx.visitId,
        {
          $set: {
            status: nextVisitStatus,
            ...(shouldCompleteVisit ? { completedAt: now } : {}),
          },
          $push: {
            statusHistory: {
              status: nextVisitStatus,
              changedBy: actor._id,
              changedAt: now,
              note: `Medicines ${rx.dispenseStatus.toLowerCase()} (${rx.prescriptionNumber})`,
            },
          },
        },
        { session }
      );

      if (shouldCompleteVisit && rx.visitId) {
        await markLinkedAppointmentsCompleted(rx.visitId, actor, {
          session,
          note: `Completed after pharmacy dispensing (${rx.prescriptionNumber})`,
        });
      }

      await recordAuditLog({
        actor,
        action: 'PRESCRIPTION_DISPENSED',
        entityType: 'Prescription',
        entityId: rx._id,
        metadata: {
          prescriptionNumber: rx.prescriptionNumber,
          dispenseStatus: rx.dispenseStatus,
          batchesDeducted: dispenseSummary,
        },
        reqMeta,
      });

      if (shouldCompleteVisit) {
        await recordAuditLog({
          actor,
          action: 'VISIT_COMPLETED',
          entityType: 'PatientVisit',
          entityId: rx.visitId,
          metadata: {
            prescriptionNumber: rx.prescriptionNumber,
            completedVia: 'PHARMACY_DISPENSING',
          },
          reqMeta,
        });
      }

      const receipt = rx.invoiceId
        ? await Receipt.findOne({ invoiceId: rx.invoiceId })
            .sort({ issuedAt: -1 })
            .session(session)
            .lean()
        : null;

      result = {
        prescription: rx.toObject(),
        dispensedBatches: dispenseSummary,
        receipt,
        visitCompleted: shouldCompleteVisit,
        visitStatus: nextVisitStatus,
      };
    });
  } finally {
    await session.endSession();
  }

  // Trigger post-commit persistent Low-Stock alerts for affected medicines
  if (affectedMedicines.size > 0) {
    const meds = await Medicine.find({ _id: { $in: [...affectedMedicines] } }).lean();
    const stats = await computeMedicineStockStats(meds.map((m) => m._id), settings);
    for (const m of meds) {
      const avail = stats.get(m._id.toString())?.availableQuantity || 0;
      if (avail <= m.reorderLevel) {
        await emitAlertNotificationOnceDaily({
          type: 'LOW_STOCK',
          entityId: m._id,
          titleEn: `Low Stock Alert: ${m.genericName}`,
          titleAm: `አነስተኛ የመድሃኒት ክምችት ማስጠንቀቂያ: ${m.genericName}`,
          messageEn: `${m.genericName} (${m.sku}) has ${avail} ${m.unit} remaining (reorder threshold: ${m.reorderLevel}).`,
          messageAm: `${m.genericName} ቀሪ መጠን ${avail} ${m.unit} ነው (ዝቅተኛ ገደብ ${m.reorderLevel})።`,
          severity: avail === 0 ? 'CRITICAL' : 'WARNING',
        });
      }
    }
  }

  if (result?.prescription?.visitId) {
    await acknowledgeTransfersByVisit(result.prescription.visitId, 'RECEPTION', actor._id).catch(() => {});
  }
  const clearEntityIds = [result?.prescription?._id, result?.prescription?.invoiceId].filter(Boolean);
  if (clearEntityIds.length > 0) {
    await Notification.updateMany(
      {
        recipientRole: ROLES.RECEPTIONIST,
        entityId: { $in: clearEntityIds },
        isRead: false,
      },
      { $set: { isRead: true, readAt: new Date() } }
    ).catch(() => {});
  }

  emitEvent('stock:updated', { action: 'DISPENSED', prescriptionId });
  emitEvent('queue:updated', { action: 'DISPENSED', prescriptionId, visitId: String(result?.prescription?.visitId || '') });
  emitEvent('pharmacy:prescription_dispensed', {
    prescriptionId: String(result?.prescription?._id || prescriptionId),
    visitId: String(result?.prescription?.visitId || ''),
    visitCompleted: Boolean(result?.visitCompleted),
  });

  if (result?.prescription?.doctorId) {
    await dispatchNotification({
      type: 'PRESCRIPTION',
      recipientRole: ROLES.OPD_DOCTOR,
      recipientUserId: result.prescription.doctorId,
      titleEn: `Prescription Dispensed (${result.prescription.prescriptionNumber})`,
      titleAm: `የታዘዘው መድሃኒት ተሰጥቷል (${result.prescription.prescriptionNumber})`,
      messageEn: `${result.dispensedBatches.length} medicine batch line(s) paid and dispensed cleanly.`,
      severity: 'INFO',
      entityType: 'Prescription',
      entityId: String(result.prescription._id),
      relatedPatientId: result.prescription.patientId,
      relatedVisitId: result.prescription.visitId,
      targetRoute: `/opd/consultation/${result.prescription.visitId}`,
      dedupeKey: `rx-dispensed:${result.prescription._id}`,
    });
  }

  return result;
};

/* -------------------------------------------------------------------------- */
/* 10. INVENTORY REPORTS & PDF / EXCEL EXPORTS                                */
/* -------------------------------------------------------------------------- */

export const getInventoryReport = async ({ type = 'CURRENT_STOCK', startDate, endDate }) => {
  const settings = await getOrCreateGlobalSettings();
  const now = new Date();
  const nearExpiryThreshold = new Date(
    now.getTime() + settings.expiryAlertDays * 24 * 60 * 60 * 1000
  );
  const dateRange = buildDateRangeFilter(startDate, endDate);

  let title = '';
  let columns = [];
  let rows = [];
  let summary = {};

  if (type === 'CURRENT_STOCK' || type === 'LOW_STOCK' || type === 'OUT_OF_STOCK' || type === 'VALUATION') {
    const meds = await Medicine.find({ isActive: true }).sort({ genericName: 1 }).lean();
    const statsMap = await computeMedicineStockStats(
      meds.map((m) => m._id),
      settings
    );

    let mapped = meds.map((m) => {
      const s = statsMap.get(m._id.toString()) || {
        availableQuantity: 0,
        expiredQuantity: 0,
        costValuation: 0,
        earliestExpiry: null,
      };
      const sellVal = roundMoney(s.availableQuantity * (m.sellingPrice || 0));
      return {
        sku: m.sku,
        medicine: `${m.genericName}${m.strength ? ` ${m.strength}` : ''}`,
        category: m.category,
        unit: m.unit,
        availableQuantity: s.availableQuantity,
        reorderLevel: m.reorderLevel,
        expiredQuantity: s.expiredQuantity,
        sellingPrice: m.sellingPrice,
        costValue: s.costValuation,
        sellingValue: sellVal,
        status: classifyStockStatus(s.availableQuantity, m.reorderLevel),
      };
    });

    if (type === 'LOW_STOCK') {
      title = 'Low-Stock & Critical Medicines Report';
      mapped = mapped.filter((r) => r.availableQuantity <= r.reorderLevel);
    } else if (type === 'OUT_OF_STOCK') {
      title = 'Out-of-Stock Medicines Report';
      mapped = mapped.filter((r) => r.availableQuantity === 0);
    } else if (type === 'VALUATION') {
      title = 'Inventory Valuation Report';
    } else {
      title = 'Current Stock Balance Report';
    }

    columns = [
      { key: 'sku', label: 'SKU', width: 14 },
      { key: 'medicine', label: 'Medicine', width: 28 },
      { key: 'category', label: 'Category', width: 16 },
      { key: 'availableQuantity', label: 'Available Qty', width: 14 },
      { key: 'reorderLevel', label: 'Reorder Lvl', width: 12 },
      { key: 'sellingPrice', label: `Unit Price (${settings.currency})`, width: 16 },
      { key: 'costValue', label: `Cost Value (${settings.currency})`, width: 16 },
      { key: 'sellingValue', label: `Selling Value (${settings.currency})`, width: 18 },
      { key: 'status', label: 'Status', width: 14 },
    ];
    rows = mapped;
    summary = {
      totalItems: mapped.length,
      totalUnits: mapped.reduce((s, r) => s + r.availableQuantity, 0),
      totalCostValue: roundMoney(mapped.reduce((s, r) => s + r.costValue, 0)),
      totalSellingValue: roundMoney(mapped.reduce((s, r) => s + r.sellingValue, 0)),
    };
  } else if (type === 'NEAR_EXPIRY' || type === 'EXPIRED_STOCK') {
    const batches = await InventoryBatch.find({ remainingQuantity: { $gt: 0 } })
      .sort({ expiryDate: 1 })
      .populate('medicineId', 'sku genericName strength unit sellingPrice')
      .populate('supplierId', 'name')
      .lean();

    const filtered = batches.filter((b) => {
      if (b.status === 'UNVERIFIED' || b.isVerified === false || !b.expiryDate) {
        return false;
      }
      const exp = new Date(b.expiryDate);
      if (type === 'EXPIRED_STOCK') {
        return b.status === 'EXPIRED' || exp <= now;
      }
      return b.status === 'ACTIVE' && exp > now && exp <= nearExpiryThreshold;
    });

    title =
      type === 'EXPIRED_STOCK'
        ? 'Expired Medicine Stock Report'
        : `Near-Expiry Stock Report (${settings.expiryAlertDays} Days Window)`;
    columns = [
      { key: 'sku', label: 'SKU', width: 14 },
      { key: 'medicine', label: 'Medicine', width: 26 },
      { key: 'batchNumber', label: 'Batch #', width: 16 },
      { key: 'expiryDate', label: 'Expiry Date', width: 14 },
      { key: 'remainingQuantity', label: 'Quantity', width: 12 },
      { key: 'unitCost', label: `Unit Cost (${settings.currency})`, width: 16 },
      { key: 'costValue', label: `Value at Cost (${settings.currency})`, width: 18 },
      { key: 'supplier', label: 'Supplier', width: 20 },
    ];
    rows = filtered.map((b) => ({
      sku: b.medicineId?.sku || '',
      medicine: b.medicineId?.genericName || '',
      batchNumber: b.batchNumber,
      expiryDate: new Date(b.expiryDate).toISOString().slice(0, 10),
      remainingQuantity: b.remainingQuantity,
      unitCost: b.unitCost,
      costValue: roundMoney(b.remainingQuantity * b.unitCost),
      supplier: b.supplierId?.name || '—',
    }));
    summary = {
      totalBatches: rows.length,
      totalUnits: rows.reduce((s, r) => s + r.remainingQuantity, 0),
      totalCostValue: roundMoney(rows.reduce((s, r) => s + r.costValue, 0)),
    };
  } else if (type === 'PURCHASES') {
    const filter = {};
    if (dateRange) filter.receivedDate = dateRange;
    const purchases = await Purchase.find(filter)
      .sort({ receivedDate: -1 })
      .populate('supplierId', 'name supplierCode')
      .populate('receivedBy', 'username displayName')
      .lean();

    title = 'Medicine Purchase Report';
    columns = [
      { key: 'purchaseNumber', label: 'PO #', width: 18 },
      { key: 'receivedDate', label: 'Received Date', width: 14 },
      { key: 'supplier', label: 'Supplier', width: 24 },
      { key: 'itemCount', label: 'Batches', width: 10 },
      { key: 'totalUnits', label: 'Total Units', width: 12 },
      { key: 'totalCost', label: `Total Cost (${settings.currency})`, width: 18 },
      { key: 'receivedBy', label: 'Received By', width: 18 },
    ];
    rows = purchases.map((p) => ({
      purchaseNumber: p.purchaseNumber,
      receivedDate: new Date(p.receivedDate).toISOString().slice(0, 10),
      supplier: p.supplierId?.name || '',
      itemCount: p.items?.length || 0,
      totalUnits: (p.items || []).reduce((s, i) => s + i.quantity, 0),
      totalCost: p.totalCost,
      receivedBy: p.receivedBy?.displayName || p.receivedBy?.username || '',
    }));
    summary = {
      totalPurchases: rows.length,
      totalCost: roundMoney(rows.reduce((s, r) => s + r.totalCost, 0)),
    };
  } else if (type === 'TOP_DISPENSED') {
    const txFilter = { transactionType: 'DISPENSING' };
    if (dateRange) txFilter.occurredAt = dateRange;

    const aggregated = await StockTransaction.aggregate([
      { $match: txFilter },
      {
        $group: {
          _id: '$medicineId',
          dispensedUnits: { $sum: { $abs: '$quantityChange' } },
          dispensingEvents: { $sum: 1 },
          estimatedSales: { $sum: { $multiply: [{ $abs: '$quantityChange' }, '$sellingPriceSnapshot'] } },
        },
      },
      { $sort: { dispensedUnits: -1 } },
      {
        $lookup: {
          from: 'medicines',
          localField: '_id',
          foreignField: '_id',
          as: 'med',
        },
      },
      { $unwind: { path: '$med', preserveNullAndEmptyArrays: true } },
    ]);

    title = 'Most Frequently Dispensed Medicines Report';
    columns = [
      { key: 'sku', label: 'SKU', width: 14 },
      { key: 'medicine', label: 'Medicine', width: 28 },
      { key: 'category', label: 'Category', width: 18 },
      { key: 'dispensingEvents', label: 'Dispense Events', width: 16 },
      { key: 'dispensedUnits', label: 'Total Units Dispensed', width: 20 },
      { key: 'estimatedSales', label: `Dispensed Value (${settings.currency})`, width: 20 },
    ];
    rows = aggregated.map((a) => ({
      sku: a.med?.sku || '',
      medicine: `${a.med?.genericName || 'Medicine'}${a.med?.strength ? ` ${a.med.strength}` : ''}`,
      category: a.med?.category || '—',
      dispensingEvents: a.dispensingEvents,
      dispensedUnits: a.dispensedUnits,
      estimatedSales: roundMoney(a.estimatedSales),
    }));
    summary = {
      medicinesTracked: rows.length,
      totalDispensedUnits: rows.reduce((s, r) => s + r.dispensedUnits, 0),
      totalDispensedValue: roundMoney(rows.reduce((s, r) => s + r.estimatedSales, 0)),
    };
  } else if (type === 'MEDICINE_SALES') {
    const invFilter = { invoiceCategory: 'PHARMACY', status: 'PAID' };
    if (dateRange) invFilter.updatedAt = dateRange;
    const invoices = await Invoice.find(invFilter)
      .sort({ updatedAt: -1 })
      .populate('patientId', 'patientCode fullName')
      .lean();

    title = 'Paid Pharmacy Medicine Sales Report';
    columns = [
      { key: 'invoiceNumber', label: 'Invoice #', width: 18 },
      { key: 'date', label: 'Date', width: 14 },
      { key: 'patient', label: 'Patient', width: 24 },
      { key: 'subtotalAmount', label: `Subtotal (${settings.currency})`, width: 16 },
      { key: 'discountAmount', label: `Discount (${settings.currency})`, width: 16 },
      { key: 'paidAmount', label: `Paid Revenue (${settings.currency})`, width: 18 },
    ];
    rows = invoices.map((inv) => ({
      invoiceNumber: inv.invoiceNumber,
      date: new Date(inv.updatedAt).toISOString().slice(0, 10),
      patient: inv.patientId ? `${inv.patientId.fullName} (${inv.patientId.patientCode})` : '—',
      subtotalAmount: inv.subtotalAmount,
      discountAmount: inv.discountAmount || 0,
      paidAmount: inv.paidAmount,
    }));
    summary = {
      paidPharmacyInvoices: rows.length,
      totalCollectedRevenue: roundMoney(rows.reduce((s, r) => s + r.paidAmount, 0)),
    };
  } else {
    // STOCK_IN, STOCK_OUT, DISPENSING, DAMAGED_STOCK, ADJUSTMENTS
    const txFilter = {};
    if (dateRange) txFilter.occurredAt = dateRange;
    if (type === 'STOCK_IN') txFilter.quantityChange = { $gt: 0 };
    else if (type === 'STOCK_OUT') txFilter.quantityChange = { $lt: 0 };
    else if (type === 'DISPENSING') txFilter.transactionType = 'DISPENSING';
    else if (type === 'DAMAGED_STOCK') txFilter.transactionType = 'DAMAGED';
    else if (type === 'ADJUSTMENTS') txFilter.transactionType = { $in: ['ADJUSTMENT', 'RETURN', 'EXPIRED', 'DAMAGED'] };

    const txs = await StockTransaction.find(txFilter)
      .sort({ occurredAt: -1 })
      .populate('medicineId', 'sku genericName unit')
      .populate('batchId', 'batchNumber expiryDate')
      .populate('responsibleUserId', 'username displayName')
      .lean();

    const titleMap = {
      STOCK_IN: 'Stock-In Movement Report',
      STOCK_OUT: 'Stock-Out Movement Report',
      DISPENSING: 'Prescription Dispensing Report',
      DAMAGED_STOCK: 'Damaged Stock Write-Off Report',
      ADJUSTMENTS: 'Stock Adjustments & Write-Offs Report',
    };
    title = titleMap[type] || 'Stock Movement Report';
    columns = [
      { key: 'transactionNumber', label: 'Tx #', width: 18 },
      { key: 'occurredAt', label: 'Date', width: 14 },
      { key: 'transactionType', label: 'Type', width: 14 },
      { key: 'medicine', label: 'Medicine', width: 24 },
      { key: 'batchNumber', label: 'Batch #', width: 15 },
      { key: 'quantityChange', label: 'Qty Change', width: 12 },
      { key: 'newQuantity', label: 'Balance After', width: 14 },
      { key: 'referenceNumber', label: 'Reference #', width: 18 },
      { key: 'user', label: 'Responsible User', width: 18 },
    ];
    rows = txs.map((tx) => ({
      transactionNumber: tx.transactionNumber,
      occurredAt: new Date(tx.occurredAt).toISOString().slice(0, 10),
      transactionType: tx.transactionType,
      medicine: tx.medicineId?.genericName || '',
      batchNumber: tx.batchId?.batchNumber || '',
      quantityChange: tx.quantityChange,
      newQuantity: tx.newQuantity,
      referenceNumber: tx.referenceNumber || '',
      user: tx.responsibleUserId?.displayName || tx.responsibleUserId?.username || '',
    }));
    summary = {
      totalTransactions: rows.length,
      netQuantityChange: rows.reduce((s, r) => s + r.quantityChange, 0),
    };
  }

  return {
    type,
    title,
    generatedAt: now.toISOString(),
    dateRange: { startDate: startDate || null, endDate: endDate || null },
    currency: settings.currency,
    columns,
    rows,
    summary,
  };
};

const inferInventoryColFmt = (col) => {
  const k = String(col?.key || '').toLowerCase();
  if (/(cost|value|price|sales|subtotal|discount|paidamount|revenue)/.test(k)) return '#,##0.00';
  if (/(quantity|units|events|itemcount|balance)/.test(k)) return '#,##0';
  return null;
};

export const generateInventoryReportPdfBuffer = async (report, options = {}) => {
  const settings = await getOrCreateGlobalSettings();
  const clinicName = settings.clinicNameEn || 'Bethzatha Medium Clinic';
  const currency = report.currency || settings.currency || 'ETB';
  const tz = settings.timezone || 'Africa/Addis_Ababa';
  const columns = Array.isArray(report.columns) ? report.columns : [];
  const rows = Array.isArray(report.rows) ? report.rows : [];
  const defaultLayout = columns.length > 7 ? 'landscape' : 'portrait';
  const orientation = resolveOrientation(options.orientation, defaultLayout);
  const preparedBy = options.preparedBy || '';
  const reportTitle = report.title || 'Pharmacy & Inventory Financial Report';
  const generatedAt = report.generatedAt || new Date();
  const dateWindow = {
    startDate: report.dateRange?.startDate || null,
    endDate: report.dateRange?.endDate || null,
    preset: report.dateRange?.startDate ? 'CUSTOM_RANGE' : 'ALL',
    timezone: tz,
  };

  const { doc, finalizeToBuffer } = createA4PdfDocument({
    orientation,
    title: `${clinicName} — ${reportTitle}`,
    author: clinicName,
    subject: `Pharmacy Report (${report.type || 'REPORT'})`,
  });

  const accentTone =
    report.type === 'MEDICINE_SALES'
      ? 'green'
      : ['PURCHASES', 'LOW_STOCK', 'NEAR_EXPIRY'].includes(report.type)
        ? 'orange'
        : ['EXPIRED_STOCK', 'DAMAGED_STOCK', 'OUT_OF_STOCK'].includes(report.type)
          ? 'red'
          : 'blue';

  drawA4ClinicHeader(doc, {
    clinicInfo: settings,
    reportTitle,
    subtitle: `Inventory & Pharmacy Financial Export (${report.type || 'REPORT'}) · ${rows.length} record(s)`,
    dateWindow,
    branch: 'Main Clinic',
    generatedAt,
    preparedBy,
    accentTone,
  });

  const kpiCards = Object.entries(report.summary || {}).map(([k, v]) => {
    const label = k
      .replace(/([A-Z])/g, ' $1')
      .replace(/^./, (s) => s.toUpperCase())
      .trim();
    const isMoney = /(cost|value|sales|revenue|profit)/i.test(k);
    const tone = /(revenue|sales|profit|collected)/i.test(k)
      ? 'green'
      : /(cost|purchase)/i.test(k)
        ? 'orange'
        : /(expired|damaged|out)/i.test(k)
          ? 'red'
          : 'blue';
    return {
      label,
      value:
        typeof v === 'number'
          ? isMoney
            ? fmtEtb(v, currency)
            : v.toLocaleString('en-US')
          : String(v ?? '—'),
      tone,
      highlight: /(revenue|collected|totalCostValue)/i.test(k),
    };
  });
  if (kpiCards.length > 0) {
    drawA4KpiSummaryGrid(doc, kpiCards);
  }

  drawA4SectionTitle(doc, `${reportTitle} — Details`, {
    tone: accentTone,
    badge: `${rows.length} Record(s)`,
  });

  drawA4TransactionTable(doc, {
    columns: columns.map((c) => {
      const fmt = inferInventoryColFmt(c);
      const keyLower = String(c.key || '').toLowerCase();
      return {
        key: c.key,
        label: c.label,
        flex: Math.max(0.75, (Number(c.width) || 16) / 14),
        align: fmt ? 'right' : 'left',
        bold: ['medicine', 'sku', 'invoiceNumber', 'purchaseNumber', 'transactionNumber'].includes(c.key),
        badge: keyLower === 'status',
        render: (r) => {
          const val = r[c.key];
          if (keyLower === 'status') {
            return { text: String(val ?? '—'), tone: getStatusTone(val), badge: true };
          }
          if (fmt === '#,##0.00' && val !== null && val !== undefined && Number.isFinite(Number(val))) {
            const tone = /(revenue|paid|selling|sales)/.test(keyLower)
              ? 'green'
              : /(cost|purchase)/.test(keyLower)
                ? 'orange'
                : 'blue';
            return { text: fmtA4Num(val), tone, bold: true };
          }
          if (fmt === '#,##0' && val !== null && val !== undefined && Number.isFinite(Number(val))) {
            return { text: Number(val).toLocaleString('en-US'), bold: true };
          }
          return String(val ?? '—');
        },
      };
    }),
    rows,
    emptyMessage: 'No pharmacy inventory records match the selected criteria.',
    continuation: {
      clinicName,
      reportTitle,
      periodStr: dateWindow.startDate ? `${dateWindow.startDate} to ${dateWindow.endDate || 'Present'}` : 'All Time',
    },
  });

  attachA4Footers(doc, {
    clinicName,
    reportTitle,
    generatedAt,
    timezone: tz,
    preparedBy,
  });

  return finalizeToBuffer();
};

export const generateInventoryReportExcelBuffer = async (report) => {
  const settings = await getOrCreateGlobalSettings();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.clinicNameEn || 'Bethzatha Medium Clinic';
  workbook.created = new Date();

  const columns = (report.columns || []).map((c) => ({
    ...c,
    numFmt: inferInventoryColFmt(c),
  }));
  const rows = Array.isArray(report.rows) ? report.rows : [];

  const sheet = workbook.addWorksheet(sanitizeSheetName(report.title || report.type, 'Inventory'), {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  sheet.columns = columns.map((c) => ({ width: Math.max(12, Number(c.width) || 16) }));

  addClinicExcelBanner(sheet, {
    clinicName: settings.clinicNameEn || 'BETHZATHA MEDIUM CLINIC',
    title: report.title || 'Pharmacy & Inventory Report',
    subtitle: `Period: ${report.dateRange?.startDate || 'All'} to ${report.dateRange?.endDate || 'Present'}  |  Currency: ${report.currency || settings.currency || 'ETB'}  |  Records: ${rows.length}  |  Generated: ${new Date(report.generatedAt || Date.now()).toLocaleString()}`,
    colCount: columns.length,
    workbook,
    includeLogo: true,
  });

  const headerRow = sheet.addRow(columns.map((c) => c.label));
  styleExcelHeaderAndFreeze(sheet, headerRow, columns.length, CLINIC_EXCEL_COLORS.navy);

  rows.forEach((row, idx) => {
    const vals = columns.map((c) => {
      const v = row[c.key];
      if (c.numFmt && v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))) {
        return Number(v);
      }
      return v ?? '';
    });
    const er = sheet.addRow(vals);
    er.height = 19;
    styleExcelDataRow(er, idx, columns);
  });

  sheet.autoFilter = {
    from: { row: headerRow.number, column: 1 },
    to: { row: Math.max(headerRow.number, headerRow.number + rows.length), column: Math.max(1, columns.length) },
  };

  const summaryEntries = Object.entries(report.summary || {});
  if (summaryEntries.length > 0) {
    sheet.addRow([]);
    const sumHdr = sheet.addRow(['Summary Metric', 'Value']);
    sumHdr.font = { bold: true, color: { argb: CLINIC_EXCEL_COLORS.white }, size: 9.5 };
    [1, 2].forEach((c) => {
      sumHdr.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CLINIC_EXCEL_COLORS.teal } };
    });
    summaryEntries.forEach(([k, v], i) => {
      const isMoney = /(cost|value|sales|revenue|profit)/i.test(k);
      const sr = sheet.addRow([
        k.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase()).trim(),
        typeof v === 'number' ? v : String(v ?? ''),
      ]);
      styleExcelDataRow(sr, i, [{}, typeof v === 'number' ? { numFmt: isMoney ? '#,##0.00' : '#,##0' } : {}]);
      sr.getCell(1).font = { bold: true, size: 9.5, color: { argb: CLINIC_EXCEL_COLORS.text } };
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
};

/* -------------------------------------------------------------------------- */
/* 11. ADMIN-ONLY PHARMACY PROFIT & SALES ANALYTICS (BATCH-LEVEL COSTING)     */
/* -------------------------------------------------------------------------- */

const computeBatchProfitRows = async ({
  preset = 'THIS_MONTH',
  datePreset,
  date,
  singleDate,
  startDate,
  endDate,
  dateRanges,
  timezone,
  category = 'ALL',
  q = '',
} = {}) => {
  const settings = await getOrCreateGlobalSettings();
  const tz = timezone || settings.timezone || 'Africa/Addis_Ababa';
  const window = resolveDateWindow(
    { preset, datePreset, date, singleDate, startDate, endDate, dateRanges, timezone: tz },
    tz
  );

  const txFilter = { transactionType: 'DISPENSING' };
  const txDateClause = buildDateIntervalsMongoClause(window, ['occurredAt']);
  if (txDateClause) {
    Object.assign(txFilter, txDateClause);
  }

  const dispensingTxs = await StockTransaction.find(txFilter)
    .sort({ occurredAt: 1 })
    .populate('medicineId', 'sku medicineName genericName brandName strength dosageForm category unit purchasePrice sellingPrice')
    .populate('batchId', 'batchNumber unitCost sellingPrice expiryDate isVerified status remainingQuantity initialQuantity')
    .populate('responsibleUserId', 'username displayName')
    .lean();

  const rxIds = [
    ...new Set(
      dispensingTxs
        .filter((tx) => tx.referenceType !== 'WalkInSale')
        .map((tx) => tx.referenceId)
        .filter((id) => id && /^[0-9a-fA-F]{24}$/.test(String(id)))
    ),
  ];

  const walkInInvoiceIds = [
    ...new Set(
      dispensingTxs
        .filter((tx) => tx.referenceType === 'WalkInSale')
        .map((tx) => tx.referenceId)
        .filter((id) => id && /^[0-9a-fA-F]{24}$/.test(String(id)))
    ),
  ];

  const prescriptions = rxIds.length
    ? await Prescription.find({ _id: { $in: rxIds } })
        .select('prescriptionNumber visitId patientId invoiceId dispenseStatus paymentStatus sourceType prescribingDoctorName')
        .populate('patientId', 'patientCode fullName')
        .lean()
    : [];
  const rxMap = new Map(prescriptions.map((r) => [r._id.toString(), r]));

  const invoiceIds = [
    ...new Set([
      ...prescriptions.map((r) => r.invoiceId).filter(Boolean).map((id) => id.toString()),
      ...walkInInvoiceIds.map(String),
    ]),
  ];
  const [invoices, paymentAgg] = invoiceIds.length
    ? await Promise.all([
        Invoice.find({ _id: { $in: invoiceIds } }).populate('patientId', 'patientCode fullName').lean(),
        Payment.aggregate([
          { $match: { invoiceId: { $in: invoiceIds.map((id) => new mongoose.Types.ObjectId(id)) }, status: 'COMPLETED' } },
          { $group: { _id: '$invoiceId', completedPayments: { $sum: 1 } } },
        ]),
      ])
    : [[], []];

  const invMap = new Map(invoices.map((i) => [i._id.toString(), i]));
  const paidCountMap = new Map(paymentAgg.map((p) => [p._id.toString(), p.completedPayments]));

  const needle = q.trim().toLowerCase();
  const validLines = [];

  for (const tx of dispensingTxs) {
    const med = tx.medicineId;
    if (!med) continue;
    if (category && category !== 'ALL' && med.category !== category) continue;
    if (needle) {
      const hay = `${med.genericName || ''} ${med.medicineName || ''} ${med.brandName || ''} ${med.strength || ''} ${med.category || ''} ${med.sku || ''}`.toLowerCase();
      if (!hay.includes(needle)) continue;
    }

    const isWalkIn = tx.referenceType === 'WalkInSale';
    const rx = !isWalkIn && tx.referenceId ? rxMap.get(String(tx.referenceId)) : null;
    if (rx && rx.dispenseStatus === 'CANCELLED') continue;

    let netRevenueFactor = 1;
    let invoiceNumber = '';
    let directInv = null;
    if (isWalkIn) {
      directInv = tx.referenceId ? invMap.get(String(tx.referenceId)) : null;
      if (!directInv) continue;
      if (directInv.status === 'VOIDED' || directInv.status !== 'PAID') continue;
      if ((paidCountMap.get(directInv._id.toString()) || 0) === 0) continue;
      const netCollected = Math.max(0, (directInv.paidAmount || 0) - (directInv.refundedAmount || 0));
      if (netCollected <= 0) continue;
      netRevenueFactor = directInv.subtotalAmount > 0 ? netCollected / directInv.subtotalAmount : 1;
      invoiceNumber = directInv.invoiceNumber;
    } else if (rx?.invoiceId) {
      const inv = invMap.get(rx.invoiceId.toString());
      if (!inv) continue;
      if (inv.status === 'VOIDED') continue;
      if (inv.totalAmount > 0) {
        if (inv.status !== 'PAID') continue;
        if ((paidCountMap.get(inv._id.toString()) || 0) === 0) continue;
        const netCollected = Math.max(0, (inv.paidAmount || 0) - (inv.refundedAmount || 0));
        if (netCollected <= 0) continue;
        netRevenueFactor = inv.subtotalAmount > 0 ? netCollected / inv.subtotalAmount : 1;
      }
      invoiceNumber = inv.invoiceNumber;
    }

    const qty = Math.abs(Number(tx.quantityChange || 0));
    if (qty <= 0) continue;

    // Crucial: immutable transaction purchase cost snapshot FIRST (never retroactively changed by current prices, never assume null is 0)
    const rawCostSnapshot =
      tx.costDataStatus === 'MISSING'
        ? null
        : tx.unitCostSnapshot !== null && tx.unitCostSnapshot !== undefined
          ? tx.unitCostSnapshot
          : tx.batchId?.unitCost !== null && tx.batchId?.unitCost !== undefined
            ? tx.batchId.unitCost
            : null;
    const hasCostData = rawCostSnapshot !== null && Number.isFinite(Number(rawCostSnapshot));
    const batchUnitCost = hasCostData ? roundMoney(rawCostSnapshot) : null;
    const unitSellingPrice = roundMoney(tx.sellingPriceSnapshot ?? tx.batchId?.sellingPrice ?? med.sellingPrice ?? 0);

    const grossSelling = roundMoney(qty * unitSellingPrice);
    const netSellingRevenue = roundMoney(grossSelling * netRevenueFactor);
    const cogs = hasCostData ? roundMoney(qty * batchUnitCost) : null;
    const grossProfit = hasCostData ? roundMoney(netSellingRevenue - cogs) : null;

    validLines.push({
      transactionId: tx._id,
      transactionNumber: tx.transactionNumber,
      occurredAt: tx.occurredAt,
      localDate: getLocalYmd(new Date(tx.occurredAt), settings.timezone),
      medicineId: med._id.toString(),
      sku: med.sku,
      medicineName: med.medicineName || med.genericName,
      genericName: med.genericName,
      strength: med.strength || '',
      dosageForm: med.dosageForm,
      category: med.category,
      unit: med.unit,
      batchId: tx.batchId?._id?.toString() || '',
      batchNumber: tx.batchId?.batchNumber || tx.referenceNumber || '',
      batchExpiryDate: tx.batchId?.expiryDate || null,
      quantitySold: qty,
      batchUnitCost,
      unitSellingPrice,
      cogs,
      sellingRevenue: netSellingRevenue,
      grossProfit,
      hasCostData,
      prescriptionNumber: rx?.prescriptionNumber || (isWalkIn ? `WALK-IN · ${invoiceNumber}` : tx.referenceNumber || ''),
      invoiceNumber,
      patientName:
        rx?.patientId?.fullName ||
        directInv?.patientId?.fullName ||
        directInv?.walkInCustomerName ||
        (isWalkIn ? 'Walk-in Customer' : ''),
      patientCode: rx?.patientId?.patientCode || directInv?.patientId?.patientCode || (isWalkIn ? 'WALK-IN' : ''),
      dispensedBy: tx.responsibleUserId?.displayName || tx.responsibleUserId?.username || '',
    });
  }

  return { settings, window, validLines };
};

export const getPharmacyProfitAnalytics = async (query = {}) => {
  const { settings, window, validLines } = await computeBatchProfitRows(query);

  const medAggMap = new Map();
  const dailyMap = new Map();
  const monthlyMap = new Map();
  const catMap = new Map();

  let totalSalesRevenue = 0;
  let totalCostOfGoodsSold = 0;
  let totalGrossProfit = 0;
  let totalUnitsSold = 0;
  let missingCostCount = 0;
  let missingCostRevenue = 0;

  for (const line of validLines) {
    if (!line.hasCostData) {
      missingCostCount += 1;
      missingCostRevenue = roundMoney(missingCostRevenue + line.sellingRevenue);
      continue;
    }
    totalSalesRevenue = roundMoney(totalSalesRevenue + line.sellingRevenue);
    totalCostOfGoodsSold = roundMoney(totalCostOfGoodsSold + line.cogs);
    totalGrossProfit = roundMoney(totalGrossProfit + line.grossProfit);
    totalUnitsSold += line.quantitySold;

    // Medicine aggregation
    if (!medAggMap.has(line.medicineId)) {
      medAggMap.set(line.medicineId, {
        medicineId: line.medicineId,
        sku: line.sku,
        medicineName: line.medicineName,
        genericName: line.genericName,
        strength: line.strength,
        dosageForm: line.dosageForm,
        category: line.category,
        unit: line.unit,
        unitsSold: 0,
        purchaseCostCOGS: 0,
        sellingRevenue: 0,
        grossProfit: 0,
        dispenseCount: 0,
        batchNumbers: new Set(),
      });
    }
    const mEntry = medAggMap.get(line.medicineId);
    mEntry.unitsSold += line.quantitySold;
    mEntry.purchaseCostCOGS = roundMoney(mEntry.purchaseCostCOGS + line.cogs);
    mEntry.sellingRevenue = roundMoney(mEntry.sellingRevenue + line.sellingRevenue);
    mEntry.grossProfit = roundMoney(mEntry.grossProfit + line.grossProfit);
    mEntry.dispenseCount += 1;
    if (line.batchNumber) mEntry.batchNumbers.add(line.batchNumber);

    // Daily trend
    if (!dailyMap.has(line.localDate)) {
      dailyMap.set(line.localDate, {
        date: line.localDate,
        label: line.localDate.slice(5),
        revenue: 0,
        cogs: 0,
        profit: 0,
        units: 0,
      });
    }
    const dEntry = dailyMap.get(line.localDate);
    dEntry.revenue = roundMoney(dEntry.revenue + line.sellingRevenue);
    dEntry.cogs = roundMoney(dEntry.cogs + line.cogs);
    dEntry.profit = roundMoney(dEntry.profit + line.grossProfit);
    dEntry.units += line.quantitySold;

    // Monthly trend
    const ym = line.localDate.slice(0, 7);
    if (!monthlyMap.has(ym)) {
      monthlyMap.set(ym, {
        month: ym,
        label: ym,
        revenue: 0,
        cogs: 0,
        profit: 0,
        units: 0,
      });
    }
    const moEntry = monthlyMap.get(ym);
    moEntry.revenue = roundMoney(moEntry.revenue + line.sellingRevenue);
    moEntry.cogs = roundMoney(moEntry.cogs + line.cogs);
    moEntry.profit = roundMoney(moEntry.profit + line.grossProfit);
    moEntry.units += line.quantitySold;

    // Category breakdown
    if (!catMap.has(line.category)) {
      catMap.set(line.category, {
        label: line.category,
        value: 0,
        revenue: 0,
        cogs: 0,
        units: 0,
      });
    }
    const cEntry = catMap.get(line.category);
    cEntry.value = roundMoney(cEntry.value + line.grossProfit);
    cEntry.revenue = roundMoney(cEntry.revenue + line.sellingRevenue);
    cEntry.cogs = roundMoney(cEntry.cogs + line.cogs);
    cEntry.units += line.quantitySold;
  }

  const medicineRows = [...medAggMap.values()]
    .map((m) => ({
      ...m,
      batchesUsedCount: m.batchNumbers.size,
      batchNumbers: [...m.batchNumbers],
      grossMarginPercent: m.sellingRevenue > 0 ? roundMoney((m.grossProfit / m.sellingRevenue) * 100) : 0,
    }))
    .sort((a, b) => b.grossProfit - a.grossProfit);

  const bestPerformingMedicine = medicineRows[0] || null;
  const lowestPerformingMedicine = medicineRows.length ? medicineRows[medicineRows.length - 1] : null;

  const formatMedChartLabel = (m) => {
    const n = String(m.medicineName || m.genericName || '').trim();
    const s = String(m.strength || '').trim();
    return !s || n.toLowerCase().includes(s.toLowerCase()) ? n : `${n} ${s}`.trim();
  };

  const bestSellingMedicines = [...medicineRows]
    .sort((a, b) => b.unitsSold - a.unitsSold)
    .slice(0, 10)
    .map((m) => ({ label: formatMedChartLabel(m), value: m.unitsSold, profit: m.grossProfit }));

  const highestProfitMedicines = medicineRows
    .slice(0, 10)
    .map((m) => ({ label: formatMedChartLabel(m), value: m.grossProfit, revenue: m.sellingRevenue }));

  // Potential profit remaining on hand (strictly separated from realized gross profit)
  const onHandBatches = await InventoryBatch.find({
    remainingQuantity: { $gt: 0 },
    status: { $in: ['ACTIVE', 'UNVERIFIED'] },
  })
    .populate('medicineId', 'sellingPrice purchasePrice')
    .lean();
  let potentialOnHandGrossProfit = 0;
  let uncostedOnHandUnits = 0;
  for (const b of onHandBatches) {
    const sp = b.sellingPrice ?? b.medicineId?.sellingPrice ?? 0;
    const rawCp = b.unitCost ?? b.medicineId?.purchasePrice;
    if (rawCp === null || rawCp === undefined || !Number.isFinite(Number(rawCp))) {
      uncostedOnHandUnits += b.remainingQuantity;
      continue;
    }
    potentialOnHandGrossProfit = roundMoney(potentialOnHandGrossProfit + b.remainingQuantity * (sp - Number(rawCp)));
  }

  return {
    filterWindow: {
      preset: window.preset,
      startDate: window.startDate,
      endDate: window.endDate,
      timezone: window.timezone,
    },
    summary: {
      totalSalesRevenue,
      totalCostOfGoodsSold,
      grossProfit: totalGrossProfit,
      grossMarginPercent: totalSalesRevenue > 0 ? roundMoney((totalGrossProfit / totalSalesRevenue) * 100) : 0,
      totalUnitsSold,
      completedDispensingCount: validLines.length,
      missingCostCount,
      missingCostRevenue,
      uncostedOnHandUnits,
      distinctMedicinesSold: medicineRows.length,
      bestPerformingMedicine,
      lowestPerformingMedicine,
      potentialOnHandGrossProfit,
      currency: settings.currency,
    },
    medicines: medicineRows,
    trends: {
      daily: [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
      monthly: [...monthlyMap.values()].sort((a, b) => a.month.localeCompare(b.month)),
    },
    charts: {
      profitByCategory: [...catMap.values()].sort((a, b) => b.value - a.value),
      bestSellingMedicines,
      highestProfitMedicines,
    },
  };
};

export const getMedicineProfitDetails = async (medicineId, query = {}) => {
  const med = await Medicine.findById(medicineId).lean();
  if (!med) {
    throw new ApiError(404, 'MEDICINE_NOT_FOUND', 'Medicine not found.');
  }

  const [{ settings, window, validLines }, batches, purchaseTxs] = await Promise.all([
    computeBatchProfitRows({ ...query, preset: query.preset || 'ALL' }),
    InventoryBatch.find({ medicineId: med._id })
      .sort({ expiryDate: 1, receivedAt: 1 })
      .populate('supplierId', 'name supplierCode')
      .lean(),
    StockTransaction.find({ medicineId: med._id, transactionType: 'PURCHASE' })
      .sort({ occurredAt: -1 })
      .lean(),
  ]);

  const medLines = validLines.filter((l) => l.medicineId === med._id.toString());

  let totalSalesRevenue = 0;
  let totalCostOfGoodsSold = 0;
  let totalUnitsDispensed = 0;
  for (const l of medLines) {
    totalSalesRevenue = roundMoney(totalSalesRevenue + l.sellingRevenue);
    totalCostOfGoodsSold = roundMoney(totalCostOfGoodsSold + l.cogs);
    totalUnitsDispensed += l.quantitySold;
  }
  const grossProfit = roundMoney(totalSalesRevenue - totalCostOfGoodsSold);

  let totalUnitsPurchased = 0;
  let totalPurchaseCost = 0;
  for (const b of batches) {
    totalUnitsPurchased += b.initialQuantity || 0;
    totalPurchaseCost = roundMoney(totalPurchaseCost + (b.initialQuantity || 0) * (b.unitCost || 0));
  }

  const statsMap = await computeMedicineStockStats([med._id], settings);
  const stat = statsMap.get(med._id.toString()) || { availableQuantity: 0, unverifiedQuantity: 0 };

  return {
    filterWindow: {
      preset: window.preset,
      startDate: window.startDate,
      endDate: window.endDate,
      timezone: window.timezone,
    },
    medicine: {
      ...med,
      profitPerUnit:
        med.purchasePrice !== null && med.purchasePrice !== undefined
          ? roundMoney((med.sellingPrice || 0) - Number(med.purchasePrice))
          : null,
      currency: settings.currency,
    },
    totals: {
      totalUnitsPurchased,
      totalPurchaseCost,
      totalUnitsDispensed,
      remainingVerifiedStock: stat.availableQuantity,
      remainingUnverifiedStock: stat.unverifiedQuantity,
      totalRemainingStock: stat.availableQuantity + stat.unverifiedQuantity,
      totalSalesRevenue,
      totalCostOfGoodsSold,
      grossProfit,
      grossMarginPercent: totalSalesRevenue > 0 ? roundMoney((grossProfit / totalSalesRevenue) * 100) : 0,
      purchaseEventsCount: purchaseTxs.length,
    },
    batches: batches.map((b) => {
      const sp = b.sellingPrice ?? med.sellingPrice ?? 0;
      const cp = b.unitCost ?? 0;
      return {
        _id: b._id,
        batchNumber: b.batchNumber,
        supplierName: b.supplierId?.name || 'Clinic Stock Entry',
        initialQuantity: b.initialQuantity,
        remainingQuantity: b.remainingQuantity,
        soldQuantity: Math.max(0, (b.initialQuantity || 0) - (b.remainingQuantity || 0)),
        purchaseCost: roundMoney(cp),
        sellingPrice: roundMoney(sp),
        profitPerUnit: roundMoney(sp - cp),
        expiryDate: b.expiryDate,
        receivedAt: b.receivedAt,
        isVerified: b.isVerified !== false && b.status !== 'UNVERIFIED',
        status: b.status,
      };
    }),
    dispensingHistory: [...medLines].reverse(),
  };
};

/* -------------------------------------------------------------------------- */
/* 12. RECEPTION WALK-IN PHARMACY POS SALES                                   */
/* -------------------------------------------------------------------------- */

export const createWalkInPharmacySale = async (payload, idempotencyKey, actor, reqMeta = {}) => {
  const existingPay = await Payment.findOne({ idempotencyKey })
    .populate('receiptId')
    .lean();
  if (existingPay) {
    const existingInv = await Invoice.findById(existingPay.invoiceId).lean();
    return {
      invoice: existingInv,
      payment: existingPay,
      receipt: existingPay.receiptId,
      idempotentReplay: true,
    };
  }

  const settings = await getOrCreateGlobalSettings();
  const method = String(payload.paymentMethod || '').trim().toUpperCase();
  if (!method) {
    throw new ApiError(
      400,
      'PAYMENT_METHOD_REQUIRED',
      'Payment method is required. Please select a valid payment method before completing the sale.'
    );
  }
  const allowedMethods = settings.enabledPaymentMethods || ['CASH'];
  if (!allowedMethods.includes(method)) {
    throw new ApiError(
      400,
      'UNSUPPORTED_PAYMENT_METHOD',
      `Payment method "${method}" is not enabled. Allowed: ${allowedMethods.join(', ')}.`
    );
  }

  let patient = null;
  if (payload.customerType === 'PATIENT') {
    if (!payload.patientId) {
      throw new ApiError(400, 'PATIENT_ID_REQUIRED', 'Select an existing patient or switch to Walk-in Customer.');
    }
    patient = await Patient.findById(payload.patientId).lean();
    if (!patient) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Selected patient record not found.');
    }
  }

  // Merge duplicate medicine rows before stock reservation
  const qtyByMed = new Map();
  for (const line of payload.items) {
    qtyByMed.set(line.medicineId, (qtyByMed.get(line.medicineId) || 0) + Number(line.quantity));
  }

  const medIds = [...qtyByMed.keys()];
  const meds = await Medicine.find({ _id: { $in: medIds }, isActive: true }).lean();
  const medMap = new Map(meds.map((m) => [m._id.toString(), m]));

  for (const mId of medIds) {
    if (!medMap.has(mId)) {
      throw new ApiError(409, 'MEDICINE_UNAVAILABLE', 'One or more selected medicines are inactive or not found.');
    }
  }

  const session = await mongoose.startSession();
  let output = null;

  try {
    await session.withTransaction(async () => {
      const now = new Date();
      const dateBucket = getDateBucket(now);
      const compactDate = formatCompactDate(now);

      const lineDetails = [];
      for (const [mId, reqQty] of qtyByMed.entries()) {
        const med = medMap.get(mId);
        const unitPrice = roundMoney(med.sellingPrice);
        const lineTotal = roundMoney(unitPrice * reqQty);
        lineDetails.push({
          medicine: med,
          quantity: reqQty,
          unitPrice,
          lineTotal,
        });
      }

      const subtotalAmount = roundMoney(lineDetails.reduce((s, d) => s + d.lineTotal, 0));
      if (!(subtotalAmount > 0)) {
        throw new ApiError(
          400,
          'INVALID_SALE_AMOUNT',
          'Sale total must be greater than zero. Verify that selected medicines have valid selling prices.'
        );
      }

      // Guard against stale prices when coming from Option A prescription matching / POS handoff
      if (payload.expectedUnitPrices && typeof payload.expectedUnitPrices === 'object') {
        const priceChanges = [];
        for (const d of lineDetails) {
          const idKey = d.medicine._id.toString();
          if (Object.prototype.hasOwnProperty.call(payload.expectedUnitPrices, idKey)) {
            const expected = roundMoney(payload.expectedUnitPrices[idKey]);
            if (expected !== d.unitPrice) {
              priceChanges.push({
                medicineId: idKey,
                medicineName: d.medicine.medicineName || d.medicine.genericName,
                previousPrice: expected,
                currentPrice: d.unitPrice,
              });
            }
          }
        }
        if (priceChanges.length > 0 && !payload.priceChangeAcknowledged) {
          throw new ApiError(
            409,
            'PRICE_CHANGED_CONFIRMATION_REQUIRED',
            `Selling price changed for ${priceChanges.map((p) => `${p.medicineName}: ${p.previousPrice.toFixed(2)} -> ${p.currentPrice.toFixed(2)} ${settings.currency}`).join(', ')}. Please review and confirm the updated price before checkout.`,
            priceChanges
          );
        }
      }
      const [invSeq, paySeq, rcpSeq] = await Promise.all([
        getNextSequence(`invoice:${dateBucket}`, session),
        getNextSequence(`payment:${dateBucket}`, session),
        getNextSequence(`receipt:${dateBucket}`, session),
      ]);

      const invoiceNumber = `INV-${compactDate}-${String(invSeq).padStart(4, '0')}`;
      const paymentNumber = `PAY-${compactDate}-${String(paySeq).padStart(4, '0')}`;
      const receiptNumber = `RCP-${compactDate}-${String(rcpSeq).padStart(4, '0')}`;

      const customerName = patient
        ? patient.fullName
        : payload.walkInCustomerName?.trim() || 'Walk-in Customer';
      const customerPhone = patient
        ? patient.phone
        : payload.walkInCustomerPhone?.trim() || '';

      const [invoice] = await Invoice.create(
        [
          {
            invoiceNumber,
            visitId: null,
            patientId: patient?._id || null,
            customerType: patient ? 'PATIENT' : 'WALK_IN',
            walkInCustomerName: patient ? '' : customerName,
            walkInCustomerPhone: patient ? '' : customerPhone,
            invoiceCategory: 'PHARMACY_WALK_IN',
            subtotalAmount,
            discountAmount: 0,
            totalAmount: subtotalAmount,
            paidAmount: subtotalAmount,
            refundedAmount: 0,
            balanceAmount: 0,
            status: 'PAID',
            paidAt: now,
            notes: payload.notes || 'Walk-in Pharmacy POS Sale',
            createdBy: actor._id,
          },
        ],
        { session }
      );

      await InvoiceItem.insertMany(
        lineDetails.map((d) => ({
          invoiceId: invoice._id,
          itemType: 'MEDICINE',
          referenceModel: 'Medicine',
          referenceId: d.medicine._id,
          descriptionEn: `${d.medicine.medicineName || d.medicine.genericName} ${d.medicine.strength || ''}`.trim(),
          quantity: d.quantity,
          unitPrice: d.unitPrice,
          lineTotal: d.lineTotal,
        })),
        { session }
      );

      const [payment] = await Payment.create(
        [
          {
            paymentNumber,
            invoiceId: invoice._id,
            visitId: null,
            patientId: patient?._id || null,
            amount: subtotalAmount,
            paymentMethod: method,
            externalTransactionRef: payload.externalTransactionRef || '',
            status: 'COMPLETED',
            collectedBy: actor._id,
            collectedAt: now,
            idempotencyKey,
            notes: payload.notes || 'Walk-in Pharmacy POS Sale',
          },
        ],
        { session }
      );

      const snapshotData = {
        clinicNameEn: settings.clinicNameEn,
        clinicNameAm: settings.clinicNameAm,
        currency: settings.currency,
        receiptNumber,
        paymentNumber,
        invoiceNumber,
        invoiceCategory: 'PHARMACY_WALK_IN',
        patientCode: patient?.patientCode || 'WALK-IN',
        patientName: customerName,
        customerPhone,
        items: lineDetails.map((d) => ({
          descriptionEn: `${d.medicine.medicineName || d.medicine.genericName} ${d.medicine.strength || ''}`.trim(),
          descriptionAm: d.medicine.genericNameAm || '',
          quantity: d.quantity,
          unitPrice: d.unitPrice,
          lineTotal: d.lineTotal,
        })),
        subtotalAmount,
        discountAmount: 0,
        totalAmount: subtotalAmount,
        amountPaidNow: subtotalAmount,
        totalPaidToDate: subtotalAmount,
        balanceRemaining: 0,
        paymentMethod: method,
        externalTransactionRef: payload.externalTransactionRef || '',
        paymentDate: now.toISOString(),
        cashierName: actor.displayName || actor.username,
      };

      const [receipt] = await Receipt.create(
        [
          {
            receiptNumber,
            paymentId: payment._id,
            invoiceId: invoice._id,
            patientId: patient?._id || null,
            issuedBy: actor._id,
            issuedAt: now,
            snapshotData,
          },
        ],
        { session }
      );

      payment.receiptId = receipt._id;
      await payment.save({ session });

      // FEFO deduct verified, non-expired InventoryBatches
      const dispensedBatches = [];
      for (const d of lineDetails) {
        const med = d.medicine;
        const candidateBatches = await InventoryBatch.find({
          medicineId: med._id,
          status: 'ACTIVE',
          isVerified: { $ne: false },
          remainingQuantity: { $gt: 0 },
          expiryDate: { $gt: now },
        })
          .sort({ expiryDate: 1, receivedAt: 1 })
          .session(session);

        const totalAvail = candidateBatches.reduce((sum, b) => sum + b.remainingQuantity, 0);
        if (totalAvail < d.quantity) {
          throw new ApiError(
            409,
            'INSUFFICIENT_VERIFIED_STOCK',
            `Insufficient verified, non-expired stock for ${med.medicineName || med.genericName}. Needed: ${d.quantity}, Available: ${totalAvail}.`
          );
        }

        let remainingToTake = d.quantity;
        let allocSeq = 0;
        const allocGroupId = `WI:${invoice._id.toString()}:${med._id.toString()}`;
        for (const batch of candidateBatches) {
          if (remainingToTake <= 0) break;
          allocSeq += 1;
          const take = Math.min(batch.remainingQuantity, remainingToTake);
          const updatedBatch = await InventoryBatch.findOneAndUpdate(
            {
              _id: batch._id,
              remainingQuantity: { $gte: take },
              status: 'ACTIVE',
              isVerified: { $ne: false },
            },
            {
              $inc: { remainingQuantity: -take },
              ...(batch.remainingQuantity - take === 0 ? { $set: { status: 'DEPLETED' } } : {}),
            },
            { new: true, session }
          );
          if (!updatedBatch) {
            throw new ApiError(409, 'STOCK_CONCURRENCY_CONFLICT', 'Concurrent stock deduction detected. Please retry.');
          }

          const hasRecordedBatchCost =
            batch.unitCost !== null &&
            batch.unitCost !== undefined &&
            Number.isFinite(Number(batch.unitCost)) &&
            (Number(batch.unitCost) > 0 || Boolean(batch.purchaseId));

          await createLedgerEntry(
            {
              medicineId: med._id,
              batchId: batch._id,
              transactionType: 'DISPENSING',
              previousQuantity: batch.remainingQuantity,
              quantityChange: -take,
              newQuantity: updatedBatch.remainingQuantity,
              unitCostSnapshot: hasRecordedBatchCost ? roundMoney(batch.unitCost) : null,
              costDataStatus: hasRecordedBatchCost ? 'RECORDED' : 'MISSING',
              sellingPriceSnapshot: d.unitPrice,
              batchNumberSnapshot: batch.batchNumber || '',
              branch: (batch.branch || '').trim() || 'Main Clinic',
              allocationGroupId: allocGroupId,
              allocationSequence: allocSeq,
              referenceType: 'WalkInSale',
              referenceId: invoice._id.toString(),
              referenceNumber: invoiceNumber,
              responsibleUserId: actor._id,
              reason: `Walk-in POS sale ${invoiceNumber} (${customerName})`,
            },
            session
          );

          dispensedBatches.push({
            medicineId: med._id,
            medicineName: med.medicineName || med.genericName,
            batchNumber: batch.batchNumber,
            expiryDate: batch.expiryDate,
            quantity: take,
          });

          remainingToTake -= take;
        }
      }

      // If this POS checkout fulfills an Option A Manual Digital Prescription, link it atomically
      let linkedPrescriptionId = null;
      let linkedVisitId = null;
      let nextVisitStatusForEvent = null;
      if (payload.prescriptionId) {
        const linkedRx = await Prescription.findById(payload.prescriptionId).session(session);
        if (!linkedRx) {
          throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Linked prescription not found.');
        }
        if (linkedRx.isExternalPatientCopy || linkedRx.isPaperPrescription || linkedRx.prescriptionMethod === 'EXTERNAL_MANUAL') {
          throw new ApiError(409, 'EXTERNAL_RX_NOT_POS_ELIGIBLE', 'Paper / external prescriptions cannot be processed as a Pharmacy POS sale.');
        }
        if (linkedRx.linkedPosSaleInvoiceId || linkedRx.dispenseStatus === 'DISPENSED') {
          throw new ApiError(409, 'PRESCRIPTION_ALREADY_SOLD', 'This prescription has already been paid and dispensed via Pharmacy POS.');
        }
        linkedRx.invoiceId = invoice._id;
        linkedRx.linkedPosSaleInvoiceId = invoice._id;
        linkedRx.linkedPosSaleInvoiceNumber = invoiceNumber;
        linkedRx.linkedPosReceiptNumber = receiptNumber;
        linkedRx.paymentStatus = 'PAID';
        linkedRx.dispenseStatus = 'DISPENSED';
        linkedRx.workflowStatus = 'DISPENSED';
        linkedRx.dispensedBy = actor._id;
        linkedRx.dispensedAt = now;
        if (!Array.isArray(linkedRx.history)) linkedRx.history = [];
        linkedRx.history.push({
          action: 'POS_PAYMENT_COMPLETED',
          status: 'DISPENSED',
          actorId: actor._id,
          actorName: actor.displayName || actor.username || 'Reception POS',
          actorRole: actor.role || '',
          timestamp: now,
          note: `Paid ${subtotalAmount.toFixed(2)} ${settings.currency} via Pharmacy POS (${method}, Invoice ${invoiceNumber}, Receipt ${receiptNumber}). Stock deducted via FEFO.${payload.priceChangeAcknowledged ? ' Updated live price confirmed by Reception.' : ''}`,
          meta: {
            invoiceId: invoice._id.toString(),
            invoiceNumber,
            receiptNumber,
            paymentNumber,
            amount: subtotalAmount,
            paymentMethod: method,
            matchedItemSources: Array.isArray(payload.matchedItemSources) ? payload.matchedItemSources : [],
            priceChangeAcknowledged: Boolean(payload.priceChangeAcknowledged),
            dispensedBatches,
          },
        });
        await linkedRx.save({ session });
        linkedPrescriptionId = linkedRx._id.toString();
        linkedVisitId = linkedRx.visitId ? linkedRx.visitId.toString() : null;

        // Transition PatientVisit out of the active queue (no duplicate transitions, never auto-discharge!)
        if (linkedRx.visitId) {
          const visitDoc = await PatientVisit.findById(linkedRx.visitId).session(session);
          if (
            visitDoc &&
            ![
              VISIT_STATUSES.CANCELLED,
              VISIT_STATUSES.EXPIRED,
              VISIT_STATUSES.ADMITTED,
              VISIT_STATUSES.ADMISSION_PAYMENT_PENDING,
            ].includes(visitDoc.status)
          ) {
            const otherPendingClinicRx = await Prescription.countDocuments({
              visitId: linkedRx.visitId,
              _id: { $ne: linkedRx._id },
              prescriptionStatus: { $ne: 'DRAFT' },
              prescriptionMethod: { $ne: 'EXTERNAL_MANUAL' },
              paymentStatus: { $ne: 'EXTERNAL_PHARMACY' },
              dispenseStatus: { $in: ['PENDING', 'PARTIALLY_DISPENSED'] },
            }).session(session);

            const targetStatus =
              otherPendingClinicRx === 0
                ? VISIT_STATUSES.COMPLETED
                : VISIT_STATUSES.DISPENSING;
            nextVisitStatusForEvent = targetStatus;

            const statusChanged = visitDoc.status !== targetStatus;
            if (statusChanged || visitDoc.queueStatus !== QUEUE_STATUSES.COMPLETED) {
              visitDoc.status = targetStatus;
              visitDoc.queueStatus = QUEUE_STATUSES.COMPLETED;
              if (targetStatus === VISIT_STATUSES.COMPLETED && !visitDoc.completedAt) {
                visitDoc.completedAt = now;
              }
              if (statusChanged) {
                visitDoc.statusHistory.push({
                  status: targetStatus,
                  changedBy: actor._id,
                  changedAt: now,
                  note:
                    targetStatus === VISIT_STATUSES.COMPLETED
                      ? `Option A prescription paid & dispensed via Pharmacy POS (${invoiceNumber}) — moved out of active queue.`
                      : `Option A prescription paid & dispensed via Pharmacy POS (${invoiceNumber}); additional clinic prescription(s) still pending dispensing.`,
                });
              }
              await visitDoc.save({ session });
            }
          }
        }

        // Acknowledge & close Reception Overview request card atomically
        await PatientTransferEvent.updateMany(
          {
            toRole: ROLES.RECEPTIONIST,
            $or: [
              { entityType: 'Prescription', entityId: linkedRx._id.toString() },
              { 'metadata.prescriptionId': linkedRx._id.toString() },
              { entityType: 'Invoice', entityId: invoice._id.toString() },
              { 'metadata.invoiceId': invoice._id.toString() },
            ],
          },
          {
            $set: {
              isNewArrival: false,
              workflowStatus: 'PAID',
              acknowledgedAt: now,
              acknowledgedBy: actor._id,
              'metadata.requiresPayment': false,
              'metadata.paidAt': now.toISOString(),
              'metadata.invoiceId': invoice._id.toString(),
            },
          },
          { session }
        );

        await Notification.updateMany(
          {
            recipientRole: ROLES.RECEPTIONIST,
            isRead: false,
            $or: [
              { entityType: 'Prescription', entityId: linkedRx._id.toString() },
              { 'metadata.prescriptionId': linkedRx._id.toString() },
            ],
          },
          { $set: { isRead: true, readAt: now } },
          { session }
        );
      }

      await recordAuditLog({
        actor,
        action: 'WALK_IN_PHARMACY_SALE_COMPLETED',
        entityType: 'Invoice',
        entityId: invoice._id,
        metadata: {
          invoiceNumber,
          paymentNumber,
          receiptNumber,
          prescriptionId: payload.prescriptionId || null,
          customerType: invoice.customerType,
          customerName,
          totalAmount: subtotalAmount,
          dispensedBatches,
        },
        reqMeta,
      });

      output = {
        invoice: invoice.toObject(),
        payment: payment.toObject(),
        receipt: receipt.toObject(),
        dispensedBatches,
        linkedPrescriptionId,
        linkedVisitId,
        nextVisitStatus: nextVisitStatusForEvent,
        idempotentReplay: false,
      };
    });
  } finally {
    await session.endSession();
  }

  emitEvent('stock:updated', { action: 'WALK_IN_SALE', invoiceId: output.invoice._id.toString() });
  emitEvent('payment:confirmed', {
    invoiceId: output.invoice._id.toString(),
    visitId: output.linkedVisitId || null,
    prescriptionId: output.linkedPrescriptionId || null,
    status: 'PAID',
    category: 'PHARMACY_WALK_IN',
  });
  if (output.linkedPrescriptionId) {
    emitEvent('pharmacy:prescription_paid', {
      prescriptionId: output.linkedPrescriptionId,
      visitId: output.linkedVisitId,
      invoiceId: output.invoice._id.toString(),
      paymentMethod: method,
    });
    emitEvent('pharmacy:prescription_dispensed', {
      prescriptionId: output.linkedPrescriptionId,
      visitId: output.linkedVisitId,
      invoiceId: output.invoice._id.toString(),
      dispenseStatus: 'DISPENSED',
    });
    emitEvent('queue:updated', {
      action: 'PHARMACY_POS_PAYMENT_CONFIRMED',
      visitId: output.linkedVisitId,
      prescriptionId: output.linkedPrescriptionId,
      invoiceId: output.invoice._id.toString(),
      visitStatus: output.nextVisitStatus,
    });
    emitEvent('transfer:acknowledged', {
      visitId: output.linkedVisitId,
      toRole: ROLES.RECEPTIONIST,
      toDepartment: 'RECEPTION',
    });
  }

  return output;
};

export const listWalkInPharmacySales = async ({ q, startDate, endDate, page = 1, limit = 25 } = {}) => {
  const filter = { invoiceCategory: 'PHARMACY_WALK_IN' };
  const range = buildDateRangeFilter(startDate, endDate);
  if (range) filter.createdAt = range;

  if (q && q.trim()) {
    const regex = new RegExp(escapeRegex(q.trim()), 'i');
    const matchingPts = await Patient.find({
      $or: [{ patientCode: regex }, { fullName: regex }, { phone: regex }],
    })
      .select('_id')
      .lean();
    filter.$or = [
      { invoiceNumber: regex },
      { walkInCustomerName: regex },
      { walkInCustomerPhone: regex },
      { patientId: { $in: matchingPts.map((p) => p._id) } },
    ];
  }

  const skip = (page - 1) * limit;
  const [invoices, total] = await Promise.all([
    Invoice.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('patientId', 'patientCode fullName phone')
      .populate('createdBy', 'username displayName')
      .lean(),
    Invoice.countDocuments(filter),
  ]);

  const invIds = invoices.map((i) => i._id);
  const [items, payments, receipts] = invIds.length
    ? await Promise.all([
        InvoiceItem.find({ invoiceId: { $in: invIds } }).lean(),
        Payment.find({ invoiceId: { $in: invIds } }).lean(),
        Receipt.find({ invoiceId: { $in: invIds } }).lean(),
      ])
    : [[], [], []];

  const sales = invoices.map((inv) => {
    const idStr = inv._id.toString();
    return {
      ...inv,
      items: items.filter((it) => it.invoiceId.toString() === idStr),
      payment: payments.find((p) => p.invoiceId.toString() === idStr) || null,
      receipt: receipts.find((r) => r.invoiceId.toString() === idStr) || null,
    };
  });

  return {
    sales,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};
