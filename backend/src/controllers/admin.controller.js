import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  getAdminComprehensiveDashboard,
  getFinancialReport,
  getOperationalReport,
  generateTablePdfBuffer,
  generateTableExcelBuffer,
  getClinicSettings,
  updateClinicSettings,
} from '../services/admin.service.js';
import {
  generateFinancialPdfBuffer,
  generateFinancialExcelBuffer,
  buildFinancialExportFilename,
} from '../services/financialExport.service.js';
import {
  createDatabaseBackup,
  listBackups,
  verifyAndTestRestoreBackup,
  getBackupDownloadBuffer,
} from '../services/backup.service.js';
import {
  listUltrasoundTemplates,
  getUltrasoundTemplateById,
  createUltrasoundTemplate,
  updateUltrasoundTemplate,
  toggleUltrasoundTemplateStatus,
} from '../services/ultrasoundTemplate.service.js';

const getReqMeta = (req) => ({
  ip: req.ip || '',
  userAgent: req.get('user-agent') || '',
});

export const getDashboard = asyncHandler(async (req, res) => {
  const dashboard = await getAdminComprehensiveDashboard(req.query);
  return sendSuccess(res, {
    message: 'Admin analytics dashboard loaded.',
    data: dashboard,
  });
});

export const getFinanceReport = asyncHandler(async (req, res) => {
  const report = await getFinancialReport(req.query);
  if (req.query.format === 'pdf') {
    const buffer = await generateFinancialPdfBuffer(report);
    const filename = buildFinancialExportFilename(report, 'pdf');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  }
  if (req.query.format === 'xlsx') {
    const buffer = await generateFinancialExcelBuffer(report);
    const filename = buildFinancialExportFilename(report, 'xlsx');
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  }
  return sendSuccess(res, {
    message: 'Financial report generated.',
    data: { report },
  });
});

export const getOpsReport = asyncHandler(async (req, res) => {
  const report = await getOperationalReport(req.query);
  if (req.query.format === 'pdf') {
    const buffer = await generateTablePdfBuffer(report);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${report.type.toLowerCase()}-report.pdf"`
    );
    return res.send(buffer);
  }
  if (req.query.format === 'xlsx') {
    const buffer = await generateTableExcelBuffer(report);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${report.type.toLowerCase()}-report.xlsx"`
    );
    return res.send(buffer);
  }
  return sendSuccess(res, {
    message: 'Operational report generated.',
    data: { report },
  });
});

export const getSettings = asyncHandler(async (_req, res) => {
  const settings = await getClinicSettings();
  return sendSuccess(res, {
    message: 'Clinic settings retrieved.',
    data: { settings },
  });
});

export const patchSettings = asyncHandler(async (req, res) => {
  const settings = await updateClinicSettings(req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'Clinic settings updated successfully.',
    data: { settings },
  });
});

export const getBackups = asyncHandler(async (_req, res) => {
  const data = await listBackups();
  return sendSuccess(res, {
    message: 'Backups retrieved.',
    data,
  });
});

export const postCreateBackup = asyncHandler(async (req, res) => {
  const backup = await createDatabaseBackup({
    actor: req.user,
    notes: req.body?.notes || '',
    reqMeta: getReqMeta(req),
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Database snapshot backup created.',
    data: { backup },
  });
});

export const postVerifyBackupRestore = asyncHandler(async (req, res) => {
  const verification = await verifyAndTestRestoreBackup(
    req.params.id,
    req.user,
    getReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Backup restoration verified cleanly.',
    data: verification,
  });
});

export const getBackupDownload = asyncHandler(async (req, res) => {
  const { fileName, buffer } = await getBackupDownloadBuffer(req.params.id);
  res.setHeader('Content-Type', 'application/gzip');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  return res.send(buffer);
});

export const getAdminUltrasoundTemplates = asyncHandler(async (req, res) => {
  const activeOnly = req.query.status === 'ACTIVE' ? true : undefined;
  let templates = await listUltrasoundTemplates({
    activeOnly: activeOnly || false,
    examinationType: req.query.examinationType,
    q: req.query.q,
  });
  if (req.query.status === 'INACTIVE') {
    templates = templates.filter((t) => !t.isActive);
  }
  return sendSuccess(res, {
    message: 'Ultrasound templates retrieved.',
    data: { templates },
  });
});

export const getAdminUltrasoundTemplate = asyncHandler(async (req, res) => {
  const template = await getUltrasoundTemplateById(req.params.id);
  return sendSuccess(res, {
    message: 'Ultrasound template retrieved.',
    data: { template },
  });
});

export const postAdminUltrasoundTemplate = asyncHandler(async (req, res) => {
  const template = await createUltrasoundTemplate(req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Ultrasound template created.',
    data: { template },
  });
});

export const patchAdminUltrasoundTemplate = asyncHandler(async (req, res) => {
  const template = await updateUltrasoundTemplate(req.params.id, req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'Ultrasound template updated cleanly.',
    data: { template },
  });
});

export const patchAdminUltrasoundTemplateStatus = asyncHandler(async (req, res) => {
  const template = await toggleUltrasoundTemplateStatus(
    req.params.id,
    req.body.isActive,
    req.user,
    getReqMeta(req)
  );
  return sendSuccess(res, {
    message: `Ultrasound template ${template.isActive ? 'activated' : 'deactivated'}.`,
    data: { template },
  });
});
