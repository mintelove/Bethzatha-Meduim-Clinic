import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import { getOfficialClinicLogoPath } from '../utils/clinicLogo.js';
import {
  CLINIC_PDF_COLORS,
  drawClinicPdfHeader,
  drawPdfSectionHeading,
  drawPdfInfoCard,
  drawPdfTable,
  ensurePdfSpace,
  attachPdfFooters,
  getFlagPdfStyle,
} from '../utils/exportDesignSystem.js';
import LaboratoryRequest from '../models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../models/LaboratoryRequestItem.js';
import LaboratoryResult from '../models/LaboratoryResult.js';
import TestCategory from '../models/TestCategory.js';
import LaboratoryTestType from '../models/LaboratoryTestType.js';
import Patient from '../models/Patient.js';
import PatientVisit from '../models/PatientVisit.js';
import Invoice from '../models/Invoice.js';
import InvoiceItem from '../models/InvoiceItem.js';
import Payment from '../models/Payment.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import { getOrCreateGlobalSettings } from '../models/Setting.js';
import { getNextSequence } from '../models/Counter.js';
import { ROLES, VISIT_STATUSES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import {
  getLocalYmd,
  resolveDateIntervals,
  buildDateIntervalsMongoClause,
} from '../utils/dateFilter.js';
import { recordAuditLog } from './audit.service.js';
import { getIO } from '../config/socket.js';
import { dispatchNotification } from './notification.service.js';
import { recordPatientTransfer } from './transfer.service.js';
import { resolveRoutingTargets } from './routing.service.js';
import { computeRecentNotifications } from './dashboardTelemetry.service.js';
import {
  CLINICAL_INTERPRETATION_DISCLAIMER,
  inferInterpretationMode,
  getDefaultWholeTestInterpretationTemplates,
  getDefaultParameterInterpretationTemplates,
  resolveEffectiveRangeEnhanced,
} from '../utils/labInterpretationDefaults.js';
import {
  classifyParameterResult,
  generateStructuredInterpretation,
} from './clinicalInterpretationEngine.service.js';

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const buildPatientSearchOrClauses = (raw = '') => {
  const trimmed = String(raw || '').trim();
  const regex = new RegExp(escapeRegex(trimmed), 'i');
  const clauses = [{ patientCode: regex }, { fullName: regex }, { phone: regex }];
  const normalizedPhone = trimmed.replace(/[\s()-]/g, '');
  if (normalizedPhone.length >= 4) {
    clauses.push({ phoneNormalized: new RegExp(escapeRegex(normalizedPhone), 'i') });
    const localEt = normalizedPhone.match(/^0([79]\d{3,})$/);
    if (localEt) {
      clauses.push({ phoneNormalized: new RegExp(`251${escapeRegex(localEt[1])}`, 'i') });
    }
    const intlEt = normalizedPhone.match(/^\+?251([79]\d{3,})$/);
    if (intlEt) {
      clauses.push({ phoneNormalized: new RegExp(`0${escapeRegex(intlEt[1])}`, 'i') });
    }
  }
  return clauses;
};
const getDateBucket = (date = new Date()) => getLocalYmd(date, 'Africa/Addis_Ababa');
const formatCompactDate = (date = new Date()) => getDateBucket(date).replace(/-/g, '');

const emitEvent = (event, payload, room = null) => {
  const io = getIO();
  if (!io) return;
  if (room) io.to(room).emit(event, payload);
  else io.emit(event, payload);
};

/**
 * Mandatory 6-point Payment Verification Gate (Section 3):
 * Verifies invoice existence, ownership, requested tests, PAID status + completed payment,
 * active request, and non-completed status directly against MongoDB.
 */
const verifyLabPaymentGate = async (labRequest, items, session = null) => {
  if (!labRequest) {
    throw new ApiError(404, 'LAB_REQUEST_NOT_FOUND', 'Laboratory request not found.');
  }
  if (labRequest.workflowStatus === 'CANCELLED') {
    throw new ApiError(409, 'LAB_REQUEST_CANCELLED', 'Cancelled test request cannot be processed.');
  }
  if (labRequest.workflowStatus === 'RESULTS_READY') {
    throw new ApiError(409, 'LAB_ALREADY_COMPLETED', 'Test request has already been finalized.');
  }

  // Free test edge case (price === 0 across all items)
  const totalItemPrice = items.reduce((sum, it) => sum + (it.unitPriceSnapshot || 0), 0);

  if (!labRequest.invoiceId) {
    throw new ApiError(402, 'PAYMENT_INVOICE_MISSING', 'No verified invoice linked to this test request.');
  }

  const invoice = await Invoice.findById(labRequest.invoiceId).session(session);
  if (!invoice) {
    throw new ApiError(402, 'PAYMENT_INVOICE_MISSING', 'Linked laboratory invoice was not found.');
  }

  if (
    invoice.patientId.toString() !== labRequest.patientId.toString() ||
    invoice.visitId.toString() !== labRequest.visitId.toString()
  ) {
    throw new ApiError(409, 'INVOICE_OWNERSHIP_MISMATCH', 'Invoice does not match patient and visit.');
  }

  const invoiceItems = await InvoiceItem.find({ invoiceId: invoice._id }).session(session);
  const invoicedTestIds = new Set(
    invoiceItems.filter((i) => i.referenceId).map((i) => i.referenceId.toString())
  );
  const missingFromInvoice = items.some((it) => {
    const tid = it.testTypeId?._id ? it.testTypeId._id.toString() : it.testTypeId?.toString();
    return !tid || !invoicedTestIds.has(tid);
  });
  if (missingFromInvoice) {
    throw new ApiError(409, 'INVOICE_TEST_MISMATCH', 'Invoice does not contain all requested tests.');
  }

  if (totalItemPrice > 0) {
    if (invoice.status !== 'PAID' || invoice.balanceAmount > 0) {
      throw new ApiError(
        402,
        'PAYMENT_REQUIRED',
        `Invoice ${invoice.invoiceNumber} is ${invoice.status}. Full payment must be confirmed by Reception before sample collection or testing.`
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
        'No completed payment transaction found for this laboratory invoice.'
      );
    }
  }

  return invoice;
};

export const getLabDashboardSummary = async () => {
  const sevenDaysAgo = new Date(Date.now() - 6 * 86400000);
  sevenDaysAgo.setUTCHours(0, 0, 0, 0);

  const [
    newRequestsCount,
    awaitingPaymentCount,
    paymentConfirmedCount,
    awaitingSampleCount,
    sampleCollectedCount,
    inTestingCount,
    resultsPendingCount,
    completedReportsCount,
    draftReqIds,
    returnedReqIds,
    popularTestsAgg,
    recentLabRequests,
    recentNotifications,
  ] = await Promise.all([
    LaboratoryRequest.countDocuments({ workflowStatus: 'REQUESTED' }),
    LaboratoryRequest.countDocuments({
      workflowStatus: { $ne: 'CANCELLED' },
      paymentStatus: { $in: ['UNPAID', 'PARTIALLY_PAID'] },
    }),
    LaboratoryRequest.countDocuments({
      paymentStatus: 'PAID',
      workflowStatus: { $in: ['PAYMENT_CONFIRMED', 'SAMPLE_COLLECTED', 'IN_TESTING'] },
    }),
    LaboratoryRequest.countDocuments({
      paymentStatus: 'PAID',
      workflowStatus: 'PAYMENT_CONFIRMED',
    }),
    LaboratoryRequest.countDocuments({ workflowStatus: 'SAMPLE_COLLECTED' }),
    LaboratoryRequest.countDocuments({ workflowStatus: 'IN_TESTING' }),
    LaboratoryRequest.countDocuments({
      workflowStatus: { $in: ['SAMPLE_COLLECTED', 'IN_TESTING'] },
    }),
    LaboratoryRequest.countDocuments({ workflowStatus: 'RESULTS_READY' }),
    LaboratoryResult.distinct('labRequestId', { resultStatus: 'DRAFT' }),
    LaboratoryResult.distinct('labRequestId', {
      $or: [{ 'amendments.0': { $exists: true } }, { resultStatus: 'DRAFT', version: { $gt: 1 } }],
    }),
    LaboratoryRequestItem.aggregate([
      { $group: { _id: '$testNameSnapshotEn', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 6 },
    ]),
    LaboratoryRequest.find({ createdAt: { $gte: sevenDaysAgo }, workflowStatus: { $ne: 'CANCELLED' } })
      .select('createdAt workflowStatus')
      .lean(),
    computeRecentNotifications({ role: ROLES.LABORATORY, limit: 6 }),
  ]);

  const dailyBuckets = new Map();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    dailyBuckets.set(d, { label: d.slice(5), value: 0, finalized: 0 });
  }
  for (const r of recentLabRequests) {
    const k = new Date(r.createdAt).toISOString().slice(0, 10);
    if (dailyBuckets.has(k)) {
      const b = dailyBuckets.get(k);
      b.value += 1;
      if (r.workflowStatus === 'RESULTS_READY') b.finalized += 1;
    }
  }

  return {
    newRequestsCount,
    awaitingPaymentCount,
    paymentConfirmedCount,
    awaitingSampleCount,
    sampleCollectedCount,
    inTestingCount,
    resultsPendingCount,
    completedReportsCount,
    savedDraftsCount: draftReqIds.length,
    returnedForCorrectionCount: returnedReqIds.length,
    commandCenter: {
      testPopularity: popularTestsAgg.map((t) => ({ label: t._id || 'Test', value: t.count })),
      sevenDayTrend: Array.from(dailyBuckets.values()),
      recentNotifications,
    },
  };
};

const intersectObjectIdLists = (currentIds, nextIds) => {
  if (currentIds === null) return nextIds.map((id) => String(id));
  const nextSet = new Set(nextIds.map((id) => String(id)));
  return currentIds.filter((id) => nextSet.has(String(id)));
};

const buildUtcDateRange = ({ date, startDate, endDate }) => {
  if (date) {
    return {
      $gte: new Date(`${date}T00:00:00.000Z`),
      $lte: new Date(`${date}T23:59:59.999Z`),
    };
  }
  if (!startDate && !endDate) return null;
  const range = {};
  if (startDate) range.$gte = new Date(`${startDate}T00:00:00.000Z`);
  if (endDate) range.$lte = new Date(`${endDate}T23:59:59.999Z`);
  return Object.keys(range).length > 0 ? range : null;
};

const resolveItemSampleType = (item) => {
  const raw =
    item?.sampleTypeSnapshot ||
    item?.testTypeId?.sampleType ||
    (item?.departmentTypeSnapshot === 'RADIOLOGY' ? 'IMAGING' : 'OTHER');
  return String(raw || 'OTHER').trim().toUpperCase();
};

const dedupeRequestItemsByTestType = (rawItems = []) => {
  const seen = new Set();
  const out = [];
  for (const it of rawItems) {
    const tid = String(it?.testTypeId?._id || it?.testTypeId || it?._id || '');
    if (!tid || seen.has(tid)) continue;
    seen.add(tid);
    out.push(it);
  }
  return out;
};

const buildCollectionSummary = (items = [], labRequest = null) => {
  const activeItems = items.filter((it) => it.itemStatus !== 'CANCELLED');
  const totalRequestedItems = activeItems.length;
  const collectedItemsCount = activeItems.filter((it) =>
    ['SAMPLE_COLLECTED', 'IN_TESTING', 'COMPLETED'].includes(it.itemStatus)
  ).length;
  const completedItemsCount = activeItems.filter((it) => it.itemStatus === 'COMPLETED').length;
  const pendingItemsCount = Math.max(0, totalRequestedItems - collectedItemsCount);

  const labSampleTypes = [];
  const allSampleTypes = [];
  for (const it of activeItems) {
    const st = resolveItemSampleType(it);
    if (!allSampleTypes.includes(st)) allSampleTypes.push(st);
    if (it.departmentTypeSnapshot !== 'RADIOLOGY' && !labSampleTypes.includes(st)) {
      labSampleTypes.push(st);
    }
  }

  const defaultSampleType =
    labSampleTypes[0] ||
    allSampleTypes[0] ||
    (labRequest?.workflowStatus === 'RESULTS_READY' ? 'OTHER' : 'BLOOD');

  let collectionStatus = 'AWAITING_PAYMENT';
  if (labRequest?.workflowStatus === 'CANCELLED' || totalRequestedItems === 0) {
    collectionStatus = labRequest?.workflowStatus === 'CANCELLED' ? 'CANCELLED' : 'EMPTY';
  } else if (completedItemsCount === totalRequestedItems) {
    collectionStatus = 'COMPLETED';
  } else if (labRequest?.workflowStatus === 'IN_TESTING') {
    collectionStatus = 'IN_TESTING';
  } else if (collectedItemsCount === totalRequestedItems) {
    collectionStatus = 'COLLECTED';
  } else if (labRequest?.paymentStatus === 'PAID') {
    collectionStatus = 'AWAITING_COLLECTION';
  }

  return {
    totalRequestedItems,
    collectedItemsCount,
    pendingItemsCount,
    completedItemsCount,
    requiredSampleTypes: allSampleTypes,
    labSampleTypes,
    defaultSampleType,
    collectionStatus,
  };
};

const buildResultSummary = (items = []) => {
  const parts = [];
  for (const it of items) {
    const res = it.result;
    if (!res) continue;

    if (it.departmentTypeSnapshot === 'RADIOLOGY') {
      const title = res.examinationType || it.testNameSnapshotEn || 'Radiology Exam';
      const narrative = (res.impression || res.radiologyFindings || '').trim();
      if (narrative) {
        parts.push(`${title}: ${narrative.slice(0, 140)}${narrative.length > 140 ? '…' : ''}`);
      } else {
        parts.push(`${title}: Report finalized`);
      }
      continue;
    }

    const paramsWithVal = (res.parameters || []).filter(
      (p) => p.value !== undefined && p.value !== null && String(p.value).trim() !== ''
    );
    if (paramsWithVal.length > 0) {
      const prioritized = [
        ...paramsWithVal.filter((p) =>
          ['CRITICAL', 'CRITICAL_HIGH', 'CRITICAL_LOW', 'HIGH', 'LOW', 'ABNORMAL'].includes(
            String(p.flag || '').toUpperCase()
          )
        ),
        ...paramsWithVal.filter(
          (p) =>
            !['CRITICAL', 'CRITICAL_HIGH', 'CRITICAL_LOW', 'HIGH', 'LOW', 'ABNORMAL'].includes(
              String(p.flag || '').toUpperCase()
            )
        ),
      ];
      const snippet = prioritized
        .slice(0, 3)
        .map(
          (p) =>
            `${p.label}: ${p.value}${p.unit ? ` ${p.unit}` : ''}${
              p.flag && p.flag !== 'PENDING' ? ` (${p.flag})` : ''
            }`
        )
        .join(' · ');
      const extraCount = paramsWithVal.length > 3 ? ` (+${paramsWithVal.length - 3} more)` : '';
      parts.push(`${it.testNameSnapshotEn}: ${snippet}${extraCount}`);
    } else if (res.interpretation) {
      const interp = res.interpretation.trim();
      parts.push(
        `${it.testNameSnapshotEn}: ${interp.slice(0, 120)}${interp.length > 120 ? '…' : ''}`
      );
    }
  }
  return parts.join(' | ');
};

const applyOpdRecipientHistoryScope = (filter, viewerUser) => {
  if (viewerUser?.role !== ROLES.OPD_DOCTOR) return;
  const scopeOr = [
    { reportRecipientMode: { $nin: ['SELECTED', 'RETURN_TO_SENDER', 'SPECIFIC_USER', 'DEFAULT_ADMIN'] } },
    { orderedByDoctorId: viewerUser._id },
    { deliveredToDoctorIds: viewerUser._id },
  ];
  if (filter.$and) {
    filter.$and.push({ $or: scopeOr });
  } else if (filter.$or) {
    filter.$and = [{ $or: filter.$or }, { $or: scopeOr }];
    delete filter.$or;
  } else {
    filter.$or = scopeOr;
  }
};

export const listLabRequests = async (
  {
    q,
    patientId,
    date,
    preset,
    datePreset,
    singleDate,
    startDate,
    endDate,
    dateRanges,
    timezone,
    testTypeId,
    doctorId,
    departmentType = 'ALL',
    scope = 'ALL',
    reportStatus = 'ALL',
    workflowStatus = 'ALL',
    paymentStatus = 'ALL',
    filterType = 'ALL',
    page = 1,
    limit = 25,
  },
  viewerUser = null
) => {
  const filter = {};
  const andConditions = [];

  if (patientId) {
    filter.patientId = new mongoose.Types.ObjectId(patientId);
  }

  if (scope === 'HISTORICAL') {
    filter.workflowStatus = 'RESULTS_READY';
  } else if (scope === 'ACTIVE') {
    if (workflowStatus && workflowStatus !== 'ALL') {
      filter.workflowStatus = workflowStatus;
    } else {
      filter.workflowStatus = { $nin: ['RESULTS_READY', 'CANCELLED'] };
    }
  } else if (workflowStatus && workflowStatus !== 'ALL') {
    filter.workflowStatus = workflowStatus;
  }

  if (paymentStatus && paymentStatus !== 'ALL') {
    filter.paymentStatus = paymentStatus;
  }
  if (doctorId) {
    filter.orderedByDoctorId = doctorId;
  }

  let matchedReqIds = null;

  if (filterType === 'DRAFTS') {
    const draftIds = await LaboratoryResult.distinct('labRequestId', { resultStatus: 'DRAFT' });
    matchedReqIds = intersectObjectIdLists(matchedReqIds, draftIds);
  } else if (filterType === 'RETURNED') {
    const returnedIds = await LaboratoryResult.distinct('labRequestId', {
      $or: [
        { 'amendmentHistory.0': { $exists: true } },
        { resultStatus: 'DRAFT', version: { $gt: 1 } },
      ],
    });
    matchedReqIds = intersectObjectIdLists(matchedReqIds, returnedIds);
  }

  if (reportStatus === 'AMENDED') {
    const amendedIds = await LaboratoryResult.distinct('labRequestId', {
      resultStatus: 'FINALIZED',
      $or: [{ 'amendmentHistory.0': { $exists: true } }, { version: { $gt: 1 } }],
    });
    matchedReqIds = intersectObjectIdLists(matchedReqIds, amendedIds);
  }

  if (testTypeId) {
    const byTestIds = await LaboratoryRequestItem.distinct('labRequestId', { testTypeId });
    matchedReqIds = intersectObjectIdLists(matchedReqIds, byTestIds);
  }

  if (departmentType && departmentType !== 'ALL') {
    const byDeptIds = await LaboratoryRequestItem.distinct('labRequestId', {
      departmentTypeSnapshot: departmentType,
    });
    matchedReqIds = intersectObjectIdLists(matchedReqIds, byDeptIds);
  }

  if (matchedReqIds !== null) {
    filter._id = { $in: matchedReqIds };
  }

  const resolvedDates = resolveDateIntervals(
    { date, preset, datePreset, singleDate, startDate, endDate, dateRanges, timezone },
    { defaultPreset: null }
  );
  if (resolvedDates) {
    const isHistoricalScope = scope === 'HISTORICAL' || filter.workflowStatus === 'RESULTS_READY';
    const dateClause = buildDateIntervalsMongoClause(
      resolvedDates,
      isHistoricalScope ? ['completedAt', 'createdAt'] : ['createdAt']
    );
    if (dateClause) {
      andConditions.push(dateClause);
    }
  }

  if (q && q.trim()) {
    const trimmed = q.trim();
    const regex = new RegExp(escapeRegex(trimmed), 'i');
    const [matchingPatients, matchingItemReqIds] = await Promise.all([
      Patient.find({
        $or: buildPatientSearchOrClauses(trimmed),
      })
        .select('_id')
        .lean(),
      LaboratoryRequestItem.distinct('labRequestId', {
        $or: [{ testNameSnapshotEn: regex }, { testCodeSnapshot: regex }],
      }),
    ]);
    andConditions.push({
      $or: [
        { requestNumber: regex },
        { sampleNumber: regex },
        { patientId: { $in: matchingPatients.map((p) => p._id) } },
        { _id: { $in: matchingItemReqIds } },
      ],
    });
  }

  if (scope === 'HISTORICAL' && viewerUser?.role === ROLES.OPD_DOCTOR) {
    andConditions.push({
      $or: [
        { reportRecipientMode: { $nin: ['SELECTED', 'RETURN_TO_SENDER', 'SPECIFIC_USER', 'DEFAULT_ADMIN'] } },
        { orderedByDoctorId: viewerUser._id },
        { deliveredToDoctorIds: viewerUser._id },
      ],
    });
  }

  if (viewerUser?.role === ROLES.LABORATORY) {
    andConditions.push({
      $or: [
        { assignedRecipientUserId: null },
        { assignedRecipientUserId: { $exists: false } },
        { assignedRecipientUserId: viewerUser._id },
      ],
    });
  }

  if (andConditions.length > 0) {
    filter.$and = andConditions;
  }

  const skip = (page - 1) * limit;
  const sortOrder =
    scope === 'HISTORICAL' || filter.workflowStatus === 'RESULTS_READY'
      ? { completedAt: -1, createdAt: -1 }
      : { createdAt: -1 };

  const [requests, total, doctors, tests] = await Promise.all([
    LaboratoryRequest.find(filter)
      .sort(sortOrder)
      .skip(skip)
      .limit(limit)
      .populate('patientId', 'patientCode fullName sex ageYears phone')
      .populate('visitId', 'visitNumber tokenNumber status')
      .populate('orderedByDoctorId', 'username displayName')
      .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
      .populate('sampleCollectedBy', 'username displayName')
      .lean(),
    LaboratoryRequest.countDocuments(filter),
    User.find({ role: { $in: [ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN] }, isActive: true })
      .select('username displayName')
      .lean(),
    LaboratoryTestType.find({ isActive: true })
      .select('code nameEn departmentType')
      .sort({ nameEn: 1 })
      .lean(),
  ]);

  const reqIds = requests.map((r) => r._id);
  const [items, results] = await Promise.all([
    LaboratoryRequestItem.find({ labRequestId: { $in: reqIds } })
      .populate('testTypeId', 'code nameEn sampleType parameterTemplates')
      .lean(),
    LaboratoryResult.find({ labRequestId: { $in: reqIds } })
      .populate('enteredBy verifiedBy lastModifiedBy', 'username displayName')
      .lean(),
  ]);

  const enriched = requests.map((req) => {
    const reqItems = dedupeRequestItemsByTestType(
      items.filter((it) => it.labRequestId.toString() === req._id.toString())
    ).map((it) => {
      const effectiveSampleType = resolveItemSampleType(it);
      return {
        ...it,
        sampleTypeSnapshot: it.sampleTypeSnapshot || effectiveSampleType,
        effectiveSampleType,
        result: results.find((r) => r.labRequestItemId.toString() === it._id.toString()) || null,
      };
    });

    const collectionSummary = buildCollectionSummary(reqItems, req);
    const requestedTestIds = reqItems.map((it) => String(it.testTypeId?._id || it.testTypeId));
    const deptSet = new Set(reqItems.map((it) => it.departmentTypeSnapshot || 'LABORATORY'));
    const departmentTypes = Array.from(deptSet);
    const hasRadiologyItems = deptSet.has('RADIOLOGY');
    const hasLabItems = deptSet.has('LABORATORY');

    let draftItemsCount = 0;
    let finalizedItemsCount = 0;
    let enteredParamsCount = 0;
    let totalParamsCount = 0;
    let hasAmendments = false;
    let latestFinalizedAt = req.completedAt || null;

    for (const it of reqItems) {
      const paramTemplatesCount = it.testTypeId?.parameterTemplates?.length || 0;
      const res = it.result;
      if (res) {
        if (res.resultStatus === 'DRAFT') draftItemsCount += 1;
        if (res.resultStatus === 'FINALIZED') {
          finalizedItemsCount += 1;
          if (res.finalizedAt && (!latestFinalizedAt || new Date(res.finalizedAt) > new Date(latestFinalizedAt))) {
            latestFinalizedAt = res.finalizedAt;
          }
        }
        if ((res.amendmentHistory && res.amendmentHistory.length > 0) || (res.version || 1) > 1) {
          if (res.resultStatus === 'FINALIZED') hasAmendments = true;
        }
        const params = res.parameters || [];
        totalParamsCount += params.length || paramTemplatesCount;
        enteredParamsCount += params.filter(
          (p) => p.value !== undefined && p.value !== null && String(p.value).trim() !== ''
        ).length;
      } else {
        totalParamsCount += paramTemplatesCount;
      }
    }

    const reportStatusLabel =
      req.workflowStatus === 'RESULTS_READY'
        ? hasAmendments
          ? 'AMENDED'
          : 'FINALIZED'
        : 'IN_PROGRESS';

    return {
      ...req,
      items: reqItems,
      requestedTestIds,
      requiredSampleTypes: collectionSummary.requiredSampleTypes,
      defaultSampleType: collectionSummary.defaultSampleType,
      collectionSummary,
      departmentTypes,
      hasRadiologyItems,
      hasLabItems,
      isRadiologyOnly: hasRadiologyItems && !hasLabItems,
      draftSummary: {
        totalItems: reqItems.length,
        draftItemsCount,
        finalizedItemsCount,
        enteredParamsCount,
        totalParamsCount,
      },
      hasAmendments,
      reportStatusLabel,
      finalizedAt: latestFinalizedAt,
      resultSummaryText: buildResultSummary(reqItems),
    };
  });

  return {
    requests: enriched,
    filterOptions: { doctors, tests },
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

export const searchHistoricalLabReports = async (params = {}, viewerUser = null) => {
  const result = await listLabRequests(
    {
      ...params,
      scope: 'HISTORICAL',
      workflowStatus: 'RESULTS_READY',
      paymentStatus: 'ALL',
      filterType: 'ALL',
    },
    viewerUser
  );
  return {
    reports: result.requests,
    filterOptions: result.filterOptions,
    meta: result.meta,
  };
};

export const searchLabHistoryPatients = async ({ q = '', limit = 15 } = {}, viewerUser = null) => {
  const trimmed = (q || '').trim();
  const baseMatch = { workflowStatus: 'RESULTS_READY' };
  applyOpdRecipientHistoryScope(baseMatch, viewerUser);

  if (trimmed) {
    const matchedPatients = await Patient.find({
      $or: buildPatientSearchOrClauses(trimmed),
    })
      .select('patientCode fullName sex ageYears phone')
      .sort({ fullName: 1 })
      .limit(limit)
      .lean();

    if (matchedPatients.length === 0) {
      return { patients: [] };
    }

    const patientIds = matchedPatients.map((p) => p._id);
    const countsAgg = await LaboratoryRequest.aggregate([
      { $match: { ...baseMatch, patientId: { $in: patientIds } } },
      {
        $group: {
          _id: '$patientId',
          finalizedReportsCount: { $sum: 1 },
          latestReportDate: { $max: { $ifNull: ['$completedAt', '$createdAt'] } },
        },
      },
    ]);
    const statsById = new Map(countsAgg.map((c) => [String(c._id), c]));

    return {
      patients: matchedPatients.map((pat) => {
        const stats = statsById.get(String(pat._id));
        return {
          ...pat,
          finalizedReportsCount: stats?.finalizedReportsCount || 0,
          latestReportDate: stats?.latestReportDate || null,
        };
      }),
    };
  }

  const recentAgg = await LaboratoryRequest.aggregate([
    { $match: baseMatch },
    {
      $group: {
        _id: '$patientId',
        finalizedReportsCount: { $sum: 1 },
        latestReportDate: { $max: { $ifNull: ['$completedAt', '$createdAt'] } },
      },
    },
    { $sort: { latestReportDate: -1 } },
    { $limit: limit },
  ]);

  if (recentAgg.length === 0) {
    return { patients: [] };
  }

  const patDocs = await Patient.find({ _id: { $in: recentAgg.map((a) => a._id) } })
    .select('patientCode fullName sex ageYears phone')
    .lean();
  const patMap = new Map(patDocs.map((p) => [String(p._id), p]));

  return {
    patients: recentAgg
      .map((agg) => {
        const pat = patMap.get(String(agg._id));
        if (!pat) return null;
        return {
          ...pat,
          finalizedReportsCount: agg.finalizedReportsCount,
          latestReportDate: agg.latestReportDate,
        };
      })
      .filter(Boolean),
  };
};

export const listActiveOpdDoctors = async () => {
  const doctors = await User.find({
    role: { $in: [ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN] },
    isActive: true,
  })
    .select('_id username displayName role')
    .sort({ role: 1, displayName: 1, username: 1 })
    .lean();

  return doctors;
};

export const getLabRequestDetails = async (requestId, viewerUser = null) => {
  const labRequest = await LaboratoryRequest.findById(requestId)
    .populate('patientId', 'patientCode fullName sex ageYears phone address')
    .populate('visitId', 'visitNumber tokenNumber status createdAt patientId')
    .populate('orderedByDoctorId', 'username displayName')
    .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
    .populate('sampleCollectedBy', 'username displayName')
    .populate('deliveredToDoctorIds', 'username displayName role')
    .populate('reportDeliveries.doctorId', 'username displayName role')
    .lean();

  if (!labRequest) {
    throw new ApiError(404, 'LAB_REQUEST_NOT_FOUND', 'Laboratory request not found.');
  }

  if (
    viewerUser?.role === ROLES.OPD_DOCTOR &&
    labRequest.workflowStatus === 'RESULTS_READY' &&
    ['SELECTED', 'RETURN_TO_SENDER', 'SPECIFIC_USER', 'DEFAULT_ADMIN'].includes(
      labRequest.reportRecipientMode
    )
  ) {
    const allowedIds = new Set((labRequest.deliveredToDoctorIds || []).map((d) => String(d._id || d)));
    const isOrderer =
      String(labRequest.orderedByDoctorId?._id || labRequest.orderedByDoctorId || '') ===
      String(viewerUser._id);
    if (!isOrderer && !allowedIds.has(String(viewerUser._id))) {
      throw new ApiError(
        403,
        'REPORT_RECIPIENT_RESTRICTED',
        'This finalized report was delivered to selected OPD physicians only.'
      );
    }
  }

  const [items, results] = await Promise.all([
    LaboratoryRequestItem.find({ labRequestId: labRequest._id })
      .populate({
        path: 'testTypeId',
        select:
          'code nameEn nameAm sampleType price categoryId parameterTemplates interpretationMode wholeTestInterpretationTemplates isPackage individuallySelectable includedComponents parentPackageId',
        populate: {
          path: 'categoryId',
          select: 'code nameEn nameAm departmentType accentColor',
        },
      })
      .lean(),
    LaboratoryResult.find({ labRequestId: labRequest._id })
      .populate('enteredBy lastModifiedBy verifiedBy', 'username displayName')
      .lean(),
  ]);

  const relationshipVerified =
    !labRequest.visitId?.patientId ||
    String(labRequest.visitId.patientId) === String(labRequest.patientId?._id || labRequest.patientId);

  const dedupedItems = dedupeRequestItemsByTestType(items).map((it) => {
    const effectiveSampleType = resolveItemSampleType(it);
    const tplObj = it.testTypeId && typeof it.testTypeId === 'object' ? it.testTypeId : null;
    const catObj = tplObj?.categoryId || null;
    const interpretationMode = inferInterpretationMode({
      category: catObj,
      test: tplObj || { code: it.testCodeSnapshot, nameEn: it.testNameSnapshotEn },
    });
    const rawWhole = tplObj?.wholeTestInterpretationTemplates || {};
    const hasWhole =
      rawWhole.normal ||
      rawWhole.commonAbnormal ||
      rawWhole.clinicalSignificance ||
      rawWhole.limitations ||
      (Array.isArray(rawWhole.samplePatterns) && rawWhole.samplePatterns.length > 0);
    const wholeTestInterpretationTemplates = hasWhole
      ? rawWhole
      : getDefaultWholeTestInterpretationTemplates({
          category: catObj,
          test: tplObj || { code: it.testCodeSnapshot, nameEn: it.testNameSnapshotEn },
        });
    const enrichedParams = (tplObj?.parameterTemplates || []).map((p) => {
      const cur = p.interpretationTemplates || {};
      const hasCur = Object.values(cur).some((v) => String(v || '').trim().length > 0);
      return {
        ...p,
        interpretationTemplates: hasCur
          ? cur
          : getDefaultParameterInterpretationTemplates({ param: p, category: catObj, test: tplObj }),
      };
    });
    return {
      ...it,
      sampleTypeSnapshot: it.sampleTypeSnapshot || effectiveSampleType,
      effectiveSampleType,
      interpretationMode,
      wholeTestInterpretationTemplates,
      testTypeId: tplObj
        ? {
            ...tplObj,
            interpretationMode,
            wholeTestInterpretationTemplates,
            parameterTemplates: enrichedParams,
          }
        : it.testTypeId,
      result: results.find((r) => r.labRequestItemId.toString() === it._id.toString()) || null,
    };
  });
  const collectionSummary = buildCollectionSummary(dedupedItems, labRequest);

  return {
    ...labRequest,
    relationshipVerified,
    requestedTestIds: dedupedItems.map((it) => String(it.testTypeId?._id || it.testTypeId)),
    requiredSampleTypes: collectionSummary.requiredSampleTypes,
    defaultSampleType: collectionSummary.defaultSampleType,
    collectionSummary,
    items: dedupedItems,
  };
};

export const collectLabSample = async (requestId, payload, actor, reqMeta = {}) => {
  const session = await mongoose.startSession();
  let updated = null;

  try {
    await session.withTransaction(async () => {
      const labRequest = await LaboratoryRequest.findById(requestId).session(session);
      const rawItems = await LaboratoryRequestItem.find({
        labRequestId: requestId,
        itemStatus: { $ne: 'CANCELLED' },
      }).session(session);
      const items = dedupeRequestItemsByTestType(rawItems);

      if (items.length === 0) {
        throw new ApiError(
          409,
          'NO_REQUESTED_TESTS',
          'Cannot collect a sample for a request with no active requested tests.'
        );
      }

      await verifyLabPaymentGate(labRequest, items, session);

      if (!['REQUESTED', 'PAYMENT_CONFIRMED'].includes(labRequest.workflowStatus)) {
        throw new ApiError(
          409,
          'SAMPLE_ALREADY_COLLECTED',
          `Sample collection is not valid in status ${labRequest.workflowStatus}.`
        );
      }

      const dateBucket = getDateBucket();
      const seq = await getNextSequence(`sample:${dateBucket}`, session);
      const sampleNumber = `SMP-${formatCompactDate()}-${String(seq).padStart(4, '0')}`;
      const now = new Date();
      const requestedItemIds = items.map((it) => it._id);

      labRequest.paymentStatus = 'PAID';
      labRequest.workflowStatus = 'SAMPLE_COLLECTED';
      labRequest.sampleNumber = sampleNumber;
      labRequest.sampleType = payload.sampleType.trim();
      labRequest.sampleNotes = payload.sampleNotes || '';
      labRequest.sampleCollectedAt = now;
      labRequest.sampleCollectedBy = actor._id;
      await labRequest.save({ session });

      await LaboratoryRequestItem.updateMany(
        {
          _id: { $in: requestedItemIds },
          labRequestId: labRequest._id,
          itemStatus: { $in: ['READY_FOR_SAMPLE', 'PENDING_PAYMENT'] },
        },
        { $set: { itemStatus: 'SAMPLE_COLLECTED' } },
        { session }
      );

      await PatientVisit.findByIdAndUpdate(
        labRequest.visitId,
        {
          $set: { status: VISIT_STATUSES.SAMPLE_COLLECTION },
          $push: {
            statusHistory: {
              status: VISIT_STATUSES.SAMPLE_COLLECTION,
              changedBy: actor._id,
              changedAt: now,
              note: `Sample collected (${sampleNumber})`,
            },
          },
        },
        { session }
      );

      await recordAuditLog({
        actor,
        action: 'LAB_SAMPLE_COLLECTED',
        entityType: 'LaboratoryRequest',
        entityId: labRequest._id,
        metadata: {
          requestNumber: labRequest.requestNumber,
          sampleNumber,
          sampleType: labRequest.sampleType,
          requestedTestIds: items.map((it) => String(it.testTypeId)),
          requestedTestCodes: items.map((it) => it.testCodeSnapshot),
          requestedItemCount: items.length,
        },
        reqMeta,
      });

      updated = {
        ...labRequest.toObject(),
        requestedTestIds: items.map((it) => String(it.testTypeId)),
        requestedItemCount: items.length,
      };
    });
  } finally {
    await session.endSession();
  }

  emitEvent('queue:updated', { action: 'SAMPLE_COLLECTED', labRequestId: requestId });
  return updated;
};

export const startLabTesting = async (requestId, actor, reqMeta = {}) => {
  const session = await mongoose.startSession();
  let updated = null;

  try {
    await session.withTransaction(async () => {
      const labRequest = await LaboratoryRequest.findById(requestId).session(session);
      const items = await LaboratoryRequestItem.find({ labRequestId: requestId }).session(session);

      await verifyLabPaymentGate(labRequest, items, session);

      const isRadiologyOnly = items.every(
        (it) => it.departmentTypeSnapshot === 'RADIOLOGY'
      );
      const validPriorStates = isRadiologyOnly
        ? ['PAYMENT_CONFIRMED', 'SAMPLE_COLLECTED', 'REQUESTED']
        : ['SAMPLE_COLLECTED'];

      if (!validPriorStates.includes(labRequest.workflowStatus)) {
        throw new ApiError(
          409,
          'SAMPLE_COLLECTION_REQUIRED',
          'Sample must be collected before starting laboratory testing.'
        );
      }

      const now = new Date();
      labRequest.workflowStatus = 'IN_TESTING';
      labRequest.testingStartedAt = now;
      await labRequest.save({ session });

      await LaboratoryRequestItem.updateMany(
        { labRequestId: labRequest._id },
        { $set: { itemStatus: 'IN_TESTING' } },
        { session }
      );

      await PatientVisit.findByIdAndUpdate(
        labRequest.visitId,
        {
          $set: { status: VISIT_STATUSES.IN_TESTING },
          $push: {
            statusHistory: {
              status: VISIT_STATUSES.IN_TESTING,
              changedBy: actor._id,
              changedAt: now,
              note: `Testing started (${labRequest.requestNumber})`,
            },
          },
        },
        { session }
      );

      await recordAuditLog({
        actor,
        action: 'LAB_TESTING_STARTED',
        entityType: 'LaboratoryRequest',
        entityId: labRequest._id,
        metadata: { requestNumber: labRequest.requestNumber },
        reqMeta,
      });

      updated = labRequest.toObject();
    });
  } finally {
    await session.endSession();
  }

  emitEvent('queue:updated', { action: 'IN_TESTING', labRequestId: requestId });
  return updated;
};

export const returnLabRequestForPayment = async (requestId, payload = {}, actor, reqMeta = {}) => {
  const labRequest = await LaboratoryRequest.findById(requestId);
  if (!labRequest) {
    throw new ApiError(404, 'LAB_REQUEST_NOT_FOUND', 'Laboratory request not found.');
  }
  if (labRequest.workflowStatus === 'CANCELLED') {
    throw new ApiError(409, 'LAB_REQUEST_CANCELLED', 'Cancelled laboratory requests cannot be returned for payment.');
  }

  const invoice = await Invoice.findById(labRequest.invoiceId);
  if (!invoice) {
    throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Associated laboratory invoice was not found.');
  }
  if (invoice.status === 'PAID') {
    throw new ApiError(409, 'INVOICE_ALREADY_PAID', 'This laboratory invoice has already been paid.');
  }

  const patient = await Patient.findById(labRequest.patientId).select('patientCode fullName').lean();
  const reason = (payload?.reason || 'Unpaid investigation fee requires cashier payment').trim();
  const amountDue = Number(invoice.balanceAmount ?? invoice.totalAmount ?? 0);

  const visit = await PatientVisit.findByIdAndUpdate(
    labRequest.visitId,
    {
      $set: { status: VISIT_STATUSES.LAB_PAYMENT_PENDING },
      $push: {
        statusHistory: {
          status: VISIT_STATUSES.LAB_PAYMENT_PENDING,
          changedBy: actor._id,
          changedAt: new Date(),
          note: `Returned from Laboratory to Reception for payment (${labRequest.requestNumber}): ${reason}`,
        },
      },
    },
    { new: true }
  );

  await recordAuditLog({
    actor,
    action: 'LAB_RETURN_FOR_PAYMENT',
    entityType: 'LaboratoryRequest',
    entityId: labRequest._id,
    metadata: {
      requestNumber: labRequest.requestNumber,
      invoiceNumber: invoice.invoiceNumber,
      amountDue,
      reason,
    },
    reqMeta,
  });

  emitEvent('queue:updated', {
    action: 'LAB_RETURN_FOR_PAYMENT',
    labRequestId: requestId,
    visitId: labRequest.visitId?.toString(),
  });

  const notification = await dispatchNotification({
    recipientRole: ROLES.RECEPTIONIST,
    type: 'PAYMENT',
    severity: 'WARNING',
    titleEn: `⚠ Pending Payment – Patient Returned (${labRequest.requestNumber})`,
    titleAm: `⚠ የሚጠበቅ ክፍያ – ታካሚ ከላቦራቶሪ ተመልሷል (${labRequest.requestNumber})`,
    messageEn: `${patient?.fullName || 'Patient'} (${patient?.patientCode || ''}) · Returned from Laboratory · ${reason} (${amountDue.toFixed(2)} ETB · ${invoice.invoiceNumber}).`,
    messageAm: `${patient?.fullName || 'ታካሚ'} (${patient?.patientCode || ''}) · ከላቦራቶሪ ተመልሷል · ${reason} (${amountDue.toFixed(2)} ብር · ${invoice.invoiceNumber}).`,
    entityType: 'Invoice',
    entityId: invoice._id,
    relatedPatientId: labRequest.patientId,
    relatedVisitId: labRequest.visitId,
    targetRoute: `/reception/cashier?invoiceId=${invoice._id}`,
    dedupeKey: `pending-pay:lab-return:${invoice._id}`,
  });

  await recordPatientTransfer({
    patientId: labRequest.patientId,
    visitId: labRequest.visitId,
    fromDepartment: 'LABORATORY',
    toDepartment: 'RECEPTION',
    toRole: ROLES.RECEPTIONIST,
    fromUserId: actor._id,
    reason: `Returned from Laboratory: ${reason} (${amountDue.toFixed(2)} ETB · ${invoice.invoiceNumber})`,
    workflowStatus: 'PENDING_PAYMENT',
    targetRoute: `/reception/cashier?invoiceId=${invoice._id}`,
    entityType: 'Invoice',
    entityId: String(invoice._id),
    dedupeKey: `transfer-lab-return:${invoice._id}`,
    metadata: {
      requiresPayment: true,
      paymentLocked: amountDue > 0,
      paymentAmount: Number(amountDue.toFixed(2)),
      currency: 'ETB',
      invoiceId: String(invoice._id),
      invoiceNumber: invoice.invoiceNumber,
      reasonCode: 'LAB_RETURN_PAYMENT',
    },
  });

  return {
    labRequest: labRequest.toObject(),
    visit: visit ? visit.toObject() : null,
    invoice: invoice.toObject(),
    notification,
  };
};

const resolveEffectiveRange = (template, patient = null) =>
  resolveEffectiveRangeEnhanced(template, patient);

const computeFlagFromTemplate = (valueStr, template, providedFlag, patient = null, unit = '') => {
  const { flag } = classifyParameterResult({
    param: {
      key: template?.key || '',
      label: template?.labelEn || '',
      value: valueStr,
      unit: unit || template?.unit || '',
      flag: providedFlag,
    },
    template,
    patient,
  });
  return flag;
};

export const generateLabResultInterpretation = async (requestId, payload, _actor) => {
  const labRequest = await LaboratoryRequest.findById(requestId).lean();
  if (!labRequest) {
    throw new ApiError(404, 'LAB_REQUEST_NOT_FOUND', 'Laboratory request not found.');
  }
  const item = await LaboratoryRequestItem.findOne({
    _id: payload.labRequestItemId,
    labRequestId: labRequest._id,
  })
    .populate({
      path: 'testTypeId',
      populate: { path: 'categoryId', select: 'code nameEn nameAm departmentType accentColor' },
    })
    .lean();
  if (!item) {
    throw new ApiError(404, 'LAB_ITEM_NOT_FOUND', 'Requested test item not found.');
  }

  const patient = await Patient.findById(labRequest.patientId)
    .select('sex ageYears isPregnant')
    .lean();

  // Safely look up ONLY this patient's most recent prior finalized result for the same test code
  let previousResult = null;
  const siblingItems = await LaboratoryRequestItem.find({
    testCodeSnapshot: item.testCodeSnapshot,
    _id: { $ne: item._id },
  })
    .select('_id')
    .limit(50)
    .lean();
  if (siblingItems.length > 0) {
    previousResult = await LaboratoryResult.findOne({
      patientId: labRequest.patientId,
      labRequestItemId: { $in: siblingItems.map((s) => s._id) },
      resultStatus: 'FINALIZED',
    })
      .sort({ finalizedAt: -1, updatedAt: -1 })
      .select('parameters impression finalizedAt')
      .lean();
  }

  return generateStructuredInterpretation({
    category: item.testTypeId?.categoryId || null,
    test: item.testTypeId || { code: item.testCodeSnapshot, nameEn: item.testNameSnapshotEn },
    parameters: payload.parameters || [],
    patient,
    previousResult,
    radiology:
      item.departmentTypeSnapshot === 'RADIOLOGY'
        ? {
            examinationType: payload.examinationType || item.testNameSnapshotEn,
            clinicalIndication: payload.clinicalIndication || labRequest.clinicalNotes || '',
            technique: payload.technique || '',
            radiologyFindings: payload.radiologyFindings || '',
            impression: payload.impression || '',
            recommendations: payload.recommendations || '',
            limitations: payload.limitations || '',
          }
        : null,
  });
};

export const saveLabOrRadiologyResultDraft = async (
  requestId,
  payload,
  actor,
  reqMeta = {}
) => {
  const labRequest = await LaboratoryRequest.findById(requestId);
  const items = await LaboratoryRequestItem.find({ labRequestId: requestId }).populate({
    path: 'testTypeId',
    populate: { path: 'categoryId', select: 'code nameEn departmentType' },
  });

  await verifyLabPaymentGate(labRequest, items);

  const item = items.find((i) => i._id.toString() === payload.labRequestItemId);
  if (!item) {
    throw new ApiError(404, 'LAB_ITEM_NOT_FOUND', 'Requested test item not found.');
  }

  const isRadiology = item.departmentTypeSnapshot === 'RADIOLOGY';
  if (!isRadiology && ['REQUESTED', 'PAYMENT_CONFIRMED'].includes(labRequest.workflowStatus)) {
    throw new ApiError(
      409,
      'SAMPLE_COLLECTION_REQUIRED',
      'Sample must be collected before saving laboratory test drafts.'
    );
  }

  const existingResult = await LaboratoryResult.findOne({ labRequestItemId: item._id });
  if (existingResult && existingResult.resultStatus === 'FINALIZED') {
    throw new ApiError(
      409,
      'RESULT_FINALIZED',
      'Finalized laboratory results cannot be silently overwritten. Use Authorized Amendment instead.'
    );
  }

  if (
    existingResult &&
    payload.expectedVersion &&
    Number(existingResult.version || 1) !== Number(payload.expectedVersion)
  ) {
    throw new ApiError(
      409,
      'DRAFT_CONFLICT',
      `Draft conflict detected: another user saved version v${existingResult.version}. Reload the saved draft to avoid overwriting changes.`,
      [{ currentVersion: existingResult.version, lastSavedAt: existingResult.lastSavedAt }]
    );
  }

  const [templatePatient] = await Promise.all([
    Patient.findById(labRequest.patientId).select('sex ageYears').lean(),
  ]);

  const templateMap = new Map(
    (item.testTypeId?.parameterTemplates || []).map((t) => [t.key, t])
  );

  const itemInterpMode = inferInterpretationMode({
    category: item.testTypeId?.categoryId || null,
    test: item.testTypeId || { code: item.testCodeSnapshot, nameEn: item.testNameSnapshotEn },
  });

  const normalizedParams = (payload.parameters || []).map((p) => {
    const tpl = templateMap.get(p.key);
    const effective = resolveEffectiveRange(tpl, templatePatient);
    return {
      key: p.key,
      label: p.label,
      value: String(p.value ?? '').trim(),
      unit: p.unit || tpl?.unit || '',
      referenceRange: p.referenceRange || effective?.referenceRangeText || tpl?.referenceRangeText || '',
      flag: computeFlagFromTemplate(p.value, tpl, p.flag, templatePatient, p.unit),
      comment: p.comment || '',
      // Enforce strict separation: WHOLE_TEST items never carry per-parameter interpretations
      interpretation: itemInterpMode === 'WHOLE_TEST' ? '' : String(p.interpretation ?? '').trim(),
    };
  });

  const now = new Date();
  if (!['IN_TESTING', 'SAMPLE_COLLECTED'].includes(labRequest.workflowStatus)) {
    labRequest.workflowStatus = 'IN_TESTING';
    if (!labRequest.testingStartedAt) labRequest.testingStartedAt = now;
    await labRequest.save();
  }

  let saved;
  if (existingResult) {
    existingResult.parameters = normalizedParams;
    existingResult.interpretation = payload.interpretation ?? '';
    if (payload.structuredInterpretation !== undefined) {
      existingResult.structuredInterpretation = payload.structuredInterpretation;
    }
    existingResult.examinationType = payload.examinationType || item.testNameSnapshotEn;
    existingResult.clinicalIndication = payload.clinicalIndication ?? '';
    existingResult.technique = payload.technique ?? '';
    existingResult.radiologyFindings = payload.radiologyFindings ?? '';
    existingResult.impression = payload.impression ?? '';
    existingResult.recommendations = payload.recommendations ?? '';
    existingResult.limitations = payload.limitations ?? '';
    if (Array.isArray(payload.attachments)) {
      existingResult.attachments = payload.attachments;
    }
    existingResult.lastModifiedBy = actor._id;
    existingResult.lastSavedAt = now;
    existingResult.version = Number(existingResult.version || 1) + 1;
    saved = await existingResult.save();
  } else {
    saved = await LaboratoryResult.create({
      labRequestId: labRequest._id,
      labRequestItemId: item._id,
      visitId: labRequest.visitId,
      patientId: labRequest.patientId,
      enteredBy: actor._id,
      lastModifiedBy: actor._id,
      lastSavedAt: now,
      version: 1,
      parameters: normalizedParams,
      interpretation: payload.interpretation ?? '',
      structuredInterpretation: payload.structuredInterpretation ?? null,
      examinationType: payload.examinationType || item.testNameSnapshotEn,
      clinicalIndication: payload.clinicalIndication ?? '',
      technique: payload.technique ?? '',
      radiologyFindings: payload.radiologyFindings ?? '',
      impression: payload.impression ?? '',
      recommendations: payload.recommendations ?? '',
      limitations: payload.limitations ?? '',
      attachments: Array.isArray(payload.attachments) ? payload.attachments : [],
      resultStatus: 'DRAFT',
    });
  }

  await recordAuditLog({
    actor,
    action: payload.isAutoSave ? 'LAB_RESULT_DRAFT_AUTOSAVED' : 'LAB_RESULT_DRAFT_SAVED',
    entityType: 'LaboratoryResult',
    entityId: saved._id,
    metadata: {
      requestNumber: labRequest.requestNumber,
      testCode: item.testCodeSnapshot,
      version: saved.version,
    },
    reqMeta,
  });

  return saved.populate('enteredBy lastModifiedBy', 'username displayName');
};

export const amendFinalizedLabResult = async (
  requestId,
  payload,
  actor,
  reqMeta = {}
) => {
  const labRequest = await LaboratoryRequest.findById(requestId);
  if (!labRequest) {
    throw new ApiError(404, 'LAB_REQUEST_NOT_FOUND', 'Laboratory request not found.');
  }

  const item = await LaboratoryRequestItem.findOne({
    _id: payload.labRequestItemId,
    labRequestId: labRequest._id,
  }).populate({
    path: 'testTypeId',
    populate: { path: 'categoryId', select: 'code nameEn departmentType' },
  });
  if (!item) {
    throw new ApiError(404, 'LAB_ITEM_NOT_FOUND', 'Requested test item not found.');
  }

  const resultDoc = await LaboratoryResult.findOne({ labRequestItemId: item._id });
  if (!resultDoc || resultDoc.resultStatus !== 'FINALIZED') {
    throw new ApiError(409, 'NOT_FINALIZED', 'Only finalized reports can be amended through the amendment workflow.');
  }

  const templatePatient = await Patient.findById(labRequest.patientId).select('sex ageYears').lean();
  const templateMap = new Map(
    (item.testTypeId?.parameterTemplates || []).map((t) => [t.key, t])
  );
  const now = new Date();

  resultDoc.amendmentHistory.push({
    version: resultDoc.version,
    amendedBy: actor._id,
    amendedAt: now,
    reason: payload.reason,
    previousParameters: resultDoc.parameters,
    previousInterpretation: resultDoc.interpretation,
    previousRadiologyFindings: resultDoc.radiologyFindings,
    previousImpression: resultDoc.impression,
  });

  const amendInterpMode = inferInterpretationMode({
    category: item.testTypeId?.categoryId || null,
    test: item.testTypeId || { code: item.testCodeSnapshot, nameEn: item.testNameSnapshotEn },
  });

  resultDoc.parameters = (payload.parameters || resultDoc.parameters).map((p) => {
    const tpl = templateMap.get(p.key);
    const effective = resolveEffectiveRange(tpl, templatePatient);
    return {
      key: p.key,
      label: p.label,
      value: String(p.value ?? '').trim(),
      unit: p.unit || tpl?.unit || '',
      referenceRange: p.referenceRange || effective?.referenceRangeText || tpl?.referenceRangeText || '',
      flag: computeFlagFromTemplate(p.value, tpl, p.flag, templatePatient, p.unit),
      comment: p.comment || '',
      interpretation: amendInterpMode === 'WHOLE_TEST' ? '' : String(p.interpretation ?? '').trim(),
    };
  });
  if (payload.interpretation !== undefined) resultDoc.interpretation = payload.interpretation;
  if (payload.structuredInterpretation !== undefined) {
    resultDoc.structuredInterpretation = payload.structuredInterpretation;
  }
  if (payload.examinationType !== undefined) resultDoc.examinationType = payload.examinationType;
  if (payload.clinicalIndication !== undefined) resultDoc.clinicalIndication = payload.clinicalIndication;
  if (payload.technique !== undefined) resultDoc.technique = payload.technique;
  if (payload.radiologyFindings !== undefined) resultDoc.radiologyFindings = payload.radiologyFindings;
  if (payload.impression !== undefined) resultDoc.impression = payload.impression;
  if (payload.recommendations !== undefined) resultDoc.recommendations = payload.recommendations;
  if (payload.limitations !== undefined) resultDoc.limitations = payload.limitations;
  resultDoc.lastModifiedBy = actor._id;
  resultDoc.verifiedBy = actor._id;
  resultDoc.lastSavedAt = now;
  resultDoc.version = Number(resultDoc.version || 1) + 1;

  const saved = await resultDoc.save();
  await recordAuditLog({
    actor,
    action: 'LAB_RESULT_AMENDED',
    entityType: 'LaboratoryResult',
    entityId: saved._id,
    metadata: {
      requestNumber: labRequest.requestNumber,
      testCode: item.testCodeSnapshot,
      newVersion: saved.version,
      reason: payload.reason,
    },
    reqMeta,
  });

  return saved.populate('enteredBy lastModifiedBy verifiedBy', 'username displayName');
};

const formatRecipientListText = (doctors) => {
  if (!doctors.length) return 'selected OPD doctors';
  const names = doctors.map((d) => d.displayName || d.username);
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
};

const deliverFinalReportNotifications = async ({
  labRequest,
  items,
  patient,
  targetDoctors,
  isRadiologyOnly,
  recipientMode,
}) => {
  const testSummary = items.map((it) => it.testNameSnapshotEn).filter(Boolean).join(', ');
  const existingDeliveries = new Set(
    (labRequest.reportDeliveries || [])
      .filter((d) => d.deliveryStatus === 'DELIVERED')
      .map((d) => String(d.doctorId))
  );

  const newlyDelivered = [];
  for (const doc of targetDoctors) {
    const docIdStr = String(doc._id);
    if (existingDeliveries.has(docIdStr)) continue;

    try {
      const notif = await dispatchNotification({
        recipientUserId: doc._id,
        recipientRole: doc.role || ROLES.OPD_DOCTOR,
        type: 'LAB_READY',
        titleEn: `${isRadiologyOnly ? 'Radiology' : 'Lab'} Report Ready: ${labRequest.requestNumber}`,
        titleAm: `የምርመራ ውጤት ዝግጁ ነው: ${labRequest.requestNumber}`,
        messageEn: `${patient?.fullName || 'Patient'} (${patient?.patientCode || ''}) · ${testSummary || 'Diagnostic investigation'} finalized.`,
        messageAm: `ለ${patient?.fullName || 'ታካሚ'} (${patient?.patientCode || ''}) የምርመራ ውጤት ተጠናቋል።`,
        severity: 'INFO',
        entityType: 'LaboratoryRequest',
        entityId: labRequest._id.toString(),
        relatedPatientId: labRequest.patientId,
        relatedVisitId: labRequest.visitId,
        targetRoute: `/opd/consultation/${labRequest.visitId}?patientId=${labRequest.patientId}&visitId=${labRequest.visitId}&labRequestId=${labRequest._id}&tab=results`,
        sourceDepartment: isRadiologyOnly ? 'RADIOLOGY' : 'LABORATORY',
        metadata: {
          requestNumber: labRequest.requestNumber,
          recipientMode,
        },
        dedupeKey: `lab-final:${labRequest._id}:${docIdStr}`,
      });

      await recordPatientTransfer({
        patientId: labRequest.patientId,
        visitId: labRequest.visitId,
        requestId: String(labRequest._id),
        fromDepartment: isRadiologyOnly ? 'RADIOLOGY' : 'LABORATORY',
        toDepartment: 'OPD',
        toRole: doc.role || ROLES.OPD_DOCTOR,
        fromUserId: labRequest.verifiedBy || null,
        toUserId: doc._id,
        originalSenderUserId: labRequest.originalSenderUserId || labRequest.orderedByDoctorId || null,
        originalRequestingOpdId: labRequest.orderedByDoctorId || null,
        recipientMode:
          recipientMode === 'RETURN_TO_SENDER' ||
          recipientMode === 'DEFAULT_ADMIN' ||
          recipientMode === 'SPECIFIC_USER' ||
          recipientMode === 'SELECTED'
            ? recipientMode
            : 'ALL_OPD',
        routingStatus: recipientMode === 'RETURN_TO_SENDER' ? 'RETURNED' : 'SENT',
        returnedAt: recipientMode === 'RETURN_TO_SENDER' ? new Date() : null,
        reason: `${isRadiologyOnly ? 'Radiology' : 'Lab'} report finalized (${labRequest.requestNumber}): ${testSummary || 'Ready for review'}`,
        workflowStatus: 'RESULTS_READY',
        targetRoute: `/opd/consultation/${labRequest.visitId}?patientId=${labRequest.patientId}&visitId=${labRequest.visitId}&labRequestId=${labRequest._id}&tab=results`,
        entityType: 'LaboratoryRequest',
        entityId: String(labRequest._id),
        dedupeKey: `transfer-lab-ready:${labRequest._id}:${docIdStr}`,
      });

      newlyDelivered.push({
        doctorId: doc._id,
        doctorName: doc.displayName || doc.username,
        deliveredAt: new Date(),
        notificationId: notif?._id || null,
        deliveryStatus: 'DELIVERED',
        errorMessage: '',
      });
    } catch (deliveryErr) {
      newlyDelivered.push({
        doctorId: doc._id,
        doctorName: doc.displayName || doc.username,
        deliveredAt: new Date(),
        notificationId: null,
        deliveryStatus: 'FAILED',
        errorMessage: deliveryErr?.message || 'Notification delivery failed',
      });
    }
  }

  if (newlyDelivered.length > 0) {
    const successfulIds = newlyDelivered
      .filter((d) => d.deliveryStatus === 'DELIVERED')
      .map((d) => String(d.doctorId));

    // Replace any previous FAILED record for newly succeeded doctors cleanly
    await LaboratoryRequest.findByIdAndUpdate(labRequest._id, {
      $pull: { reportDeliveries: { doctorId: { $in: successfulIds }, deliveryStatus: 'FAILED' } },
    });
    await LaboratoryRequest.findByIdAndUpdate(labRequest._id, {
      $push: { reportDeliveries: { $each: newlyDelivered } },
    });
  }

  for (const doc of targetDoctors) {
    emitEvent(
      'lab:result_ready',
      {
        labRequestId: labRequest._id.toString(),
        requestNumber: labRequest.requestNumber,
        patientId: labRequest.patientId?.toString(),
        visitId: labRequest.visitId?.toString(),
      },
      `user:${doc._id.toString()}`
    );
  }
  if (recipientMode === 'ALL' || recipientMode === 'ALL_OPD') {
    emitEvent(
      'lab:result_ready',
      {
        labRequestId: labRequest._id.toString(),
        requestNumber: labRequest.requestNumber,
        patientId: labRequest.patientId?.toString(),
        visitId: labRequest.visitId?.toString(),
      },
      `role:${ROLES.OPD_DOCTOR}`
    );
  }
  emitEvent(
    'lab:result_ready',
    {
      labRequestId: labRequest._id.toString(),
      requestNumber: labRequest.requestNumber,
      patientId: labRequest.patientId?.toString(),
      visitId: labRequest.visitId?.toString(),
    },
    `role:${ROLES.SYSTEM_ADMIN}`
  );
  emitEvent('queue:updated', {
    action: 'LAB_RESULTS_READY',
    labRequestId: labRequest._id.toString(),
    visitId: labRequest.visitId?.toString(),
  });

  return newlyDelivered;
};

export const finalizeLabRequestReport = async (
  requestId,
  payload = {},
  actor,
  reqMeta = {}
) => {
  const rawMode = String(payload?.recipientMode || 'ALL').toUpperCase();
  const recipientMode = [
    'ALL',
    'SELECTED',
    'RETURN_TO_SENDER',
    'ALL_OPD',
    'DEFAULT_ADMIN',
    'SPECIFIC_USER',
  ].includes(rawMode)
    ? rawMode
    : 'ALL';
  const requestedIds = Array.from(
    new Set((payload?.recipientDoctorIds || []).map((id) => String(id)))
  );

  // Resolve active recipients dynamically from User collection
  let targetDoctors = [];
  if (recipientMode === 'RETURN_TO_SENDER' || recipientMode === 'DEFAULT_ADMIN' || recipientMode === 'SPECIFIC_USER') {
    const resolved = await resolveRoutingTargets({
      mode: recipientMode,
      targetUserId: payload?.recipientUserId || requestedIds[0] || null,
      department: 'OPD',
      requestId,
      entityType: 'LaboratoryRequest',
      workflow: 'LAB_TO_OPD',
    });
    targetDoctors = resolved.targetUsers;
  } else if (recipientMode === 'SELECTED') {
    if (requestedIds.length === 0) {
      throw new ApiError(
        400,
        'RECIPIENT_REQUIRED',
        'Select at least one OPD Doctor recipient, or choose All Active OPD Doctors.'
      );
    }
    targetDoctors = await User.find({
      _id: { $in: requestedIds },
      role: { $in: [ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN] },
      isActive: true,
    })
      .select('_id username displayName role')
      .lean();
    if (targetDoctors.length !== requestedIds.length) {
      throw new ApiError(
        400,
        'INVALID_RECIPIENT',
        'One or more selected OPD physician recipients are invalid or inactive.'
      );
    }
  } else {
    targetDoctors = await User.find({
      role: { $in: [ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN] },
      isActive: true,
    })
      .select('_id username displayName role')
      .sort({ displayName: 1, username: 1 })
      .lean();
  }

  const session = await mongoose.startSession();
  let finalizedData = null;

  try {
    await session.withTransaction(async () => {
      const labRequest = await LaboratoryRequest.findById(requestId).session(session);
      const items = await LaboratoryRequestItem.find({ labRequestId: requestId }).session(session);
      const isRadiologyOnly =
        items.length > 0 && items.every((i) => i.departmentTypeSnapshot === 'RADIOLOGY');

      // Idempotent guard before payment-gate RESULTS_READY error: if already finalized, only ensure deliveries
      if (labRequest && labRequest.workflowStatus === 'RESULTS_READY') {
        const patient = await Patient.findById(labRequest.patientId).session(session).lean();
        finalizedData = {
          labRequest: labRequest.toObject(),
          items,
          patient,
          isRadiologyOnly,
          alreadyFinalized: true,
        };
        return;
      }

      await verifyLabPaymentGate(labRequest, items, session);

      // Ensure ordering doctor receives report when mode === ALL even if ordered by Admin
      const targetIdSet = new Set(targetDoctors.map((d) => String(d._id)));
      if (
        recipientMode === 'ALL' &&
        labRequest.orderedByDoctorId &&
        !targetIdSet.has(String(labRequest.orderedByDoctorId))
      ) {
        const orderer = await User.findById(labRequest.orderedByDoctorId)
          .select('_id username displayName role isActive')
          .session(session)
          .lean();
        if (orderer && orderer.isActive) {
          targetDoctors.push(orderer);
          targetIdSet.add(String(orderer._id));
        }
      }

      const reportKind = isRadiologyOnly ? 'radiology' : 'laboratory';
      const deliverySummaryText =
        recipientMode === 'ALL' || recipientMode === 'ALL_OPD'
          ? `Final ${reportKind} report successfully sent to all active OPD doctors.`
          : recipientMode === 'RETURN_TO_SENDER'
          ? `Final ${reportKind} report returned to original sender (${formatRecipientListText(targetDoctors)}).`
          : recipientMode === 'DEFAULT_ADMIN'
          ? `Final ${reportKind} report successfully sent to Default Admin (${formatRecipientListText(targetDoctors)}).`
          : `Final ${reportKind} report successfully sent to ${formatRecipientListText(targetDoctors)}.`;

      const results = await LaboratoryResult.find({ labRequestId: requestId }).session(session);
      const resultMap = new Map(results.map((r) => [r.labRequestItemId.toString(), r]));

      for (const it of items) {
        const resDoc = resultMap.get(it._id.toString());
        if (!resDoc) {
          throw new ApiError(
            400,
            'INCOMPLETE_RESULTS',
            `Cannot finalize report until results are entered for "${it.testNameSnapshotEn}".`
          );
        }
        if (it.departmentTypeSnapshot === 'RADIOLOGY') {
          if (!String(resDoc.radiologyFindings || '').trim() || !String(resDoc.impression || '').trim()) {
            throw new ApiError(
              400,
              'RADIOLOGY_FIELDS_REQUIRED',
              `Radiology report for "${it.testNameSnapshotEn}" requires both Findings and Impression before finalizing.`
            );
          }
        } else {
          const hasEnteredValue = (resDoc.parameters || []).some(
            (p) => String(p.value || '').trim().length > 0
          );
          if (!hasEnteredValue) {
            throw new ApiError(
              400,
              'LAB_PARAMETERS_REQUIRED',
              `Enter at least one parameter value for "${it.testNameSnapshotEn}" before finalizing.`
            );
          }
        }
      }

      const now = new Date();
      for (const resDoc of results) {
        resDoc.resultStatus = 'FINALIZED';
        resDoc.verifiedBy = actor._id;
        resDoc.lastModifiedBy = actor._id;
        resDoc.finalizedAt = now;
        resDoc.lastSavedAt = now;
        await resDoc.save({ session });
      }

      labRequest.workflowStatus = 'RESULTS_READY';
      labRequest.completedAt = now;
      if (recipientMode === 'RETURN_TO_SENDER') {
        labRequest.returnedToSenderAt = now;
      }
      labRequest.reportRecipientMode = recipientMode;
      labRequest.deliveredToDoctorIds = targetDoctors.map((d) => d._id);
      labRequest.deliverySummaryText = deliverySummaryText;
      await labRequest.save({ session });

      await LaboratoryRequestItem.updateMany(
        { labRequestId: labRequest._id },
        { $set: { itemStatus: 'COMPLETED' } },
        { session }
      );

      await PatientVisit.findByIdAndUpdate(
        labRequest.visitId,
        {
          $set: { status: VISIT_STATUSES.LAB_RESULTS_READY },
          $push: {
            statusHistory: {
              status: VISIT_STATUSES.LAB_RESULTS_READY,
              changedBy: actor._id,
              changedAt: now,
              note: `${deliverySummaryText} (${labRequest.requestNumber})`,
            },
          },
        },
        { session }
      );

      const patient = await Patient.findById(labRequest.patientId).session(session).lean();

      await recordAuditLog({
        actor,
        action: 'LAB_REPORT_FINALIZED',
        entityType: 'LaboratoryRequest',
        entityId: labRequest._id,
        metadata: {
          requestNumber: labRequest.requestNumber,
          sampleNumber: labRequest.sampleNumber,
          itemCount: items.length,
          recipientMode,
          recipientCount: targetDoctors.length,
        },
        reqMeta,
      });

      finalizedData = {
        labRequest: labRequest.toObject(),
        items,
        patient,
        isRadiologyOnly,
        alreadyFinalized: false,
      };
    });
  } finally {
    await session.endSession();
  }

  // Deliver notifications outside core finalization transaction so finalized report is never rolled back
  const activeRecipients = finalizedData.alreadyFinalized
    ? await User.find({
        _id: { $in: finalizedData.labRequest.deliveredToDoctorIds || [] },
        isActive: true,
      })
        .select('_id username displayName role')
        .lean()
    : targetDoctors;

  await deliverFinalReportNotifications({
    labRequest: finalizedData.labRequest,
    items: finalizedData.items,
    patient: finalizedData.patient,
    targetDoctors: activeRecipients,
    isRadiologyOnly: finalizedData.isRadiologyOnly,
    recipientMode: finalizedData.labRequest.reportRecipientMode || recipientMode,
  });

  const refreshed = await LaboratoryRequest.findById(requestId)
    .populate('deliveredToDoctorIds', 'username displayName role')
    .lean();

  return refreshed || finalizedData.labRequest;
};

export const generateLabReportPdfBuffer = async (requestId) => {
  const details = await getLabRequestDetails(requestId);
  const settings = await getOrCreateGlobalSettings();

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 38, bufferPages: true });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const p = details.patientId || {};
    const v = details.visitId || {};
    const dr = details.orderedByDoctorId || {};
    const reportDate = new Date(details.completedAt || details.updatedAt).toLocaleString();

    drawClinicPdfHeader(doc, {
      clinicName: settings.clinicNameEn || 'Bethzatha Medium Clinic',
      address: settings.address || 'Addis Ababa, Ethiopia',
      phone: settings.phone || '',
      email: settings.email || '',
      title: 'DIAGNOSTIC LABORATORY & RADIOLOGY REPORT',
      subtitle: settings.labReportHeaderNote || '',
      metaRight: [
        `Request #: ${details.requestNumber}`,
        `Status: ${details.workflowStatus}`,
        `Reported: ${reportDate}`,
      ],
    });

    drawPdfInfoCard(
      doc,
      [
        ['Patient Name', p.fullName || '—'],
        ['Patient ID', p.patientCode || '—'],
        ['Sex / Age', `${p.sex || '—'} / ${p.ageYears != null ? `${p.ageYears} yrs` : '—'}`],
        ['Phone', p.phone || '—'],
        ['Visit No', v.visitNumber || '—'],
        ['Specimen / Sample No', details.sampleNumber || 'N/A'],
        ['Sample Collected', details.sampleCollectedAt ? new Date(details.sampleCollectedAt).toLocaleString() : '—'],
        ['Requesting Physician', dr.displayName || dr.username || '—'],
      ],
      { columns: 2, bg: CLINIC_PDF_COLORS.softBlue, border: CLINIC_PDF_COLORS.border }
    );

    const left = doc.page.margins.left;
    const usableW = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    for (const item of details.items || []) {
      const res = item.result;
      const catLabel = item.testTypeId?.categoryId?.nameEn || item.departmentTypeSnapshot;
      ensurePdfSpace(doc, 95);
      drawPdfSectionHeading(doc, `${item.testNameSnapshotEn}  (${catLabel})`, {
        accent: item.departmentTypeSnapshot === 'RADIOLOGY' ? '#6366F1' : CLINIC_PDF_COLORS.teal,
      });

      if (!res) {
        doc.fontSize(8.8).fillColor(CLINIC_PDF_COLORS.muted).text('Result entry pending.');
        doc.moveDown(0.6);
        continue;
      }

      if (item.departmentTypeSnapshot === 'RADIOLOGY') {
        drawPdfInfoCard(
          doc,
          [
            ['Examination Type', res.examinationType || item.testNameSnapshotEn],
            ['Clinical Indication', res.clinicalIndication || details.clinicalNotes || '—'],
            ...(res.technique ? [['Technique', res.technique]] : []),
          ],
          { columns: 1, bg: CLINIC_PDF_COLORS.lightGray, border: CLINIC_PDF_COLORS.borderLight }
        );
        doc
          .font('Helvetica-Bold')
          .fontSize(8.8)
          .fillColor(CLINIC_PDF_COLORS.navy)
          .text('Findings:')
          .font('Helvetica')
          .fillColor(CLINIC_PDF_COLORS.textSecondary)
          .text(res.radiologyFindings || '—', { indent: 6 });
        doc.moveDown(0.35);
        ensurePdfSpace(doc, 46);
        const impY = doc.y;
        const impText = res.impression || '—';
        const impH = Math.max(24, doc.heightOfString(impText, { width: usableW - 18 }) + 18);
        doc.roundedRect(left, impY, usableW, impH, 4).fillAndStroke(CLINIC_PDF_COLORS.softTeal, CLINIC_PDF_COLORS.teal);
        doc.font('Helvetica-Bold').fontSize(8.2).fillColor(CLINIC_PDF_COLORS.tealDark).text('IMPRESSION', left + 9, impY + 5);
        doc.font('Helvetica-Bold').fontSize(8.8).fillColor(CLINIC_PDF_COLORS.text).text(impText, left + 9, impY + 15, { width: usableW - 18 });
        doc.y = impY + impH + 7;
        if (res.recommendations) {
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor(CLINIC_PDF_COLORS.navy).text('Recommendations: ', { continued: true }).font('Helvetica').fillColor(CLINIC_PDF_COLORS.textSecondary).text(res.recommendations);
        }
        if (res.limitations) {
          doc.moveDown(0.15).font('Helvetica-Bold').fontSize(8.2).fillColor(CLINIC_PDF_COLORS.muted).text('Limitations: ', { continued: true }).font('Helvetica').text(res.limitations);
        }
      } else {
        const itemMode = inferInterpretationMode({
          category: item.testTypeId?.categoryId || null,
          test: item.testTypeId || { code: item.testCodeSnapshot, nameEn: item.testNameSnapshotEn },
        });

        drawPdfTable(doc, {
          headerBg: CLINIC_PDF_COLORS.navy,
          fontSize: 8,
          headerFontSize: 7.8,
          columns: [
            { key: 'label', label: 'Test / Parameter', flex: 2.2, bold: true },
            {
              key: 'value',
              label: 'Result',
              flex: 1.2,
              bold: true,
              align: 'right',
              getColor: (_val, row) => getFlagPdfStyle(row.flag).color,
            },
            { key: 'unit', label: 'Unit', flex: 0.9 },
            { key: 'referenceRange', label: 'Reference Range', flex: 1.5 },
            {
              key: 'flag',
              label: 'Flag',
              flex: 1.15,
              bold: true,
              align: 'center',
              getColor: (val) => getFlagPdfStyle(val).color,
            },
            { key: 'comment', label: 'Comment', flex: 1.2 },
          ],
          rows: (res.parameters || []).map((prm) => ({
            ...prm,
            unit: prm.unit || '—',
            referenceRange: prm.referenceRange || '—',
            comment: prm.comment || '—',
          })),
          getRowStyle: (row) => {
            const st = getFlagPdfStyle(row.flag);
            return ['NORMAL', 'NEGATIVE', 'NON_REACTIVE', 'PENDING', 'NOT_APPLICABLE'].includes(String(row.flag || '').toUpperCase())
              ? null
              : { bg: st.bg };
          },
          subRowRenderer:
            itemMode === 'PER_PARAMETER'
              ? (row, yPos, ctx) => {
                  if (!row.interpretation || !String(row.interpretation).trim()) return yPos;
                  const txt = `Clinical Interpretation (${row.label}): ${String(row.interpretation).trim()}`;
                  doc.font('Helvetica-Oblique').fontSize(7.6);
                  const h = doc.heightOfString(txt, { width: ctx.usableW - 22 }) + 8;
                  let curY = yPos;
                  if (curY + h > ctx.bottomLimit) {
                    doc.addPage();
                    curY = ctx.redrawHeader();
                  }
                  doc.rect(ctx.left, curY, ctx.usableW, h).fill(CLINIC_PDF_COLORS.softTeal);
                  doc.rect(ctx.left, curY, 2.5, h).fill(CLINIC_PDF_COLORS.teal);
                  doc.fillColor(CLINIC_PDF_COLORS.textSecondary).text(txt, ctx.left + 10, curY + 4, {
                    width: ctx.usableW - 20,
                  });
                  doc.font('Helvetica');
                  return curY + h;
                }
              : null,
        });

        const structuredSections = res.structuredInterpretation?.sections;
        const hasStructured =
          structuredSections &&
          Object.values(structuredSections).some((val) => String(val || '').trim().length > 0);

        if ((itemMode === 'WHOLE_TEST' && (hasStructured || res.interpretation)) || (!hasStructured && res.interpretation)) {
          const boxLines = hasStructured && itemMode === 'WHOLE_TEST'
            ? [
                ['Result Summary', structuredSections.resultSummary],
                ['Abnormal Findings', structuredSections.abnormalFindings],
                ['Clinical Significance', structuredSections.clinicalSignificance],
                ['Possible Clinical Associations', structuredSections.possibleClinicalAssociations],
                ['Previous Result Comparison', structuredSections.previousResultComparison],
                ['Correlation With Clinical Findings', structuredSections.correlationWithClinicalFindings],
                ['Recommendations for Clinical Review', structuredSections.recommendationsForReview],
                ['Limitations', structuredSections.limitations],
              ].filter(([, val]) => val && String(val).trim())
            : [[itemMode === 'WHOLE_TEST' ? 'Clinical Interpretation' : 'Overall Summary Note', res.interpretation]];

          let estH = 26;
          doc.font('Helvetica').fontSize(8);
          boxLines.forEach(([k, val]) => {
            estH += doc.heightOfString(`${k}: ${val}`, { width: usableW - 20 }) + 4;
          });
          ensurePdfSpace(doc, Math.min(estH + 10, 260));
          const boxY = doc.y;
          doc.roundedRect(left, boxY, usableW, estH, 5).fillAndStroke(CLINIC_PDF_COLORS.softTeal, CLINIC_PDF_COLORS.teal);
          doc
            .font('Helvetica-Bold')
            .fontSize(8.4)
            .fillColor(CLINIC_PDF_COLORS.tealDark)
            .text(
              itemMode === 'WHOLE_TEST'
                ? 'CLINICAL INTERPRETATION (UNIFIED WHOLE-TEST)'
                : 'OVERALL SUMMARY NOTE',
              left + 10,
              boxY + 6
            );
          let lineY = boxY + 19;
          boxLines.forEach(([k, val]) => {
            const isAbn = k === 'Abnormal Findings';
            doc
              .font('Helvetica-Bold')
              .fontSize(7.9)
              .fillColor(isAbn ? CLINIC_PDF_COLORS.red : CLINIC_PDF_COLORS.navy)
              .text(`${k}: `, left + 10, lineY, { continued: true, width: usableW - 20 })
              .font('Helvetica')
              .fillColor(isAbn ? CLINIC_PDF_COLORS.red : CLINIC_PDF_COLORS.textSecondary)
              .text(String(val).trim(), { width: usableW - 20 });
            lineY = doc.y + 2.5;
          });
          doc.y = Math.max(boxY + estH, lineY) + 7;
        }
      }

      const techName =
        res.verifiedBy?.displayName ||
        res.verifiedBy?.username ||
        res.enteredBy?.displayName ||
        'Laboratory Staff';
      ensurePdfSpace(doc, 32);
      const sigY = doc.y;
      doc
        .font('Helvetica')
        .fontSize(7.8)
        .fillColor(CLINIC_PDF_COLORS.muted)
        .text(
          `Status: ${res.resultStatus}  |  Performed / Verified by: ${techName}  |  Version: v${res.version || 1}${
            res.finalizedAt ? `  |  Finalized: ${new Date(res.finalizedAt).toLocaleString()}` : ''
          }`,
          left,
          sigY
        );
      doc.moveDown(0.75);
    }

    ensurePdfSpace(doc, 32);
    doc
      .font('Helvetica-Oblique')
      .fontSize(7.2)
      .fillColor(CLINIC_PDF_COLORS.muted)
      .text(CLINICAL_INTERPRETATION_DISCLAIMER, { align: 'center' });

    if (settings.labReportFooterNote) {
      doc.moveDown(0.2).fontSize(7.2).text(settings.labReportFooterNote, { align: 'center' });
    }

    attachPdfFooters(doc, {
      clinicName: settings.clinicNameEn || 'Bethzatha Medium Clinic',
      showConfidential: true,
    });

    doc.end();
  });
};

