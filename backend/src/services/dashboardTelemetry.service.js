import PatientVisit from '../models/PatientVisit.js';
import Patient from '../models/Patient.js';
import Appointment from '../models/Appointment.js';
import Medicine from '../models/Medicine.js';
import InventoryBatch from '../models/InventoryBatch.js';
import StockTransaction from '../models/StockTransaction.js';
import Payment from '../models/Payment.js';
import User from '../models/User.js';
import LaboratoryRequest from '../models/LaboratoryRequest.js';
import Prescription from '../models/Prescription.js';
import Notification from '../models/Notification.js';
import { ROLES, VISIT_STATUSES } from '../config/constants.js';

export const getLocalYmdForTz = (date = new Date(), timeZone = 'Africa/Addis_Ababa') => {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
  } catch {
    return new Date(date).toISOString().slice(0, 10);
  }
};

export const calcPctDelta = (current, previous) => {
  const cur = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev <= 0) {
    return cur > 0 ? 100 : 0;
  }
  return Math.round((((cur - prev) / prev) * 100) * 10) / 10;
};

/**
 * Computes real 7-stage patient workflow telemetry from PatientVisit records.
 */
export const computePatientFlowStages = async ({ range = null, dateBucket = null } = {}) => {
  const match = { status: { $ne: VISIT_STATUSES.CANCELLED } };
  if (range) {
    match.createdAt = range;
  } else if (dateBucket) {
    match.visitDateBucket = dateBucket;
  }

  const grouped = await PatientVisit.aggregate([
    { $match: match },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);

  const byStatus = new Map(grouped.map((g) => [g._id, g.count]));
  const totalRegistered = Array.from(byStatus.values()).reduce((s, n) => s + n, 0);

  const waiting = byStatus.get(VISIT_STATUSES.OPD_WAITING) || 0;
  const consultation = byStatus.get(VISIT_STATUSES.IN_CONSULTATION) || 0;
  const investigation =
    (byStatus.get(VISIT_STATUSES.LAB_PAYMENT_PENDING) || 0) +
    (byStatus.get(VISIT_STATUSES.LAB_PAYMENT_CONFIRMED) || 0) +
    (byStatus.get(VISIT_STATUSES.SAMPLE_COLLECTION) || 0) +
    (byStatus.get(VISIT_STATUSES.IN_TESTING) || 0);
  const results = byStatus.get(VISIT_STATUSES.LAB_RESULTS_READY) || 0;
  const prescription =
    (byStatus.get(VISIT_STATUSES.PHARMACY_PAYMENT_PENDING) || 0) +
    (byStatus.get(VISIT_STATUSES.PHARMACY_PAYMENT_CONFIRMED) || 0) +
    (byStatus.get(VISIT_STATUSES.DISPENSING) || 0);
  const completed = byStatus.get(VISIT_STATUSES.COMPLETED) || 0;

  return {
    totalRegistered,
    stages: [
      { key: 'REGISTRATION', label: 'Registered', count: totalRegistered, tone: 'primary' },
      { key: 'WAITING', label: 'OPD Waiting', count: waiting, tone: 'info' },
      { key: 'CONSULTATION', label: 'Consultation', count: consultation, tone: 'violet' },
      { key: 'INVESTIGATION', label: 'Investigation', count: investigation, tone: 'warning' },
      { key: 'RESULTS', label: 'Results Ready', count: results, tone: 'cyan' },
      { key: 'PRESCRIPTION', label: 'Pharmacy / Rx', count: prescription, tone: 'accent' },
      { key: 'COMPLETED', label: 'Completed', count: completed, tone: 'success' },
    ],
  };
};

/**
 * Computes Appointment metrics + today's compact timeline.
 * Cancelled and completed appointments are strictly excluded from activeCount.
 */
export const computeAppointmentsOverview = async (
  todayYmd,
  { doctorId = null, limit = 8, startDate = null, endDate = null } = {}
) => {
  const baseFilter = doctorId ? { doctorId } : {};
  const recentApptFilter = { ...baseFilter };
  if (startDate && endDate) {
    recentApptFilter.appointmentDate = { $gte: startDate, $lte: endDate };
  }

  const [
    todayCount,
    upcomingCount,
    activeCount,
    completedCount,
    cancelledCount,
    missedCount,
    todayTimeline,
    recentAppointments,
  ] = await Promise.all([
    Appointment.countDocuments({
      ...baseFilter,
      appointmentDate: todayYmd,
      status: { $ne: 'CANCELLED' },
    }),
    Appointment.countDocuments({
      ...baseFilter,
      appointmentDate: { $gt: todayYmd },
      status: { $in: ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'] },
    }),
    Appointment.countDocuments({
      ...baseFilter,
      status: { $in: ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'] },
    }),
    Appointment.countDocuments({ ...baseFilter, status: 'COMPLETED' }),
    Appointment.countDocuments({ ...baseFilter, status: 'CANCELLED' }),
    Appointment.countDocuments({
      ...baseFilter,
      $or: [
        { status: 'NO_SHOW' },
        {
          appointmentDate: { $lt: todayYmd },
          status: { $in: ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'] },
        },
      ],
    }),
    Appointment.find({
      ...baseFilter,
      appointmentDate: todayYmd,
    })
      .sort({ scheduledAt: 1 })
      .limit(limit)
      .populate('patientId', 'patientCode fullName phone')
      .populate('doctorId', 'username displayName')
      .lean(),
    Appointment.find(recentApptFilter)
      .sort({ scheduledAt: -1, createdAt: -1 })
      .limit(limit)
      .populate('patientId', 'patientCode fullName phone')
      .populate('doctorId', 'username displayName')
      .lean(),
  ]);

  const ACTIVE_APPT_STATUSES = ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'];
  const withCalc = (apt) => ({
    ...apt,
    calculatedStatus: ACTIVE_APPT_STATUSES.includes(apt.status)
      ? apt.appointmentDate > todayYmd
        ? 'UPCOMING'
        : apt.appointmentDate === todayYmd
        ? 'DUE_TODAY'
        : 'OVERDUE'
      : apt.status,
  });

  const overdueCount = await Appointment.countDocuments({
    ...baseFilter,
    appointmentDate: { $lt: todayYmd },
    status: { $in: ACTIVE_APPT_STATUSES },
  });

  return {
    todayCount,
    upcomingCount,
    overdueCount,
    activeCount,
    completedCount,
    cancelledCount,
    missedCount,
    todayTimeline: todayTimeline.map(withCalc),
    recentAppointments: recentAppointments.map(withCalc),
  };
};

/**
 * Computes real inventory intelligence (lowest stock, out of stock, near expiry, recent movements).
 * Expired batches are never counted as available dispensing stock.
 */
export const computeInventoryIntelligence = async (settings, { includeMovements = true } = {}) => {
  const now = new Date();
  const expiryDays = Number(settings?.expiryAlertDays || 60);
  const nearExpiryThreshold = new Date(now.getTime() + expiryDays * 24 * 60 * 60 * 1000);

  const [medicines, batches, recentMovements] = await Promise.all([
    Medicine.find({ isActive: true })
      .select('sku genericName brandName dosageForm strength unit reorderLevel sellingPrice')
      .lean(),
    InventoryBatch.find({ remainingQuantity: { $gt: 0 } })
      .populate('medicineId', 'sku genericName unit')
      .sort({ expiryDate: 1 })
      .lean(),
    includeMovements
      ? StockTransaction.find({})
          .sort({ occurredAt: -1 })
          .limit(6)
          .populate('medicineId', 'sku genericName unit')
          .populate('responsibleUserId', 'username displayName')
          .lean()
      : Promise.resolve([]),
  ]);

  const availMap = new Map();
  const nearestExpMap = new Map();
  const nearExpiryList = [];
  let expiredBatchCount = 0;

  for (const b of batches) {
    const medIdStr = b.medicineId?._id?.toString() || b.medicineId?.toString();
    if (!medIdStr) continue;
    // Never invent expiry dates for unverified batches or null expiryDate
    if (!b.expiryDate || b.isVerified === false || b.status === 'UNVERIFIED') {
      continue;
    }
    const exp = new Date(b.expiryDate);
    if (Number.isNaN(exp.getTime())) continue;
    if (b.status === 'EXPIRED' || exp <= now) {
      expiredBatchCount += 1;
      continue;
    }
    if (b.status === 'ACTIVE') {
      availMap.set(medIdStr, (availMap.get(medIdStr) || 0) + b.remainingQuantity);
      const prevExp = nearestExpMap.get(medIdStr);
      if (!prevExp || exp < prevExp) nearestExpMap.set(medIdStr, exp);
      if (settings?.expiryAlertsEnabled !== false && exp <= nearExpiryThreshold && nearExpiryList.length < 6) {
        nearExpiryList.push({
          _id: b._id,
          batchId: b._id,
          medicineId: b.medicineId?._id || b.medicineId,
          batchNumber: b.batchNumber,
          medicineCode: b.medicineId?.sku || '',
          medicineName: b.medicineId?.genericName || 'Medicine',
          remainingQuantity: b.remainingQuantity,
          expiryDate: b.expiryDate,
        });
      }
    }
  }

  const enrichedMeds = medicines.map((m) => {
    const availableQty = availMap.get(m._id.toString()) || 0;
    const reorderLevel = Number(m.reorderLevel || 0);
    let stockStatus = 'HEALTHY';
    if (availableQty <= 0) stockStatus = 'OUT_OF_STOCK';
    else if (availableQty <= reorderLevel) stockStatus = 'LOW_STOCK';

    return {
      _id: m._id,
      sku: m.sku,
      medicineCode: m.sku,
      nameEn: m.genericName,
      genericName: m.genericName,
      strength: m.strength,
      unit: m.unit,
      availableQty,
      reorderLevel,
      nearestExpiry: nearestExpMap.get(m._id.toString()) || null,
      stockStatus,
    };
  });

  const normalizedMovements = recentMovements.map((tx) => ({
    ...tx,
    medicineId: tx.medicineId
      ? {
          ...tx.medicineId,
          nameEn: tx.medicineId.genericName || tx.medicineId.nameEn || 'Item',
        }
      : null,
  }));

  const lowStockList = enrichedMeds
    .filter((m) => m.stockStatus !== 'HEALTHY')
    .sort((a, b) => a.availableQty - b.availableQty)
    .slice(0, 6);

  return {
    totalMedicineTypes: medicines.length,
    lowStockCount: enrichedMeds.filter((m) => m.stockStatus === 'LOW_STOCK').length,
    outOfStockCount: enrichedMeds.filter((m) => m.stockStatus === 'OUT_OF_STOCK').length,
    nearExpiryCount: nearExpiryList.length,
    expiredBatchCount,
    lowStockList,
    nearExpiryList,
    recentMovements: normalizedMovements,
  };
};

/**
 * Computes clinical department throughput across OPD, Lab/Radiology, and Pharmacy.
 */
export const computeClinicalOperationsSummary = async (todayBucket) => {
  const [
    opdWaiting,
    opdInConsultation,
    opdCompleted,
    activeDoctorsCount,
    labPendingRequests,
    labSampleCollected,
    labInTesting,
    labFinalizedReports,
    rxPending,
    rxAwaitingCollection,
    rxDispensed,
  ] = await Promise.all([
    PatientVisit.countDocuments({ status: VISIT_STATUSES.OPD_WAITING }),
    PatientVisit.countDocuments({ status: VISIT_STATUSES.IN_CONSULTATION }),
    PatientVisit.countDocuments({ visitDateBucket: todayBucket, status: VISIT_STATUSES.COMPLETED }),
    User.countDocuments({ role: ROLES.OPD_DOCTOR, isActive: true }),
    LaboratoryRequest.countDocuments({
      workflowStatus: { $in: ['REQUESTED', 'PAYMENT_CONFIRMED'] },
    }),
    LaboratoryRequest.countDocuments({ workflowStatus: 'SAMPLE_COLLECTED' }),
    LaboratoryRequest.countDocuments({ workflowStatus: 'IN_TESTING' }),
    LaboratoryRequest.countDocuments({ workflowStatus: 'RESULTS_READY' }),
    Prescription.countDocuments({ dispenseStatus: { $in: ['PENDING', 'PARTIALLY_DISPENSED'] } }),
    Prescription.countDocuments({
      paymentStatus: 'PAID',
      dispenseStatus: { $in: ['PENDING', 'PARTIALLY_DISPENSED'] },
    }),
    Prescription.countDocuments({ dispenseStatus: 'DISPENSED' }),
  ]);

  return {
    opd: {
      waiting: opdWaiting,
      inConsultation: opdInConsultation,
      completedToday: opdCompleted,
      activeDoctorsCount,
    },
    lab: {
      pendingRequests: labPendingRequests,
      sampleCollected: labSampleCollected,
      inTesting: labInTesting,
      awaitingApproval: labSampleCollected + labInTesting,
      finalizedReports: labFinalizedReports,
    },
    pharmacy: {
      pendingPrescriptions: rxPending,
      awaitingCollection: rxAwaitingCollection,
      dispensedPrescriptions: rxDispensed,
    },
  };
};

/**
 * Computes recent notifications strictly scoped to the requesting role/user.
 */
export const computeRecentNotifications = async ({ role, userId = null, limit = 6 } = {}) => {
  if (!role && !userId) return [];
  const orFilters = [];
  if (role) orFilters.push({ recipientRole: role });
  if (userId) orFilters.push({ recipientUserId: userId });

  return Notification.find({ $or: orFilters })
    .sort({ isRead: 1, createdAt: -1 })
    .limit(limit)
    .populate('relatedPatientId', 'patientCode fullName')
    .lean();
};

/**
 * Computes recent transactions (for Admin & Reception), recent patient activity, and recent registrations.
 */
export const computeRecentTables = async ({
  includeTransactions = false,
  includePatientActivity = true,
  includeRegistrations = false,
  limit = 8,
  paymentRange = null,
  visitRange = null,
  registrationRange = null,
} = {}) => {
  const payFilter = paymentRange ? { collectedAt: paymentRange } : {};
  const visitFilter = {
    status: { $ne: VISIT_STATUSES.CANCELLED },
    ...(visitRange ? { createdAt: visitRange } : {}),
  };
  const regFilter = registrationRange ? { createdAt: registrationRange } : {};

  const [recentTransactions, recentPatientActivity, recentRegistrations] = await Promise.all([
    includeTransactions
      ? Payment.find(payFilter)
          .sort({ collectedAt: -1 })
          .limit(limit)
          .populate('patientId', 'patientCode fullName')
          .populate('invoiceId', 'invoiceNumber invoiceCategory status totalAmount')
          .populate('receiptId', 'receiptNumber')
          .populate('collectedBy', 'username displayName')
          .lean()
      : Promise.resolve([]),
    includePatientActivity
      ? PatientVisit.find(visitFilter)
          .sort({ createdAt: -1 })
          .limit(limit)
          .populate('patientId', 'patientCode fullName sex ageYears phone')
          .populate('assignedDoctorId', 'username displayName')
          .lean()
      : Promise.resolve([]),
    includeRegistrations
      ? Patient.find(regFilter)
          .sort({ registrationDate: -1, createdAt: -1 })
          .limit(limit)
          .select('patientCode fullName sex ageYears phone registrationDate createdAt')
          .populate('registeredBy', 'username displayName')
          .lean()
      : Promise.resolve([]),
  ]);

  return { recentTransactions, recentPatientActivity, recentRegistrations };
};
