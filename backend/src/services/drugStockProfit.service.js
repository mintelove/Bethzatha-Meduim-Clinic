import mongoose from 'mongoose';
import StockTransaction from '../models/StockTransaction.js';
import InventoryBatch from '../models/InventoryBatch.js';
import Medicine from '../models/Medicine.js';
import MedicineCategory from '../models/MedicineCategory.js';
import Purchase from '../models/Purchase.js';
import Prescription from '../models/Prescription.js';
import Invoice from '../models/Invoice.js';
import Payment from '../models/Payment.js';
import Refund from '../models/Refund.js';
import { getOrCreateGlobalSettings } from '../models/Setting.js';
import { resolveDateWindow, getLocalYmd } from './admin.service.js';
import { buildDateIntervalsMongoClause } from '../utils/dateFilter.js';
import { recordAuditLog } from './audit.service.js';

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

const normalizeBranch = (raw) => {
  const s = String(raw || '').trim();
  return s || 'Main Clinic';
};

/**
 * Determines whether a StockTransaction has a valid, immutable historical purchase cost.
 * Never fabricates historical cost from current catalog prices.
 */
const resolveTransactionHistoricalCost = (tx, batchPurchaseCostIndex) => {
  // 1. Explicitly tagged MISSING
  if (tx.costDataStatus === 'MISSING') {
    return { hasCostData: false, unitPurchasePrice: null, costDataStatus: 'MISSING' };
  }

  // 2. Explicit numeric snapshot recorded on transaction
  if (tx.unitCostSnapshot !== null && tx.unitCostSnapshot !== undefined && Number.isFinite(Number(tx.unitCostSnapshot))) {
    const snap = roundMoney(tx.unitCostSnapshot);
    if (snap > 0) {
      return {
        hasCostData: true,
        unitPurchasePrice: snap,
        costDataStatus: tx.costDataStatus === 'BACKFILLED_FROM_BATCH' ? 'BACKFILLED_FROM_BATCH' : 'RECORDED',
      };
    }
    // snap === 0: only valid as recorded if explicitly recorded AND batch had a verified purchase at 0
    const batchIdStr = tx.batchId?._id ? tx.batchId._id.toString() : String(tx.batchId || '');
    const purchaseConfirmed = batchPurchaseCostIndex.has(batchIdStr);
    if (tx.costDataStatus === 'RECORDED' && (tx.batchId?.purchaseId || purchaseConfirmed)) {
      return {
        hasCostData: true,
        unitPurchasePrice: 0,
        costDataStatus: 'RECORDED',
      };
    }
    // Legacy record defaulted unitCostSnapshot to 0 without verified purchase cost -> treat as missing
    return { hasCostData: false, unitPurchasePrice: null, costDataStatus: 'MISSING' };
  }

  // 3. unitCostSnapshot is null/undefined -> Missing cost data (do NOT invent from current Medicine.purchasePrice)
  return { hasCostData: false, unitPurchasePrice: null, costDataStatus: 'MISSING' };
};

/**
 * Generates the Admin-Only "Profit Gain from Drug Stock" report.
 * Strictly uses historical batch-level purchase costs and actual selling prices
 * from DISPENSING StockTransactions (excluding unsold stock and PURCHASE stock-ins).
 */
