import Appointment from '../models/Appointment.js';
import Patient from '../models/Patient.js';
import PatientVisit from '../models/PatientVisit.js';
import User from '../models/User.js';
import mongoose from 'mongoose';
import { getNextSequence } from '../models/Counter.js';
import { getOrCreateGlobalSettings } from '../models/Setting.js';
import { ROLES, VISIT_STATUSES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { recordAuditLog } from './audit.service.js';
import { dispatchNotification, dispatchQueueUpdate } from './notification.service.js';
import { notifyOpdOfQueuedPatient } from './patient.service.js';
import { sendClinicSms, getSmsProviderStatus } from './sms.service.js';
import { getLocalYmdForTz } from './dashboardTelemetry.service.js';
import { shiftYmd } from './admin.service.js';
import {
  getLocalYmd,
  resolveDateIntervals,
} from '../utils/dateFilter.js';
import {
  expirePreviousDayOpdQueueEntries,
  getClinicTodayBucket,
} from './queueLifecycle.service.js';

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const ACTIVE_APPOINTMENT_STATUSES = ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'];
export const CALCULATED_APPOINTMENT_STATUSES = ['UPCOMING', 'DUE_TODAY', 'OVERDUE'];
const ACTIVE_TODAY_VISIT_STATUSES = [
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

/**
 * Separates calculated schedule state (UPCOMING / DUE_TODAY / OVERDUE) from stored
 * MongoDB appointment status (SCHEDULED / CONFIRMED / RESCHEDULED / CHECKED_IN / COMPLETED / CANCELLED / NO_SHOW).
 */
export const computeCalculatedAppointmentStatus = (appt, todayYmd = getClinicTodayBucket()) => {
  if (!appt) return 'SCHEDULED';
  if (!ACTIVE_APPOINTMENT_STATUSES.includes(appt.status)) {
    return appt.status;
  }
  if (appt.appointmentDate > todayYmd) return 'UPCOMING';
  if (appt.appointmentDate === todayYmd) return 'DUE_TODAY';
  return 'OVERDUE';
};

export const computeArrivalTiming = (appointmentDate, checkedInAt, tz = 'Africa/Addis_Ababa') => {
  if (!appointmentDate || !checkedInAt) return null;
  const checkInYmd = getLocalYmd(new Date(checkedInAt), tz);
  if (checkInYmd < appointmentDate) return 'EARLY';
  if (checkInYmd === appointmentDate) return 'ON_TIME';
  return 'LATE';
};

const enrichAppointment = (appt, todayYmd, tz = 'Africa/Addis_Ababa') => {
  const visitObj = appt.visitId && typeof appt.visitId === 'object' ? appt.visitId : null;
  const linkedVisitStatus = visitObj?.status || null;
  const linkedVisitExpired =
    Boolean(visitObj) &&
    (linkedVisitStatus === VISIT_STATUSES.EXPIRED ||
      (visitObj.visitDateBucket < todayYmd && ACTIVE_TODAY_VISIT_STATUSES.includes(linkedVisitStatus)));
  const calculatedStatus = computeCalculatedAppointmentStatus(appt, todayYmd);
  const canCheckIn = ACTIVE_APPOINTMENT_STATUSES.includes(appt.status);
  const canReCheckIn = appt.status === 'CHECKED_IN' && linkedVisitExpired;
  const canStartDirect =
    ACTIVE_APPOINTMENT_STATUSES.includes(appt.status) ||
    appt.status === 'CHECKED_IN' ||
    appt.status === 'IN_PROGRESS';
  const canResumeDirect =
    (appt.status === 'CHECKED_IN' || appt.status === 'IN_PROGRESS') &&
    Boolean(visitObj?._id) &&
    !linkedVisitExpired &&
    visitObj.visitDateBucket === todayYmd;
  return {
    ...appt,
    storedStatus: appt.status,
    calculatedStatus,
    arrivalTiming: appt.checkedInAt ? computeArrivalTiming(appt.appointmentDate, appt.checkedInAt, tz) : null,
    linkedVisitId: visitObj?._id || appt.visitId || null,
    linkedVisitNumber: visitObj?.visitNumber || null,
    linkedVisitStatus,
    linkedVisitDateBucket: visitObj?.visitDateBucket || null,
    linkedVisitExpired,
    canCheckIn,
    canReCheckIn,
    canStartDirect,
    canResumeDirect,
    isInProgress: appt.status === 'IN_PROGRESS',
  };
};

export const markLinkedAppointmentsCompleted = async (
  visitId,
  actor,
  { session = null, note = 'Consultation completed' } = {}
) => {
  if (!visitId) return { modifiedCount: 0 };
  const query = Appointment.find({
    visitId,
    status: { $in: ['CHECKED_IN', 'IN_PROGRESS'] },
  });
  if (session) query.session(session);
  const linked = await query;
  if (!linked.length) return { modifiedCount: 0 };

  const now = new Date();
  let modifiedCount = 0;
  for (const appt of linked) {
    appt.status = 'COMPLETED';
    appt.statusHistory.push({
      status: 'COMPLETED',
      changedBy: actor?._id || appt.doctorId,
      changedAt: now,
      note,
    });
    await appt.save(session ? { session } : undefined);
    modifiedCount += 1;
  }
  return { modifiedCount };
};

export const markLinkedAppointmentsInProgress = async (
  visitId,
  actor,
  { note = 'OPD doctor accepted patient into consultation' } = {}
) => {
  if (!visitId) return { modifiedCount: 0 };
  const linked = await Appointment.find({ visitId, status: 'CHECKED_IN' });
  if (!linked.length) return { modifiedCount: 0 };
  const now = new Date();
  for (const appt of linked) {
    appt.status = 'IN_PROGRESS';
    appt.startedAt = appt.startedAt || now;
    appt.startedBy = actor?._id || appt.doctorId;
    appt.statusHistory.push({
      status: 'IN_PROGRESS',
      changedBy: actor?._id || appt.doctorId,
      changedAt: now,
      note,
    });
    await appt.save();
  }
  return { modifiedCount: linked.length };
};

const resolveAppointmentDateFilter = (
  preset = 'ALL',
  { date, singleDate, startDate, endDate, dateRanges, datePreset },
  tz = 'Africa/Addis_Ababa'
) => {
  const today = getLocalYmdForTz(new Date(), tz);
  const p = String(datePreset || preset || 'ALL').toUpperCase();
  if (p === 'TOMORROW') return shiftYmd(today, 1);
  if (p === 'NEXT_WEEK') {
    const dt = new Date(`${today}T12:00:00Z`);
    const dow = dt.getUTCDay();
    const thisWeekStart = shiftYmd(today, dow === 0 ? -6 : 1 - dow);
    const nextStart = shiftYmd(thisWeekStart, 7);
    const nextEnd = shiftYmd(nextStart, 6);
    return { $gte: nextStart, $lte: nextEnd };
  }
  if (p === 'THIS_WEEK') {
    const dt = new Date(`${today}T12:00:00Z`);
    const dow = dt.getUTCDay();
    const weekStart = shiftYmd(today, dow === 0 ? -6 : 1 - dow);
    const weekEnd = shiftYmd(weekStart, 6);
    return { $gte: weekStart, $lte: weekEnd };
  }
  if (p === 'THIS_MONTH') {
    const monthPrefix = today.slice(0, 7);
    const [yr, mo] = monthPrefix.split('-').map(Number);
    const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
    return {
      $gte: `${monthPrefix}-01`,
      $lte: `${monthPrefix}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  const normalizedPreset = p === 'CUSTOM_DATE' ? 'SINGLE_DATE' : p;
  const resolved = resolveDateIntervals(
    { preset: normalizedPreset, date: date || singleDate, singleDate: singleDate || date, startDate, endDate, dateRanges, timezone: tz },
    { defaultPreset: null, defaultTimezone: tz }
  );
  if (!resolved || !resolved.intervals?.length) return null;
  if (resolved.intervals.length === 1) {
    const { startDate: s, endDate: e } = resolved.intervals[0];
    return s === e ? s : { $gte: s, $lte: e };
  }
  return {
    $or: resolved.intervals.map(({ startDate: s, endDate: e }) =>
      s === e ? { appointmentDate: s } : { appointmentDate: { $gte: s, $lte: e } }
    ),
  };
};

const buildScheduledAt = (dateStr, timeStr = '09:00') => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) {
    throw new ApiError(400, 'INVALID_APPOINTMENT_DATETIME', 'Appointment date must be YYYY-MM-DD.');
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    throw new ApiError(400, 'INVALID_APPOINTMENT_DATETIME', `Invalid calendar date: ${dateStr}.`);
  }
  const dt = new Date(`${dateStr}T${timeStr || '09:00'}:00+03:00`);
  if (Number.isNaN(dt.getTime())) {
    throw new ApiError(400, 'INVALID_APPOINTMENT_DATETIME', 'Invalid appointment date or time.');
  }
  return dt;
};

export const listAppointments = async ({
  q,
  date,
  singleDate,
  datePreset,
  preset = 'ALL',
  startDate,
  endDate,
  dateRanges,
  timezone,
  doctorId,
  patientId,
  status = 'ALL',
  page = 1,
  limit = 25,
}) => {
  await expirePreviousDayOpdQueueEntries({ emitSocket: false });
  const settings = await getOrCreateGlobalSettings();
  const tz = timezone || settings.timezone || 'Africa/Addis_Ababa';
  const today = getLocalYmdForTz(new Date(), tz);
  const resolvedDate = resolveAppointmentDateFilter(
    preset,
    { date, singleDate, datePreset, startDate, endDate, dateRanges },
    tz
  );

  const baseFilter = {};
  const andClauses = [];
  if (resolvedDate) {
    if (typeof resolvedDate === 'object' && resolvedDate.$or) {
      andClauses.push(resolvedDate);
    } else {
      baseFilter.appointmentDate = resolvedDate;
    }
  }
  if (doctorId) baseFilter.doctorId = doctorId;
  if (patientId) baseFilter.patientId = patientId;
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
        { appointmentNumber: regex },
        { appointmentDate: regex },
        { reason: regex },
        { patientId: { $in: matchingPatients.map((p) => p._id) } },
      ],
    });
  }
  if (andClauses.length === 1) {
    Object.assign(baseFilter, andClauses[0]);
  } else if (andClauses.length > 1) {
    baseFilter.$and = andClauses;
  }

  const normalizedStatus = String(status || 'ALL').toUpperCase();
  const filterClauses = [];
  if (Object.keys(baseFilter).length) filterClauses.push(baseFilter);
  if (normalizedStatus === 'UPCOMING') {
    filterClauses.push({
      status: { $in: ACTIVE_APPOINTMENT_STATUSES },
      appointmentDate: { $gt: today },
    });
  } else if (normalizedStatus === 'DUE_TODAY') {
    filterClauses.push({
      status: { $in: ACTIVE_APPOINTMENT_STATUSES },
      appointmentDate: today,
    });
  } else if (normalizedStatus === 'OVERDUE') {
    filterClauses.push({
      status: { $in: ACTIVE_APPOINTMENT_STATUSES },
      appointmentDate: { $lt: today },
    });
  } else if (normalizedStatus !== 'ALL') {
    filterClauses.push({ status: normalizedStatus });
  }
  const filter =
    filterClauses.length === 0
      ? {}
      : filterClauses.length === 1
      ? filterClauses[0]
      : { $and: filterClauses };

  const skip = (page - 1) * limit;
  const [rawAppointments, total, allMatchingForCounts, doctors] = await Promise.all([
    Appointment.find(filter)
      .sort({ appointmentDate: 1, appointmentTime: 1, scheduledAt: 1 })
      .skip(skip)
      .limit(limit)
      .populate('patientId', 'patientCode fullName sex ageYears phone')
      .populate('doctorId', 'username displayName')
      .populate('createdBy', 'username displayName')
      .populate('visitId', 'visitNumber status visitDateBucket queueStatus tokenNumber')
      .lean(),
    Appointment.countDocuments(filter),
    Appointment.find(baseFilter).select('status appointmentDate').lean(),
    User.find({ role: { $in: [ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN] }, isActive: true })
      .select('_id username displayName role')
      .sort({ role: 1, displayName: 1, username: 1 })
      .lean(),
  ]);

  const pagePatientIds = Array.from(
    new Set(
      rawAppointments
        .map((a) => a.patientId?._id || a.patientId)
        .filter(Boolean)
        .map(String)
    )
  );
  const activeTodayVisitMap = new Map();
  if (pagePatientIds.length > 0) {
    const activeTodayVisits = await PatientVisit.find({
      patientId: { $in: pagePatientIds },
      visitDateBucket: today,
      status: { $in: ACTIVE_TODAY_VISIT_STATUSES },
    })
      .select('_id patientId visitNumber tokenNumber status assignedDoctorId visitDateBucket')
      .populate('assignedDoctorId', 'username displayName')
      .sort({ createdAt: -1 })
      .lean();
    for (const v of activeTodayVisits) {
      const pid = String(v.patientId);
      if (!activeTodayVisitMap.has(pid)) {
        activeTodayVisitMap.set(pid, {
          _id: v._id,
          visitNumber: v.visitNumber,
          tokenNumber: v.tokenNumber,
          status: v.status,
          visitDateBucket: v.visitDateBucket,
          assignedDoctorId: v.assignedDoctorId?._id || v.assignedDoctorId || null,
          assignedDoctorName:
            v.assignedDoctorId?.displayName || v.assignedDoctorId?.username || null,
        });
      }
    }
  }

  const appointments = rawAppointments.map((a) => {
    const enriched = enrichAppointment(a, today, tz);
    const pid = String(a.patientId?._id || a.patientId || '');
    return {
      ...enriched,
      activeTodayVisit: activeTodayVisitMap.get(pid) || null,
    };
  });

  const counts = {
    total: allMatchingForCounts.length,
    today: allMatchingForCounts.filter((a) => a.appointmentDate === today).length,
    upcoming: allMatchingForCounts.filter(
      (a) => ACTIVE_APPOINTMENT_STATUSES.includes(a.status) && a.appointmentDate > today
    ).length,
    dueToday: allMatchingForCounts.filter(
      (a) => ACTIVE_APPOINTMENT_STATUSES.includes(a.status) && a.appointmentDate === today
    ).length,
    overdue: allMatchingForCounts.filter(
      (a) => ACTIVE_APPOINTMENT_STATUSES.includes(a.status) && a.appointmentDate < today
    ).length,
    scheduled: allMatchingForCounts.filter((a) => a.status === 'SCHEDULED').length,
    confirmed: allMatchingForCounts.filter((a) => a.status === 'CONFIRMED').length,
    checkedIn: allMatchingForCounts.filter((a) => a.status === 'CHECKED_IN').length,
    inProgress: allMatchingForCounts.filter((a) => a.status === 'IN_PROGRESS').length,
    rescheduled: allMatchingForCounts.filter((a) => a.status === 'RESCHEDULED').length,
    completed: allMatchingForCounts.filter((a) => a.status === 'COMPLETED').length,
    cancelled: allMatchingForCounts.filter((a) => a.status === 'CANCELLED').length,
    missed: allMatchingForCounts.filter((a) => a.status === 'NO_SHOW').length,
  };

  return {
    appointments,
    doctors,
    counts,
    todayBucket: today,
    timezone: tz,
    smsStatus: getSmsProviderStatus(),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

export const createAppointment = async (payload, actor, reqMeta = {}) => {
  const [patient, doctor] = await Promise.all([
    Patient.findById(payload.patientId).lean(),
    User.findById(payload.doctorId).lean(),
  ]);

  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found.');
  }
  if (!doctor || ![ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN].includes(doctor.role) || !doctor.isActive) {
    throw new ApiError(400, 'INVALID_DOCTOR', 'Selected doctor must be an active OPD physician.');
  }

  const scheduledAt = buildScheduledAt(payload.appointmentDate, payload.appointmentTime);
  const conflict = await Appointment.findOne({
    doctorId: doctor._id,
    appointmentDate: payload.appointmentDate,
    appointmentTime: payload.appointmentTime,
    status: { $in: ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'] },
  }).lean();
  if (conflict) {
    throw new ApiError(
      409,
      'APPOINTMENT_SLOT_TAKEN',
      `Dr. ${doctor.displayName || doctor.username} already has an appointment at ${payload.appointmentDate} ${payload.appointmentTime}.`
    );
  }

  const compact = payload.appointmentDate.replace(/-/g, '');
  const seq = await getNextSequence(`appointment:${payload.appointmentDate}`);
  const appointmentNumber = `APT-${compact}-${String(seq).padStart(4, '0')}`;

  const appt = await Appointment.create({
    appointmentNumber,
    patientId: patient._id,
    doctorId: doctor._id,
    appointmentDate: payload.appointmentDate,
    appointmentTime: payload.appointmentTime,
    scheduledAt,
    reason: payload.reason.trim(),
    notes: payload.notes?.trim() || '',
    status: 'SCHEDULED',
    createdBy: actor._id,
    statusHistory: [
      {
        status: 'SCHEDULED',
        changedBy: actor._id,
        changedAt: new Date(),
        note: 'Appointment booked',
      },
    ],
  });

  await dispatchNotification({
    recipientUserId: doctor._id,
    recipientRole: ROLES.OPD_DOCTOR,
    type: 'APPOINTMENT',
    titleEn: `New Appointment Scheduled: ${appointmentNumber}`,
    titleAm: `አዲስ ቀጠሮ ተይዟል: ${appointmentNumber}`,
    messageEn: `${patient.fullName} (${patient.patientCode}) scheduled on ${payload.appointmentDate} at ${payload.appointmentTime}.`,
    messageAm: `${patient.fullName} በ${payload.appointmentDate} ${payload.appointmentTime} ቀጠሮ ተይዞላቸዋል።`,
    entityType: 'Appointment',
    entityId: appt._id,
    relatedPatientId: patient._id,
    targetRoute: '/opd/appointments',
    dedupeKey: `appt-created:doc:${appt._id}`,
  });

  await dispatchNotification({
    recipientRole: ROLES.RECEPTIONIST,
    type: 'APPOINTMENT',
    titleEn: `Appointment Added to Schedule: ${appointmentNumber}`,
    titleAm: `ቀጠሮ በመርሃ ግብር ተጨምሯል: ${appointmentNumber}`,
    messageEn: `${patient.fullName} (${patient.patientCode}) scheduled with ${doctor.displayName || doctor.username} for ${payload.appointmentDate} at ${payload.appointmentTime}.`,
    messageAm: `${patient.fullName} (${patient.patientCode}) በ${payload.appointmentDate} ${payload.appointmentTime} ቀጠሮ ተይዞላቸዋል።`,
    entityType: 'Appointment',
    entityId: appt._id,
    relatedPatientId: patient._id,
    targetRoute: '/reception/appointments',
    dedupeKey: `appt-created:rec:${appt._id}`,
  });

  let smsResult = null;
  if (payload.sendConfirmationSms && patient.phone) {
    smsResult = await sendClinicSms({
      recipientPhone: patient.phone,
      eventType: 'APPOINTMENT_CONFIRMATION',
      messageBody: `Betezata Clinic: Your appointment (${appointmentNumber}) with ${
        doctor.displayName || doctor.username
      } is scheduled for ${payload.appointmentDate} at ${payload.appointmentTime}.`,
      entityType: 'Appointment',
      entityId: appt._id,
      triggeredBy: actor._id,
    });
  }

  await recordAuditLog({
    actor,
    action: 'APPOINTMENT_CREATED',
    entityType: 'Appointment',
    entityId: appt._id,
    metadata: { appointmentNumber, patientCode: patient.patientCode, doctorId: doctor._id },
    reqMeta,
  });

  dispatchQueueUpdate({
    action: 'APPOINTMENT_CREATED',
    appointmentId: appt._id.toString(),
    doctorId: doctor._id.toString(),
  });

  const populated = await Appointment.findById(appt._id)
    .populate('patientId', 'patientCode fullName sex ageYears phone')
    .populate('doctorId', 'username displayName')
    .populate('visitId', 'visitNumber status visitDateBucket queueStatus tokenNumber')
    .lean();

  const settings = await getOrCreateGlobalSettings();
  const tz = settings.timezone || 'Africa/Addis_Ababa';
  const todayBucket = getLocalYmdForTz(new Date(), tz);
  return { appointment: enrichAppointment(populated, todayBucket, tz), smsResult };
};

export const checkInAppointment = async (appointmentId, payload = {}, actor, reqMeta = {}) => {
  await expirePreviousDayOpdQueueEntries({ force: true, emitSocket: false });
  const settings = await getOrCreateGlobalSettings();
  const tz = settings.timezone || 'Africa/Addis_Ababa';
  const now = new Date();
  const dateBucket = getLocalYmdForTz(now, tz);

  const appt = await Appointment.findById(appointmentId);
  if (!appt) {
    throw new ApiError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found.');
  }
  if (['CANCELLED', 'COMPLETED', 'NO_SHOW'].includes(appt.status)) {
    throw new ApiError(
      409,
      'APPOINTMENT_CANNOT_CHECK_IN',
      `Cannot check in an appointment in status ${appt.status}.`
    );
  }

  let isReCheckIn = false;
  if (appt.status === 'CHECKED_IN' && appt.visitId) {
    const existingVisit = await PatientVisit.findById(appt.visitId)
      .populate('patientId', 'patientCode fullName sex ageYears phone address')
      .populate('assignedDoctorId', 'username displayName')
      .lean();
    if (existingVisit) {
      const visitExpired =
        existingVisit.status === VISIT_STATUSES.EXPIRED ||
        (existingVisit.visitDateBucket < dateBucket && ACTIVE_TODAY_VISIT_STATUSES.includes(existingVisit.status));
      if (!visitExpired) {
        const popAppt = await Appointment.findById(appt._id)
          .populate('patientId', 'patientCode fullName sex ageYears phone')
          .populate('doctorId', 'username displayName')
          .populate('visitId', 'visitNumber status visitDateBucket queueStatus tokenNumber')
          .lean();
        return {
          appointment: enrichAppointment(popAppt, dateBucket, tz),
          visit: existingVisit,
          alreadyCheckedIn: true,
        };
      }
      isReCheckIn = true;
    }
  }

  const targetDoctorId = payload.doctorId || appt.doctorId;
  const [patient, doctor] = await Promise.all([
    Patient.findById(appt.patientId),
    User.findById(targetDoctorId).lean(),
  ]);
  if (!patient || !patient.isActive) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }
  if (!doctor || ![ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN].includes(doctor.role) || !doctor.isActive) {
    throw new ApiError(400, 'INVALID_DOCTOR', 'Selected OPD doctor is invalid or inactive.');
  }

  // Prevent duplicate active OPD queue entries for the same patient on the same clinic day
  const existingTodayActive = await PatientVisit.findOne({
    patientId: patient._id,
    visitDateBucket: dateBucket,
    status: { $in: ACTIVE_TODAY_VISIT_STATUSES },
  })
    .select('_id visitNumber tokenNumber status assignedDoctorId visitDateBucket')
    .populate('assignedDoctorId', 'username displayName')
    .lean();
  if (existingTodayActive) {
    if (payload.linkExistingVisit) {
      const nextApptStatus =
        existingTodayActive.status === VISIT_STATUSES.IN_CONSULTATION
          ? 'IN_PROGRESS'
          : 'CHECKED_IN';
      appt.visitId = existingTodayActive._id;
      appt.doctorId = existingTodayActive.assignedDoctorId?._id || doctor._id;
      appt.checkedInAt = appt.checkedInAt || now;
      appt.checkedInBy = appt.checkedInBy || actor._id;
      if (nextApptStatus === 'IN_PROGRESS') {
        appt.startedAt = appt.startedAt || now;
      }
      appt.status = nextApptStatus;
      appt.statusHistory.push({
        status: nextApptStatus,
        changedBy: actor._id,
        changedAt: now,
        note: `Linked to existing active today visit ${existingTodayActive.visitNumber} (Token #${existingTodayActive.tokenNumber}, no duplicate queue entry)`,
      });
      await appt.save();

      await recordAuditLog({
        actor,
        action: 'APPOINTMENT_LINKED_TO_ACTIVE_VISIT',
        entityType: 'Appointment',
        entityId: appt._id,
        metadata: {
          appointmentNumber: appt.appointmentNumber,
          visitNumber: existingTodayActive.visitNumber,
          patientCode: patient.patientCode,
          registrationFeeCharged: 0,
        },
        reqMeta,
      });

      dispatchQueueUpdate({
        action: 'APPOINTMENT_CHECKED_IN',
        appointmentId: appt._id.toString(),
        visitId: existingTodayActive._id.toString(),
        linkedExistingVisit: true,
      });

      const [popAppt, popVisit] = await Promise.all([
        Appointment.findById(appt._id)
          .populate('patientId', 'patientCode fullName sex ageYears phone')
          .populate('doctorId', 'username displayName')
          .populate('visitId', 'visitNumber status visitDateBucket queueStatus tokenNumber')
          .lean(),
        PatientVisit.findById(existingTodayActive._id)
          .populate('patientId', 'patientCode fullName sex ageYears phone address')
          .populate('assignedDoctorId', 'username displayName')
          .lean(),
      ]);

      return {
        appointment: enrichAppointment(popAppt, dateBucket, tz),
        visit: popVisit,
        arrivalTiming: computeArrivalTiming(appt.appointmentDate, now, tz),
        alreadyCheckedIn: false,
        linkedExistingVisit: true,
      };
    }

    const assignedDocName =
      existingTodayActive.assignedDoctorId?.displayName ||
      existingTodayActive.assignedDoctorId?.username ||
      'OPD';
    throw new ApiError(
      409,
      'ACTIVE_VISIT_EXISTS',
      `Patient ${patient.fullName} (${patient.patientCode}) already has an active OPD visit today (${existingTodayActive.visitNumber}, Token #${existingTodayActive.tokenNumber}, Status: ${existingTodayActive.status}, Doctor: ${assignedDocName}). Link this appointment to the active visit instead of creating a duplicate queue entry.`,
      {
        existingVisitId: String(existingTodayActive._id),
        existingVisitNumber: existingTodayActive.visitNumber,
        existingTokenNumber: existingTodayActive.tokenNumber,
        existingVisitStatus: existingTodayActive.status,
        existingDoctorName: assignedDocName,
      }
    );
  }

  const arrivalTiming = computeArrivalTiming(appt.appointmentDate, now, tz);
  const compactDate = dateBucket.replace(/-/g, '');
  const session = await mongoose.startSession();
  let createdVisit = null;

  try {
    await session.withTransaction(async () => {
      const [visitSeq, tokenNumber] = await Promise.all([
        getNextSequence(`visit:${dateBucket}`, session),
        getNextSequence(`token:${dateBucket}`, session),
      ]);
      const visitNumber = `VIS-${compactDate}-${String(visitSeq).padStart(4, '0')}`;

      const [visitDoc] = await PatientVisit.create(
        [
          {
            visitNumber,
            patientId: patient._id,
            visitDateBucket: dateBucket,
            tokenNumber,
            visitType: 'FOLLOW_UP',
            priority: payload.priority || 'NORMAL',
            assignedDepartment: 'OPD',
            assignedDoctorId: doctor._id,
            chiefComplaint: payload.chiefComplaint?.trim() || appt.reason || 'Scheduled Follow-Up Appointment',
            status: VISIT_STATUSES.OPD_WAITING,
            queueStatus: 'ACTIVE',
            registeredBy: actor._id,
            statusHistory: [
              {
                status: VISIT_STATUSES.OPD_WAITING,
                changedBy: actor._id,
                changedAt: now,
                note: `${isReCheckIn ? 'Re-checked in after expired queue entry' : 'Checked in'} from Appointment ${appt.appointmentNumber} (${arrivalTiming} arrival, 0.00 ETB registration fee)`,
              },
            ],
          },
        ],
        { session }
      );
      createdVisit = visitDoc;

      appt.doctorId = doctor._id;
      appt.status = 'CHECKED_IN';
      appt.visitId = visitDoc._id;
      appt.checkedInAt = now;
      appt.checkedInBy = actor._id;
      appt.statusHistory.push({
        status: 'CHECKED_IN',
        changedBy: actor._id,
        changedAt: now,
        note: `${isReCheckIn ? 'Re-checked in' : 'Checked in'} (${arrivalTiming}) & sent to Dr. ${doctor.displayName || doctor.username} (${visitNumber})`,
      });
      await appt.save({ session });
    });
  } finally {
    await session.endSession();
  }

  await recordAuditLog({
    actor,
    action: isReCheckIn ? 'APPOINTMENT_RECHECKED_IN' : 'APPOINTMENT_CHECKED_IN',
    entityType: 'Appointment',
    entityId: appt._id,
    metadata: {
      appointmentNumber: appt.appointmentNumber,
      visitNumber: createdVisit.visitNumber,
      patientCode: patient.patientCode,
      doctorId: doctor._id,
      arrivalTiming,
      registrationFeeCharged: 0,
    },
    reqMeta,
  });

  dispatchQueueUpdate({
    action: 'APPOINTMENT_CHECKED_IN',
    appointmentId: appt._id.toString(),
    visitId: createdVisit._id.toString(),
    assignedDoctorId: doctor._id.toString(),
    arrivalTiming,
  });
  await notifyOpdOfQueuedPatient({
    patient,
    visit: createdVisit,
    actor,
    fromDepartment: 'APPOINTMENT',
    reason: `Returning appointment ${appt.appointmentNumber} checked in (${arrivalTiming} · ${appt.reason || 'Scheduled follow-up'})`,
  });

  const [popAppt, popVisit] = await Promise.all([
    Appointment.findById(appt._id)
      .populate('patientId', 'patientCode fullName sex ageYears phone')
      .populate('doctorId', 'username displayName')
      .populate('visitId', 'visitNumber status visitDateBucket queueStatus tokenNumber')
      .lean(),
    PatientVisit.findById(createdVisit._id)
      .populate('patientId', 'patientCode fullName sex ageYears phone address')
      .populate('assignedDoctorId', 'username displayName')
      .lean(),
  ]);

  return {
    appointment: enrichAppointment(popAppt, dateBucket, tz),
    visit: popVisit,
    arrivalTiming,
    alreadyCheckedIn: false,
  };
};

/**
 * Authorized direct OPD / Admin workflow:
 * Starts or resumes Consultation / Investigation directly from an Appointment
 * without requiring Reception to queue the patient first.
 * - OPD_DOCTOR: may start ONLY their own assigned appointments (403 otherwise).
 * - SYSTEM_ADMIN: may start any authorized clinic appointment acting as OPD Doctor.
 * - Never creates duplicate Patient, active daily PatientVisit, or Consultation.
 * - Charges 0.00 ETB registration fee (normal clinical/service fees still apply).
 */
export const startAppointmentConsultation = async (
  appointmentId,
  payload = {},
  actor,
  reqMeta = {}
) => {
  if (!actor || ![ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(actor.role)) {
    throw new ApiError(
      403,
      'DIRECT_WORKFLOW_FORBIDDEN',
      'Only an OPD Doctor or System Admin acting as OPD Doctor can start consultation directly from an appointment.'
    );
  }

  await expirePreviousDayOpdQueueEntries({ force: true, emitSocket: false });
  const settings = await getOrCreateGlobalSettings();
  const tz = settings.timezone || 'Africa/Addis_Ababa';
  const now = new Date();
  const dateBucket = getLocalYmdForTz(now, tz);

  const appt = await Appointment.findById(appointmentId);
  if (!appt) {
    throw new ApiError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found.');
  }
  if (['CANCELLED', 'COMPLETED', 'NO_SHOW'].includes(appt.status)) {
    throw new ApiError(
      409,
      'APPOINTMENT_CANNOT_START',
      `Cannot start consultation from an appointment in status ${appt.status}.`
    );
  }
  if (
    actor.role === ROLES.OPD_DOCTOR &&
    String(appt.doctorId) !== String(actor._id)
  ) {
    throw new ApiError(
      403,
      'APPOINTMENT_FORBIDDEN',
      'OPD doctors may only start consultations directly for their own assigned appointments.'
    );
  }

  const patient = await Patient.findById(appt.patientId);
  if (!patient || !patient.isActive) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }

  const arrivalTiming = computeArrivalTiming(appt.appointmentDate, now, tz);
  const mode = payload.mode || 'consultation';
  let activeVisit = null;
  let reusedExistingVisit = false;

  // 1. Reuse the appointment's linked visit if it is active for TODAY
  if (appt.visitId) {
    const linked = await PatientVisit.findById(appt.visitId);
    if (
      linked &&
      linked.visitDateBucket === dateBucket &&
      ACTIVE_TODAY_VISIT_STATUSES.includes(linked.status)
    ) {
      activeVisit = linked;
      reusedExistingVisit = true;
    }
  }

  // 2. Otherwise check if the patient already has an active TODAY visit (prevents duplicate daily queue entries!)
  if (!activeVisit) {
    const existingToday = await PatientVisit.findOne({
      patientId: patient._id,
      visitDateBucket: dateBucket,
      status: { $in: ACTIVE_TODAY_VISIT_STATUSES },
    }).sort({ createdAt: -1 });

    if (existingToday) {
      const assignedToOther =
        existingToday.assignedDoctorId &&
        String(existingToday.assignedDoctorId) !== String(actor._id);
      if (assignedToOther && actor.role === ROLES.OPD_DOCTOR) {
        throw new ApiError(
          409,
          'ACTIVE_VISIT_EXISTS',
          `Patient ${patient.fullName} (${patient.patientCode}) already has an active visit today (${existingToday.visitNumber}, Token #${existingToday.tokenNumber}) assigned to another OPD doctor.`
        );
      }
      activeVisit = existingToday;
      reusedExistingVisit = true;
    }
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      if (activeVisit) {
        const visitDoc = await PatientVisit.findById(activeVisit._id).session(session);
        visitDoc.assignedDoctorId = actor._id;
        if (
          visitDoc.status === VISIT_STATUSES.OPD_WAITING ||
          visitDoc.status === VISIT_STATUSES.LAB_RESULTS_READY ||
          visitDoc.status === VISIT_STATUSES.ULTRASOUND_READY
        ) {
          visitDoc.status = VISIT_STATUSES.IN_CONSULTATION;
          visitDoc.queueStatus = 'ACTIVE';
          visitDoc.statusHistory.push({
            status: VISIT_STATUSES.IN_CONSULTATION,
            changedBy: actor._id,
            changedAt: now,
            note: `Opened directly from Appointment ${appt.appointmentNumber} (${mode}) by ${actor.displayName || actor.username}`,
          });
        }
        await visitDoc.save({ session });
        activeVisit = visitDoc;
      } else {
        const compactDate = dateBucket.replace(/-/g, '');
        const [visitSeq, tokenNumber] = await Promise.all([
          getNextSequence(`visit:${dateBucket}`, session),
          getNextSequence(`token:${dateBucket}`, session),
        ]);
        const visitNumber = `VIS-${compactDate}-${String(visitSeq).padStart(4, '0')}`;

        const [visitDoc] = await PatientVisit.create(
          [
            {
              visitNumber,
              patientId: patient._id,
              visitDateBucket: dateBucket,
              tokenNumber,
              visitType: 'FOLLOW_UP',
              priority: payload.priority || 'NORMAL',
              assignedDepartment: 'OPD',
              assignedDoctorId: actor._id,
              chiefComplaint: payload.chiefComplaint?.trim() || appt.reason || 'Direct Appointment Consultation',
              status: VISIT_STATUSES.IN_CONSULTATION,
              queueStatus: 'ACTIVE',
              registeredBy: actor._id,
              statusHistory: [
                {
                  status: VISIT_STATUSES.IN_CONSULTATION,
                  changedBy: actor._id,
                  changedAt: now,
                  note: `Direct OPD start from Appointment ${appt.appointmentNumber} (${arrivalTiming} arrival, ${mode}, 0.00 ETB registration fee)`,
                },
              ],
            },
          ],
          { session }
        );
        activeVisit = visitDoc;
      }

      const prevApptStatus = appt.status;
      appt.doctorId = appt.doctorId || actor._id;
      appt.visitId = activeVisit._id;
      appt.checkedInAt = appt.checkedInAt || now;
      appt.checkedInBy = appt.checkedInBy || actor._id;
      appt.startedAt = appt.startedAt || now;
      appt.startedBy = actor._id;
      appt.status = 'IN_PROGRESS';
      if (prevApptStatus !== 'IN_PROGRESS' || !reusedExistingVisit) {
        appt.statusHistory.push({
          status: 'IN_PROGRESS',
          changedBy: actor._id,
          changedAt: now,
          note: `${reusedExistingVisit ? 'Resumed' : 'Started directly'} (${mode}) by ${actor.displayName || actor.username} (${activeVisit.visitNumber})`,
        });
      }
      await appt.save({ session });
    });
  } finally {
    await session.endSession();
  }

  await recordAuditLog({
    actor,
    action: reusedExistingVisit ? 'APPOINTMENT_CONSULTATION_RESUMED' : 'APPOINTMENT_DIRECT_STARTED',
    entityType: 'Appointment',
    entityId: appt._id,
    metadata: {
      appointmentNumber: appt.appointmentNumber,
      visitNumber: activeVisit.visitNumber,
      patientCode: patient.patientCode,
      mode,
      arrivalTiming,
      reusedExistingVisit,
      registrationFeeCharged: 0,
    },
    reqMeta,
  });

  dispatchQueueUpdate({
    action: 'APPOINTMENT_IN_PROGRESS',
    appointmentId: appt._id.toString(),
    visitId: activeVisit._id.toString(),
    assignedDoctorId: actor._id.toString(),
  });

  const [popAppt, popVisit] = await Promise.all([
    Appointment.findById(appt._id)
      .populate('patientId', 'patientCode fullName sex ageYears phone')
      .populate('doctorId', 'username displayName')
      .populate('visitId', 'visitNumber status visitDateBucket queueStatus tokenNumber')
      .lean(),
    PatientVisit.findById(activeVisit._id)
      .populate('patientId', 'patientCode fullName sex ageYears phone address')
      .populate('assignedDoctorId', 'username displayName')
      .lean(),
  ]);

  return {
    appointment: enrichAppointment(popAppt, dateBucket, tz),
    visit: popVisit,
    mode,
    arrivalTiming,
    reusedExistingVisit,
  };
};

