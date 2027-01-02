import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import {
  CLINIC_PDF_COLORS,
  attachPdfFooters,
  drawClinicPdfHeader,
  drawPdfInfoCard,
  drawPdfSectionHeading,
  drawPdfTable,
  ensurePdfSpace,
} from '../utils/exportDesignSystem.js';
import Patient from '../models/Patient.js';
import PatientVisit from '../models/PatientVisit.js';
import VitalSign from '../models/VitalSign.js';
import Allergy from '../models/Allergy.js';
import Consultation from '../models/Consultation.js';
import ConsultationDraft, { DRAFT_SECTIONS } from '../models/ConsultationDraft.js';
import Diagnosis from '../models/Diagnosis.js';
import TestCategory from '../models/TestCategory.js';
import LaboratoryTestType from '../models/LaboratoryTestType.js';
import LaboratoryRequest from '../models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../models/LaboratoryRequestItem.js';
import LaboratoryResult from '../models/LaboratoryResult.js';
import UltrasoundReport from '../models/UltrasoundReport.js';
import UltrasoundRequest from '../models/UltrasoundRequest.js';
import Admission from '../models/Admission.js';
import User from '../models/User.js';
import Prescription from '../models/Prescription.js';
import PrescriptionItem from '../models/PrescriptionItem.js';
import Medicine from '../models/Medicine.js';
import InventoryBatch from '../models/InventoryBatch.js';
import Appointment from '../models/Appointment.js';
import Invoice from '../models/Invoice.js';
import InvoiceItem from '../models/InvoiceItem.js';
import Payment from '../models/Payment.js';
import {
  getOrCreateGlobalSettings,
  resolveUltrasoundServiceCatalog,
} from '../models/Setting.js';
import { getNextSequence } from '../models/Counter.js';
import {
  EXPIRABLE_DAILY_VISIT_STATUSES,
  ROLES,
  VISIT_STATUSES,
} from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { ETU_ULTRASOUND_TEMPLATES } from '../constants/etuUltrasoundTemplates.js';
import {
  sanitizeReportHtml,
  extractPlainTextFromHtml,
  parseHtmlToPdfBlocks,
} from '../utils/sanitizeReportHtml.js';
import {
  getLocalYmd,
  resolveDateIntervals,
  buildDateIntervalsMongoClause,
  buildVisitDateMongoClause,
} from '../utils/dateFilter.js';
import {
  computeVisitQueueStatus,
  expirePreviousDayOpdQueueEntries,
  getClinicTodayBucket,
} from './queueLifecycle.service.js';
import { recordAuditLog } from './audit.service.js';
import { getIO } from '../config/socket.js';
import { dispatchNotification } from './notification.service.js';
import { recordPatientTransfer, acknowledgeTransfersByVisit } from './transfer.service.js';
import { resolveRoutingTargets } from './routing.service.js';
import {
  inferInterpretationMode,
  getDefaultWholeTestInterpretationTemplates,
  getDefaultParameterInterpretationTemplates,
} from '../utils/labInterpretationDefaults.js';
import {
  markLinkedAppointmentsCompleted,
  markLinkedAppointmentsInProgress,
} from './appointment.service.js';

const PRIORITY_RANK = { EMERGENCY: 0, URGENT: 1, NORMAL: 2 };
const orderAndEnrichOpdQueue = (visits = []) => {
  const now = Date.now();
  const sorted = [...visits].sort((a, b) => {
    const pa = PRIORITY_RANK[a.priority] ?? 2;
    const pb = PRIORITY_RANK[b.priority] ?? 2;
    if (pa !== pb) return pa - pb;
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });

  const waiting = sorted.filter((v) => v.status === VISIT_STATUSES.OPD_WAITING);
  const posMap = new Map();
  let lastReceivedId = null;
  let maxTime = -1;
  waiting.forEach((v, idx) => {
    posMap.set(String(v._id), idx + 1);
    const t = new Date(v.createdAt).getTime();
    if (t >= maxTime) {
      maxTime = t;
      lastReceivedId = String(v._id);
    }
  });

  return sorted.map((v) => {
    const vid = String(v._id);
    const queuePosition = posMap.get(vid) ?? null;
    return {
      ...v,
      arrivedAt: v.createdAt,
      waitingMinutes: Math.max(0, Math.round((now - new Date(v.createdAt).getTime()) / 60000)),
      queuePosition,
      isNext: queuePosition === 1,
      isLastReceived: waiting.length > 1 && vid === lastReceivedId,
    };
  });
};
import {
  getLocalYmdForTz,
  computePatientFlowStages,
  computeAppointmentsOverview,
  computeClinicalOperationsSummary,
  computeRecentNotifications,
} from './dashboardTelemetry.service.js';

const getDateBucket = (date = new Date()) => getLocalYmd(date, 'Africa/Addis_Ababa');
const formatCompactDate = (date = new Date()) => getDateBucket(date).replace(/-/g, '');
const roundMoney = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const emitEvent = (event, payload) => {
  const io = getIO();
  if (io) io.emit(event, payload);
};

const isReportVisibleToViewer = (labReq, viewerUser) => {
  if (!viewerUser || viewerUser.role !== ROLES.OPD_DOCTOR) return true;
  if (labReq.workflowStatus !== 'RESULTS_READY') return true;
  if (labReq.reportRecipientMode !== 'SELECTED') return true;
  const ordererId = String(labReq.orderedByDoctorId?._id || labReq.orderedByDoctorId || '');
  if (ordererId && ordererId === String(viewerUser._id)) return true;
  const delivered = (labReq.deliveredToDoctorIds || []).map((id) => String(id?._id || id));
  return delivered.length === 0 || delivered.includes(String(viewerUser._id));
};

const FINALIZED_RESULT_STATUSES = new Set([
  'FINALIZED',
  'FINAL',
  'COMPLETED',
  'VERIFIED',
  'PUBLISHED',
  'READY',
]);

const isFinalizedLabResult = (resultDoc) => {
  if (!resultDoc) return false;
  const normalized = String(resultDoc.resultStatus || '').trim().toUpperCase();
  return FINALIZED_RESULT_STATUSES.has(normalized);
};

const normalizeFinalizedResult = (resultDoc) => {
  if (!resultDoc) return null;
  return {
    ...resultDoc,
    resultStatus: 'FINALIZED',
    originalResultStatus: resultDoc.resultStatus || 'FINALIZED',
  };
};

const summarizePendingItemProgress = (resultDoc) => {
  if (!resultDoc || isFinalizedLabResult(resultDoc)) {
    return null;
  }
  const params = Array.isArray(resultDoc.parameters) ? resultDoc.parameters : [];
  const enteredParametersCount = params.filter((p) => String(p?.value ?? '').trim() !== '').length;
  const hasNarrative = Boolean(
    String(resultDoc.radiologyFindings || '').trim() ||
    String(resultDoc.impression || '').trim() ||
    String(resultDoc.interpretation || '').trim()
  );
  return {
    hasDraftEntry: enteredParametersCount > 0 || hasNarrative,
    enteredParametersCount,
    totalParametersCount: params.length,
    resultStatus: resultDoc.resultStatus || 'DRAFT',
    lastSavedAt: resultDoc.lastSavedAt || resultDoc.updatedAt || null,
  };
};

const mapRequestItemsWithResults = (req, reqItems, results, canViewFinal) =>
  reqItems.map((it) => {
    const reqIdStr = String(req._id);
    const itIdStr = String(it._id);
    const matched =
      results.find((r) => String(r.labRequestItemId) === itIdStr) ||
      (reqItems.length === 1
        ? results.find(
            (r) =>
              String(r.labRequestId) === reqIdStr &&
              (!r.patientId || String(r.patientId) === String(req.patientId?._id || req.patientId))
          )
        : null) ||
      null;
    const finalized = matched && isFinalizedLabResult(matched);
    return {
      ...it,
      result: canViewFinal && finalized ? normalizeFinalizedResult(matched) : null,
      pendingProgress: finalized ? null : summarizePendingItemProgress(matched),
    };
  });

export const getOpdDashboardSummary = async (viewerUser = null) => {
  await expirePreviousDayOpdQueueEntries({ emitSocket: false });
  const settings = await getOrCreateGlobalSettings();
  const tz = settings.timezone || 'Africa/Addis_Ababa';
  const todayBucket = getLocalYmdForTz(new Date(), tz);
  const finalizedReportFilter =
    viewerUser?.role === ROLES.OPD_DOCTOR
      ? {
          workflowStatus: 'RESULTS_READY',
          $or: [
            { reportRecipientMode: { $ne: 'SELECTED' } },
            { orderedByDoctorId: viewerUser._id },
            { deliveredToDoctorIds: viewerUser._id },
          ],
        }
      : { workflowStatus: 'RESULTS_READY' };

  const queueScopeFilter =
    viewerUser?.role === ROLES.OPD_DOCTOR
      ? {
          $or: [{ assignedDoctorId: viewerUser._id }, { assignedDoctorId: null }],
        }
      : {};

  const [
    waitingCount,
    inConsultationCount,
    awaitingInvestigationCount,
    awaitingLabResultsCount,
    completedConsultationsCount,
    liveQueue,
    patientFlowStages,
    appointmentsSummary,
    clinicalOperations,
    recentFinalizedReports,
    recentUltrasoundReports,
    todayPrescriptionsCount,
    pendingPrescriptionsCount,
    recentVisitsForPatients,
    recentNotifications,
  ] = await Promise.all([
    PatientVisit.countDocuments({
      visitDateBucket: todayBucket,
      status: VISIT_STATUSES.OPD_WAITING,
      ...queueScopeFilter,
    }),
    PatientVisit.countDocuments({
      visitDateBucket: todayBucket,
      status: VISIT_STATUSES.IN_CONSULTATION,
      ...queueScopeFilter,
    }),
    PatientVisit.countDocuments({
      visitDateBucket: todayBucket,
      status: { $in: [VISIT_STATUSES.LAB_PAYMENT_PENDING, VISIT_STATUSES.LAB_PAYMENT_CONFIRMED] },
      ...queueScopeFilter,
    }),
    PatientVisit.countDocuments({
      visitDateBucket: todayBucket,
      status: { $in: [VISIT_STATUSES.SAMPLE_COLLECTION, VISIT_STATUSES.IN_TESTING, VISIT_STATUSES.LAB_RESULTS_READY] },
      ...queueScopeFilter,
    }),
    PatientVisit.countDocuments({
      visitDateBucket: todayBucket,
      status: { $in: [VISIT_STATUSES.COMPLETED, VISIT_STATUSES.PHARMACY_PAYMENT_PENDING, VISIT_STATUSES.PHARMACY_PAYMENT_CONFIRMED] },
      ...queueScopeFilter,
    }),
    PatientVisit.find({
      visitDateBucket: todayBucket,
      status: {
        $nin: [
          VISIT_STATUSES.CANCELLED,
          VISIT_STATUSES.AWAITING_REGISTRATION_PAYMENT,
          VISIT_STATUSES.EXPIRED,
        ],
      },
      ...queueScopeFilter,
    })
      .sort({ tokenNumber: 1 })
      .limit(20)
      .populate('patientId', 'patientCode fullName sex ageYears phone')
      .populate('assignedDoctorId', 'username displayName')
      .lean(),
    computePatientFlowStages({ dateBucket: todayBucket }),
    computeAppointmentsOverview(todayBucket),
    computeClinicalOperationsSummary(todayBucket),
    LaboratoryRequest.find(finalizedReportFilter)
      .sort({ reportFinalizedAt: -1, updatedAt: -1 })
      .limit(8)
      .populate('patientId', 'patientCode fullName')
      .populate('visitId', 'visitNumber')
      .lean(),
    UltrasoundReport.find()
      .sort({ examinationDate: -1, createdAt: -1 })
      .limit(8)
      .populate('patientId', 'patientCode fullName sex ageYears')
      .populate('visitId', 'visitNumber')
      .populate('doctorId', 'username displayName')
      .lean(),
    Prescription.countDocuments({
      prescriptionStatus: { $ne: 'DRAFT' },
      createdAt: { $gte: new Date(`${todayBucket}T00:00:00.000Z`) },
    }),
    Prescription.countDocuments({
      prescriptionStatus: { $ne: 'DRAFT' },
      prescriptionMethod: { $ne: 'EXTERNAL_MANUAL' },
      paymentStatus: { $in: ['UNPAID', 'PARTIALLY_PAID'] },
      dispenseStatus: { $nin: ['DISPENSED', 'CANCELLED', 'EXTERNAL_PHARMACY'] },
    }),
    PatientVisit.find({
      status: { $nin: [VISIT_STATUSES.CANCELLED, VISIT_STATUSES.AWAITING_REGISTRATION_PAYMENT] },
      ...queueScopeFilter,
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .populate('patientId', 'patientCode fullName sex ageYears phone')
      .lean(),
    computeRecentNotifications({ role: ROLES.OPD_DOCTOR, limit: 6 }),
  ]);

  const seenPatIds = new Set();
  const recentPatients = [];
  for (const rv of recentVisitsForPatients) {
    const pid = rv.patientId?._id?.toString();
    if (pid && !seenPatIds.has(pid)) {
      seenPatIds.add(pid);
      recentPatients.push({
        ...rv.patientId,
        lastVisitId: rv._id,
        lastVisitNumber: rv.visitNumber,
        lastVisitStatus: rv.status,
        lastVisitDate: rv.createdAt,
      });
      if (recentPatients.length >= 6) break;
    }
  }

  const orderedLiveQueue = orderAndEnrichOpdQueue(liveQueue);
  const ACTIVE_OPD_STAGE_SET = new Set([
    VISIT_STATUSES.OPD_WAITING,
    VISIT_STATUSES.IN_CONSULTATION,
    VISIT_STATUSES.LAB_RESULTS_READY,
    VISIT_STATUSES.LAB_PAYMENT_PENDING,
    VISIT_STATUSES.LAB_PAYMENT_CONFIRMED,
    VISIT_STATUSES.SAMPLE_COLLECTION,
    VISIT_STATUSES.IN_TESTING,
  ]);
  const activeLiveQueue = orderedLiveQueue.filter((v) => ACTIVE_OPD_STAGE_SET.has(v.status));
  const nextWaitingVisit =
    activeLiveQueue.find((v) => v.status === VISIT_STATUSES.OPD_WAITING) ||
    activeLiveQueue.find((v) => v.status === VISIT_STATUSES.LAB_RESULTS_READY) ||
    null;

  return {
    waitingCount,
    inConsultationCount,
    awaitingInvestigationCount,
    awaitingLabResultsCount,
    completedConsultationsCount,
    liveQueue: orderedLiveQueue,
    activeLiveQueue,
    nextWaitingVisit,
    commandCenter: {
      patientFlowStages,
      appointmentsSummary,
      clinicalOperations,
      recentFinalizedReports,
      recentUltrasoundReports,
      todayPrescriptionsCount,
      pendingPrescriptionsCount,
      recentPatients,
      recentNotifications,
    },
  };
};

export const getOpdQueue = async (
  {
    q,
    status = 'ALL',
    date,
    preset,
    datePreset,
    singleDate,
    startDate,
    endDate,
    dateRanges,
    timezone,
    assignedScope,
    activeOnly,
  } = {},
  viewerUser = null
) => {
  await expirePreviousDayOpdQueueEntries({ emitSocket: false });
  const todayBucket = getClinicTodayBucket();
  const onlyActive = activeOnly === true || activeOnly === 'true';
  const hasExplicitDate = Boolean(
    date || preset || datePreset || singleDate || startDate || endDate || dateRanges
  );
  const filter = {
    status: onlyActive
      ? {
          $in: [
            VISIT_STATUSES.OPD_WAITING,
            VISIT_STATUSES.IN_CONSULTATION,
            VISIT_STATUSES.ADMITTED,
            VISIT_STATUSES.ADMISSION_PAYMENT_PENDING,
            VISIT_STATUSES.LAB_RESULTS_READY,
            VISIT_STATUSES.LAB_PAYMENT_PENDING,
            VISIT_STATUSES.LAB_PAYMENT_CONFIRMED,
            VISIT_STATUSES.SAMPLE_COLLECTION,
            VISIT_STATUSES.IN_TESTING,
          ],
        }
      : {
          $nin: [
            VISIT_STATUSES.CANCELLED,
            VISIT_STATUSES.AWAITING_REGISTRATION_PAYMENT,
            ...(!hasExplicitDate ? [VISIT_STATUSES.EXPIRED] : []),
          ],
        },
  };
  if (status && status !== 'ALL') {
    filter.status = status;
  }
  const conditions = [];
  // Active OPD queue is strictly scoped to today's Ethiopia clinic date unless a historical date filter is applied
  const resolvedDates = resolveDateIntervals(
    { date, preset, datePreset, singleDate, startDate, endDate, dateRanges, timezone },
    { defaultPreset: hasExplicitDate && !onlyActive ? null : 'TODAY' }
  );
  const visitDateClause = buildVisitDateMongoClause(resolvedDates);
  if (visitDateClause) {
    if (!hasExplicitDate) {
      conditions.push({
        $or: [
          visitDateClause,
          { status: { $in: [VISIT_STATUSES.ADMITTED, VISIT_STATUSES.ADMISSION_PAYMENT_PENDING] } },
        ],
      });
    } else {
      conditions.push(visitDateClause);
    }
  }
  if (viewerUser?.role === ROLES.OPD_DOCTOR && assignedScope !== 'ALL') {
    conditions.push({
      $or: [{ assignedDoctorId: viewerUser._id }, { assignedDoctorId: null }],
    });
  }
  if (q) {
    const trimmed = q.trim();
    const regex = new RegExp(trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const pts = await Patient.find({
      $or: [{ patientCode: regex }, { fullName: regex }, { phone: regex }],
    })
      .select('_id')
      .lean();
    conditions.push({ $or: [{ visitNumber: regex }, { patientId: { $in: pts.map((p) => p._id) } }] });
  }
  if (conditions.length === 1) {
    Object.assign(filter, conditions[0]);
  } else if (conditions.length > 1) {
    filter.$and = conditions;
  }

  const visits = await PatientVisit.find(filter)
    .sort({ createdAt: 1, tokenNumber: 1 })
    .populate('patientId', 'patientCode fullName sex ageYears phone address')
    .populate('assignedDoctorId', 'username displayName')
    .lean();

  return orderAndEnrichOpdQueue(visits).map((v) => ({
    ...v,
    queueStatus: computeVisitQueueStatus(v, todayBucket),
  }));
};

export const getOpdVisitById = async (visitId) => {
  const visit = await PatientVisit.findById(visitId)
    .populate('patientId', 'patientCode fullName sex ageYears phone address')
    .populate('assignedDoctorId', 'username displayName')
    .lean();
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Patient visit not found.');
  }
  const now = Date.now();
  return {
    ...visit,
    waitingMinutes: Math.max(0, Math.round((now - new Date(visit.createdAt).getTime()) / 60000)),
  };
};

export const acceptPatientVisit = async (visitId, actor, reqMeta = {}) => {
  const visit = await PatientVisit.findById(visitId);
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit record not found.');
  }

  if (visit.status === VISIT_STATUSES.AWAITING_REGISTRATION_PAYMENT) {
    throw new ApiError(
      409,
      'REGISTRATION_PAYMENT_REQUIRED',
      'Mandatory registration fee must be collected at Reception before accepting this patient into consultation.'
    );
  }

  if (
    visit.status !== VISIT_STATUSES.EXPIRED &&
    visit.visitDateBucket < getClinicTodayBucket() &&
    EXPIRABLE_DAILY_VISIT_STATUSES.includes(visit.status)
  ) {
    await expirePreviousDayOpdQueueEntries({ force: true, emitSocket: false });
    throw new ApiError(
      409,
      'QUEUE_ENTRY_EXPIRED',
      `This OPD queue entry (${visit.visitNumber}) expired after clinic day ${visit.visitDateBucket}. Please have Reception reactivate the patient card for today's OPD queue.`
    );
  }

  if (visit.status === VISIT_STATUSES.EXPIRED) {
    throw new ApiError(
      409,
      'QUEUE_ENTRY_EXPIRED',
      `This OPD queue entry (${visit.visitNumber}) expired after clinic day ${visit.visitDateBucket}. Please have Reception reactivate the patient card for today's OPD queue.`
    );
  }

  const allowedStartStates = [
    VISIT_STATUSES.OPD_WAITING,
    VISIT_STATUSES.LAB_RESULTS_READY,
    VISIT_STATUSES.ULTRASOUND_READY,
    VISIT_STATUSES.ULTRASOUND_PAYMENT_PENDING,
    VISIT_STATUSES.IN_CONSULTATION,
  ];
  if (!allowedStartStates.includes(visit.status)) {
    throw new ApiError(
      409,
      'INVALID_TRANSITION',
      `Visit in status ${visit.status} cannot be opened in OPD consultation.`
    );
  }

  const prev = visit.status;
  visit.assignedDoctorId = actor._id;
  if (visit.status !== VISIT_STATUSES.IN_CONSULTATION) {
    visit.status = VISIT_STATUSES.IN_CONSULTATION;
    visit.statusHistory.push({
      status: VISIT_STATUSES.IN_CONSULTATION,
      changedBy: actor._id,
      changedAt: new Date(),
      note: prev === VISIT_STATUSES.LAB_RESULTS_READY
        ? 'Doctor resumed consultation to review lab results'
        : 'Doctor accepted patient into consultation',
    });
    await visit.save();

    await markLinkedAppointmentsInProgress(visit._id, actor, {
      note: `OPD Doctor ${actor.displayName || actor.username} accepted patient from queue (${visit.visitNumber})`,
    });

    await recordAuditLog({
      actor,
      action: 'OPD_VISIT_ACCEPTED',
      entityType: 'PatientVisit',
      entityId: visit._id,
      metadata: { visitNumber: visit.visitNumber, from: prev, to: visit.status },
      reqMeta,
    });
    emitEvent('queue:updated', { action: 'OPD_ACCEPTED', visitId: visit._id.toString() });
    await dispatchNotification({
      recipientRole: ROLES.RECEPTIONIST,
      type: 'QUEUE',
      titleEn: `Patient Assigned to OPD: Token #${visit.tokenNumber}`,
      titleAm: `ታካሚ በOPD ሐኪም ተቀብለዋል: ቁጥር #${visit.tokenNumber}`,
      messageEn: `Visit ${visit.visitNumber} accepted by ${actor.displayName || actor.username}.`,
      messageAm: `ጉብኝት ${visit.visitNumber} በሐኪም ተቀብለዋል።`,
      entityType: 'PatientVisit',
      entityId: visit._id,
      relatedPatientId: visit.patientId,
      relatedVisitId: visit._id,
      targetRoute: '/reception/queue',
      dedupeKey: `opd-accepted:${visit._id}`,
    });
  }

  await acknowledgeTransfersByVisit(visitId, actor);

  return visit;
};

const ACTIVE_OPD_HISTORY_VISIT_STATUSES = [
  VISIT_STATUSES.OPD_WAITING,
  VISIT_STATUSES.IN_CONSULTATION,
  VISIT_STATUSES.LAB_PAYMENT_PENDING,
  VISIT_STATUSES.LAB_PAYMENT_CONFIRMED,
  VISIT_STATUSES.SAMPLE_COLLECTION,
  VISIT_STATUSES.IN_TESTING,
  VISIT_STATUSES.LAB_RESULTS_READY,
  VISIT_STATUSES.ULTRASOUND_PAYMENT_PENDING,
  VISIT_STATUSES.ULTRASOUND_READY,
];

export const startNewConsultationForPatient = async (patientId, payload = {}, actor, reqMeta = {}) => {
  const patient = await Patient.findById(patientId);
  if (!patient || patient.isActive === false) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Active patient record not found.');
  }

  await expirePreviousDayOpdQueueEntries({ force: true, emitSocket: false }).catch(() => {});
  const todayBucket = getClinicTodayBucket();
  const forceNew = Boolean(payload?.forceNew);

  const existingActive = !forceNew
    ? await PatientVisit.findOne({
        patientId: patient._id,
        visitDateBucket: todayBucket,
        status: { $in: ACTIVE_OPD_HISTORY_VISIT_STATUSES },
      }).sort({ createdAt: -1 })
    : null;

  // Never trap the doctor in a visit whose consultation is already FINALIZED;
  // only reuse an OPD_WAITING visit (accepting it) or an open, unfinalized consultation visit.
  let reusableVisit = existingActive;
  if (reusableVisit && reusableVisit.status !== VISIT_STATUSES.OPD_WAITING) {
    const hasFinalizedConsult = await Consultation.exists({
      visitId: reusableVisit._id,
      clinicalStatus: 'FINALIZED',
    });
    if (hasFinalizedConsult) {
      reusableVisit = null;
    }
  }

  if (reusableVisit) {
    if (reusableVisit.status === VISIT_STATUSES.OPD_WAITING) {
      const now = new Date();
      reusableVisit.assignedDoctorId = actor._id;
      reusableVisit.status = VISIT_STATUSES.IN_CONSULTATION;
      reusableVisit.statusHistory.push({
        status: VISIT_STATUSES.IN_CONSULTATION,
        changedBy: actor._id,
        changedAt: now,
        note: 'Accepted into consultation from OPD patient search/history',
      });
      await reusableVisit.save();
      await acknowledgeTransfersByVisit(reusableVisit._id, actor).catch(() => {});

      await recordAuditLog({
        actor,
        action: 'OPD_CONSULTATION_ACCEPTED_FROM_HISTORY',
        entityType: 'PatientVisit',
        entityId: reusableVisit._id,
        metadata: {
          patientCode: patient.patientCode,
          visitNumber: reusableVisit.visitNumber,
          tokenNumber: reusableVisit.tokenNumber,
        },
        reqMeta,
      });

      emitEvent('queue:updated', {
        action: 'OPD_ACCEPTED',
        visitId: reusableVisit._id.toString(),
      });

      const populated = await PatientVisit.findById(reusableVisit._id)
        .populate('patientId', 'patientCode fullName sex ageYears phone address')
        .populate('assignedDoctorId', 'username displayName')
        .lean();

      return {
        patient: patient.toJSON(),
        visit: populated,
        reusedActiveVisit: true,
        acceptedFromQueue: true,
        registrationFeeAmount: 0,
      };
    }

    const populated = await PatientVisit.findById(reusableVisit._id)
      .populate('patientId', 'patientCode fullName sex ageYears phone address')
      .populate('assignedDoctorId', 'username displayName')
      .lean();

    return {
      patient: patient.toJSON(),
      visit: populated,
      reusedActiveVisit: true,
      acceptedFromQueue: false,
      registrationFeeAmount: 0,
    };
  }

  const now = new Date();
  const dateBucket = getDateBucket(now);
  const compactDate = formatCompactDate(now);
  const [visitSeq, tokenNumber] = await Promise.all([
    getNextSequence(`visit:${dateBucket}`),
    getNextSequence(`token:${dateBucket}`),
  ]);
  const visitNumber = `VIS-${compactDate}-${String(visitSeq).padStart(4, '0')}`;

  const created = await PatientVisit.create({
    visitNumber,
    patientId: patient._id,
    visitDateBucket: dateBucket,
    tokenNumber,
    visitType: payload.visitType || 'FOLLOW_UP',
    priority: payload.priority || 'NORMAL',
    assignedDepartment: 'OPD',
    assignedDoctorId: actor._id,
    chiefComplaint: payload.chiefComplaint || '',
    status: VISIT_STATUSES.IN_CONSULTATION,
    registeredBy: actor._id,
    statusHistory: [
      {
        status: VISIT_STATUSES.IN_CONSULTATION,
        changedBy: actor._id,
        changedAt: now,
        note: 'New consultation started directly from OPD patient history (0 ETB registration fee)',
      },
    ],
  });

  await recordAuditLog({
    actor,
    action: 'OPD_NEW_CONSULTATION_STARTED',
    entityType: 'PatientVisit',
    entityId: created._id,
    metadata: {
      patientCode: patient.patientCode,
      visitNumber: created.visitNumber,
      tokenNumber: created.tokenNumber,
      registrationFeeAmount: 0,
    },
    reqMeta,
  });

  emitEvent('queue:updated', {
    action: 'OPD_NEW_CONSULTATION_STARTED',
    visitId: created._id.toString(),
  });

  const populated = await PatientVisit.findById(created._id)
    .populate('patientId', 'patientCode fullName sex ageYears phone address')
    .populate('assignedDoctorId', 'username displayName')
    .lean();

  return {
    patient: patient.toJSON(),
    visit: populated,
    reusedActiveVisit: false,
    acceptedFromQueue: false,
    registrationFeeAmount: 0,
  };
};

