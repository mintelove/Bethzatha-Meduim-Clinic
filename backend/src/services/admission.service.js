import mongoose from 'mongoose';
import ClinicRoom from '../models/ClinicRoom.js';
import ClinicBed from '../models/ClinicBed.js';
import Admission from '../models/Admission.js';
import Patient from '../models/Patient.js';
import PatientVisit from '../models/PatientVisit.js';
import Consultation from '../models/Consultation.js';
import Invoice from '../models/Invoice.js';
import InvoiceItem from '../models/InvoiceItem.js';
import Payment from '../models/Payment.js';
import Prescription from '../models/Prescription.js';
import { getOrCreateGlobalSettings } from '../models/Setting.js';
import { getNextSequence } from '../models/Counter.js';
import {
  ADMISSION_PAYMENT_STATUSES,
  ADMISSION_STATUSES,
  BED_STATUSES,
  ROLES,
  VISIT_STATUSES,
  isAdminRole,
} from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { recordAuditLog } from './audit.service.js';
import { dispatchNotification } from './notification.service.js';
import { recordPatientTransfer } from './transfer.service.js';
import { getIO } from '../config/socket.js';
import { seedDefaultClinicRoomsAndBeds } from '../seeds/clinicBedsSeed.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const roundMoney = (val) => Math.round((Number(val) + Number.EPSILON) * 100) / 100;

const formatCompactDate = (date = new Date()) => {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
};

const getDateBucket = (date = new Date()) => {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const PRESET_DAYS = {
  '1_DAY': 1,
  '2_DAYS': 2,
  '3_DAYS': 3,
  '4_DAYS': 4,
  '5_DAYS': 5,
};

/**
 * Exact Admission Status Transition Matrix:
 *   ADMITTED        -> PAYMENT_PENDING | PAID | DISCHARGED (paid or Admin override) | CANCELLED
 *   PAYMENT_PENDING -> PAID | DISCHARGED (Admin override only) | CANCELLED (if 0 paid)
 *   PAID            -> PAYMENT_PENDING (after extension creating balance) | DISCHARGED
 *   DISCHARGED      -> (terminal)
 *   CANCELLED       -> (terminal)
 */
export const ALLOWED_ADMISSION_TRANSITIONS = Object.freeze({
  [ADMISSION_STATUSES.ADMITTED]: [
    ADMISSION_STATUSES.ADMITTED,
    ADMISSION_STATUSES.PAYMENT_PENDING,
    ADMISSION_STATUSES.PAID,
    ADMISSION_STATUSES.DISCHARGED,
    ADMISSION_STATUSES.CANCELLED,
  ],
  [ADMISSION_STATUSES.PAYMENT_PENDING]: [
    ADMISSION_STATUSES.PAYMENT_PENDING,
    ADMISSION_STATUSES.PAID,
    ADMISSION_STATUSES.DISCHARGED,
    ADMISSION_STATUSES.CANCELLED,
  ],
  [ADMISSION_STATUSES.PAID]: [
    ADMISSION_STATUSES.PAYMENT_PENDING,
    ADMISSION_STATUSES.PAID,
    ADMISSION_STATUSES.DISCHARGED,
  ],
  [ADMISSION_STATUSES.DISCHARGED]: [],
  [ADMISSION_STATUSES.CANCELLED]: [],
});

export const assertAdmissionTransition = (fromStatus, toStatus) => {
  const allowed = ALLOWED_ADMISSION_TRANSITIONS[fromStatus] || [];
  if (!allowed.includes(toStatus)) {
    throw new ApiError(
      409,
      'INVALID_ADMISSION_TRANSITION',
      `Cannot transition admission status from ${fromStatus} to ${toStatus}.`
    );
  }
};

/**
 * Authoritative backend 24-hour billable day calculator with configurable late-discharge grace window.
 * - Minimum 1 billable day.
 * - Exact 24h multiples count as exact whole days (24h = 1 day, 48h = 2 days, 72h = 3 days).
 * - Any additional partial day exceeding graceMinutes rounds up to the next full billable day.
 */
export const calculateBillableDays = ({
  admittedAt,
  targetEndAt,
  graceMinutes = 60,
}) => {
  const startMs = new Date(admittedAt).getTime();
  const endMs = new Date(targetEndAt).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    throw new ApiError(400, 'INVALID_ADMISSION_DATES', 'Valid admission start and end dates are required.');
  }
  if (endMs <= startMs) {
    throw new ApiError(
      400,
      'INVALID_ADMISSION_DATES',
      'Expected discharge date/time must be after admission start date/time.'
    );
  }

  const elapsedMs = endMs - startMs;
  if (elapsedMs <= DAY_MS) {
    return 1;
  }

  const fullDays = Math.floor(elapsedMs / DAY_MS);
  const remainderMs = elapsedMs % DAY_MS;
  const graceMs = Math.max(0, Number(graceMinutes ?? 60)) * 60 * 1000;

  if (remainderMs > graceMs) {
    return fullDays + 1;
  }
  return Math.max(1, fullDays);
};

/**
 * Evaluates late-discharge billing: if actual/billing time exceeds expectedDischargeAt beyond
 * the configured grace period, calculates the additional billable late days transparently.
 */
export const computeEffectiveStayBilling = ({
  admittedAt,
  expectedDischargeAt,
  actualEndAt = null,
  dailyRate,
  graceMinutes = 60,
  amountPaid = 0,
}) => {
  const scheduledDays = calculateBillableDays({
    admittedAt,
    targetEndAt: expectedDischargeAt,
    graceMinutes,
  });

  let effectiveDays = scheduledDays;
  let lateDischargeDays = 0;

  if (actualEndAt) {
    const actualMs = new Date(actualEndAt).getTime();
    const expectedMs = new Date(expectedDischargeAt).getTime();
    const graceMs = Math.max(0, Number(graceMinutes ?? 60)) * 60 * 1000;

    if (Number.isFinite(actualMs) && actualMs > expectedMs + graceMs) {
      const actualDays = calculateBillableDays({
        admittedAt,
        targetEndAt: actualEndAt,
        graceMinutes,
      });
      if (actualDays > scheduledDays) {
        effectiveDays = actualDays;
        lateDischargeDays = actualDays - scheduledDays;
      }
    }
  }

  const totalAdmissionFee = roundMoney(effectiveDays * Number(dailyRate || 0));
  const safePaid = roundMoney(Math.max(0, Number(amountPaid || 0)));
  const remainingBalance = roundMoney(Math.max(0, totalAdmissionFee - safePaid));

  let paymentStatus = ADMISSION_PAYMENT_STATUSES.PENDING;
  if (remainingBalance <= 0 && totalAdmissionFee >= 0) {
    paymentStatus = ADMISSION_PAYMENT_STATUSES.PAID;
  } else if (safePaid > 0 && remainingBalance > 0) {
    paymentStatus = ADMISSION_PAYMENT_STATUSES.PARTIALLY_PAID;
  }

  return {
    scheduledDays,
    billableDays: effectiveDays,
    lateDischargeDays,
    totalAdmissionFee,
    amountPaid: safePaid,
    remainingBalance,
    paymentStatus,
  };
};

const emitAdmissionSocket = (eventName, payload) => {
  const io = getIO();
  if (!io) return;
  io.emit(eventName, payload);
  io.emit('queue:updated', {
    action: eventName.toUpperCase(),
    admissionId: payload?.admissionId || '',
    visitId: payload?.visitId || '',
  });
};

const syncAdmissionInvoiceInSession = async ({
  admission,
  invoice,
  actor,
  note,
  session,
}) => {
  const total = roundMoney(admission.totalAdmissionFee);
  const paid = roundMoney(invoice.paidAmount || 0);
  const balance = roundMoney(Math.max(0, total - paid));

  invoice.subtotalAmount = total;
  invoice.totalAmount = total;
  invoice.balanceAmount = balance;
  if (balance <= 0) {
    invoice.status = 'PAID';
    invoice.paidAt = invoice.paidAt || new Date();
  } else if (paid > 0) {
    invoice.status = 'PARTIALLY_PAID';
  } else {
    invoice.status = 'UNPAID';
  }
  if (note) {
    invoice.notes = note.slice(0, 300);
  }
  await invoice.save({ session });

  const itemDesc = `Clinic Bed Admission — Room ${admission.roomNumberSnapshot}, Bed ${admission.bedNumberSnapshot} (${admission.billableDays} day${admission.billableDays > 1 ? 's' : ''}${admission.lateDischargeDays > 0 ? `, incl. ${admission.lateDischargeDays} late day${admission.lateDischargeDays > 1 ? 's' : ''}` : ''})`;

  const existingItem = await InvoiceItem.findOne({
    invoiceId: invoice._id,
    itemType: 'BED_ADMISSION',
  }).session(session);

  if (existingItem) {
    existingItem.quantity = admission.billableDays;
    existingItem.unitPrice = admission.dailyRateSnapshot;
    existingItem.lineTotal = total;
    existingItem.descriptionEn = itemDesc;
    await existingItem.save({ session });
  } else {
    await InvoiceItem.create(
      [
        {
          invoiceId: invoice._id,
          itemType: 'BED_ADMISSION',
          referenceModel: 'Admission',
          referenceId: admission._id,
          descriptionEn: itemDesc,
          descriptionAm: `የክሊኒክ አልጋ ቆይታ ክፍያ (${admission.billableDays} ቀን)`,
          quantity: admission.billableDays,
          unitPrice: admission.dailyRateSnapshot,
          lineTotal: total,
        },
      ],
      { session }
    );
  }

  admission.amountPaid = paid;
  admission.remainingBalance = balance;
  admission.paymentStatus =
    balance <= 0
      ? ADMISSION_PAYMENT_STATUSES.PAID
      : paid > 0
      ? ADMISSION_PAYMENT_STATUSES.PARTIALLY_PAID
      : ADMISSION_PAYMENT_STATUSES.PENDING;

  return { invoice, actor };
};

/**
 * Authoritative 3-tier pricing resolution:
 * 1. Bed-specific dailyPrice (highest priority)
 * 2. Room-specific dailyPrice
 * 3. Global default bedAdmissionDailyFee (fallback, default 400 ETB)
 */