export const updateAppointment = async (appointmentId, payload, actor, reqMeta = {}) => {
  const appt = await Appointment.findById(appointmentId);
  if (!appt) {
    throw new ApiError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found.');
  }

  // Clear role & state rules for editing, rescheduling, and cancelling appointments
  if (appt.status === 'COMPLETED') {
    throw new ApiError(409, 'APPOINTMENT_LOCKED', 'Completed appointments cannot be modified or cancelled.');
  }
  if (payload.status === 'CANCELLED' && (appt.status === 'CHECKED_IN' || appt.status === 'IN_PROGRESS')) {
    throw new ApiError(
      409,
      appt.status === 'IN_PROGRESS' ? 'APPOINTMENT_IN_PROGRESS' : 'APPOINTMENT_ALREADY_CHECKED_IN',
      `Cannot cancel an appointment in status ${appt.status}. Manage or cancel the active visit instead.`
    );
  }
  if (
    actor?.role === ROLES.OPD_DOCTOR &&
    String(appt.doctorId) !== String(actor._id)
  ) {
    throw new ApiError(
      403,
      'APPOINTMENT_FORBIDDEN',
      'OPD doctors may only edit, reschedule, or cancel their own assigned appointments.'
    );
  }

  const isReschedule =
    (payload.appointmentDate && payload.appointmentDate !== appt.appointmentDate) ||
    (payload.appointmentTime && payload.appointmentTime !== appt.appointmentTime);

  if (isReschedule || payload.doctorId) {
    if (appt.status === 'CHECKED_IN' || appt.status === 'IN_PROGRESS') {
      throw new ApiError(
        409,
        appt.status === 'IN_PROGRESS' ? 'APPOINTMENT_IN_PROGRESS' : 'APPOINTMENT_ALREADY_CHECKED_IN',
        'Checked-in or in-progress appointments cannot be rescheduled. Update the active visit or book a new follow-up appointment.'
      );
    }
    const nextDate = payload.appointmentDate || appt.appointmentDate;
    const nextTime = payload.appointmentTime || appt.appointmentTime;
    const nextDoc = payload.doctorId || appt.doctorId;

    const conflict = await Appointment.findOne({
      _id: { $ne: appt._id },
      doctorId: nextDoc,
      appointmentDate: nextDate,
      appointmentTime: nextTime,
      status: { $in: ACTIVE_APPOINTMENT_STATUSES },
    }).lean();
    if (conflict) {
      throw new ApiError(409, 'APPOINTMENT_SLOT_TAKEN', 'Selected date & time slot is already booked.');
    }

    appt.appointmentDate = nextDate;
    appt.appointmentTime = nextTime;
    appt.doctorId = nextDoc;
    appt.scheduledAt = buildScheduledAt(nextDate, nextTime);
    if (!payload.status && isReschedule) appt.status = 'RESCHEDULED';
  }

  if (payload.reason !== undefined) appt.reason = payload.reason.trim();
  if (payload.notes !== undefined) appt.notes = payload.notes.trim();
  const prevStatus = appt.status;
  if (payload.status) appt.status = payload.status;

  const historyNote =
    payload.status === 'CANCELLED' && payload.cancellationReason
      ? `Cancelled: ${payload.cancellationReason}`
      : isReschedule
      ? `Rescheduled to ${appt.appointmentDate} ${appt.appointmentTime}`
      : payload.status
      ? `Status updated to ${appt.status}`
      : 'Appointment details updated';

  const statusChanged = appt.status !== prevStatus;
  if (statusChanged || isReschedule || payload.reason !== undefined || payload.notes !== undefined) {
    appt.statusHistory.push({
      status: appt.status,
      changedBy: actor._id,
      changedAt: new Date(),
      note: historyNote,
    });
  }

  await appt.save();

  await recordAuditLog({
    actor,
    action: payload.status === 'CANCELLED' ? 'APPOINTMENT_CANCELLED' : 'APPOINTMENT_UPDATED',
    entityType: 'Appointment',
    entityId: appt._id,
    metadata: {
      appointmentNumber: appt.appointmentNumber,
      status: appt.status,
      appointmentDate: appt.appointmentDate,
      appointmentTime: appt.appointmentTime,
      reason: payload.cancellationReason || undefined,
    },
    reqMeta,
  });

  dispatchQueueUpdate({
    action: payload.status === 'CANCELLED' ? 'APPOINTMENT_CANCELLED' : 'APPOINTMENT_UPDATED',
    appointmentId: appt._id.toString(),
    status: appt.status,
    doctorId: appt.doctorId.toString(),
  });

  const populated = await Appointment.findById(appt._id)
    .populate('patientId', 'patientCode fullName sex ageYears phone')
    .populate('doctorId', 'username displayName')
    .populate('visitId', 'visitNumber status visitDateBucket queueStatus tokenNumber')
    .lean();

  const settings = await getOrCreateGlobalSettings();
  const tz = settings.timezone || 'Africa/Addis_Ababa';
  const todayBucket = getLocalYmdForTz(new Date(), tz);
  return enrichAppointment(populated, todayBucket, tz);
};