export const getDrugStockProfitReport = async (query = {}) => {
  const settings = await getOrCreateGlobalSettings();
  const tz = query.timezone || settings.timezone || 'Africa/Addis_Ababa';
  const currency = settings.currency || 'ETB';

  const dateWindow = resolveDateWindow(
    {
      preset: query.preset || 'THIS_MONTH',
      datePreset: query.datePreset,
      date: query.date,
      singleDate: query.singleDate,
      startDate: query.startDate,
      endDate: query.endDate,
      dateRanges: query.dateRanges,
      timezone: tz,
    },
    tz
  );

  // Query ONLY DISPENSING transactions (never PURCHASE stock-ins or unsold inventory)
  const txFilter = { transactionType: 'DISPENSING' };
  const dateClause = buildDateIntervalsMongoClause(dateWindow, ['occurredAt']);
  if (dateClause) {
    Object.assign(txFilter, dateClause);
  }

  const [dispensingTxs, allCategories, batchBranches, txBranches, purchases] = await Promise.all([
    StockTransaction.find(txFilter)
      .sort({ occurredAt: -1, createdAt: -1 })
      .populate(
        'medicineId',
        'sku medicineName genericName brandName strength dosageForm category unit'
      )
      .populate('batchId', 'batchNumber unitCost sellingPrice expiryDate branch purchaseId isVerified status')
      .populate('responsibleUserId', 'username displayName')
      .lean(),
    MedicineCategory.find({ isActive: true }).select('nameEn').sort({ nameEn: 1 }).lean(),
    InventoryBatch.distinct('branch'),
    StockTransaction.distinct('branch', { transactionType: 'DISPENSING' }),
    Purchase.find({}).select('items.batchId items.purchaseCost').lean(),
  ]);

  // Index verifiable batch purchase costs for zero-cost verification
  const batchPurchaseCostIndex = new Map();
  for (const p of purchases) {
    for (const it of p.items || []) {
      if (it.batchId) {
        batchPurchaseCostIndex.set(it.batchId.toString(), roundMoney(it.purchaseCost));
      }
    }
  }

  // Deduplicate by StockTransaction._id to guarantee zero duplicate calculations
  const uniqueTxMap = new Map();
  for (const tx of dispensingTxs) {
    const idStr = tx._id.toString();
    if (!uniqueTxMap.has(idStr)) uniqueTxMap.set(idStr, tx);
  }
  const uniqueTxs = [...uniqueTxMap.values()];

  // Load linked prescriptions, invoices, completed payments, refunds, and return stock txs
  const rxIds = [
    ...new Set(
      uniqueTxs
        .filter((tx) => tx.referenceType === 'Prescription')
        .map((tx) => tx.referenceId)
        .filter((id) => id && /^[0-9a-fA-F]{24}$/.test(String(id)))
    ),
  ];
  const walkInInvIds = [
    ...new Set(
      uniqueTxs
        .filter((tx) => tx.referenceType === 'WalkInSale')
        .map((tx) => tx.referenceId)
        .filter((id) => id && /^[0-9a-fA-F]{24}$/.test(String(id)))
    ),
  ];

  const prescriptions = rxIds.length
    ? await Prescription.find({ _id: { $in: rxIds } })
        .select('prescriptionNumber visitId patientId invoiceId dispenseStatus paymentStatus sourceType')
        .populate('patientId', 'patientCode fullName')
        .lean()
    : [];
  const rxMap = new Map(prescriptions.map((r) => [r._id.toString(), r]));

  const invoiceIdStrings = [
    ...new Set([
      ...prescriptions.map((r) => r.invoiceId).filter(Boolean).map((id) => id.toString()),
      ...walkInInvIds.map(String),
    ]),
  ];
  const invoiceObjIds = invoiceIdStrings
    .filter((id) => /^[0-9a-fA-F]{24}$/.test(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  const [invoices, paymentAgg, refunds] = invoiceObjIds.length
    ? await Promise.all([
        Invoice.find({ _id: { $in: invoiceObjIds } })
          .populate('patientId', 'patientCode fullName')
          .lean(),
        Payment.aggregate([
          { $match: { invoiceId: { $in: invoiceObjIds } } },
          {
            $group: {
              _id: '$invoiceId',
              completedCount: {
                $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] },
              },
              reversedCount: {
                $sum: { $cond: [{ $eq: ['$status', 'REVERSED'] }, 1, 0] },
              },
            },
          },
        ]),
        Refund.find({ invoiceId: { $in: invoiceObjIds } })
          .select('invoiceId amount refundNumber reason processedAt')
          .lean(),
      ])
    : [[], [], []];

  const invMap = new Map(invoices.map((i) => [i._id.toString(), i]));
  const payAggMap = new Map(paymentAgg.map((p) => [p._id.toString(), p]));
  const refundByInvMap = new Map();
  for (const r of refunds) {
    const k = r.invoiceId.toString();
    if (!refundByInvMap.has(k)) refundByInvMap.set(k, []);
    refundByInvMap.get(k).push(r);
  }

  // Count batches per allocation group so multi-batch splits are explicitly labeled
  const groupCounts = new Map();
  for (const tx of uniqueTxs) {
    const medIdStr = tx.medicineId?._id ? tx.medicineId._id.toString() : String(tx.medicineId || '');
    const gKey = tx.allocationGroupId || `${tx.referenceType}:${tx.referenceId}:${medIdStr}`;
    groupCounts.set(gKey, (groupCounts.get(gKey) || 0) + 1);
  }

  // Filter values
  const drugNeedle = String(query.drugName || query.q || '').trim().toLowerCase();
  const categoryFilter = String(query.category || 'ALL').trim();
  const branchFilter = String(query.branch || 'ALL').trim();
  const statusFilter = String(query.status || 'ALL').trim().toUpperCase();
  const profitStateFilter = String(query.profitState || 'ALL').trim().toUpperCase();

  const allRows = [];

  for (const tx of uniqueTxs) {
    const med = tx.medicineId;
    if (!med) continue;

    const qtySold = Math.abs(Number(tx.quantityChange || 0));
    if (qtySold <= 0) continue;

    const isWalkIn = tx.referenceType === 'WalkInSale';
    const rx = !isWalkIn && tx.referenceId ? rxMap.get(String(tx.referenceId)) : null;
    const inv = isWalkIn
      ? tx.referenceId
        ? invMap.get(String(tx.referenceId))
        : null
      : rx?.invoiceId
        ? invMap.get(rx.invoiceId.toString())
        : null;

    const invIdStr = inv?._id ? inv._id.toString() : '';
    const pAgg = invIdStr ? payAggMap.get(invIdStr) || { completedCount: 0, reversedCount: 0 } : { completedCount: 0, reversedCount: 0 };
    const invRefunds = invIdStr ? refundByInvMap.get(invIdStr) || [] : [];
    const totalRefundedOnInvoice = roundMoney(
      Math.max(
        Number(inv?.refundedAmount || 0),
        invRefunds.reduce((sum, r) => sum + Number(r.amount || 0), 0)
      )
    );

    // Determine exact transaction status & inclusion rules
    let transactionStatus = 'COMPLETED';
    let includedInProfitTotals = true;
    let netRevenueRatio = 1;
    let statusReason = '';

    if (rx && rx.dispenseStatus === 'CANCELLED') {
      transactionStatus = 'CANCELLED';
      includedInProfitTotals = false;
      netRevenueRatio = 0;
      statusReason = 'Cancelled prescription — excluded from realized profit';
    } else if (inv && inv.status === 'VOIDED') {
      transactionStatus = 'VOIDED';
      includedInProfitTotals = false;
      netRevenueRatio = 0;
      statusReason = 'Voided invoice — excluded from realized profit';
    } else if (inv) {
      const paidAmt = roundMoney(inv.paidAmount || 0);
      const totalAmt = roundMoney(inv.totalAmount || 0);
      const subtotalAmt = roundMoney(inv.subtotalAmount || totalAmt);

      if (inv.status === 'REFUNDED' || (totalRefundedOnInvoice > 0 && paidAmt <= 0)) {
        transactionStatus = 'REFUNDED';
        includedInProfitTotals = false;
        netRevenueRatio = 0;
        statusReason = `Full refund (${invRefunds.map((r) => r.refundNumber).filter(Boolean).join(', ') || 'Refunded'}) — profit reversed`;
      } else if (totalRefundedOnInvoice > 0 && paidAmt > 0) {
        transactionStatus = 'PARTIALLY_REFUNDED';
        includedInProfitTotals = true;
        netRevenueRatio = subtotalAmt > 0 ? Math.max(0, Math.min(1, paidAmt / subtotalAmt)) : 0;
        statusReason = `Partially refunded (${roundMoney((1 - netRevenueRatio) * 100)}% reversed)`;
      } else if (totalAmt > 0 && (inv.status !== 'PAID' || pAgg.completedCount === 0)) {
        transactionStatus = 'CANCELLED';
        includedInProfitTotals = false;
        netRevenueRatio = 0;
        statusReason = `Unpaid/incomplete invoice (${inv.status}) — excluded from realized profit`;
      } else {
        // Paid in full (respect any invoice-level discount cleanly)
        netRevenueRatio = subtotalAmt > 0 ? Math.max(0, Math.min(1, totalAmt / subtotalAmt)) : 1;
      }
    }

    // Resolve immutable historical batch purchase price & selling price
    const { hasCostData, unitPurchasePrice, costDataStatus } = resolveTransactionHistoricalCost(
      tx,
      batchPurchaseCostIndex
    );

    const unitSellingPrice = roundMoney(
      tx.sellingPriceSnapshot !== null && tx.sellingPriceSnapshot !== undefined && Number(tx.sellingPriceSnapshot) > 0
        ? tx.sellingPriceSnapshot
        : tx.batchId?.sellingPrice ?? 0
    );

    const grossSellingRevenue = roundMoney(qtySold * unitSellingPrice);
    const grossPurchaseCost = hasCostData ? roundMoney(qtySold * unitPurchasePrice) : null;
    const originalProfitGain = hasCostData ? roundMoney(grossSellingRevenue - grossPurchaseCost) : null;

    let effectiveQuantitySold = qtySold;
    let totalSellingRevenue = 0;
    let totalPurchaseCost = null;
    let profitGain = null;
    let reversedProfitAmount = 0;

    if (includedInProfitTotals) {
      totalSellingRevenue = roundMoney(grossSellingRevenue * netRevenueRatio);
      if (transactionStatus === 'PARTIALLY_REFUNDED') {
        effectiveQuantitySold = roundMoney(qtySold * netRevenueRatio);
        totalPurchaseCost = hasCostData ? roundMoney(grossPurchaseCost * netRevenueRatio) : null;
      } else {
        totalPurchaseCost = hasCostData ? grossPurchaseCost : null;
      }
      profitGain = hasCostData ? roundMoney(totalSellingRevenue - totalPurchaseCost) : null;
      if (transactionStatus === 'PARTIALLY_REFUNDED' && hasCostData) {
        reversedProfitAmount = roundMoney(profitGain - originalProfitGain);
      }
    } else {
      effectiveQuantitySold = 0;
      totalSellingRevenue = 0;
      totalPurchaseCost = hasCostData ? 0 : null;
      profitGain = hasCostData ? 0 : null;
      if (transactionStatus === 'REFUNDED' && hasCostData) {
        reversedProfitAmount = roundMoney(-originalProfitGain);
      }
    }

    let profitState = 'EXCLUDED';
    if (!hasCostData) {
      profitState = 'MISSING_COST';
    } else if (!includedInProfitTotals) {
      profitState = 'EXCLUDED';
    } else if (profitGain > 0) {
      profitState = 'PROFIT';
    } else if (profitGain === 0) {
      profitState = 'ZERO_PROFIT';
    } else {
      profitState = 'LOSS';
    }

    const branch = normalizeBranch(tx.branch || tx.batchId?.branch);
    const batchNumber = tx.batchNumberSnapshot || tx.batchId?.batchNumber || '—';
    const drugName = `${med.medicineName || med.genericName || 'Unknown Drug'}${med.strength ? ` ${med.strength}` : ''}`.trim();
    const drugCategory = med.category || 'Uncategorized';
    const medIdStr = med._id.toString();
    const allocGroupId = tx.allocationGroupId || `${tx.referenceType}:${tx.referenceId}:${medIdStr}`;
    const allocationBatchCount = groupCounts.get(allocGroupId) || 1;
    const saleKey = `${tx.referenceType}:${tx.referenceId || tx._id.toString()}`;

    const row = {
      id: tx._id.toString(),
      transactionId: tx.transactionNumber,
      saleKey,
      referenceType: tx.referenceType,
      referenceNumber: rx?.prescriptionNumber || inv?.invoiceNumber || tx.referenceNumber || '',
      invoiceNumber: inv?.invoiceNumber || '',
      transactionDate: tx.occurredAt,
      localDate: getLocalYmd(new Date(tx.occurredAt), tz),
      medicineId: medIdStr,
      sku: med.sku || '',
      drugName,
      genericName: med.genericName || '',
      drugCategory,
      unit: med.unit || 'unit',
      batchId: tx.batchId?._id ? tx.batchId._id.toString() : '',
      batchNumber,
      branch,
      allocationGroupId: allocGroupId,
      allocationSequence: tx.allocationSequence || 1,
      allocationBatchCount,
      isMultiBatchSplit: allocationBatchCount > 1,
      quantitySold: qtySold,
      effectiveQuantitySold,
      purchasePricePerUnit: unitPurchasePrice,
      sellingPricePerUnit: unitSellingPrice,
      totalPurchaseCost,
      totalSellingRevenue,
      profitGain,
      originalSellingRevenue: grossSellingRevenue,
      originalPurchaseCost: grossPurchaseCost,
      originalProfitGain,
      reversedProfitAmount,
      profitMarginPercent:
        hasCostData && includedInProfitTotals && totalSellingRevenue > 0
          ? roundMoney((profitGain / totalSellingRevenue) * 100)
          : null,
      costDataStatus,
      hasCostData,
      profitState,
      transactionStatus,
      includedInProfitTotals,
      statusReason,
      patientName:
        rx?.patientId?.fullName ||
        inv?.patientId?.fullName ||
        inv?.walkInCustomerName ||
        (isWalkIn ? 'Walk-in Customer' : '—'),
      patientCode: rx?.patientId?.patientCode || inv?.patientId?.patientCode || (isWalkIn ? 'WALK-IN' : ''),
      dispensedBy: tx.responsibleUserId?.displayName || tx.responsibleUserId?.username || '—',
    };

    allRows.push(row);
  }

  // Apply interactive filters consistently to both summary cards and table
  const filteredRows = allRows.filter((r) => {
    if (categoryFilter && categoryFilter !== 'ALL' && r.drugCategory !== categoryFilter) {
      return false;
    }
    if (branchFilter && branchFilter !== 'ALL' && r.branch !== branchFilter) {
      return false;
    }
    if (statusFilter && statusFilter !== 'ALL') {
      if (statusFilter === 'MISSING_COST') {
        if (r.hasCostData) return false;
      } else if (r.transactionStatus !== statusFilter) {
        return false;
      }
    }
    if (profitStateFilter && profitStateFilter !== 'ALL' && r.profitState !== profitStateFilter) {
      return false;
    }
    if (drugNeedle) {
      const hay = `${r.drugName} ${r.genericName} ${r.sku} ${r.drugCategory} ${r.transactionId} ${r.batchNumber} ${r.referenceNumber} ${r.invoiceNumber} ${r.patientName}`.toLowerCase();
      if (!hay.includes(drugNeedle)) return false;
    }
    return true;
  });

  // Compute mathematically exact summary from filteredRows
  let totalDrugSalesRevenue = 0;
  let totalDrugPurchaseCost = 0;
  let totalQuantitySold = 0;
  let missingCostTransactionsCount = 0;
  let missingCostSalesRevenue = 0;
  let missingCostQuantity = 0;
  let excludedTransactionsCount = 0;
  let refundedTransactionsCount = 0;
  let cancelledTransactionsCount = 0;
  let reversedProfitTotal = 0;
  let profitableCount = 0;
  let zeroProfitCount = 0;
  let lossCount = 0;
  let totalLossAmount = 0;

  const completedSaleKeys = new Set();
  let completedBatchLinesCount = 0;

  for (const r of filteredRows) {
    if (!r.includedInProfitTotals) {
      excludedTransactionsCount += 1;
      if (r.transactionStatus === 'REFUNDED') {
        refundedTransactionsCount += 1;
        reversedProfitTotal = roundMoney(reversedProfitTotal + (r.reversedProfitAmount || 0));
      } else {
        cancelledTransactionsCount += 1;
      }
      continue;
    }

    if (!r.hasCostData) {
      missingCostTransactionsCount += 1;
      missingCostSalesRevenue = roundMoney(missingCostSalesRevenue + r.totalSellingRevenue);
      missingCostQuantity = roundMoney(missingCostQuantity + r.effectiveQuantitySold);
      continue;
    }

    // Completed & costed sale line -> included in realized Profit Gain from Drug Stock
    totalDrugSalesRevenue = roundMoney(totalDrugSalesRevenue + r.totalSellingRevenue);
    totalDrugPurchaseCost = roundMoney(totalDrugPurchaseCost + r.totalPurchaseCost);
    totalQuantitySold = roundMoney(totalQuantitySold + r.effectiveQuantitySold);
    completedBatchLinesCount += 1;
    completedSaleKeys.add(r.saleKey);

    if (r.transactionStatus === 'PARTIALLY_REFUNDED') {
      reversedProfitTotal = roundMoney(reversedProfitTotal + (r.reversedProfitAmount || 0));
    }

    if (r.profitState === 'PROFIT') profitableCount += 1;
    else if (r.profitState === 'ZERO_PROFIT') zeroProfitCount += 1;
    else if (r.profitState === 'LOSS') {
      lossCount += 1;
      totalLossAmount = roundMoney(totalLossAmount + Math.abs(r.profitGain));
    }
  }

  // Enforce invariant: Profit Gain = Total Drug Sales Revenue - Total Drug Purchase Cost
  const profitGainFromDrugStock = roundMoney(totalDrugSalesRevenue - totalDrugPurchaseCost);
  const profitMarginPercent =
    totalDrugSalesRevenue > 0
      ? roundMoney((profitGainFromDrugStock / totalDrugSalesRevenue) * 100)
      : 0;

  const categorySet = new Set([
    ...allCategories.map((c) => c.nameEn).filter(Boolean),
    ...allRows.map((r) => r.drugCategory).filter(Boolean),
  ]);
  const branchSet = new Set([
    'Main Clinic',
    ...batchBranches.map(normalizeBranch),
    ...txBranches.map(normalizeBranch),
    ...allRows.map((r) => r.branch),
  ]);

  return {
    reportTitle: 'Profit Gain from Drug Stock',
    generatedAt: new Date().toISOString(),
    currency,
    clinicInfo: {
      clinicNameEn: settings.clinicNameEn || 'Bethzatha Medium Clinic',
      clinicNameAm: settings.clinicNameAm || '',
      address: settings.address || '',
      phone: settings.phone || '',
      email: settings.email || '',
      currency,
      timezone: tz,
    },
    dateWindow: {
      preset: dateWindow.preset,
      startDate: dateWindow.startDate,
      endDate: dateWindow.endDate,
      timezone: tz,
    },
    filters: {
      drugName: String(query.drugName || query.q || '').trim(),
      category: categoryFilter,
      branch: branchFilter,
      status: statusFilter,
      profitState: profitStateFilter,
    },
    availableCategories: [...categorySet].sort((a, b) => a.localeCompare(b)),
    availableBranches: [...branchSet].sort((a, b) => a.localeCompare(b)),
    summary: {
      totalDrugSalesRevenue,
      totalDrugPurchaseCost,
      profitGainFromDrugStock,
      profitMarginPercent,
      totalQuantitySold,
      completedTransactionsCount: completedSaleKeys.size,
      completedBatchLinesCount,
      profitableCount,
      zeroProfitCount,
      lossCount,
      totalLossAmount,
      missingCostTransactionsCount,
      missingCostSalesRevenue,
      missingCostQuantity,
      grossCompletedSalesRevenueIncludingMissingCost: roundMoney(
        totalDrugSalesRevenue + missingCostSalesRevenue
      ),
      excludedTransactionsCount,
      refundedTransactionsCount,
      cancelledTransactionsCount,
      reversedProfitTotal,
      currency,
    },
    transactions: filteredRows,
  };
};

