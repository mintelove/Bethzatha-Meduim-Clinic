import PatientVisit from '../models/PatientVisit.js';
import {
  EXPIRABLE_DAILY_VISIT_STATUSES,
  QUEUE_STATUSES,
  VISIT_STATUSES,
} from '../config/constants.js';
import { DEFAULT_CLINIC_TIMEZONE, getLocalYmd } from '../utils/dateFilter.js';
import { getIO } from '../config/socket.js';

const EXPIRATION_COOLDOWN_MS = 15000;
let lastSweepAt = 0;
let lastSweepDay = '';
let inflightSweep = null;

export const getClinicTodayBucket = (
  date = new Date(),
  timeZone = DEFAULT_CLINIC_TIMEZONE
) => getLocalYmd(date, timeZone);

/**
 * Computes the effective daily queue lifecycle status (ACTIVE | COMPLETED | EXPIRED)
 * without mutating clinical records.
 */
export const computeVisitQueueStatus = (
  visit,
  todayBucket = getClinicTodayBucket()
) => {
  if (!visit) return QUEUE_STATUSES.EXPIRED;
  if (visit.status === VISIT_STATUSES.EXPIRED) return QUEUE_STATUSES.EXPIRED;
  if (
    [VISIT_STATUSES.ADMITTED, VISIT_STATUSES.ADMISSION_PAYMENT_PENDING].includes(
      visit.status
    )
  ) {
    return QUEUE_STATUSES.ACTIVE;
  }
  if (
    [
      VISIT_STATUSES.COMPLETED,
      VISIT_STATUSES.CANCELLED,
      VISIT_STATUSES.PHARMACY_PAYMENT_PENDING,
      VISIT_STATUSES.PHARMACY_PAYMENT_CONFIRMED,
      VISIT_STATUSES.DISPENSING,
    ].includes(visit.status)
  ) {
    return QUEUE_STATUSES.COMPLETED;
  }
  const bucket = visit.visitDateBucket || getClinicTodayBucket(new Date(visit.createdAt));
  if (bucket < todayBucket) {
    return QUEUE_STATUSES.EXPIRED;
  }
  if (EXPIRABLE_DAILY_VISIT_STATUSES.includes(visit.status) && bucket === todayBucket) {
    return QUEUE_STATUSES.ACTIVE;
  }
  if (visit.status === VISIT_STATUSES.AWAITING_REGISTRATION_PAYMENT && bucket < todayBucket) {
    return QUEUE_STATUSES.EXPIRED;
  }
  return visit.queueStatus || QUEUE_STATUSES.ACTIVE;
};

/**
 * Expires all previous-day (visitDateBucket < today in Africa/Addis_Ababa) unfinished
 * OPD queue entries in MongoDB. Never deletes or modifies Patient, Consultation,
 * LaboratoryRequest, LaboratoryResult, UltrasoundReport, Prescription, Invoice,
 * Payment, or Receipt records.
 */
export const expirePreviousDayOpdQueueEntries = async ({
  timeZone = DEFAULT_CLINIC_TIMEZONE,
  force = false,
  emitSocket = true,
  now = new Date(),
} = {}) => {
  const todayBucket = getClinicTodayBucket(now, timeZone);
  const nowMs = now.getTime();

  if (
    !force &&
    lastSweepDay === todayBucket &&
    nowMs - lastSweepAt < EXPIRATION_COOLDOWN_MS
  ) {
    return { expiredCount: 0, completedSynced: 0, todayBucket, skipped: true };
  }

  if (inflightSweep && !force) {
    return inflightSweep;
  }

  const run = async () => {
    const staleVisits = await PatientVisit.find({
      visitDateBucket: { $lt: todayBucket },
      status: { $in: EXPIRABLE_DAILY_VISIT_STATUSES },
    })
      .select('_id registeredBy visitDateBucket status')
      .lean();

    let expiredCount = 0;
    if (staleVisits.length > 0) {
      const ops = staleVisits.map((v) => ({
        updateOne: {
          filter: {
            _id: v._id,
            status: { $in: EXPIRABLE_DAILY_VISIT_STATUSES },
          },
          update: {
            $set: {
              status: VISIT_STATUSES.EXPIRED,
              queueStatus: QUEUE_STATUSES.EXPIRED,
              expiredAt: now,
              expirationReason: `Daily OPD queue entry expired after clinic day ${v.visitDateBucket} (${timeZone})`,
            },
            $push: {
              statusHistory: {
                status: VISIT_STATUSES.EXPIRED,
                changedBy: v.registeredBy,
                changedAt: now,
                note: `Auto-expired at end of clinic day ${v.visitDateBucket} (${timeZone}). Previous status: ${v.status}`,
              },
            },
          },
        },
      }));
      const bulkRes = await PatientVisit.bulkWrite(ops, { ordered: false });
      expiredCount = Number(bulkRes?.modifiedCount || 0);
    }

    // Keep queueStatus consistent on completed/dispensing/cancelled historical visits
    const completedSyncRes = await PatientVisit.updateMany(
      {
        status: {
          $in: [
            VISIT_STATUSES.COMPLETED,
            VISIT_STATUSES.CANCELLED,
            VISIT_STATUSES.PHARMACY_PAYMENT_PENDING,
            VISIT_STATUSES.PHARMACY_PAYMENT_CONFIRMED,
            VISIT_STATUSES.DISPENSING,
          ],
        },
        queueStatus: { $ne: QUEUE_STATUSES.COMPLETED },
      },
      { $set: { queueStatus: QUEUE_STATUSES.COMPLETED } }
    );
    const completedSynced = Number(completedSyncRes?.modifiedCount || 0);

    lastSweepAt = Date.now();
    lastSweepDay = todayBucket;

    if (expiredCount > 0 && emitSocket) {
      const io = getIO();
      if (io) {
        io.emit('queue:updated', {
          action: 'DAILY_QUEUE_EXPIRED',
          expiredCount,
          todayBucket,
        });
      }
    }

    return { expiredCount, completedSynced, todayBucket, skipped: false };
  };

  inflightSweep = run().finally(() => {
    inflightSweep = null;
  });
  return inflightSweep;
};

export const resetQueueExpirationCooldown = () => {
  lastSweepAt = 0;
  lastSweepDay = '';
};
