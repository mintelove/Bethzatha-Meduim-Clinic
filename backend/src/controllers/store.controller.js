import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  getStoreDashboardSummary,
  listMedicineCategories,
  createMedicineCategory,
  updateMedicineCategory,
  deleteMedicineCategory,
  reassignMedicineCategory,
  listStoreMedicines,
  createStoreMedicine,
  updateStoreMedicine,
  deleteStoreMedicine,
  listSuppliers,
  createSupplier,
  updateSupplier,
  createPurchase,
  listPurchases,
  listBatches,
  getBatchDetails,
  addDirectStockBatch,
  verifyStockBatch,
  updateStockBatch,
  updateExpiryAlertWindow,
  recordBatchAdjustment,
  listStockTransactions,
  reconcileStockLedger,
  listPrescriptionsForDispensing,
  createManualPrescription,
  getPrescriptionForDispensing,
  ensurePrescriptionInvoice,
  dispensePrescription,
  getInventoryReport,
  generateInventoryReportPdfBuffer,
  generateInventoryReportExcelBuffer,
  getPharmacyProfitAnalytics,
  getMedicineProfitDetails,
  createWalkInPharmacySale,
  listWalkInPharmacySales,
} from '../services/store.service.js';

import { initializeMedicineBatches } from '../services/batchInitialization.service.js';
import { generatePharmacyProfitPdfBuffer } from '../services/pharmacyProfitExport.service.js';
import {
  receiveManualPrescription,
  checkManualPrescriptionStock,
  reportManualPrescriptionOutOfStock,
  markPrescriptionDischarged,
  prepareSelectedMedicinesPayment,
} from '../services/manualPrescription.service.js';

const getReqMeta = (req) => ({
  ipAddress: req.ip || '',
  userAgent: req.get('user-agent') || '',
});

export const getDashboard = asyncHandler(async (_req, res) => {
  const data = await getStoreDashboardSummary();
  return sendSuccess(res, { message: 'Store dashboard loaded.', data });
});

export const getCategories = asyncHandler(async (req, res) => {
  const categories = await listMedicineCategories({
    q: req.query.q,
    status: req.query.status,
  });
  return sendSuccess(res, { message: 'Medicine categories retrieved.', data: { categories } });
});

export const postCategory = asyncHandler(async (req, res) => {
  const category = await createMedicineCategory(req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Medicine category created.',
    data: { category },
  });
});

export const patchCategory = asyncHandler(async (req, res) => {
  const category = await updateMedicineCategory(req.params.id, req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'Medicine category updated.',
    data: { category },
  });
});

export const removeCategory = asyncHandler(async (req, res) => {
  const result = await deleteMedicineCategory(req.params.id, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'Medicine category deleted cleanly.',
    data: result,
  });
});

export const postReassignCategory = asyncHandler(async (req, res) => {
  const result = await reassignMedicineCategory(
    req.params.id,
    req.body.targetCategoryId,
    req.user,
    getReqMeta(req)
  );
  return sendSuccess(res, {
    message: `Moved ${result.movedCount} medicine(s) to ${result.targetCategory.nameEn}.`,
    data: result,
  });
});

export const getMedicines = asyncHandler(async (req, res) => {
  const data = await listStoreMedicines({
    q: req.query.q,
    category: req.query.category,
    status: req.query.status,
    availability: req.query.availability,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 100,
    viewerRole: req.user?.role,
  });
  return sendSuccess(res, {
    message: 'Medicines retrieved.',
    data: {
      medicines: data.medicines,
      categories: data.categories,
      expiryAlertDays: data.expiryAlertDays,
    },
    meta: data.meta,
  });
});

export const postMedicine = asyncHandler(async (req, res) => {
  const medicine = await createStoreMedicine(req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Medicine added to catalog.',
    data: { medicine },
  });
});

export const patchMedicine = asyncHandler(async (req, res) => {
  const medicine = await updateStoreMedicine(req.params.id, req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'Medicine updated successfully.',
    data: { medicine },
  });
});

export const removeMedicine = asyncHandler(async (req, res) => {
  const result = await deleteStoreMedicine(req.params.id, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: result.deactivated
      ? 'Medicine had historical records and was safely deactivated.'
      : 'Medicine deleted safely from catalog.',
    data: result,
  });
});

export const getSuppliers = asyncHandler(async (req, res) => {
  const suppliers = await listSuppliers({
    q: req.query.q,
    status: req.query.status,
  });
  return sendSuccess(res, { message: 'Suppliers retrieved.', data: { suppliers } });
});