export const resolveEffectiveBedPrice = ({ bed = null, room = null, globalDefaultPrice = 400 } = {}) => {
  if (bed && bed.dailyPrice !== null && bed.dailyPrice !== undefined && Number.isFinite(Number(bed.dailyPrice))) {
    return {
      effectivePrice: roundMoney(Number(bed.dailyPrice)),
      priceSource: 'BED',
    };
  }
  if (room && room.dailyPrice !== null && room.dailyPrice !== undefined && Number.isFinite(Number(room.dailyPrice))) {
    return {
      effectivePrice: roundMoney(Number(room.dailyPrice)),
      priceSource: 'ROOM',
    };
  }
  return {
    effectivePrice: roundMoney(Number(globalDefaultPrice ?? 400)),
    priceSource: 'GLOBAL',
  };
};

const syncRoomOccupancyStatus = async (roomId, session = null) => {
  if (!roomId) return;
  const roomQuery = ClinicRoom.findById(roomId);
  if (session) roomQuery.session(session);
  const room = await roomQuery;
  if (!room || !room.isActive || room.roomStatus === 'INACTIVE' || room.roomStatus === 'MAINTENANCE') {
    return;
  }
  const bedsQuery = ClinicBed.find({ roomId: room._id, isActive: true });
  if (session) bedsQuery.session(session);
  const activeBeds = await bedsQuery.lean();
  if (activeBeds.length === 0) return;

  const allOccupied = activeBeds.every((b) => b.status === BED_STATUSES.OCCUPIED);
  const nextStatus = allOccupied ? 'OCCUPIED' : 'AVAILABLE';
  if (room.roomStatus !== nextStatus) {
    room.roomStatus = nextStatus;
    await room.save(session ? { session } : {});
  }
};

export const getAdmissionPricingSettings = async () => {
  const settings = await getOrCreateGlobalSettings();
  return {
    dailyBedPrice: Number(settings.bedAdmissionDailyFee ?? 400),
    lateGraceMinutes: Number(settings.bedAdmissionLateGraceMinutes ?? 60),
    currency: settings.currency || 'ETB',
    updatedAt: settings.bedAdmissionFeeUpdatedAt || settings.updatedAt || null,
  };
};

export const updateAdmissionPricingSettings = async (payload, actor, reqMeta = {}) => {
  const settings = await getOrCreateGlobalSettings();
  const previousPrice = Number(settings.bedAdmissionDailyFee ?? 400);
  const previousGrace = Number(settings.bedAdmissionLateGraceMinutes ?? 60);

  settings.bedAdmissionDailyFee = roundMoney(Number(payload.dailyBedPrice));
  if (payload.lateGraceMinutes !== undefined) {
    settings.bedAdmissionLateGraceMinutes = Number(payload.lateGraceMinutes);
  }
  settings.bedAdmissionFeeUpdatedAt = new Date();
  settings.bedAdmissionFeeUpdatedBy = actor._id;
  settings.updatedBy = actor._id;
  await settings.save();

  await recordAuditLog({
    actor,
    action: 'BED_ADMISSION_PRICING_UPDATED',
    entityType: 'Setting',
    entityId: settings._id,
    metadata: {
      previousDailyBedPrice: previousPrice,
      newDailyBedPrice: settings.bedAdmissionDailyFee,
      previousGraceMinutes: previousGrace,
      newGraceMinutes: settings.bedAdmissionLateGraceMinutes,
      currency: settings.currency || 'ETB',
    },
    reqMeta,
  });

  emitAdmissionSocket('admission:bed_updated', {
    action: 'PRICING_UPDATED',
    dailyBedPrice: settings.bedAdmissionDailyFee,
  });

  return getAdmissionPricingSettings();
};

/**
 * Single source of truth for Pending Bed Admission Payments.
 * Includes ALL non-cancelled admissions with an outstanding balance > 0,
 * regardless of whether admissionStatus is ADMITTED, PAYMENT_PENDING, or DISCHARGED (Admin override).
 */
export const buildPendingPaymentAdmissionFilter = () => ({
  admissionStatus: { $ne: ADMISSION_STATUSES.CANCELLED },
  remainingBalance: { $gt: 0 },
  paymentStatus: { $ne: ADMISSION_PAYMENT_STATUSES.PAID },
});

export const getAdmissionOverview = async () => {
  await seedDefaultClinicRoomsAndBeds();
  const [rooms, beds, activeAdmissions, pendingAdmissions, pricing] = await Promise.all([
    ClinicRoom.find({}).select('isActive roomStatus').lean(),
    ClinicBed.find({ isActive: true }).select('status roomId').lean(),
    Admission.countDocuments({
      admissionStatus: {
        $in: [
          ADMISSION_STATUSES.ADMITTED,
          ADMISSION_STATUSES.PAYMENT_PENDING,
          ADMISSION_STATUSES.PAID,
        ],
      },
    }),
    Admission.find(buildPendingPaymentAdmissionFilter())
      .select('remainingBalance')
      .lean(),
    getAdmissionPricingSettings(),
  ]);

  const inactiveRoomIds = new Set(
    rooms.filter((r) => !r.isActive || r.roomStatus === 'INACTIVE').map((r) => String(r._id))
  );
  const maintenanceRoomIds = new Set(
    rooms.filter((r) => r.isActive && r.roomStatus === 'MAINTENANCE').map((r) => String(r._id))
  );

  let totalBeds = 0;
  let availableBeds = 0;
  let occupiedBeds = 0;
  let reservedBeds = 0;
  let maintenanceBeds = 0;

  for (const bed of beds) {
    const rid = String(bed.roomId);
    if (inactiveRoomIds.has(rid)) continue;
    totalBeds += 1;
    if (bed.status === BED_STATUSES.OCCUPIED) {
      occupiedBeds += 1;
    } else if (bed.status === BED_STATUSES.MAINTENANCE || maintenanceRoomIds.has(rid)) {
      maintenanceBeds += 1;
    } else if (bed.status === BED_STATUSES.RESERVED) {
      reservedBeds += 1;
    } else {
      availableBeds += 1;
    }
  }

  const pendingAdmissionBalance = roundMoney(
    pendingAdmissions.reduce((sum, a) => sum + Number(a.remainingBalance || 0), 0)
  );

  return {
    totalRooms: rooms.length,
    activeRooms: rooms.filter((r) => r.isActive && r.roomStatus !== 'INACTIVE').length,
    totalBeds,
    availableBeds,
    occupiedBeds,
    reservedBeds,
    maintenanceBeds,
    activeAdmissions,
    pendingAdmissionPayments: pendingAdmissions.length,
    pendingAdmissionBalance,
    defaultDailyPrice: pricing.dailyBedPrice,
    lateGraceMinutes: pricing.lateGraceMinutes,
    currency: pricing.currency,
  };
};

export const listRoomsAndBeds = async ({ includeInactive = false } = {}) => {
  await seedDefaultClinicRoomsAndBeds();
  const roomFilter = includeInactive ? {} : { isActive: true, roomStatus: { $ne: 'INACTIVE' } };
  const bedFilter = includeInactive ? {} : { isActive: true };

  const [rooms, beds, pricing] = await Promise.all([
    ClinicRoom.find(roomFilter).sort({ roomNumber: 1 }).lean(),
    ClinicBed.find(bedFilter)
      .populate({
        path: 'currentAdmissionId',
        select:
          'admissionNumber patientId visitId admittedAt expectedDischargeAt admissionStatus paymentStatus remainingBalance dailyRateSnapshot',
        populate: { path: 'patientId', select: 'patientCode fullName sex ageYears' },
      })
      .sort({ code: 1 })
      .lean(),
    getAdmissionPricingSettings(),
  ]);

  const roomById = new Map(rooms.map((r) => [String(r._id), r]));
  const bedsByRoom = new Map();
  const counts = {
    totalRooms: rooms.length,
    activeRooms: rooms.filter((r) => r.isActive && r.roomStatus !== 'INACTIVE').length,
    totalBeds: 0,
    availableBeds: 0,
    occupiedBeds: 0,
    reservedBeds: 0,
    maintenanceBeds: 0,
  };

  for (const bed of beds) {
    const rid = String(bed.roomId);
    const parentRoom = roomById.get(rid);
    if (!parentRoom) continue;

    const { effectivePrice, priceSource } = resolveEffectiveBedPrice({
      bed,
      room: parentRoom,
      globalDefaultPrice: pricing.dailyBedPrice,
    });
    const isRoomBlocked =
      !parentRoom.isActive ||
      parentRoom.roomStatus === 'INACTIVE' ||
      parentRoom.roomStatus === 'MAINTENANCE';

    const enrichedBed = {
      ...bed,
      effectiveDailyPrice: effectivePrice,
      priceSource,
      roomStatus: parentRoom.roomStatus || (parentRoom.isActive ? 'AVAILABLE' : 'INACTIVE'),
      isAssignable:
        Boolean(bed.isActive) &&
        !isRoomBlocked &&
        !bed.currentAdmissionId &&
        (bed.status === BED_STATUSES.AVAILABLE || bed.status === BED_STATUSES.RESERVED),
    };

    if (!bedsByRoom.has(rid)) bedsByRoom.set(rid, []);
    bedsByRoom.get(rid).push(enrichedBed);

    if (bed.isActive && parentRoom.isActive && parentRoom.roomStatus !== 'INACTIVE') {
      counts.totalBeds += 1;
      if (bed.status === BED_STATUSES.OCCUPIED) counts.occupiedBeds += 1;
      else if (bed.status === BED_STATUSES.MAINTENANCE || parentRoom.roomStatus === 'MAINTENANCE') {
        counts.maintenanceBeds += 1;
      } else if (bed.status === BED_STATUSES.RESERVED) counts.reservedBeds += 1;
      else counts.availableBeds += 1;
    }
  }

  return {
    rooms: rooms.map((r) => {
      const roomBeds = bedsByRoom.get(String(r._id)) || [];
      const { effectivePrice, priceSource } = resolveEffectiveBedPrice({
        room: r,
        globalDefaultPrice: pricing.dailyBedPrice,
      });
      const activeRoomBeds = roomBeds.filter((b) => b.isActive);
      return {
        ...r,
        roomStatus: r.roomStatus || (r.isActive ? 'AVAILABLE' : 'INACTIVE'),
        effectiveRoomPrice: effectivePrice,
        priceSource,
        totalBedsCount: activeRoomBeds.length,
        availableBedsCount: activeRoomBeds.filter((b) => b.isAssignable).length,
        occupiedBedsCount: activeRoomBeds.filter((b) => b.status === BED_STATUSES.OCCUPIED).length,
        maintenanceBedsCount: activeRoomBeds.filter(
          (b) => b.status === BED_STATUSES.MAINTENANCE || r.roomStatus === 'MAINTENANCE'
        ).length,
        beds: roomBeds,
      };
    }),
    summary: counts,
    pricing,
  };
};

