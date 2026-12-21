import { getDatabaseStatus } from '../config/db.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const getHealthStatus = asyncHandler(async (_req, res) => {
  const db = await getDatabaseStatus();
  const statusCode = db.connected ? 200 : 503;

  return sendSuccess(res, {
    statusCode,
    message: db.connected
      ? 'Bethzatha Medium Clinic API is healthy.'
      : 'API running, database disconnected.',
    data: {
      service: 'betezata-medium-clinic-api',
      version: 'v1',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      database: db,
    },
  });
});