/**
 * Explicit data migration / backfill utility for legacy DISPENSING StockTransactions
 * missing historical unitCostSnapshot.
 * - NEVER fabricates cost from current Medicine.purchasePrice.
 * - ONLY backfills when an immutable Purchase item exists for that exact batchId.
 * - Explicitly tags unverifiable historical records as costDataStatus = 'MISSING' & unitCostSnapshot = null.
 */
export const auditAndMigrateDrugCostSnapshots = async (
  { dryRun = true } = {},
  actor = null,
  reqMeta = {}
) => {
  const [dispensingTxs, purchases, batches] = await Promise.all([
    StockTransaction.find({ transactionType: 'DISPENSING' }).lean(),
    Purchase.find({}).select('items.batchId items.purchaseCost').lean(),
    InventoryBatch.find({}).select('_id batchNumber branch unitCost purchaseId').lean(),
  ]);

  const purchaseCostByBatch = new Map();
  for (const p of purchases) {
    for (const it of p.items || []) {
      if (it.batchId && Number.isFinite(Number(it.purchaseCost)) && Number(it.purchaseCost) >= 0) {
        purchaseCostByBatch.set(it.batchId.toString(), roundMoney(it.purchaseCost));
      }
    }
  }
  const batchMap = new Map(batches.map((b) => [b._id.toString(), b]));

  let alreadyRecordedCount = 0;
  let backfillableCount = 0;
  let unverifiedMissingCount = 0;
  let backfilledCount = 0;
  let markedMissingCount = 0;

  const bulkOps = [];

  for (const tx of dispensingTxs) {
    const batchIdStr = tx.batchId ? tx.batchId.toString() : '';
    const batch = batchMap.get(batchIdStr);
    const hasExplicitValidCost =
      tx.costDataStatus !== 'MISSING' &&
      tx.unitCostSnapshot !== null &&
      tx.unitCostSnapshot !== undefined &&
      Number.isFinite(Number(tx.unitCostSnapshot)) &&
      (Number(tx.unitCostSnapshot) > 0 ||
        (tx.costDataStatus === 'RECORDED' && (batch?.purchaseId || purchaseCostByBatch.has(batchIdStr))));

    if (hasExplicitValidCost) {
      alreadyRecordedCount += 1;
      // Still fill missing metadata (batchNumberSnapshot / branch) without altering cost
      if (!dryRun && (!tx.batchNumberSnapshot || !tx.branch)) {
        bulkOps.push({
          updateOne: {
            filter: { _id: tx._id },
            update: {
              $set: {
                batchNumberSnapshot: tx.batchNumberSnapshot || batch?.batchNumber || '',
                branch: normalizeBranch(tx.branch || batch?.branch),
                costDataStatus: tx.costDataStatus || 'RECORDED',
              },
            },
          },
        });
      }
      continue;
    }

    // Check whether an immutable Purchase record exists for this exact batch
    if (purchaseCostByBatch.has(batchIdStr)) {
      const verifiableCost = purchaseCostByBatch.get(batchIdStr);
      backfillableCount += 1;
      if (!dryRun) {
        backfilledCount += 1;
        bulkOps.push({
          updateOne: {
            filter: { _id: tx._id },
            update: {
              $set: {
                unitCostSnapshot: verifiableCost,
                costDataStatus: 'BACKFILLED_FROM_BATCH',
                batchNumberSnapshot: tx.batchNumberSnapshot || batch?.batchNumber || '',
                branch: normalizeBranch(tx.branch || batch?.branch),
              },
            },
          },
        });
      }
    } else {
      // No verifiable purchase record -> NEVER invent cost; explicitly mark MISSING
      unverifiedMissingCount += 1;
      if (!dryRun) {
        markedMissingCount += 1;
        bulkOps.push({
          updateOne: {
            filter: { _id: tx._id },
            update: {
              $set: {
                unitCostSnapshot: null,
                costDataStatus: 'MISSING',
                batchNumberSnapshot: tx.batchNumberSnapshot || batch?.batchNumber || '',
                branch: normalizeBranch(tx.branch || batch?.branch),
              },
            },
          },
        });
      }
    }
  }

  if (!dryRun && bulkOps.length > 0) {
    await StockTransaction.bulkWrite(bulkOps);
    if (actor) {
      await recordAuditLog({
        actor,
        action: 'DRUG_PROFIT_COST_MIGRATION_EXECUTED',
        entityType: 'StockTransaction',
        entityId: actor._id,
        metadata: {
          totalInspected: dispensingTxs.length,
          alreadyRecordedCount,
          backfilledCount,
          markedMissingCount,
        },
        reqMeta,
      });
    }
  }

  return {
    dryRun: Boolean(dryRun),
    totalDispensingTransactions: dispensingTxs.length,
    alreadyRecordedCount,
    backfillableFromPurchaseCount: backfillableCount,
    unverifiedMissingCostCount: unverifiedMissingCount,
    backfilledCount,
    markedMissingCount,
    executedAt: new Date().toISOString(),
  };
};