export const createClinicRoom = async (payload, actor, reqMeta = {}) => {
  const roomNumber = payload.roomNumber.trim().toUpperCase();
  const existing = await ClinicRoom.findOne({ roomNumber }).lean();
  if (existing) {
    throw new ApiError(409, 'DUPLICATE_ROOM', `Room ${roomNumber} already exists.`);
  }

  const roomStatus = payload.roomStatus || 'AVAILABLE';
  const isActive = roomStatus !== 'INACTIVE';

  const room = await ClinicRoom.create({
    roomNumber,
    name: payload.name.trim(),
    wardType: payload.wardType || 'GENERAL',
    floor: payload.floor || 'Ground Floor',
    dailyPrice: payload.dailyPrice !== undefined && payload.dailyPrice !== null ? roundMoney(payload.dailyPrice) : null,
    roomStatus,
    isActive,
    description: payload.description || '',
    createdBy: actor._id,
    updatedBy: actor._id,
  });

  const createdBeds = [];
  const count = Number(payload.initialBedsCount || 0);
  for (let i = 1; i <= count; i += 1) {
    const bedNumber = count >= 10 ? `B${String(i).padStart(2, '0')}` : `B${i}`;
    const bed = await ClinicBed.create({
      roomId: room._id,
      bedNumber,
      code: `${roomNumber}-${bedNumber}`,
      status: roomStatus === 'MAINTENANCE' ? BED_STATUSES.MAINTENANCE : BED_STATUSES.AVAILABLE,
      dailyPrice: null,
      updatedBy: actor._id,
    });
    createdBeds.push(bed.toObject());
  }

  await recordAuditLog({
    actor,
    action: 'CLINIC_ROOM_CREATED',
    entityType: 'ClinicRoom',
    entityId: room._id,
    metadata: {
      roomNumber,
      name: room.name,
      wardType: room.wardType,
      dailyPrice: room.dailyPrice,
      roomStatus,
      initialBedsCount: count,
    },
    reqMeta,
  });

  emitAdmissionSocket('admission:bed_updated', {
    action: 'ROOM_CREATED',
    roomId: String(room._id),
  });

  return { room: room.toObject(), beds: createdBeds };
};

export const updateClinicRoom = async (roomId, payload, actor, reqMeta = {}) => {
  const room = await ClinicRoom.findById(roomId);
  if (!room) {
    throw new ApiError(404, 'ROOM_NOT_FOUND', 'Clinic room not found.');
  }

  const occupiedBed = await ClinicBed.findOne({
    roomId: room._id,
    $or: [{ status: BED_STATUSES.OCCUPIED }, { currentAdmissionId: { $ne: null } }],
  }).lean();

  if (
    occupiedBed &&
    (payload.roomStatus === 'INACTIVE' ||
      payload.roomStatus === 'MAINTENANCE' ||
      payload.isActive === false)
  ) {
    throw new ApiError(
      409,
      'ROOM_HAS_ACTIVE_ADMISSION',
      `Room ${room.roomNumber} has an occupied bed (${occupiedBed.code}). Discharge the patient before marking the room as ${payload.roomStatus || 'INACTIVE'}.`
    );
  }

  const previousSnapshot = {
    roomNumber: room.roomNumber,
    name: room.name,
    wardType: room.wardType,
    dailyPrice: room.dailyPrice,
    roomStatus: room.roomStatus,
    isActive: room.isActive,
  };

  if (payload.roomNumber !== undefined) {
    const nextNum = payload.roomNumber.trim().toUpperCase();
    if (nextNum !== room.roomNumber) {
      const dup = await ClinicRoom.findOne({ roomNumber: nextNum, _id: { $ne: room._id } }).lean();
      if (dup) {
        throw new ApiError(409, 'DUPLICATE_ROOM', `Room ${nextNum} already exists.`);
      }
      room.roomNumber = nextNum;
      // Sync bed codes cleanly
      const roomBeds = await ClinicBed.find({ roomId: room._id });
      for (const b of roomBeds) {
        b.code = `${nextNum}-${b.bedNumber}`;
        await b.save();
      }
    }
  }

  if (payload.name !== undefined) room.name = payload.name.trim();
  if (payload.wardType !== undefined) room.wardType = payload.wardType;
  if (payload.floor !== undefined) room.floor = payload.floor.trim();
  if (payload.description !== undefined) room.description = payload.description.trim();
  if (payload.dailyPrice !== undefined) {
    room.dailyPrice = payload.dailyPrice === null ? null : roundMoney(payload.dailyPrice);
  }
  if (payload.roomStatus !== undefined) {
    room.roomStatus = payload.roomStatus;
    room.isActive = payload.roomStatus !== 'INACTIVE';
  }
  if (payload.isActive !== undefined) {
    room.isActive = Boolean(payload.isActive);
    if (!room.isActive) room.roomStatus = 'INACTIVE';
    else if (room.roomStatus === 'INACTIVE') room.roomStatus = 'AVAILABLE';
  }
  room.updatedBy = actor._id;
  await room.save();

  const addedBeds = [];
  const addCount = Number(payload.addBedsCount || 0);
  if (addCount > 0) {
    const existingBeds = await ClinicBed.find({ roomId: room._id }).select('bedNumber').lean();
    const existingNumbers = new Set(existingBeds.map((b) => b.bedNumber.toUpperCase()));
    let nextIdx = existingBeds.length + 1;
    for (let i = 0; i < addCount; i += 1) {
      let candidate = `B${nextIdx}`;
      while (existingNumbers.has(candidate)) {
        nextIdx += 1;
        candidate = `B${nextIdx}`;
      }
      existingNumbers.add(candidate);
      nextIdx += 1;
      const bed = await ClinicBed.create({
        roomId: room._id,
        bedNumber: candidate,
        code: `${room.roomNumber}-${candidate}`,
        status: room.roomStatus === 'MAINTENANCE' ? BED_STATUSES.MAINTENANCE : BED_STATUSES.AVAILABLE,
        dailyPrice: null,
        updatedBy: actor._id,
      });
      addedBeds.push(bed.toObject());
    }
  }

  await recordAuditLog({
    actor,
    action: 'CLINIC_ROOM_UPDATED',
    entityType: 'ClinicRoom',
    entityId: room._id,
    metadata: {
      previous: previousSnapshot,
      updated: {
        roomNumber: room.roomNumber,
        name: room.name,
        wardType: room.wardType,
        dailyPrice: room.dailyPrice,
        roomStatus: room.roomStatus,
        isActive: room.isActive,
      },
      addedBedsCount: addedBeds.length,
    },
    reqMeta,
  });

  emitAdmissionSocket('admission:bed_updated', {
    action: 'ROOM_UPDATED',
    roomId: String(room._id),
  });

  return { room: room.toObject(), addedBeds };
};

export const deleteClinicRoom = async (roomId, actor, reqMeta = {}) => {
  const room = await ClinicRoom.findById(roomId);
  if (!room) {
    throw new ApiError(404, 'ROOM_NOT_FOUND', 'Clinic room not found.');
  }

  const [hasAdmissionHistory, occupiedBed] = await Promise.all([
    Admission.exists({ roomId: room._id }),
    ClinicBed.findOne({
      roomId: room._id,
      $or: [{ status: BED_STATUSES.OCCUPIED }, { currentAdmissionId: { $ne: null } }],
    }).lean(),
  ]);

  if (occupiedBed || hasAdmissionHistory) {
    throw new ApiError(
      409,
      'UNSAFE_DELETE_USE_DEACTIVATE',
      `Room ${room.roomNumber} cannot be deleted because it has active or historical admission records. Disable (deactivate) the room instead to preserve clinical audit history.`
    );
  }

  const deletedBedsRes = await ClinicBed.deleteMany({ roomId: room._id });
  const deletedRoomNumber = room.roomNumber;
  await ClinicRoom.deleteOne({ _id: room._id });

  await recordAuditLog({
    actor,
    action: 'CLINIC_ROOM_DELETED',
    entityType: 'ClinicRoom',
    entityId: room._id,
    metadata: {
      roomNumber: deletedRoomNumber,
      deletedBedsCount: deletedBedsRes.deletedCount || 0,
    },
    reqMeta,
  });

  emitAdmissionSocket('admission:bed_updated', {
    action: 'ROOM_DELETED',
    roomId: String(room._id),
  });

  return { deletedRoomNumber, deletedBedsCount: deletedBedsRes.deletedCount || 0 };
};

export const createClinicBed = async (payload, actor, reqMeta = {}) => {
  const room = await ClinicRoom.findById(payload.roomId).lean();
  if (!room) {
    throw new ApiError(404, 'ROOM_NOT_FOUND', 'Clinic room not found.');
  }

  const bedNumber = payload.bedNumber.trim().toUpperCase();
  const code = `${room.roomNumber}-${bedNumber}`;
  const existing = await ClinicBed.findOne({
    $or: [{ roomId: room._id, bedNumber }, { code }],
  }).lean();
  if (existing) {
    throw new ApiError(409, 'DUPLICATE_BED', `Bed ${code} already exists.`);
  }

  const bed = await ClinicBed.create({
    roomId: room._id,
    bedNumber,
    code,
    status: payload.status || BED_STATUSES.AVAILABLE,
    dailyPrice: payload.dailyPrice !== undefined && payload.dailyPrice !== null ? roundMoney(payload.dailyPrice) : null,
    notes: payload.notes || '',
    updatedBy: actor._id,
  });

  await recordAuditLog({
    actor,
    action: 'CLINIC_BED_CREATED',
    entityType: 'ClinicBed',
    entityId: bed._id,
    metadata: { roomNumber: room.roomNumber, bedNumber, code, dailyPrice: bed.dailyPrice, status: bed.status },
    reqMeta,
  });

  emitAdmissionSocket('admission:bed_updated', {
    action: 'BED_CREATED',
    bedId: String(bed._id),
  });

  return bed.toObject();
};

