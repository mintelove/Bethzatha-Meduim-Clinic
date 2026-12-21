import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  listAppointments,
  createAppointment,
  updateAppointment,
  checkInAppointment,
  startAppointmentConsultation,
  dispatchAppointmentReminders,
} from '../services/appointment.service.js';
import { getSmsProviderStatus, sendClinicSms } from '../services/sms.service.js';

const getReqMeta = (req) => ({
  ip: req.ip || '',
  userAgent: req.get('user-agent') || '',
});

export const getAppointments = asyncHandler(async (req, res) => {
  const data = await listAppointments(req.query);
  return sendSuccess(res, {
    message: 'Appointments retrieved.',
    data: {
      appointments: data.appointments,
      doctors: data.doctors,
      counts: data.counts,
      todayBucket: data.todayBucket,
      timezone: data.timezone,
      smsStatus: data.smsStatus,
    },
    meta: data.meta,
  });
});

export const postAppointment = asyncHandler(async (req, res) => {
  const result = await createAppointment(req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Appointment scheduled successfully.',
    data: result,
  });
});

export const patchAppointment = asyncHandler(async (req, res) => {
  const appointment = await updateAppointment(req.params.id, req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'Appointment updated successfully.',
    data: { appointment },
  });
});

export const postCheckInAppointment = asyncHandler(async (req, res) => {
  const result = await checkInAppointment(req.params.id, req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: result.alreadyCheckedIn || result.linkedExistingVisit ? 200 : 201,
    message: result.alreadyCheckedIn
      ? 'Appointment was already checked in.'
      : result.linkedExistingVisit
      ? `Appointment linked to active today visit ${result.visit.visitNumber} (Token #${result.visit.tokenNumber}).`
      : `Appointment checked in and sent to OPD (Token #${result.visit.tokenNumber}).`,
    data: result,
  });
});

export const postStartAppointmentConsultation = asyncHandler(async (req, res) => {
  const result = await startAppointmentConsultation(req.params.id, req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: result.reusedExistingVisit ? 200 : 201,
    message: result.reusedExistingVisit
      ? `Opened active encounter ${result.visit.visitNumber} for consultation.`
      : `Encounter ${result.visit.visitNumber} started directly from appointment ${result.appointment.appointmentNumber}.`,
    data: result,
  });
});

export const postDispatchReminders = asyncHandler(async (req, res) => {
  const result = await dispatchAppointmentReminders(
    {
      withinHours: req.body?.withinHours ? Number(req.body.withinHours) : 24,
      sendSms: Boolean(req.body?.sendSms),
    },
    req.user
  );
  return sendSuccess(res, {
    message: `Processed ${result.checkedCount} upcoming appointments.`,
    data: result,
  });
});

export const getSmsStatus = asyncHandler(async (_req, res) => {
  return sendSuccess(res, {
    message: 'SMS provider status retrieved.',
    data: { smsStatus: getSmsProviderStatus() },
  });
});

export const postTestSms = asyncHandler(async (req, res) => {
  const { phone, message } = req.body;
  const result = await sendClinicSms({
    recipientPhone: phone,
    eventType: 'CLINIC_NOTIFICATION',
    messageBody: message,
    triggeredBy: req.user._id,
  });
  return sendSuccess(res, {
    message: result.configured ? 'SMS dispatch attempted.' : result.message,
    data: result,
  });
});
