import Medicine from '../models/Medicine.js';
import InventoryBatch from '../models/InventoryBatch.js';
import { getOrCreateGlobalSettings } from '../models/Setting.js';

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const classifyStockStatus = (availableQuantity, reorderLevel = 20) => {
  if (availableQuantity <= 0) return 'OUT_OF_STOCK';
  const criticalLimit = Math.max(1, Math.floor((reorderLevel || 20) * 0.25));
  if (availableQuantity <= criticalLimit) return 'CRITICAL_STOCK';
  if (availableQuantity <= reorderLevel) return 'LOW_STOCK';
  return 'IN_STOCK';
};

export const getReceptionStockOverview = async ({
  q,
  category,
  availability = 'ALL',
  warningOnly = 'false',
  page = 1,
  limit = 50,
}) => {
  const settings = await getOrCreateGlobalSettings();
  const filter = { isActive: true };

  if (q) {
    const regex = new RegExp(escapeRegex(q.trim()), 'i');
    filter.$or = [
      { medicineName: regex },
      { genericName: regex },
      { brandName: regex },
      { sku: regex },
      { strength: regex },
      { category: regex },
      { manufacturer: regex },
    ];
  }
  if (category && category !== 'ALL') {
    filter.category = category;
  }

  const [allMedicines, categories] = await Promise.all([
    Medicine.find(filter).sort({ genericName: 1 }).lean(),
    Medicine.distinct('category', { isActive: true }),
  ]);

  const now = new Date();
  const nearExpiryThreshold = new Date(
    now.getTime() + settings.expiryAlertDays * 24 * 60 * 60 * 1000
  );

  const medIds = allMedicines.map((m) => m._id);
  const batches = medIds.length
    ? await InventoryBatch.find({
        medicineId: { $in: medIds },
        status: { $in: ['ACTIVE', 'UNVERIFIED', 'EXPIRED'] },
        remainingQuantity: { $gt: 0 },
      }).lean()
    : [];

  const batchMap = new Map();
  for (const b of batches) {
    const key = b.medicineId.toString();
    if (!batchMap.has(key)) batchMap.set(key, []);
    batchMap.get(key).push(b);
  }

  let items = allMedicines.map((med) => {
    const medBatches = batchMap.get(med._id.toString()) || [];
    let availableQuantity = 0;
    let unverifiedQuantity = 0;
    let expiredQuantity = 0;
    let nearExpiryQuantity = 0;
    let hasNearExpiry = false;
    let earliestExpiry = null;
    const activeBatchesSummary = [];
    const unverifiedBatchesSummary = [];

    for (const b of medBatches) {
      if (b.status === 'UNVERIFIED' || b.isVerified === false || !b.expiryDate) {
        unverifiedQuantity += b.remainingQuantity;
        unverifiedBatchesSummary.push({
          _id: b._id,
          batchNumber: b.batchNumber,
          remainingQuantity: b.remainingQuantity,
          manufactureDate: b.manufactureDate || null,
          expiryDate: b.expiryDate || null,
        });
        continue;
      }
      const exp = new Date(b.expiryDate);
      if (b.status === 'EXPIRED' || exp <= now) {
        expiredQuantity += b.remainingQuantity;
      } else {
        availableQuantity += b.remainingQuantity;
        if (exp <= nearExpiryThreshold) {
          hasNearExpiry = true;
          nearExpiryQuantity += b.remainingQuantity;
        }
        if (!earliestExpiry || exp < earliestExpiry) earliestExpiry = exp;
        activeBatchesSummary.push({
          _id: b._id,
          batchNumber: b.batchNumber,
          remainingQuantity: b.remainingQuantity,
          manufactureDate: b.manufactureDate || null,
          expiryDate: b.expiryDate,
        });
      }
    }
    activeBatchesSummary.sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate));

    const totalQuantity = availableQuantity + unverifiedQuantity;
    const baseStatus = classifyStockStatus(availableQuantity, med.reorderLevel);
    const stockStatus =
      availableQuantity === 0 && unverifiedQuantity > 0 ? 'UNVERIFIED_SAMPLE' : baseStatus;
    const warnings = [];
    if (unverifiedQuantity > 0) warnings.push('UNVERIFIED_BATCH');
    if (baseStatus === 'OUT_OF_STOCK') warnings.push('OUT_OF_STOCK');
    else if (baseStatus === 'CRITICAL_STOCK') warnings.push('CRITICAL_STOCK');
    else if (baseStatus === 'LOW_STOCK') warnings.push('LOW_STOCK');
    if (hasNearExpiry) warnings.push('NEAR_EXPIRY');
    if (expiredQuantity > 0) warnings.push('EXPIRED_BATCH_PRESENT');

    // Never expose internal purchasePrice on read-only OPD / Reception view
    const { purchasePrice: _omitPurchasePrice, ...safeMed } = med;
    const resolvedName =
      (med.medicineName && med.medicineName.trim()) ||
      `${med.genericName || ''} ${med.strength || ''}`.trim();

    return {
      ...safeMed,
      medicineName: resolvedName,
      sellingPrice: Number(med.sellingPrice || 0),
      availableQuantity,
      unverifiedQuantity,
      totalQuantity,
      expiredQuantity,
      nearExpiryQuantity,
      hasNearExpiry,
      earliestExpiry,
      primaryManufactureDate:
        activeBatchesSummary[0]?.manufactureDate ||
        unverifiedBatchesSummary[0]?.manufactureDate ||
        null,
      displayExpiryDate:
        earliestExpiry || unverifiedBatchesSummary[0]?.expiryDate || null,
      earliestBatchNumber:
        activeBatchesSummary[0]?.batchNumber ||
        unverifiedBatchesSummary[0]?.batchNumber ||
        '',
      activeBatchesSummary,
      unverifiedBatchesSummary,
      stockStatus,
      warnings,
      currency: settings.currency,
      expiryAlertDays: settings.expiryAlertDays,
    };
  });

  if (warningOnly === 'true') {
    items = items.filter((item) => item.warnings.length > 0);
  }

  if (availability && availability !== 'ALL') {
    if (availability === 'NEAR_EXPIRY') {
      items = items.filter((it) => it.hasNearExpiry);
    } else if (availability === 'EXPIRED') {
      items = items.filter((it) => it.expiredQuantity > 0);
    } else if (availability === 'UNVERIFIED' || availability === 'UNVERIFIED_SAMPLE') {
      items = items.filter((it) => it.unverifiedQuantity > 0);
    } else if (availability === 'AVAILABLE') {
      items = items.filter((it) => it.availableQuantity > 0);
    } else {
      items = items.filter((it) => it.stockStatus === availability);
    }
  }

  const total = items.length;
  const skip = (page - 1) * limit;
  const paginated = items.slice(skip, skip + limit);

  return {
    items: paginated,
    categories: categories.filter(Boolean).sort(),
    expiryAlertDays: settings.expiryAlertDays,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};
