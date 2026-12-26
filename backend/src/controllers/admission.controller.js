import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  getAdmissionPricingSettings,
  updateAdmissionPricingSettings,
  getAdmissionOverview,
  listRoomsAndBeds,
  createClinicRoom,
  updateClinicRoom,
  deleteClinicRoom,
  createClinicBed,
  updateClinicBed,
  deleteClinicBed,
  updateClinicBedStatus,
  admitPatient,
  extendAdmission,
  recalculateAdmissionCharges,
  sendAdmissionToReceptionForPayment,
  confirmDischarge,
  adjustAdmissionDailyRate,
  getAdmissionsForVisit,
  getAdmissionDetails,
  listAdmissionsDashboard,
} from '../services/admission.service.js';
import { generateAdmissionFinancialPdfBuffer } from '../services/admissionReportExport.service.js';

const extractReqMeta = (req) => ({
  ip: req.ip,
  userAgent: req.get('user-agent') || '',
});

export const getPricingSettings = asyncHandler(async (_req, res) => {
  const pricing = await getAdmissionPricingSettings();
  return sendSuccess(res, {
    message: 'Clinic admission pricing settings retrieved.',
    data: pricing,
  });
});

export const patchPricingSettings = asyncHandler(async (req, res) => {
  const pricing = await updateAdmissionPricingSettings(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: `Global daily bed admission price updated to ${Number(pricing.dailyBedPrice).toFixed(2)} ${pricing.currency}/day.`,
    data: pricing,
  });
});

export const getOverviewSummary = asyncHandler(async (_req, res) => {
  const overview = await getAdmissionOverview();
  return sendSuccess(res, {
    message: 'Clinic bed admission overview retrieved.',
    data: overview,
  });
});

export const getRoomsAndBeds = asyncHandler(async (req, res) => {
  const includeInactive = req.query.includeInactive === true || req.query.includeInactive === 'true';
  const data = await listRoomsAndBeds({ includeInactive });
  return sendSuccess(res, {
    message: 'Clinic rooms and beds retrieved.',
    data,
  });
});

export const postCreateRoom = asyncHandler(async (req, res) => {
  const data = await createClinicRoom(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: `Room ${data.room.roomNumber} created successfully.`,
    data,
  });
});

export const patchUpdateRoom = asyncHandler(async (req, res) => {
  const data = await updateClinicRoom(req.params.roomId, req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: `Room ${data.room.roomNumber} updated successfully.`,
    data,
  });
});

export const deleteRoomById = asyncHandler(async (req, res) => {
  const data = await deleteClinicRoom(req.params.roomId, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: `Room ${data.deletedRoomNumber} deleted safely.`,
    data,
  });
});

export const postCreateBed = asyncHandler(async (req, res) => {
  const bed = await createClinicBed(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: `Bed ${bed.code} created successfully.`,
    data: { bed },
  });
});

export const patchUpdateBed = asyncHandler(async (req, res) => {
  const bed = await updateClinicBed(req.params.bedId, req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: `Bed ${bed.code} updated successfully.`,
    data: { bed },
  });
});

export const deleteBedById = asyncHandler(async (req, res) => {
  const data = await deleteClinicBed(req.params.bedId, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: `Bed ${data.deletedBedCode} deleted safely.`,
    data,
  });
});

export const patchBedStatus = asyncHandler(async (req, res) => {
  const bed = await updateClinicBedStatus(
    req.params.bedId,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: `Bed ${bed.code} status updated to ${bed.status}.`,
    data: { bed },
  });
});

export const getAdmissions = asyncHandler(async (req, res) => {
  const data = await listAdmissionsDashboard(req.query);
  return sendSuccess(res, {
    message: 'Clinic admissions dashboard retrieved.',
    data,
  });
});

export const getAdmissionsFinancialReport = asyncHandler(async (req, res) => {
  const data = await listAdmissionsDashboard({ ...req.query, page: 1, limit: 100 });
  if (req.query.format === 'pdf') {
    const buffer = await generateAdmissionFinancialPdfBuffer(data, {
      orientation: req.query.orientation,
      status: req.query.status || 'ALL',
      q: req.query.q || '',
      preparedBy: req.user?.displayName || req.user?.username || '',
    });
    const statusSlug = String(req.query.status || 'all').toLowerCase();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="bethzatha-clinic-admission-financial-report-${statusSlug}.pdf"`
    );
    return res.send(buffer);
  }
  return sendSuccess(res, {
    message: 'Clinic admission financial report generated.',
    data,
  });
});

export const getVisitAdmissions = asyncHandler(async (req, res) => {
  const data = await getAdmissionsForVisit(req.params.visitId);
  return sendSuccess(res, {
    message: 'Visit admission records retrieved.',
    data,
  });
});

export const getAdmissionById = asyncHandler(async (req, res) => {
  const data = await getAdmissionDetails(req.params.id);
  return sendSuccess(res, {
    message: 'Admission details retrieved.',
    data,
  });
});

export const postAdmitPatient = asyncHandler(async (req, res) => {
  const data = await admitPatient(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: `Patient admitted (${data.admission.admissionNumber}) to Room ${data.admission.roomNumberSnapshot}, Bed ${data.admission.bedNumberSnapshot}.`,
    data,
  });
});

export const postExtendAdmission = asyncHandler(async (req, res) => {
  const data = await extendAdmission(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: `Admission extended to ${data.admission.billableDays} day(s). Updated balance: ${Number(data.admission.remainingBalance).toFixed(2)} ${data.admission.currencySnapshot}.`,
    data,
  });
});

export const postRecalculateAdmission = asyncHandler(async (req, res) => {
  const data = await recalculateAdmissionCharges(req.params.id, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: `Bed charges recalculated (${data.admission.billableDays} day(s) · Balance: ${Number(data.admission.remainingBalance).toFixed(2)} ${data.admission.currencySnapshot}).`,
    data,
  });
});

export const postSendAdmissionForPayment = asyncHandler(async (req, res) => {
  const data = await sendAdmissionToReceptionForPayment(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: `Sent to Reception for bed admission payment (${Number(data.admission.remainingBalance).toFixed(2)} ${data.admission.currencySnapshot}).`,
    data,
  });
});

export const postConfirmDischarge = asyncHandler(async (req, res) => {
  const data = await confirmDischarge(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: `Patient discharged (${data.admission.admissionNumber}) and bed ${data.admission.bedCodeSnapshot} released.`,
    data,
  });
});

export const patchAdjustAdmissionRate = asyncHandler(async (req, res) => {
  const data = await adjustAdmissionDailyRate(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: `Admission daily rate updated to ${Number(data.admission.dailyRateSnapshot).toFixed(2)} ${data.admission.currencySnapshot}/day.`,
    data,
  });
});