export const postSupplier = asyncHandler(async (req, res) => {
  const supplier = await createSupplier(req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Supplier created.',
    data: { supplier },
  });
});

export const patchSupplier = asyncHandler(async (req, res) => {
  const supplier = await updateSupplier(req.params.id, req.body, req.user, getReqMeta(req));
  return sendSuccess(res, { message: 'Supplier updated.', data: { supplier } });
});

export const postPurchase = asyncHandler(async (req, res) => {
  const purchase = await createPurchase(req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Purchase recorded and stock batches created.',
    data: { purchase },
  });
});

export const getPurchases = asyncHandler(async (req, res) => {
  const data = await listPurchases({
    startDate: req.query.startDate,
    endDate: req.query.endDate,
    supplierId: req.query.supplierId,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 25,
  });
  return sendSuccess(res, {
    message: 'Purchases retrieved.',
    data: { purchases: data.purchases },
    meta: data.meta,
  });
});

export const getBatches = asyncHandler(async (req, res) => {
  const batches = await listBatches({
    medicineId: req.query.medicineId,
    status: req.query.status,
    expiryState: req.query.expiryState,
  });
  return sendSuccess(res, { message: 'Inventory batches retrieved.', data: { batches } });
});

export const getBatchById = asyncHandler(async (req, res) => {
  const details = await getBatchDetails(req.params.id, {
    medicineId: req.query.medicineId,
  });
  return sendSuccess(res, {
    message: 'Inventory batch details retrieved.',
    data: details,
  });
});

export const postDirectBatch = asyncHandler(async (req, res) => {
  const data = await addDirectStockBatch(req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Stock batch recorded and inventory ledger updated.',
    data,
  });
});

export const patchVerifyBatch = asyncHandler(async (req, res) => {
  const batch = await verifyStockBatch(req.params.id, req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'Batch details and expiry verified; stock is now active for FEFO dispensing.',
    data: { batch },
  });
});

export const patchBatch = asyncHandler(async (req, res) => {
  const batch = await updateStockBatch(req.params.id, req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'Medicine batch updated successfully and expiry alerts recalculated.',
    data: { batch },
  });
});

export const postInitializeDefaultBatches = asyncHandler(async (req, res) => {
  const summary = await initializeMedicineBatches({
    actor: req.user,
    reqMeta: getReqMeta(req),
  });
  return sendSuccess(res, {
    message: `Initialized default dates on ${summary.updatedBatchesCount} batch(es); preserved ${summary.preservedDefaultsCount} existing default(s) and flagged ${summary.flaggedExistingDifferentDatesCount} custom/verified batch(es).`,
    data: summary,
  });
});

export const patchExpiryWindow = asyncHandler(async (req, res) => {
  const settings = await updateExpiryAlertWindow(req.body.expiryAlertDays, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: `Expiry warning window updated to ${settings.expiryAlertDays} days.`,
    data: { settings },
  });
});

export const postBatchAdjustment = asyncHandler(async (req, res) => {
  const data = await recordBatchAdjustment(req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Stock adjustment recorded cleanly.',
    data,
  });
});

export const getLedger = asyncHandler(async (req, res) => {
  const data = await listStockTransactions(req.query);
  return sendSuccess(res, {
    message: 'Stock ledger retrieved.',
    data: { transactions: data.transactions },
    meta: data.meta,
  });
});

export const getReconciliation = asyncHandler(async (_req, res) => {
  const reconciliation = await reconcileStockLedger();
  return sendSuccess(res, {
    message: 'Stock ledger reconciliation checked.',
    data: { reconciliation },
  });
});

export const getDispensingQueue = asyncHandler(async (req, res) => {
  const data = await listPrescriptionsForDispensing({
    q: req.query.q,
    dispenseStatus: req.query.dispenseStatus,
    paymentStatus: req.query.paymentStatus,
    sourceType: req.query.sourceType,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 25,
  });
  return sendSuccess(res, {
    message: 'Prescriptions retrieved for dispensing.',
    data: {
      prescriptions: data.prescriptions,
      allowPartialDispensing: data.allowPartialDispensing,
    },
    meta: data.meta,
  });
});

export const postManualPrescription = asyncHandler(async (req, res) => {
  const data = await createManualPrescription(req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: `Manual prescription ${data.prescription.prescriptionNumber} entered by Reception.`,
    data,
  });
});

export const getPrescriptionDetail = asyncHandler(async (req, res) => {
  const prescription = await getPrescriptionForDispensing(req.params.id);
  return sendSuccess(res, {
    message: 'Prescription detail retrieved.',
    data: { prescription },
  });
});