export const updateClinicBed = async (bedId, payload, actor, reqMeta = {}) => {
  const bed = await ClinicBed.findById(bedId);
  if (!bed) {
    throw new ApiError(404, 'BED_NOT_FOUND', 'Clinic bed not found.');
  }

  const isOccupied = bed.status === BED_STATUSES.OCCUPIED || Boolean(bed.currentAdmissionId);
  if (isOccupied && (payload.status !== undefined || payload.isActive === false)) {
    throw new ApiError(
      409,
      'BED_OCCUPIED',
      `Bed ${bed.code} is currently occupied by an admitted patient. Confirm discharge before changing bed availability or disabling it.`
    );
  }

  const previous = {
    bedNumber: bed.bedNumber,
    code: bed.code,
    dailyPrice: bed.dailyPrice,
    status: bed.status,
    isActive: bed.isActive,
  };

  if (payload.bedNumber !== undefined) {
    const nextBedNum = payload.bedNumber.trim().toUpperCase();
    if (nextBedNum !== bed.bedNumber) {
      const room = await ClinicRoom.findById(bed.roomId).lean();
      const nextCode = `${room?.roomNumber || 'ROOM'}-${nextBedNum}`;
      const dup = await ClinicBed.findOne({
        _id: { $ne: bed._id },
        $or: [{ roomId: bed.roomId, bedNumber: nextBedNum }, { code: nextCode }],
      }).lean();
      if (dup) {
        throw new ApiError(409, 'DUPLICATE_BED', `Bed ${nextCode} already exists.`);
      }
      bed.bedNumber = nextBedNum;
      bed.code = nextCode;
    }
  }

  if (payload.dailyPrice !== undefined) {
    bed.dailyPrice = payload.dailyPrice === null ? null : roundMoney(payload.dailyPrice);
  }
  if (payload.status !== undefined && !isOccupied) {
    bed.status = payload.status;
  }
  if (payload.isActive !== undefined && !isOccupied) {
    bed.isActive = Boolean(payload.isActive);
  }
  if (payload.notes !== undefined) {
    bed.notes = payload.notes.trim();
  }
  bed.updatedBy = actor._id;
  await bed.save();

  await recordAuditLog({
    actor,
    action: 'CLINIC_BED_UPDATED',
    entityType: 'ClinicBed',
    entityId: bed._id,
    metadata: {
      previous,
      updated: {
        bedNumber: bed.bedNumber,
        code: bed.code,
        dailyPrice: bed.dailyPrice,
        status: bed.status,
        isActive: bed.isActive,
      },
    },
    reqMeta,
  });

  emitAdmissionSocket('admission:bed_updated', {
    action: 'BED_UPDATED',
    bedId: String(bed._id),
    status: bed.status,
  });

  return bed.toObject();
};

export const deleteClinicBed = async (bedId, actor, reqMeta = {}) => {
  const bed = await ClinicBed.findById(bedId);
  if (!bed) {
    throw new ApiError(404, 'BED_NOT_FOUND', 'Clinic bed not found.');
  }

  const hasHistory = await Admission.exists({ bedId: bed._id });
  if (bed.status === BED_STATUSES.OCCUPIED || bed.currentAdmissionId || hasHistory) {
    throw new ApiError(
      409,
      'UNSAFE_DELETE_USE_DEACTIVATE',
      `Bed ${bed.code} cannot be deleted because it is occupied or referenced by historical admissions. Mark it as inactive or under maintenance instead.`
    );
  }

  const deletedBedCode = bed.code;
  await ClinicBed.deleteOne({ _id: bed._id });

  await recordAuditLog({
    actor,
    action: 'CLINIC_BED_DELETED',
    entityType: 'ClinicBed',
    entityId: bed._id,
    metadata: { code: deletedBedCode },
    reqMeta,
  });

  emitAdmissionSocket('admission:bed_updated', {
    action: 'BED_DELETED',
    bedId: String(bed._id),
  });

  return { deletedBedCode };
};

export const updateClinicBedStatus = async (bedId, payload, actor, reqMeta = {}) => {
  const bed = await ClinicBed.findById(bedId);
  if (!bed || !bed.isActive) {
    throw new ApiError(404, 'BED_NOT_FOUND', 'Clinic bed not found.');
  }
  if (bed.status === BED_STATUSES.OCCUPIED || bed.currentAdmissionId) {
    throw new ApiError(
      409,
      'BED_OCCUPIED',
      `Bed ${bed.code} is currently occupied by an admitted patient. Confirm discharge before releasing this bed.`
    );
  }

  const previousStatus = bed.status;
  bed.status = payload.status;
  if (payload.notes !== undefined) bed.notes = payload.notes;
  bed.updatedBy = actor._id;
  await bed.save();

  await recordAuditLog({
    actor,
    action: 'CLINIC_BED_STATUS_UPDATED',
    entityType: 'ClinicBed',
    entityId: bed._id,
    metadata: { code: bed.code, previousStatus, newStatus: bed.status },
    reqMeta,
  });

  emitAdmissionSocket('admission:bed_updated', {
    bedId: String(bed._id),
    status: bed.status,
  });

  return bed.toObject();
};

export const admitPatient = async (payload, actor, reqMeta = {}) => {
  await seedDefaultClinicRoomsAndBeds();
  const visit = await PatientVisit.findById(payload.visitId);
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Patient visit not found.');
  }
  if (payload.patientId && String(payload.patientId) !== String(visit.patientId)) {
    throw new ApiError(400, 'PATIENT_VISIT_MISMATCH', 'Patient ID does not match the selected visit.');
  }

  const patient = await Patient.findById(visit.patientId).lean();
  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }

  // Prevent admitting a patient who already has an active admission
  const existingActive = await Admission.findOne({
    patientId: patient._id,
    admissionStatus: {
      $in: [
        ADMISSION_STATUSES.ADMITTED,
        ADMISSION_STATUSES.PAYMENT_PENDING,
        ADMISSION_STATUSES.PAID,
      ],
    },
  }).lean();
  if (existingActive) {
    throw new ApiError(
      409,
      'ALREADY_ADMITTED',
      `Patient ${patient.fullName} already has an active admission (${existingActive.admissionNumber} · Room ${existingActive.roomNumberSnapshot}, Bed ${existingActive.bedNumberSnapshot}). Extend or discharge the active admission instead.`
    );
  }

  const settings = await getOrCreateGlobalSettings();
  const globalDefaultPrice = roundMoney(Number(settings.bedAdmissionDailyFee ?? 400));
  const lateGraceMinutes = Number(settings.bedAdmissionLateGraceMinutes ?? 60);
  const currency = settings.currency || 'ETB';

  const admittedAt = payload.admittedAt ? new Date(payload.admittedAt) : new Date();
  if (Number.isNaN(admittedAt.getTime())) {
    throw new ApiError(400, 'INVALID_ADMITTED_AT', 'Invalid admission start date/time.');
  }

  const preset = payload.durationPreset || '1_DAY';
  let expectedDischargeAt;
  if (preset !== 'CUSTOM' && PRESET_DAYS[preset]) {
    expectedDischargeAt = new Date(admittedAt.getTime() + PRESET_DAYS[preset] * DAY_MS);
  } else if (payload.expectedDischargeAt) {
    expectedDischargeAt = new Date(payload.expectedDischargeAt);
    if (Number.isNaN(expectedDischargeAt.getTime())) {
      throw new ApiError(400, 'INVALID_EXPECTED_DISCHARGE', 'Invalid expected discharge date/time.');
    }
  } else if (payload.durationDays) {
    expectedDischargeAt = new Date(admittedAt.getTime() + Number(payload.durationDays) * DAY_MS);
  } else {
    expectedDischargeAt = new Date(admittedAt.getTime() + DAY_MS);
  }

  const billableDays = calculateBillableDays({
    admittedAt,
    targetEndAt: expectedDischargeAt,
    graceMinutes: lateGraceMinutes,
  });

  let consultationId = payload.consultationId || null;
  if (!consultationId) {
    const existingConsult = await Consultation.findOne({ visitId: visit._id }).select('_id').lean();
    if (existingConsult) consultationId = existingConsult._id;
  }

  const session = await mongoose.startSession();
  let output = null;

  try {
    await session.withTransaction(async () => {
      // Atomic double-booking protection: claim the bed ONLY if AVAILABLE or RESERVED and unoccupied
      const bed = await ClinicBed.findOneAndUpdate(
        {
          _id: payload.bedId,
          isActive: true,
          status: { $in: [BED_STATUSES.AVAILABLE, BED_STATUSES.RESERVED] },
          currentAdmissionId: null,
        },
        {
          $set: {
            status: BED_STATUSES.OCCUPIED,
            updatedBy: actor._id,
          },
        },
        { session, new: true }
      );

      if (!bed) {
        const checkBed = await ClinicBed.findById(payload.bedId).session(session).lean();
        if (!checkBed || !checkBed.isActive) {
          throw new ApiError(404, 'BED_NOT_FOUND', 'Selected bed does not exist or is disabled.');
        }
        throw new ApiError(
          409,
          'BED_UNAVAILABLE',
          `Bed ${checkBed.code} is currently ${checkBed.status} and cannot be assigned.`
        );
      }

      const room = await ClinicRoom.findById(bed.roomId).session(session).lean();
      if (!room || !room.isActive || room.roomStatus === 'INACTIVE') {
        throw new ApiError(409, 'ROOM_UNAVAILABLE', 'Selected room is inactive and cannot accept admissions.');
      }
      if (room.roomStatus === 'MAINTENANCE') {
        throw new ApiError(
          409,
          'ROOM_UNAVAILABLE',
          `Room ${room.roomNumber} is currently under maintenance and cannot accept admissions.`
        );
      }

      // Resolve authoritative 3-tier pricing: 1. Bed -> 2. Room -> 3. Global Default
      const { effectivePrice: dailyRateSnapshot } = resolveEffectiveBedPrice({
        bed,
        room,
        globalDefaultPrice,
      });
      const totalAdmissionFee = roundMoney(billableDays * dailyRateSnapshot);

      const dateBucket = getDateBucket(admittedAt);
      const compactDate = formatCompactDate(admittedAt);
      const [admSeq, invSeq] = await Promise.all([
        getNextSequence(`admission:${dateBucket}`, session),
        getNextSequence(`invoice:${dateBucket}`, session),
      ]);

      const admissionNumber = `ADM-${compactDate}-${String(admSeq).padStart(4, '0')}`;
      const invoiceNumber = `INV-${compactDate}-${String(invSeq).padStart(4, '0')}`;
      const now = new Date();

      const [admission] = await Admission.create(
        [
          {
            admissionNumber,
            patientId: patient._id,
            visitId: visit._id,
            consultationId,
            roomId: room._id,
            bedId: bed._id,
            roomNumberSnapshot: room.roomNumber,
            roomNameSnapshot: room.name,
            bedNumberSnapshot: bed.bedNumber,
            bedCodeSnapshot: bed.code,
            admittingDoctorId: actor._id,
            admittedAt,
            expectedDischargeAt,
            durationPreset: preset,
            billableDays,
            lateDischargeDays: 0,
            lateGraceMinutesSnapshot: lateGraceMinutes,
            dailyRateSnapshot,
            currencySnapshot: currency,
            totalAdmissionFee,
            amountPaid: 0,
            remainingBalance: totalAdmissionFee,
            admissionStatus: ADMISSION_STATUSES.ADMITTED,
            paymentStatus:
              totalAdmissionFee <= 0
                ? ADMISSION_PAYMENT_STATUSES.PAID
                : ADMISSION_PAYMENT_STATUSES.PENDING,
            reasonForAdmission: payload.reasonForAdmission.trim(),
            admissionNotes: (payload.admissionNotes || '').trim(),
            statusHistory: [
              {
                status: ADMISSION_STATUSES.ADMITTED,
                paymentStatus:
                  totalAdmissionFee <= 0
                    ? ADMISSION_PAYMENT_STATUSES.PAID
                    : ADMISSION_PAYMENT_STATUSES.PENDING,
                changedBy: actor._id,
                changedAt: now,
                note: `Admitted to Room ${room.roomNumber}, Bed ${bed.bedNumber} for ${billableDays} day(s) @ ${dailyRateSnapshot.toFixed(2)} ${currency}/day (Pending Payment)`,
              },
            ],
          },
        ],
        { session }
      );

      // Link bed -> currentAdmissionId atomically & sync room occupancy status
      bed.currentAdmissionId = admission._id;
      await bed.save({ session });
      await syncRoomOccupancyStatus(room._id, session);

      // Create dedicated separate BED_ADMISSION invoice (stays UNPAID/Pending while patient receives treatment)
      const [invoice] = await Invoice.create(
        [
          {
            invoiceNumber,
            visitId: visit._id,
            patientId: patient._id,
            invoiceCategory: 'BED_ADMISSION',
            subtotalAmount: totalAdmissionFee,
            discountAmount: 0,
            totalAmount: totalAdmissionFee,
            paidAmount: 0,
            refundedAmount: 0,
            balanceAmount: totalAdmissionFee,
            status: totalAdmissionFee <= 0 ? 'PAID' : 'UNPAID',
            notes: `Bed Admission ${admissionNumber} — Room ${room.roomNumber}, Bed ${bed.bedNumber}`,
            createdBy: actor._id,
          },
        ],
        { session }
      );

      await InvoiceItem.create(
        [
          {
            invoiceId: invoice._id,
            itemType: 'BED_ADMISSION',
            referenceModel: 'Admission',
            referenceId: admission._id,
            descriptionEn: `Clinic Bed Admission — Room ${room.roomNumber}, Bed ${bed.bedNumber} (${billableDays} day${billableDays > 1 ? 's' : ''})`,
            descriptionAm: `የክሊኒክ አልጋ ቆይታ ክፍያ (${billableDays} ቀን)`,
            quantity: billableDays,
            unitPrice: dailyRateSnapshot,
            lineTotal: totalAdmissionFee,
          },
        ],
        { session }
      );

      admission.invoiceId = invoice._id;
      await admission.save({ session });

      // Update visit status to ADMITTED (exempt from daily midnight OPD queue auto-expiration)
      const freshVisit = await PatientVisit.findById(visit._id).session(session);
      if (freshVisit) {
        freshVisit.status = VISIT_STATUSES.ADMITTED;
        freshVisit.queueStatus = 'ACTIVE';
        freshVisit.statusHistory.push({
          status: VISIT_STATUSES.ADMITTED,
          changedBy: actor._id,
          changedAt: now,
          note: `Admitted (${admissionNumber}) — Room ${room.roomNumber}, Bed ${bed.bedNumber}`,
        });
        await freshVisit.save({ session });
      }

      await recordAuditLog({
        actor,
        action: 'PATIENT_ADMITTED',
        entityType: 'Admission',
        entityId: admission._id,
        metadata: {
          admissionNumber,
          patientId: String(patient._id),
          patientCode: patient.patientCode,
          visitId: String(visit._id),
          roomNumber: room.roomNumber,
          bedCode: bed.code,
          billableDays,
          dailyRateSnapshot,
          totalAdmissionFee,
          invoiceNumber,
        },
        reqMeta,
      });

      output = {
        admission: admission.toObject(),
        invoice: invoice.toObject(),
        bed: bed.toObject(),
      };
    });
  } finally {
    await session.endSession();
  }

  emitAdmissionSocket('admission:created', {
    admissionId: String(output.admission._id),
    admissionNumber: output.admission.admissionNumber,
    visitId: String(visit._id),
    patientId: String(patient._id),
    bedId: String(output.bed._id),
  });

  return output;
};

