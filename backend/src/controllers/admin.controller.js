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
  previewBackupRestore,
  executeBackupRestore,
} from '../services/backup.service.js';
import {
  generateExcelBackupBuffer,
  generatePdfBackupReportBuffer,
} from '../services/backupExport.service.js';
import {
  getResetSummary,
  executeDataReset,
  getDeveloperAccessStatus,
  toggleDeveloperAccess,
} from '../services/dataManagement.service.js';
import {
  listUltrasoundTemplates,
  getUltrasoundTemplateById,
  createUltrasoundTemplate,
  updateUltrasoundTemplate,
  toggleUltrasoundTemplateStatus,
} from '../services/ultrasoundTemplate.service.js';
import {
  getExpiryNotificationSettings,
  updateExpiryNotificationSettings,
  resetExpiryNotificationSettings,
  getAdminExpiryAlerts,
} from '../services/expiryNotification.service.js';
import {
  getDrugStockProfitReport,
  auditAndMigrateDrugCostSnapshots,
} from '../services/drugStockProfit.service.js';
import {
  generateDrugStockProfitPdfBuffer,
  generateDrugStockProfitExcelBuffer,
  buildDrugStockProfitExportFilename,
} from '../services/drugStockProfitExport.service.js';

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
    const buffer = await generateFinancialPdfBuffer(report, {
      orientation: req.query.orientation,
      preparedBy: req.user?.displayName || req.user?.username || '',
    });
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
  const report = await getOperationalReport(req.query, req.user?.role);
  if (req.query.format === 'pdf') {
    const buffer = await generateTablePdfBuffer(report, {
      orientation: req.query.orientation,
      preparedBy: req.user?.displayName || req.user?.username || '',
    });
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

// Reset & Data Management
export const getDataResetSummary = asyncHandler(async (_req, res) => {
  const summary = await getResetSummary();
  return sendSuccess(res, {
    message: 'Data reset summary retrieved.',
    data: summary,
  });
});

export const postExecuteDataReset = asyncHandler(async (req, res) => {
  const result = await executeDataReset(req.body, req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: `Selected data reset completed cleanly. Safety backup: ${result.safetyBackupNumber}.`,
    data: result,
  });
});

// Developer Access Management
export const getAdminDeveloperStatus = asyncHandler(async (_req, res) => {
  const data = await getDeveloperAccessStatus();
  return sendSuccess(res, {
    message: 'Developer access status retrieved.',
    data,
  });
});

export const patchAdminDeveloperStatus = asyncHandler(async (req, res) => {
  const account = await toggleDeveloperAccess(
    req.params.id,
    req.body.isActive,
    req.user,
    getReqMeta(req)
  );
  return sendSuccess(res, {
    message: `Developer account ${account.isActive ? 'enabled' : 'disabled and sessions revoked'}.`,
    data: { account },
  });
});

// Backup Multi-Format Exports
export const getExportExcelBackup = asyncHandler(async (req, res) => {
  const buffer = await generateExcelBackupBuffer({ viewerRole: req.user?.role });
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="bethzatha-clinic-backup-${stamp}.xlsx"`
  );
  return res.send(buffer);
});

export const getExportPdfBackupReport = asyncHandler(async (req, res) => {
  const buffer = await generatePdfBackupReportBuffer({ viewerRole: req.user?.role });
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="bethzatha-clinic-backup-report-${stamp}.pdf"`
  );
  return res.send(buffer);
});

// Backup Restore Preview & Execute (Stored or Uploaded)
export const postPreviewBackupRestore = asyncHandler(async (req, res) => {
  const preview = await previewBackupRestore({
    backupId: req.params.id,
    mode: req.body?.mode,
    conflictPolicy: req.body?.conflictPolicy,
  });
  return sendSuccess(res, {
    message: 'Backup restoration preview generated.',
    data: preview,
  });
});