export const dispatchAppointmentReminders = async ({ withinHours = 24, sendSms = false } = {}, actor = null) => {
  const now = new Date();
  const horizon = new Date(now.getTime() + withinHours * 60 * 60 * 1000);

  const dueAppointments = await Appointment.find({
    status: { $in: ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'] },
    scheduledAt: { $gte: now, $lte: horizon },
    reminderSentAt: null,
  })
    .populate('patientId', 'patientCode fullName phone')
    .populate('doctorId', 'username displayName')
    .lean();

  const dispatched = [];
  for (const appt of dueAppointments) {
    await dispatchNotification({
      recipientRole: ROLES.RECEPTIONIST,
      type: 'APPOINTMENT',
      titleEn: `Upcoming Appointment Reminder: ${appt.appointmentNumber}`,
      titleAm: `የቀጠሮ ማስታወሻ: ${appt.appointmentNumber}`,
      messageEn: `${appt.patientId?.fullName || 'Patient'} with ${
        appt.doctorId?.displayName || appt.doctorId?.username || 'Doctor'
      } on ${appt.appointmentDate} at ${appt.appointmentTime}.`,
      messageAm: `${appt.patientId?.fullName || 'ታካሚ'} በ${appt.appointmentDate} ${appt.appointmentTime} ቀጠሮ አላቸው።`,
      severity: 'INFO',
      entityType: 'Appointment',
      entityId: appt._id,
      relatedPatientId: appt.patientId?._id || null,
      targetRoute: '/reception/appointments',
      dedupeKey: `appt-reminder:rec:${appt._id}`,
    });

    await dispatchNotification({
      recipientUserId: appt.doctorId?._id || null,
      recipientRole: ROLES.OPD_DOCTOR,
      type: 'APPOINTMENT',
      titleEn: `Appointment Reminder: ${appt.patientId?.fullName || ''}`,
      titleAm: `የቀጠሮ ማስታወሻ: ${appt.patientId?.fullName || ''}`,
      messageEn: `Scheduled ${appt.appointmentDate} ${appt.appointmentTime} — ${appt.reason}`,
      messageAm: `${appt.appointmentDate} ${appt.appointmentTime} — ${appt.reason}`,
      entityType: 'Appointment',
      entityId: appt._id,
      relatedPatientId: appt.patientId?._id || null,
      targetRoute: '/opd',
      dedupeKey: `appt-reminder:doc:${appt._id}`,
    });

    let smsStatus = null;
    if (sendSms && appt.patientId?.phone) {
      smsStatus = await sendClinicSms({
        recipientPhone: appt.patientId.phone,
        eventType: 'APPOINTMENT_REMINDER',
        messageBody: `Reminder: ${appt.patientId.fullName}, your appointment (${appt.appointmentNumber}) at Betezata Medium Clinic is on ${appt.appointmentDate} at ${appt.appointmentTime}.`,
        entityType: 'Appointment',
        entityId: appt._id,
        triggeredBy: actor?._id || null,
      });
    }

    await Appointment.findByIdAndUpdate(appt._id, { $set: { reminderSentAt: now } });
    dispatched.push({
      appointmentNumber: appt.appointmentNumber,
      patientName: appt.patientId?.fullName,
      smsStatus: smsStatus?.status || 'NOT_REQUESTED',
    });
  }

  return { checkedCount: dueAppointments.length, dispatched };
};
