import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { queryAuditLogs } from '../services/audit.service.js';

export const getAuditLogs = asyncHandler(async (req, res) => {
  const result = await queryAuditLogs({ ...req.query, viewerRole: req.user?.role });
  return sendSuccess(res, {
    message: 'Audit logs retrieved.',
    data: { logs: result.items },
    meta: result.meta,
  });
});
