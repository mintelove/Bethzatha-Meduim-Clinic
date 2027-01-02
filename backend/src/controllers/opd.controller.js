import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  getOpdDashboardSummary,
  getOpdQueue,
  getOpdVisitById,
  acceptPatientVisit,
  startNewConsultationForPatient,
  getPatientFullClinicalHistory,
  recordVitalSigns,
  addPatientAllergy,
  saveConsultation,
  amendFinalizedConsultation,
  completeOpdConsultationVisit,
  getLabCatalog,
  createLabInvestigationRequest,
  getVisitLabResultsForOpd,
  getRecentOpdLabReports,
  getOpdLabReports,
  listOpdMedicalHistory,
  createUltrasoundRequest,
  listUltrasoundRequests,
  startUltrasoundExamination,
  cancelUltrasoundRequest,
  createPrescription,
  getVisitPrescriptionDraft,
  savePrescriptionDraft,
  getConsultationWorkspaceDraft,
  saveConsultationWorkspaceDraft,
  clearConsultationWorkspaceDraftSection,
  listPrescriptions,
  generatePrescriptionPdfBuffer,
  returnPatientToReceptionForPayment,
  getUltrasoundClinicMeta,
  listUltrasoundReports,
  getUltrasoundReportById,
  createUltrasoundReport,
  updateUltrasoundReport,
  amendUltrasoundReport,
  generateUltrasoundPdfBuffer,
} from '../services/opd.service.js';
import {
  listUltrasoundTemplates,
  getUltrasoundTemplateById,
} from '../services/ultrasoundTemplate.service.js';
import {
  saveManualDigitalDraft,
  approveAndSendManualPrescription,
  issueManualPatientCopyPrescription,
  createAlternativePrescriptionRevision,
  getPrescriptionFullHistory,
} from '../services/manualPrescription.service.js';

const extractReqMeta = (req) => ({
  ip: req.ip,
  userAgent: req.get('user-agent') || '',
});

export const getOpdDashboard = asyncHandler(async (req, res) => {
  const data = await getOpdDashboardSummary(req.user);
  return sendSuccess(res, {
    message: 'OPD dashboard retrieved.',
    data,
  });
});

export const getQueue = asyncHandler(async (req, res) => {
  const visits = await getOpdQueue(req.query, req.user);
  return sendSuccess(res, {
    message: 'OPD queue retrieved.',
    data: { visits },
  });
});

export const getVisitById = asyncHandler(async (req, res) => {
  const visit = await getOpdVisitById(req.params.visitId);
  return sendSuccess(res, {
    message: 'OPD visit retrieved.',
    data: { visit },
  });
});

export const postAcceptVisit = asyncHandler(async (req, res) => {
  const visit = await acceptPatientVisit(
    req.params.visitId,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Patient accepted into OPD consultation.',
    data: { visit },
  });
});

export const postStartConsultationForPatient = asyncHandler(async (req, res) => {
  const result = await startNewConsultationForPatient(
    req.params.patientId,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    statusCode: result.reusedActiveVisit ? 200 : 201,
    message: result.reusedActiveVisit
      ? result.acceptedFromQueue
        ? 'Waiting visit accepted into consultation.'
        : 'Existing active visit opened.'
      : 'New consultation started directly from patient history.',
    data: result,
  });
});

export const getPatientClinicalHistory = asyncHandler(async (req, res) => {
  const data = await getPatientFullClinicalHistory(req.params.patientId, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: 'Patient clinical history retrieved.',
    data,
  });
});

export const postVitalSigns = asyncHandler(async (req, res) => {
  const vitalSign = await recordVitalSigns(
    req.params.visitId,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Vital signs recorded.',
    data: { vitalSign },
  });
});

export const postAllergy = asyncHandler(async (req, res) => {
  const allergy = await addPatientAllergy(
    req.params.patientId,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Allergy recorded.',
    data: { allergy },
  });
});

export const postConsultation = asyncHandler(async (req, res) => {
  const data = await saveConsultation(
    req.params.visitId,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message:
      data.consultation.clinicalStatus === 'FINALIZED'
        ? 'Consultation finalized.'
        : 'Consultation draft saved.',
    data,
  });
});

export const postAmendConsultation = asyncHandler(async (req, res) => {
  const data = await amendFinalizedConsultation(
    req.params.visitId,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Finalized consultation amended with audit trail.',
    data,
  });
});

export const postCompleteVisit = asyncHandler(async (req, res) => {
  const visit = await completeOpdConsultationVisit(
    req.params.visitId,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'OPD consultation visit marked completed.',
    data: { visit },
  });
});

export const getCatalog = asyncHandler(async (req, res) => {
  const includeInactive =
    req.query?.includeInactive === 'true' &&
    ['SYSTEM_ADMIN', 'DEVELOPER'].includes(req.user?.role);
  const data = await getLabCatalog({ includeInactive });
  return sendSuccess(res, {
    message: 'Laboratory and radiology catalog retrieved.',
    data,
  });
});

