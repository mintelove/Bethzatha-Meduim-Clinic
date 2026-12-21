import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  registerPatient,
  searchPatients,
  getPatientProfile,
  getRoleScopedPatientHistory,
  updatePatientDemographics,
  createNewVisitForPatient,
  reactivatePatientCard,
  sendVisitToOpd,
  listVisitQueue,
  updateVisitQueueStatus,
  generatePatientQrCard,
  generatePatientQrCardPdfBuffer,
  lookupPatientByQrPayload,
} from '../services/patient.service.js';

const extractReqMeta = (req) => ({
  ip: req.ip,
  userAgent: req.get('user-agent') || '',
});

export const postPatient = asyncHandler(async (req, res) => {
  const result = await registerPatient(req.body, req.user, {
    ...extractReqMeta(req),
    idempotencyKey:
      req.get('Idempotency-Key') ||
      req.body?.collectRegistrationPayment?.idempotencyKey ||
      '',
  });
  return sendSuccess(res, {
    statusCode: result?.idempotentReplay ? 200 : 201,
    message: result?.idempotentReplay
      ? 'Patient registration and payment already processed.'
      : 'Patient registered successfully.',
    data: result,
  });
});

export const getPatients = asyncHandler(async (req, res) => {
  const result = await searchPatients(req.query, req.user);
  return sendSuccess(res, {
    message: 'Patients retrieved.',
    data: { patients: result.patients },
    meta: result.meta,
  });
});

export const getPatientById = asyncHandler(async (req, res) => {
  const data = await getPatientProfile(req.params.id, req.user);
  return sendSuccess(res, {
    message: 'Patient profile retrieved.',
    data,
  });
});

export const getPatientRoleHistory = asyncHandler(async (req, res) => {
  const data = await getRoleScopedPatientHistory(
    req.params.id,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Role-scoped patient history retrieved.',
    data,
  });
});

export const patchPatient = asyncHandler(async (req, res) => {
  const patient = await updatePatientDemographics(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Patient demographic information updated.',
    data: { patient },
  });
});

export const getPatientQrCard = asyncHandler(async (req, res) => {
  if (req.query.format === 'pdf') {
    const pdfBuffer = await generatePatientQrCardPdfBuffer(req.params.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="patient-card-${req.params.id}.pdf"`
    );
    return res.send(pdfBuffer);
  }
  const data = await generatePatientQrCard(req.params.id);
  return sendSuccess(res, {
    message: 'Patient QR card generated.',
    data,
  });
});

export const postQrLookup = asyncHandler(async (req, res) => {
  const data = await lookupPatientByQrPayload(
    req.body.qrData,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Patient QR card verified.',
    data,
  });
});

export const postVisit = asyncHandler(async (req, res) => {
  const result = await createNewVisitForPatient(
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    statusCode: 201,
    message: 'New patient visit created and queued.',
    data: result,
  });
});

export const postReactivatePatientCard = asyncHandler(async (req, res) => {
  const result = await reactivatePatientCard(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Patient card reactivated (0.00 ETB registration fee) and sent to OPD.',
    data: result,
  });
});

export const getVisits = asyncHandler(async (req, res) => {
  const result = await listVisitQueue(req.query);
  return sendSuccess(res, {
    message: 'Visit queue retrieved.',
    data: { visits: result.visits },
    meta: result.meta,
  });
});

export const patchVisitStatus = asyncHandler(async (req, res) => {
  const visit = await updateVisitQueueStatus(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Visit status updated.',
    data: { visit },
  });
});

export const postSendVisitToOpd = asyncHandler(async (req, res) => {
  const visit = await sendVisitToOpd(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Patient visit sent to OPD queue.',
    data: { visit },
  });
});
