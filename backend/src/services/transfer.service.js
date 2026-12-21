import PatientTransferEvent from '../models/PatientTransferEvent.js';
import { ROLES } from '../config/constants.js';
import { getIO } from '../config/socket.js';
import { ApiError } from '../utils/ApiError.js';

const buildScopedFilter = (user, department = 'ALL') => {
  if (!user) return { _id: null };
  if (user.role === ROLES.SYSTEM_ADMIN) {
    return department && department !== 'ALL' ? { toDepartment: department } : {};
  }
  if (user.role === ROLES.OPD_DOCTOR) {
    return {
      toRole: ROLES.OPD_DOCTOR,
      $or: [{ toUserId: user._id }, { toUserId: null }],
    };
  }
  return { toRole: user.role };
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

  emitTransferSocket('transfer:arrived', populated || created.toObject());
  return populated || created.toObject();
};

export const listIncomingTransfers = async ({
  user,
  department = 'ALL',
  limit = 25,
}) => {
  const baseFilter = buildScopedFilter(user, department);
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 60);

  const [newArrivals, recentMovements, unacknowledgedCount] = await Promise.all([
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

  return {
    newArrivals,
    recentMovements,
    unacknowledgedCount,
  };
};

export const acknowledgeTransfer = async (transferId, actor) => {
  const doc = await PatientTransferEvent.findById(transferId);
  if (!doc) {
    throw new ApiError(404, 'TRANSFER_NOT_FOUND', 'Transfer event not found.');
  }

  const isAdmin = actor.role === ROLES.SYSTEM_ADMIN;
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