export const postLabRequest = asyncHandler(async (req, res) => {
  const data = await createLabInvestigationRequest(
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Investigation request sent to Laboratory and Cashier.',
    data,
  });
});

export const getVisitLabResults = asyncHandler(async (req, res) => {
  const requests = await getVisitLabResultsForOpd(req.params.visitId, req.user);
  return sendSuccess(res, {
    message: 'Visit investigation results retrieved.',
    data: { requests },
  });
});

export const getRecentLabReports = asyncHandler(async (req, res) => {
  const requests = await getRecentOpdLabReports(req.user, req.query);
  return sendSuccess(res, {
    message: 'Recent finalized laboratory reports retrieved.',
    data: { requests },
  });
});

export const getLabReportsList = asyncHandler(async (req, res) => {
  const data = await getOpdLabReports(req.user, req.query);
  return sendSuccess(res, {
    message: 'OPD laboratory reports retrieved.',
    data,
  });
});

export const getMedicalHistoryList = asyncHandler(async (req, res) => {
  const data = await listOpdMedicalHistory(req.query);
  return sendSuccess(res, {
    message: 'OPD medical history records retrieved.',
    data,
  });
});

export const postUltrasoundRequest = asyncHandler(async (req, res) => {
  const data = await createUltrasoundRequest(req.body, req.user);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Ultrasound examination request created and invoice sent to Reception.',
    data,
  });
});

export const getUltrasoundRequests = asyncHandler(async (req, res) => {
  const requests = await listUltrasoundRequests(req.query);
  return sendSuccess(res, {
    message: 'Ultrasound examination requests retrieved.',
    data: { requests },
  });
});

export const postStartUltrasoundRequest = asyncHandler(async (req, res) => {
  const ultrasoundRequest = await startUltrasoundExamination(
    req.params.id,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Ultrasound examination started.',
    data: { ultrasoundRequest },
  });
});

export const postCancelUltrasoundRequest = asyncHandler(async (req, res) => {
  const ultrasoundRequest = await cancelUltrasoundRequest(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Ultrasound request cancelled.',
    data: { ultrasoundRequest },
  });
});

export const postPrescription = asyncHandler(async (req, res) => {
  console.info('[OPD:Prescription] submit attempt', {
    actorId: String(req.user?._id || ''),
    role: req.user?.role,
    visitId: req.body?.visitId,
    prescriptionMethod: req.body?.prescriptionMethod,
    itemCount: Array.isArray(req.body?.items) ? req.body.items.length : 0,
    hasIdempotencyKey: Boolean(req.body?.idempotencyKey),
  });
  try {
    const data = await createPrescription(
      req.body,
      req.user,
      extractReqMeta(req)
    );
    console.info('[OPD:Prescription] submit success', {
      prescriptionNumber: data?.prescription?.prescriptionNumber,
      prescriptionStatus: data?.prescription?.prescriptionStatus,
      idempotentReplay: Boolean(data?.idempotentReplay),
      invoiceNumber: data?.invoice?.invoiceNumber || null,
    });
    return sendSuccess(res, {
      statusCode: data?.idempotentReplay ? 200 : 201,
      message: data?.idempotentReplay
        ? 'Prescription was already submitted.'
        : 'Digital prescription created and sent to Reception.',
      data,
    });
  } catch (err) {
    console.error('[OPD:Prescription] submit failed', {
      errorCode: err.errorCode || 'UNKNOWN',
      statusCode: err.statusCode || 500,
      visitId: req.body?.visitId,
      message: err.message,
    });
    throw err;
  }
});

export const getPrescriptionDraft = asyncHandler(async (req, res) => {
  const draft = await getVisitPrescriptionDraft(req.params.visitId);
  return sendSuccess(res, {
    message: 'Prescription draft retrieved.',
    data: { draft },
  });
});

export const getWorkspaceDraft = asyncHandler(async (req, res) => {
  const draft = await getConsultationWorkspaceDraft(req.params.visitId, req.user);
  return sendSuccess(res, {
    message: 'Consultation workspace draft retrieved.',
    data: { draft },
  });
});

export const putWorkspaceDraft = asyncHandler(async (req, res) => {
  const result = await saveConsultationWorkspaceDraft(req.params.visitId, req.body, req.user);
  return sendSuccess(res, {
    message: result.stale ? 'Newer draft already saved on server.' : 'Draft saved.',
    data: result,
  });
});

export const deleteWorkspaceDraftSection = asyncHandler(async (req, res) => {
  const draft = await clearConsultationWorkspaceDraftSection(
    req.params.visitId,
    req.params.section,
    req.user
  );
  return sendSuccess(res, {
    message: `Draft section "${req.params.section}" cleared.`,
    data: { draft },
  });
});

