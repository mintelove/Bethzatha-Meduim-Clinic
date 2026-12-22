import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  listIncomingTransfers,
  getLatestTransferForVisit,
  acknowledgeTransfer,
  acknowledgeTransfersByVisit,
} from '../services/transfer.service.js';

export const getIncomingArrivals = asyncHandler(async (req, res) => {
  const data = await listIncomingTransfers({
    user: req.user,
    department: req.query.department || 'ALL',
    limit: req.query.limit ? Number(req.query.limit) : 25,
  });
  return sendSuccess(res, {
    message: 'Incoming patient arrivals retrieved.',
    data,
  });
});

export const getVisitLatestTransfer = asyncHandler(async (req, res) => {
  const transfer = await getLatestTransferForVisit(req.params.visitId, req.user);
  return sendSuccess(res, {
    message: 'Latest visit transfer retrieved.',
    data: { transfer },
  });
});

export const patchAcknowledgeTransfer = asyncHandler(async (req, res) => {
  const transfer = await acknowledgeTransfer(req.params.id, req.user);
  return sendSuccess(res, {
    message: 'Patient arrival acknowledged.',
    data: { transfer },
  });
});

export const postAcknowledgeVisitTransfers = asyncHandler(async (req, res) => {
  const acknowledgedCount = await acknowledgeTransfersByVisit(req.params.visitId, req.user);
  return sendSuccess(res, {
    message: 'Visit arrivals acknowledged.',
    data: { acknowledgedCount },
  });
});