export const getPatientFullClinicalHistory = async (patientId, viewerUser = null, reqMeta = {}) => {
  const patient = await Patient.findById(patientId)
    .populate('registeredBy', 'username displayName')
    .lean();
  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }
  if (viewerUser?._id) {
    await recordAuditLog({
      actor: viewerUser,
      action: 'PATIENT_CLINICAL_HISTORY_ACCESSED',
      entityType: 'Patient',
      entityId: patient._id,
      metadata: { patientCode: patient.patientCode },
      reqMeta,
    });
  }

  const [visits, allergies, vitals, consultations, diagnoses, labRequests, labItems, labResults, ultrasoundRequests, ultrasoundReports, prescriptions, rxItems, appointments, invoices] =
    await Promise.all([
      PatientVisit.find({ patientId })
        .sort({ createdAt: -1 })
        .populate('assignedDoctorId', 'username displayName')
        .lean(),
      Allergy.find({ patientId }).sort({ createdAt: -1 }).populate('recordedBy', 'username displayName').lean(),
      VitalSign.find({ patientId }).sort({ recordedAt: -1 }).populate('recordedBy', 'username displayName').lean(),
      Consultation.find({ patientId }).sort({ createdAt: -1 }).populate('doctorId', 'username displayName').lean(),
      Diagnosis.find({ patientId }).sort({ createdAt: -1 }).lean(),
      LaboratoryRequest.find({ patientId }).sort({ createdAt: -1 }).populate('orderedByDoctorId', 'username displayName').lean(),
      LaboratoryRequestItem.find({ patientId: { $exists: false } }).then(() => LaboratoryRequestItem.find({ visitId: { $in: [] } }).lean()).catch(() => []),
      LaboratoryResult.find({ patientId }).populate('enteredBy verifiedBy', 'username displayName').lean(),
      UltrasoundRequest.find({ patientId })
        .sort({ createdAt: -1 })
        .populate('requestedBy performedBy', 'username displayName')
        .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
        .lean(),
      UltrasoundReport.find({ patientId })
        .sort({ examinationDate: -1, createdAt: -1 })
        .populate('doctorId lastModifiedBy', 'username displayName')
        .lean(),
      Prescription.find({ patientId, prescriptionStatus: { $ne: 'DRAFT' } })
        .sort({ issuedAt: -1 })
        .populate('doctorId', 'username displayName')
        .populate('dispensedBy', 'username displayName')
        .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
        .lean(),
      PrescriptionItem.find({
        prescriptionId: {
          $in: await Prescription.find({ patientId, prescriptionStatus: { $ne: 'DRAFT' } }).distinct('_id'),
        },
      }).lean(),
      Appointment.find({ patientId })
        .sort({ scheduledAt: -1 })
        .populate('doctorId', 'username displayName')
        .lean(),
      Invoice.find({ patientId }).sort({ createdAt: -1 }).lean(),
    ]);

  const patientLabRequestIds = labRequests.map((r) => r._id);
  const allLabItems = patientLabRequestIds.length
    ? await LaboratoryRequestItem.find({ labRequestId: { $in: patientLabRequestIds } }).lean()
    : [];
  const allLabItemIds = allLabItems.map((it) => it._id);
  const allLabResults =
    patientLabRequestIds.length || allLabItemIds.length
      ? await LaboratoryResult.find({
          $or: [
            ...(patientLabRequestIds.length ? [{ labRequestId: { $in: patientLabRequestIds } }] : []),
            ...(allLabItemIds.length ? [{ labRequestItemId: { $in: allLabItemIds } }] : []),
          ],
          patientId,
        })
          .populate('enteredBy verifiedBy', 'username displayName')
          .lean()
      : labResults;

  // Group records strictly per visitId so records from different visits never mix
  const visitTimeline = visits.map((v) => {
    const vId = v._id.toString();
    const vLabReqs = labRequests
      .filter((r) => r.visitId.toString() === vId)
      .map((req) => {
        const canViewFinal = isReportVisibleToViewer(req, viewerUser);
        const reqItems = allLabItems.filter((it) => it.labRequestId.toString() === req._id.toString());
        const items = mapRequestItemsWithResults(req, reqItems, allLabResults, canViewFinal);
        const finalizedItemsCount = items.filter((it) => Boolean(it.result)).length;
        const pendingItemsCount = items.length - finalizedItemsCount;
        return {
          ...req,
          isFinalized: req.workflowStatus === 'RESULTS_READY' || finalizedItemsCount > 0,
          hasFinalizedResults: finalizedItemsCount > 0,
          finalizedItemsCount,
          pendingItemsCount,
          reportAccessRestricted: !canViewFinal,
          items,
        };
      });

    const vPrescriptions = prescriptions
      .filter((p) => p.visitId.toString() === vId)
      .map((rx) => ({
        ...rx,
        items: rxItems.filter((it) => it.prescriptionId.toString() === rx._id.toString()),
      }));

    return {
      visit: v,
      vitals: vitals.filter((vt) => vt.visitId.toString() === vId),
      consultation: consultations.find((c) => c.visitId.toString() === vId) || null,
      diagnoses: diagnoses.filter((d) => d.visitId.toString() === vId),
      labRequests: vLabReqs,
      ultrasoundRequests: ultrasoundRequests.filter((ur) => String(ur.visitId) === vId),
      ultrasoundReports: ultrasoundReports.filter((u) => String(u.visitId) === vId),
      prescriptions: vPrescriptions,
      invoices: invoices.filter((inv) => String(inv.visitId) === vId),
    };
  });

  return {
    patient,
    allergies,
    appointments,
    ultrasoundRequests,
    ultrasoundReports,
    visitTimeline,
  };
};

export const recordVitalSigns = async (visitId, payload, actor, reqMeta = {}) => {
  const visit = await PatientVisit.findById(visitId);
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit record not found.');
  }

  const vital = await VitalSign.create({
    patientId: visit.patientId,
    visitId: visit._id,
    recordedBy: actor._id,
    recordedAt: new Date(),
    ...payload,
  });

  await recordAuditLog({
    actor,
    action: 'VITAL_SIGNS_RECORDED',
    entityType: 'VitalSign',
    entityId: vital._id,
    metadata: { visitNumber: visit.visitNumber, bmi: vital.bmi },
    reqMeta,
  });

  return vital.populate('recordedBy', 'username displayName');
};

export const addPatientAllergy = async (patientId, payload, actor, reqMeta = {}) => {
  const patient = await Patient.findById(patientId);
  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }

  const allergy = await Allergy.create({
    patientId: patient._id,
    visitId: payload.visitId || null,
    allergen: payload.allergen.trim(),
    category: payload.category,
    severity: payload.severity,
    reaction: payload.reaction || '',
    status: payload.status || 'ACTIVE',
    recordedBy: actor._id,
  });

  await recordAuditLog({
    actor,
    action: 'PATIENT_ALLERGY_RECORDED',
    entityType: 'Allergy',
    entityId: allergy._id,
    metadata: { patientCode: patient.patientCode, allergen: allergy.allergen, severity: allergy.severity },
    reqMeta,
  });

  return allergy.populate('recordedBy', 'username displayName');
};

export const saveConsultation = async (visitId, payload, actor, reqMeta = {}) => {
  const visit = await PatientVisit.findById(visitId);
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit record not found.');
  }

  const existing = await Consultation.findOne({ visitId: visit._id });
  if (existing && existing.clinicalStatus === 'FINALIZED') {
    throw new ApiError(
      409,
      'CONSULTATION_FINALIZED',
      'Finalized clinical consultation cannot be overwritten. Use authorized clinical amendment with reason.'
    );
  }

  const session = await mongoose.startSession();
  let saved = null;

  try {
    await session.withTransaction(async () => {
      const fields = {
        visitId: visit._id,
        patientId: visit.patientId,
        doctorId: actor._id,
        chiefComplaint: payload.chiefComplaint || '',
        historyOfPresentIllness: payload.historyOfPresentIllness || '',
        relevantMedicalHistory: payload.relevantMedicalHistory || '',
        physicalExamination: payload.physicalExamination || '',
        clinicalFindings: payload.clinicalFindings || '',
        assessment: payload.assessment || '',
        treatmentPlan: payload.treatmentPlan || '',
        followUpInstructions: payload.followUpInstructions || '',
        followUpDate: payload.followUpDate ? new Date(payload.followUpDate) : null,
        clinicalStatus: payload.clinicalStatus || 'DRAFT',
        finalizedAt: payload.clinicalStatus === 'FINALIZED' ? new Date() : null,
      };

      let consultation;
      if (existing) {
        Object.assign(existing, fields);
        consultation = await existing.save({ session });
      } else {
        [consultation] = await Consultation.create([fields], { session });
      }

      await Diagnosis.deleteMany({ visitId: visit._id }, { session });
      let diagnoses = [];
      if (payload.diagnoses?.length > 0) {
        diagnoses = await Diagnosis.insertMany(
          payload.diagnoses.map((d) => ({
            visitId: visit._id,
            consultationId: consultation._id,
            patientId: visit.patientId,
            doctorId: actor._id,
            description: d.description,
            icd10Code: d.icd10Code || '',
            diagnosisType: d.diagnosisType || 'PROVISIONAL',
            isPrimary: Boolean(d.isPrimary),
            notes: d.notes || '',
          })),
          { session }
        );
      }

      if (visit.status === VISIT_STATUSES.OPD_WAITING) {
        visit.status = VISIT_STATUSES.IN_CONSULTATION;
        visit.assignedDoctorId = actor._id;
        visit.statusHistory.push({
          status: VISIT_STATUSES.IN_CONSULTATION,
          changedBy: actor._id,
          changedAt: new Date(),
          note: 'Consultation started',
        });
        await visit.save({ session });
      }

      await recordAuditLog({
        actor,
        action:
          consultation.clinicalStatus === 'FINALIZED'
            ? 'CONSULTATION_FINALIZED'
            : 'CONSULTATION_DRAFT_SAVED',
        entityType: 'Consultation',
        entityId: consultation._id,
        metadata: { visitNumber: visit.visitNumber, version: consultation.version },
        reqMeta,
      });

      saved = { consultation: consultation.toObject(), diagnoses };
    });
  } finally {
    await session.endSession();
  }

  return saved;
};

export const amendFinalizedConsultation = async (visitId, payload, actor, reqMeta = {}) => {
  const consultation = await Consultation.findOne({ visitId });
  if (!consultation) {
    throw new ApiError(404, 'CONSULTATION_NOT_FOUND', 'Consultation not found.');
  }
  if (consultation.clinicalStatus !== 'FINALIZED') {
    throw new ApiError(400, 'NOT_FINALIZED', 'Only finalized consultations require amendment.');
  }

  const currentDiagnoses = await Diagnosis.find({ visitId }).lean();
  const snapshot = {
    chiefComplaint: consultation.chiefComplaint,
    historyOfPresentIllness: consultation.historyOfPresentIllness,
    relevantMedicalHistory: consultation.relevantMedicalHistory,
    physicalExamination: consultation.physicalExamination,
    clinicalFindings: consultation.clinicalFindings,
    assessment: consultation.assessment,
    treatmentPlan: consultation.treatmentPlan,
    followUpInstructions: consultation.followUpInstructions,
    diagnoses: currentDiagnoses,
  };

  const session = await mongoose.startSession();
  let amended = null;

  try {
    await session.withTransaction(async () => {
      consultation.revisionHistory.push({
        version: consultation.version,
        snapshot,
        amendedBy: actor._id,
        amendedAt: new Date(),
        reason: payload.correctionReason,
      });
      consultation.version += 1;
      consultation.chiefComplaint = payload.chiefComplaint ?? consultation.chiefComplaint;
      consultation.historyOfPresentIllness = payload.historyOfPresentIllness ?? consultation.historyOfPresentIllness;
      consultation.relevantMedicalHistory = payload.relevantMedicalHistory ?? consultation.relevantMedicalHistory;
      consultation.physicalExamination = payload.physicalExamination ?? consultation.physicalExamination;
      consultation.clinicalFindings = payload.clinicalFindings ?? consultation.clinicalFindings;
      consultation.assessment = payload.assessment ?? consultation.assessment;
      consultation.treatmentPlan = payload.treatmentPlan ?? consultation.treatmentPlan;
      consultation.followUpInstructions = payload.followUpInstructions ?? consultation.followUpInstructions;
      await consultation.save({ session });

      if (payload.diagnoses) {
        await Diagnosis.deleteMany({ visitId }, { session });
        if (payload.diagnoses.length > 0) {
          await Diagnosis.insertMany(
            payload.diagnoses.map((d) => ({
              visitId,
              consultationId: consultation._id,
              patientId: consultation.patientId,
              doctorId: actor._id,
              description: d.description,
              icd10Code: d.icd10Code || '',
              diagnosisType: d.diagnosisType || 'PROVISIONAL',
              isPrimary: Boolean(d.isPrimary),
              notes: d.notes || '',
            })),
            { session }
          );
        }
      }

      await recordAuditLog({
        actor,
        action: 'CONSULTATION_AMENDED',
        entityType: 'Consultation',
        entityId: consultation._id,
        metadata: {
          version: consultation.version,
          reason: payload.correctionReason,
        },
        reqMeta,
      });

      const updatedDiagnoses = await Diagnosis.find({ visitId }).session(session).lean();
      amended = { consultation: consultation.toObject(), diagnoses: updatedDiagnoses };
    });
  } finally {
    await session.endSession();
  }

  return amended;
};

export const completeOpdConsultationVisit = async (visitId, actor, reqMeta = {}) => {
  const visit = await PatientVisit.findById(visitId);
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit record not found.');
  }

  const pendingClinicRx = await Prescription.find({
    visitId,
    prescriptionStatus: { $ne: 'DRAFT' },
    prescriptionMethod: 'CLINIC_PHARMACY',
    paymentStatus: { $ne: 'EXTERNAL_PHARMACY' },
    dispenseStatus: { $in: ['PENDING', 'PARTIALLY_DISPENSED'] },
  })
    .select('prescriptionNumber paymentStatus dispenseStatus')
    .lean();
  if (pendingClinicRx.length > 0) {
    const nums = pendingClinicRx.map((r) => r.prescriptionNumber).join(', ');
    throw new ApiError(
      409,
      'PENDING_CLINIC_PRESCRIPTION',
      `Cannot complete visit while clinic pharmacy prescription(s) (${nums}) are awaiting Reception payment or dispensing. Reception will complete the visit after dispensing.`
    );
  }

  const consultation = await Consultation.findOne({ visitId });
  if (consultation && consultation.clinicalStatus !== 'FINALIZED') {
    consultation.clinicalStatus = 'FINALIZED';
    consultation.finalizedAt = new Date();
    await consultation.save();
  }

  visit.status = VISIT_STATUSES.COMPLETED;
  visit.queueStatus = 'COMPLETED';
  visit.completedAt = new Date();
  visit.statusHistory.push({
    status: VISIT_STATUSES.COMPLETED,
    changedBy: actor._id,
    changedAt: new Date(),
    note: 'Consultation completed by OPD Doctor',
  });
  await visit.save();

  await markLinkedAppointmentsCompleted(visit._id, actor, {
    note: `Consultation completed by ${actor.displayName || actor.username} (${visit.visitNumber})`,
  });

  await recordAuditLog({
    actor,
    action: 'OPD_VISIT_COMPLETED',
    entityType: 'PatientVisit',
    entityId: visit._id,
    metadata: { visitNumber: visit.visitNumber },
    reqMeta,
  });

  emitEvent('queue:updated', { action: 'VISIT_COMPLETED', visitId: visit._id.toString() });
  return visit;
};

const resolvePackageComponents = (pkgTest, childComponentMap) => {
  const seen = new Set();
  const ordered = [];
  const addLabel = (raw) => {
    const label = String(raw || '').trim();
    if (!label) return;
    const key = label.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(label);
  };

  for (const label of pkgTest.includedComponents || []) {
    addLabel(label);
  }
  const linkedChildren = childComponentMap.get(String(pkgTest._id)) || [];
  for (const child of linkedChildren) {
    addLabel(child.nameEn);
  }
  return ordered;
};

export const getLabCatalog = async ({ includeInactive = false } = {}) => {
  const categoryFilter = includeInactive ? {} : { isActive: true };
  const testFilter = includeInactive ? {} : { isActive: true };
  const [categories, rawTests] = await Promise.all([
    TestCategory.find(categoryFilter).sort({ sortOrder: 1, nameEn: 1 }).lean(),
    LaboratoryTestType.find(testFilter)
      .populate('categoryId', 'code nameEn nameAm departmentType accentColor sortOrder isActive')
      .populate('parentPackageId', 'code nameEn nameAm price isPackage')
      .sort({ sortOrder: 1, nameEn: 1 })
      .lean(),
  ]);

  const filteredTests = includeInactive
    ? rawTests
    : rawTests.filter((t) => t.categoryId && t.categoryId.isActive !== false);

  const childComponentMap = new Map();
  for (const t of filteredTests) {
    const parentId = t.parentPackageId?._id || t.parentPackageId;
    if (parentId && t.individuallySelectable === false) {
      const key = String(parentId);
      if (!childComponentMap.has(key)) childComponentMap.set(key, []);
      childComponentMap.get(key).push(t);
    }
  }

  const tests = filteredTests.map((t) => {
    const mode = inferInterpretationMode({ category: t.categoryId || null, test: t });
    const rawWhole = t.wholeTestInterpretationTemplates || {};
    const hasWhole =
      rawWhole.normal ||
      rawWhole.commonAbnormal ||
      rawWhole.clinicalSignificance ||
      rawWhole.limitations ||
      (Array.isArray(rawWhole.samplePatterns) && rawWhole.samplePatterns.length > 0);
    const wholeTestInterpretationTemplates = hasWhole
      ? rawWhole
      : getDefaultWholeTestInterpretationTemplates({ category: t.categoryId || null, test: t });
    const parameterTemplates = (t.parameterTemplates || []).map((p) => {
      const cur = p.interpretationTemplates || {};
      const hasCur = Object.values(cur).some((v) => String(v || '').trim().length > 0);
      return {
        ...p,
        interpretationTemplates: hasCur
          ? cur
          : getDefaultParameterInterpretationTemplates({ param: p, category: t.categoryId || null, test: t }),
      };
    });
    const baseTest = {
      ...t,
      interpretationMode: mode,
      wholeTestInterpretationTemplates,
      parameterTemplates,
    };

    if (!t.isPackage) {
      return {
        ...baseTest,
        individuallySelectable: t.individuallySelectable !== false,
        includedComponents: t.includedComponents || [],
        resolvedIncludedComponents: [],
        linkedComponentCount: 0,
      };
    }
    const resolved = resolvePackageComponents(t, childComponentMap);
    return {
      ...baseTest,
      individuallySelectable: t.individuallySelectable !== false,
      includedComponents: t.includedComponents || [],
      resolvedIncludedComponents: resolved,
      linkedComponentCount: (childComponentMap.get(String(t._id)) || []).length,
    };
  });

  return { categories, tests };
};

