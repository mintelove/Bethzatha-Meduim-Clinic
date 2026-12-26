import InventoryBatch from '../models/InventoryBatch.js';
import { getOrCreateGlobalSettings } from '../models/Setting.js';
import { recordAuditLog } from './audit.service.js';
import { getIO } from '../config/socket.js';

export const CLINIC_TIMEZONE = 'Africa/Addis_Ababa';

export const EXPIRY_DEFAULTS = Object.freeze({
  enabled: true,
  leadTime: 2,
  unit: 'MONTHS',
  equivalentDays: 60,
});

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

/**
 * Formats any Date as YYYY-MM-DD in the clinic timezone (default: Africa/Addis_Ababa).
 */
export const getLocalYmdInTz = (date = new Date(), timeZone = CLINIC_TIMEZONE) => {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(date));
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
  } catch {
    return new Date(date).toISOString().slice(0, 10);
  }
};

/**
 * Converts a YYYY-MM-DD string to UTC midnight milliseconds for exact integer day diffs.
 */
export const ymdToUtcMs = (ymd) => {
  const [y, m, d] = String(ymd).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/**
 * Adds DAYS, WEEKS, or exact calendar MONTHS (clamping end-of-month safely) to a YYYY-MM-DD date.
 */
export const addLeadTimeToYmd = (baseYmd, leadTime, unit = 'MONTHS') => {
  const [y, m, d] = String(baseYmd).split('-').map(Number);
  const amount = Math.max(0, Math.floor(Number(leadTime) || 0));
  const normalizedUnit = String(unit || 'MONTHS').toUpperCase();

  if (normalizedUnit === 'DAYS') {
    const dt = new Date(Date.UTC(y, m - 1, d + amount));
    return dt.toISOString().slice(0, 10);
  }
  if (normalizedUnit === 'WEEKS') {
    const dt = new Date(Date.UTC(y, m - 1, d + amount * 7));
    return dt.toISOString().slice(0, 10);
  }

  // Exact calendar months with safe end-of-month clamping (e.g., Jan 31 + 1m -> Feb 28/29)
  const targetMonthIndex = m - 1 + amount;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, daysInTargetMonth);
  return new Date(Date.UTC(targetYear, targetMonth, clampedDay)).toISOString().slice(0, 10);
};

export const computeEquivalentDays = (leadTime, unit = 'MONTHS') => {
  const n = Math.max(1, Math.floor(Number(leadTime) || 1));
  const u = String(unit || 'MONTHS').toUpperCase();
  if (u === 'DAYS') return n;
  if (u === 'WEEKS') return n * 7;
  return n * 30;
};

export const normalizeExpirySettings = (settingsDoc, now = new Date()) => {
  const tz = settingsDoc?.timezone || CLINIC_TIMEZONE;
  const enabled = settingsDoc?.expiryAlertsEnabled !== false;
  const unit = ['DAYS', 'WEEKS', 'MONTHS'].includes(String(settingsDoc?.expiryAlertUnit || '').toUpperCase())
    ? String(settingsDoc.expiryAlertUnit).toUpperCase()
    : EXPIRY_DEFAULTS.unit;
  const rawLead = Number(settingsDoc?.expiryAlertLeadTime);
  const leadTime = Number.isFinite(rawLead) && rawLead >= 1 ? Math.floor(rawLead) : EXPIRY_DEFAULTS.leadTime;
  const todayYmd = getLocalYmdInTz(now, tz);
  const thresholdYmd = addLeadTimeToYmd(todayYmd, leadTime, unit);
  const equivalentDays = Math.max(1, Math.round((ymdToUtcMs(thresholdYmd) - ymdToUtcMs(todayYmd)) / 86400000));

  return {
    enabled,
    leadTime,
    unit,
    equivalentDays,
    expiryAlertDays: Number(settingsDoc?.expiryAlertDays || equivalentDays),
    timezone: tz,
    todayYmd,
    thresholdYmd,
    updatedAt: settingsDoc?.expiryAlertUpdatedAt || null,
    updatedBy: settingsDoc?.expiryAlertUpdatedBy || null,
  };
};

/**
 * Classifies an individual batch's expiry status using Africa/Addis_Ababa calendar days.
 * - EXPIRED: daysRemaining < 0 (always alerted while remainingQuantity > 0)
 * - CRITICAL: 0..7 days remaining (within threshold & alerts enabled)
 * - URGENT: 8..30 days remaining (within threshold & alerts enabled)
 * - EXPIRING_SOON: >30 days remaining & expiryYmd <= thresholdYmd (alerts enabled)
 * - SAFE: expiryYmd > thresholdYmd (or upcoming alerts disabled & not expired)
 */
