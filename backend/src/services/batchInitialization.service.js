import Medicine from '../models/Medicine.js';
import InventoryBatch from '../models/InventoryBatch.js';
import { getIO } from '../config/socket.js';
import { recordAuditLog } from './audit.service.js';

export const DEFAULT_BATCH_MANUFACTURE_DATE = new Date('2026-01-01T12:00:00.000Z');
export const DEFAULT_BATCH_EXPIRY_DATE = new Date('2028-01-01T12:00:00.000Z');

const toUtcIsoDay = (value) => {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
};

export const initializeMedicineBatches = async ({ actor = null, reqMeta = {} } = {}) => {
  const defaultMfgDay = toUtcIsoDay(DEFAULT_BATCH_MANUFACTURE_DATE);
  const defaultExpDay = toUtcIsoDay(DEFAULT_BATCH_EXPIRY_DATE);

  const [medicines, batches] = await Promise.all([
    Medicine.find().sort({ sku: 1, medicineName: 1 }).lean(),
    InventoryBatch.find().sort({ createdAt: 1 }),
  ]);

  const batchesByMedicine = new Map();
  for (const batch of batches) {
    const key = String(batch.medicineId);
    if (!batchesByMedicine.has(key)) batchesByMedicine.set(key, []);
    batchesByMedicine.get(key).push(batch);
  }

  let updatedBatchesCount = 0;
  let preservedDefaultsCount = 0;
  const createdZeroStockReviewBatches = [];
  const flaggedExistingDifferentDates = [];
  const updatedSamples = [];

  for (const med of medicines) {
    const medKey = String(med._id);
    const medName = med.medicineName || med.genericName || med.sku;
    const medBatches = batchesByMedicine.get(medKey) || [];

    if (medBatches.length === 0) {
      const safeSku = String(med.sku || medKey.slice(-6))
        .trim()
        .toUpperCase();
      const batchNumber = `INIT-${safeSku}-01`;
      const created = await InventoryBatch.create({
        medicineId: med._id,
        batchNumber,
        manufactureDate: new Date(DEFAULT_BATCH_MANUFACTURE_DATE),
        expiryDate: new Date(DEFAULT_BATCH_EXPIRY_DATE),
        initialQuantity: 1,
        remainingQuantity: 0,
        unitCost: Number(med.purchasePrice || 0),
        sellingPrice: Number(med.sellingPrice || 0),
        isVerified: false,
        status: 'UNVERIFIED',
      });
      createdZeroStockReviewBatches.push({
        medicineId: medKey,
        sku: med.sku,
        medicineName: medName,
        batchId: String(created._id),
        batchNumber,
        remainingQuantity: 0,
        manufactureDate: defaultMfgDay,
        expiryDate: defaultExpDay,
        note: 'No prior batch found; created 0-stock UNVERIFIED review batch with default dates',
      });
      continue;
    }

    for (const batch of medBatches) {
      const mfgDay = toUtcIsoDay(batch.manufactureDate);
      const expDay = toUtcIsoDay(batch.expiryDate);

      if (!mfgDay || !expDay) {
        if (!mfgDay) {
          batch.manufactureDate = new Date(DEFAULT_BATCH_MANUFACTURE_DATE);
        }
        if (!expDay) {
          batch.expiryDate = new Date(DEFAULT_BATCH_EXPIRY_DATE);
        }
        await batch.save();
        updatedBatchesCount += 1;
        if (updatedSamples.length < 15) {
          updatedSamples.push({
            medicineId: medKey,
            sku: med.sku,
            medicineName: medName,
            batchId: String(batch._id),
            batchNumber: batch.batchNumber,
            manufactureDate: toUtcIsoDay(batch.manufactureDate),
            expiryDate: toUtcIsoDay(batch.expiryDate),
            remainingQuantity: batch.remainingQuantity,
            isVerified: Boolean(batch.isVerified),
            status: batch.status,
          });
        }
        continue;
      }

      if (mfgDay === defaultMfgDay && expDay === defaultExpDay) {
        preservedDefaultsCount += 1;
      } else {
        flaggedExistingDifferentDates.push({
          medicineId: medKey,
          sku: med.sku,
          medicineName: medName,
          strength: med.strength || '',
          batchId: String(batch._id),
          batchNumber: batch.batchNumber,
          remainingQuantity: batch.remainingQuantity,
          isVerified: Boolean(batch.isVerified),
          status: batch.status,
          manufactureDate: mfgDay,
          expiryDate: expDay,
          reason: batch.isVerified
            ? 'Verified batch with existing supplier dates preserved untouched'
            : 'Batch with existing custom dates preserved untouched',
        });
      }
    }
  }

  if (actor && (updatedBatchesCount > 0 || createdZeroStockReviewBatches.length > 0)) {
    await recordAuditLog({
      actor,
      action: 'BATCH_DEFAULTS_INITIALIZED',
      entityType: 'InventoryBatch',
      metadata: {
        totalMedicinesProcessed: medicines.length,
        updatedBatchesCount,
        createdZeroStockCount: createdZeroStockReviewBatches.length,
        preservedDefaultsCount,
        flaggedDifferentDatesCount: flaggedExistingDifferentDates.length,
        defaultManufactureDate: defaultMfgDay,
        defaultExpiryDate: defaultExpDay,
      },
      reqMeta,
    });
  }

  if (updatedBatchesCount > 0 || createdZeroStockReviewBatches.length > 0) {
    const io = getIO();
    if (io) {
      io.emit('stock:updated', {
        action: 'BATCH_DEFAULTS_INITIALIZED',
        updatedBatchesCount,
        createdZeroStockCount: createdZeroStockReviewBatches.length,
      });
    }
  }

  return {
    defaultManufactureDate: defaultMfgDay,
    defaultExpiryDate: defaultExpDay,
    totalMedicinesProcessed: medicines.length,
    updatedBatchesCount,
    createdZeroStockCount: createdZeroStockReviewBatches.length,
    preservedDefaultsCount,
    flaggedExistingDifferentDatesCount: flaggedExistingDifferentDates.length,
    createdZeroStockReviewBatches,
    flaggedExistingDifferentDates,
    updatedSamples,
  };
};
