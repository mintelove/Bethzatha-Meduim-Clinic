import Notification from '../models/Notification.js';
import { getIO } from '../config/socket.js';

/**
 * Emits a notification record strictly to targeted role or specific user room,
 * preventing duplicate spam within the configurable cooldown window.
 */
export const dispatchNotification = async (
  {
    recipientUserId = null,
    recipientRole = null,
    type = 'SYSTEM',
    titleEn,
    titleAm = '',
    messageEn,
    messageAm = '',
    severity = 'INFO',
    entityType = '',
    entityId = '',
    relatedPatientId = null,
    relatedVisitId = null,
    targetRoute = '',
    sourceDepartment = '',
    metadata = {},
    dedupeKey = null,
    dedupeWindowMs = 6 * 60 * 60 * 1000,
  },
  session = null
) => {
  if (!recipientUserId && !recipientRole) return null;

  if (dedupeKey) {
    const since = new Date(Date.now() - dedupeWindowMs);
    const dupQuery = Notification.findOne({
      dedupeKey,
      createdAt: { $gte: since },
    });
    if (session) dupQuery.session(session);
    const existing = await dupQuery.lean();
    if (existing) return existing;
  }

  const [doc] = await Notification.create(
    [
      {
        recipientUserId,
        recipientRole,
        type,
        titleEn,
        titleAm,
        messageEn,
        messageAm,
        severity,
        entityType,
        entityId: String(entityId || ''),
        relatedPatientId,
        relatedVisitId,
        targetRoute,
        sourceDepartment,
        metadata,
        dedupeKey,
      },
    ],
    session ? { session } : {}
  );

  const payload = doc.toObject();
  const io = getIO();
  if (io) {
    if (recipientUserId) {
      io.to(`user:${recipientUserId.toString()}`).emit('notification:new', { notification: payload });
    } else if (recipientRole) {
      io.to(`role:${recipientRole}`).emit('notification:new', { notification: payload });
    }
  }

  return payload;
};

export const dispatchQueueUpdate = (payload) => {
  const io = getIO();
  if (io) {
    io.emit('queue:updated', payload);
  }
};
