import { Router } from 'express';
import mongoose from 'mongoose';
import os from 'node:os';
import { ROLES } from '../config/constants.js';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeExactRoles } from '../middleware/rbac.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import AuditLog from '../models/AuditLog.js';
import BackupRecord from '../models/BackupRecord.js';
import { recordAuditLog } from '../services/audit.service.js';

const router = Router();

// Strictly limited to DEVELOPER only — invisible and inaccessible to Default Admin.
router.use(
  authenticate,
  requirePasswordChangeCompleted,
  authorizeExactRoles(ROLES.DEVELOPER)
);

router.get(
  '/status',
  asyncHandler(async (req, res) => {
    const db = mongoose.connection.db;
    let pingOk = false;
    let collectionStats = [];
    if (db) {
      try {
        await db.admin().ping();
        pingOk = true;
        const cols = await db.listCollections().toArray();
        const names = cols
          .map((c) => c.name)
          .filter((n) => !n.startsWith('system.'))
          .sort();
        collectionStats = await Promise.all(
          names.map(async (name) => ({
            collection: name,
            count: await db.collection(name).estimatedDocumentCount(),
          }))
        );
      } catch {
        pingOk = false;
      }
    }

    const latestBackup = await BackupRecord.findOne({})
      .sort({ createdAt: -1 })
      .select('backupNumber status totalDocuments sizeBytes createdAt lastVerifiedAt')
      .lean();

    await recordAuditLog({
      actor: req.user,
      action: 'DEVELOPER_STATUS_VIEWED',
      entityType: 'System',
      entityId: 'maintenance',
      reqMeta: { ip: req.ip, userAgent: req.get('user-agent') || '' },
    });

    return sendSuccess(res, {
      message: 'System maintenance diagnostics retrieved.',
      data: {
        service: 'betezata-medium-clinic-api',
        nodeVersion: process.version,
        platform: process.platform,
        uptimeSeconds: Math.round(process.uptime()),
        memoryMb: {
          rss: Math.round(process.memoryUsage().rss / (1024 * 1024)),
          heapUsed: Math.round(process.memoryUsage().heapUsed / (1024 * 1024)),
          totalSystemMb: Math.round(os.totalmem() / (1024 * 1024)),
        },
        database: {
          state: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
          pingOk,
          databaseName: mongoose.connection.name,
          collections: collectionStats,
        },
        latestBackup: latestBackup || null,
        dataScopeNotice:
          'Developer maintenance role is isolated from patient records, clinical notes, financial transactions, and password hashes.',
      },
    });
  })
);

router.get(
  '/audit',
  asyncHandler(async (_req, res) => {
    const logs = await AuditLog.find({
      action: {
        $in: [
          'DEVELOPER_ACCOUNT_PROVISIONED',
          'DEVELOPER_ACCESS_UPDATED',
          'DEVELOPER_STATUS_VIEWED',
          'BACKUP_CREATED',
          'BACKUP_RESTORE_VERIFIED',
          'BACKUP_RESTORED',
          'DATA_RESET_EXECUTED',
          'AUTH_LOGIN_SUCCESS',
          'AUTH_LOGIN_FAILED',
        ],
      },
    })
      .sort({ timestamp: -1 })
      .limit(50)
      .select('timestamp actorUsernameSnapshot actorRole action entityType status ipAddress')
      .lean();

    return sendSuccess(res, {
      message: 'Sanitized maintenance audit trail retrieved.',
      data: { logs },
    });
  })
);

export default router;