export const classifyBatchExpiryStatus = ({
  expiryYmd,
  todayYmd,
  thresholdYmd,
  alertsEnabled,
}) => {
  const daysRemaining = Math.round((ymdToUtcMs(expiryYmd) - ymdToUtcMs(todayYmd)) / 86400000);

  if (daysRemaining < 0) {
    return { expiryStatus: 'EXPIRED', daysRemaining, isAlert: true };
  }
  if (!alertsEnabled || expiryYmd > thresholdYmd) {
    return { expiryStatus: 'SAFE', daysRemaining, isAlert: false };
  }
  if (daysRemaining <= 7) {
    return { expiryStatus: 'CRITICAL', daysRemaining, isAlert: true };
  }
  if (daysRemaining <= 30) {
    return { expiryStatus: 'URGENT', daysRemaining, isAlert: true };
  }
  return { expiryStatus: 'EXPIRING_SOON', daysRemaining, isAlert: true };
};

export const getExpiryNotificationSettings = async () => {
  const doc = await getOrCreateGlobalSettings();
  await doc.populate([{ path: 'expiryAlertUpdatedBy', select: 'username displayName' }]);
  return normalizeExpirySettings(doc);
};

export const updateExpiryNotificationSettings = async (
  { enabled, leadTime, unit },
  actor,
  reqMeta = {}
) => {
  const settings = await getOrCreateGlobalSettings();
  const before = normalizeExpirySettings(settings);

  if (typeof enabled === 'boolean') settings.expiryAlertsEnabled = enabled;
  if (leadTime !== undefined) settings.expiryAlertLeadTime = Math.floor(Number(leadTime));
  if (unit !== undefined) settings.expiryAlertUnit = String(unit).toUpperCase();

  // Keep legacy expiryAlertDays field synchronized for existing /stock consumers
  const eqDays = computeEquivalentDays(settings.expiryAlertLeadTime, settings.expiryAlertUnit);
  settings.expiryAlertDays = eqDays;
  settings.expiryAlertUpdatedAt = new Date();
  settings.expiryAlertUpdatedBy = actor?._id || null;
  settings.updatedBy = actor?._id || null;
  await settings.save();

  const after = normalizeExpirySettings(settings);

  await recordAuditLog({
    actor,
    action: 'EXPIRY_SETTINGS_UPDATED',
    entityType: 'Setting',
    entityId: settings._id,
    status: 'SUCCESS',
    metadata: { before, after },
    reqMeta,
  });

  const io = getIO();
  if (io) {
    io.emit('stock:updated', {
      action: 'EXPIRY_SETTINGS_UPDATED',
      expiryAlertsEnabled: after.enabled,
      expiryAlertLeadTime: after.leadTime,
      expiryAlertUnit: after.unit,
      expiryAlertDays: after.expiryAlertDays,
    });
  }

  await settings.populate([{ path: 'expiryAlertUpdatedBy', select: 'username displayName' }]);
  return normalizeExpirySettings(settings);
};

export const resetExpiryNotificationSettings = async (actor, reqMeta = {}) =>
  updateExpiryNotificationSettings(
    {
      enabled: EXPIRY_DEFAULTS.enabled,
      leadTime: EXPIRY_DEFAULTS.leadTime,
      unit: EXPIRY_DEFAULTS.unit,
    },
    actor,
    reqMeta
  );

/**
 * Computes live per-batch expiry alerts strictly for Admin.
 * Never invents missing expiry dates and never mutates any stock record or price.
 */
