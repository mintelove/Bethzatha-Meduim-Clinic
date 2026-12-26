import mongoose from 'mongoose';
import PatientTransferEvent from '../models/PatientTransferEvent.js';
import Invoice from '../models/Invoice.js';
import UltrasoundRequest from '../models/UltrasoundRequest.js';
import { ROLES } from '../config/constants.js';
import { getIO } from '../config/socket.js';
import { ApiError } from '../utils/ApiError.js';
import { buildTransferPaymentContext } from '../utils/transferHighlight.js';

const isValidObjectId = (val) =>
  Boolean(val && mongoose.Types.ObjectId.isValid(String(val)) && /^[a-f\d]{24}$/i.test(String(val)));

const enrichTransfersWithPaymentContext = async (transfers = []) => {
  if (!Array.isArray(transfers) || transfers.length === 0) return [];

  const directInvoiceIds = new Set();
  const usReqIds = new Set();

  for (const tr of transfers) {
    const metaInvId = tr?.metadata?.invoiceId;
    if (isValidObjectId(metaInvId)) directInvoiceIds.add(String(metaInvId));
    if (tr?.entityType === 'Invoice' && isValidObjectId(tr?.entityId)) {
      directInvoiceIds.add(String(tr.entityId));
    }
    if (tr?.entityType === 'UltrasoundRequest' && isValidObjectId(tr?.entityId)) {
      usReqIds.add(String(tr.entityId));
    }
  }

  const usById = new Map();
  if (usReqIds.size > 0) {
    const usRows = await UltrasoundRequest.find({ _id: { $in: [...usReqIds] } })
      .select('_id invoiceId feeAmount examinationType requestNumber')
      .lean();
    for (const row of usRows) {
      usById.set(String(row._id), row);
      if (isValidObjectId(row.invoiceId)) directInvoiceIds.add(String(row.invoiceId));
    }
  }

  const invById = new Map();
  if (directInvoiceIds.size > 0) {
    const invRows = await Invoice.find({ _id: { $in: [...directInvoiceIds] } })
      .select('_id invoiceNumber invoiceCategory totalAmount paidAmount balanceAmount status')
      .lean();
    for (const inv of invRows) invById.set(String(inv._id), inv);
  }

  return transfers.map((tr) => {
    let inv = null;
    if (isValidObjectId(tr?.metadata?.invoiceId)) {
      inv = invById.get(String(tr.metadata.invoiceId)) || null;
    }
    if (!inv && tr?.entityType === 'Invoice' && isValidObjectId(tr?.entityId)) {
      inv = invById.get(String(tr.entityId)) || null;
    }
    if (!inv && tr?.entityType === 'UltrasoundRequest' && isValidObjectId(tr?.entityId)) {
      const us = usById.get(String(tr.entityId));
      if (us?.invoiceId) inv = invById.get(String(us.invoiceId)) || null;
    }
    const ctx = buildTransferPaymentContext(tr, inv);
    return {
      ...tr,
      ...ctx,
    };
  });
};

export const findAuthoritativePaymentTransferForInvoice = async (invoice, session = null) => {
  if (!invoice?._id) return null;
  const invIdStr = String(invoice._id);
  const orClauses = [
    { entityType: 'Invoice', entityId: invIdStr },
    { 'metadata.invoiceId': invIdStr },
  ];

  if (invoice.invoiceCategory === 'ULTRASOUND') {
    const usQuery = UltrasoundRequest.findOne({ invoiceId: invoice._id }).select('_id');
    if (session) usQuery.session(session);
    const usDoc = await usQuery.lean();
    if (usDoc?._id) {
      orClauses.push({ entityType: 'UltrasoundRequest', entityId: String(usDoc._id) });
    }
  }

  const q = PatientTransferEvent.findOne({
    toRole: ROLES.RECEPTIONIST,
    $or: orClauses,
  })
    .sort({ transferredAt: -1 })
    .populate('fromUserId', 'username displayName role');
  if (session) q.session(session);
  return q.lean();
};