// Admin Configurable Lab & Radiology Catalog
export const createCategory = async (payload, actor, reqMeta = {}) => {
  const cat = await TestCategory.create({
    code: payload.code.trim().toUpperCase(),
    nameEn: payload.nameEn.trim(),
    nameAm: payload.nameAm?.trim() || '',
    departmentType: payload.departmentType,
    description: payload.description?.trim() || '',
    sortOrder: payload.sortOrder ?? 100,
    accentColor: payload.accentColor?.trim() || 'teal',
    isActive: payload.isActive ?? true,
  });

  await recordAuditLog({
    actor,
    action: 'LAB_CATEGORY_CREATED',
    entityType: 'TestCategory',
    entityId: cat._id,
    metadata: { code: cat.code, nameEn: cat.nameEn },
    reqMeta,
  });
  return cat;
};

export const updateCategory = async (categoryId, payload, actor, reqMeta = {}) => {
  const category = await TestCategory.findById(categoryId);
  if (!category) {
    throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Test category not found.');
  }

  Object.assign(category, payload);
  if (payload.code) category.code = payload.code.trim().toUpperCase();
  if (payload.nameEn) category.nameEn = payload.nameEn.trim();
  if (payload.nameAm !== undefined) category.nameAm = payload.nameAm.trim();
  if (payload.description !== undefined) category.description = payload.description.trim();
  await category.save();

  await recordAuditLog({
    actor,
    action: 'LAB_CATEGORY_UPDATED',
    entityType: 'TestCategory',
    entityId: category._id,
    metadata: { code: category.code, nameEn: category.nameEn, isActive: category.isActive },
    reqMeta,
  });
  return category;
};