export const extendAdmission = async (admissionId, payload, actor, reqMeta = {}) => {
  const session = await mongoose.startSession();
  let output = null;

  try {
    await session.withTransaction(async () => {
      const admission = await Admission.findById(admissionId).session(session);
      if (!admission) {
        throw new ApiError(404, 'ADMISSION_NOT_FOUND', 'Admission record not found.');
      }
      if (
        [ADMISSION_STATUSES.DISCHARGED, ADMISSION_STATUSES.CANCELLED].includes(
          admission.admissionStatus
        )
      ) {
        throw new ApiError(
          409,
          'ADMISSION_CLOSED',
          `Cannot extend admission ${admission.admissionNumber} because its status is ${admission.admissionStatus}.`
        );
      }

      const prevExpected = new Date(admission.expectedDischargeAt);
      const prevDays = admission.billableDays;
      const prevTotal = admission.totalAdmissionFee;

      let nextExpected;
      if (payload.newExpectedDischargeAt) {
        nextExpected = new Date(payload.newExpectedDischargeAt);
        if (Number.isNaN(nextExpected.getTime())) {
          throw new ApiError(400, 'INVALID_EXPECTED_DISCHARGE', 'Invalid new expected discharge date/time.');
        }
      } else {
        nextExpected = new Date(prevExpected.getTime() + Number(payload.additionalDays) * DAY_MS);
      }

      if (nextExpected.getTime() <= prevExpected.getTime()) {
        throw new ApiError(
          400,
          'EXTENSION_MUST_INCREASE_STAY',
          'New expected discharge date/time must be later than the current expected discharge date/time.'
        );
      }

      const newBillableDays = calculateBillableDays({
        admittedAt: admission.admittedAt,
        targetEndAt: nextExpected,
        graceMinutes: admission.lateGraceMinutesSnapshot ?? 60,
      });

      const additionalDays = Math.max(0, newBillableDays - prevDays);
      const newTotalFee = roundMoney(newBillableDays * admission.dailyRateSnapshot);
      const additionalFee = roundMoney(Math.max(0, newTotalFee - prevTotal));
      const now = new Date();

      admission.expectedDischargeAt = nextExpected;
      admission.durationPreset = 'CUSTOM';
      admission.billableDays = newBillableDays;
      admission.totalAdmissionFee = newTotalFee;

      const invoice = await Invoice.findById(admission.invoiceId).session(session);
      if (!invoice) {
        throw new ApiError(500, 'ADMISSION_INVOICE_MISSING', 'Linked bed admission invoice is missing.');
      }

      // Single-invoice recalculation — ZERO duplicate admission invoices!
      await syncAdmissionInvoiceInSession({
        admission,
        invoice,
        actor,
        note: `Bed Admission ${admission.admissionNumber} extended to ${newBillableDays} day(s)`,
        session,
      });

      // If previously PAID or PAYMENT_PENDING and new balance > 0, keep/move to PAYMENT_PENDING if already forwarded
      if (
        admission.admissionStatus === ADMISSION_STATUSES.PAID &&
        admission.remainingBalance > 0
      ) {
        assertAdmissionTransition(admission.admissionStatus, ADMISSION_STATUSES.PAYMENT_PENDING);
        admission.admissionStatus = ADMISSION_STATUSES.PAYMENT_PENDING;
      }

      admission.extensionHistory.push({
        previousExpectedDischargeAt: prevExpected,
        newExpectedDischargeAt: nextExpected,
        previousBillableDays: prevDays,
        newBillableDays,
        additionalDays,
        additionalFee,
        newTotalFee,
        reason: (payload.reason || 'Clinical stay extension').trim(),
        extendedBy: actor._id,
        extendedAt: now,
      });

      admission.statusHistory.push({
        status: admission.admissionStatus,
        paymentStatus: admission.paymentStatus,
        changedBy: actor._id,
        changedAt: now,
        note: `Extended stay: ${prevDays}d → ${newBillableDays}d (+${additionalFee.toFixed(2)} ${admission.currencySnapshot}; Total ${newTotalFee.toFixed(2)} ${admission.currencySnapshot}; Balance ${admission.remainingBalance.toFixed(2)} ${admission.currencySnapshot})`,
      });

      await admission.save({ session });

      await recordAuditLog({
        actor,
        action: 'ADMISSION_EXTENDED',
        entityType: 'Admission',
        entityId: admission._id,
        metadata: {
          admissionNumber: admission.admissionNumber,
          previousBillableDays: prevDays,
          newBillableDays,
          additionalDays,
          additionalFee,
          newTotalFee,
          remainingBalance: admission.remainingBalance,
          reason: payload.reason || '',
        },
        reqMeta,
      });

      output = {
        admission: admission.toObject(),
        invoice: invoice.toObject(),
        additionalDays,
        additionalFee,
      };
    });
  } finally {
    await session.endSession();
  }

  // Forward updated pending bed admission billing info to Reception
  const patient = await Patient.findById(output.admission.patientId)
    .select('patientCode fullName')
    .lean();

  if (output.admission.remainingBalance > 0) {
    await Promise.all([
      recordPatientTransfer({
        patientId: output.admission.patientId,
        visitId: output.admission.visitId,
        fromDepartment: 'OPD',
        toDepartment: 'RECEPTION',
        toRole: ROLES.RECEPTIONIST,
        fromUserId: actor._id,
        reason: `Bed admission extended (${output.admission.admissionNumber} · ${output.admission.billableDays} days · Balance ${output.admission.remainingBalance.toFixed(2)} ${output.admission.currencySnapshot})`,
        workflowStatus: 'PENDING_PAYMENT',
        targetRoute: `/reception/cashier?category=BED_ADMISSION&invoiceId=${output.invoice._id}`,
        entityType: 'Invoice',
        entityId: String(output.invoice._id),
        dedupeKey: `adm-ext:${output.admission._id}:${output.admission.billableDays}:${output.admission.remainingBalance}`,
        metadata: {
          requiresPayment: true,
          paymentLocked: true,
          paymentAmount: output.admission.remainingBalance,
          currency: output.admission.currencySnapshot,
          invoiceId: String(output.invoice._id),
          invoiceNumber: output.invoice.invoiceNumber,
          admissionId: String(output.admission._id),
          admissionNumber: output.admission.admissionNumber,
          reasonCode: 'BED_ADMISSION_EXTENSION',
        },
      }),
      dispatchNotification({
        recipientRole: ROLES.RECEPTIONIST,
        type: 'PAYMENT',
        severity: 'WARNING',
        titleEn: `Bed Admission Extended: ${output.admission.admissionNumber}`,
        titleAm: `የአልጋ ቆይታ ተራዝሟል: ${output.admission.admissionNumber}`,
        messageEn: `${patient?.fullName || 'Patient'} (${patient?.patientCode || ''}) · Room ${output.admission.roomNumberSnapshot} / Bed ${output.admission.bedNumberSnapshot} · ${output.admission.billableDays} days · Remaining Balance: ${output.admission.remainingBalance.toFixed(2)} ${output.admission.currencySnapshot}.`,
        messageAm: `${patient?.fullName || 'ታካሚ'} · ${output.admission.billableDays} ቀን · ቀሪ ክፍያ: ${output.admission.remainingBalance.toFixed(2)} ${output.admission.currencySnapshot}.`,
        entityType: 'Admission',
        entityId: output.admission._id,
        relatedPatientId: output.admission.patientId,
        relatedVisitId: output.admission.visitId,
        targetRoute: `/reception/cashier?category=BED_ADMISSION&invoiceId=${output.invoice._id}`,
        sourceDepartment: 'OPD',
        dedupeKey: `notif-adm-ext:${output.admission._id}:${output.admission.billableDays}`,
      }),
    ]);
  }

  emitAdmissionSocket('admission:updated', {
    admissionId: String(output.admission._id),
    admissionNumber: output.admission.admissionNumber,
    visitId: String(output.admission.visitId),
    admissionStatus: output.admission.admissionStatus,
    paymentStatus: output.admission.paymentStatus,
    remainingBalance: output.admission.remainingBalance,
  });

  return output;
};