const buildScopedFilter = (user, department = 'ALL') => {
  if (!user) return { _id: null };
  if (user.role === ROLES.DEVELOPER) {
    return department && department !== 'ALL' ? { toDepartment: department } : {};
  }
  if (user.role === ROLES.SYSTEM_ADMIN) {
    return department && department !== 'ALL'
      ? {
          toDepartment: department,
          $or: [{ toUserId: user._id }, { toUserId: null }, { toRole: ROLES.SYSTEM_ADMIN }],
        }
      : {};
  }
  return {
    toRole: user.role,
    $or: [{ toUserId: user._id }, { toUserId: null }],
  };
};

const emitTransferSocket = (eventName, doc) => {
  const io = getIO();
  if (!io || !doc) return;
  if (doc.toUserId) {
    const uid = String(doc.toUserId?._id || doc.toUserId);
    io.to(`user:${uid}`).emit(eventName, { transfer: doc });
  } else if (doc.toRole) {
    io.to(`role:${doc.toRole}`).emit(eventName, { transfer: doc });
  }
  if (doc.toRole !== ROLES.SYSTEM_ADMIN) {
    io.to(`role:${ROLES.SYSTEM_ADMIN}`).emit(eventName, { transfer: doc });
  }
  io.emit('queue:updated', {
    action: eventName === 'transfer:acknowledged' ? 'TRANSFER_ACKNOWLEDGED' : 'TRANSFER_ARRIVED',
    visitId: String(doc.visitId?._id || doc.visitId || ''),
    toRole: doc.toRole,
    toDepartment: doc.toDepartment,
  });
};

export const recordPatientTransfer = async (
  {
    patientId,
    visitId,
    fromDepartment,
    toDepartment,
    toRole,
    fromUserId = null,
    toUserId = null,
    reason,
    workflowStatus = 'NEW_ARRIVAL',
    priority = 'NORMAL',
    targetRoute = '',
    entityType = 'PatientVisit',
    entityId = '',
    requestId = '',
    recipientMode = 'SPECIFIC_USER',
    originalSenderUserId = null,
    originalRequestingOpdId = null,
    routingStatus = 'SENT',
    returnedAt = null,
    dedupeKey = null,
    dedupeWindowMs = 6 * 60 * 60 * 1000,
    metadata = {},
  },
  session = null
) => {
  if (!patientId || !visitId || !toRole) return null;

  if (dedupeKey) {
    const since = new Date(Date.now() - dedupeWindowMs);
    const dupQuery = PatientTransferEvent.findOne({
      dedupeKey,
      createdAt: { $gte: since },
    })
      .populate('patientId', 'patientCode fullName sex ageYears phone')
      .populate('visitId', 'visitNumber tokenNumber status priority createdAt')
      .populate('fromUserId', 'username displayName')
      .populate('toUserId', 'username displayName');
    if (session) dupQuery.session(session);
    const existing = await dupQuery.lean();
    if (existing) return existing;
  }

  const now = new Date();
  const [created] = await PatientTransferEvent.create(
    [
      {
        patientId,
        visitId,
        fromDepartment,
        toDepartment,
        toRole,
        fromUserId,
        toUserId,
        reason,
        workflowStatus,
        priority,
        targetRoute,
        entityType,
        entityId: String(entityId || visitId || ''),
        requestId: String(requestId || ''),
        recipientMode,
        originalSenderUserId: originalSenderUserId || fromUserId || null,
        originalRequestingOpdId: originalRequestingOpdId || null,
        routingStatus,
        returnedAt: returnedAt || (routingStatus === 'RETURNED' ? now : null),
        dedupeKey,
        metadata,
        isNewArrival: true,
        transferredAt: now,
      },
    ],
    session ? { session } : {}
  );

  const populated = await PatientTransferEvent.findById(created._id)
    .populate('patientId', 'patientCode fullName sex ageYears phone')
    .populate('visitId', 'visitNumber tokenNumber status priority createdAt')
    .populate('fromUserId', 'username displayName')
    .populate('toUserId', 'username displayName')
    .lean();

  const rawDoc = populated || created.toObject();
  const [enriched] = session
    ? [{ ...rawDoc, ...buildTransferPaymentContext(rawDoc, null) }]
    : await enrichTransfersWithPaymentContext([rawDoc]);

  emitTransferSocket('transfer:arrived', enriched || rawDoc);
  return enriched || rawDoc;
};