export const postPreviewUploadedBackupRestore = asyncHandler(async (req, res) => {
  const preview = await previewBackupRestore({
    archiveBase64: req.body?.archiveBase64,
    fileName: req.body?.fileName,
    mode: req.body?.mode,
    conflictPolicy: req.body?.conflictPolicy,
  });
  return sendSuccess(res, {
    message: 'Uploaded backup archive validated and previewed.',
    data: preview,
  });
});

export const postExecuteBackupRestore = asyncHandler(async (req, res) => {
  const result = await executeBackupRestore({
    backupId: req.params.id,
    mode: req.body?.mode,
    conflictPolicy: req.body?.conflictPolicy,
    password: req.body?.password,
    confirmPassword: req.body?.confirmPassword,
    confirmedDestructive: req.body?.confirmedDestructive,
    actor: req.user,
    reqMeta: getReqMeta(req),
  });
  return sendSuccess(res, {
    message: `Database restore (${result.mode}) completed successfully.`,
    data: result,
  });
});

export const postExecuteUploadedBackupRestore = asyncHandler(async (req, res) => {
  const result = await executeBackupRestore({
    archiveBase64: req.body?.archiveBase64,
    fileName: req.body?.fileName,
    mode: req.body?.mode,
    conflictPolicy: req.body?.conflictPolicy,
    password: req.body?.password,
    confirmPassword: req.body?.confirmPassword,
    confirmedDestructive: req.body?.confirmedDestructive,
    actor: req.user,
    reqMeta: getReqMeta(req),
  });
  return sendSuccess(res, {
    message: `Database restore (${result.mode}) from uploaded file completed successfully.`,
    data: result,
  });
});

export const getExpiryAlerts = asyncHandler(async (req, res) => {
  const data = await getAdminExpiryAlerts(req.query);
  return sendSuccess(res, {
    message: 'Drug expiry alerts retrieved.',
    data,
  });
});

export const getExpirySettings = asyncHandler(async (_req, res) => {
  const settings = await getExpiryNotificationSettings();
  return sendSuccess(res, {
    message: 'Expiry notification settings retrieved.',
    data: { settings },
  });
});

export const patchExpirySettings = asyncHandler(async (req, res) => {
  const settings = await updateExpiryNotificationSettings(
    req.body,
    req.user,
    getReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Expiry notification settings updated.',
    data: { settings },
  });
});

export const postResetExpirySettings = asyncHandler(async (req, res) => {
  const settings = await resetExpiryNotificationSettings(req.user, getReqMeta(req));
  return sendSuccess(res, {
    message: 'Expiry notification settings reset to default (2 Months).',
    data: { settings },
  });
});

// Admin-Only Profit Gain from Drug Stock Report & Legacy Cost Migration
export const getDrugStockProfit = asyncHandler(async (req, res) => {
  const report = await getDrugStockProfitReport(req.query);
  if (req.query.format === 'pdf') {
    const buffer = await generateDrugStockProfitPdfBuffer(report, {
      orientation: req.query.orientation,
      preparedBy: req.user?.displayName || req.user?.username || '',
    });
    const filename = buildDrugStockProfitExportFilename(report, 'pdf');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  }
  if (req.query.format === 'xlsx') {
    const buffer = await generateDrugStockProfitExcelBuffer(report);
    const filename = buildDrugStockProfitExportFilename(report, 'xlsx');
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  }
  return sendSuccess(res, {
    message: 'Profit Gain from Drug Stock report generated.',
    data: { report },
  });
});

export const postMigrateDrugCosts = asyncHandler(async (req, res) => {
  const result = await auditAndMigrateDrugCostSnapshots(
    { dryRun: req.body?.dryRun !== false },
    req.user,
    getReqMeta(req)
  );
  return sendSuccess(res, {
    message: result.dryRun
      ? 'Historical drug cost audit completed (dry run).'
      : `Historical drug cost migration completed (${result.backfilledCount} backfilled from verified purchases, ${result.markedMissingCount} marked missing cost).`,
    data: result,
  });
});