export const deleteCategory = async (categoryId, actor, reqMeta = {}) => {
  const category = await TestCategory.findById(categoryId);
  if (!category) {
    throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Test category not found.');
  }

  const assignedTestsCount = await LaboratoryTestType.countDocuments({ categoryId: category._id });
  if (assignedTestsCount > 0) {
    throw new ApiError(
      409,
      'CATEGORY_IN_USE',
      `Cannot delete category "${category.nameEn}" because ${assignedTestsCount} test(s) belong to it. Deactivate it or reassign tests first.`
    );
  }

  await category.deleteOne();
  await recordAuditLog({
    actor,
    action: 'LAB_CATEGORY_DELETED',
    entityType: 'TestCategory',
    entityId: category._id,
    metadata: { code: category.code, nameEn: category.nameEn },
    reqMeta,
  });
  return { deletedCategoryId: String(category._id), code: category.code };
};

const normalizePackageFields = async (payload, selfId = null, existing = null) => {
  const isPackage =
    payload.isPackage !== undefined ? Boolean(payload.isPackage) : Boolean(existing?.isPackage);
  let parentPackageId =
    payload.parentPackageId !== undefined
      ? payload.parentPackageId || null
      : existing?.parentPackageId || null;

  if (isPackage) {
    parentPackageId = null;
  } else if (parentPackageId) {
    if (selfId && String(parentPackageId) === String(selfId)) {
      throw new ApiError(400, 'INVALID_PARENT_PACKAGE', 'A test cannot reference itself as its parent package.');
    }
    const parentPkg = await LaboratoryTestType.findById(parentPackageId).select('isPackage nameEn').lean();
    if (!parentPkg) {
      throw new ApiError(404, 'PARENT_PACKAGE_NOT_FOUND', 'Selected parent package does not exist.');
    }
    if (!parentPkg.isPackage) {
      throw new ApiError(
        400,
        'INVALID_PARENT_PACKAGE',
        `"${parentPkg.nameEn}" is not marked as a Complete Package.`
      );
    }
  }

  let individuallySelectable =
    payload.individuallySelectable !== undefined
      ? Boolean(payload.individuallySelectable)
      : existing
      ? existing.individuallySelectable !== false
      : true;

  // If newly linked to a parent package and caller did not explicitly override individuallySelectable, lock it by default
  if (!isPackage && parentPackageId && payload.individuallySelectable === undefined && !existing?.parentPackageId) {
    individuallySelectable = false;
  }

  const rawComponents =
    payload.includedComponents !== undefined
      ? payload.includedComponents
      : existing?.includedComponents || [];
  const seenComp = new Set();
  const includedComponents = [];
  for (const item of rawComponents) {
    const trimmed = String(item || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seenComp.has(key)) continue;
    seenComp.add(key);
    includedComponents.push(trimmed);
  }

  return {
    isPackage,
    individuallySelectable,
    parentPackageId,
    includedComponents: isPackage ? includedComponents : [],
  };
};