export const sendAdmissionToReceptionForPayment = async (
  admissionId,
  payload = {},
  actor,
  reqMeta = {}
) => {
  const session = await mongoose.startSession();
  let output = null;

  try {
    await session.withTransaction(async () => {
      const admission = await Admission.findById(admissionId).session(session);
      if (!admission) {
        throw new ApiError(404, 'ADMISSION_NOT_FOUND', 'Admission record not found.');
      }
      if (
        [ADMISSION_STATUSES.DISCHARGED, ADMISSION_STATUSES.CANCELLED].includes(
          admission.admissionStatus
        )
      ) {
        throw new ApiError(
          409,
          'ADMISSION_CLOSED',
          `Admission ${admission.admissionNumber} is already ${admission.admissionStatus}.`
        );
      }

      const invoice = await Invoice.findById(admission.invoiceId).session(session);
      if (!invoice) {
        throw new ApiError(500, 'ADMISSION_INVOICE_MISSING', 'Linked bed admission invoice is missing.');
      }

      const now = payload.actualDischargeAt ? new Date(payload.actualDischargeAt) : new Date();
      if (Number.isNaN(now.getTime())) {
        throw new ApiError(400, 'INVALID_DISCHARGE_DATE', 'Invalid actual discharge date/time.');
      }

      // Apply late-discharge billing rule automatically if patient stayed past expectedDischargeAt + grace window
      const calc = computeEffectiveStayBilling({
        admittedAt: admission.admittedAt,
        expectedDischargeAt: admission.expectedDischargeAt,
        actualEndAt: now,
        dailyRate: admission.dailyRateSnapshot,
        graceMinutes: admission.lateGraceMinutesSnapshot ?? 60,
        amountPaid: invoice.paidAmount || 0,
      });

      admission.billableDays = calc.billableDays;
      admission.lateDischargeDays = calc.lateDischargeDays;
      admission.totalAdmissionFee = calc.totalAdmissionFee;

      await syncAdmissionInvoiceInSession({
        admission,
        invoice,
        actor,
        note: `Bed Admission ${admission.admissionNumber} — Sent to Reception for payment (${calc.billableDays} day(s))`,
        session,
      });

      const nextStatus =
        admission.remainingBalance <= 0
          ? ADMISSION_STATUSES.PAID
          : ADMISSION_STATUSES.PAYMENT_PENDING;
      assertAdmissionTransition(admission.admissionStatus, nextStatus);
      admission.admissionStatus = nextStatus;
      admission.sentForPaymentAt = now;
      admission.sentForPaymentBy = actor._id;
      if (payload.notes) {
        admission.dischargeNotes = payload.notes.trim();
      }

      admission.statusHistory.push({
        status: nextStatus,
        paymentStatus: admission.paymentStatus,
        changedBy: actor._id,
        changedAt: now,
        note: `Sent to Reception for bed admission payment (${calc.billableDays}d${calc.lateDischargeDays > 0 ? ` incl. ${calc.lateDischargeDays} late day(s)` : ''}, Total: ${admission.totalAdmissionFee.toFixed(2)} ${admission.currencySnapshot}, Paid: ${admission.amountPaid.toFixed(2)}, Balance: ${admission.remainingBalance.toFixed(2)})`,
      });
      await admission.save({ session });

      const visit = await PatientVisit.findById(admission.visitId).session(session);
      if (visit) {
        visit.status =
          admission.remainingBalance > 0
            ? VISIT_STATUSES.ADMISSION_PAYMENT_PENDING
            : VISIT_STATUSES.ADMITTED;
        visit.statusHistory.push({
          status: visit.status,
          changedBy: actor._id,
          changedAt: now,
          note: `Bed admission ${admission.admissionNumber} sent to Reception for payment (${admission.remainingBalance.toFixed(2)} ${admission.currencySnapshot})`,
        });
        await visit.save({ session });
      }

      await recordAuditLog({
        actor,
        action: 'ADMISSION_SENT_FOR_PAYMENT',
        entityType: 'Admission',
        entityId: admission._id,
        metadata: {
          admissionNumber: admission.admissionNumber,
          billableDays: admission.billableDays,
          lateDischargeDays: admission.lateDischargeDays,
          totalAdmissionFee: admission.totalAdmissionFee,
          amountPaid: admission.amountPaid,
          remainingBalance: admission.remainingBalance,
          invoiceNumber: invoice.invoiceNumber,
        },
        reqMeta,
      });

      output = {
        admission: admission.toObject(),
        invoice: invoice.toObject(),
      };
    });
  } finally {
    await session.endSession();
  }

  const patient = await Patient.findById(output.admission.patientId)
    .select('patientCode fullName')
    .lean();

  if (output.admission.remainingBalance > 0) {
    await Promise.all([
      recordPatientTransfer({
        patientId: output.admission.patientId,
        visitId: output.admission.visitId,
        fromDepartment: 'OPD',
        toDepartment: 'RECEPTION',
        toRole: ROLES.RECEPTIONIST,
        fromUserId: actor._id,
        reason: `Bed admission payment required before discharge (${output.admission.admissionNumber} · Room ${output.admission.roomNumberSnapshot} / Bed ${output.admission.bedNumberSnapshot} · ${output.admission.billableDays} day(s) · ${output.admission.remainingBalance.toFixed(2)} ${output.admission.currencySnapshot})`,
        workflowStatus: 'PENDING_PAYMENT',
        targetRoute: `/reception/cashier?category=BED_ADMISSION&invoiceId=${output.invoice._id}`,
        entityType: 'Invoice',
        entityId: String(output.invoice._id),
        dedupeKey: `adm-pay-req:${output.admission._id}:${output.admission.remainingBalance}`,
        metadata: {
          requiresPayment: true,
          paymentLocked: true,
          paymentAmount: output.admission.remainingBalance,
          currency: output.admission.currencySnapshot,
          invoiceId: String(output.invoice._id),
          invoiceNumber: output.invoice.invoiceNumber,
          admissionId: String(output.admission._id),
          admissionNumber: output.admission.admissionNumber,
          reasonCode: 'BED_ADMISSION_PAYMENT',
        },
      }),
      dispatchNotification({
        recipientRole: ROLES.RECEPTIONIST,
        type: 'PAYMENT',
        severity: 'WARNING',
        titleEn: `⚠ Bed Admission Payment Pending (${output.admission.admissionNumber})`,
        titleAm: `⚠ የአልጋ ቆይታ ክፍያ ይጠበቃል (${output.admission.admissionNumber})`,
        messageEn: `${patient?.fullName || 'Patient'} (${patient?.patientCode || ''}) · Room ${output.admission.roomNumberSnapshot}, Bed ${output.admission.bedNumberSnapshot} · ${output.admission.billableDays} day(s) · Balance: ${output.admission.remainingBalance.toFixed(2)} ${output.admission.currencySnapshot} (${output.invoice.invoiceNumber}).`,
        messageAm: `${patient?.fullName || 'ታካሚ'} (${patient?.patientCode || ''}) · ክፍል ${output.admission.roomNumberSnapshot} / አልጋ ${output.admission.bedNumberSnapshot} · ቀሪ ክፍያ: ${output.admission.remainingBalance.toFixed(2)} ${output.admission.currencySnapshot}.`,
        entityType: 'Admission',
        entityId: output.admission._id,
        relatedPatientId: output.admission.patientId,
        relatedVisitId: output.admission.visitId,
        targetRoute: `/reception/cashier?category=BED_ADMISSION&invoiceId=${output.invoice._id}`,
        sourceDepartment: 'OPD',
        dedupeKey: `notif-adm-pay:${output.admission._id}:${output.admission.remainingBalance}`,
      }),
    ]);
  }

  emitAdmissionSocket('admission:updated', {
    admissionId: String(output.admission._id),
    admissionNumber: output.admission.admissionNumber,
    visitId: String(output.admission.visitId),
    admissionStatus: output.admission.admissionStatus,
    paymentStatus: output.admission.paymentStatus,
    remainingBalance: output.admission.remainingBalance,
  });

  return output;
};