const validateVisitPatientRelationship = async ({
  visitId,
  patientId = null,
  consultationId = null,
  allowCompleted = false,
}) => {
  const visit = await PatientVisit.findById(visitId);
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit record not found.');
  }

  const patient = await Patient.findById(visit.patientId).lean();
  if (!patient || patient.isActive === false) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Active patient record linked to this visit was not found.');
  }

  if (patientId && String(visit.patientId) !== String(patientId)) {
    throw new ApiError(
      409,
      'PATIENT_VISIT_MISMATCH',
      'Patient ID mismatch: selected patient does not match the patient linked to this visit. Refresh the consultation and verify the active patient before submitting.'
    );
  }

  if (visit.status === VISIT_STATUSES.AWAITING_REGISTRATION_PAYMENT) {
    throw new ApiError(
      409,
      'REGISTRATION_PAYMENT_REQUIRED',
      'Mandatory registration fee must be collected at Reception before ordering clinical services.'
    );
  }

  if (visit.status === VISIT_STATUSES.CANCELLED) {
    throw new ApiError(
      409,
      'INVALID_VISIT_STATE',
      'Cannot submit clinical orders for a cancelled visit.'
    );
  }

  if (
    visit.status !== VISIT_STATUSES.EXPIRED &&
    visit.visitDateBucket < getClinicTodayBucket() &&
    EXPIRABLE_DAILY_VISIT_STATUSES.includes(visit.status)
  ) {
    await expirePreviousDayOpdQueueEntries({ force: true, emitSocket: false });
    throw new ApiError(
      409,
      'QUEUE_ENTRY_EXPIRED',
      `This OPD queue entry (${visit.visitNumber}) expired after clinic day ${visit.visitDateBucket}. Please have Reception reactivate the patient card for today's OPD queue.`
    );
  }

  if (visit.status === VISIT_STATUSES.EXPIRED) {
    throw new ApiError(
      409,
      'QUEUE_ENTRY_EXPIRED',
      `This OPD queue entry (${visit.visitNumber}) expired after clinic day ${visit.visitDateBucket}. Please have Reception reactivate the patient card for today's OPD queue.`
    );
  }

  if (!allowCompleted && visit.status === VISIT_STATUSES.COMPLETED) {
    throw new ApiError(
      409,
      'INVALID_VISIT_STATE',
      'Cannot create new investigation or prescription orders on a completed visit. Start a new visit/consultation first.'
    );
  }

  let consultation = null;
  if (consultationId) {
    consultation = await Consultation.findById(consultationId).lean();
    if (
      !consultation ||
      String(consultation.visitId) !== String(visit._id) ||
      String(consultation.patientId) !== String(visit.patientId)
    ) {
      throw new ApiError(
        409,
        'CONSULTATION_VISIT_MISMATCH',
        'Consultation ID does not belong to the specified patient and visit.'
      );
    }
  } else {
    consultation = await Consultation.findOne({ visitId: visit._id }).lean();
  }

  return { visit, patient, consultation };
};

