import AuditLog from '../models/AuditLog.js';
import User from '../models/User.js';
import { ROLES } from '../config/constants.js';
import {
  resolveDateIntervals,
  buildDateIntervalsMongoClause,
} from '../utils/dateFilter.js';

const DEVELOPER_HIDDEN_ACTIONS = [
  'DEVELOPER_ACCOUNT_PROVISIONED',
  'DEVELOPER_ACCESS_UPDATED',
  'DEVELOPER_STATUS_VIEWED',
];

const SENSITIVE_KEYS = new Set([
  'password',
  'currentPassword',
  'newPassword',
  'temporaryPassword',
  'initialPassword',
  'passwordHash',
  'accessToken',
  'refreshToken',
  'token',
  'mongodbUri',
]);

export const redactSensitive = (obj) => {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(redactSensitive);
  const clean = {};
  for (const [key, val] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(key)) {
      clean[key] = '[REDACTED]';
    } else if (val && typeof val === 'object' && !(val instanceof Date)) {
      clean[key] = redactSensitive(val);
    } else {
      clean[key] = val;
    }
  }
  return clean;
};

export const recordAuditLog = async ({
  actor = null,
  actorUsernameSnapshot = null,
  actorRole = 'SYSTEM',
  action,
  entityType = 'User',
  entityId = null,
  targetUserId = null,
  status = 'SUCCESS',
  metadata = {},
  reqMeta = {},
}) => {
  return AuditLog.create({
    actorId: actor?._id || null,
    actorUsernameSnapshot: actor?.username || actorUsernameSnapshot || 'SYSTEM',
    actorRole: actor?.role || actorRole,
    action,
    entityType,
    entityId: entityId ? String(entityId) : null,
    targetUserId: targetUserId || null,
    status,
    metadata: redactSensitive(metadata),
    ipAddress: reqMeta?.ip || null,
    userAgent: reqMeta?.userAgent || null,
  });
};

export const queryAuditLogs = async ({
  action,
  entityType,
  status,
  actorId,
  targetUserId,
  preset,
  datePreset,
  date,
  singleDate,
  startDate,
  endDate,
  dateRanges,
  timezone,
  q,
  page = 1,
  limit = 25,
  viewerRole = null,
}) => {
  const filter = {};
  const andClauses = [];
  if (viewerRole !== ROLES.DEVELOPER) {
    andClauses.push({ actorRole: { $ne: ROLES.DEVELOPER } });
    andClauses.push({ action: { $nin: DEVELOPER_HIDDEN_ACTIONS } });

    const devUsers = await User.find({ role: ROLES.DEVELOPER }).select('_id').lean();
    if (devUsers.length > 0) {
      const devIds = devUsers.map((u) => u._id);
      const devIdStrings = devUsers.map((u) => String(u._id));
      andClauses.push({
        $and: [
          { targetUserId: { $nin: devIds } },
          { actorId: { $nin: devIds } },
        ],
      });
      if ((actorId && devIdStrings.includes(String(actorId))) || (targetUserId && devIdStrings.includes(String(targetUserId)))) {
        return {
          items: [],
          meta: { page, limit, total: 0, totalPages: 1 },
        };
      }
    }
  }
  if (action && action !== 'ALL') {
    filter.action = action;
  }
  if (entityType && entityType !== 'ALL') {
    filter.entityType = entityType;
  }
  if (status && status !== 'ALL') {
    filter.status = status;
  }
  if (actorId) {
    filter.actorId = actorId;
  }
  if (targetUserId) {
    filter.targetUserId = targetUserId;
  }
  const resolvedDates = resolveDateIntervals(
    { preset, datePreset, date, singleDate, startDate, endDate, dateRanges, timezone },
    { defaultPreset: null }
  );
  const dateClause = buildDateIntervalsMongoClause(resolvedDates, ['timestamp']);
  if (dateClause) {
    andClauses.push(dateClause);
  }
  if (q) {
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    andClauses.push({
      $or: [
        { actorUsernameSnapshot: regex },
        { action: regex },
        { entityType: regex },
        { entityId: regex },
      ],
    });
  }
  if (andClauses.length === 1) {
    Object.assign(filter, andClauses[0]);
  } else if (andClauses.length > 1) {
    filter.$and = andClauses;
  }

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(limit)
      .populate('actorId', 'username displayName role')
      .populate('targetUserId', 'username displayName role')
      .lean(),
    AuditLog.countDocuments(filter),
  ]);

  return {
    items,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};
