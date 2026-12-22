import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  getLabDashboardSummary,
  listLabRequests,
  searchHistoricalLabReports,
  searchLabHistoryPatients,
  getLabRequestDetails,
  collectLabSample,
  startLabTesting,
  saveLabOrRadiologyResultDraft,
  generateLabResultInterpretation,
  finalizeLabRequestReport,
  amendFinalizedLabResult,
  listActiveOpdDoctors,
  generateLabReportPdfBuffer,
  createCategory,
  updateCategory,
  deleteCategory,
  createTestType,
  updateTestType,
  deleteTestType,
  getTestTypeTemplateHistory,
  returnLabRequestForPayment,
} from '../services/lab.service.js';

const extractReqMeta = (req) => ({
  ip: req.ip,
  userAgent: req.get('user-agent') || '',
});

export const getLabDashboard = asyncHandler(async (_req, res) => {
  const data = await getLabDashboardSummary();
  return sendSuccess(res, {
    message: 'Laboratory dashboard retrieved.',
    data,
  });
});

export const getRequests = asyncHandler(async (req, res) => {
  const result = await listLabRequests(req.query, req.user);
  return sendSuccess(res, {
    message: 'Laboratory requests retrieved.',
    data: {
      requests: result.requests,
      filterOptions: result.filterOptions,
    },
    meta: result.meta,
  });
});

export const getHistoricalReports = asyncHandler(async (req, res) => {
  const result = await searchHistoricalLabReports(req.query, req.user);
  return sendSuccess(res, {
    message: 'Historical diagnostic reports retrieved.',
    data: {
      reports: result.reports,
      filterOptions: result.filterOptions,
    },
    meta: result.meta,
  });
});

export const getHistoryPatients = asyncHandler(async (req, res) => {
  const data = await searchLabHistoryPatients(req.query, req.user);
  return sendSuccess(res, {
    message: 'Diagnostic history patients retrieved.',
    data,
  });
});

export const getRequestById = asyncHandler(async (req, res) => {
  const data = await getLabRequestDetails(req.params.id, req.user);
  return sendSuccess(res, {
    message: 'Laboratory request details retrieved.',
    data,
  });
});

export const getOpdDoctors = asyncHandler(async (_req, res) => {
  const doctors = await listActiveOpdDoctors();
  return sendSuccess(res, {
    message: 'Active OPD physicians retrieved.',
    data: { doctors },
  });
});

export const postCollectSample = asyncHandler(async (req, res) => {
  const labRequest = await collectLabSample(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Sample collected after payment verification.',
    data: { labRequest },
  });
});

export const postStartTesting = asyncHandler(async (req, res) => {
  const labRequest = await startLabTesting(
    req.params.id,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Laboratory testing started.',
    data: { labRequest },
  });
});

export const postSaveResult = asyncHandler(async (req, res) => {
  const result = await saveLabOrRadiologyResultDraft(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Test result draft saved.',
    data: { result },
  });
});

export const postFinalizeReport = asyncHandler(async (req, res) => {
  const labRequest = await finalizeLabRequestReport(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: labRequest.deliverySummaryText || 'Diagnostic report finalized and delivered to OPD.',
    data: { labRequest },
  });
});

export const postAmendResult = asyncHandler(async (req, res) => {
  const result = await amendFinalizedLabResult(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Finalized diagnostic result amended with audit trail.',
    data: { result },
  });
});

export const getReportPdf = asyncHandler(async (req, res) => {
  const pdfBuffer = await generateLabReportPdfBuffer(req.params.id);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `inline; filename="lab-report-${req.params.id}.pdf"`
  );
  return res.send(pdfBuffer);
});

export const postCategory = asyncHandler(async (req, res) => {
  const category = await createCategory(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Test category created.',
    data: { category },
  });
});

export const patchCategory = asyncHandler(async (req, res) => {
  const category = await updateCategory(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Test category updated.',
    data: { category },
  });
});

export const removeCategory = asyncHandler(async (req, res) => {
  const data = await deleteCategory(req.params.id, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: 'Test category deleted.',
    data,
  });
});

export const postTestType = asyncHandler(async (req, res) => {
  const test = await createTestType(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Test type created.',
    data: { test },
  });
});

export const patchTestType = asyncHandler(async (req, res) => {
  const test = await updateTestType(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Test type updated.',
    data: { test },
  });
});

export const removeTestType = asyncHandler(async (req, res) => {
  const data = await deleteTestType(req.params.id, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: 'Test type deleted.',
    data,
  });
});

export const postGenerateInterpretation = asyncHandler(async (req, res) => {
  const interpretation = await generateLabResultInterpretation(
    req.params.id,
    req.body,
    req.user
  );
  return sendSuccess(res, {
    message: 'Structured clinical interpretation draft generated for clinician review.',
    data: { interpretation },
  });
});

export const getTestTemplateHistory = asyncHandler(async (req, res) => {
  const data = await getTestTypeTemplateHistory(req.params.id);
  return sendSuccess(res, {
    message: 'Test template version history retrieved.',
    data,
  });
});

export const postReturnLabForPayment = asyncHandler(async (req, res) => {
  const data = await returnLabRequestForPayment(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Patient returned to Reception with pending laboratory payment notification.',
    data,
  });
});