export const createLabInvestigationRequest = async (payload, actor, reqMeta = {}) => {
  const { visit, patient: verifiedPatient, consultation } = await validateVisitPatientRelationship({
    visitId: payload.visitId,
    patientId: payload.patientId,
    consultationId: payload.consultationId,
  });

  const requestedIds = (payload.testTypeIds || []).map((id) => String(id));
  if (new Set(requestedIds).size !== requestedIds.length) {
    throw new ApiError(
      400,
      'DUPLICATE_TEST_SELECTION',
      'Duplicate investigation selection is not allowed. Each test or package may only be selected once.'
    );
  }

  const tests = await LaboratoryTestType.find({
    _id: { $in: requestedIds },
    isActive: true,
  })
    .populate('categoryId', 'departmentType isActive')
    .populate('parentPackageId', 'code nameEn price')
    .lean();

  if (
    tests.length !== requestedIds.length ||
    tests.some((t) => !t.categoryId || t.categoryId.isActive === false)
  ) {
    throw new ApiError(400, 'INVALID_TEST_SELECTION', 'One or more selected tests are invalid or inactive.');
  }

  const blockedComponent = tests.find((t) => t.individuallySelectable === false);
  if (blockedComponent) {
    const parentHint = blockedComponent.parentPackageId?.nameEn
      ? ` Please select "${blockedComponent.parentPackageId.nameEn}" instead.`
      : '';
    throw new ApiError(
      400,
      'COMPONENT_NOT_INDIVIDUALLY_SELECTABLE',
      `"${blockedComponent.nameEn}" is an included package component and cannot be selected individually.${parentHint}`
    );
  }

  const packageIds = tests.filter((t) => t.isPackage).map((t) => t._id);
  const childComponentMap = new Map();
  if (packageIds.length > 0) {
    const childDocs = await LaboratoryTestType.find({
      parentPackageId: { $in: packageIds },
      isActive: true,
      individuallySelectable: false,
    })
      .sort({ sortOrder: 1, nameEn: 1 })
      .select('parentPackageId nameEn')
      .lean();
    for (const child of childDocs) {
      const key = String(child.parentPackageId);
      if (!childComponentMap.has(key)) childComponentMap.set(key, []);
      childComponentMap.get(key).push(child);
    }
  }

  const testOrderIndex = new Map(requestedIds.map((id, idx) => [id, idx]));
  tests.sort((a, b) => (testOrderIndex.get(String(a._id)) ?? 0) - (testOrderIndex.get(String(b._id)) ?? 0));

  const session = await mongoose.startSession();
  let output = null;

  try {
    await session.withTransaction(async () => {
      const dateBucket = getDateBucket();
      const compactDate = formatCompactDate();
      const [labSeq, invSeq] = await Promise.all([
        getNextSequence(`labreq:${dateBucket}`, session),
        getNextSequence(`invoice:${dateBucket}`, session),
      ]);

      const resolveUnitPrice = (testDoc) =>
        testDoc.price !== null && testDoc.price !== undefined ? Number(testDoc.price) : 0;

      const formatInvoiceDescription = (testDoc) => {
        if (!testDoc.isPackage) return testDoc.nameEn;
        return testDoc.nameEn.toLowerCase().includes('package')
          ? testDoc.nameEn
          : `${testDoc.nameEn} (Complete Package)`;
      };

      const requestNumber = `LAB-${compactDate}-${String(labSeq).padStart(4, '0')}`;
      const invoiceNumber = `INV-${compactDate}-${String(invSeq).padStart(4, '0')}`;
      const totalAmount = roundMoney(tests.reduce((sum, t) => sum + resolveUnitPrice(t), 0));

      const [invoice] = await Invoice.create(
        [
          {
            invoiceNumber,
            visitId: visit._id,
            patientId: visit.patientId,
            invoiceCategory: 'LABORATORY',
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

      await InvoiceItem.insertMany(
        tests.map((t) => {
          const unitPrice = resolveUnitPrice(t);
          return {
            invoiceId: invoice._id,
            itemType: 'LAB_TEST',
            referenceModel: 'LaboratoryTestType',
            referenceId: t._id,
            descriptionEn: formatInvoiceDescription(t),
            descriptionAm: t.nameAm || '',
            quantity: 1,
            unitPrice,
            lineTotal: unitPrice,
          };
        }),
        { session }
      );

      const isFree = totalAmount === 0;
      const requestedLabMode = payload.recipientMode || '';
      const hasSpecificLabRecipient =
        ['SPECIFIC_USER', 'DEFAULT_ADMIN'].includes(requestedLabMode) &&
        (payload.recipientUserId || requestedLabMode === 'DEFAULT_ADMIN');
      let resolvedLabTarget = null;
      if (hasSpecificLabRecipient || ['ALL_LAB', 'ALL_RADIOLOGY'].includes(requestedLabMode)) {
        resolvedLabTarget = await resolveRoutingTargets({
          mode: requestedLabMode,
          targetUserId: payload.recipientUserId || null,
          department:
            requestedLabMode === 'ALL_RADIOLOGY'
              ? 'RADIOLOGY'
              : requestedLabMode === 'ALL_LAB'
              ? 'LABORATORY'
              : null,
          visitId: visit._id,
          workflow: 'OPD_TO_LAB',
        });
      }
      const [labRequest] = await LaboratoryRequest.create(
        [
          {
            requestNumber,
            visitId: visit._id,
            patientId: visit.patientId,
            consultationId: consultation?._id || null,
            orderedByDoctorId: actor._id,
            originalSenderUserId: actor._id,
            recipientMode: resolvedLabTarget?.mode || requestedLabMode || 'ALL_LAB',
            assignedRecipientUserId: resolvedLabTarget?.toUserId || null,
            invoiceId: invoice._id,
            priority: payload.priority || 'ROUTINE',
            clinicalNotes: payload.clinicalNotes || '',
            paymentStatus: isFree ? 'PAID' : 'UNPAID',
            workflowStatus: isFree ? 'PAYMENT_CONFIRMED' : 'REQUESTED',
          },
        ],
        { session }
      );

      const items = await LaboratoryRequestItem.insertMany(
        tests.map((t) => {
          const resolvedComponents = t.isPackage
            ? resolvePackageComponents(t, childComponentMap)
            : [];
          const deptType = t.categoryId?.departmentType || 'LABORATORY';
          const sampleTypeSnapshot =
            String(t.sampleType || '').trim() ||
            (deptType === 'RADIOLOGY' ? 'IMAGING' : 'OTHER');
          return {
            labRequestId: labRequest._id,
            visitId: visit._id,
            testTypeId: t._id,
            testCodeSnapshot: t.code,
            testNameSnapshotEn: t.nameEn,
            testNameSnapshotAm: t.nameAm || '',
            departmentTypeSnapshot: deptType,
            sampleTypeSnapshot,
            unitPriceSnapshot: resolveUnitPrice(t),
            isPackageSnapshot: Boolean(t.isPackage),
            includedComponentsSnapshot: resolvedComponents,
            itemStatus: isFree ? 'READY_FOR_SAMPLE' : 'PENDING_PAYMENT',
          };
        }),
        { session }
      );

      const nextVisitStatus = isFree
        ? VISIT_STATUSES.LAB_PAYMENT_CONFIRMED
        : VISIT_STATUSES.LAB_PAYMENT_PENDING;
      visit.status = nextVisitStatus;
      visit.statusHistory.push({
        status: nextVisitStatus,
        changedBy: actor._id,
        changedAt: new Date(),
        note: `Investigation ordered (${requestNumber})`,
      });
      await visit.save({ session });

      await recordAuditLog({
        actor,
        action: 'LAB_REQUEST_CREATED',
        entityType: 'LaboratoryRequest',
        entityId: labRequest._id,
        metadata: {
          patientId: String(verifiedPatient._id),
          patientCode: verifiedPatient.patientCode,
          patientName: verifiedPatient.fullName,
          visitId: String(visit._id),
          visitNumber: visit.visitNumber,
          consultationId: consultation ? String(consultation._id) : null,
          requestNumber,
          invoiceNumber,
          testCodes: tests.map((t) => t.code),
          totalAmount,
        },
        reqMeta,
      });

      output = { labRequest: labRequest.toObject(), items, invoice: invoice.toObject() };
    });
  } finally {
    await session.endSession();
  }

  const patient = await Patient.findById(visit.patientId).select('patientCode fullName').lean();
  const outstandingAmount = Number(output.invoice.balanceAmount ?? output.invoice.totalAmount ?? 0).toFixed(2);
  const allRadiology =
    output.items.length > 0 &&
    output.items.every((it) => it.departmentTypeSnapshot === 'RADIOLOGY');
  const targetDept = allRadiology ? 'RADIOLOGY' : 'LABORATORY';
  emitEvent('lab:request_created', { labRequestId: output.labRequest._id.toString() });
  emitEvent('queue:updated', { action: 'LAB_REQUESTED', visitId: visit._id.toString() });
  await Promise.all([
    recordPatientTransfer({
      patientId: visit.patientId,
      visitId: visit._id,
      requestId: String(output.labRequest._id),
      fromDepartment: 'OPD',
      toDepartment: targetDept,
      toRole:
        output.labRequest.recipientMode === 'DEFAULT_ADMIN'
          ? ROLES.SYSTEM_ADMIN
          : ROLES.LABORATORY,
      fromUserId: actor._id,
      toUserId: output.labRequest.assignedRecipientUserId || null,
      originalSenderUserId: actor._id,
      originalRequestingOpdId: actor._id,
      recipientMode: output.labRequest.recipientMode || (allRadiology ? 'ALL_RADIOLOGY' : 'ALL_LAB'),
      routingStatus: output.labRequest.assignedRecipientUserId ? 'SENT' : 'BROADCAST',
      reason: `${allRadiology ? 'Radiology' : 'Laboratory'} order ${output.labRequest.requestNumber}: ${output.items.map((it) => it.testNameSnapshotEn).join(', ')}`,
      workflowStatus: output.labRequest.paymentStatus === 'PAID' ? 'WAITING' : 'PENDING_PAYMENT',
      priority: visit.priority || 'NORMAL',
      targetRoute: `/lab/requests/${output.labRequest._id}?patientId=${visit.patientId}&visitId=${visit._id}`,
      entityType: 'LaboratoryRequest',
      entityId: String(output.labRequest._id),
      dedupeKey: `transfer-lab:${output.labRequest._id}`,
    }),
    Number(outstandingAmount) > 0
      ? recordPatientTransfer({
          patientId: visit.patientId,
          visitId: visit._id,
          fromDepartment: 'OPD',
          toDepartment: 'RECEPTION',
          toRole: ROLES.RECEPTIONIST,
          fromUserId: actor._id,
          reason: `Pending ${allRadiology ? 'radiology' : 'laboratory'} payment (${outstandingAmount} ETB · ${output.invoice.invoiceNumber})`,
          workflowStatus: 'PENDING_PAYMENT',
          priority: visit.priority || 'NORMAL',
          targetRoute: `/reception/cashier?invoiceId=${output.invoice._id}`,
          entityType: 'Invoice',
          entityId: String(output.invoice._id),
          dedupeKey: `transfer-pay-lab:${output.invoice._id}`,
          metadata: {
            requiresPayment: true,
            paymentLocked: true,
            paymentAmount: Number(outstandingAmount),
            currency: 'ETB',
            invoiceId: String(output.invoice._id),
            invoiceNumber: output.invoice.invoiceNumber,
            reasonCode: 'INVESTIGATION_PAYMENT',
          },
        })
      : Promise.resolve(null),
    dispatchNotification({
      recipientRole: ROLES.RECEPTIONIST,
      type: 'PAYMENT',
      severity: 'WARNING',
      titleEn: `⚠ Pending Payment – Patient Returned (${output.labRequest.requestNumber})`,
      titleAm: `⚠ የሚጠበቅ ክፍያ – ታካሚ ተመልሷል (${output.labRequest.requestNumber})`,
      messageEn: `${patient?.fullName || 'Patient'} (${patient?.patientCode || ''}) · Returned from OPD · Laboratory/Radiology payment (${outstandingAmount} ETB · ${output.invoice.invoiceNumber}).`,
      messageAm: `${patient?.fullName || 'ታካሚ'} (${patient?.patientCode || ''}) · ከOPD ተመልሷል · የላቦራቶሪ/ራዲዮሎጂ ክፍያ (${outstandingAmount} ብር · ${output.invoice.invoiceNumber}).`,
      entityType: 'Invoice',
      entityId: output.invoice._id,
      relatedPatientId: visit.patientId,
      relatedVisitId: visit._id,
      targetRoute: `/reception/cashier?invoiceId=${output.invoice._id}`,
      dedupeKey: `pending-pay:opd-lab:${output.invoice._id}`,
    }),
    dispatchNotification({
      recipientUserId: output.labRequest.assignedRecipientUserId || null,
      recipientRole:
        output.labRequest.recipientMode === 'DEFAULT_ADMIN'
          ? ROLES.SYSTEM_ADMIN
          : ROLES.LABORATORY,
      type: 'SYSTEM',
      titleEn: `New Investigation Request: ${output.labRequest.requestNumber}`,
      titleAm: `አዲስ የላቦራቶሪ/ራዲዮሎጂ ትዕዛዝ: ${output.labRequest.requestNumber}`,
      messageEn: `Patient: ${patient?.fullName || 'Patient'} (${patient?.patientCode || ''}) · Requested by: ${actor.displayName || actor.username} · Tests: ${output.items.map((it) => it.testNameSnapshotEn).join(', ')} · Status: Pending Payment.`,
      messageAm: `ታካሚ: ${patient?.fullName || 'ታካሚ'} (${patient?.patientCode || ''}) · ${output.items.length} ምርመራ ታዝዟል · ክፍያ ይጠበቃል።`,
      entityType: 'LaboratoryRequest',
      entityId: output.labRequest._id,
      relatedPatientId: visit.patientId,
      relatedVisitId: visit._id,
      targetRoute: `/lab/requests/${output.labRequest._id}?patientId=${visit.patientId}&visitId=${visit._id}`,
      sourceDepartment: 'OPD',
      dedupeKey: `lab-ordered:${output.labRequest._id}`,
    }),
  ]);
  return output;
};

export const getVisitLabResultsForOpd = async (visitId, viewerUser = null) => {
  const visit = await PatientVisit.findById(visitId).select('patientId visitNumber').lean();
  const requests = await LaboratoryRequest.find({ visitId })
    .sort({ createdAt: -1 })
    .populate('orderedByDoctorId', 'username displayName role')
    .populate('sampleCollectedBy', 'username displayName')
    .populate('invoiceId', 'invoiceNumber status totalAmount')
    .populate('deliveredToDoctorIds', 'username displayName role')
    .lean();

  const reqIds = requests.map((r) => r._id);
  const items = reqIds.length
    ? await LaboratoryRequestItem.find({ labRequestId: { $in: reqIds } }).lean()
    : [];
  const itemIds = items.map((it) => it._id);
  const results =
    reqIds.length || itemIds.length
      ? await LaboratoryResult.find({
          $or: [
            ...(reqIds.length ? [{ labRequestId: { $in: reqIds } }] : []),
            ...(itemIds.length ? [{ labRequestItemId: { $in: itemIds } }] : []),
          ],
          ...(visit?.patientId ? { patientId: visit.patientId } : {}),
        })
          .populate('enteredBy lastModifiedBy verifiedBy', 'username displayName')
          .lean()
      : [];

  return requests.map((req) => {
    const canViewFinal = isReportVisibleToViewer(req, viewerUser);
    const reqItems = items.filter((it) => it.labRequestId.toString() === req._id.toString());
    const mappedItems = mapRequestItemsWithResults(req, reqItems, results, canViewFinal);
    const finalizedItemsCount = mappedItems.filter((it) => Boolean(it.result)).length;
    const pendingItemsCount = mappedItems.length - finalizedItemsCount;
    return {
      ...req,
      visitNumber: visit?.visitNumber || null,
      isFinalized: req.workflowStatus === 'RESULTS_READY' || finalizedItemsCount > 0,
      hasFinalizedResults: finalizedItemsCount > 0,
      finalizedItemsCount,
      pendingItemsCount,
      reportAccessRestricted: !canViewFinal,
      items: mappedItems,
    };
  });
};

export const getRecentOpdLabReports = async (viewerUser = null, { limit = 30 } = {}) => {
  const finalizedResultReqIds = await LaboratoryResult.distinct('labRequestId', {
    resultStatus: { $in: Array.from(FINALIZED_RESULT_STATUSES) },
  });
  const filter = {
    $or: [
      { workflowStatus: 'RESULTS_READY' },
      ...(finalizedResultReqIds.length ? [{ _id: { $in: finalizedResultReqIds } }] : []),
    ],
  };
  const requests = await LaboratoryRequest.find(filter)
    .sort({ completedAt: -1, createdAt: -1 })
    .limit(Math.min(Math.max(Number(limit) || 30, 1), 60))
    .populate('patientId', 'patientCode fullName sex ageYears phone')
    .populate('visitId', 'visitNumber tokenNumber status createdAt')
    .populate('orderedByDoctorId', 'username displayName role')
    .populate('sampleCollectedBy', 'username displayName')
    .populate('invoiceId', 'invoiceNumber status totalAmount')
    .populate('deliveredToDoctorIds', 'username displayName role')
    .lean();

  const reqIds = requests.map((r) => r._id);
  const items = reqIds.length
    ? await LaboratoryRequestItem.find({ labRequestId: { $in: reqIds } }).lean()
    : [];
  const itemIds = items.map((it) => it._id);
  const results =
    reqIds.length || itemIds.length
      ? await LaboratoryResult.find({
          $or: [
            ...(reqIds.length ? [{ labRequestId: { $in: reqIds } }] : []),
            ...(itemIds.length ? [{ labRequestItemId: { $in: itemIds } }] : []),
          ],
          resultStatus: { $in: Array.from(FINALIZED_RESULT_STATUSES) },
        })
          .populate('enteredBy lastModifiedBy verifiedBy', 'username displayName')
          .lean()
      : [];

  return requests
    .filter((req) => isReportVisibleToViewer(req, viewerUser))
    .map((req) => {
      const reqItems = items.filter((it) => it.labRequestId.toString() === req._id.toString());
      const mappedItems = mapRequestItemsWithResults(req, reqItems, results, true);
      const finalizedItemsCount = mappedItems.filter((it) => Boolean(it.result)).length;
      return {
        ...req,
        isFinalized: req.workflowStatus === 'RESULTS_READY' || finalizedItemsCount > 0,
        hasFinalizedResults: finalizedItemsCount > 0,
        finalizedItemsCount,
        pendingItemsCount: mappedItems.length - finalizedItemsCount,
        reportAccessRestricted: false,
        items: mappedItems,
      };
    });
};

const escapeRegex = (s = '') => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildCompletedReportDateClause = (resolvedDates) => {
  if (!resolvedDates || !resolvedDates.utcRanges?.length) return null;
  const clauses = [];
  for (const r of resolvedDates.utcRanges) {
    clauses.push({ completedAt: { $gte: r.startUtc, $lte: r.endUtc } });
    clauses.push({ completedAt: null, updatedAt: { $gte: r.startUtc, $lte: r.endUtc } });
  }
  return clauses.length === 1 ? clauses[0] : { $or: clauses };
};

const buildOpdLabResultSummary = (items = []) => {
  const parts = [];
  for (const it of items) {
    const res = it.result;
    if (!res) continue;
    if (it.departmentTypeSnapshot === 'RADIOLOGY') {
      const narrative = String(res.impression || res.radiologyFindings || '').trim();
      parts.push(
        `${res.examinationType || it.testNameSnapshotEn}: ${
          narrative ? `${narrative.slice(0, 120)}${narrative.length > 120 ? '…' : ''}` : 'Report finalized'
        }`
      );
      continue;
    }
    const vals = (res.parameters || []).filter(
      (p) => p.value !== undefined && p.value !== null && String(p.value).trim() !== ''
    );
    if (vals.length > 0) {
      const abnormalFlags = new Set(['CRITICAL', 'CRITICAL_HIGH', 'CRITICAL_LOW', 'HIGH', 'LOW', 'ABNORMAL']);
      const ordered = [
        ...vals.filter((p) => abnormalFlags.has(String(p.flag || '').toUpperCase())),
        ...vals.filter((p) => !abnormalFlags.has(String(p.flag || '').toUpperCase())),
      ];
      const snippet = ordered
        .slice(0, 3)
        .map(
          (p) =>
            `${p.label}: ${p.value}${p.unit ? ` ${p.unit}` : ''}${
              p.flag && !['PENDING', 'NORMAL'].includes(String(p.flag).toUpperCase())
                ? ` (${p.flag})`
                : ''
            }`
        )
        .join(' · ');
      const extra = vals.length > 3 ? ` (+${vals.length - 3} more)` : '';
      parts.push(`${it.testNameSnapshotEn}: ${snippet}${extra}`);
    } else if (res.interpretation) {
      const interp = String(res.interpretation).trim();
      parts.push(`${it.testNameSnapshotEn}: ${interp.slice(0, 110)}${interp.length > 110 ? '…' : ''}`);
    }
  }
  return parts.join(' | ');
};

const derivePendingWorkflowMeta = (req, finalizedItemsCount, totalItemsCount) => {
  const wf = req.workflowStatus || 'REQUESTED';
  const pay = req.paymentStatus || 'UNPAID';
  const isPaid = pay === 'PAID' || pay === 'WAIVED';
  const balance = Number(req.invoiceId?.balanceAmount ?? req.invoiceId?.totalAmount ?? 0);
  const invNum = req.invoiceId?.invoiceNumber || '';

  let sampleCollectionStatus = 'NOT_COLLECTED';
  if (req.sampleCollectedAt || ['SAMPLE_COLLECTED', 'IN_TESTING'].includes(wf)) {
    sampleCollectionStatus = 'COLLECTED';
  } else if (!isPaid) {
    sampleCollectionStatus = 'AWAITING_PAYMENT';
  } else {
    sampleCollectionStatus = 'AWAITING_COLLECTION';
  }

  let displayStage = 'Requested';
  let pendingReason = 'Waiting for laboratory intake';

  if (!isPaid && ['REQUESTED', 'AWAITING_PAYMENT'].includes(wf)) {
    displayStage = 'Awaiting Payment';
    pendingReason = invNum
      ? `Invoice ${invNum} unpaid (${balance.toFixed(2)} ETB due at Reception)`
      : `Awaiting payment confirmation at Reception (${balance.toFixed(2)} ETB)`;
  } else if (wf === 'PAYMENT_CONFIRMED' || (isPaid && wf === 'REQUESTED')) {
    displayStage = 'Awaiting Sample Collection';
    pendingReason = 'Payment confirmed — awaiting sample collection at Laboratory';
  } else if (wf === 'SAMPLE_COLLECTED') {
    displayStage = 'Sample Collected';
    pendingReason = req.sampleNumber
      ? `Sample ${req.sampleNumber} collected — awaiting laboratory processing`
      : 'Sample collected — awaiting laboratory processing';
  } else if (wf === 'IN_TESTING') {
    if (finalizedItemsCount > 0 && finalizedItemsCount < totalItemsCount) {
      displayStage = 'Pending Results';
      pendingReason = `Partially completed (${finalizedItemsCount}/${totalItemsCount} items finalized) — awaiting remaining results`;
    } else {
      displayStage = 'Processing';
      pendingReason = 'Laboratory testing in progress — awaiting final report';
    }
  }

  return { sampleCollectionStatus, displayStage, pendingReason };
};

export const getOpdLabReports = async (viewerUser = null, query = {}) => {
  const tab = String(query.tab || 'PENDING').trim().toUpperCase();
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const rawQ = String(query.q || '').trim();

  const resolvedDates = resolveDateIntervals(
    {
      date: query.date,
      preset: query.preset,
      datePreset: query.datePreset,
      singleDate: query.singleDate,
      startDate: query.startDate,
      endDate: query.endDate,
      dateRanges: query.dateRanges,
      timezone: query.timezone,
    },
    { defaultPreset: null }
  );

  // Build shared free-text search clause matching patient name/ID/phone, visit #, request #, sample #, or test name/code
  let searchOrClause = null;
  if (rawQ) {
    const regex = new RegExp(escapeRegex(rawQ), 'i');
    const normPhone = rawQ.replace(/[\s()-]/g, '');
    const patientOr = [{ patientCode: regex }, { fullName: regex }, { phone: regex }];
    if (normPhone.length >= 4) {
      patientOr.push({ phoneNormalized: new RegExp(escapeRegex(normPhone), 'i') });
      const localEt = normPhone.match(/^0([79]\d{3,})$/);
      if (localEt) patientOr.push({ phoneNormalized: new RegExp(`251${escapeRegex(localEt[1])}`, 'i') });
      const intlEt = normPhone.match(/^\+?251([79]\d{3,})$/);
      if (intlEt) patientOr.push({ phoneNormalized: new RegExp(`0${escapeRegex(intlEt[1])}`, 'i') });
    }
    const [matchingPatients, matchingVisits, matchingItemReqIds] = await Promise.all([
      Patient.find({ $or: patientOr }).select('_id').lean(),
      PatientVisit.find({ visitNumber: regex }).select('_id').lean(),
      LaboratoryRequestItem.distinct('labRequestId', {
        $or: [{ testNameSnapshotEn: regex }, { testCodeSnapshot: regex }],
      }),
    ]);
    searchOrClause = {
      $or: [
        { requestNumber: regex },
        { sampleNumber: regex },
        ...(matchingPatients.length ? [{ patientId: { $in: matchingPatients.map((p) => p._id) } }] : []),
        ...(matchingVisits.length ? [{ visitId: { $in: matchingVisits.map((v) => v._id) } }] : []),
        ...(matchingItemReqIds.length ? [{ _id: { $in: matchingItemReqIds } }] : []),
      ],
    };
  }

  const pendingAnd = [{ workflowStatus: { $nin: ['RESULTS_READY', 'CANCELLED'] } }];
  const completedAnd = [{ workflowStatus: 'RESULTS_READY' }];

  if (searchOrClause) {
    pendingAnd.push(searchOrClause);
    completedAnd.push(searchOrClause);
  }

  const pendingDateClause = buildDateIntervalsMongoClause(resolvedDates, ['createdAt']);
  const completedDateClause = buildCompletedReportDateClause(resolvedDates);
  if (pendingDateClause) pendingAnd.push(pendingDateClause);
  if (completedDateClause) completedAnd.push(completedDateClause);

  if (viewerUser?.role === ROLES.OPD_DOCTOR) {
    completedAnd.push({
      $or: [
        { reportRecipientMode: { $ne: 'SELECTED' } },
        { orderedByDoctorId: viewerUser._id },
        { deliveredToDoctorIds: viewerUser._id },
      ],
    });
  }

  const pendingFilter = { $and: pendingAnd };
  const completedFilter = { $and: completedAnd };

  const activeFilter = tab === 'COMPLETED' ? completedFilter : pendingFilter;
  const activeSort = tab === 'COMPLETED' ? { completedAt: -1, updatedAt: -1 } : { createdAt: -1 };
  const skip = (page - 1) * limit;

  const [pendingCount, completedCount, rawRequests] = await Promise.all([
    LaboratoryRequest.countDocuments(pendingFilter),
    LaboratoryRequest.countDocuments(completedFilter),
    LaboratoryRequest.find(activeFilter)
      .sort(activeSort)
      .skip(skip)
      .limit(limit)
      .populate('patientId', 'patientCode fullName sex ageYears phone')
      .populate('visitId', 'visitNumber tokenNumber status createdAt')
      .populate('orderedByDoctorId', 'username displayName role')
      .populate('sampleCollectedBy', 'username displayName')
      .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
      .populate('deliveredToDoctorIds', 'username displayName role')
      .lean(),
  ]);

  // Deduplicate requests defensively by _id
  const seenReqIds = new Set();
  const requests = rawRequests.filter((r) => {
    const k = String(r._id);
    if (seenReqIds.has(k)) return false;
    seenReqIds.add(k);
    return true;
  });

  const reqIds = requests.map((r) => r._id);
  const [items, results] = reqIds.length
    ? await Promise.all([
        LaboratoryRequestItem.find({ labRequestId: { $in: reqIds } })
          .populate('testTypeId', 'code nameEn sampleType')
          .lean(),
        LaboratoryResult.find({ labRequestId: { $in: reqIds } })
          .populate('enteredBy lastModifiedBy verifiedBy', 'username displayName')
          .lean(),
      ])
    : [[], []];

  const mapped = requests.map((req) => {
    const seenTestIds = new Set();
    const reqItems = items
      .filter((it) => String(it.labRequestId) === String(req._id))
      .filter((it) => {
        const tk = String(it.testTypeId?._id || it.testTypeId || it._id);
        if (seenTestIds.has(tk)) return false;
        seenTestIds.add(tk);
        return true;
      });

    const isCompletedRequest = req.workflowStatus === 'RESULTS_READY';
    const mappedItems = reqItems.map((it) => {
      const resDoc = results.find((r) => String(r.labRequestItemId) === String(it._id)) || null;
      const isItemFinalized = Boolean(
        resDoc && FINALIZED_RESULT_STATUSES.has(String(resDoc.resultStatus || '').toUpperCase())
      );
      const effectiveSampleType = String(
        it.sampleTypeSnapshot ||
          it.testTypeId?.sampleType ||
          (it.departmentTypeSnapshot === 'RADIOLOGY' ? 'IMAGING' : 'OTHER')
      ).toUpperCase();
      return {
        ...it,
        effectiveSampleType,
        sampleTypeSnapshot: it.sampleTypeSnapshot || effectiveSampleType,
        result: isCompletedRequest || isItemFinalized ? resDoc : null,
        isItemFinalized,
        hasDraft: Boolean(resDoc && resDoc.resultStatus === 'DRAFT'),
      };
    });

    const finalizedItemsCount = mappedItems.filter((it) => it.isItemFinalized).length;
    const totalItemsCount = mappedItems.length;
    const hasAmendments = mappedItems.some(
      (it) =>
        it.isItemFinalized &&
        ((it.result?.amendmentHistory?.length || 0) > 0 || (it.result?.version || 1) > 1)
    );
    let latestFinalizedAt = req.completedAt || null;
    for (const it of mappedItems) {
      if (it.result?.finalizedAt && (!latestFinalizedAt || new Date(it.result.finalizedAt) > new Date(latestFinalizedAt))) {
        latestFinalizedAt = it.result.finalizedAt;
      }
    }
    const reportingTech =
      mappedItems.find((it) => it.result?.verifiedBy)?.result?.verifiedBy?.displayName ||
      mappedItems.find((it) => it.result?.enteredBy)?.result?.enteredBy?.displayName ||
      mappedItems.find((it) => it.result?.enteredBy)?.result?.enteredBy?.username ||
      'Laboratory Staff';

    const deptTypes = Array.from(new Set(mappedItems.map((it) => it.departmentTypeSnapshot || 'LABORATORY')));
    const pendingMeta = isCompletedRequest
      ? { sampleCollectionStatus: 'COLLECTED', displayStage: hasAmendments ? 'Amended' : 'Finalized', pendingReason: '' }
      : derivePendingWorkflowMeta(req, finalizedItemsCount, totalItemsCount);

    return {
      ...req,
      items: mappedItems,
      departmentTypes: deptTypes,
      totalItemsCount,
      finalizedItemsCount,
      pendingItemsCount: Math.max(0, totalItemsCount - finalizedItemsCount),
      isFinalized: isCompletedRequest,
      hasAmendments,
      reportStatusLabel: isCompletedRequest ? (hasAmendments ? 'AMENDED' : 'FINALIZED') : req.workflowStatus,
      finalizedAt: isCompletedRequest ? latestFinalizedAt || req.updatedAt : null,
      resultSummaryText: isCompletedRequest ? buildOpdLabResultSummary(mappedItems) : '',
      reportingTech: isCompletedRequest ? reportingTech : null,
      ...pendingMeta,
    };
  });

  const activeTotal = tab === 'COMPLETED' ? completedCount : pendingCount;
  return {
    tab,
    reports: mapped,
    counts: { pendingCount, completedCount },
    meta: {
      page,
      limit,
      total: activeTotal,
      totalPages: Math.max(1, Math.ceil(activeTotal / limit)),
    },
    appliedDateFilter: resolvedDates
      ? {
          preset: resolvedDates.preset,
          timezone: resolvedDates.timezone,
          intervals: resolvedDates.intervals,
          dateField: tab === 'COMPLETED' ? 'completedAt' : 'createdAt',
        }
      : { preset: 'ALL', timezone: query.timezone || 'Africa/Addis_Ababa', intervals: [], dateField: tab === 'COMPLETED' ? 'completedAt' : 'createdAt' },
  };
};

const resolveConfiguredUltrasoundFee = (settings, examinationType) => {
  const catalog = resolveUltrasoundServiceCatalog(settings);
  const needle = String(examinationType || '').trim().toLowerCase();
  const match = catalog.find((s) => s.examinationType.toLowerCase() === needle);
  if (match) {
    if (match.isActive === false) {
      throw new ApiError(
        409,
        'ULTRASOUND_SERVICE_INACTIVE',
        `"${match.examinationType}" is currently inactive in clinic ultrasound configuration.`
      );
    }
    const fee = roundMoney(match.price);
    if (!(fee > 0)) {
      throw new ApiError(
        400,
        'ULTRASOUND_PRICE_NOT_CONFIGURED',
        `A valid positive fee must be configured by Admin for "${match.examinationType}" before requesting payment.`
      );
    }
    return { feeAmount: fee, canonicalExamType: match.examinationType };
  }
  const fallbackFee = roundMoney(settings?.ultrasoundFee);
  if (!(fallbackFee > 0)) {
    throw new ApiError(
      400,
      'ULTRASOUND_PRICE_NOT_CONFIGURED',
      `No configured price found for ultrasound service "${examinationType}". Ask Admin to configure ultrasound pricing in Settings.`
    );
  }
  return { feeAmount: fallbackFee, canonicalExamType: String(examinationType || '').trim() };
};

const assertUltrasoundRequestPaid = async (usReq) => {
  if (!usReq) return;
  if (usReq.status === 'CANCELLED' || usReq.examinationStatus === 'CANCELLED') {
    throw new ApiError(
      409,
      'ULTRASOUND_REQUEST_CANCELLED',
      `Ultrasound request ${usReq.requestNumber} has been cancelled and cannot proceed.`
    );
  }
  if (usReq.paymentStatus !== 'PAID') {
    throw new ApiError(
      402,
      'PAYMENT_REQUIRED',
      `Ultrasound payment (${Number(usReq.feeAmount || 0).toFixed(2)} ETB) must be confirmed at Reception before performing examination.`
    );
  }
  if (!usReq.invoiceId) {
    throw new ApiError(
      402,
      'PAYMENT_UNVERIFIED',
      'No verified ultrasound invoice linked to this request.'
    );
  }
  const invoice = await Invoice.findById(usReq.invoiceId).lean();
  if (!invoice || invoice.status !== 'PAID' || Number(invoice.balanceAmount || 0) > 0) {
    throw new ApiError(
      402,
      'PAYMENT_REQUIRED',
      `Ultrasound invoice is not fully settled. Reception must collect ${Number(usReq.feeAmount || 0).toFixed(2)} ETB before examination.`
    );
  }
  const completedPaymentCount = await Payment.countDocuments({
    invoiceId: invoice._id,
    status: 'COMPLETED',
  });
  if (completedPaymentCount === 0) {
    throw new ApiError(
      402,
      'PAYMENT_UNVERIFIED',
      'No completed Reception payment transaction found for this ultrasound invoice.'
    );
  }
};

const notifyUltrasoundReportFinalized = async ({ report, patient, visit, linkedUsReq, actor }) => {
  const now = new Date();
  if (linkedUsReq) {
    linkedUsReq.ultrasoundReportId = report._id;
    linkedUsReq.performedBy = actor._id;
    linkedUsReq.status = 'REPORT_FINALIZED';
    linkedUsReq.examinationStatus = 'REPORT_FINALIZED';
    linkedUsReq.completedAt = now;
    if (Array.isArray(linkedUsReq.statusHistory)) {
      linkedUsReq.statusHistory.push({
        status: 'REPORT_FINALIZED',
        examinationStatus: 'REPORT_FINALIZED',
        paymentStatus: linkedUsReq.paymentStatus,
        changedBy: actor._id,
        changedAt: now,
        note: `Ultrasound report finalized (${report.reportNumber})`,
      });
    }
    await linkedUsReq.save();
  }

  const recipientUsers = await User.find({
    role: { $in: [ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN] },
    isActive: true,
  })
    .select('_id role')
    .lean();

  const requesterId = linkedUsReq?.requestedBy ? String(linkedUsReq.requestedBy) : null;
  const targets = new Map();
  if (requesterId) {
    targets.set(requesterId, { _id: linkedUsReq.requestedBy, role: ROLES.OPD_DOCTOR });
  }
  for (const u of recipientUsers) {
    const key = String(u._id);
    if (!targets.has(key) && (key !== String(actor._id) || key === requesterId)) {
      targets.set(key, u);
    }
  }

  const visitIdStr = String(visit?._id || report.visitId);
  const patientIdStr = String(patient?._id || report.patientId);

  await Promise.all([
    ...Array.from(targets.values()).map((u) =>
      dispatchNotification({
        recipientUserId: u._id,
        recipientRole: u.role,
        type: 'LAB_READY',
        titleEn: `Ultrasound Report Ready: ${report.reportNumber}`,
        titleAm: `የአልትራሳውንድ ሪፖርት ዝግጁ ነው: ${report.reportNumber}`,
        messageEn: `${patient?.fullName || 'Patient'} (${patient?.patientCode || ''}) · ${report.examinationType} report finalized and available in consultation.`,
        messageAm: `${patient?.fullName || 'ታካሚ'} (${patient?.patientCode || ''}) · የአልትራሳውንድ ውጤት ተጠናቋል።`,
        entityType: 'UltrasoundReport',
        entityId: report._id,
        relatedPatientId: patientIdStr,
        relatedVisitId: visitIdStr,
        targetRoute: `/opd/consultation/${visitIdStr}?patientId=${patientIdStr}&visitId=${visitIdStr}&tab=investigations`,
        sourceDepartment: 'RADIOLOGY',
        dedupeKey: `us-final:${report._id}:${u._id}`,
      })
    ),
    PatientVisit.updateOne(
      {
        _id: visitIdStr,
        status: { $in: [VISIT_STATUSES.ULTRASOUND_READY, VISIT_STATUSES.ULTRASOUND_PAYMENT_PENDING] },
      },
      {
        $set: { status: VISIT_STATUSES.LAB_RESULTS_READY },
        $push: {
          statusHistory: {
            status: VISIT_STATUSES.LAB_RESULTS_READY,
            changedBy: actor._id,
            changedAt: now,
            note: `Ultrasound report finalized (${report.reportNumber})`,
          },
        },
      }
    ),
  ]);

  emitEvent('ultrasound:report_ready', {
    reportId: report._id.toString(),
    reportNumber: report.reportNumber,
    ultrasoundRequestId: linkedUsReq?._id?.toString() || null,
    requestNumber: linkedUsReq?.requestNumber || null,
    patientId: patientIdStr,
    patientName: patient?.fullName || 'Patient',
    patientCode: patient?.patientCode || '',
    visitId: visitIdStr,
    visitNumber: visit?.visitNumber || '',
    examinationType: report.examinationType,
    requestedBy: requesterId,
    finalizedAt: report.finalizedAt || now,
  });
};

export const createUltrasoundRequest = async (payload, actor, reqMeta = {}) => {
  const { visit, patient: verifiedUsPatient, consultation } = await validateVisitPatientRelationship({
    visitId: payload.visitId,
    patientId: payload.patientId,
    consultationId: payload.consultationId,
  });

  const trimmedExamType = payload.examinationType.trim();
  const normalizedIdempotencyKey = String(payload.idempotencyKey || '').trim();

  // Safe idempotency replay check (retries with the same key return the existing request)
  if (normalizedIdempotencyKey) {
    const existingByKey = await UltrasoundRequest.findOne({
      idempotencyKey: normalizedIdempotencyKey,
    }).lean();
    if (existingByKey) {
      const existingInv = existingByKey.invoiceId
        ? await Invoice.findById(existingByKey.invoiceId).lean()
        : null;
      return {
        ultrasoundRequest: existingByKey,
        invoice: existingInv,
        idempotentReplay: true,
      };
    }
  }

  // Always assign a non-null unique idempotency key so MongoDB never collides on null
  const resolvedIdempotencyKey = normalizedIdempotencyKey || `usreq-${randomUUID()}`;

  // If an active (non-cancelled, non-completed) request already exists for the same visit & exam type,
  // return it cleanly with reusedExisting: true instead of creating a duplicate invoice or failing.
  // Completed, finalized, or cancelled requests never block a legitimate new request.
  const dupActive = await UltrasoundRequest.findOne({
    visitId: visit._id,
    examinationType: new RegExp(`^${trimmedExamType.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    status: { $nin: ['CANCELLED', 'REPORT_FINALIZED', 'COMPLETED'] },
  }).lean();
  if (dupActive) {
    const existingInv = dupActive.invoiceId
      ? await Invoice.findById(dupActive.invoiceId).lean()
      : null;
    return {
      ultrasoundRequest: dupActive,
      invoice: existingInv,
      reusedExisting: true,
    };
  }

  const settings = await getOrCreateGlobalSettings();
  const { feeAmount, canonicalExamType } = resolveConfiguredUltrasoundFee(
    settings,
    trimmedExamType
  );
  const currency = settings.currency || 'ETB';
  const session = await mongoose.startSession();
  let output = null;

  try {
    await session.withTransaction(async () => {
      const dateBucket = getDateBucket();
      const compactDate = formatCompactDate();
      const now = new Date();
      const [usSeq, invSeq] = await Promise.all([
        getNextSequence(`usreq:${dateBucket}`, session),
        getNextSequence(`invoice:${dateBucket}`, session),
      ]);

      const requestNumber = `USREQ-${compactDate}-${String(usSeq).padStart(4, '0')}`;
      const invoiceNumber = `INV-${compactDate}-${String(invSeq).padStart(4, '0')}`;

      const [invoice] = await Invoice.create(
        [
          {
            invoiceNumber,
            visitId: visit._id,
            patientId: visit.patientId,
            invoiceCategory: 'ULTRASOUND',
            subtotalAmount: feeAmount,
            discountAmount: 0,
            totalAmount: feeAmount,
            paidAmount: 0,
            refundedAmount: 0,
            balanceAmount: feeAmount,
            status: 'UNPAID',
            createdBy: actor._id,
          },
        ],
        { session }
      );

      await InvoiceItem.create(
        [
          {
            invoiceId: invoice._id,
            itemType: 'ULTRASOUND',
            referenceModel: 'UltrasoundRequest',
            descriptionEn: `${canonicalExamType} (Ultrasound Examination)`,
            descriptionAm: 'የአልትራሳውንድ ምርመራ',
            quantity: 1,
            unitPrice: feeAmount,
            lineTotal: feeAmount,
          },
        ],
        { session }
      );

      let resolvedUsTarget = null;
      if (payload.recipientMode) {
        resolvedUsTarget = await resolveRoutingTargets({
          mode: payload.recipientMode,
          targetUserId: payload.recipientUserId || null,
          department: 'RADIOLOGY',
          visitId: visit._id,
          workflow: 'OPD_TO_RADIOLOGY',
        });
      }
      const [usRequest] = await UltrasoundRequest.create(
        [
          {
            requestNumber,
            patientId: visit.patientId,
            visitId: visit._id,
            consultationId: consultation?._id || null,
            requestedBy: actor._id,
            originalSenderUserId: actor._id,
            recipientMode: resolvedUsTarget?.mode || payload.recipientMode || 'DEFAULT_ADMIN',
            assignedRecipientUserId: resolvedUsTarget?.toUserId || null,
            examinationType: canonicalExamType,
            clinicalIndication: payload.clinicalIndication || '',
            priority: payload.priority || 'ROUTINE',
            feeAmount,
            invoiceId: invoice._id,
            idempotencyKey: resolvedIdempotencyKey,
            paymentStatus: 'AWAITING_PAYMENT',
            examinationStatus: 'WAITING_FOR_PAYMENT',
            status: 'AWAITING_PAYMENT',
            paidAt: null,
            statusHistory: [
              {
                status: 'REQUESTED',
                examinationStatus: 'WAITING_FOR_PAYMENT',
                paymentStatus: 'AWAITING_PAYMENT',
                changedBy: actor._id,
                changedAt: now,
                note: `Ultrasound requested (${canonicalExamType})`,
              },
              {
                status: 'AWAITING_PAYMENT',
                examinationStatus: 'WAITING_FOR_PAYMENT',
                paymentStatus: 'AWAITING_PAYMENT',
                changedBy: actor._id,
                changedAt: now,
                note: `Sent to Reception Cashier for ${feeAmount.toFixed(2)} ETB payment (${invoiceNumber})`,
              },
            ],
          },
        ],
        { session }
      );

      await InvoiceItem.updateOne(
        { invoiceId: invoice._id },
        { $set: { referenceId: usRequest._id } },
        { session }
      );

      if ([VISIT_STATUSES.OPD_WAITING, VISIT_STATUSES.IN_CONSULTATION].includes(visit.status)) {
        visit.status = VISIT_STATUSES.ULTRASOUND_PAYMENT_PENDING;
        visit.statusHistory.push({
          status: VISIT_STATUSES.ULTRASOUND_PAYMENT_PENDING,
          changedBy: actor._id,
          changedAt: now,
          note: `Sent to Reception for ultrasound payment (${requestNumber} · ${feeAmount.toFixed(2)} ETB)`,
        });
        await visit.save({ session });
      }

      await recordAuditLog({
        actor,
        action: 'ULTRASOUND_REQUEST_CREATED',
        entityType: 'UltrasoundRequest',
        entityId: usRequest._id,
        metadata: {
          patientId: String(verifiedUsPatient._id),
          patientCode: verifiedUsPatient.patientCode,
          visitId: String(visit._id),
          visitNumber: visit.visitNumber,
          consultationId: consultation ? String(consultation._id) : null,
          requestNumber,
          invoiceNumber,
          examinationType: usRequest.examinationType,
          feeAmount,
        },
        reqMeta,
      });

      output = {
        ultrasoundRequest: usRequest.toObject(),
        invoice: invoice.toObject(),
      };
    });
  } catch (err) {
    // Handle concurrent double-click race on unique idempotencyKey safely
    if (err?.code === 11000 && err?.keyPattern?.idempotencyKey) {
      const existingByKey = await UltrasoundRequest.findOne({
        idempotencyKey: resolvedIdempotencyKey,
      }).lean();
      if (existingByKey) {
        const existingInv = existingByKey.invoiceId
          ? await Invoice.findById(existingByKey.invoiceId).lean()
          : null;
        return {
          ultrasoundRequest: existingByKey,
          invoice: existingInv,
          idempotentReplay: true,
        };
      }
    }
    throw err;
  } finally {
    await session.endSession();
  }

  const patient = await Patient.findById(visit.patientId).select('patientCode fullName').lean();
  const outstandingAmount = Number(output.invoice.balanceAmount ?? output.invoice.totalAmount ?? feeAmount).toFixed(2);

  emitEvent('ultrasound:requested', {
    ultrasoundRequestId: output.ultrasoundRequest._id.toString(),
    requestNumber: output.ultrasoundRequest.requestNumber,
    invoiceId: output.invoice._id.toString(),
    visitId: visit._id.toString(),
    patientId: String(visit.patientId),
  });
  emitEvent('queue:updated', { action: 'ULTRASOUND_REQUESTED', visitId: visit._id.toString() });

  await Promise.all([
    recordPatientTransfer({
      patientId: visit.patientId,
      visitId: visit._id,
      fromDepartment: 'OPD',
      toDepartment: 'RECEPTION',
      toRole: ROLES.RECEPTIONIST,
      fromUserId: actor._id,
      reason: `Ultrasound payment required (${outstandingAmount} ETB · ${output.ultrasoundRequest.examinationType} · ${output.invoice.invoiceNumber})`,
      workflowStatus: 'PENDING_PAYMENT',
      priority: visit.priority || 'NORMAL',
      targetRoute: `/reception/cashier?category=ULTRASOUND&invoiceId=${output.invoice._id}`,
      entityType: 'UltrasoundRequest',
      entityId: String(output.ultrasoundRequest._id),
      dedupeKey: `transfer-pay-us:${output.invoice._id}`,
      metadata: {
        requiresPayment: true,
        paymentLocked: true,
        paymentAmount: Number(outstandingAmount),
        currency,
        invoiceId: String(output.invoice._id),
        invoiceNumber: output.invoice.invoiceNumber,
        examinationType: output.ultrasoundRequest.examinationType,
        clinicalIndication: output.ultrasoundRequest.clinicalIndication || '',
        referringDoctor: actor?.displayName || actor?.username || 'OPD Doctor',
        requestedAt: output.ultrasoundRequest.createdAt || new Date(),
        reasonCode: 'ULTRASOUND_PAYMENT',
      },
    }),
    dispatchNotification({
      recipientRole: ROLES.RECEPTIONIST,
      type: 'PAYMENT',
      severity: 'WARNING',
      titleEn: `⚠ Ultrasound Payment Pending (${output.ultrasoundRequest.requestNumber})`,
      titleAm: `⚠ የአልትራሳውንድ ክፍያ ይጠበቃል (${output.ultrasoundRequest.requestNumber})`,
      messageEn: `${patient?.fullName || 'Patient'} (${patient?.patientCode || ''}) · ${output.ultrasoundRequest.examinationType} · ${outstandingAmount} ETB (${output.invoice.invoiceNumber}).`,
      messageAm: `${patient?.fullName || 'ታካሚ'} (${patient?.patientCode || ''}) · የአልትራሳውንድ ክፍያ ${outstandingAmount} ብር (${output.invoice.invoiceNumber}).`,
      entityType: 'UltrasoundRequest',
      entityId: output.ultrasoundRequest._id,
      relatedPatientId: visit.patientId,
      relatedVisitId: visit._id,
      targetRoute: `/reception/cashier?category=ULTRASOUND&invoiceId=${output.invoice._id}`,
      dedupeKey: `pending-pay:opd-us:${output.invoice._id}`,
    }),
  ]);

  return output;
};

export const startUltrasoundExamination = async (requestId, actor, reqMeta = {}) => {
  const usReq = await UltrasoundRequest.findById(requestId);
  if (!usReq) {
    throw new ApiError(404, 'ULTRASOUND_REQUEST_NOT_FOUND', 'Ultrasound request not found.');
  }
  await assertUltrasoundRequestPaid(usReq);
  if (['REPORT_FINALIZED', 'COMPLETED'].includes(usReq.status)) {
    throw new ApiError(409, 'ULTRASOUND_ALREADY_FINALIZED', 'Ultrasound report has already been finalized.');
  }

  const now = new Date();
  if (usReq.status !== 'EXAMINATION_IN_PROGRESS') {
    usReq.status = 'EXAMINATION_IN_PROGRESS';
    usReq.examinationStatus = 'EXAMINATION_IN_PROGRESS';
    usReq.performedBy = actor._id;
    usReq.statusHistory.push({
      status: 'EXAMINATION_IN_PROGRESS',
      examinationStatus: 'EXAMINATION_IN_PROGRESS',
      paymentStatus: usReq.paymentStatus,
      changedBy: actor._id,
      changedAt: now,
      note: 'Ultrasound examination started',
    });
    await usReq.save();

    await recordAuditLog({
      actor,
      action: 'ULTRASOUND_EXAMINATION_STARTED',
      entityType: 'UltrasoundRequest',
      entityId: usReq._id,
      metadata: { requestNumber: usReq.requestNumber, examinationType: usReq.examinationType },
      reqMeta,
    });

    emitEvent('ultrasound:updated', {
      action: 'EXAMINATION_IN_PROGRESS',
      ultrasoundRequestId: usReq._id.toString(),
      patientId: String(usReq.patientId),
      visitId: String(usReq.visitId),
    });
  }

  return usReq.toObject();
};

export const cancelUltrasoundRequest = async (requestId, payload = {}, actor, reqMeta = {}) => {
  const usReq = await UltrasoundRequest.findById(requestId);
  if (!usReq) {
    throw new ApiError(404, 'ULTRASOUND_REQUEST_NOT_FOUND', 'Ultrasound request not found.');
  }
  if (['REPORT_FINALIZED', 'COMPLETED'].includes(usReq.status)) {
    throw new ApiError(
      409,
      'ULTRASOUND_ALREADY_FINALIZED',
      'Finalized ultrasound examinations cannot be cancelled.'
    );
  }
  if (usReq.status === 'CANCELLED') {
    return usReq.toObject();
  }

  const now = new Date();
  const reason = (payload.reason || 'Cancelled by clinician').trim();

  usReq.status = 'CANCELLED';
  usReq.examinationStatus = 'CANCELLED';
  usReq.cancelledAt = now;
  usReq.cancelledBy = actor._id;
  usReq.cancelReason = reason;
  usReq.statusHistory.push({
    status: 'CANCELLED',
    examinationStatus: 'CANCELLED',
    paymentStatus: usReq.paymentStatus,
    changedBy: actor._id,
    changedAt: now,
    note: reason,
  });
  await usReq.save();

  // Void unpaid invoice so Reception cannot collect payment on a cancelled request;
  // preserve paid invoices & payment receipts intact for audit history.
  if (usReq.invoiceId) {
    await Invoice.updateOne(
      { _id: usReq.invoiceId, status: { $in: ['UNPAID', 'PARTIALLY_PAID'] }, paidAmount: 0 },
      { $set: { status: 'VOIDED', balanceAmount: 0, notes: `Ultrasound request ${usReq.requestNumber} cancelled: ${reason}` } }
    );
  }

  await recordAuditLog({
    actor,
    action: 'ULTRASOUND_REQUEST_CANCELLED',
    entityType: 'UltrasoundRequest',
    entityId: usReq._id,
    metadata: {
      requestNumber: usReq.requestNumber,
      paymentStatus: usReq.paymentStatus,
      reason,
    },
    reqMeta,
  });

  emitEvent('ultrasound:updated', {
    action: 'CANCELLED',
    ultrasoundRequestId: usReq._id.toString(),
    patientId: String(usReq.patientId),
    visitId: String(usReq.visitId),
  });

  return usReq.toObject();
};

export const listUltrasoundRequests = async (query = {}) => {
  const filter = {};
  if (query.patientId) filter.patientId = query.patientId;
  if (query.visitId) filter.visitId = query.visitId;
  if (query.paymentStatus && query.paymentStatus !== 'ALL') {
    filter.paymentStatus = query.paymentStatus;
  }
  if (query.status && query.status !== 'ALL') {
    filter.status = query.status;
  }
  const resolvedDates = resolveDateIntervals(query, { defaultPreset: null });
  const dateClause = buildDateIntervalsMongoClause(resolvedDates, ['createdAt']);
  if (dateClause) {
    if (dateClause.$or) {
      filter.$and = [...(filter.$and || []), dateClause];
    } else {
      Object.assign(filter, dateClause);
    }
  }
  const limit = Math.min(Math.max(Number(query.limit) || 40, 1), 100);

  return UltrasoundRequest.find(filter)
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('patientId', 'patientCode fullName sex ageYears phone address')
    .populate('visitId', 'visitNumber tokenNumber status createdAt')
    .populate('requestedBy performedBy', 'username displayName role')
    .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
    .populate('ultrasoundReportId', 'reportNumber reportStatus finalizedAt')
    .lean();
};

export const createPrescription = async (payload, actor, reqMeta = {}) => {
  const { visit } = await validateVisitPatientRelationship({
    visitId: payload.visitId,
    patientId: payload.patientId,
    consultationId: payload.consultationId,
  });

  // Prevent accidental duplicate submission via idempotencyKey
  if (payload.idempotencyKey) {
    const existingRx = await Prescription.findOne({
      visitId: visit._id,
      idempotencyKey: payload.idempotencyKey,
    }).lean();
    if (existingRx) {
      const [existingItems, existingInv] = await Promise.all([
        PrescriptionItem.find({ prescriptionId: existingRx._id }).lean(),
        existingRx.invoiceId ? Invoice.findById(existingRx.invoiceId).lean() : null,
      ]);
      return {
        prescription: existingRx,
        items: existingItems,
        invoice: existingInv,
        idempotentReplay: true,
      };
    }
  }

  const inferredMethod = payload.items.every((i) => !i.medicineId) ? 'EXTERNAL_MANUAL' : 'CLINIC_PHARMACY';
  const prescriptionMethod = payload.prescriptionMethod || inferredMethod;

  // Guard against duplicate pending clinic prescriptions with identical medicine+quantity signature on the same visit
  if (prescriptionMethod === 'CLINIC_PHARMACY') {
    const normalizeSig = (list = []) =>
      list
        .map((it) => `${String(it.medicineId || '').trim()}:${Number(it.quantity || 0)}`)
        .sort()
        .join('|');
    const incomingSig = normalizeSig(payload.items);
    const pendingRxOnVisit = await Prescription.find({
      visitId: visit._id,
      prescriptionStatus: 'SUBMITTED',
      prescriptionMethod: 'CLINIC_PHARMACY',
      dispenseStatus: { $in: ['PENDING', 'PARTIALLY_DISPENSED'] },
    })
      .select('_id prescriptionNumber')
      .lean();
    if (pendingRxOnVisit.length > 0 && incomingSig) {
      const pendingItems = await PrescriptionItem.find({
        prescriptionId: { $in: pendingRxOnVisit.map((r) => r._id) },
      })
        .select('prescriptionId medicineId quantity')
        .lean();
      for (const pr of pendingRxOnVisit) {
        const sig = normalizeSig(pendingItems.filter((it) => String(it.prescriptionId) === String(pr._id)));
        if (sig === incomingSig) {
          throw new ApiError(
            409,
            'DUPLICATE_PRESCRIPTION_BLOCKED',
            `Duplicate prescription blocked: pending prescription ${pr.prescriptionNumber} already contains these medicines for this visit.`
          );
        }
      }
    }
  }

  const consultation = await Consultation.findOne({ visitId: visit._id }).lean();
  const medIds =
    prescriptionMethod === 'CLINIC_PHARMACY'
      ? payload.items.map((i) => i.medicineId).filter(Boolean)
      : [];
  const meds = medIds.length
    ? await Medicine.find({ _id: { $in: medIds }, isActive: true }).lean()
    : [];
  const medMap = new Map(meds.map((m) => [m._id.toString(), m]));

  // Verify real available non-expired verified batches for Clinic Pharmacy prescriptions
  const availMap = new Map();
  if (prescriptionMethod === 'CLINIC_PHARMACY') {
    const now = new Date();
    const batches = medIds.length
      ? await InventoryBatch.find({
          medicineId: { $in: medIds },
          status: 'ACTIVE',
          isVerified: { $ne: false },
          expiryDate: { $gt: now },
          remainingQuantity: { $gt: 0 },
        }).lean()
      : [];
    for (const b of batches) {
      const k = b.medicineId.toString();
      availMap.set(k, (availMap.get(k) || 0) + b.remainingQuantity);
    }
  }

  // Aggregate requested quantities per medicineId to validate total demand
  const requestedTotals = new Map();
  for (const item of payload.items) {
    if (prescriptionMethod === 'CLINIC_PHARMACY' && item.medicineId) {
      requestedTotals.set(
        item.medicineId,
        (requestedTotals.get(item.medicineId) || 0) + Number(item.quantity || 0)
      );
    }
  }

  const resolvedItems = payload.items.map((item) => {
    if (prescriptionMethod === 'EXTERNAL_MANUAL') {
      return {
        medicineId: null,
        medicineName: item.medicineName,
        strength: item.strength || '',
        dosage: item.dosage,
        frequency: item.frequency,
        durationDays: item.durationDays,
        quantity: item.quantity,
        route: item.route || 'ORAL',
        instructions: item.instructions || '',
        unitPriceSnapshot: 0,
      };
    }

    if (!item.medicineId) {
      throw new ApiError(
        400,
        'CLINIC_MEDICINE_REQUIRED',
        `Medicine "${item.medicineName}" must be selected from verified clinic stock, or choose External / Manual Prescription.`
      );
    }
    const medDoc = medMap.get(item.medicineId);
    if (!medDoc) {
      throw new ApiError(
        409,
        'MEDICINE_UNAVAILABLE',
        `Selected medicine "${item.medicineName}" is inactive or unavailable in clinic catalog.`
      );
    }
    const totalAvail = availMap.get(medDoc._id.toString()) || 0;
    const totalReq = requestedTotals.get(item.medicineId) || item.quantity;
    if (totalAvail < totalReq) {
      throw new ApiError(
        409,
        'INSUFFICIENT_VERIFIED_STOCK',
        `Medicine "${medDoc.medicineName || medDoc.genericName}" has ${totalAvail} verified non-expired unit(s) available (requested ${totalReq}). Switch to External / Manual Prescription if unavailable.`
      );
    }
    if (!(Number(medDoc.sellingPrice) > 0)) {
      throw new ApiError(
        409,
        'MEDICINE_PRICE_MISSING',
        `Medicine "${medDoc.medicineName || medDoc.genericName}" does not have a valid selling price configured. Ask Admin to set a selling price before issuing a clinic prescription.`
      );
    }

    return {
      medicineId: medDoc._id,
      medicineName: medDoc.medicineName || medDoc.genericName,
      strength: item.strength || medDoc.strength || '',
      dosage: item.dosage,
      frequency: item.frequency,
      durationDays: item.durationDays,
      quantity: item.quantity,
      route: item.route || 'ORAL',
      instructions: item.instructions || '',
      unitPriceSnapshot: medDoc.sellingPrice,
    };
  });

  const totalAmount =
    prescriptionMethod === 'CLINIC_PHARMACY'
      ? roundMoney(resolvedItems.reduce((sum, i) => sum + i.unitPriceSnapshot * i.quantity, 0))
      : 0;

  const session = await mongoose.startSession();
  let output = null;

  try {
    await session.withTransaction(async () => {
      const dateBucket = getDateBucket();
      const compactDate = formatCompactDate();
      const rxSeq = await getNextSequence(`rx:${dateBucket}`, session);
      const prescriptionNumber = `RX-${compactDate}-${String(rxSeq).padStart(4, '0')}`;

      let invoice = null;
      if (prescriptionMethod === 'CLINIC_PHARMACY' && totalAmount > 0) {
        const invSeq = await getNextSequence(`invoice:${dateBucket}`, session);
        const invoiceNumber = `INV-${compactDate}-${String(invSeq).padStart(4, '0')}`;
        const [invDoc] = await Invoice.create(
          [
            {
              invoiceNumber,
              visitId: visit._id,
              patientId: visit.patientId,
              invoiceCategory: 'PHARMACY',
              subtotalAmount: totalAmount,
              discountAmount: 0,
              totalAmount,
              paidAmount: 0,
              refundedAmount: 0,
              balanceAmount: totalAmount,
              status: 'UNPAID',
              createdBy: actor._id,
            },
          ],
          { session }
        );
        invoice = invDoc;

        await InvoiceItem.insertMany(
          resolvedItems
            .filter((i) => i.unitPriceSnapshot > 0)
            .map((i) => ({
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

      const activeAdmissionForRx = await Admission.findOne({
        patientId: visit.patientId,
        admissionStatus: { $in: ['ADMITTED', 'PAYMENT_PENDING', 'PAID'] },
      })
        .select('_id')
        .session(session)
        .lean();

      const [prescription] = await Prescription.create(
        [
          {
            prescriptionNumber,
            visitId: visit._id,
            patientId: visit.patientId,
            consultationId: consultation?._id || null,
            admissionId: activeAdmissionForRx?._id || null,
            doctorId: actor._id,
            sourceType: 'DIGITAL',
            prescriptionMethod,
            prescriptionStatus: 'SUBMITTED',
            idempotencyKey: payload.idempotencyKey || '',
            prescribingDoctorName: actor.displayName || actor.username,
            invoiceId: invoice?._id || null,
            clinicalNotes: payload.clinicalNotes || '',
            paymentStatus:
              prescriptionMethod === 'EXTERNAL_MANUAL' || totalAmount <= 0 ? 'EXTERNAL_PHARMACY' : 'UNPAID',
            dispenseStatus: 'PENDING',
          },
        ],
        { session }
      );

      await Prescription.deleteMany(
        { visitId: visit._id, prescriptionStatus: 'DRAFT' },
        { session }
      );

      const items = await PrescriptionItem.insertMany(
        resolvedItems.map((i) => ({
          prescriptionId: prescription._id,
          ...i,
          itemStatus:
            prescriptionMethod === 'EXTERNAL_MANUAL' || totalAmount <= 0
              ? 'READY_TO_DISPENSE'
              : 'PENDING_PAYMENT',
        })),
        { session }
      );

      if (prescriptionMethod === 'CLINIC_PHARMACY' && totalAmount > 0) {
        // Keep ADMITTED / ADMISSION_PAYMENT_PENDING inpatient visits active while allowing pharmacy dispensing!
        const isInpatientVisit = [
          VISIT_STATUSES.ADMITTED,
          VISIT_STATUSES.ADMISSION_PAYMENT_PENDING,
        ].includes(visit.status);
        if (!isInpatientVisit) {
          visit.status = VISIT_STATUSES.PHARMACY_PAYMENT_PENDING;
        }
        visit.statusHistory.push({
          status: visit.status,
          changedBy: actor._id,
          changedAt: new Date(),
          note: `Clinic Pharmacy prescription issued (${prescriptionNumber})`,
        });
        await visit.save({ session });
      }

      await recordAuditLog({
        actor,
        action: prescriptionMethod === 'EXTERNAL_MANUAL' ? 'EXTERNAL_PRESCRIPTION_ISSUED' : 'PRESCRIPTION_ISSUED',
        entityType: 'Prescription',
        entityId: prescription._id,
        metadata: {
          prescriptionNumber,
          prescriptionMethod,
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

  if (prescriptionMethod === 'CLINIC_PHARMACY' && output.invoice) {
    const patient = await Patient.findById(visit.patientId).select('patientCode fullName').lean();
    const rxAmount = Number(output.invoice.balanceAmount ?? output.invoice.totalAmount ?? 0).toFixed(2);
    emitEvent('pharmacy:prescription_created', {
      prescriptionId: output.prescription._id.toString(),
      prescriptionNumber: output.prescription.prescriptionNumber,
      visitId: visit._id.toString(),
      visitNumber: visit.visitNumber,
      patientId: String(visit.patientId),
      patientName: patient?.fullName || 'Patient',
      patientCode: patient?.patientCode || '',
      doctorName: actor.displayName || actor.username,
      totalAmount: Number(output.invoice.totalAmount || 0),
      itemCount: output.items.length,
      invoiceId: String(output.invoice._id),
    });
    emitEvent('queue:updated', { action: 'PRESCRIPTION_ISSUED', visitId: visit._id.toString() });
    await recordPatientTransfer({
      patientId: visit.patientId,
      visitId: visit._id,
      fromDepartment: 'OPD',
      toDepartment: 'RECEPTION',
      toRole: ROLES.RECEPTIONIST,
      fromUserId: actor._id,
      reason: `Medicine prescription awaiting payment & dispensing (${rxAmount} ETB · ${output.prescription.prescriptionNumber})`,
      workflowStatus: 'PENDING_PAYMENT',
      priority: visit.priority || 'NORMAL',
      targetRoute: `/reception/dispensing?prescriptionId=${output.prescription._id}`,
      entityType: 'Invoice',
      entityId: String(output.invoice._id),
      dedupeKey: `transfer-rx-pay:${output.invoice._id}`,
      metadata: {
        requiresPayment: true,
        paymentLocked: true,
        paymentAmount: Number(rxAmount),
        currency: 'ETB',
        invoiceId: String(output.invoice._id),
        invoiceNumber: output.invoice.invoiceNumber,
        prescriptionNumber: output.prescription.prescriptionNumber,
        reasonCode: 'PRESCRIPTION_PAYMENT',
      },
    });
    await dispatchNotification({
      recipientRole: ROLES.RECEPTIONIST,
      type: 'PAYMENT',
      severity: 'WARNING',
      titleEn: `⚠ Pending Payment – Patient Returned (${output.prescription.prescriptionNumber})`,
      titleAm: `⚠ የሚጠበቅ ክፍያ – ታካሚ ተመልሷል (${output.prescription.prescriptionNumber})`,
      messageEn: `${patient?.fullName || 'Patient'} (${patient?.patientCode || ''}) · Returned from OPD · Prescription payment (${rxAmount} ETB · ${output.invoice.invoiceNumber}).`,
      messageAm: `${patient?.fullName || 'ታካሚ'} (${patient?.patientCode || ''}) · ከOPD ተመልሷል · የመድኃኒት ክፍያ (${rxAmount} ብር).`,
      entityType: 'Invoice',
      entityId: output.invoice._id,
      relatedPatientId: visit.patientId,
      relatedVisitId: visit._id,
      targetRoute: `/reception/cashier?invoiceId=${output.invoice._id}`,
      dedupeKey: `pending-pay:opd-rx:${output.invoice._id}`,
    });
    await dispatchNotification({
      recipientRole: ROLES.RECEPTIONIST,
      type: 'PRESCRIPTION',
      severity: 'INFO',
      titleEn: `New Prescription Ready (${output.prescription.prescriptionNumber})`,
      titleAm: `አዲስ የመድሃኒት ትዕዛዝ (${output.prescription.prescriptionNumber})`,
      messageEn: `${patient?.fullName || 'Patient'} (${patient?.patientCode || ''}) · Visit: ${visit.visitNumber} · ${output.items.length} medicine(s) · Dr. ${actor.displayName || actor.username}`,
      messageAm: `${patient?.fullName || 'ታካሚ'} (${patient?.patientCode || ''}) · ጉብኝት ${visit.visitNumber} · ${output.items.length} መድሃኒት · ዶ/ር ${actor.displayName || actor.username}`,
      entityType: 'Prescription',
      entityId: output.prescription._id,
      relatedPatientId: visit.patientId,
      relatedVisitId: visit._id,
      sourceDepartment: 'OPD',
      targetRoute: `/reception/dispensing?prescriptionId=${output.prescription._id}`,
      dedupeKey: `opd-rx-dispense:${output.prescription._id}`,
    });
  }
  return output;
};

export const returnPatientToReceptionForPayment = async (visitId, payload = {}, actor, reqMeta = {}) => {
  const visit = await PatientVisit.findById(visitId);
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Patient visit not found.');
  }

  const patient = await Patient.findById(visit.patientId).select('patientCode fullName').lean();
  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }

  let targetInvoice = null;
  if (payload.invoiceId) {
    targetInvoice = await Invoice.findOne({ _id: payload.invoiceId, visitId: visit._id });
    if (!targetInvoice) {
      throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Invoice not found for this visit.');
    }
    if (targetInvoice.status === 'PAID') {
      throw new ApiError(409, 'INVOICE_ALREADY_PAID', 'Selected invoice is already fully paid.');
    }
  } else {
    targetInvoice = await Invoice.findOne({
      visitId: visit._id,
      status: { $in: ['UNPAID', 'PARTIALLY_PAID'] },
    }).sort({ createdAt: -1 });
  }

  const reason = (payload.reason || 'Required payment for clinic services').trim();

  if (!targetInvoice && Number(payload.amount) > 0) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const feeAmount = roundMoney(payload.amount);
        const invSeq = await getNextSequence('invoice_number', session);
        const invoiceNumber = `INV-${formatCompactDate()}-${String(invSeq).padStart(5, '0')}`;
        const [createdInvoice] = await Invoice.create(
          [
            {
              invoiceNumber,
              patientId: visit.patientId,
              visitId: visit._id,
              invoiceCategory: 'CONSULTATION',
              subtotalAmount: feeAmount,
              discountAmount: 0,
              totalAmount: feeAmount,
              paidAmount: 0,
              balanceAmount: feeAmount,
              status: 'UNPAID',
              createdBy: actor._id,
              notes: reason,
            },
          ],
          { session }
        );

        await InvoiceItem.create(
          [
            {
              invoiceId: createdInvoice._id,
              itemType: 'CONSULTATION',
              description: reason,
              quantity: 1,
              unitPrice: feeAmount,
              totalPrice: feeAmount,
            },
          ],
          { session }
        );

        targetInvoice = createdInvoice;
      });
    } finally {
      await session.endSession();
    }
  }

  const amountDue = Number(targetInvoice?.balanceAmount ?? payload.amount ?? 0);
  const nextStatus =
    targetInvoice?.invoiceCategory === 'PHARMACY'
      ? VISIT_STATUSES.PHARMACY_PAYMENT_PENDING
      : VISIT_STATUSES.LAB_PAYMENT_PENDING;

  visit.status = nextStatus;
  visit.statusHistory.push({
    status: nextStatus,
    changedBy: actor._id,
    changedAt: new Date(),
    note: `Returned from OPD to Reception for payment: ${reason}`,
  });
  await visit.save();

  await recordAuditLog({
    actor,
    action: 'OPD_RETURN_FOR_PAYMENT',
    entityType: 'PatientVisit',
    entityId: visit._id,
    metadata: {
      visitNumber: visit.visitNumber,
      invoiceId: targetInvoice?._id || null,
      invoiceNumber: targetInvoice?.invoiceNumber || null,
      amountDue,
      reason,
    },
    reqMeta,
  });

  emitEvent('queue:updated', { action: 'OPD_RETURN_FOR_PAYMENT', visitId: visit._id.toString() });

  const returnRouting = payload.recipientMode
    ? await resolveRoutingTargets({
        mode: payload.recipientMode,
        targetUserId: payload.recipientUserId || null,
        department: 'RECEPTION',
        visitId: visit._id,
        workflow: 'OPD_TO_RECEPTION',
      })
    : null;

  await recordPatientTransfer({
    patientId: visit.patientId,
    visitId: visit._id,
    fromDepartment: 'OPD',
    toDepartment: returnRouting?.toDepartment || 'RECEPTION',
    toRole: returnRouting?.toRole || ROLES.RECEPTIONIST,
    fromUserId: actor._id,
    toUserId: returnRouting?.toUserId || null,
    originalSenderUserId: returnRouting?.originalSenderUserId || visit.originalSenderUserId || visit.registeredBy || null,
    originalRequestingOpdId: actor._id,
    recipientMode: returnRouting?.mode || 'ALL_RECEPTION',
    routingStatus: returnRouting?.routingStatus || 'SENT',
    returnedAt: returnRouting?.routingStatus === 'RETURNED' ? new Date() : null,
    reason: `Returned from OPD: ${reason}${amountDue > 0 ? ` (${amountDue.toFixed(2)} ETB)` : ''}`,
    workflowStatus: 'PENDING_PAYMENT',
    priority: visit.priority || 'NORMAL',
    targetRoute: targetInvoice
      ? `/reception/cashier?invoiceId=${targetInvoice._id}`
      : `/reception/cashier?q=${encodeURIComponent(patient.patientCode)}`,
    entityType: targetInvoice ? 'Invoice' : 'PatientVisit',
    entityId: String(targetInvoice ? targetInvoice._id : visit._id),
    dedupeKey: `transfer-opd-return:${targetInvoice?._id || visit._id}`,
    metadata: {
      requiresPayment: true,
      paymentLocked: amountDue > 0,
      paymentAmount: amountDue > 0 ? Number(amountDue.toFixed(2)) : null,
      currency: 'ETB',
      invoiceId: targetInvoice ? String(targetInvoice._id) : '',
      invoiceNumber: targetInvoice?.invoiceNumber || '',
      reasonCode: 'OPD_RETURN_PAYMENT',
    },
  });

  const notification = await dispatchNotification({
    recipientUserId: returnRouting?.toUserId || null,
    recipientRole: returnRouting?.toRole || ROLES.RECEPTIONIST,
    type: 'PAYMENT',
    severity: 'WARNING',
    titleEn: `⚠ Pending Payment – Patient Returned (OPD)`,
    titleAm: `⚠ የሚጠበቅ ክፍያ – ታካሚ ከOPD ተመልሷል`,
    messageEn: `${patient.fullName} (${patient.patientCode}) · Returned from OPD · ${reason}${amountDue > 0 ? ` (${amountDue.toFixed(2)} ETB)` : ''}${targetInvoice ? ` · ${targetInvoice.invoiceNumber}` : ''}.`,
    messageAm: `${patient.fullName} (${patient.patientCode}) · ከOPD ተመልሷል · ${reason}${amountDue > 0 ? ` (${amountDue.toFixed(2)} ብር)` : ''}.`,
    entityType: targetInvoice ? 'Invoice' : 'PatientVisit',
    entityId: targetInvoice ? targetInvoice._id : visit._id,
    relatedPatientId: visit.patientId,
    relatedVisitId: visit._id,
    targetRoute: targetInvoice
      ? `/reception/cashier?invoiceId=${targetInvoice._id}`
      : `/reception/cashier?q=${encodeURIComponent(patient.patientCode)}`,
    dedupeKey: `pending-pay:opd-return:${targetInvoice?._id || visit._id}`,
  });

  return {
    visit: visit.toObject(),
    invoice: targetInvoice ? (targetInvoice.toObject ? targetInvoice.toObject() : targetInvoice) : null,
    notification,
  };
};

export const getVisitPrescriptionDraft = async (visitId) => {
  const draft = await Prescription.findOne({
    visitId,
    prescriptionStatus: 'DRAFT',
  })
    .sort({ updatedAt: -1 })
    .lean();
  return draft;
};

/* -------------------------------------------------------------------------- */
/* WORKSPACE AUTOSAVE DRAFTS (ALL OPD CONSULTATION TABS — NON-FINALIZING)     */
/* -------------------------------------------------------------------------- */

const MAX_DRAFT_SECTION_BYTES = 350000;

const sanitizeDraftSectionPayload = (section, data) => {
  if (data === null || data === undefined) return null;
  if (typeof data !== 'object' || Array.isArray(data)) {
    throw new ApiError(400, 'INVALID_DRAFT_PAYLOAD', `Draft section "${section}" must be an object.`);
  }
  const serialized = JSON.stringify(data);
  if (serialized.length > MAX_DRAFT_SECTION_BYTES) {
    throw new ApiError(
      413,
      'DRAFT_PAYLOAD_TOO_LARGE',
      `Draft section "${section}" exceeds the maximum allowed size.`
    );
  }
  return JSON.parse(serialized);
};

export const getConsultationWorkspaceDraft = async (visitId, actor) => {
  const visit = await PatientVisit.findById(visitId).select('_id patientId').lean();
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit record not found.');
  }

  const draft = await ConsultationDraft.findOne({
    visitId: visit._id,
    doctorId: actor._id,
  }).lean();

  if (!draft) return null;

  return {
    ...draft,
    patientId: String(draft.patientId),
    visitId: String(draft.visitId),
    doctorId: String(draft.doctorId),
  };
};

export const saveConsultationWorkspaceDraft = async (visitId, payload, actor) => {
  const visit = await PatientVisit.findById(visitId).select('_id patientId').lean();
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit record not found.');
  }
  if (payload.patientId && String(payload.patientId) !== String(visit.patientId)) {
    throw new ApiError(
      400,
      'VISIT_PATIENT_MISMATCH',
      'Draft patient ID does not match the active visit.'
    );
  }

  // Normalize single-section and multi-section updates into one unified map
  const incomingSections = {};
  const incomingSeqs = {};
  if (payload.section && payload.data !== undefined) {
    incomingSections[payload.section] = payload.data;
    if (Number.isFinite(Number(payload.clientSeq))) {
      incomingSeqs[payload.section] = Number(payload.clientSeq);
    }
  }
  if (payload.sections && typeof payload.sections === 'object') {
    for (const [sec, data] of Object.entries(payload.sections)) {
      if (DRAFT_SECTIONS.includes(sec)) {
        incomingSections[sec] = data;
      }
    }
  }
  if (payload.clientSeqs && typeof payload.clientSeqs === 'object') {
    for (const [sec, seq] of Object.entries(payload.clientSeqs)) {
      if (DRAFT_SECTIONS.includes(sec) && Number.isFinite(Number(seq))) {
        incomingSeqs[sec] = Number(seq);
      }
    }
  }

  const now = new Date();
  const filter = { visitId: visit._id, doctorId: actor._id };

  // Retry loop safely handles concurrent upsert race (duplicate key 11000) without creating duplicates
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const existing = await ConsultationDraft.findOne(filter).lean();
    const existingSeqs = existing?.sectionSeq || {};

    const setOps = {
      patientId: visit.patientId,
      lastSavedAt: now,
    };
    if (!existing) {
      setOps.sectionUpdatedAt = {};
      setOps.sectionSeq = {};
      setOps.vitals = null;
      setOps.consultation = null;
      setOps.ultrasound = null;
      setOps.investigations = null;
      setOps.prescription = null;
      setOps.admission = null;
      setOps.allergy = null;
      setOps.consultationId = payload.consultationId || null;
      setOps.activeTab = payload.activeTab !== undefined ? String(payload.activeTab || '').slice(0, 40) : '';
      setOps.lastSavedSection = '';
    } else {
      if (payload.consultationId !== undefined) {
        setOps.consultationId = payload.consultationId || null;
      }
      if (payload.activeTab !== undefined) {
        setOps.activeTab = String(payload.activeTab || '').slice(0, 40);
      }
    }

    const appliedSections = [];
    const ignoredSections = [];

    for (const [sec, rawData] of Object.entries(incomingSections)) {
      if (!DRAFT_SECTIONS.includes(sec)) continue;
      const incomingSeq = incomingSeqs[sec];
      const currentSeq = Number(existingSeqs[sec] || 0);

      // Guard against out-of-order stale requests overwriting newer edits
      if (incomingSeq !== undefined && currentSeq > 0 && incomingSeq < currentSeq) {
        ignoredSections.push(sec);
        continue;
      }

      const cleaned = sanitizeDraftSectionPayload(sec, rawData);
      const nextSeq = incomingSeq !== undefined ? incomingSeq : currentSeq + 1;
      setOps[sec] = cleaned;
      if (!existing) {
        setOps.sectionUpdatedAt[sec] = cleaned === null ? null : now;
        setOps.sectionSeq[sec] = nextSeq;
      } else {
        setOps[`sectionUpdatedAt.${sec}`] = cleaned === null ? null : now;
        setOps[`sectionSeq.${sec}`] = nextSeq;
      }
      appliedSections.push(sec);
    }

    if (appliedSections.length > 0) {
      setOps.lastSavedSection = appliedSections[appliedSections.length - 1];
    }

    // If every incoming section was stale, return the current server state cleanly without downgrading it
    if (existing && appliedSections.length === 0 && payload.activeTab === undefined) {
      return {
        draft: {
          ...existing,
          patientId: String(existing.patientId),
          visitId: String(existing.visitId),
          doctorId: String(existing.doctorId),
        },
        appliedSections,
        ignoredSections,
        stale: ignoredSections.length > 0,
      };
    }

    try {
      const updated = await ConsultationDraft.findOneAndUpdate(
        filter,
        {
          $set: setOps,
          $setOnInsert: {
            visitId: visit._id,
            doctorId: actor._id,
          },
          $inc: { version: 1 },
        },
        {
          new: true,
          upsert: true,
          setDefaultsOnInsert: false,
          lean: true,
        }
      );

      return {
        draft: {
          ...updated,
          patientId: String(updated.patientId),
          visitId: String(updated.visitId),
          doctorId: String(updated.doctorId),
        },
        appliedSections,
        ignoredSections,
        stale: false,
      };
    } catch (err) {
      if (err?.code === 11000 && attempt < 2) {
        continue;
      }
      throw err;
    }
  }

  throw new ApiError(409, 'DRAFT_CONFLICT', 'Concurrent draft update conflict. Please retry.');
};

export const clearConsultationWorkspaceDraftSection = async (visitId, section, actor) => {
  if (!DRAFT_SECTIONS.includes(section)) {
    throw new ApiError(400, 'INVALID_DRAFT_SECTION', `Unknown draft section "${section}".`);
  }

  const now = new Date();
  const updated = await ConsultationDraft.findOneAndUpdate(
    { visitId, doctorId: actor._id },
    {
      $set: {
        [section]: null,
        [`sectionUpdatedAt.${section}`]: null,
        lastSavedAt: now,
      },
      $inc: { version: 1 },
    },
    { new: true, lean: true }
  );

  if (!updated) return null;
  return {
    ...updated,
    patientId: String(updated.patientId),
    visitId: String(updated.visitId),
    doctorId: String(updated.doctorId),
  };
};

export const savePrescriptionDraft = async (payload, actor, reqMeta = {}) => {
  const visit = await PatientVisit.findById(payload.visitId).lean();
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit record not found.');
  }

  let draft = await Prescription.findOne({
    visitId: visit._id,
    prescriptionStatus: 'DRAFT',
  });

  if (!draft) {
    const dateBucket = getDateBucket();
    const compactDate = formatCompactDate();
    const rxSeq = await getNextSequence(`rx:${dateBucket}`);
    draft = await Prescription.create({
      prescriptionNumber: `DRAFT-RX-${compactDate}-${String(rxSeq).padStart(4, '0')}`,
      visitId: visit._id,
      patientId: visit.patientId,
      doctorId: actor._id,
      sourceType: 'DIGITAL',
      prescriptionMethod: payload.prescriptionMethod || 'CLINIC_PHARMACY',
      prescriptionStatus: 'DRAFT',
      prescribingDoctorName: actor.displayName || actor.username,
      clinicalNotes: payload.clinicalNotes || '',
      draftItems: payload.items || [],
      paymentStatus: payload.prescriptionMethod === 'EXTERNAL_MANUAL' ? 'EXTERNAL_PHARMACY' : 'UNPAID',
      dispenseStatus: 'PENDING',
    });
  } else {
    draft.doctorId = actor._id;
    draft.prescriptionMethod = payload.prescriptionMethod || 'CLINIC_PHARMACY';
    draft.clinicalNotes = payload.clinicalNotes || '';
    draft.draftItems = payload.items || [];
    draft.prescribingDoctorName = actor.displayName || actor.username;
    await draft.save();
  }

  await recordAuditLog({
    actor,
    action: 'PRESCRIPTION_DRAFT_SAVED',
    entityType: 'Prescription',
    entityId: draft._id,
    metadata: { visitId: String(visit._id), itemCount: (payload.items || []).length },
    reqMeta,
  });

  return draft.toObject();
};

const buildIssuedDateClause = (resolvedDates) => {
  if (!resolvedDates || !resolvedDates.utcRanges?.length) return null;
  const clauses = [];
  for (const r of resolvedDates.utcRanges) {
    clauses.push({ issuedAt: { $gte: r.startUtc, $lte: r.endUtc } });
    clauses.push({ issuedAt: null, createdAt: { $gte: r.startUtc, $lte: r.endUtc } });
  }
  return clauses.length === 1 ? clauses[0] : { $or: clauses };
};

export const listOpdMedicalHistory = async (query = {}) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const rawQ = String(query.q || '').trim();
  const patientIdFilter = query.patientId ? String(query.patientId).trim() : '';

  const resolvedDates = resolveDateIntervals(
    {
      date: query.date,
      preset: query.preset,
      datePreset: query.datePreset,
      singleDate: query.singleDate,
      startDate: query.startDate,
      endDate: query.endDate,
      dateRanges: query.dateRanges,
      timezone: query.timezone,
    },
    { defaultPreset: null }
  );

  const andConditions = [{ status: { $ne: VISIT_STATUSES.CANCELLED } }];

  if (patientIdFilter && mongoose.Types.ObjectId.isValid(patientIdFilter)) {
    andConditions.push({ patientId: new mongoose.Types.ObjectId(patientIdFilter) });
  }

  if (rawQ) {
    const regex = new RegExp(escapeRegex(rawQ), 'i');
    const normPhone = rawQ.replace(/[\s()-]/g, '');
    const patientOr = [{ patientCode: regex }, { fullName: regex }, { phone: regex }];
    if (normPhone.length >= 4) {
      patientOr.push({ phoneNormalized: new RegExp(escapeRegex(normPhone), 'i') });
      const localEt = normPhone.match(/^0([79]\d{3,})$/);
      if (localEt) patientOr.push({ phoneNormalized: new RegExp(`251${escapeRegex(localEt[1])}`, 'i') });
      const intlEt = normPhone.match(/^\+?251([79]\d{3,})$/);
      if (intlEt) patientOr.push({ phoneNormalized: new RegExp(`0${escapeRegex(intlEt[1])}`, 'i') });
    }
    const [matchingPatients, matchingConsults, matchingDiagnoses] = await Promise.all([
      Patient.find({ $or: patientOr }).select('_id').lean(),
      Consultation.find({
        $or: [{ chiefComplaint: regex }, { assessment: regex }, { treatmentPlan: regex }],
      })
        .select('visitId')
        .lean(),
      Diagnosis.find({ description: regex }).select('visitId').lean(),
    ]);
    andConditions.push({
      $or: [
        { visitNumber: regex },
        ...(matchingPatients.length ? [{ patientId: { $in: matchingPatients.map((p) => p._id) } }] : []),
        ...(matchingConsults.length ? [{ _id: { $in: matchingConsults.map((c) => c.visitId) } }] : []),
        ...(matchingDiagnoses.length ? [{ _id: { $in: matchingDiagnoses.map((d) => d.visitId) } }] : []),
      ],
    });
  }

  if (resolvedDates) {
    const consultDateClause = buildDateIntervalsMongoClause(resolvedDates, ['createdAt']);
    const matchingConsultVisitIds = await Consultation.distinct('visitId', consultDateClause);
    const visitDateClause = buildDateIntervalsMongoClause(resolvedDates, ['createdAt']);
    andConditions.push({
      $or: [
        visitDateClause,
        ...(matchingConsultVisitIds.length ? [{ _id: { $in: matchingConsultVisitIds } }] : []),
      ],
    });
  }

  const filter = { $and: andConditions };
  const skip = (page - 1) * limit;

  const [total, rawVisits] = await Promise.all([
    PatientVisit.countDocuments(filter),
    PatientVisit.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('patientId', 'patientCode fullName sex ageYears phone address')
      .populate('assignedDoctorId', 'username displayName')
      .lean(),
  ]);

  const seenVisitIds = new Set();
  const visits = rawVisits.filter((v) => {
    const k = String(v._id);
    if (seenVisitIds.has(k)) return false;
    seenVisitIds.add(k);
    return true;
  });

  const visitIds = visits.map((v) => v._id);
  const [consultations, diagnoses, vitals, labRequests, ultrasoundReports, prescriptions] =
    visitIds.length
      ? await Promise.all([
          Consultation.find({ visitId: { $in: visitIds } }).lean(),
          Diagnosis.find({ visitId: { $in: visitIds } }).lean(),
          VitalSign.find({ visitId: { $in: visitIds } }).sort({ recordedAt: -1, createdAt: -1 }).lean(),
          LaboratoryRequest.find({ visitId: { $in: visitIds }, workflowStatus: { $ne: 'CANCELLED' } })
            .sort({ createdAt: -1 })
            .lean(),
          UltrasoundReport.find({ visitId: { $in: visitIds } }).sort({ createdAt: -1 }).lean(),
          Prescription.find({ visitId: { $in: visitIds }, prescriptionStatus: { $ne: 'DRAFT' } })
            .sort({ issuedAt: -1, createdAt: -1 })
            .lean(),
        ])
      : [[], [], [], [], [], []];

  const reqIds = labRequests.map((r) => r._id);
  const rxIds = prescriptions.map((r) => r._id);
  const [labItems, labResults, rxItems] = await Promise.all([
    reqIds.length ? LaboratoryRequestItem.find({ labRequestId: { $in: reqIds } }).lean() : [],
    reqIds.length
      ? LaboratoryResult.find({
          labRequestId: { $in: reqIds },
          resultStatus: { $in: Array.from(FINALIZED_RESULT_STATUSES) },
        }).lean()
      : [],
    rxIds.length ? PrescriptionItem.find({ prescriptionId: { $in: rxIds } }).lean() : [],
  ]);

  const records = visits.map((visit) => {
    const vid = String(visit._id);
    const consultation = consultations.find((c) => String(c.visitId) === vid) || null;
    const visitDiagnoses = diagnoses.filter((d) => String(d.visitId) === vid);
    const visitVitals = vitals.filter((vt) => String(vt.visitId) === vid);
    const visitLabReqs = labRequests
      .filter((lr) => String(lr.visitId) === vid)
      .map((lr) => {
        const items = labItems
          .filter((it) => String(it.labRequestId) === String(lr._id))
          .map((it) => ({
            ...it,
            result: labResults.find((res) => String(res.labRequestItemId) === String(it._id)) || null,
          }));
        return { ...lr, items };
      });
    const visitUs = ultrasoundReports.filter((u) => String(u.visitId) === vid);
    const visitRxs = prescriptions
      .filter((rx) => String(rx.visitId) === vid)
      .map((rx) => ({
        ...rx,
        items: rxItems.filter((it) => String(it.prescriptionId) === String(rx._id)),
      }));

    return {
      _id: visit._id,
      visit,
      patient: visit.patientId,
      consultationDate: consultation?.createdAt || visit.createdAt,
      consultation,
      diagnoses: visitDiagnoses,
      vitals: visitVitals,
      labRequests: visitLabReqs,
      ultrasoundReports: visitUs,
      prescriptions: visitRxs,
    };
  });

  records.sort((a, b) => new Date(b.consultationDate) - new Date(a.consultationDate));

  return {
    records,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
    appliedDateFilter: resolvedDates
      ? { preset: resolvedDates.preset, timezone: resolvedDates.timezone, intervals: resolvedDates.intervals }
      : { preset: 'ALL', timezone: query.timezone || 'Africa/Addis_Ababa', intervals: [] },
  };
};

export const listPrescriptions = async (query = {}) => {
  const { visitId, patientId } = query;
  const rawQ = String(query.q || '').trim();
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));

  const andConditions = [{ prescriptionStatus: { $ne: 'DRAFT' } }];
  if (visitId && mongoose.Types.ObjectId.isValid(String(visitId))) {
    andConditions.push({ visitId: new mongoose.Types.ObjectId(String(visitId)) });
  }
  if (patientId && mongoose.Types.ObjectId.isValid(String(patientId))) {
    andConditions.push({ patientId: new mongoose.Types.ObjectId(String(patientId)) });
  }

  const resolvedDates = resolveDateIntervals(
    {
      date: query.date,
      preset: query.preset,
      datePreset: query.datePreset,
      singleDate: query.singleDate,
      startDate: query.startDate,
      endDate: query.endDate,
      dateRanges: query.dateRanges,
      timezone: query.timezone,
    },
    { defaultPreset: null }
  );
  const issuedDateClause = buildIssuedDateClause(resolvedDates);
  if (issuedDateClause) {
    andConditions.push(issuedDateClause);
  }

  if (rawQ) {
    const regex = new RegExp(escapeRegex(rawQ), 'i');
    const normPhone = rawQ.replace(/[\s()-]/g, '');
    const patientOr = [{ patientCode: regex }, { fullName: regex }, { phone: regex }];
    if (normPhone.length >= 4) {
      patientOr.push({ phoneNormalized: new RegExp(escapeRegex(normPhone), 'i') });
      const localEt = normPhone.match(/^0([79]\d{3,})$/);
      if (localEt) patientOr.push({ phoneNormalized: new RegExp(`251${escapeRegex(localEt[1])}`, 'i') });
      const intlEt = normPhone.match(/^\+?251([79]\d{3,})$/);
      if (intlEt) patientOr.push({ phoneNormalized: new RegExp(`0${escapeRegex(intlEt[1])}`, 'i') });
    }
    const [matchingPatients, matchingVisits, matchingItemRxIds] = await Promise.all([
      Patient.find({ $or: patientOr }).select('_id').lean(),
      PatientVisit.find({ visitNumber: regex }).select('_id').lean(),
      PrescriptionItem.distinct('prescriptionId', { medicineName: regex }),
    ]);
    andConditions.push({
      $or: [
        { prescriptionNumber: regex },
        ...(matchingPatients.length ? [{ patientId: { $in: matchingPatients.map((p) => p._id) } }] : []),
        ...(matchingVisits.length ? [{ visitId: { $in: matchingVisits.map((v) => v._id) } }] : []),
        ...(matchingItemRxIds.length ? [{ _id: { $in: matchingItemRxIds } }] : []),
      ],
    });
  }

  const filter = { $and: andConditions };
  const prescriptions = await Prescription.find(filter)
    .sort({ issuedAt: -1, createdAt: -1 })
    .limit(limit)
    .populate('patientId', 'patientCode fullName sex ageYears phone')
    .populate('doctorId', 'username displayName')
    .populate('visitId', 'visitNumber tokenNumber')
    .populate('invoiceId', 'invoiceNumber status totalAmount')
    .lean();

  const seenRxIds = new Set();
  const deduped = prescriptions.filter((r) => {
    const k = String(r._id);
    if (seenRxIds.has(k)) return false;
    seenRxIds.add(k);
    return true;
  });

  const rxIds = deduped.map((r) => r._id);
  const items = rxIds.length
    ? await PrescriptionItem.find({ prescriptionId: { $in: rxIds } }).lean()
    : [];

  return deduped.map((rx) => ({
    ...rx,
    items: items.filter((it) => it.prescriptionId.toString() === rx._id.toString()),
  }));
};

export const generatePrescriptionPdfBuffer = async (prescriptionId) => {
  const rx = await Prescription.findById(prescriptionId)
    .populate('patientId', 'patientCode fullName sex ageYears phone address')
    .populate('visitId', 'visitNumber tokenNumber')
    .populate('doctorId', 'username displayName')
    .lean();

  if (!rx) {
    throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
  }

  const [items, settings] = await Promise.all([
    PrescriptionItem.find({ prescriptionId: rx._id }).lean(),
    getOrCreateGlobalSettings(),
  ]);

  const isExternal =
    rx.prescriptionMethod === 'EXTERNAL_MANUAL' || rx.paymentStatus === 'EXTERNAL_PHARMACY';
  const currency = settings.currency || 'ETB';
  const rxTitle = isExternal
    ? 'EXTERNAL / MANUAL MEDICAL PRESCRIPTION (Rx)'
    : 'CLINIC PHARMACY PRESCRIPTION (Rx)';

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      bufferPages: true,
      info: {
        Title: `Prescription ${rx.prescriptionNumber || ''}`.trim(),
        Author: settings.clinicNameEn || 'Bethzatha Medium Clinic',
      },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    drawClinicPdfHeader(doc, {
      clinicName: settings.clinicNameEn || 'BETHZATHA MEDIUM CLINIC',
      address: settings.address || '',
      phone: settings.phone || '',
      email: settings.email || '',
      title: rxTitle,
      subtitle: isExternal ? 'For dispensing at an external licensed pharmacy' : 'Authorized clinic pharmacy dispensing order',
      metaRight: [
        `Rx #: ${rx.prescriptionNumber || '—'}`,
        `Issued: ${rx.issuedAt ? new Date(rx.issuedAt).toLocaleString() : '—'}`,
        `Status: ${rx.dispenseStatus || 'PENDING'}`,
        `Payment: ${rx.paymentStatus || '—'}`,
      ],
    });

    drawPdfInfoCard(
      doc,
      [
        ['Patient Name', rx.patientId?.fullName || '—'],
        ['Patient ID', rx.patientId?.patientCode || '—'],
        ['Sex / Age', `${rx.patientId?.sex || '—'} / ${rx.patientId?.ageYears ?? '—'}`],
        ['Phone', rx.patientId?.phone || '—'],
        ['Visit #', rx.visitId?.visitNumber || '—'],
        ['Prescribing Doctor', rx.doctorId?.displayName || rx.doctorId?.username || '—'],
      ],
      { columns: 2, bg: CLINIC_PDF_COLORS.softBlue }
    );

    if (rx.clinicalNotes && String(rx.clinicalNotes).trim()) {
      drawPdfSectionHeading(doc, 'Clinical Notes', { accent: CLINIC_PDF_COLORS.teal, compact: true });
      doc
        .font('Helvetica')
        .fontSize(8.8)
        .fillColor(CLINIC_PDF_COLORS.textSecondary)
        .text(String(rx.clinicalNotes).trim(), doc.page.margins.left, doc.y, {
          width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
        });
      doc.moveDown(0.5);
    }

    drawPdfSectionHeading(doc, `Prescribed Medications (${items.length})`, {
      accent: isExternal ? CLINIC_PDF_COLORS.amber : CLINIC_PDF_COLORS.navy,
      compact: true,
    });

    const tableRows = items.map((it, idx) => ({
      idx: String(idx + 1),
      medicine: `${it.medicineName || 'Medicine'}${it.strength ? ` ${it.strength}` : ''}`,
      dosage: it.dosage || '—',
      frequency: it.frequency || '—',
      duration: it.durationDays ? `${it.durationDays} day(s)` : '—',
      route: it.route || '—',
      qty: String(it.quantity ?? 1),
      instructions: it.instructions ? String(it.instructions).trim() : '',
      unitPrice: Number(it.unitPriceSnapshot || it.unitPrice || 0),
      lineTotal: Number(it.lineTotal || (Number(it.unitPriceSnapshot || it.unitPrice || 0) * Number(it.quantity || 1))),
    }));

    if (rx.manualText && String(rx.manualText).trim() && tableRows.length === 0) {
      ensurePdfSpace(doc, 60);
      const boxX = doc.page.margins.left;
      const boxW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
      const textContent = String(rx.manualText).trim();
      doc.font('Helvetica').fontSize(10);
      const textH = doc.heightOfString(textContent, { width: boxW - 24, lineGap: 4 });
      const boxH = Math.max(80, Math.ceil(textH) + 34);
      const boxY = doc.y;
      doc.roundedRect(boxX, boxY, boxW, boxH, 5).fillAndStroke('#f8fafc', CLINIC_PDF_COLORS.border);
      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor(CLINIC_PDF_COLORS.navy)
        .text('Rx — Written Prescription', boxX + 12, boxY + 9);
      doc
        .font('Helvetica')
        .fontSize(9.8)
        .fillColor('#0f172a')
        .text(textContent, boxX + 12, boxY + 26, { width: boxW - 24, lineGap: 4 });
      doc.y = boxY + boxH + 12;
    } else {
      drawPdfTable(doc, {
        columns: [
          { key: 'idx', label: '#', flex: 0.4, align: 'center' },
          { key: 'medicine', label: 'Medicine & Strength', flex: 2.5, bold: true },
          { key: 'dosage', label: 'Dosage', flex: 1.0 },
          { key: 'frequency', label: 'Frequency', flex: 1.1 },
          { key: 'duration', label: 'Duration', flex: 0.9 },
          { key: 'route', label: 'Route', flex: 0.9 },
          { key: 'qty', label: 'Qty', flex: 0.55, align: 'right', bold: true },
        ],
        rows: tableRows,
        headerBg: isExternal ? CLINIC_PDF_COLORS.amber : CLINIC_PDF_COLORS.navy,
        fontSize: 8.2,
        emptyMessage: 'No medications listed on this prescription.',
        subRowRenderer: (row, yPos, { left, usableW, bottomLimit }) => {
          if (!row.instructions) return yPos;
          doc.font('Helvetica-Oblique').fontSize(7.6);
          const h = doc.heightOfString(`Instructions: ${row.instructions}`, { width: usableW - 24 });
          const boxH = Math.max(14, Math.ceil(h) + 5);
          let y = yPos;
          if (y + boxH > bottomLimit) {
            doc.addPage();
            y = doc.page.margins.top;
          }
          doc.rect(left, y, usableW, boxH).fill(CLINIC_PDF_COLORS.softTeal);
          doc
            .moveTo(left, y + boxH)
            .lineTo(left + usableW, y + boxH)
            .lineWidth(0.4)
            .strokeColor(CLINIC_PDF_COLORS.borderLight)
            .stroke();
          doc
            .font('Helvetica-Oblique')
            .fontSize(7.6)
            .fillColor(CLINIC_PDF_COLORS.textSecondary)
            .text(`Instructions: ${row.instructions}`, left + 16, y + 3, {
              width: usableW - 24,
            });
          return y + boxH;
        },
      });
    }

    const totalEstimate = Number(
      rx.totalAmount ?? tableRows.reduce((s, r) => s + (Number.isFinite(r.lineTotal) ? r.lineTotal : 0), 0)
    );
    if (!isExternal && totalEstimate > 0) {
      ensurePdfSpace(doc, 32);
      const boxW = 210;
      const boxX = doc.page.width - doc.page.margins.right - boxW;
      const boxY = doc.y;
      doc.roundedRect(boxX, boxY, boxW, 24, 4).fillAndStroke(CLINIC_PDF_COLORS.emeraldBg, CLINIC_PDF_COLORS.emerald);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.8)
        .fillColor(CLINIC_PDF_COLORS.navy)
        .text('Total Estimate:', boxX + 8, boxY + 7, { width: 90 });
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor(CLINIC_PDF_COLORS.emerald)
        .text(
          `${totalEstimate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`,
          boxX + 94,
          boxY + 6.5,
          { width: boxW - 102, align: 'right' }
        );
      doc.y = boxY + 34;
    }

    ensurePdfSpace(doc, 60);
    const sigY = doc.y + 18;
    const left = doc.page.margins.left;
    const right = doc.page.width - doc.page.margins.right;
    doc.moveTo(left, sigY).lineTo(left + 190, sigY).lineWidth(0.6).strokeColor(CLINIC_PDF_COLORS.border).stroke();
    doc
      .font('Helvetica-Bold')
      .fontSize(8.2)
      .fillColor(CLINIC_PDF_COLORS.navy)
      .text(rx.doctorId?.displayName || rx.doctorId?.username || 'Prescribing Clinician', left, sigY + 4, {
        width: 190,
      });
    doc
      .font('Helvetica')
      .fontSize(7.4)
      .fillColor(CLINIC_PDF_COLORS.muted)
      .text('Prescriber Signature & Stamp', left, sigY + 15, { width: 190 });

    doc.moveTo(right - 190, sigY).lineTo(right, sigY).lineWidth(0.6).strokeColor(CLINIC_PDF_COLORS.border).stroke();
    doc
      .font('Helvetica')
      .fontSize(7.4)
      .fillColor(CLINIC_PDF_COLORS.muted)
      .text('Dispensed By (Signature & Date)', right - 190, sigY + 4, { width: 190, align: 'right' });

    attachPdfFooters(doc, {
      clinicName: settings.clinicNameEn || 'Bethzatha Medium Clinic',
      showConfidential: true,
    });
    doc.end();
  });
};