export const confirmDischarge = async (admissionId, payload = {}, actor, reqMeta = {}) => {
  const session = await mongoose.startSession();
  let output = null;

  try {
    await session.withTransaction(async () => {
      const admission = await Admission.findById(admissionId).session(session);
      if (!admission) {
        throw new ApiError(404, 'ADMISSION_NOT_FOUND', 'Admission record not found.');
      }
      if (admission.admissionStatus === ADMISSION_STATUSES.DISCHARGED) {
        throw new ApiError(
          409,
          'ALREADY_DISCHARGED',
          `Admission ${admission.admissionNumber} is already discharged.`
        );
      }

      assertAdmissionTransition(admission.admissionStatus, ADMISSION_STATUSES.DISCHARGED);

      const invoice = admission.invoiceId
        ? await Invoice.findById(admission.invoiceId).session(session)
        : null;

      const actualDischargeAt = payload.actualDischargeAt
        ? new Date(payload.actualDischargeAt)
        : new Date();
      if (Number.isNaN(actualDischargeAt.getTime())) {
        throw new ApiError(400, 'INVALID_DISCHARGE_DATE', 'Invalid actual discharge date/time.');
      }

      // Sync latest paidAmount & late-discharge rule before enforcing payment gate
      if (invoice) {
        const calc = computeEffectiveStayBilling({
          admittedAt: admission.admittedAt,
          expectedDischargeAt: admission.expectedDischargeAt,
          actualEndAt: actualDischargeAt,
          dailyRate: admission.dailyRateSnapshot,
          graceMinutes: admission.lateGraceMinutesSnapshot ?? 60,
          amountPaid: invoice.paidAmount || 0,
        });
        // If already paid in full for scheduled days and discharging within late-grace or same day, preserve PAID;
        // if late discharge added extra billable days, update invoice & require settlement before discharge.
        if (calc.billableDays > admission.billableDays) {
          admission.billableDays = calc.billableDays;
          admission.lateDischargeDays = calc.lateDischargeDays;
          admission.totalAdmissionFee = calc.totalAdmissionFee;
          await syncAdmissionInvoiceInSession({
            admission,
            invoice,
            actor,
            note: `Late discharge recalculation (${calc.billableDays} day(s))`,
            session,
          });
        } else {
          admission.amountPaid = roundMoney(invoice.paidAmount || 0);
          admission.remainingBalance = roundMoney(Math.max(0, admission.totalAdmissionFee - admission.amountPaid));
          admission.paymentStatus =
            admission.remainingBalance <= 0
              ? ADMISSION_PAYMENT_STATUSES.PAID
              : admission.amountPaid > 0
              ? ADMISSION_PAYMENT_STATUSES.PARTIALLY_PAID
              : ADMISSION_PAYMENT_STATUSES.PENDING;
        }
      }

      const hasOutstanding = admission.remainingBalance > 0;
      const canOverride = Boolean(payload.adminOverride && isAdminRole(actor?.role));

      if (hasOutstanding && !canOverride) {
        if (payload.adminOverride && !isAdminRole(actor?.role)) {
          throw new ApiError(
            403,
            'DISCHARGE_OVERRIDE_FORBIDDEN',
            'Only an authorized System Administrator may override an unpaid admission balance during discharge.'
          );
        }
        throw new ApiError(
          409,
          'ADMISSION_PAYMENT_REQUIRED',
          `Cannot confirm discharge while bed admission balance (${admission.remainingBalance.toFixed(2)} ${admission.currencySnapshot}) remains unpaid. Complete payment at Reception first.`
        );
      }

      if (hasOutstanding && canOverride) {
        if (!String(payload.overrideReason || '').trim() || String(payload.overrideReason).trim().length < 5) {
          throw new ApiError(
            400,
            'OVERRIDE_REASON_REQUIRED',
            'Admin discharge override requires an explicit reason (at least 5 characters).'
          );
        }
        admission.adminOverrideDischarge = {
          overridden: true,
          reason: payload.overrideReason.trim(),
          overriddenBy: actor._id,
          overriddenAt: actualDischargeAt,
        };
      }

      admission.admissionStatus = ADMISSION_STATUSES.DISCHARGED;
      admission.actualDischargeAt = actualDischargeAt;
      admission.dischargedBy = actor._id;
      if (payload.dischargeNotes) {
        admission.dischargeNotes = payload.dischargeNotes.trim();
      }
      admission.statusHistory.push({
        status: ADMISSION_STATUSES.DISCHARGED,
        paymentStatus: admission.paymentStatus,
        changedBy: actor._id,
        changedAt: actualDischargeAt,
        note: hasOutstanding
          ? `Discharged via Admin Override (${payload.overrideReason.trim()}) — Bed ${admission.bedCodeSnapshot} released`
          : `Discharge confirmed after full settlement — Bed ${admission.bedCodeSnapshot} released`,
      });
      await admission.save({ session });

      // Release bed atomically ONLY upon confirmed discharge & sync room occupancy
      const releasedBed = await ClinicBed.findByIdAndUpdate(
        admission.bedId,
        {
          $set: {
            status: BED_STATUSES.AVAILABLE,
            currentAdmissionId: null,
            updatedBy: actor._id,
          },
        },
        { session, new: true }
      );
      await syncRoomOccupancyStatus(admission.roomId, session);

      // Update visit status cleanly (preserve active pharmacy dispensing if any)
      const visit = await PatientVisit.findById(admission.visitId).session(session);
      if (visit) {
        const nextVisitStatus = [
          VISIT_STATUSES.PHARMACY_PAYMENT_PENDING,
          VISIT_STATUSES.PHARMACY_PAYMENT_CONFIRMED,
        ].includes(visit.status)
          ? visit.status
          : VISIT_STATUSES.COMPLETED;
        visit.status = nextVisitStatus;
        if (nextVisitStatus === VISIT_STATUSES.COMPLETED) {
          visit.completedAt = actualDischargeAt;
          visit.queueStatus = 'COMPLETED';
        }
        visit.statusHistory.push({
          status: nextVisitStatus,
          changedBy: actor._id,
          changedAt: actualDischargeAt,
          note: `Patient discharged from ${admission.admissionNumber} (Room ${admission.roomNumberSnapshot}, Bed ${admission.bedNumberSnapshot})`,
        });
        await visit.save({ session });
      }

      await recordAuditLog({
        actor,
        action: hasOutstanding ? 'ADMISSION_DISCHARGED_ADMIN_OVERRIDE' : 'ADMISSION_DISCHARGED',
        entityType: 'Admission',
        entityId: admission._id,
        metadata: {
          admissionNumber: admission.admissionNumber,
          bedCode: admission.bedCodeSnapshot,
          billableDays: admission.billableDays,
          totalAdmissionFee: admission.totalAdmissionFee,
          amountPaid: admission.amountPaid,
          remainingBalance: admission.remainingBalance,
          adminOverride: hasOutstanding,
          overrideReason: hasOutstanding ? payload.overrideReason.trim() : '',
        },
        reqMeta,
      });

      output = {
        admission: admission.toObject(),
        bed: releasedBed ? releasedBed.toObject() : null,
      };
    });
  } finally {
    await session.endSession();
  }

  emitAdmissionSocket('admission:discharged', {
    admissionId: String(output.admission._id),
    admissionNumber: output.admission.admissionNumber,
    visitId: String(output.admission.visitId),
    bedId: String(output.admission.bedId),
  });

  return output;
};

export const adjustAdmissionDailyRate = async (admissionId, payload, actor, reqMeta = {}) => {
  if (!isAdminRole(actor?.role)) {
    throw new ApiError(403, 'FORBIDDEN', 'Only System Administrators may adjust an existing admission rate.');
  }

  const session = await mongoose.startSession();
  let output = null;

  try {
    await session.withTransaction(async () => {
      const admission = await Admission.findById(admissionId).session(session);
      if (!admission) {
        throw new ApiError(404, 'ADMISSION_NOT_FOUND', 'Admission record not found.');
      }
      if (admission.admissionStatus === ADMISSION_STATUSES.DISCHARGED) {
        throw new ApiError(409, 'ADMISSION_CLOSED', 'Cannot modify daily rate on a discharged admission.');
      }

      const prevRate = admission.dailyRateSnapshot;
      const prevTotal = admission.totalAdmissionFee;
      const nextRate = roundMoney(payload.dailyRate);
      const nextTotal = roundMoney(admission.billableDays * nextRate);
      const now = new Date();

      admission.dailyRateSnapshot = nextRate;
      admission.totalAdmissionFee = nextTotal;

      const invoice = await Invoice.findById(admission.invoiceId).session(session);
      if (invoice) {
        await syncAdmissionInvoiceInSession({
          admission,
          invoice,
          actor,
          note: `Admin rate adjustment (${prevRate} → ${nextRate} ${admission.currencySnapshot}/day): ${payload.reason}`,
          session,
        });
      } else {
        admission.remainingBalance = roundMoney(Math.max(0, nextTotal - admission.amountPaid));
      }

      admission.rateCorrectionHistory.push({
        previousDailyRate: prevRate,
        newDailyRate: nextRate,
        previousTotalFee: prevTotal,
        newTotalFee: nextTotal,
        reason: payload.reason.trim(),
        adjustedBy: actor._id,
        adjustedAt: now,
      });
      await admission.save({ session });

      await recordAuditLog({
        actor,
        action: 'ADMISSION_RATE_CORRECTED',
        entityType: 'Admission',
        entityId: admission._id,
        metadata: {
          admissionNumber: admission.admissionNumber,
          previousDailyRate: prevRate,
          newDailyRate: nextRate,
          previousTotalFee: prevTotal,
          newTotalFee: nextTotal,
          reason: payload.reason.trim(),
        },
        reqMeta,
      });

      output = {
        admission: admission.toObject(),
        invoice: invoice ? invoice.toObject() : null,
      };
    });
  } finally {
    await session.endSession();
  }

  emitAdmissionSocket('admission:updated', {
    admissionId: String(output.admission._id),
    visitId: String(output.admission.visitId),
  });

  return output;
};