const buildInterpretationConfig = (payload, category, existing = null) => {
  const mode = inferInterpretationMode({
    category,
    test: {
      code: payload.code || existing?.code,
      nameEn: payload.nameEn || existing?.nameEn,
      interpretationMode: payload.interpretationMode || existing?.interpretationMode,
    },
  });

  const defaultWhole = getDefaultWholeTestInterpretationTemplates({
    category,
    test: { code: payload.code || existing?.code, nameEn: payload.nameEn || existing?.nameEn },
  });
  const rawWhole =
    payload.wholeTestInterpretationTemplates !== undefined
      ? payload.wholeTestInterpretationTemplates
      : existing?.wholeTestInterpretationTemplates;

  const hasWholeContent =
    rawWhole &&
    (rawWhole.normal ||
      rawWhole.commonAbnormal ||
      rawWhole.clinicalSignificance ||
      rawWhole.limitations ||
      (Array.isArray(rawWhole.samplePatterns) && rawWhole.samplePatterns.length > 0));

  const wholeTestInterpretationTemplates = hasWholeContent
    ? {
        normal: rawWhole.normal ?? '',
        commonAbnormal: rawWhole.commonAbnormal ?? '',
        clinicalSignificance: rawWhole.clinicalSignificance ?? '',
        limitations: rawWhole.limitations ?? '',
        samplePatterns: Array.isArray(rawWhole.samplePatterns) ? rawWhole.samplePatterns : [],
      }
    : defaultWhole;

  const parameterTemplates = (payload.parameterTemplates ?? existing?.parameterTemplates ?? []).map((p) => {
    const plain = typeof p.toObject === 'function' ? p.toObject() : { ...p };
    const defaults = getDefaultParameterInterpretationTemplates({
      param: plain,
      category,
      test: { code: payload.code || existing?.code, nameEn: payload.nameEn || existing?.nameEn, sampleType: payload.sampleType || existing?.sampleType },
    });
    const cur = plain.interpretationTemplates || {};
    const hasCur = Object.values(cur).some((v) => String(v || '').trim().length > 0);
    return {
      ...plain,
      interpretationTemplates: hasCur
        ? {
            normal: cur.normal ?? '',
            low: cur.low ?? '',
            high: cur.high ?? '',
            positive: cur.positive ?? '',
            negative: cur.negative ?? '',
            abnormal: cur.abnormal ?? '',
            clinicalSignificance: cur.clinicalSignificance ?? '',
            limitations: cur.limitations ?? '',
          }
        : defaults,
    };
  });

  return {
    interpretationMode: mode,
    wholeTestInterpretationTemplates,
    parameterTemplates,
  };
};