export const postEnsureInvoice = asyncHandler(async (req, res) => {
  const data = await ensurePrescriptionInvoice(req.params.id, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: data.created ? 201 : 200,
    message: data.created ? 'Medicine invoice generated.' : 'Existing medicine invoice retrieved.',
    data,
  });
});

export const postDispense = asyncHandler(async (req, res) => {
  const idempotencyKey = req.get('idempotency-key') || req.get('Idempotency-Key');
  const data = await dispensePrescription(
    req.params.id,
    req.body,
    idempotencyKey,
    req.user,
    getReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Prescription dispensed successfully using FEFO batches.',
    data,
  });
});

export const getReports = asyncHandler(async (req, res) => {
  const report = await getInventoryReport(req.query);
  if (req.query.format === 'pdf') {
    const buffer = await generateInventoryReportPdfBuffer(report, {
      orientation: req.query.orientation,
      preparedBy: req.user?.displayName || req.user?.username || '',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${report.type.toLowerCase()}-report.pdf"`
    );
    return res.send(buffer);
  }
  if (req.query.format === 'xlsx') {
    const buffer = await generateInventoryReportExcelBuffer(report);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${report.type.toLowerCase()}-report.xlsx"`
    );
    return res.send(buffer);
  }

  return sendSuccess(res, {
    message: 'Inventory report generated.',
    data: { report },
  });
});

export const getProfitSummary = asyncHandler(async (req, res) => {
  const data = await getPharmacyProfitAnalytics(req.query);
  if (req.query.format === 'pdf') {
    const buffer = await generatePharmacyProfitPdfBuffer(data, {
      orientation: req.query.orientation,
      preparedBy: req.user?.displayName || req.user?.username || '',
      filtersSummary: [
        req.query.category && req.query.category !== 'ALL' ? `Category: ${req.query.category}` : 'All Categories',
        ...(req.query.q ? [`Search: "${req.query.q}"`] : []),
      ].join(' · '),
    });
    const start = data?.filterWindow?.startDate || 'start';
    const end = data?.filterWindow?.endDate || 'present';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="bethzatha-pharmacy-profit-report-${start}_to_${end}.pdf"`
    );
    return res.send(buffer);
  }
  return sendSuccess(res, {
    message: 'Pharmacy profit and sales analytics computed from verified dispensing records.',
    data,
  });
});

export const getMedicineProfit = asyncHandler(async (req, res) => {
  const data = await getMedicineProfitDetails(req.params.id, req.query);
  return sendSuccess(res, {
    message: 'Medicine batch-level profit and stock details retrieved.',
    data,
  });
});

export const postWalkInSale = asyncHandler(async (req, res) => {
  const idempotencyKey = req.get('idempotency-key') || req.get('Idempotency-Key');
  const data = await createWalkInPharmacySale(req.body, idempotencyKey, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: data.idempotentReplay ? 200 : 201,
    message: 'Walk-in pharmacy sale completed and receipt issued.',
    data,
  });
});

export const getWalkInSales = asyncHandler(async (req, res) => {
  const result = await listWalkInPharmacySales(req.query);
  return sendSuccess(res, {
    message: 'Walk-in pharmacy sales retrieved.',
    data: { sales: result.sales },
    meta: result.meta,
  });
});

export const postReceiveManualRx = asyncHandler(async (req, res) => {
  const data = await receiveManualPrescription(req.params.id, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'Prescription marked as received for stock check.',
    data,
  });
});

export const postManualRxStockCheck = asyncHandler(async (req, res) => {
  const data = await checkManualPrescriptionStock(req.params.id, req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: data.invoice
      ? 'Stock verified and pharmacy invoice created for payment.'
      : data.stockCheck?.allAvailable
        ? 'All checked medicines are available in clinic stock.'
        : 'Stock check completed: one or more medicines unavailable.',
    data,
  });
});

export const postManualRxOutOfStock = asyncHandler(async (req, res) => {
  const data = await reportManualPrescriptionOutOfStock(req.params.id, req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'OPD doctor notified about out-of-stock medicine(s).',
    data,
  });
});

export const postDischargePrescription = asyncHandler(async (req, res) => {
  const data = await markPrescriptionDischarged(req.params.id, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'Patient marked as discharged on prescription record.',
    data,
  });
});

export const postPrepareSelectedPayment = asyncHandler(async (req, res) => {
  const data = await prepareSelectedMedicinesPayment(req.params.id, req.body || {}, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'Invoice prepared from doctor-selected medicines using live selling prices.',
    data,
  });
});
