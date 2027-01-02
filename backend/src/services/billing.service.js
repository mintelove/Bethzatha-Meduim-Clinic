import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { getOfficialClinicLogoPath } from '../utils/clinicLogo.js';
import {
  CLINIC_PDF_COLORS,
  drawClinicPdfHeader,
  drawPdfInfoCard,
  drawPdfTable,
  attachPdfFooters,
} from '../utils/exportDesignSystem.js';
import Patient from '../models/Patient.js';
import PatientVisit from '../models/PatientVisit.js';
import Invoice from '../models/Invoice.js';
import InvoiceItem from '../models/InvoiceItem.js';
import Payment from '../models/Payment.js';
import Refund from '../models/Refund.js';
import Receipt from '../models/Receipt.js';
import LaboratoryRequest from '../models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../models/LaboratoryRequestItem.js';
import UltrasoundRequest from '../models/UltrasoundRequest.js';
import Admission from '../models/Admission.js';
import Prescription from '../models/Prescription.js';
import PrescriptionItem from '../models/PrescriptionItem.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import PatientTransferEvent from '../models/PatientTransferEvent.js';
import { getOrCreateGlobalSettings } from '../models/Setting.js';
import { getNextSequence } from '../models/Counter.js';
import { VISIT_STATUSES, QUEUE_STATUSES, ROLES, ADMISSION_STATUSES, ADMISSION_PAYMENT_STATUSES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import {
  resolveDateIntervals,
  buildDateIntervalsMongoClause,
} from '../utils/dateFilter.js';
import { recordAuditLog } from './audit.service.js';
import { getIO } from '../config/socket.js';
import { dispatchNotification } from './notification.service.js';
import {
  recordPatientTransfer,
  findAuthoritativePaymentTransferForInvoice,
} from './transfer.service.js';
import { buildTransferPaymentContext } from '../utils/transferHighlight.js';
import {
  getLocalYmd,
  dayBoundsUtc,
  shiftYmd,
  resolveDateWindow,
  mongoRange,
} from './admin.service.js';
import {
  getLocalYmdForTz,
  computePatientFlowStages,
  computeAppointmentsOverview,
  computeInventoryIntelligence,
  computeClinicalOperationsSummary,
  computeRecentTables,
  computeRecentNotifications,
} from './dashboardTelemetry.service.js';

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const getDateBucket = (date = new Date()) => getLocalYmd(date, 'Africa/Addis_Ababa');
const formatCompactDate = (date = new Date()) =>
  getDateBucket(date).replace(/-/g, '');

const roundMoney = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export const enforceReceptionReportingWindow = (query = {}, settings, actor = null) => {
  const tz = query.timezone || settings?.timezone || 'Africa/Addis_Ababa';
  const todayYmd = getLocalYmd(new Date(), tz);
  const limitDays = Math.max(1, Number(settings?.receptionMaxReportDays) || 7);
  const minAllowedDate = shiftYmd(todayYmd, -(limitDays - 1));
  const isRestricted = actor?.role === ROLES.RECEPTIONIST;

  if (isRestricted && query?.preset === 'ALL') {
    throw new ApiError(
      403,
      'RECEPTION_DATE_LIMIT_EXCEEDED',
      `Your access is limited to the last ${limitDays} days. Contact the administrator if you need a different reporting period.`
    );
  }

  const effectiveQuery = {
    ...query,
    preset: query?.preset || 'TODAY',
  };
  const win = resolveDateWindow(effectiveQuery, tz);

  if (isRestricted && win.startDate && win.startDate < minAllowedDate) {
    throw new ApiError(
      403,
      'RECEPTION_DATE_LIMIT_EXCEEDED',
      `Your access is limited to the last ${limitDays} days. Contact the administrator if you need a different reporting period.`
    );
  }

  return {
    tz,
    todayYmd,
    limitDays,
    minAllowedDate,
    isRestricted,
    win,
    reportingPolicy: {
      maxDays: limitDays,
      isRestricted,
      minAllowedDate: isRestricted ? minAllowedDate : null,
      maxAllowedDate: todayYmd,
      registrationFee: Number(settings?.registrationFee ?? 100),
      currency: settings?.currency || 'ETB',
    },
  };
};

export const getReceptionDashboardSummary = async (query = {}, actor = null) => {
  const settings = await getOrCreateGlobalSettings();
  const {
    tz,
    todayYmd: todayBucket,
    minAllowedDate,
    isRestricted,
    win,
    reportingPolicy,
  } = enforceReceptionReportingWindow(query, settings, actor);

  const { startUtc: todayStartUtc, endUtc: todayEndUtc } = dayBoundsUtc(todayBucket, tz);
  const yesterdayYmd = shiftYmd(todayBucket, -1);
  const { startUtc: yesterdayStartUtc } = dayBoundsUtc(yesterdayYmd, tz);

  const weekStartRaw = shiftYmd(todayBucket, -6);
  const effectiveWeekStartYmd = isRestricted && weekStartRaw < minAllowedDate ? minAllowedDate : weekStartRaw;
  const { startUtc: weekStartUtc } = dayBoundsUtc(effectiveWeekStartYmd, tz);

  const monthStartRaw = `${todayBucket.slice(0, 8)}01`;
  const effectiveMonthStartYmd = isRestricted && monthStartRaw < minAllowedDate ? minAllowedDate : monthStartRaw;
  const { startUtc: monthStartUtc } = dayBoundsUtc(effectiveMonthStartYmd, tz);

  const activeDateClause = buildDateIntervalsMongoClause(win, ['collectedAt']);
  const activePaymentMatch = {
    status: 'COMPLETED',
    ...(activeDateClause || {}),
  };

  const sumPaymentsInRange = async (match) => {
    const [row] = await Payment.aggregate([
      { $match: match },
      { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]);
    return {
      total: roundMoney(row?.total || 0),
      count: Number(row?.count || 0),
    };
  };

  const [
    todayRegisteredPatients,
    yesterdayRegisteredPatients,
    weekRegisteredPatients,
    returningVisitsToday,
    waitingForOpdCount,
    inConsultationCount,
    completedTodayCount,
    awaitingPaymentCount,
    pendingLabPaymentsCount,
    unpaidInvoicesSummary,
    todayPaymentsAgg,
    weekPaymentsAgg,
    monthPaymentsAgg,
    periodPaymentsAgg,
    dailyTrendAgg,
    recentTransactions,
    pendingPaymentAlerts,
    patientFlowStages,
    appointmentsSummary,
    inventoryIntelligence,
    clinicalOperations,
    recentTables,
    recentNotifications,
    todayRegPaymentsAgg,
    pendingRxList,
    paidRxAwaitingDispenseCount,
    completedDispensingCount,
    walkInSalesAgg,
    todayPharmacyPaymentsAgg,
    activeRxList,
    todayVisitsCount,
  ] = await Promise.all([
    Patient.countDocuments({ createdAt: { $gte: todayStartUtc, $lte: todayEndUtc } }),
    Patient.countDocuments({ createdAt: { $gte: yesterdayStartUtc, $lt: todayStartUtc } }),
    Patient.countDocuments({ createdAt: { $gte: weekStartUtc } }),
    PatientVisit.countDocuments({
      visitDateBucket: todayBucket,
      visitType: { $ne: 'NEW' },
      status: { $ne: VISIT_STATUSES.CANCELLED },
    }),
    PatientVisit.countDocuments({
      visitDateBucket: todayBucket,
      status: VISIT_STATUSES.OPD_WAITING,
    }),
    PatientVisit.countDocuments({
      visitDateBucket: todayBucket,
      status: VISIT_STATUSES.IN_CONSULTATION,
    }),
    PatientVisit.countDocuments({
      visitDateBucket: todayBucket,
      status: VISIT_STATUSES.COMPLETED,
    }),
    Invoice.countDocuments({ status: { $in: ['UNPAID', 'PARTIALLY_PAID'] } }),
    Invoice.countDocuments({
      invoiceCategory: 'LABORATORY',
      status: { $in: ['UNPAID', 'PARTIALLY_PAID'] },
    }),
    Invoice.aggregate([
      { $match: { status: { $in: ['UNPAID', 'PARTIALLY_PAID'] } } },
      { $group: { _id: null, count: { $sum: 1 }, totalBalance: { $sum: '$balanceAmount' } } },
    ]),
    sumPaymentsInRange({ status: 'COMPLETED', collectedAt: { $gte: todayStartUtc, $lte: todayEndUtc } }),
    sumPaymentsInRange({ status: 'COMPLETED', collectedAt: { $gte: weekStartUtc, $lte: todayEndUtc } }),
    sumPaymentsInRange({ status: 'COMPLETED', collectedAt: { $gte: monthStartUtc, $lte: todayEndUtc } }),
    sumPaymentsInRange(activePaymentMatch),
    Payment.aggregate([
      { $match: activePaymentMatch },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$collectedAt', timezone: tz } },
          revenue: { $sum: '$amount' },
          transactions: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Payment.find(activePaymentMatch)
      .sort({ collectedAt: -1 })
      .limit(20)
      .populate('patientId', 'patientCode fullName')
      .populate('invoiceId', 'invoiceNumber invoiceCategory status totalAmount')
      .populate('receiptId', 'receiptNumber')
      .populate('collectedBy', 'username displayName')
      .lean(),
    Notification.find({
      recipientRole: ROLES.RECEPTIONIST,
      type: 'PAYMENT',
      isRead: false,
      severity: 'WARNING',
    })
      .sort({ createdAt: -1 })
      .limit(15)
      .populate('relatedPatientId', 'patientCode fullName phone')
      .populate('relatedVisitId', 'visitNumber tokenNumber status')
      .lean(),
    computePatientFlowStages({ dateBucket: todayBucket }),
    computeAppointmentsOverview(todayBucket),
    computeInventoryIntelligence(settings, { includeMovements: false }),
    computeClinicalOperationsSummary(todayBucket),
    computeRecentTables({
      includeTransactions: false,
      includePatientActivity: true,
      includeRegistrations: true,
      limit: 8,
    }),
    computeRecentNotifications({ role: ROLES.RECEPTIONIST, limit: 8 }),
    Payment.aggregate([
      { $match: { status: 'COMPLETED', collectedAt: { $gte: todayStartUtc, $lte: todayEndUtc } } },
      { $lookup: { from: 'invoices', localField: 'invoiceId', foreignField: '_id', as: 'inv' } },
      { $unwind: '$inv' },
      { $match: { 'inv.invoiceCategory': 'REGISTRATION_CONSULTATION' } },
      { $group: { _id: null, count: { $sum: 1 }, total: { $sum: '$amount' } } },
    ]),
    Prescription.find({
      prescriptionStatus: { $ne: 'DRAFT' },
      prescriptionMethod: { $ne: 'EXTERNAL_MANUAL' },
      paymentStatus: { $in: ['UNPAID', 'PARTIALLY_PAID'] },
      dispenseStatus: { $nin: ['DISPENSED', 'CANCELLED', 'EXTERNAL_PHARMACY'] },
    })
      .sort({ issuedAt: -1 })
      .limit(12)
      .populate('patientId', 'patientCode fullName phone')
      .populate('visitId', 'visitNumber tokenNumber status')
      .populate('doctorId', 'username displayName')
      .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
      .lean(),
    Prescription.countDocuments({
      prescriptionStatus: { $ne: 'DRAFT' },
      prescriptionMethod: { $ne: 'EXTERNAL_MANUAL' },
      paymentStatus: 'PAID',
      dispenseStatus: { $in: ['PENDING', 'PARTIALLY_DISPENSED'] },
    }),
    Prescription.countDocuments({
      prescriptionStatus: { $ne: 'DRAFT' },
      dispenseStatus: 'DISPENSED',
      dispensedAt: { $gte: todayStartUtc, $lte: todayEndUtc },
    }),
    Invoice.aggregate([
      {
        $match: {
          invoiceCategory: 'PHARMACY_WALK_IN',
          status: 'PAID',
          createdAt: { $gte: todayStartUtc, $lte: todayEndUtc },
        },
      },
      { $group: { _id: null, count: { $sum: 1 }, total: { $sum: '$totalAmount' } } },
    ]),
    Payment.aggregate([
      { $match: { status: 'COMPLETED', collectedAt: { $gte: todayStartUtc, $lte: todayEndUtc } } },
      { $lookup: { from: 'invoices', localField: 'invoiceId', foreignField: '_id', as: 'inv' } },
      { $unwind: '$inv' },
      { $match: { 'inv.invoiceCategory': { $in: ['PHARMACY', 'PHARMACY_WALK_IN'] } } },
      { $group: { _id: null, count: { $sum: 1 }, total: { $sum: '$amount' } } },
    ]),
    Prescription.find({
      prescriptionStatus: { $ne: 'DRAFT' },
      prescriptionMethod: { $ne: 'EXTERNAL_MANUAL' },
      paymentStatus: { $ne: 'EXTERNAL_PHARMACY' },
      dispenseStatus: { $in: ['PENDING', 'PARTIALLY_DISPENSED'] },
    })
      .sort({ issuedAt: -1 })
      .limit(20)
      .populate('patientId', 'patientCode fullName phone sex ageYears')
      .populate('visitId', 'visitNumber tokenNumber status')
      .populate('doctorId', 'username displayName')
      .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
      .lean(),
    PatientVisit.countDocuments({
      visitDateBucket: todayBucket,
      status: { $ne: VISIT_STATUSES.CANCELLED },
    }),
  ]);

  const activeRxIds = [...new Set([...pendingRxList.map((r) => r._id), ...activeRxList.map((r) => r._id)])];
  const pendingRxItems = activeRxIds.length
    ? await PrescriptionItem.find({ prescriptionId: { $in: activeRxIds } })
        .populate('medicineId', 'sellingPrice unit')
        .lean()
    : [];
  const enrichRxCard = (rx) => {
    const items = pendingRxItems
      .filter((it) => String(it.prescriptionId) === String(rx._id))
      .map((it) => {
        const unitPrice = roundMoney(it.unitPriceSnapshot || it.medicineId?.sellingPrice || 0);
        const lineTotal = roundMoney(unitPrice * Number(it.quantity || 0));
        return { ...it, unitPrice, lineTotal };
      });
    const computedTotal = roundMoney(items.reduce((sum, it) => sum + it.lineTotal, 0));
    const selectedEstimate =
      items.length === 0 && Array.isArray(rx.selectedMedicines) && rx.selectedMedicines.length > 0
        ? roundMoney(
            rx.selectedMedicines.reduce(
              (sum, sm) => sum + Number(sm.sellingPriceAtCheck || 0) * Number(sm.requestedQty || 1),
              0
            )
          )
        : 0;
    return {
      ...rx,
      items,
      totalAmount: roundMoney(rx.invoiceId?.totalAmount ?? (computedTotal > 0 ? computedTotal : selectedEstimate)),
    };
  };
  const prescriptionsAwaitingPayment = pendingRxList.map(enrichRxCard);
  const activePrescriptions = activeRxList.map(enrichRxCard);

  const regPayRow = todayRegPaymentsAgg[0] || { count: 0, total: 0 };
  const walkInRow = walkInSalesAgg[0] || { count: 0, total: 0 };
  const pharmacyPayRow = todayPharmacyPaymentsAgg[0] || { count: 0, total: 0 };

  const unpaidSummaryRow = unpaidInvoicesSummary[0] || { count: 0, totalBalance: 0 };

  return {
    todayRegisteredPatients,
    waitingForOpdCount,
    awaitingPaymentCount,
    pendingLabPaymentsCount,
    recentTransactions,
    pendingPaymentAlerts,
    reportingPolicy,
    activeWindow: {
      preset: win.preset,
      startDate: win.startDate,
      endDate: win.endDate,
      timezone: win.timezone,
    },
    financialStats: {
      currency: settings.currency || 'ETB',
      todayCollectedPayments: todayPaymentsAgg.total,
      todayTransactionsCount: todayPaymentsAgg.count,
      weeklyCollectedPayments: weekPaymentsAgg.total,
      monthlyCollectedPayments: monthPaymentsAgg.total,
      periodCollectedPayments: periodPaymentsAgg.total,
      completedPaymentsCount: periodPaymentsAgg.count,
      pendingPaymentsCount: Number(unpaidSummaryRow.count || 0),
      pendingPaymentsAmount: roundMoney(unpaidSummaryRow.totalBalance || 0),
      todayRegistrationPaymentsCount: Number(regPayRow.count || 0),
      todayRegistrationPaymentsTotal: roundMoney(regPayRow.total || 0),
      newPrescriptionsCount: pendingRxList.length,
      pendingPrescriptionsCount: pendingRxList.length,
      pendingDispensingCount: paidRxAwaitingDispenseCount,
      paidRxAwaitingDispenseCount,
      completedDispensingCount,
      completedVisitsToday: completedTodayCount,
      todayPharmacySalesCount: Number(pharmacyPayRow.count || 0),
      todayPharmacySalesTotal: roundMoney(pharmacyPayRow.total || 0),
      walkInSalesCount: Number(walkInRow.count || 0),
      walkInSalesTotal: roundMoney(walkInRow.total || 0),
      todayVisitsCount,
    },
    prescriptionsAwaitingPayment,
    activePrescriptions,
    dailyTransactionTrends: dailyTrendAgg.map((row) => ({
      date: row._id,
      revenue: roundMoney(row.revenue),
      transactions: Number(row.transactions || 0),
    })),
    commandCenter: {
      currency: settings.currency,
      patientStats: {
        todayRegisteredPatients,
        yesterdayRegisteredPatients,
        weekRegisteredPatients,
        returningVisitsToday,
        waitingForOpdCount,
        inConsultationCount,
        completedTodayCount,
      },
      patientFlowStages,
      appointmentsSummary,
      inventoryAlerts: {
        totalMedicineTypes: inventoryIntelligence.totalMedicineTypes,
        lowStockCount: inventoryIntelligence.lowStockCount,
        outOfStockCount: inventoryIntelligence.outOfStockCount,
        lowStockList: inventoryIntelligence.lowStockList,
      },
      clinicalOperations,
      recentPatientActivity: recentTables.recentPatientActivity,
      recentRegistrations: recentTables.recentRegistrations,
      recentNotifications,
    },
  };
};

export const getBillingPolicy = async () => {
  const settings = await getOrCreateGlobalSettings();
  return {
    clinicNameEn: settings.clinicNameEn,
    clinicNameAm: settings.clinicNameAm,
    currency: settings.currency,
    registrationFee: settings.registrationFee,
    consultationFee: settings.consultationFee,
    allowPartialPayments: settings.allowPartialPayments,
    maxDiscountPercent: settings.maxDiscountPercent,
    enabledPaymentMethods: settings.enabledPaymentMethods,
  };
};

export const createInvoice = async (payload, actor, reqMeta = {}) => {
  const visit = await PatientVisit.findById(payload.visitId);
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit record not found.');
  }

  const settings = await getOrCreateGlobalSettings();
  const computedItems = payload.items.map((item) => {
    const lineTotal = roundMoney(item.quantity * item.unitPrice);
    return {
      ...item,
      lineTotal,
    };
  });

  const subtotalAmount = roundMoney(
    computedItems.reduce((sum, i) => sum + i.lineTotal, 0)
  );
  const discountAmount = roundMoney(payload.discountAmount || 0);

  if (discountAmount > subtotalAmount) {
    throw new ApiError(400, 'INVALID_DISCOUNT', 'Discount cannot exceed subtotal.');
  }

  const maxAllowedDiscount = roundMoney(
    (subtotalAmount * settings.maxDiscountPercent) / 100
  );
  if (discountAmount > maxAllowedDiscount && !['SYSTEM_ADMIN', 'DEVELOPER'].includes(actor.role)) {
    throw new ApiError(
      403,
      'DISCOUNT_LIMIT_EXCEEDED',
      `Discount exceeds authorized maximum (${settings.maxDiscountPercent}%).`
    );
  }

  const totalAmount = roundMoney(subtotalAmount - discountAmount);
  const session = await mongoose.startSession();
  let created = null;

  try {
    await session.withTransaction(async () => {
      const dateBucket = getDateBucket();
      const seq = await getNextSequence(`invoice:${dateBucket}`, session);
      const invoiceNumber = `INV-${formatCompactDate()}-${String(seq).padStart(4, '0')}`;

      const [invoice] = await Invoice.create(
        [
          {
            invoiceNumber,
            visitId: visit._id,
            patientId: visit.patientId,
            invoiceCategory: payload.invoiceCategory,
            subtotalAmount,
            discountAmount,
            totalAmount,
            paidAmount: 0,
            refundedAmount: 0,
            balanceAmount: totalAmount,
            status: totalAmount === 0 ? 'PAID' : 'UNPAID',
            notes: payload.notes || '',
            createdBy: actor._id,
          },
        ],
        { session }
      );

      const items = await InvoiceItem.insertMany(
        computedItems.map((item) => ({
          invoiceId: invoice._id,
          ...item,
        })),
        { session }
      );

      await recordAuditLog({
        actor,
        action: 'INVOICE_CREATED',
        entityType: 'Invoice',
        entityId: invoice._id,
        metadata: {
          invoiceNumber: invoice.invoiceNumber,
          invoiceCategory: invoice.invoiceCategory,
          totalAmount: invoice.totalAmount,
        },
        reqMeta,
      });

      created = { invoice, items };
    });
  } finally {
    await session.endSession();
  }

  return created;
};

export const listInvoices = async ({
  q,
  status = 'ALL',
  category = 'ALL',
  preset,
  datePreset,
  date,
  singleDate,
  startDate,
  endDate,
  dateRanges,
  timezone,
  page = 1,
  limit = 20,
}) => {
  const filter = {};
  const andClauses = [];
  if (status && status !== 'ALL') {
    filter.status = status;
  }
  if (category && category !== 'ALL') {
    filter.invoiceCategory = category;
  }

  const resolvedDates = resolveDateIntervals(
    { preset, datePreset, date, singleDate, startDate, endDate, dateRanges, timezone },
    { defaultPreset: null }
  );
  const dateClause = buildDateIntervalsMongoClause(resolvedDates, ['createdAt']);
  if (dateClause) {
    andClauses.push(dateClause);
  }

  if (q) {
    const trimmed = q.trim();
    const regex = new RegExp(escapeRegex(trimmed), 'i');
    const matchingPatients = await Patient.find({
      $or: [{ patientCode: regex }, { fullName: regex }, { phone: regex }],
    })
      .select('_id')
      .lean();
    andClauses.push({
      $or: [
        { invoiceNumber: regex },
        { patientId: { $in: matchingPatients.map((p) => p._id) } },
      ],
    });
  }

  if (andClauses.length === 1) {
    Object.assign(filter, andClauses[0]);
  } else if (andClauses.length > 1) {
    filter.$and = andClauses;
  }

  const skip = (page - 1) * limit;
  const [invoices, total] = await Promise.all([
    Invoice.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('patientId', 'patientCode fullName phone')
      .populate('visitId', 'visitNumber tokenNumber status')
      .lean(),
    Invoice.countDocuments(filter),
  ]);

  const usInvoiceIds = invoices
    .filter((inv) => inv.invoiceCategory === 'ULTRASOUND')
    .map((inv) => inv._id);
  const admInvoiceIds = invoices
    .filter((inv) => inv.invoiceCategory === 'BED_ADMISSION')
    .map((inv) => inv._id);
  let enrichedInvoices = invoices;
  if (usInvoiceIds.length > 0 || admInvoiceIds.length > 0) {
    const [usReqs, admDocs] = await Promise.all([
      usInvoiceIds.length > 0
        ? UltrasoundRequest.find({ invoiceId: { $in: usInvoiceIds } })
            .populate('requestedBy', 'username displayName')
            .lean()
        : Promise.resolve([]),
      admInvoiceIds.length > 0
        ? Admission.find({ invoiceId: { $in: admInvoiceIds } })
            .populate('admittingDoctorId', 'username displayName')
            .lean()
        : Promise.resolve([]),
    ]);
    const usByInvoiceId = new Map(usReqs.map((r) => [String(r.invoiceId), r]));
    const admByInvoiceId = new Map(admDocs.map((a) => [String(a.invoiceId), a]));
    enrichedInvoices = invoices.map((inv) => {
      if (inv.invoiceCategory === 'ULTRASOUND') {
        return { ...inv, ultrasoundRequest: usByInvoiceId.get(String(inv._id)) || null };
      }
      if (inv.invoiceCategory === 'BED_ADMISSION') {
        return { ...inv, admission: admByInvoiceId.get(String(inv._id)) || null };
      }
      return inv;
    });
  }

  return {
    invoices: enrichedInvoices,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

export const getInvoiceDetails = async (invoiceId) => {
  const invoice = await Invoice.findById(invoiceId)
    .populate('patientId', 'patientCode fullName sex phone address')
    .populate('visitId', 'visitNumber tokenNumber status visitDateBucket')
    .populate('createdBy', 'username displayName')
    .lean();

  if (!invoice) {
    throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
  }

  const [items, payments, refunds, rawTransfer, admissionDoc] = await Promise.all([
    InvoiceItem.find({ invoiceId }).lean(),
    Payment.find({ invoiceId })
      .sort({ collectedAt: -1 })
      .populate('collectedBy', 'username displayName')
      .populate('receiptId', 'receiptNumber issuedAt')
      .lean(),
    Refund.find({ invoiceId })
      .sort({ processedAt: -1 })
      .populate('approvedBy', 'username displayName')
      .lean(),
    findAuthoritativePaymentTransferForInvoice(invoice),
    invoice.invoiceCategory === 'BED_ADMISSION'
      ? Admission.findOne({ invoiceId })
          .populate('admittingDoctorId', 'username displayName')
          .lean()
      : Promise.resolve(null),
  ]);

  const paymentTransfer = rawTransfer
    ? {
        ...rawTransfer,
        ...buildTransferPaymentContext(rawTransfer, invoice),
      }
    : null;
  const authoritativeAmount = roundMoney(
    Math.max(0, Number(invoice.totalAmount || 0) - Number(invoice.paidAmount || 0))
  );
  const isAmountLocked = Boolean(
    ['UNPAID', 'PARTIALLY_PAID'].includes(invoice.status) &&
      (paymentTransfer?.isPaymentLocked ||
        ['ULTRASOUND', 'LABORATORY', 'PHARMACY', 'REGISTRATION_CONSULTATION', 'BED_ADMISSION'].includes(
          invoice.invoiceCategory
        ))
  );

  return {
    invoice,
    items,
    payments,
    refunds,
    admission: admissionDoc || null,
    paymentTransfer,
    isAmountLocked,
    authoritativeAmount,
  };
};

export const confirmPayment = async (payload, idempotencyKey, actor, reqMeta = {}) => {
  const existingPayment = await Payment.findOne({ idempotencyKey })
    .populate('receiptId')
    .lean();

  if (existingPayment) {
    const invoice = await Invoice.findById(existingPayment.invoiceId).lean();
    return {
      payment: existingPayment,
      invoice,
      receipt: existingPayment.receiptId,
      idempotentReplay: true,
    };
  }

  const settings = await getOrCreateGlobalSettings();
  const method = payload.paymentMethod.trim().toUpperCase();
  if (!settings.enabledPaymentMethods.includes(method)) {
    throw new ApiError(
      400,
      'PAYMENT_METHOD_DISABLED',
      `Payment method "${method}" is not enabled in clinic configuration.`
    );
  }

  const session = await mongoose.startSession();
  let result = null;
  let tamperAuditPayload = null;

  try {
    await session.withTransaction(async () => {
      const invoice = await Invoice.findById(payload.invoiceId).session(session);
      if (!invoice) {
        throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
      }

      if (['PAID', 'VOIDED', 'REFUNDED'].includes(invoice.status)) {
        throw new ApiError(
          409,
          'INVOICE_NOT_PAYABLE',
          `Invoice ${invoice.invoiceNumber} has status ${invoice.status} and cannot accept payments.`
        );
      }

      if (invoice.invoiceCategory === 'ULTRASOUND') {
        const checkUsReq = await UltrasoundRequest.findOne({ invoiceId: invoice._id }).session(session);
        if (checkUsReq && checkUsReq.status === 'CANCELLED') {
          throw new ApiError(
            409,
            'ULTRASOUND_REQUEST_CANCELLED',
            `Ultrasound request ${checkUsReq.requestNumber} has been cancelled and cannot be paid.`
          );
        }
      }

      const remainingBalance = roundMoney(invoice.totalAmount - invoice.paidAmount);
      const paymentAmount = roundMoney(payload.amount);

      if (paymentAmount <= 0) {
        throw new ApiError(400, 'INVALID_PAYMENT_AMOUNT', 'Payment amount must be positive.');
      }

      const authoritativeTransfer = await findAuthoritativePaymentTransferForInvoice(
        invoice,
        session
      );
      const transferLockActive = Boolean(authoritativeTransfer);

      if (
        actor.role === ROLES.RECEPTIONIST &&
        transferLockActive &&
        paymentAmount !== remainingBalance
      ) {
        tamperAuditPayload = {
          entityId: invoice._id,
          metadata: {
            invoiceNumber: invoice.invoiceNumber,
            invoiceCategory: invoice.invoiceCategory,
            attemptedAmount: paymentAmount,
            authoritativeAmount: remainingBalance,
            currency: settings.currency,
            transferId: String(authoritativeTransfer._id),
            transferReason: authoritativeTransfer.reason,
          },
        };
        throw new ApiError(
          403,
          'PAYMENT_AMOUNT_LOCKED',
          `Payment amount is locked by the sending department (${remainingBalance.toFixed(2)} ${settings.currency}). Attempted amount (${paymentAmount.toFixed(2)} ${settings.currency}) was rejected.`
        );
      }

      if (paymentAmount > remainingBalance) {
        throw new ApiError(
          409,
          'OVERPAYMENT_BLOCKED',
          `Payment amount (${paymentAmount}) exceeds remaining invoice balance (${remainingBalance}).`
        );
      }

      if (!settings.allowPartialPayments && paymentAmount < remainingBalance) {
        throw new ApiError(
          409,
          'PARTIAL_PAYMENT_NOT_ALLOWED',
          `Clinic financial policy requires full balance payment (${remainingBalance} ${settings.currency}).`
        );
      }

      const [patient, items] = await Promise.all([
        invoice.patientId ? Patient.findById(invoice.patientId).session(session) : null,
        InvoiceItem.find({ invoiceId: invoice._id }).session(session),
      ]);

      const dateBucket = getDateBucket();
      const compactDate = formatCompactDate();
      const [paySeq, rcpSeq] = await Promise.all([
        getNextSequence(`payment:${dateBucket}`, session),
        getNextSequence(`receipt:${dateBucket}`, session),
      ]);

      const paymentNumber = `PAY-${compactDate}-${String(paySeq).padStart(4, '0')}`;
      const receiptNumber = `RCP-${compactDate}-${String(rcpSeq).padStart(4, '0')}`;
      const now = new Date();

      const newPaidAmount = roundMoney(invoice.paidAmount + paymentAmount);
      const newBalance = roundMoney(invoice.totalAmount - newPaidAmount);
      const newStatus = newBalance === 0 ? 'PAID' : 'PARTIALLY_PAID';

      const [payment] = await Payment.create(
        [
          {
            paymentNumber,
            invoiceId: invoice._id,
            visitId: invoice.visitId,
            patientId: invoice.patientId,
            amount: paymentAmount,
            paymentMethod: method,
            externalTransactionRef: payload.externalTransactionRef || '',
            status: 'COMPLETED',
            collectedBy: actor._id,
            collectedAt: now,
            idempotencyKey,
            notes: payload.notes || '',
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
        invoiceNumber: invoice.invoiceNumber,
        invoiceCategory: invoice.invoiceCategory,
        patientCode: patient?.patientCode || 'WALK-IN',
        patientName: patient?.fullName || invoice.walkInCustomerName || 'Walk-in Customer',
        items: items.map((i) => ({
          descriptionEn: i.descriptionEn,
          descriptionAm: i.descriptionAm,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          lineTotal: i.lineTotal,
        })),
        subtotalAmount: invoice.subtotalAmount,
        discountAmount: invoice.discountAmount,
        totalAmount: invoice.totalAmount,
        amountPaidNow: paymentAmount,
        totalPaidToDate: newPaidAmount,
        balanceRemaining: newBalance,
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
            patientId: invoice.patientId,
            issuedBy: actor._id,
            issuedAt: now,
            snapshotData,
          },
        ],
        { session }
      );

      payment.receiptId = receipt._id;
      await payment.save({ session });

      invoice.paidAmount = newPaidAmount;
      invoice.balanceAmount = newBalance;
      invoice.status = newStatus;
      if (invoice.invoiceCategory === 'BED_ADMISSION') {
        const admDoc = await Admission.findOne({ invoiceId: invoice._id }).session(session);
        if (admDoc) {
          admDoc.amountPaid = roundMoney(invoice.paidAmount);
          admDoc.remainingBalance = roundMoney(invoice.balanceAmount);
          if (newStatus === 'PAID') {
            admDoc.paymentStatus = ADMISSION_PAYMENT_STATUSES.PAID;
            if (
              [ADMISSION_STATUSES.ADMITTED, ADMISSION_STATUSES.PAYMENT_PENDING].includes(
                admDoc.admissionStatus
              )
            ) {
              admDoc.admissionStatus = ADMISSION_STATUSES.PAID;
            }
          } else if (invoice.paidAmount > 0) {
            admDoc.paymentStatus = ADMISSION_PAYMENT_STATUSES.PARTIALLY_PAID;
          }
          admDoc.statusHistory.push({
            status: admDoc.admissionStatus,
            paymentStatus: admDoc.paymentStatus,
            changedBy: actor._id,
            changedAt: now,
            note: `Bed admission payment collected at Reception (${paymentNumber} — ${paymentAmount.toFixed(2)} ${admDoc.currencySnapshot}, Balance: ${admDoc.remainingBalance.toFixed(2)})`,
          });
          await admDoc.save({ session });

          if (newStatus === 'PAID' && invoice.visitId) {
            const visitDoc = await PatientVisit.findById(invoice.visitId).session(session);
            if (visitDoc && visitDoc.status === VISIT_STATUSES.ADMISSION_PAYMENT_PENDING) {
              visitDoc.status = VISIT_STATUSES.ADMITTED;
              visitDoc.statusHistory.push({
                status: VISIT_STATUSES.ADMITTED,
                changedBy: actor._id,
                changedAt: now,
                note: `Bed admission payment settled (${paymentNumber}) — ready for discharge confirmation`,
              });
              await visitDoc.save({ session });
            }
          }
        }
      }

      if (newStatus === 'PAID') {
        invoice.paidAt = now;
      }
      await invoice.save({ session });

      if (invoice.invoiceCategory === 'BED_ADMISSION') {
        const admDoc = await Admission.findOne({ invoiceId: invoice._id }).session(session);
        if (admDoc) {
          admDoc.amountPaid = roundMoney(invoice.paidAmount);
          admDoc.remainingBalance = roundMoney(invoice.balanceAmount);
          if (newStatus === 'PAID') {
            admDoc.paymentStatus = ADMISSION_PAYMENT_STATUSES.PAID;
            if (
              [ADMISSION_STATUSES.ADMITTED, ADMISSION_STATUSES.PAYMENT_PENDING].includes(
                admDoc.admissionStatus
              )
            ) {
              admDoc.admissionStatus = ADMISSION_STATUSES.PAID;
            }
          } else if (invoice.paidAmount > 0) {
            admDoc.paymentStatus = ADMISSION_PAYMENT_STATUSES.PARTIALLY_PAID;
          }
          admDoc.statusHistory.push({
            status: admDoc.admissionStatus,
            paymentStatus: admDoc.paymentStatus,
            changedBy: actor._id,
            changedAt: now,
            note: `Bed admission payment collected at Reception (${paymentNumber} — ${paymentAmount.toFixed(2)} ${admDoc.currencySnapshot}, Balance: ${admDoc.remainingBalance.toFixed(2)})`,
          });
          await admDoc.save({ session });

          if (newStatus === 'PAID' && invoice.visitId) {
            const visitDoc = await PatientVisit.findById(invoice.visitId).session(session);
            if (visitDoc && visitDoc.status === VISIT_STATUSES.ADMISSION_PAYMENT_PENDING) {
              visitDoc.status = VISIT_STATUSES.ADMITTED;
              visitDoc.statusHistory.push({
                status: VISIT_STATUSES.ADMITTED,
                changedBy: actor._id,
                changedAt: now,
                note: `Bed admission payment settled (${paymentNumber}) — ready for discharge confirmation`,
              });
              await visitDoc.save({ session });
            }
          }
        }
      }

      if (newStatus === 'PAID') {
        if (invoice.invoiceCategory === 'LABORATORY') {
          const labReq = await LaboratoryRequest.findOne({ invoiceId: invoice._id }).session(session);
          if (labReq) {
            labReq.paymentStatus = 'PAID';
            if (['REQUESTED', 'AWAITING_PAYMENT'].includes(labReq.workflowStatus)) {
              labReq.workflowStatus = 'PAYMENT_CONFIRMED';
            }
            await labReq.save({ session });
            await LaboratoryRequestItem.updateMany(
              { labRequestId: labReq._id, itemStatus: 'PENDING_PAYMENT' },
              { $set: { itemStatus: 'READY_FOR_SAMPLE' } },
              { session }
            );
            await PatientVisit.findByIdAndUpdate(
              invoice.visitId,
              {
                $set: { status: VISIT_STATUSES.LAB_PAYMENT_CONFIRMED },
                $push: {
                  statusHistory: {
                    status: VISIT_STATUSES.LAB_PAYMENT_CONFIRMED,
                    changedBy: actor._id,
                    changedAt: now,
                    note: `Lab payment confirmed (${paymentNumber})`,
                  },
                },
              },
              { session }
            );
          }
        } else if (invoice.invoiceCategory === 'PHARMACY') {
          const rx = await Prescription.findOne({ invoiceId: invoice._id }).session(session);
          if (rx) {
            rx.paymentStatus = 'PAID';
            rx.workflowStatus = 'PAID';
            if (!Array.isArray(rx.history)) rx.history = [];
            rx.history.push({
              action: 'PAYMENT_CONFIRMED',
              status: 'PAID',
              actorId: actor?._id || null,
              actorName: actor?.displayName || actor?.username || 'Cashier',
              actorRole: actor?.role || '',
              timestamp: now,
              note: `Pharmacy invoice ${invoice.invoiceNumber} paid in full.`,
              meta: { invoiceId: invoice._id.toString(), invoiceNumber: invoice.invoiceNumber },
            });
            await rx.save({ session });
            await PrescriptionItem.updateMany(
              { prescriptionId: rx._id, itemStatus: 'PENDING_PAYMENT' },
              { $set: { itemStatus: 'READY_TO_DISPENSE' } },
              { session }
            );
            const visitDoc = await PatientVisit.findById(invoice.visitId).session(session);
            if (
              visitDoc &&
              ![
                VISIT_STATUSES.PHARMACY_PAYMENT_CONFIRMED,
                VISIT_STATUSES.DISPENSING,
                VISIT_STATUSES.COMPLETED,
                VISIT_STATUSES.CANCELLED,
                VISIT_STATUSES.EXPIRED,
              ].includes(visitDoc.status)
            ) {
              visitDoc.status = VISIT_STATUSES.PHARMACY_PAYMENT_CONFIRMED;
              visitDoc.queueStatus = QUEUE_STATUSES.COMPLETED;
              visitDoc.statusHistory.push({
                status: VISIT_STATUSES.PHARMACY_PAYMENT_CONFIRMED,
                changedBy: actor._id,
                changedAt: now,
                note: `Pharmacy payment confirmed (${paymentNumber}) — moved from active queue to dispensing.`,
              });
              await visitDoc.save({ session });
            } else if (visitDoc && visitDoc.queueStatus !== QUEUE_STATUSES.COMPLETED && [VISIT_STATUSES.PHARMACY_PAYMENT_CONFIRMED, VISIT_STATUSES.DISPENSING, VISIT_STATUSES.COMPLETED].includes(visitDoc.status)) {
              visitDoc.queueStatus = QUEUE_STATUSES.COMPLETED;
              await visitDoc.save({ session });
            }
          }
        } else if (invoice.invoiceCategory === 'ULTRASOUND') {
          const usReq = await UltrasoundRequest.findOne({ invoiceId: invoice._id }).session(session);
          if (usReq) {
            usReq.paymentStatus = 'PAID';
            usReq.status = 'PAID';
            usReq.examinationStatus = 'READY_FOR_EXAMINATION';
            usReq.paidAt = now;
            if (Array.isArray(usReq.statusHistory)) {
              usReq.statusHistory.push({
                status: 'PAID',
                examinationStatus: 'READY_FOR_EXAMINATION',
                paymentStatus: 'PAID',
                changedBy: actor._id,
                changedAt: now,
                note: `Payment confirmed at Reception (${paymentNumber} — ${paymentAmount.toFixed(2)} ETB)`,
              });
            }
            await usReq.save({ session });
            const visitDoc = await PatientVisit.findById(invoice.visitId).session(session);
            if (visitDoc && visitDoc.status === VISIT_STATUSES.ULTRASOUND_PAYMENT_PENDING) {
              visitDoc.status = VISIT_STATUSES.ULTRASOUND_READY;
              visitDoc.statusHistory.push({
                status: VISIT_STATUSES.ULTRASOUND_READY,
                changedBy: actor._id,
                changedAt: now,
                note: `Ultrasound payment confirmed (${paymentNumber} — ${paymentAmount.toFixed(2)} ETB)`,
              });
              await visitDoc.save({ session });
            }
          }
        }
      }

      await recordAuditLog({
        actor,
        action: 'PAYMENT_CONFIRMED',
        entityType: 'Payment',
        entityId: payment._id,
        metadata: {
          paymentNumber,
          receiptNumber,
          invoiceNumber: invoice.invoiceNumber,
          amount: paymentAmount,
          paymentMethod: method,
          invoiceStatus: newStatus,
        },
        reqMeta,
      });

      result = {
        payment: payment.toObject(),
        invoice: invoice.toObject(),
        receipt: receipt.toObject(),
        idempotentReplay: false,
      };
    });
  } catch (err) {
    if (tamperAuditPayload) {
      await recordAuditLog({
        actor,
        action: 'PAYMENT_AMOUNT_TAMPER_BLOCKED',
        entityType: 'Invoice',
        entityId: tamperAuditPayload.entityId,
        status: 'FAILURE',
        metadata: tamperAuditPayload.metadata,
        reqMeta,
      }).catch(() => {});
    }
    throw err;
  } finally {
    await session.endSession();
  }

  if (result?.invoice?.status === 'PAID') {
    const paidInvIdStr = String(result.invoice._id);
    const paidAtNow = new Date();
    const matchTransferOr = [
      { entityType: 'Invoice', entityId: paidInvIdStr },
      { 'metadata.invoiceId': paidInvIdStr },
    ];
    if (result.invoice.invoiceCategory === 'ULTRASOUND') {
      const paidUs = await UltrasoundRequest.findOne({ invoiceId: result.invoice._id })
        .select('_id')
        .lean();
      if (paidUs?._id) {
        matchTransferOr.push({ entityType: 'UltrasoundRequest', entityId: String(paidUs._id) });
      }
    } else if (result.invoice.invoiceCategory === 'PHARMACY') {
      const paidRx = await Prescription.findOne({ invoiceId: result.invoice._id })
        .select('_id')
        .lean();
      if (paidRx?._id) {
        matchTransferOr.push(
          { entityType: 'Prescription', entityId: String(paidRx._id) },
          { 'metadata.prescriptionId': String(paidRx._id) }
        );
      }
    } else if (result.invoice.invoiceCategory === 'BED_ADMISSION') {
      const paidAdm = await Admission.findOne({ invoiceId: result.invoice._id })
        .select('_id admissionNumber admittingDoctorId roomNumberSnapshot bedNumberSnapshot visitId patientId')
        .lean();
      if (paidAdm?._id) {
        matchTransferOr.push({ entityType: 'Admission', entityId: String(paidAdm._id) });
        const ioNow = getIO();
        if (ioNow) {
          ioNow.emit('admission:paid', {
            admissionId: String(paidAdm._id),
            admissionNumber: paidAdm.admissionNumber,
            visitId: String(paidAdm.visitId),
            invoiceId: String(result.invoice._id),
            paymentStatus: 'PAID',
          });
          ioNow.emit('admission:updated', {
            admissionId: String(paidAdm._id),
            visitId: String(paidAdm.visitId),
            admissionStatus: ADMISSION_STATUSES.PAID,
            paymentStatus: ADMISSION_PAYMENT_STATUSES.PAID,
          });
        }
        await dispatchNotification({
          recipientUserId: paidAdm.admittingDoctorId || null,
          recipientRole: ROLES.OPD_DOCTOR,
          type: 'PAYMENT',
          severity: 'INFO',
          titleEn: `Bed Admission Paid: ${paidAdm.admissionNumber}`,
          titleAm: `የአልጋ ቆይታ ክፍያ ተፈጽሟል: ${paidAdm.admissionNumber}`,
          messageEn: `Room ${paidAdm.roomNumberSnapshot}, Bed ${paidAdm.bedNumberSnapshot} payment confirmed (${result.receipt?.receiptNumber || result.payment?.paymentNumber}). Ready for discharge confirmation.`,
          messageAm: `የአልጋ ቆይታ ክፍያ ተጠናቋል። ታካሚውን ማሰናበት ይችላሉ።`,
          entityType: 'Admission',
          entityId: paidAdm._id,
          relatedPatientId: paidAdm.patientId,
          relatedVisitId: paidAdm.visitId,
          targetRoute: `/opd/consultation/${paidAdm.visitId}?tab=admission`,
          sourceDepartment: 'RECEPTION',
          dedupeKey: `adm-paid-notif:${paidAdm._id}:${result.payment._id}`,
        });
      }
    }
    await PatientTransferEvent.updateMany(
      {
        toRole: ROLES.RECEPTIONIST,
        $or: matchTransferOr,
      },
      {
        $set: {
          isNewArrival: false,
          workflowStatus: 'PAID',
          acknowledgedAt: paidAtNow,
          acknowledgedBy: actor._id,
          'metadata.requiresPayment': false,
          'metadata.paidAt': paidAtNow.toISOString(),
        },
      }
    );
    await Notification.updateMany(
      {
        recipientRole: ROLES.RECEPTIONIST,
        type: 'PAYMENT',
        isRead: false,
        severity: 'WARNING',
        $or: [
          { entityType: 'Invoice', entityId: String(result.invoice._id) },
          ...(result.invoice.visitId
            ? [
                { entityType: 'PatientVisit', relatedVisitId: result.invoice.visitId },
                { relatedVisitId: result.invoice.visitId, targetRoute: { $regex: String(result.invoice._id) } },
              ]
            : []),
        ],
      },
      { $set: { isRead: true, readAt: new Date() } }
    );
  }

  const io = getIO();
  const isFreshCommit = Boolean(result && !result.idempotentReplay);
  const category = result?.invoice?.invoiceCategory;

  let labReq = null;
  let labItems = [];
  let usReq = null;
  let patientDoc = null;
  let visitDoc = null;
  let adminUsers = [];

  if (isFreshCommit) {
    const baseQueries = [
      result.invoice.patientId
        ? Patient.findById(result.invoice.patientId).select('_id patientCode fullName').lean()
        : Promise.resolve(null),
      result.invoice.visitId
        ? PatientVisit.findById(result.invoice.visitId).select('_id visitNumber status assignedDoctorId').lean()
        : Promise.resolve(null),
    ];

    if (category === 'LABORATORY') {
      baseQueries.push(
        LaboratoryRequest.findOne({ invoiceId: result.invoice._id })
          .select('_id requestNumber workflowStatus paymentStatus orderedByDoctorId departmentTypes')
          .populate('orderedByDoctorId', '_id role displayName')
          .lean()
      );
      [patientDoc, visitDoc, labReq] = await Promise.all(baseQueries);
      if (labReq?._id) {
        labItems = await LaboratoryRequestItem.find({ labRequestId: labReq._id })
          .select('testNameSnapshotEn departmentTypeSnapshot')
          .lean();
      }
    } else if (category === 'ULTRASOUND') {
      baseQueries.push(
        UltrasoundRequest.findOne({ invoiceId: result.invoice._id })
          .select('_id requestNumber examinationType feeAmount paidAt requestedBy consultationId')
          .populate('requestedBy', '_id role displayName')
          .lean(),
        User.find({ role: ROLES.SYSTEM_ADMIN, isActive: true }).select('_id').lean()
      );
      [patientDoc, visitDoc, usReq, adminUsers] = await Promise.all(baseQueries);
    } else {
      [patientDoc, visitDoc] = await Promise.all(baseQueries);
    }
  }

  let paymentEventPayload = null;

  if (isFreshCommit) {
    const labDepartmentTypes =
      labReq?.departmentTypes?.length
        ? labReq.departmentTypes
        : [...new Set(labItems.map((it) => it.departmentTypeSnapshot).filter(Boolean))];
    const orderedByDoctorId =
      labReq?.orderedByDoctorId?._id ||
      labReq?.orderedByDoctorId ||
      usReq?.requestedBy?._id ||
      usReq?.requestedBy ||
      null;
    const orderedByDoctorRole =
      labReq?.orderedByDoctorId?.role || usReq?.requestedBy?.role || null;
    const investigationNames =
      category === 'LABORATORY' && labItems.length > 0
        ? labItems.map((it) => it.testNameSnapshotEn).filter(Boolean)
        : category === 'ULTRASOUND' && usReq?.examinationType
          ? [usReq.examinationType]
          : (result.receipt?.snapshotData?.items || [])
              .map((it) => it.descriptionEn)
              .filter(Boolean);

    paymentEventPayload = {
      eventId: `pay:${result.payment._id.toString()}`,
      paymentId: result.payment._id.toString(),
      paymentNumber: result.payment.paymentNumber,
      invoiceId: result.invoice._id.toString(),
      invoiceNumber: result.invoice.invoiceNumber,
      category,
      invoiceCategory: category,
      status: result.invoice.status,
      paymentStatus: result.invoice.status,
      amountPaid: Number(result.payment.amount || 0),
      totalPaid: Number(result.invoice.paidAmount || 0),
      totalAmount: Number(result.invoice.totalAmount || 0),
      balanceAmount: Number(result.invoice.balanceAmount || 0),
      currency: result.receipt?.snapshotData?.currency || 'ETB',
      paidAt: result.payment.collectedAt || result.invoice.paidAt || new Date(),
      patientId: result.invoice.patientId ? String(result.invoice.patientId) : null,
      patientName: patientDoc?.fullName || result.receipt?.snapshotData?.patientName || 'Patient',
      patientCode: patientDoc?.patientCode || result.receipt?.snapshotData?.patientCode || '',
      visitId: result.invoice.visitId ? String(result.invoice.visitId) : null,
      visitNumber: visitDoc?.visitNumber || '',
      assignedDoctorId: visitDoc?.assignedDoctorId ? String(visitDoc.assignedDoctorId) : null,
      labRequestId: labReq?._id ? String(labReq._id) : null,
      labRequestNumber: labReq?.requestNumber || '',
      labWorkflowStatus: labReq?.workflowStatus || null,
      departmentTypes: labDepartmentTypes,
      orderedByDoctorId: orderedByDoctorId ? String(orderedByDoctorId) : null,
      orderedByDoctorRole: orderedByDoctorRole || null,
      ultrasoundRequestId: usReq?._id ? String(usReq._id) : null,
      ultrasoundRequestNumber: usReq?.requestNumber || '',
      examinationType: usReq?.examinationType || '',
      investigationNames,
    };
  }

  if (io && isFreshCommit && paymentEventPayload) {
    const orderedByDoctorId = paymentEventPayload.orderedByDoctorId;

    const emitToRooms = (rooms, eventName, payload) => {
      if (typeof io.to === 'function') {
        io.to(rooms).emit(eventName, payload);
      } else {
        io.emit(eventName, payload);
      }
    };

    if (category === 'LABORATORY') {
      const rooms = [
        `role:${ROLES.LABORATORY}`,
        `role:${ROLES.SYSTEM_ADMIN}`,
        `role:${ROLES.RECEPTIONIST}`,
        `role:${ROLES.OPD_DOCTOR}`,
      ];
      if (orderedByDoctorId) {
        rooms.push(`user:${String(orderedByDoctorId)}`);
      }
      emitToRooms(rooms, 'payment:confirmed', paymentEventPayload);
      emitToRooms(rooms, 'queue:updated', {
        visitId: paymentEventPayload.visitId,
        labRequestId: paymentEventPayload.labRequestId,
      });
    } else if (category === 'ULTRASOUND') {
      const rooms = [
        `role:${ROLES.SYSTEM_ADMIN}`,
        `role:${ROLES.RECEPTIONIST}`,
        `role:${ROLES.OPD_DOCTOR}`,
      ];
      if (orderedByDoctorId) {
        rooms.push(`user:${String(orderedByDoctorId)}`);
      }
      emitToRooms(rooms, 'payment:confirmed', paymentEventPayload);
    } else {
      const rooms = [`role:${ROLES.SYSTEM_ADMIN}`, `role:${ROLES.RECEPTIONIST}`];
      if (category === 'REGISTRATION' || category === 'PHARMACY') {
        rooms.push(`role:${ROLES.OPD_DOCTOR}`);
      }
      emitToRooms(rooms, 'payment:confirmed', paymentEventPayload);
      if (category === 'PHARMACY') {
        emitToRooms(rooms, 'queue:updated', {
          action: 'PHARMACY_PAYMENT_CONFIRMED',
          visitId: paymentEventPayload.visitId,
          invoiceId: paymentEventPayload.invoiceId,
        });
        emitToRooms(rooms, 'pharmacy:prescription_paid', {
          visitId: paymentEventPayload.visitId,
          invoiceId: paymentEventPayload.invoiceId,
          paymentNumber: paymentEventPayload.paymentNumber,
        });
        emitToRooms(rooms, 'transfer:acknowledged', {
          visitId: paymentEventPayload.visitId,
          toRole: ROLES.RECEPTIONIST,
          toDepartment: 'RECEPTION',
        });
      }
    }
  }

  if (isFreshCommit && result?.invoice?.status === 'PAID') {
    if (category === 'LABORATORY') {
      const labDeptTypes =
        labReq?.departmentTypes?.length
          ? labReq.departmentTypes
          : [...new Set(labItems.map((it) => it.departmentTypeSnapshot).filter(Boolean))];
      const investigationLabel =
        labItems.length > 0
          ? labItems.map((it) => it.testNameSnapshotEn).filter(Boolean).join(', ')
          : labDeptTypes.includes('RADIOLOGY') && !labDeptTypes.includes('LABORATORY')
            ? 'radiology investigation'
            : 'laboratory investigation';
      const paidAmountText = `${Number(result.payment.amount || 0).toFixed(2)} ${result.receipt?.snapshotData?.currency || 'ETB'}`;
      const patientNameText = patientDoc?.fullName || result.receipt?.snapshotData?.patientName || 'Patient';
      const patientCodeText = patientDoc?.patientCode || result.receipt?.snapshotData?.patientCode || '';
      const orderedByDoctorId = labReq?.orderedByDoctorId?._id || labReq?.orderedByDoctorId || null;
      const orderedByDoctorRole = labReq?.orderedByDoctorId?.role || ROLES.OPD_DOCTOR;

      const notificationMeta = {
        ...paymentEventPayload,
        serviceCategory: category,
      };

      await dispatchNotification({
        recipientRole: ROLES.LABORATORY,
        type: 'PAYMENT',
        titleEn: `Lab Payment Confirmed — Ready for Sample Collection${labReq ? ` (${labReq.requestNumber})` : ''}`,
        titleAm: `የላቦራቶሪ ክፍያ ተረጋግጧል — ናሙና መውሰድ ተፈቅዷል`,
        messageEn: `Invoice ${result.invoice.invoiceNumber} is PAID (${paidAmountText}) for ${patientNameText}${patientCodeText ? ` (${patientCodeText})` : ''}. Sample collection and testing are authorized.`,
        messageAm: `ኢንቮይስ ${result.invoice.invoiceNumber} ተከፍሏል። ናሙና መሰብሰብ ይቻላል።`,
        severity: 'INFO',
        entityType: labReq ? 'LaboratoryRequest' : 'Invoice',
        entityId: labReq ? labReq._id : result.invoice._id,
        relatedPatientId: result.invoice.patientId,
        relatedVisitId: result.invoice.visitId,
        targetRoute: labReq
          ? `/lab/requests/${labReq._id}?patientId=${result.invoice.patientId}&visitId=${result.invoice.visitId}`
          : '/lab/samples',
        sourceDepartment: 'RECEPTION',
        metadata: notificationMeta,
        dedupeKey: `pay-lab:${result.invoice._id}`,
      });

      await dispatchNotification({
        recipientUserId: orderedByDoctorId || undefined,
        recipientRole: orderedByDoctorRole || ROLES.OPD_DOCTOR,
        type: 'PAYMENT',
        titleEn: `Lab Payment Confirmed — ${patientNameText}${labReq ? ` (${labReq.requestNumber})` : ` (${result.invoice.invoiceNumber})`}`,
        titleAm: `የላቦራቶሪ ክፍያ ተረጋግጧል — ${patientNameText}`,
        messageEn: `Patient ${patientNameText}${patientCodeText ? ` (${patientCodeText})` : ''} paid ${paidAmountText} for ${investigationLabel}. Status: PAID.`,
        messageAm: `${patientNameText} ${paidAmountText} ለምርመራ ከፍለዋል። ሁኔታ: ተከፍሏል።`,
        severity: 'INFO',
        entityType: labReq ? 'LaboratoryRequest' : 'Invoice',
        entityId: labReq ? labReq._id : result.invoice._id,
        relatedPatientId: result.invoice.patientId,
        relatedVisitId: result.invoice.visitId,
        targetRoute: `/opd/consultation/${result.invoice.visitId}?tab=investigations`,
        sourceDepartment: 'RECEPTION',
        metadata: notificationMeta,
        dedupeKey: `pay-lab-opd:${result.invoice._id}:${orderedByDoctorId || 'opd'}`,
      });

      await PatientTransferEvent.updateMany(
        {
          toRole: ROLES.LABORATORY,
          visitId: result.invoice.visitId,
          workflowStatus: 'PENDING_PAYMENT',
          isNewArrival: true,
        },
        { $set: { isNewArrival: false, acknowledgedAt: new Date(), acknowledgedBy: actor._id } }
      );
      await recordPatientTransfer({
        patientId: result.invoice.patientId,
        visitId: result.invoice.visitId,
        fromDepartment: 'RECEPTION',
        toDepartment: 'LABORATORY',
        toRole: ROLES.LABORATORY,
        fromUserId: actor._id,
        reason: `Lab payment confirmed (${result.invoice.invoiceNumber}) — sample collection authorized`,
        workflowStatus: 'WAITING',
        targetRoute: labReq
          ? `/lab/requests/${labReq._id}?patientId=${result.invoice.patientId}&visitId=${result.invoice.visitId}`
          : '/lab/samples',
        entityType: labReq ? 'LaboratoryRequest' : 'Invoice',
        entityId: String(labReq ? labReq._id : result.invoice._id),
        dedupeKey: `transfer-pay-lab-ok:${result.invoice._id}`,
      });
    } else if (category === 'PHARMACY') {
      const rxDoc = await Prescription.findOne({ invoiceId: result.invoice._id })
        .select('_id prescriptionNumber')
        .lean();
      await dispatchNotification({
        recipientRole: ROLES.RECEPTIONIST,
        type: 'PAYMENT',
        titleEn: `Medicine Payment Confirmed: ${result.invoice.invoiceNumber}`,
        titleAm: `የመድኃኒት ክፍያ ተረጋግጧል: ${result.invoice.invoiceNumber}`,
        messageEn: `Medicine payment received. Prescription${rxDoc ? ` (${rxDoc.prescriptionNumber})` : ''} is ready for FEFO dispensing.`,
        messageAm: `የመድኃኒት ክፍያ ተፈጽሟል። በFEFO መስጠት ይቻላል።`,
        severity: 'INFO',
        entityType: rxDoc ? 'Prescription' : 'Invoice',
        entityId: rxDoc ? rxDoc._id : result.invoice._id,
        relatedPatientId: result.invoice.patientId,
        relatedVisitId: result.invoice.visitId,
        targetRoute: rxDoc ? `/reception/dispensing?prescriptionId=${rxDoc._id}` : '/reception/dispensing',
        sourceDepartment: 'RECEPTION',
        dedupeKey: `pay-rx:${result.invoice._id}`,
      });
    } else if (category === 'ULTRASOUND') {
      const paidAmountText = `${Number(usReq?.feeAmount || result.invoice.totalAmount || 500).toFixed(2)} ETB`;
      const paidAtText = new Date(result.payment.collectedAt || Date.now()).toLocaleString('en-GB', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
      const adminTargetRoute = usReq
        ? `/opd/ultrasound?patientId=${result.invoice.patientId}&visitId=${result.invoice.visitId}&ultrasoundRequestId=${usReq._id}`
        : `/opd/ultrasound?patientId=${result.invoice.patientId}&visitId=${result.invoice.visitId}`;
      const opdTargetRoute = `/opd/consultation/${result.invoice.visitId}?tab=investigations`;
      const patientLabel = `${patientDoc?.fullName || 'Patient'} (${patientDoc?.patientCode || ''})`;
      const examLabel = `${usReq?.examinationType || 'Ultrasound Examination'}${usReq?.requestNumber ? ` [${usReq.requestNumber}]` : ''}`;
      const visitLabel = visitDoc?.visitNumber || String(result.invoice.visitId);
      const exactTitleEn = 'ULTRASOUND PAYMENT COMPLETED — PATIENT IS READY FOR EXAMINATION!';
      const exactMessageEn = `Patient: ${patientLabel} | Consultation/Visit: ${visitLabel} | Request: ${examLabel} | Amount Paid: ${paidAmountText} | Status: PAID | Paid at: ${paidAtText}`;
      const requesterId = usReq?.requestedBy?._id || usReq?.requestedBy || null;

      const recipientMap = new Map();
      if (requesterId) {
        recipientMap.set(String(requesterId), {
          _id: requesterId,
          role: ROLES.OPD_DOCTOR,
          targetRoute: opdTargetRoute,
        });
      }
      for (const admin of adminUsers) {
        const key = String(admin._id);
        if (!recipientMap.has(key)) {
          recipientMap.set(key, {
            _id: admin._id,
            role: ROLES.SYSTEM_ADMIN,
            targetRoute: adminTargetRoute,
          });
        } else {
          // Admin was also the requester — route directly to the Admin ultrasound exam queue
          recipientMap.get(key).targetRoute = adminTargetRoute;
        }
      }

      await Promise.all(
        Array.from(recipientMap.values()).map((recipient) =>
          dispatchNotification({
            recipientUserId: recipient._id,
            recipientRole: recipient.role,
            type: 'PAYMENT',
            titleEn: exactTitleEn,
            titleAm: `የአልትራሳውንድ ክፍያ ተጠናቋል — ታካሚው ለምርመራ ዝግጁ ነው! (${paidAmountText})`,
            messageEn: exactMessageEn,
            messageAm: `${patientLabel} | ምርመራ: ${examLabel} | ክፍያ: ${paidAmountText} (ተከፍሏል) | ${paidAtText}`,
            severity: 'INFO',
            entityType: usReq ? 'UltrasoundRequest' : 'Invoice',
            entityId: usReq ? usReq._id : result.invoice._id,
            relatedPatientId: result.invoice.patientId,
            relatedVisitId: result.invoice.visitId,
            targetRoute: recipient.targetRoute,
            sourceDepartment: 'RECEPTION',
            metadata: {
              ...paymentEventPayload,
              serviceCategory: 'ULTRASOUND',
            },
            dedupeKey: `pay-us:${result.invoice._id}:${recipient._id}`,
          })
        )
      );

      await PatientTransferEvent.updateMany(
        {
          visitId: result.invoice.visitId,
          toDepartment: 'RECEPTION',
          workflowStatus: 'PENDING_PAYMENT',
          entityId: { $in: [String(result.invoice._id), ...(usReq ? [String(usReq._id)] : [])] },
          isNewArrival: true,
        },
        { $set: { isNewArrival: false, acknowledgedAt: new Date(), acknowledgedBy: actor._id } }
      );

      await recordPatientTransfer({
        patientId: result.invoice.patientId,
        visitId: result.invoice.visitId,
        fromDepartment: 'RECEPTION',
        toDepartment: 'ULTRASOUND',
        toRole: ROLES.SYSTEM_ADMIN,
        fromUserId: actor._id,
        reason: `Ultrasound Paid (${paidAmountText}): ${examLabel} — ready for examination`,
        workflowStatus: 'PAID',
        targetRoute: adminTargetRoute,
        entityType: usReq ? 'UltrasoundRequest' : 'Invoice',
        entityId: String(usReq ? usReq._id : result.invoice._id),
        dedupeKey: `transfer-pay-us-ok:${result.invoice._id}`,
      });

      if (io) {
        const usRooms = [
          `role:${ROLES.SYSTEM_ADMIN}`,
          `role:${ROLES.OPD_DOCTOR}`,
          `role:${ROLES.RECEPTIONIST}`,
        ];
        if (requesterId) {
          usRooms.push(`user:${String(requesterId)}`);
        }
        const usPayload = {
          ultrasoundRequestId: usReq?._id?.toString(),
          requestNumber: usReq?.requestNumber,
          requestedBy: requesterId ? String(requesterId) : null,
          consultationId: usReq?.consultationId ? String(usReq.consultationId) : null,
          patientId: String(result.invoice.patientId),
          patientName: patientDoc?.fullName,
          patientCode: patientDoc?.patientCode,
          visitId: String(result.invoice.visitId),
          visitNumber: visitDoc?.visitNumber || '',
          examinationType: usReq?.examinationType,
          feeAmount: Number(usReq?.feeAmount || result.invoice.totalAmount || 500),
          amountPaid: Number(result.payment.amount || result.invoice.paidAmount || usReq?.feeAmount || 500),
          paymentNumber: result.payment.paymentNumber || '',
          transactionRef: result.payment.externalTransactionRef || result.payment.paymentNumber || '',
          invoiceNumber: result.invoice.invoiceNumber || '',
          operatorName: actor?.displayName || actor?.username || 'Reception Cashier',
          paymentStatus: 'PAID',
          paidAt: result.payment.collectedAt,
        };
        if (typeof io.to === 'function') {
          io.to(usRooms).emit('ultrasound:paid', usPayload);
          io.to(usRooms).emit('queue:updated', { visitId: String(result.invoice.visitId) });
        } else {
          io.emit('ultrasound:paid', usPayload);
          io.emit('queue:updated', { visitId: String(result.invoice.visitId) });
        }
      }
    }
  }

  return result;
};

export const reversePayment = async (
  paymentId,
  { reason },
  idempotencyKey,
  actor,
  reqMeta = {}
) => {
  const existingRefund = await Refund.findOne({ idempotencyKey }).lean();
  if (existingRefund) {
    return { refund: existingRefund, idempotentReplay: true };
  }

  const session = await mongoose.startSession();
  let output = null;

  try {
    await session.withTransaction(async () => {
      const payment = await Payment.findById(paymentId).session(session);
      if (!payment) {
        throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment record not found.');
      }
      if (payment.status === 'REVERSED') {
        throw new ApiError(409, 'ALREADY_REVERSED', 'Payment has already been reversed.');
      }

      const invoice = await Invoice.findById(payment.invoiceId).session(session);
      if (!invoice) {
        throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Linked invoice not found.');
      }

      const dateBucket = getDateBucket();
      const seq = await getNextSequence(`refund:${dateBucket}`, session);
      const refundNumber = `RFD-${formatCompactDate()}-${String(seq).padStart(4, '0')}`;

      const [refund] = await Refund.create(
        [
          {
            refundNumber,
            paymentId: payment._id,
            invoiceId: invoice._id,
            amount: payment.amount,
            reason: reason.trim(),
            approvedBy: actor._id,
            processedBy: actor._id,
            idempotencyKey,
          },
        ],
        { session }
      );

      payment.status = 'REVERSED';
      await payment.save({ session });

      invoice.refundedAmount = roundMoney(invoice.refundedAmount + payment.amount);
      invoice.paidAmount = Math.max(0, roundMoney(invoice.paidAmount - payment.amount));
      invoice.balanceAmount = roundMoney(invoice.totalAmount - invoice.paidAmount);
      invoice.status =
        invoice.paidAmount === 0
          ? invoice.refundedAmount >= invoice.totalAmount
            ? 'REFUNDED'
            : 'UNPAID'
          : 'PARTIALLY_PAID';
      await invoice.save({ session });

      if (invoice.invoiceCategory === 'ULTRASOUND') {
        const usReq = await UltrasoundRequest.findOne({ invoiceId: invoice._id }).session(session);
        if (usReq && !['REPORT_FINALIZED', 'COMPLETED'].includes(usReq.status)) {
          usReq.paymentStatus = 'UNPAID';
          usReq.status = 'AWAITING_PAYMENT';
          usReq.examinationStatus = 'AWAITING_PAYMENT';
          usReq.paidAt = null;
          usReq.statusHistory.push({
            status: 'AWAITING_PAYMENT',
            examinationStatus: 'AWAITING_PAYMENT',
            paymentStatus: 'UNPAID',
            changedBy: actor._id,
            changedAt: new Date(),
            note: `Payment reversed (${refundNumber}): ${reason.trim()}`,
          });
          await usReq.save({ session });
        }
      }

      await recordAuditLog({
        actor,
        action: 'PAYMENT_REVERSED',
        entityType: 'Refund',
        entityId: refund._id,
        metadata: {
          refundNumber,
          paymentNumber: payment.paymentNumber,
          invoiceNumber: invoice.invoiceNumber,
          amount: payment.amount,
          reason: reason.trim(),
        },
        reqMeta,
      });

      output = { refund: refund.toObject(), invoice: invoice.toObject(), idempotentReplay: false };
    });
  } finally {
    await session.endSession();
  }

  return output;
};

export const listPayments = async (
  {
    q,
    status = 'ALL',
    preset,
    datePreset,
    date,
    singleDate,
    startDate,
    endDate,
    dateRanges,
    timezone,
    page = 1,
    limit = 20,
  },
  actor = null
) => {
  const settings = await getOrCreateGlobalSettings();
  const filter = {};
  const andClauses = [];
  if (status && status !== 'ALL') {
    filter.status = status;
  }

  const effectivePreset = preset || datePreset;
  const hasExplicitDateFilter = Boolean(
    effectivePreset || date || singleDate || startDate || endDate || dateRanges
  );
  if (hasExplicitDateFilter) {
    const resolvedDates = resolveDateIntervals(
      { preset: effectivePreset, date, singleDate, startDate, endDate, dateRanges, timezone },
      { defaultPreset: null, defaultTimezone: settings?.timezone || 'Africa/Addis_Ababa' }
    );
    if (actor?.role === ROLES.RECEPTIONIST) {
      const { minAllowedDate, limitDays } = enforceReceptionReportingWindow(
        { preset: 'TODAY', timezone },
        settings,
        actor
      );
      if (!resolvedDates && effectivePreset === 'ALL') {
        throw new ApiError(
          403,
          'RECEPTION_DATE_LIMIT_EXCEEDED',
          `Your access is limited to the last ${limitDays} days. Contact the administrator if you need a different reporting period.`
        );
      }
      if (resolvedDates?.intervals?.some((it) => it.startDate < minAllowedDate)) {
        throw new ApiError(
          403,
          'RECEPTION_DATE_LIMIT_EXCEEDED',
          `Your access is limited to the last ${limitDays} days. Contact the administrator if you need a different reporting period.`
        );
      }
    }
    const payDateClause = buildDateIntervalsMongoClause(resolvedDates, ['collectedAt']);
    if (payDateClause) {
      andClauses.push(payDateClause);
    }
  } else if (actor?.role === ROLES.RECEPTIONIST) {
    const { minAllowedDate, tz } = enforceReceptionReportingWindow({ preset: 'TODAY' }, settings, actor);
    const { startUtc } = dayBoundsUtc(minAllowedDate, tz);
    filter.collectedAt = { $gte: startUtc };
  }

  if (q) {
    const trimmed = q.trim();
    const regex = new RegExp(escapeRegex(trimmed), 'i');
    const matchingPatients = await Patient.find({
      $or: [{ patientCode: regex }, { fullName: regex }, { phone: regex }],
    })
      .select('_id')
      .lean();
    andClauses.push({
      $or: [
        { paymentNumber: regex },
        { externalTransactionRef: regex },
        { patientId: { $in: matchingPatients.map((p) => p._id) } },
      ],
    });
  }

  if (andClauses.length === 1) {
    Object.assign(filter, andClauses[0]);
  } else if (andClauses.length > 1) {
    filter.$and = andClauses;
  }

  const skip = (page - 1) * limit;
  const [payments, total] = await Promise.all([
    Payment.find(filter)
      .sort({ collectedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('patientId', 'patientCode fullName')
      .populate('invoiceId', 'invoiceNumber invoiceCategory totalAmount status')
      .populate('collectedBy', 'username displayName')
      .populate('receiptId', 'receiptNumber')
      .lean(),
    Payment.countDocuments(filter),
  ]);

  return {
    payments,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

export const getReceiptById = async (receiptId) => {
  const receipt = await Receipt.findById(receiptId).lean();
  if (!receipt) {
    throw new ApiError(404, 'RECEIPT_NOT_FOUND', 'Receipt not found.');
  }
  return receipt;
};

export const generateReceiptPdfBuffer = async (receiptId) => {
  const receipt = await Receipt.findById(receiptId);
  if (!receipt) {
    throw new ApiError(404, 'RECEIPT_NOT_FOUND', 'Receipt not found.');
  }

  receipt.reprintCount += 1;
  receipt.lastReprintedAt = new Date();
  await receipt.save();

  const s = receipt.snapshotData;
  const qrPayload = JSON.stringify({
    receiptNumber: s.receiptNumber,
    invoiceNumber: s.invoiceNumber,
    patientCode: s.patientCode,
    amountPaidNow: s.amountPaidNow,
    paymentDate: s.paymentDate,
  });
  const qrDataUrl = await QRCode.toDataURL(qrPayload, { width: 120, margin: 1 });
  const qrBuffer = Buffer.from(qrDataUrl.split(',')[1], 'base64');

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 26, bufferPages: true });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    drawClinicPdfHeader(doc, {
      clinicName: s.clinicNameEn || 'Bethzatha Medium Clinic',
      title: 'OFFICIAL PAYMENT RECEIPT',
      metaRight: [
        `Receipt #: ${s.receiptNumber}`,
        `Invoice #: ${s.invoiceNumber}`,
        new Date(s.paymentDate).toLocaleString(),
      ],
      compact: true,
    });

    const left = doc.page.margins.left;
    const right = doc.page.width - doc.page.margins.right;
    const usableW = right - left;

    drawPdfInfoCard(
      doc,
      [
        ['Patient', s.patientName || 'Walk-in Customer'],
        ['Patient ID', s.patientCode || 'WALK-IN'],
        ['Payment Method', s.paymentMethod],
        ['Cashier', s.cashierName || '—'],
      ],
      { columns: 2, bg: CLINIC_PDF_COLORS.softBlue, fontSize: 7.8 }
    );

    drawPdfTable(doc, {
      headerBg: CLINIC_PDF_COLORS.navy,
      fontSize: 7.6,
      headerFontSize: 7.5,
      columns: [
        { key: 'descriptionEn', label: 'Description', flex: 2.6, bold: true },
        { key: 'quantity', label: 'Qty', flex: 0.6, align: 'right' },
        { key: 'unitPrice', label: `Unit (${s.currency})`, flex: 1, align: 'right' },
        { key: 'lineTotal', label: `Total (${s.currency})`, flex: 1.1, align: 'right', bold: true },
      ],
      rows: (s.items || []).map((item) => ({
        descriptionEn: item.descriptionEn,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice || 0).toFixed(2),
        lineTotal: Number(item.lineTotal || 0).toFixed(2),
      })),
    });

    const totalsY = doc.y + 4;
    const boxW = Math.min(200, usableW * 0.58);
    const boxX = right - boxW;
    doc.roundedRect(boxX, totalsY, boxW, 74, 4).fillAndStroke(CLINIC_PDF_COLORS.lightGray, CLINIC_PDF_COLORS.border);
    let ty = totalsY + 7;
    const writeTot = (lbl, val, bold = false, color = CLINIC_PDF_COLORS.text) => {
      doc
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(bold ? 8.8 : 7.8)
        .fillColor(color)
        .text(lbl, boxX + 8, ty, { width: boxW * 0.5 })
        .text(val, boxX + boxW * 0.45, ty, { width: boxW * 0.5 - 8, align: 'right' });
      ty += bold ? 14 : 12;
    };
    writeTot('Subtotal', `${Number(s.subtotalAmount).toFixed(2)} ${s.currency}`);
    writeTot('Discount', `${Number(s.discountAmount).toFixed(2)} ${s.currency}`);
    writeTot('Total', `${Number(s.totalAmount).toFixed(2)} ${s.currency}`, true, CLINIC_PDF_COLORS.navy);
    writeTot('Paid Now', `${Number(s.amountPaidNow).toFixed(2)} ${s.currency}`, true, CLINIC_PDF_COLORS.emerald);
    writeTot('Balance', `${Number(s.balanceRemaining).toFixed(2)} ${s.currency}`, false, Number(s.balanceRemaining) > 0 ? CLINIC_PDF_COLORS.red : CLINIC_PDF_COLORS.muted);

    doc.image(qrBuffer, left + 4, totalsY, { width: 72, height: 72 });
    doc.y = totalsY + 86;
    doc
      .font('Helvetica-Oblique')
      .fontSize(7.4)
      .fillColor(CLINIC_PDF_COLORS.muted)
      .text('Thank you for choosing Bethzatha Medium Clinic.', { align: 'center' });

    attachPdfFooters(doc, {
      clinicName: s.clinicNameEn || 'Bethzatha Medium Clinic',
      label: 'Official Payment Receipt',
    });
    doc.end();
  });
};