export const listIncomingTransfers = async ({
  user,
  department = 'ALL',
  limit = 25,
}) => {
  const baseFilter = buildScopedFilter(user, department);
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 60);

  const [rawNewArrivals, rawRecentMovements, unacknowledgedCount] = await Promise.all([
    PatientTransferEvent.find({ ...baseFilter, isNewArrival: true })
      .sort({ transferredAt: -1 })
      .limit(safeLimit)
      .populate('patientId', 'patientCode fullName sex ageYears phone')
      .populate('visitId', 'visitNumber tokenNumber status priority createdAt')
      .populate('fromUserId', 'username displayName')
      .populate('toUserId', 'username displayName')
      .lean(),
    PatientTransferEvent.find(baseFilter)
      .sort({ transferredAt: -1 })
      .limit(safeLimit)
      .populate('patientId', 'patientCode fullName sex ageYears phone')
      .populate('visitId', 'visitNumber tokenNumber status priority createdAt')
      .populate('fromUserId', 'username displayName')
      .populate('toUserId', 'username displayName')
      .lean(),
    PatientTransferEvent.countDocuments({ ...baseFilter, isNewArrival: true }),
  ]);

  const [newArrivals, recentMovements] = await Promise.all([
    enrichTransfersWithPaymentContext(rawNewArrivals),
    enrichTransfersWithPaymentContext(rawRecentMovements),
  ]);

  return {
    newArrivals,
    recentMovements,
    unacknowledgedCount,
  };
};

export const getLatestTransferForVisit = async (visitId, user) => {
  if (!isValidObjectId(visitId) || !user) return null;
  const scopeFilter = buildScopedFilter(user);
  const doc = await PatientTransferEvent.findOne({
    ...scopeFilter,
    visitId,
  })
    .sort({ isNewArrival: -1, transferredAt: -1 })
    .populate('patientId', 'patientCode fullName sex ageYears phone')
    .populate('visitId', 'visitNumber tokenNumber status priority createdAt')
    .populate('fromUserId', 'username displayName')
    .populate('toUserId', 'username displayName')
    .lean();
  if (!doc) return null;
  const [enriched] = await enrichTransfersWithPaymentContext([doc]);
  return enriched || doc;
};

export const acknowledgeTransfer = async (transferId, actor) => {
  const doc = await PatientTransferEvent.findById(transferId);
  if (!doc) {
    throw new ApiError(404, 'TRANSFER_NOT_FOUND', 'Transfer event not found.');
  }

  const isAdmin = [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(actor.role);
  const matchesRole = doc.toRole === actor.role;
  const matchesUser =
    !doc.toUserId || String(doc.toUserId) === String(actor._id);

  if (!isAdmin && (!matchesRole || !matchesUser)) {
    throw new ApiError(403, 'FORBIDDEN', 'Not authorized to acknowledge this arrival.');
  }

  if (doc.isNewArrival) {
    doc.isNewArrival = false;
    doc.acknowledgedAt = new Date();
    doc.acknowledgedBy = actor._id;
    await doc.save();
  }

  const populated = await PatientTransferEvent.findById(doc._id)
    .populate('patientId', 'patientCode fullName sex ageYears phone')
    .populate('visitId', 'visitNumber tokenNumber status priority createdAt')
    .populate('fromUserId', 'username displayName')
    .populate('toUserId', 'username displayName')
    .lean();

  emitTransferSocket('transfer:acknowledged', populated || doc.toObject());
  return populated || doc.toObject();
};

export const acknowledgeTransfersByVisit = async (visitId, actor) => {
  if (!visitId || !actor) return 0;
  const scopeFilter = buildScopedFilter(actor);
  const res = await PatientTransferEvent.updateMany(
    { ...scopeFilter, visitId, isNewArrival: true },
    {
      $set: {
        isNewArrival: false,
        acknowledgedAt: new Date(),
        acknowledgedBy: actor._id,
      },
    }
  );
  if (res.modifiedCount > 0) {
    emitTransferSocket('transfer:acknowledged', {
      visitId: String(visitId),
      toRole: actor.role,
      toUserId: actor._id,
      toDepartment: actor.role === ROLES.LABORATORY ? 'LABORATORY' : 'OPD',
    });
  }
  return res.modifiedCount || 0;
};