export const getAdminExpiryAlerts = async (query = {}) => {
  const {
    status = 'ALL_ALERTS',
    category = 'ALL',
    branch = 'ALL',
    q = '',
    sortBy = 'expiryDate',
    sortDir = 'asc',
    page = 1,
    limit = 20,
    includeSafe = false,
    now = new Date(),
  } = query;

  const settingsDoc = await getOrCreateGlobalSettings();
  const cfg = normalizeExpirySettings(settingsDoc, now);
  const currency = settingsDoc.currency || 'ETB';

  // Fetch only in-stock, verified batches with an actual expiryDate.
  // Never invent expiry dates and never include depleted/quarantined/zero-qty batches.
  const batches = await InventoryBatch.find({
    remainingQuantity: { $gt: 0 },
    isVerified: { $ne: false },
    status: { $in: ['ACTIVE', 'EXPIRED'] },
    expiryDate: { $ne: null },
  })
    .select('medicineId batchNumber manufactureDate expiryDate initialQuantity remainingQuantity unitCost sellingPrice supplierId branch status isVerified receivedAt createdAt')
    .populate('medicineId', 'sku medicineName genericName category unit purchasePrice sellingPrice strength dosageForm isActive')
    .populate('supplierId', 'name supplierCode phone contactPerson address')
    .lean();

  const evaluated = [];
  const categorySet = new Set();
  const branchSet = new Set();

  const summary = {
    expiredBatchesCount: 0,
    criticalBatchesCount: 0,
    urgentBatchesCount: 0,
    expiringSoonBatchesCount: 0,
    safeBatchesCount: 0,
    totalAlertBatchesCount: 0,
    totalQuantityAtRisk: 0,
    totalPurchaseValueAtRisk: 0,
    currency,
  };

  for (const b of batches) {
    if (!b.expiryDate) continue;
    const expDate = new Date(b.expiryDate);
    if (Number.isNaN(expDate.getTime())) continue;

    const expiryYmd = getLocalYmdInTz(expDate, cfg.timezone);
    const { expiryStatus, daysRemaining, isAlert } = classifyBatchExpiryStatus({
      expiryYmd,
      todayYmd: cfg.todayYmd,
      thresholdYmd: cfg.thresholdYmd,
      alertsEnabled: cfg.enabled,
    });

    const med = b.medicineId || {};
    const qty = Number(b.remainingQuantity || 0);
    // Strict purchase-price logic for stock value at risk (never sellingPrice)
    const purchasePrice =
      b.unitCost !== null && b.unitCost !== undefined && Number.isFinite(Number(b.unitCost))
        ? Number(b.unitCost)
        : Number(med.purchasePrice || 0);
    const purchaseValueAtRisk = roundMoney(qty * purchasePrice);
    const resolvedCategory = med.category || 'General';
    const resolvedBranch = (b.branch && b.branch.trim()) || 'Main Clinic Store';
    const resolvedName =
      (med.medicineName && med.medicineName.trim()) ||
      `${med.genericName || 'Medicine'}${med.strength ? ` ${med.strength}` : ''}`.trim();

    if (expiryStatus === 'EXPIRED') summary.expiredBatchesCount += 1;
    else if (expiryStatus === 'CRITICAL') summary.criticalBatchesCount += 1;
    else if (expiryStatus === 'URGENT') summary.urgentBatchesCount += 1;
    else if (expiryStatus === 'EXPIRING_SOON') summary.expiringSoonBatchesCount += 1;
    else summary.safeBatchesCount += 1;

    if (isAlert) {
      summary.totalAlertBatchesCount += 1;
      summary.totalQuantityAtRisk += qty;
      summary.totalPurchaseValueAtRisk = roundMoney(
        summary.totalPurchaseValueAtRisk + purchaseValueAtRisk
      );
    }

    categorySet.add(resolvedCategory);
    branchSet.add(resolvedBranch);

    evaluated.push({
      _id: b._id,
      batchId: b._id,
      medicineId: med._id || b.medicineId,
      sku: med.sku || '',
      medicineName: resolvedName,
      genericName: med.genericName || resolvedName,
      strength: med.strength || '',
      dosageForm: med.dosageForm || '',
      category: resolvedCategory,
      batchNumber: b.batchNumber,
      manufactureDate: b.manufactureDate || null,
      expiryDate: b.expiryDate,
      expiryYmd,
      daysRemaining,
      availableQuantity: qty,
      initialQuantity: Number(b.initialQuantity || qty),
      remainingQuantity: qty,
      unit: med.unit || 'UNIT',
      purchasePrice: roundMoney(purchasePrice),
      sellingPrice: roundMoney(b.sellingPrice ?? med.sellingPrice ?? 0),
      purchaseValueAtRisk,
      supplierName: b.supplierId?.name || '',
      supplierCode: b.supplierId?.supplierCode || '',
      supplierPhone: b.supplierId?.phone || '',
      branch: resolvedBranch,
      receivedAt: b.receivedAt || b.createdAt || null,
      createdAt: b.createdAt || null,
      batchStatus: b.status,
      expiryStatus,
      isAlert,
    });
  }

  // Filter visibility
  const upperStatus = String(status || 'ALL_ALERTS').toUpperCase();
  const shouldIncludeSafe = Boolean(includeSafe) || upperStatus === 'SAFE' || upperStatus === 'ALL';

  let filtered = evaluated.filter((item) => {
    if (!shouldIncludeSafe && !item.isAlert) return false;
    if (upperStatus !== 'ALL_ALERTS' && upperStatus !== 'ALL' && item.expiryStatus !== upperStatus) {
      return false;
    }
    if (category && category !== 'ALL' && item.category !== category) return false;
    if (branch && branch !== 'ALL' && item.branch !== branch) return false;
    if (q && String(q).trim()) {
      const needle = String(q).trim().toLowerCase();
      const hay = `${item.medicineName} ${item.genericName} ${item.sku} ${item.batchNumber} ${item.category} ${item.supplierName}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  // Sort
  const dir = String(sortDir || 'asc').toLowerCase() === 'desc' ? -1 : 1;
  filtered.sort((a, b) => {
    if (sortBy === 'availableQuantity' || sortBy === 'qty') {
      return (a.availableQuantity - b.availableQuantity) * dir;
    }
    if (sortBy === 'purchaseValueAtRisk' || sortBy === 'value') {
      return (a.purchaseValueAtRisk - b.purchaseValueAtRisk) * dir;
    }
    if (sortBy === 'medicineName') {
      return a.medicineName.localeCompare(b.medicineName) * dir;
    }
    // Default: expiryDate / daysRemaining ascending (expired & soonest first)
    return (a.daysRemaining - b.daysRemaining) * dir;
  });

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const total = filtered.length;
  const skip = (safePage - 1) * safeLimit;
  const items = filtered.slice(skip, skip + safeLimit);

  return {
    settings: cfg,
    hasActiveAlerts: summary.totalAlertBatchesCount > 0,
    summary,
    items,
    filters: {
      categories: Array.from(categorySet).sort(),
      branches: Array.from(branchSet).sort(),
    },
    meta: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
};