export const postPrescriptionDraft = asyncHandler(async (req, res) => {
  const draft = await savePrescriptionDraft(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: 'Prescription draft saved.',
    data: { draft },
  });
});

export const getPrescriptions = asyncHandler(async (req, res) => {
  const prescriptions = await listPrescriptions(req.query);
  return sendSuccess(res, {
    message: 'Prescriptions retrieved.',
    data: { prescriptions },
  });
});

export const getPrescriptionPdf = asyncHandler(async (req, res) => {
  const buffer = await generatePrescriptionPdfBuffer(req.params.id);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="prescription-${req.params.id}.pdf"`);
  return res.send(buffer);
});

export const postReturnVisitForPayment = asyncHandler(async (req, res) => {
  const data = await returnPatientToReceptionForPayment(
    req.params.visitId,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Patient returned to Reception with pending payment notification.',
    data,
  });
});

export const getUltrasoundTypes = asyncHandler(async (_req, res) => {
  const { types, services, defaultUltrasoundFee, currency, standardTemplates, clinicInfo } =
    await getUltrasoundClinicMeta();
  return sendSuccess(res, {
    message: 'Ultrasound examination types retrieved.',
    data: { types, services, defaultUltrasoundFee, currency, standardTemplates, clinicInfo },
  });
});

export const getOpdUltrasoundTemplates = asyncHandler(async (req, res) => {
  const templates = await listUltrasoundTemplates({
    activeOnly: true,
    examinationType: req.query.examinationType,
    q: req.query.q,
  });
  return sendSuccess(res, {
    message: 'Active ultrasound report templates retrieved.',
    data: { templates },
  });
});

export const getOpdUltrasoundTemplate = asyncHandler(async (req, res) => {
  const template = await getUltrasoundTemplateById(req.params.id, { activeOnly: true });
  return sendSuccess(res, {
    message: 'Ultrasound report template retrieved.',
    data: { template },
  });
});

export const getUltrasoundReports = asyncHandler(async (req, res) => {
  const reports = await listUltrasoundReports(req.query);
  return sendSuccess(res, {
    message: 'Ultrasound reports retrieved.',
    data: { reports },
  });
});

export const getUltrasoundReport = asyncHandler(async (req, res) => {
  const report = await getUltrasoundReportById(req.params.id);
  return sendSuccess(res, {
    message: 'Ultrasound report retrieved.',
    data: { report },
  });
});

export const postUltrasoundReport = asyncHandler(async (req, res) => {
  const report = await createUltrasoundReport(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message:
      report.reportStatus === 'FINALIZED'
        ? 'Ultrasound report finalized and saved.'
        : 'Ultrasound report saved as draft.',
    data: { report },
  });
});

export const patchUltrasoundReport = asyncHandler(async (req, res) => {
  const report = await updateUltrasoundReport(req.params.id, req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message:
      report.reportStatus === 'FINALIZED'
        ? 'Ultrasound report finalized.'
        : 'Ultrasound draft updated.',
    data: { report },
  });
});

export const postAmendUltrasoundReport = asyncHandler(async (req, res) => {
  const report = await amendUltrasoundReport(req.params.id, req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: 'Finalized ultrasound report amended with audit log.',
    data: { report },
  });
});

export const getUltrasoundReportPdf = asyncHandler(async (req, res) => {
  const buffer = await generateUltrasoundPdfBuffer(req.params.id);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="ultrasound-${req.params.id}.pdf"`);
  return res.send(buffer);
});

// Option A: Manual Digital Prescription Controllers
export const postManualDigitalDraft = asyncHandler(async (req, res) => {
  const data = await saveManualDigitalDraft(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: 'Manual digital prescription draft saved.',
    data,
  });
});

export const postApproveSendManualRx = asyncHandler(async (req, res) => {
  const data = await approveAndSendManualPrescription(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    statusCode: data.idempotentReplay ? 200 : 201,
    message: data.idempotentReplay
      ? 'Prescription already sent to Reception.'
      : 'Manual digital prescription approved and sent to Reception.',
    data,
  });
});

export const postManualPatientCopyRx = asyncHandler(async (req, res) => {
  const data = await issueManualPatientCopyPrescription(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: data.visitDischarged
      ? 'Manual prescription saved for patient and visit discharged.'
      : 'Manual prescription saved for patient (external pharmacy copy).',
    data,
  });
});

export const postRespondAlternativeRx = asyncHandler(async (req, res) => {
  const data = await createAlternativePrescriptionRevision(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Alternative prescription created and sent to Reception.',
    data,
  });
});

export const getPrescriptionHistory = asyncHandler(async (req, res) => {
  const data = await getPrescriptionFullHistory(req.params.id);
  return sendSuccess(res, {
    message: 'Prescription history retrieved.',
    data,
  });
});