export const createTestType = async (payload, actor, reqMeta = {}) => {
  const category = await TestCategory.findById(payload.categoryId);
  if (!category) {
    throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Test category not found.');
  }

  const normalizedPrice =
    payload.price === '' || payload.price === undefined || payload.price === null
      ? null
      : Number(payload.price);

  if (![ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(actor.role) && normalizedPrice !== null) {
    throw new ApiError(
      403,
      'PRICE_EDIT_ADMIN_ONLY',
      'Only System Admin can configure test pricing. Leave price blank when creating a test type as Laboratory/Radiology staff.'
    );
  }

  const packageFields = await normalizePackageFields(payload);
  const interpFields = buildInterpretationConfig(payload, category, null);

  const test = await LaboratoryTestType.create({
    ...payload,
    ...packageFields,
    ...interpFields,
    code: payload.code.trim().toUpperCase(),
    price: [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(actor.role) ? normalizedPrice : null,
  });

  await recordAuditLog({
    actor,
    action: 'LAB_TEST_TYPE_CREATED',
    entityType: 'LaboratoryTestType',
    entityId: test._id,
    metadata: {
      code: test.code,
      nameEn: test.nameEn,
      price: test.price,
      isPackage: test.isPackage,
      individuallySelectable: test.individuallySelectable,
      interpretationMode: test.interpretationMode,
    },
    reqMeta,
  });
  return test.populate([
    { path: 'categoryId', select: 'code nameEn nameAm departmentType accentColor sortOrder isActive' },
    { path: 'parentPackageId', select: 'code nameEn nameAm price isPackage' },
  ]);
};

export const updateTestType = async (testId, payload, actor, reqMeta = {}) => {
  const test = await LaboratoryTestType.findById(testId);
  if (!test) {
    throw new ApiError(404, 'TEST_TYPE_NOT_FOUND', 'Test type not found.');
  }

  const targetCategory = payload.categoryId
    ? await TestCategory.findById(payload.categoryId)
    : await TestCategory.findById(test.categoryId);
  if (!targetCategory) {
    throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Target test category not found.');
  }

  const nextPayload = { ...payload };
  if (Object.prototype.hasOwnProperty.call(nextPayload, 'price')) {
    const incomingPrice =
      nextPayload.price === '' || nextPayload.price === null || nextPayload.price === undefined
        ? null
        : Number(nextPayload.price);
    const existingPrice = test.price === undefined ? null : test.price;
    if (![ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(actor.role) && incomingPrice !== existingPrice) {
      throw new ApiError(
        403,
        'PRICE_EDIT_ADMIN_ONLY',
        'Only System Admin can modify test pricing. Laboratory/Radiology staff may edit reference ranges and clinical interpretation templates.'
      );
    }
    nextPayload.price = incomingPrice;
  }

  const packageFields = await normalizePackageFields(nextPayload, test._id, test);
  // Snapshot previous template version before updating (never alters historical finalized reports!)
  const prevHistory = Array.isArray(test.templateHistory) ? test.templateHistory : [];
  prevHistory.push({
    version: Number(test.templateVersion || 1),
    savedAt: new Date(),
    savedBy: actor._id,
    savedByName: actor.displayName || actor.username || '',
    note: 'Updated reference ranges / clinical interpretation templates',
    interpretationMode: test.interpretationMode || 'PER_PARAMETER',
    wholeTestInterpretationTemplates: test.wholeTestInterpretationTemplates || {},
    parameterTemplates: (test.parameterTemplates || []).map((p) =>
      typeof p.toObject === 'function' ? p.toObject() : p
    ),
  });
  test.templateHistory = prevHistory.slice(-25);
  test.templateVersion = Number(test.templateVersion || 1) + 1;

  const interpFields = buildInterpretationConfig(nextPayload, targetCategory, test);
  Object.assign(test, nextPayload, packageFields, interpFields);
  if (nextPayload.code) test.code = nextPayload.code.trim().toUpperCase();
  await test.save();

  await recordAuditLog({
    actor,
    action: 'LAB_TEST_TYPE_UPDATED',
    entityType: 'LaboratoryTestType',
    entityId: test._id,
    metadata: {
      code: test.code,
      price: test.price,
      isActive: test.isActive,
      isPackage: test.isPackage,
      individuallySelectable: test.individuallySelectable,
      parentPackageId: test.parentPackageId,
      interpretationMode: test.interpretationMode,
    },
    reqMeta,
  });
  return test.populate([
    { path: 'categoryId', select: 'code nameEn nameAm departmentType accentColor sortOrder isActive' },
    { path: 'parentPackageId', select: 'code nameEn nameAm price isPackage' },
  ]);
};

export const getTestTypeTemplateHistory = async (testId) => {
  const test = await LaboratoryTestType.findById(testId)
    .select('code nameEn interpretationMode templateVersion templateHistory')
    .populate('templateHistory.savedBy', 'username displayName role')
    .lean();
  if (!test) {
    throw new ApiError(404, 'TEST_TYPE_NOT_FOUND', 'Test type not found.');
  }
  return {
    testId: test._id,
    code: test.code,
    nameEn: test.nameEn,
    interpretationMode: test.interpretationMode,
    currentVersion: Number(test.templateVersion || 1),
    history: [...(test.templateHistory || [])].reverse(),
  };
};

export const deleteTestType = async (testId, actor, reqMeta = {}) => {
  const test = await LaboratoryTestType.findById(testId);
  if (!test) {
    throw new ApiError(404, 'TEST_TYPE_NOT_FOUND', 'Test type not found.');
  }

  const linkedRequestsCount = await LaboratoryRequestItem.countDocuments({ testTypeId: test._id });
  if (linkedRequestsCount > 0) {
    throw new ApiError(
      409,
      'TEST_IN_USE',
      `Cannot delete "${test.nameEn}" because it is referenced by ${linkedRequestsCount} historical laboratory record(s). Deactivate it instead.`
    );
  }

  await test.deleteOne();
  await recordAuditLog({
    actor,
    action: 'LAB_TEST_TYPE_DELETED',
    entityType: 'LaboratoryTestType',
    entityId: test._id,
    metadata: { code: test.code, nameEn: test.nameEn },
    reqMeta,
  });
  return { deletedTestId: String(test._id), code: test.code };
};