const DEFAULT_ULTRASOUND_EXAM_TYPES = [
  'Abdominal Ultrasound',
  'Pelvic Ultrasound',
  'Obstetric Ultrasound',
  'Renal Ultrasound',
  'Thyroid Ultrasound',
  'Breast Ultrasound',
  'Prostate Ultrasound',
  'Soft Tissue Ultrasound',
];

export const getUltrasoundExamTypes = async () => {
  const settings = await getOrCreateGlobalSettings();
  const services = resolveUltrasoundServiceCatalog(settings).filter((s) => s.isActive !== false);
  return services.map((s) => s.examinationType);
};

export const getUltrasoundClinicMeta = async () => {
  const settings = await getOrCreateGlobalSettings();
  const services = resolveUltrasoundServiceCatalog(settings).filter((s) => s.isActive !== false);
  const types = services.map((s) => s.examinationType);
  return {
    types,
    services,
    defaultUltrasoundFee: Number(settings.ultrasoundFee ?? 500),
    currency: settings.currency || 'ETB',
    standardTemplates: ETU_ULTRASOUND_TEMPLATES,
    clinicInfo: {
      clinicNameEn: settings.clinicNameEn || 'Bethzatha Medium Clinic',
      clinicNameAm: settings.clinicNameAm || 'ቤተዛታ መካከለኛ ክሊኒክ',
      clinicLogoUrl: settings.clinicLogoUrl || '/assets/logo/official-clinic-logo.png',
      address: settings.address || '',
      phone: settings.phone || '',
      email: settings.email || '',
      labReportFooterNote: settings.labReportFooterNote || '',
    },
  };
};

