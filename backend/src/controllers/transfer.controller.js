import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  listIncomingTransfers,
  getLatestTransferForVisit,
  acknowledgeTransfer,
  acknowledgeTransfersByVisit,
  recordPatientTransfer,
} from '../services/transfer.service.js';
import {
  getRecipientDirectoryForWorkflow,
  resolveRoutingTargets,
  roleToDepartment,
} from '../services/routing.service.js';
import { dispatchNotification } from '../services/notification.service.js';
import PatientVisit from '../models/PatientVisit.js';
import { ApiError } from '../utils/ApiError.js';

export const getRecipientDirectory = asyncHandler(async (req, res) => {
  const data = await getRecipientDirectoryForWorkflow({
    workflow: req.query.workflow || 'GENERAL_FORWARD',
    visitId: req.query.visitId || null,
    requestId: req.query.requestId || null,
    entityType: req.query.entityType || '',
  });
  return sendSuccess(res, {
    message: 'Recipient account directory retrieved.',
    data,
  });
});

export const postForwardTransfer = asyncHandler(async (req, res) => {
  const {
    visitId,
    requestId = '',
    entityType = 'PatientVisit',
    recipientMode,
    targetUserId = null,
    toDepartment = null,
    reason,
    priority = 'NORMAL',
    workflow = 'GENERAL_FORWARD',
    targetRoute = '',
  } = req.body;

  const visit = await PatientVisit.findById(visitId).select('_id patientId visitNumber').lean();
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Patient visit not found.');
  }

  const resolved = await resolveRoutingTargets({
    mode: recipientMode,
    targetUserId,
    department: toDepartment,
    visitId,
    requestId,
    entityType,
    workflow,
  });

  const resolvedRoute =
    targetRoute ||
    (resolved.toDepartment === 'OPD'
      ? `/opd/consultation/${visit._id}`
      : resolved.toDepartment === 'LABORATORY' || resolved.toDepartment === 'RADIOLOGY'
      ? requestId
        ? `/lab/requests/${requestId}`
        : '/lab/requests'
      : '/reception/queue');

  const transfer = await recordPatientTransfer({
    patientId: visit.patientId,
    visitId: visit._id,
    requestId,
    fromDepartment: roleToDepartment(req.user.role) === 'ADMIN' ? 'OPD' : roleToDepartment(req.user.role),
    toDepartment: resolved.toDepartment,
    toRole: resolved.toRole,
    fromUserId: req.user._id,
    toUserId: resolved.toUserId,
    originalSenderUserId: resolved.originalSenderUserId || req.user._id,
    originalRequestingOpdId: resolved.originalRequestingOpdId,
    recipientMode: resolved.mode,
    routingStatus: resolved.routingStatus,
    returnedAt: resolved.routingStatus === 'RETURNED' ? new Date() : null,
    reason,
    workflowStatus: resolved.routingStatus === 'RETURNED' ? 'RESULTS_READY' : 'NEW_ARRIVAL',
    priority,
    targetRoute: resolvedRoute,
    entityType,
    entityId: requestId || String(visit._id),
    metadata: {
      visitNumber: visit.visitNumber,
      forwardedByName: req.user.displayName || req.user.username,
    },
  });

  for (const target of resolved.targetUsers || []) {
    await dispatchNotification({
      recipientUserId: resolved.isBroadcast ? null : target._id,
      recipientRole: target.role,
      type: 'SYSTEM',
      titleEn:
        resolved.routingStatus === 'RETURNED'
          ? `Returned to Original Sender (${visit.visitNumber})`
          : `Patient Data Routed (${visit.visitNumber})`,
      titleAm: `የታካሚ መረጃ ተልኳል (${visit.visitNumber})`,
      messageEn: reason,
      messageAm: reason,
      severity: priority === 'EMERGENCY' ? 'CRITICAL' : 'INFO',
      entityType,
      entityId: String(requestId || visit._id),
      relatedPatientId: visit.patientId,
      relatedVisitId: visit._id,
      targetRoute: resolvedRoute,
      sourceDepartment: roleToDepartment(req.user.role),
      dedupeKey: `fwd:${transfer?._id}:${target._id || target.role}`,
    });
    if (resolved.isBroadcast) break;
  }

  return sendSuccess(res, {
    statusCode: 201,
    message:
      resolved.routingStatus === 'RETURNED'
        ? 'Returned to original sender successfully.'
        : 'Patient data routed successfully.',
    data: { transfer, routing: resolved },
  });
});

export const getIncomingArrivals = asyncHandler(async (req, res) => {
  const data = await listIncomingTransfers({
    user: req.user,
    department: req.query.department || 'ALL',
    limit: req.query.limit ? Number(req.query.limit) : 25,
  });
  return sendSuccess(res, {
    message: 'Incoming patient arrivals retrieved.',
    data,
  });
});

export const getVisitLatestTransfer = asyncHandler(async (req, res) => {
  const transfer = await getLatestTransferForVisit(req.params.visitId, req.user);
  return sendSuccess(res, {
    message: 'Latest visit transfer retrieved.',
    data: { transfer },
  });
});

export const patchAcknowledgeTransfer = asyncHandler(async (req, res) => {
  const transfer = await acknowledgeTransfer(req.params.id, req.user);
  return sendSuccess(res, {
    message: 'Patient arrival acknowledged.',
    data: { transfer },
  });
});

export const postAcknowledgeVisitTransfers = asyncHandler(async (req, res) => {
  const acknowledgedCount = await acknowledgeTransfersByVisit(req.params.visitId, req.user);
  return sendSuccess(res, {
    message: 'Visit arrivals acknowledged.',
    data: { acknowledgedCount },
  });
});