export const getAdmissionsForVisit = async (visitId) => {
  const visit = await PatientVisit.findById(visitId).select('_id patientId').lean();
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit not found.');
  }

  const [visitAdmissions, patientHistory, pricing] = await Promise.all([
    Admission.find({ visitId: visit._id })
      .sort({ createdAt: -1 })
      .populate('admittingDoctorId', 'username displayName')
      .populate('dischargedBy', 'username displayName')
      .populate('extensionHistory.extendedBy', 'username displayName')
      .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount paidAt')
      .lean(),
    Admission.find({ patientId: visit.patientId })
      .sort({ createdAt: -1 })
      .limit(20)
      .populate('admittingDoctorId', 'username displayName')
      .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
      .lean(),
    getAdmissionPricingSettings(),
  ]);

  const activeAdmission =
    visitAdmissions.find((a) =>
      [
        ADMISSION_STATUSES.ADMITTED,
        ADMISSION_STATUSES.PAYMENT_PENDING,
        ADMISSION_STATUSES.PAID,
      ].includes(a.admissionStatus)
    ) ||
    patientHistory.find((a) =>
      [
        ADMISSION_STATUSES.ADMITTED,
        ADMISSION_STATUSES.PAYMENT_PENDING,
        ADMISSION_STATUSES.PAID,
      ].includes(a.admissionStatus)
    ) ||
    null;

  let linkedPrescriptions = [];
  let invoicePayments = [];
  if (activeAdmission) {
    [linkedPrescriptions, invoicePayments] = await Promise.all([
      Prescription.find({
        $or: [{ admissionId: activeAdmission._id }, { visitId: activeAdmission.visitId }],
      })
        .sort({ issuedAt: -1 })
        .populate('doctorId', 'username displayName')
        .lean(),
      activeAdmission.invoiceId?._id
        ? Payment.find({ invoiceId: activeAdmission.invoiceId._id })
            .sort({ collectedAt: -1 })
            .populate('collectedBy', 'username displayName')
            .populate('receiptId', 'receiptNumber issuedAt')
            .lean()
        : Promise.resolve([]),
    ]);
  }

  return {
    activeAdmission,
    visitAdmissions,
    patientHistory,
    linkedPrescriptions,
    invoicePayments,
    pricing,
  };
};

export const getAdmissionDetails = async (admissionId) => {
  const admission = await Admission.findById(admissionId)
    .populate('patientId', 'patientCode fullName sex ageYears phone address')
    .populate('visitId', 'visitNumber tokenNumber status')
    .populate('admittingDoctorId', 'username displayName')
    .populate('dischargedBy', 'username displayName')
    .populate('extensionHistory.extendedBy', 'username displayName')
    .populate('rateCorrectionHistory.adjustedBy', 'username displayName')
    .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount paidAt')
    .lean();

  if (!admission) {
    throw new ApiError(404, 'ADMISSION_NOT_FOUND', 'Admission record not found.');
  }

  const [prescriptions, payments] = await Promise.all([
    Prescription.find({
      $or: [{ admissionId: admission._id }, { visitId: admission.visitId?._id || admission.visitId }],
    })
      .sort({ issuedAt: -1 })
      .populate('doctorId', 'username displayName')
      .lean(),
    admission.invoiceId?._id
      ? Payment.find({ invoiceId: admission.invoiceId._id })
          .sort({ collectedAt: -1 })
          .populate('collectedBy', 'username displayName')
          .populate('receiptId', 'receiptNumber issuedAt')
          .lean()
      : Promise.resolve([]),
  ]);

  return { admission, prescriptions, payments };
};

export const recalculateAdmissionCharges = async (admissionId, actor, reqMeta = {}) => {
  const session = await mongoose.startSession();
  let output = null;

  try {
    await session.withTransaction(async () => {
      const admission = await Admission.findById(admissionId).session(session);
      if (!admission) {
        throw new ApiError(404, 'ADMISSION_NOT_FOUND', 'Admission record not found.');
      }
      if (admission.admissionStatus === ADMISSION_STATUSES.CANCELLED) {
        throw new ApiError(409, 'ADMISSION_CANCELLED', 'Cancelled admission cannot be recalculated.');
      }

      const invoice = admission.invoiceId
        ? await Invoice.findById(admission.invoiceId).session(session)
        : null;

      const evalEnd = admission.actualDischargeAt || new Date();
      const calc = computeEffectiveStayBilling({
        admittedAt: admission.admittedAt,
        expectedDischargeAt: admission.expectedDischargeAt,
        actualEndAt: evalEnd,
        dailyRate: admission.dailyRateSnapshot,
        graceMinutes: admission.lateGraceMinutesSnapshot ?? 60,
        amountPaid: invoice ? invoice.paidAmount || 0 : admission.amountPaid || 0,
      });

      const prevTotal = admission.totalAdmissionFee;
      const prevBalance = admission.remainingBalance;

      admission.billableDays = Math.max(admission.billableDays || 1, calc.billableDays);
      admission.lateDischargeDays = Math.max(admission.lateDischargeDays || 0, calc.lateDischargeDays);
      admission.totalAdmissionFee = roundMoney(admission.billableDays * admission.dailyRateSnapshot);

      if (invoice) {
        await syncAdmissionInvoiceInSession({
          admission,
          invoice,
          actor,
          note: `Recalculated bed charges (${admission.billableDays} day(s) @ ${admission.dailyRateSnapshot.toFixed(2)} ${admission.currencySnapshot}/day)`,
          session,
        });
      } else {
        admission.remainingBalance = roundMoney(
          Math.max(0, admission.totalAdmissionFee - Number(admission.amountPaid || 0))
        );
        admission.paymentStatus =
          admission.remainingBalance <= 0
            ? ADMISSION_PAYMENT_STATUSES.PAID
            : Number(admission.amountPaid || 0) > 0
              ? ADMISSION_PAYMENT_STATUSES.PARTIALLY_PAID
              : ADMISSION_PAYMENT_STATUSES.PENDING;
      }

      if (
        admission.remainingBalance > 0 &&
        admission.admissionStatus === ADMISSION_STATUSES.PAID
      ) {
        admission.admissionStatus = ADMISSION_STATUSES.PAYMENT_PENDING;
      }

      admission.statusHistory.push({
        status: admission.admissionStatus,
        paymentStatus: admission.paymentStatus,
        changedBy: actor._id,
        changedAt: new Date(),
        note: `Bed charges recalculated: ${admission.billableDays} day(s), Total ${admission.totalAdmissionFee.toFixed(2)} ${admission.currencySnapshot}, Balance ${admission.remainingBalance.toFixed(2)}`,
      });
      await admission.save({ session });

      await recordAuditLog({
        actor,
        action: 'ADMISSION_CHARGES_RECALCULATED',
        entityType: 'Admission',
        entityId: admission._id,
        metadata: {
          admissionNumber: admission.admissionNumber,
          previousTotal: prevTotal,
          newTotal: admission.totalAdmissionFee,
          previousBalance: prevBalance,
          newBalance: admission.remainingBalance,
          billableDays: admission.billableDays,
        },
        reqMeta,
      });

      output = {
        admission: admission.toObject(),
        invoice: invoice ? invoice.toObject() : null,
      };
    });
  } finally {
    await session.endSession();
  }

  emitAdmissionSocket('admission:updated', {
    admissionId: String(output.admission._id),
    admissionNumber: output.admission.admissionNumber,
    visitId: String(output.admission.visitId),
    admissionStatus: output.admission.admissionStatus,
    paymentStatus: output.admission.paymentStatus,
    remainingBalance: output.admission.remainingBalance,
  });

  return output;
};

export const listAdmissionsDashboard = async (query = {}) => {
  await seedDefaultClinicRoomsAndBeds();
  const { q = '', status = 'ALL', paymentStatus = 'ALL', page = 1, limit = 50 } = query;
  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  const activeStatuses = [
    ADMISSION_STATUSES.ADMITTED,
    ADMISSION_STATUSES.PAYMENT_PENDING,
    ADMISSION_STATUSES.PAID,
  ];

  const pendingPaymentFilter = buildPendingPaymentAdmissionFilter();
  const filter = {};

  if (status === 'ACTIVE') {
    filter.admissionStatus = { $in: activeStatuses };
  } else if (status === 'PAYMENT_PENDING' || status === 'PENDING_PAYMENTS') {
    // Include ALL admissions with an unpaid bed balance (active, awaiting payment, overdue, partially paid, or discharged with balance)
    Object.assign(filter, pendingPaymentFilter);
  } else if (status === 'OVERDUE') {
    filter.admissionStatus = { $in: activeStatuses };
    filter.expectedDischargeAt = { $lt: now };
  } else if (status !== 'ALL') {
    filter.admissionStatus = status;
  }

  if (paymentStatus !== 'ALL') {
    filter.paymentStatus = paymentStatus;
  }

  if (q && q.trim()) {
    const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const matchedPatients = await Patient.find({
      $or: [{ fullName: regex }, { patientCode: regex }, { phone: regex }],
    })
      .select('_id')
      .lean();
    filter.$or = [
      { admissionNumber: regex },
      { roomNumberSnapshot: regex },
      { bedNumberSnapshot: regex },
      { bedCodeSnapshot: regex },
      { patientId: { $in: matchedPatients.map((p) => p._id) } },
    ];
  }

  const skip = (page - 1) * limit;

  const [admissions, total, activeAll, pendingAll, bedSummaryRes] = await Promise.all([
    Admission.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('patientId', 'patientCode fullName sex ageYears phone')
      .populate('visitId', 'visitNumber tokenNumber status')
      .populate('admittingDoctorId', 'username displayName')
      .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
      .lean(),
    Admission.countDocuments(filter),
    Admission.find({ admissionStatus: { $in: activeStatuses } })
      .select('admissionStatus expectedDischargeAt')
      .lean(),
    Admission.find(pendingPaymentFilter)
      .select('remainingBalance')
      .lean(),
    listRoomsAndBeds(),
  ]);

  let expectedDischargeTodayCount = 0;
  let overdueDischargeCount = 0;

  for (const adm of activeAll) {
    const exp = adm.expectedDischargeAt ? new Date(adm.expectedDischargeAt) : null;
    if (exp) {
      if (exp >= startOfToday && exp <= endOfToday) expectedDischargeTodayCount += 1;
      if (exp < now) overdueDischargeCount += 1;
    }
  }

  const pendingPaymentCount = pendingAll.length;
  const totalPendingBalance = roundMoney(
    pendingAll.reduce((sum, adm) => sum + Number(adm.remainingBalance || 0), 0)
  );

  return {
    admissions: admissions.map((a) => ({
      ...a,
      isOverdue:
        activeStatuses.includes(a.admissionStatus) &&
        a.expectedDischargeAt &&
        new Date(a.expectedDischargeAt) < now,
    })),
    summary: {
      currentlyAdmittedCount: activeAll.length,
      availableBedsCount: bedSummaryRes.summary.availableBeds,
      occupiedBedsCount: bedSummaryRes.summary.occupiedBeds,
      reservedBedsCount: bedSummaryRes.summary.reservedBeds,
      maintenanceBedsCount: bedSummaryRes.summary.maintenanceBeds,
      totalBedsCount: bedSummaryRes.summary.totalBeds,
      pendingPaymentCount,
      expectedDischargeTodayCount,
      overdueDischargeCount,
      totalPendingBalance,
      dailyBedPrice: bedSummaryRes.pricing.dailyBedPrice,
      currency: bedSummaryRes.pricing.currency,
    },
    rooms: bedSummaryRes.rooms,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};