const isUntouchedUltrasoundPlaceholder = (val) =>
  typeof val === 'string' &&
  (/^\s*enter\s+(finding|measurement|clinical|concise|follow-up|examination)/i.test(val) ||
    /^\s*\[enter\b/i.test(val));

const compileStructuredFindingsSummary = (structuredFindings = [], additionalFindings = '') => {
  const cleanExtra = String(additionalFindings || '').trim();
  if (cleanExtra) return cleanExtra.slice(0, 20000);
  const filled = (structuredFindings || [])
    .filter((s) => s.value && String(s.value).trim())
    .map((s) => `${s.title}: ${String(s.value).trim()}`);
  return filled.join('\n').slice(0, 20000);
};

const assertUltrasoundFinalizable = ({
  reportMode = 'STANDARD_TEMPLATE',
  structuredFindings = [],
  measurements = [],
  findings = '',
  richReportHtml = '',
  impression = '',
  clinicalIndication = '',
  technique = '',
}) => {
  if (reportMode === 'WORD_EDITOR') {
    const plainRich = extractPlainTextFromHtml(richReportHtml);
    if (plainRich.length < 5 && !String(findings || '').trim() && !String(impression || '').trim()) {
      throw new ApiError(
        400,
        'ULTRASOUND_INCOMPLETE',
        'Enter or paste ultrasound report content before finalizing the report.'
      );
    }
    return;
  }

  if (isUntouchedUltrasoundPlaceholder(clinicalIndication) || isUntouchedUltrasoundPlaceholder(technique)) {
    throw new ApiError(
      400,
      'ULTRASOUND_PLACEHOLDER_UNEDITED',
      'Replace template placeholder text in indication/technique before finalizing.'
    );
  }

  if (reportMode === 'STRUCTURED_TEMPLATE' || (structuredFindings || []).length > 0 || (measurements || []).length > 0) {
    for (const sec of structuredFindings || []) {
      if (isUntouchedUltrasoundPlaceholder(sec.value)) {
        throw new ApiError(
          400,
          'ULTRASOUND_PLACEHOLDER_UNEDITED',
          `Replace placeholder text in "${sec.title}" before finalizing.`
        );
      }
      if (sec.required && !String(sec.value || '').trim()) {
        throw new ApiError(
          400,
          'ULTRASOUND_SECTION_REQUIRED',
          `Required ultrasound section "${sec.title}" must be completed before finalizing.`
        );
      }
    }

    for (const m of measurements || []) {
      if (isUntouchedUltrasoundPlaceholder(m.value)) {
        throw new ApiError(
          400,
          'ULTRASOUND_PLACEHOLDER_UNEDITED',
          `Replace placeholder text in measurement "${m.label}".`
        );
      }
      if (m.required && !String(m.value || '').trim()) {
        throw new ApiError(
          400,
          'ULTRASOUND_MEASUREMENT_REQUIRED',
          `Required ultrasound measurement "${m.label}" must be entered before finalizing.`
        );
      }
    }
  }

  const hasStructuredValue = (structuredFindings || []).some((s) => String(s.value || '').trim().length > 0);
  if (!String(findings || '').trim() && !hasStructuredValue) {
    throw new ApiError(
      400,
      'ULTRASOUND_INCOMPLETE',
      'Ultrasound findings are required before finalizing the report.'
    );
  }
  if (isUntouchedUltrasoundPlaceholder(impression) || !String(impression || '').trim()) {
    throw new ApiError(
      400,
      'ULTRASOUND_IMPRESSION_REQUIRED',
      'Impression / conclusion is required before finalizing the report.'
    );
  }
};

export const listUltrasoundReports = async ({
  patientId,
  visitId,
  status = 'ALL',
  q,
  limit = 40,
} = {}) => {
  const filter = {};
  if (patientId) filter.patientId = patientId;
  if (visitId) filter.visitId = visitId;
  if (status && status !== 'ALL') filter.reportStatus = status;

  if (q && q.trim()) {
    const trimmed = q.trim();
    const regex = new RegExp(trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const matchingPatients = await Patient.find({
      $or: [{ fullName: regex }, { patientCode: regex }, { phone: regex }],
    })
      .select('_id')
      .lean();
    filter.$or = [
      { reportNumber: regex },
      { examinationType: regex },
      { findings: regex },
      { impression: regex },
      { patientId: { $in: matchingPatients.map((p) => p._id) } },
    ];
  }

  return UltrasoundReport.find(filter)
    .sort({ examinationDate: -1, createdAt: -1 })
    .limit(limit)
    .populate('patientId', 'patientCode fullName sex ageYears phone address')
    .populate('visitId', 'visitNumber tokenNumber status createdAt')
    .populate('doctorId lastModifiedBy', 'username displayName')
    .populate('amendmentHistory.amendedBy', 'username displayName')
    .lean();
};

export const getUltrasoundReportById = async (reportId) => {
  const report = await UltrasoundReport.findById(reportId)
    .populate('patientId', 'patientCode fullName sex ageYears phone address')
    .populate('visitId', 'visitNumber tokenNumber status createdAt')
    .populate('doctorId lastModifiedBy', 'username displayName')
    .populate('amendmentHistory.amendedBy', 'username displayName')
    .lean();

  if (!report) {
    throw new ApiError(404, 'ULTRASOUND_REPORT_NOT_FOUND', 'Ultrasound report not found.');
  }
  return report;
};

export const createUltrasoundReport = async (payload, actor, reqMeta = {}) => {
  const [patient, visit] = await Promise.all([
    Patient.findById(payload.patientId).lean(),
    PatientVisit.findById(payload.visitId).lean(),
  ]);

  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit record not found.');
  }
  if (String(visit.patientId) !== String(patient._id)) {
    throw new ApiError(
      400,
      'VISIT_PATIENT_MISMATCH',
      'Selected visit does not belong to the selected patient.'
    );
  }

  let linkedUsReq = null;
  if (payload.ultrasoundRequestId) {
    linkedUsReq = await UltrasoundRequest.findById(payload.ultrasoundRequestId);
    if (!linkedUsReq) {
      throw new ApiError(404, 'ULTRASOUND_REQUEST_NOT_FOUND', 'Ultrasound request not found.');
    }
    if (String(linkedUsReq.visitId) !== String(visit._id)) {
      throw new ApiError(400, 'ULTRASOUND_VISIT_MISMATCH', 'Ultrasound request does not belong to the selected visit.');
    }
    await assertUltrasoundRequestPaid(linkedUsReq);
  } else {
    linkedUsReq = await UltrasoundRequest.findOne({
      visitId: visit._id,
      status: { $in: ['PAID', 'EXAMINATION_IN_PROGRESS', 'IN_PROGRESS', 'AWAITING_PAYMENT', 'REQUESTED'] },
    }).sort({ createdAt: -1 });
    if (!linkedUsReq) {
      throw new ApiError(
        402,
        'PAYMENT_REQUIRED',
        'Please send the patient to Reception for ultrasound payment and confirm payment before starting the ultrasound examination.'
      );
    }
    await assertUltrasoundRequestPaid(linkedUsReq);
  }

  const dateBucket = getDateBucket();
  const compactDate = formatCompactDate();
  const seq = await getNextSequence(`usreport:${dateBucket}`);
  const reportNumber = `US-${compactDate}-${String(seq).padStart(4, '0')}`;
  const isFinal = payload.reportStatus === 'FINALIZED';

  const sanitizedRichHtml = sanitizeReportHtml(payload.richReportHtml || '');
  const resolvedMode =
    payload.reportMode ||
    ((payload.structuredFindings || []).length > 0 || (payload.measurements || []).length > 0
      ? 'STRUCTURED_TEMPLATE'
      : sanitizedRichHtml
        ? 'WORD_EDITOR'
        : 'STANDARD_TEMPLATE');

  if (isFinal) {
    assertUltrasoundFinalizable({
      ...payload,
      reportMode: resolvedMode,
      richReportHtml: sanitizedRichHtml,
    });
  }

  const compiledFindings =
    resolvedMode === 'WORD_EDITOR'
      ? (extractPlainTextFromHtml(sanitizedRichHtml) || payload.findings?.trim() || '').slice(0, 20000)
      : compileStructuredFindingsSummary(payload.structuredFindings, payload.findings);

  const report = await UltrasoundReport.create({
    reportNumber,
    patientId: patient._id,
    visitId: visit._id,
    doctorId: actor._id,
    lastModifiedBy: actor._id,
    templateId: payload.templateId || null,
    ultrasoundRequestId: linkedUsReq?._id || null,
    templateNameSnapshot: payload.templateNameSnapshot || '',
    templateVersionSnapshot: payload.templateVersionSnapshot || null,
    reportMode: resolvedMode,
    standardTemplateKey: payload.standardTemplateKey || '',
    standardTemplateCategory: payload.standardTemplateCategory || '',
    reportTitle: payload.reportTitle || '',
    examinationType: payload.examinationType.trim(),
    examinationDate: payload.examinationDate ? new Date(payload.examinationDate) : new Date(),
    clinicalIndication: payload.clinicalIndication || '',
    technique: payload.technique || '',
    comparison: payload.comparison || '',
    structuredFindings: payload.structuredFindings || [],
    measurements: payload.measurements || [],
    findings: compiledFindings,
    richReportHtml: sanitizedRichHtml,
    clinicianReviewedTemplate: Boolean(payload.clinicianReviewedTemplate),
    impression: payload.impression || '',
    recommendations: payload.recommendations || '',
    attachments: payload.attachments || [],
    reportStatus: isFinal ? 'FINALIZED' : 'DRAFT',
    finalizedAt: isFinal ? new Date() : null,
    version: 1,
  });

  if (isFinal) {
    await notifyUltrasoundReportFinalized({ report, patient, visit, linkedUsReq, actor });
  } else if (linkedUsReq) {
    linkedUsReq.ultrasoundReportId = report._id;
    linkedUsReq.performedBy = actor._id;
    linkedUsReq.status = 'EXAMINATION_IN_PROGRESS';
    linkedUsReq.examinationStatus = 'EXAMINATION_IN_PROGRESS';
    linkedUsReq.statusHistory.push({
      status: 'EXAMINATION_IN_PROGRESS',
      examinationStatus: 'EXAMINATION_IN_PROGRESS',
      paymentStatus: linkedUsReq.paymentStatus,
      changedBy: actor._id,
      changedAt: new Date(),
      note: `Ultrasound draft saved (${reportNumber})`,
    });
    await linkedUsReq.save();
  }

  await recordAuditLog({
    actor,
    action: isFinal ? 'ULTRASOUND_REPORT_FINALIZED' : 'ULTRASOUND_REPORT_CREATED',
    entityType: 'UltrasoundReport',
    entityId: report._id,
    metadata: {
      reportNumber,
      patientCode: patient.patientCode,
      visitNumber: visit.visitNumber,
      examinationType: report.examinationType,
      templateName: report.templateNameSnapshot || null,
      reportStatus: report.reportStatus,
    },
    reqMeta,
  });

  emitEvent('ultrasound:updated', {
    action: isFinal ? 'FINALIZED' : 'CREATED',
    reportId: report._id.toString(),
    patientId: patient._id.toString(),
    visitId: visit._id.toString(),
  });

  return getUltrasoundReportById(report._id);
};

export const updateUltrasoundReport = async (reportId, payload, actor, reqMeta = {}) => {
  const report = await UltrasoundReport.findById(reportId);
  if (!report) {
    throw new ApiError(404, 'ULTRASOUND_REPORT_NOT_FOUND', 'Ultrasound report not found.');
  }
  if (report.reportStatus === 'FINALIZED') {
    throw new ApiError(
      409,
      'REPORT_FINALIZED',
      'Finalized ultrasound reports cannot be overwritten directly. Use Authorized Amendment instead.'
    );
  }

  const nextMode = payload.reportMode !== undefined ? payload.reportMode : (report.reportMode || 'STANDARD_TEMPLATE');
  const nextStructured =
    payload.structuredFindings !== undefined ? payload.structuredFindings : report.structuredFindings;
  const nextMeasurements =
    payload.measurements !== undefined ? payload.measurements : report.measurements;
  const nextRichHtml =
    payload.richReportHtml !== undefined ? sanitizeReportHtml(payload.richReportHtml) : report.richReportHtml || '';
  const nextFindings = payload.findings !== undefined ? payload.findings : report.findings;
  const nextImpression = payload.impression !== undefined ? payload.impression : report.impression;
  const nextIndication =
    payload.clinicalIndication !== undefined ? payload.clinicalIndication : report.clinicalIndication;
  const nextTechnique = payload.technique !== undefined ? payload.technique : report.technique;
  const isFinalizing = payload.reportStatus === 'FINALIZED';

  if (isFinalizing) {
    assertUltrasoundFinalizable({
      reportMode: nextMode,
      structuredFindings: nextStructured,
      measurements: nextMeasurements,
      findings: nextFindings,
      richReportHtml: nextRichHtml,
      impression: nextImpression,
      clinicalIndication: nextIndication,
      technique: nextTechnique,
    });
  }

  if (payload.templateId !== undefined) report.templateId = payload.templateId || null;
  if (payload.templateNameSnapshot !== undefined) report.templateNameSnapshot = payload.templateNameSnapshot;
  if (payload.templateVersionSnapshot !== undefined) report.templateVersionSnapshot = payload.templateVersionSnapshot;
  if (payload.reportMode !== undefined) report.reportMode = payload.reportMode;
  if (payload.standardTemplateKey !== undefined) report.standardTemplateKey = payload.standardTemplateKey;
  if (payload.standardTemplateCategory !== undefined) report.standardTemplateCategory = payload.standardTemplateCategory;
  if (payload.reportTitle !== undefined) report.reportTitle = payload.reportTitle;
  if (payload.examinationType !== undefined) report.examinationType = payload.examinationType.trim();
  if (payload.examinationDate !== undefined && payload.examinationDate) {
    report.examinationDate = new Date(payload.examinationDate);
  }
  if (payload.clinicalIndication !== undefined) report.clinicalIndication = payload.clinicalIndication;
  if (payload.technique !== undefined) report.technique = payload.technique;
  if (payload.comparison !== undefined) report.comparison = payload.comparison;
  if (payload.structuredFindings !== undefined) report.structuredFindings = payload.structuredFindings;
  if (payload.measurements !== undefined) report.measurements = payload.measurements;
  if (payload.richReportHtml !== undefined) report.richReportHtml = nextRichHtml;
  if (payload.clinicianReviewedTemplate !== undefined) {
    report.clinicianReviewedTemplate = Boolean(payload.clinicianReviewedTemplate);
  }
  if (
    payload.findings !== undefined ||
    payload.structuredFindings !== undefined ||
    payload.richReportHtml !== undefined
  ) {
    report.findings =
      nextMode === 'WORD_EDITOR'
        ? (extractPlainTextFromHtml(nextRichHtml) || String(payload.findings || '').trim()).slice(0, 20000)
        : compileStructuredFindingsSummary(nextStructured, payload.findings ?? report.findings);
  }
  if (payload.impression !== undefined) report.impression = payload.impression;
  if (payload.recommendations !== undefined) report.recommendations = payload.recommendations;
  if (payload.attachments !== undefined) report.attachments = payload.attachments;
  if (payload.reportStatus !== undefined) report.reportStatus = payload.reportStatus;
  if (isFinalizing) report.finalizedAt = new Date();
  report.lastModifiedBy = actor._id;
  report.version = Number(report.version || 1) + 1;

  const linkedUsReq = report.ultrasoundRequestId
    ? await UltrasoundRequest.findById(report.ultrasoundRequestId)
    : null;
  if (linkedUsReq) {
    await assertUltrasoundRequestPaid(linkedUsReq);
  }

  await report.save();

  if (isFinalizing) {
    const [patientDoc, visitDoc] = await Promise.all([
      Patient.findById(report.patientId).select('patientCode fullName').lean(),
      PatientVisit.findById(report.visitId).select('visitNumber').lean(),
    ]);
    await notifyUltrasoundReportFinalized({
      report,
      patient: patientDoc,
      visit: visitDoc,
      linkedUsReq,
      actor,
    });
  } else if (linkedUsReq) {
    linkedUsReq.ultrasoundReportId = report._id;
    linkedUsReq.performedBy = actor._id;
    linkedUsReq.status = 'EXAMINATION_IN_PROGRESS';
    linkedUsReq.examinationStatus = 'EXAMINATION_IN_PROGRESS';
    await linkedUsReq.save();
  }

  await recordAuditLog({
    actor,
    action: isFinalizing ? 'ULTRASOUND_REPORT_FINALIZED' : 'ULTRASOUND_REPORT_UPDATED',
    entityType: 'UltrasoundReport',
    entityId: report._id,
    metadata: {
      reportNumber: report.reportNumber,
      examinationType: report.examinationType,
      version: report.version,
      reportStatus: report.reportStatus,
    },
    reqMeta,
  });

  emitEvent('ultrasound:updated', {
    action: isFinalizing ? 'FINALIZED' : 'UPDATED',
    reportId: report._id.toString(),
    patientId: report.patientId?.toString(),
    visitId: report.visitId?.toString(),
  });

  return getUltrasoundReportById(report._id);
};

export const amendUltrasoundReport = async (reportId, payload, actor, reqMeta = {}) => {
  const report = await UltrasoundReport.findById(reportId);
  if (!report) {
    throw new ApiError(404, 'ULTRASOUND_REPORT_NOT_FOUND', 'Ultrasound report not found.');
  }
  if (report.reportStatus !== 'FINALIZED') {
    throw new ApiError(
      409,
      'NOT_FINALIZED',
      'Only finalized ultrasound reports require amendment with an audit reason.'
    );
  }

  const nextMode = payload.reportMode !== undefined ? payload.reportMode : (report.reportMode || 'STANDARD_TEMPLATE');
  const nextStructured =
    payload.structuredFindings !== undefined ? payload.structuredFindings : report.structuredFindings;
  const nextMeasurements =
    payload.measurements !== undefined ? payload.measurements : report.measurements;
  const nextRichHtml =
    payload.richReportHtml !== undefined ? sanitizeReportHtml(payload.richReportHtml) : report.richReportHtml || '';
  const nextFindings = payload.findings !== undefined ? payload.findings : report.findings;
  const nextImpression = payload.impression !== undefined ? payload.impression : report.impression;
  const nextIndication =
    payload.clinicalIndication !== undefined ? payload.clinicalIndication : report.clinicalIndication;
  const nextTechnique = payload.technique !== undefined ? payload.technique : report.technique;

  assertUltrasoundFinalizable({
    reportMode: nextMode,
    structuredFindings: nextStructured,
    measurements: nextMeasurements,
    findings: nextFindings,
    richReportHtml: nextRichHtml,
    impression: nextImpression,
    clinicalIndication: nextIndication,
    technique: nextTechnique,
  });

  report.amendmentHistory.push({
    version: report.version,
    amendedBy: actor._id,
    amendedAt: new Date(),
    reason: payload.reason,
    previousExaminationType: report.examinationType,
    previousReportMode: report.reportMode || 'STANDARD_TEMPLATE',
    previousReportTitle: report.reportTitle || '',
    previousClinicalIndication: report.clinicalIndication,
    previousTechnique: report.technique || '',
    previousComparison: report.comparison || '',
    previousStructuredFindings: report.structuredFindings || [],
    previousMeasurements: report.measurements || [],
    previousFindings: report.findings,
    previousRichReportHtml: report.richReportHtml || '',
    previousImpression: report.impression,
    previousRecommendations: report.recommendations,
  });

  if (payload.reportMode !== undefined) report.reportMode = payload.reportMode;
  if (payload.reportTitle !== undefined) report.reportTitle = payload.reportTitle;
  if (payload.examinationType !== undefined) report.examinationType = payload.examinationType.trim();
  if (payload.clinicalIndication !== undefined) report.clinicalIndication = payload.clinicalIndication;
  if (payload.technique !== undefined) report.technique = payload.technique;
  if (payload.comparison !== undefined) report.comparison = payload.comparison;
  if (payload.structuredFindings !== undefined) report.structuredFindings = payload.structuredFindings;
  if (payload.measurements !== undefined) report.measurements = payload.measurements;
  if (payload.richReportHtml !== undefined) report.richReportHtml = nextRichHtml;
  if (
    payload.findings !== undefined ||
    payload.structuredFindings !== undefined ||
    payload.richReportHtml !== undefined
  ) {
    report.findings =
      nextMode === 'WORD_EDITOR'
        ? (extractPlainTextFromHtml(nextRichHtml) || String(payload.findings || '').trim()).slice(0, 20000)
        : compileStructuredFindingsSummary(nextStructured, payload.findings ?? report.findings);
  }
  if (payload.impression !== undefined) report.impression = payload.impression;
  if (payload.recommendations !== undefined) report.recommendations = payload.recommendations;
  report.lastModifiedBy = actor._id;
  report.version = Number(report.version || 1) + 1;

  const linkedUsReq = report.ultrasoundRequestId
    ? await UltrasoundRequest.findById(report.ultrasoundRequestId)
    : null;
  if (linkedUsReq) {
    await assertUltrasoundRequestPaid(linkedUsReq);
  }

  await report.save();

  const [amendPatientDoc, amendVisitDoc] = await Promise.all([
    Patient.findById(report.patientId).select('patientCode fullName').lean(),
    PatientVisit.findById(report.visitId).select('visitNumber').lean(),
  ]);
  await notifyUltrasoundReportFinalized({
    report,
    patient: amendPatientDoc,
    visit: amendVisitDoc,
    linkedUsReq,
    actor,
  });

  await recordAuditLog({
    actor,
    action: 'ULTRASOUND_REPORT_AMENDED',
    entityType: 'UltrasoundReport',
    entityId: report._id,
    metadata: {
      reportNumber: report.reportNumber,
      newVersion: report.version,
      reason: payload.reason,
    },
    reqMeta,
  });

  emitEvent('ultrasound:updated', {
    action: 'AMENDED',
    reportId: report._id.toString(),
    patientId: report.patientId?.toString(),
    visitId: report.visitId?.toString(),
  });

  return getUltrasoundReportById(report._id);
};

export const generateUltrasoundPdfBuffer = async (reportId) => {
  const [report, settings] = await Promise.all([
    getUltrasoundReportById(reportId),
    getOrCreateGlobalSettings(),
  ]);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      bufferPages: true,
      info: {
        Title: `Ultrasound Report ${report.reportNumber || ''}`.trim(),
        Author: settings.clinicNameEn || 'Bethzatha Medium Clinic',
      },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = doc.page.margins.left;
    const usableW = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    drawClinicPdfHeader(doc, {
      clinicName: settings.clinicNameEn || 'BETHZATHA MEDIUM CLINIC',
      address: settings.address || '',
      phone: settings.phone || '',
      email: settings.email || '',
      title: report.reportTitle || 'OPD ULTRASOUND EXAMINATION REPORT',
      subtitle: report.examinationType || 'Diagnostic Imaging Report',
      metaRight: [
        `Report #: ${report.reportNumber || '—'}`,
        `Exam Date: ${new Date(report.examinationDate || report.createdAt).toLocaleString()}`,
        `Status: ${report.reportStatus || 'DRAFT'} (v${report.version || 1})`,
      ],
    });

    drawPdfInfoCard(
      doc,
      [
        ['Patient Name', report.patientId?.fullName || '—'],
        ['Patient ID', report.patientId?.patientCode || '—'],
        ['Sex / Age', `${report.patientId?.sex || '—'} / ${report.patientId?.ageYears ?? '—'}`],
        ['Visit #', report.visitId?.visitNumber || '—'],
        ['Examination Type', report.examinationType || '—'],
        ['Performing Doctor', report.doctorId?.displayName || report.doctorId?.username || '—'],
      ],
      { columns: 2, bg: CLINIC_PDF_COLORS.softBlue }
    );

    if (report.clinicalIndication || report.technique || report.comparison) {
      drawPdfSectionHeading(doc, 'Study Details', { accent: CLINIC_PDF_COLORS.teal, compact: true });
      if (report.clinicalIndication) {
        ensurePdfSpace(doc, 26);
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor(CLINIC_PDF_COLORS.navy)
          .text('Clinical Indication: ', left, doc.y, { continued: true, width: usableW })
          .font('Helvetica')
          .fillColor(CLINIC_PDF_COLORS.textSecondary)
          .text(String(report.clinicalIndication).trim());
        doc.moveDown(0.25);
      }
      if (report.technique) {
        ensurePdfSpace(doc, 26);
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor(CLINIC_PDF_COLORS.navy)
          .text('Examination Technique: ', left, doc.y, { continued: true, width: usableW })
          .font('Helvetica')
          .fillColor(CLINIC_PDF_COLORS.textSecondary)
          .text(String(report.technique).trim());
        doc.moveDown(0.25);
      }
      if (report.comparison) {
        ensurePdfSpace(doc, 26);
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor(CLINIC_PDF_COLORS.navy)
          .text('Comparison: ', left, doc.y, { continued: true, width: usableW })
          .font('Helvetica')
          .fillColor(CLINIC_PDF_COLORS.textSecondary)
          .text(String(report.comparison).trim());
        doc.moveDown(0.25);
      }
      doc.moveDown(0.35);
    }

    const isWordMode = report.reportMode === 'WORD_EDITOR' && report.richReportHtml && String(report.richReportHtml).trim();
    if (isWordMode) {
      drawPdfSectionHeading(doc, 'Ultrasound Report Document', { accent: CLINIC_PDF_COLORS.navy, compact: true });
      const blocks = parseHtmlToPdfBlocks(report.richReportHtml);
      blocks.forEach((blk) => {
        if (blk.type === 'heading') {
          ensurePdfSpace(doc, 24);
          doc
            .font('Helvetica-Bold')
            .fontSize(blk.level <= 2 ? 10 : 9.2)
            .fillColor(CLINIC_PDF_COLORS.tealDark)
            .text(blk.text, left + 4, doc.y, { width: usableW - 8 });
          doc.moveDown(0.25);
        } else if (blk.type === 'subheading') {
          ensurePdfSpace(doc, 20);
          doc
            .font('Helvetica-Bold')
            .fontSize(8.8)
            .fillColor(CLINIC_PDF_COLORS.navy)
            .text(blk.text, left + 4, doc.y, { width: usableW - 8 });
          doc.moveDown(0.2);
        } else if (blk.type === 'bullet') {
          ensurePdfSpace(doc, 18);
          doc
            .font('Helvetica')
            .fontSize(8.7)
            .fillColor(CLINIC_PDF_COLORS.text)
            .text(`•  ${blk.text}`, left + 12, doc.y, { width: usableW - 18 });
          doc.moveDown(0.2);
        } else {
          const h = doc.font('Helvetica').fontSize(8.7).heightOfString(blk.text, { width: usableW - 8 });
          ensurePdfSpace(doc, Math.min(h + 14, 120));
          doc
            .font('Helvetica')
            .fontSize(8.7)
            .fillColor(CLINIC_PDF_COLORS.text)
            .text(blk.text, left + 4, doc.y, { width: usableW - 8 });
          doc.moveDown(0.3);
        }
      });
      doc.moveDown(0.35);
    } else {
      drawPdfSectionHeading(doc, 'Sonographic Findings', { accent: CLINIC_PDF_COLORS.navy, compact: true });
      const structured = Array.isArray(report.structuredFindings) ? report.structuredFindings : [];
      const filledSections = structured.filter((s) => s.value && String(s.value).trim());
      if (filledSections.length > 0 && report.reportMode === 'STRUCTURED_TEMPLATE') {
        filledSections.forEach((sec) => {
          const textVal = String(sec.value).trim();
          doc.font('Helvetica').fontSize(8.8);
          const h = doc.heightOfString(textVal, { width: usableW - 18 });
          ensurePdfSpace(doc, h + 28);
          doc
            .font('Helvetica-Bold')
            .fontSize(8.8)
            .fillColor(CLINIC_PDF_COLORS.tealDark)
            .text(sec.title, left + 4, doc.y, { width: usableW - 8 });
          doc
            .font('Helvetica')
            .fontSize(8.6)
            .fillColor(CLINIC_PDF_COLORS.text)
            .text(textVal, left + 12, doc.y + 1, { width: usableW - 18 });
          doc.moveDown(0.38);
        });
      }
      if (report.findings && (filledSections.length === 0 || report.reportMode !== 'STRUCTURED_TEMPLATE')) {
        const paragraphs = String(report.findings).trim().split(/\n{2,}/);
        paragraphs.forEach((para) => {
          const lines = para.split('\n');
          const firstLine = lines[0]?.trim() || '';
          const isAnatomicalHeading = /^[A-Z0-9\s&/()\-]+:$/.test(firstLine);
          if (isAnatomicalHeading) {
            const bodyText = lines.slice(1).join('\n').trim();
            const estH = bodyText ? doc.font('Helvetica').fontSize(8.6).heightOfString(bodyText, { width: usableW - 16 }) : 12;
            ensurePdfSpace(doc, Math.min(estH + 26, 130));
            doc
              .font('Helvetica-Bold')
              .fontSize(8.8)
              .fillColor(CLINIC_PDF_COLORS.tealDark)
              .text(firstLine, left + 4, doc.y, { width: usableW - 8 });
            if (bodyText) {
              doc
                .font('Helvetica')
                .fontSize(8.6)
                .fillColor(CLINIC_PDF_COLORS.text)
                .text(bodyText, left + 10, doc.y + 1, { width: usableW - 16 });
            }
            doc.moveDown(0.38);
          } else {
            const estH = doc.font('Helvetica').fontSize(8.7).heightOfString(para.trim(), { width: usableW - 8 });
            ensurePdfSpace(doc, Math.min(estH + 16, 130));
            doc
              .font('Helvetica')
              .fontSize(8.7)
              .fillColor(CLINIC_PDF_COLORS.text)
              .text(para.trim(), left + 4, doc.y, { width: usableW - 8 });
            doc.moveDown(0.35);
          }
        });
      } else if (report.findings && filledSections.length > 0 && report.reportMode === 'STRUCTURED_TEMPLATE') {
        const compiled = filledSections.map((s) => `${s.title}: ${String(s.value).trim()}`).join('\n');
        if (String(report.findings).trim() !== compiled.trim()) {
          doc.font('Helvetica-Bold').fontSize(8.8).fillColor(CLINIC_PDF_COLORS.tealDark).text('Additional Notes', left + 4, doc.y);
          doc.font('Helvetica').fontSize(8.6).fillColor(CLINIC_PDF_COLORS.text).text(String(report.findings).trim(), left + 12, doc.y + 1, { width: usableW - 18 });
          doc.moveDown(0.4);
        }
      } else if (filledSections.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(8.6).fillColor(CLINIC_PDF_COLORS.muted).text('No sonographic findings recorded.', left + 4, doc.y);
        doc.moveDown(0.45);
      }
    }

    const meas = (Array.isArray(report.measurements) ? report.measurements : []).filter(
      (m) => m.value && String(m.value).trim()
    );
    if (meas.length > 0) {
      drawPdfSectionHeading(doc, 'Key Measurements', { accent: CLINIC_PDF_COLORS.teal, compact: true });
      drawPdfTable(doc, {
        columns: [
          { key: 'label', label: 'Parameter / Structure', flex: 2.2, bold: true },
          { key: 'value', label: 'Measured Value', flex: 1.0, align: 'right', bold: true },
          { key: 'unit', label: 'Unit', flex: 0.7 },
          { key: 'referenceNote', label: 'Reference Note', flex: 1.8 },
        ],
        rows: meas.map((m) => ({
          label: m.label || '—',
          value: String(m.value),
          unit: m.unit || '—',
          referenceNote: m.referenceNote || '—',
        })),
        headerBg: CLINIC_PDF_COLORS.tealDark,
        fontSize: 8.2,
      });
    }

    // Highlighted Impression / Conclusion card (omit empty card in Word mode when Impression is inside rich body)
    if (!isWordMode || (report.impression && String(report.impression).trim())) {
      const impText = String(report.impression || 'Pending clinician impression.').trim();
      doc.font('Helvetica-Bold').fontSize(9);
      const impH = Math.max(30, Math.ceil(doc.heightOfString(impText, { width: usableW - 24 })) + 28);
      ensurePdfSpace(doc, impH + 16);
      const impY = doc.y;
      doc.roundedRect(left, impY, usableW, impH, 5).fillAndStroke(CLINIC_PDF_COLORS.softTeal, CLINIC_PDF_COLORS.teal);
      doc.rect(left, impY + 6, 4, impH - 12).fill(CLINIC_PDF_COLORS.teal);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(CLINIC_PDF_COLORS.tealDark)
        .text('IMPRESSION / CONCLUSION', left + 12, impY + 7, { width: usableW - 24 });
      doc
        .font('Helvetica-Bold')
        .fontSize(9.2)
        .fillColor(CLINIC_PDF_COLORS.navy)
        .text(impText, left + 12, impY + 20, { width: usableW - 24 });
      doc.y = impY + impH + 10;
    }

    if (report.recommendations && String(report.recommendations).trim()) {
      drawPdfSectionHeading(doc, 'Recommendations / Follow-Up', { accent: CLINIC_PDF_COLORS.emerald, compact: true });
      doc
        .font('Helvetica')
        .fontSize(8.8)
        .fillColor(CLINIC_PDF_COLORS.textSecondary)
        .text(String(report.recommendations).trim(), left + 4, doc.y, { width: usableW - 8 });
      doc.moveDown(0.5);
    }

    if (report.limitations && String(report.limitations).trim()) {
      ensurePdfSpace(doc, 30);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(CLINIC_PDF_COLORS.amber)
        .text('Limitations: ', left + 4, doc.y, { continued: true, width: usableW - 8 })
        .font('Helvetica')
        .fillColor(CLINIC_PDF_COLORS.textSecondary)
        .text(String(report.limitations).trim());
      doc.moveDown(0.45);
    }

    ensurePdfSpace(doc, 62);
    const sigY = doc.y + 18;
    doc.moveTo(left, sigY).lineTo(left + 210, sigY).lineWidth(0.6).strokeColor(CLINIC_PDF_COLORS.border).stroke();
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor(CLINIC_PDF_COLORS.navy)
      .text(report.doctorId?.displayName || report.doctorId?.username || 'OPD Doctor', left, sigY + 4, {
        width: 210,
      });
    doc
      .font('Helvetica')
      .fontSize(7.4)
      .fillColor(CLINIC_PDF_COLORS.muted)
      .text('Reporting Physician / Sonographer Signature', left, sigY + 15, { width: 210 });

    if (settings.labReportFooterNote) {
      doc
        .font('Helvetica-Oblique')
        .fontSize(7.4)
        .fillColor(CLINIC_PDF_COLORS.muted)
        .text(settings.labReportFooterNote, left + 230, sigY + 4, { width: usableW - 230, align: 'right' });
    }

    attachPdfFooters(doc, {
      clinicName: settings.clinicNameEn || 'Bethzatha Medium Clinic',
      showConfidential: true,
    });
    doc.end();
  });
};
