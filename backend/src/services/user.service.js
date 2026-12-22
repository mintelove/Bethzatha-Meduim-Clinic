import crypto from 'node:crypto';
import argon2 from 'argon2';
import User from '../models/User.js';
import AuditLog from '../models/AuditLog.js';
import { ROLES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { recordAuditLog } from './audit.service.js';

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const generateTemporaryPassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(10);
  let pwd = 'Bmc';
  for (let i = 0; i < 8; i += 1) {
    pwd += chars[bytes[i] % chars.length];
  }
  return `${pwd}9`;
};

const ensureLastAdminProtected = async (targetUser, { nextRole, nextIsActive }) => {
  if (targetUser.role !== ROLES.SYSTEM_ADMIN) return;

  const losingAdminRole = nextRole !== undefined && nextRole !== ROLES.SYSTEM_ADMIN;
  const deactivatingAdmin = nextIsActive === false && targetUser.isActive;

  if (targetUser.isInitialAccount && losingAdminRole) {
    throw new ApiError(
      409,
      'INITIAL_ADMIN_ROLE_PROTECTED',
      'Initial System Admin account cannot lose the System Admin role.'
    );
  }

  if (losingAdminRole || deactivatingAdmin) {
    const otherActiveAdmins = await User.countDocuments({
      _id: { $ne: targetUser._id },
      role: ROLES.SYSTEM_ADMIN,
      isActive: true,
    });

    if (otherActiveAdmins === 0) {
      throw new ApiError(
        409,
        'LAST_ADMIN_PROTECTED',
        'Cannot deactivate or demote the last active System Administrator.'
      );
    }
  }
};

const isDeveloperActor = (actor) => actor?.role === ROLES.DEVELOPER;

const assertCanAccessUserTarget = (targetUser, actor) => {
  if (!targetUser) {
    throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
  }
  if (targetUser.role === ROLES.DEVELOPER && !isDeveloperActor(actor)) {
    // Return identical 404 so Default Admin cannot discover or probe Developer accounts
    throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
  }
};

export const listUsers = async ({ q, role, status, page = 1, limit = 20 }, actor = null) => {
  const viewerIsDev = isDeveloperActor(actor);
  const filter = {};
  const summaryBase = viewerIsDev ? {} : { role: { $ne: ROLES.DEVELOPER } };

  if (!viewerIsDev) {
    if (role === ROLES.DEVELOPER) {
      return {
        users: [],
        summary: { totalAll: 0, activeCount: 0, inactiveCount: 0 },
        meta: { page, limit, total: 0, totalPages: 1 },
      };
    }
    filter.role = { $ne: ROLES.DEVELOPER };
  }

  if (q) {
    const regex = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ username: regex }, { displayName: regex }, { department: regex }];
  }
  if (role && role !== 'ALL') {
    filter.role = role;
  }
  if (status === 'ACTIVE') {
    filter.isActive = true;
  } else if (status === 'INACTIVE') {
    filter.isActive = false;
  }

  const skip = (page - 1) * limit;
  const [users, total, activeCount, inactiveCount] = await Promise.all([
    User.find(filter).sort({ createdAt: 1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
    User.countDocuments({ ...summaryBase, isActive: true }),
    User.countDocuments({ ...summaryBase, isActive: false }),
  ]);

  return {
    users: users.map((u) => u.toJSON()),
    summary: {
      totalAll: activeCount + inactiveCount,
      activeCount,
      inactiveCount,
    },
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

export const getUserDetails = async (userId, actor = null) => {
  const viewerIsDev = isDeveloperActor(actor);
  const user = await User.findById(userId)
    .populate('createdBy', 'username displayName')
    .populate('updatedBy', 'username displayName');

  assertCanAccessUserTarget(user, actor);

  const logFilter = {
    $or: [{ targetUserId: user._id }, { actorId: user._id }],
    ...(viewerIsDev
      ? {}
      : {
          actorRole: { $ne: ROLES.DEVELOPER },
          action: {
            $nin: [
              'DEVELOPER_ACCOUNT_PROVISIONED',
              'DEVELOPER_ACCESS_UPDATED',
              'DEVELOPER_STATUS_VIEWED',
            ],
          },
        }),
  };

  const recentLogs = await AuditLog.find(logFilter)
    .sort({ timestamp: -1 })
    .limit(15)
    .lean();

  return {
    user: user.toJSON(),
    recentLogs,
  };
};

export const createUser = async (payload, actor, reqMeta = {}) => {
  if (payload.role === ROLES.DEVELOPER && !isDeveloperActor(actor)) {
    throw new ApiError(403, 'FORBIDDEN_ROLE', 'You do not have permission to create this role.');
  }
  const normalized = payload.username.trim().toLowerCase();
  const duplicate = await User.findOne({ usernameNormalized: normalized });
  if (duplicate) {
    throw new ApiError(409, 'DUPLICATE_USERNAME', 'Username is already in use.');
  }

  const passwordHash = await argon2.hash(payload.initialPassword, {
    type: argon2.argon2id,
  });

  const user = await User.create({
    username: payload.username.trim(),
    usernameNormalized: normalized,
    displayName: payload.displayName.trim(),
    passwordHash,
    role: payload.role,
    department: payload.department?.trim() || '',
    isActive: payload.isActive ?? true,
    mustChangePassword: true,
    isInitialAccount: false,
    createdBy: actor._id,
    updatedBy: actor._id,
  });

  await recordAuditLog({
    actor,
    action: 'USER_CREATED',
    entityType: 'User',
    entityId: user._id,
    targetUserId: user._id,
    metadata: {
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      isActive: user.isActive,
    },
    reqMeta,
  });

  return user.toJSON();
};

export const renameUsername = async (userId, newUsername, actor, reqMeta = {}) => {
  const user = await User.findById(userId);
  assertCanAccessUserTarget(user, actor);

  const trimmed = newUsername.trim();
  const normalized = trimmed.toLowerCase();

  if (normalized !== user.usernameNormalized) {
    const conflict = await User.findOne({
      usernameNormalized: normalized,
      _id: { $ne: user._id },
    });
    if (conflict) {
      throw new ApiError(409, 'DUPLICATE_USERNAME', 'Username is already in use.');
    }
  }

  const oldUsername = user.username;
  if (oldUsername === trimmed) {
    return user.toJSON();
  }

  user.username = trimmed;
  user.usernameNormalized = normalized;
  user.updatedBy = actor._id;
  await user.save();

  await recordAuditLog({
    actor,
    action: 'USER_RENAMED',
    entityType: 'User',
    entityId: user._id,
    targetUserId: user._id,
    metadata: {
      oldUsername,
      newUsername: user.username,
      preservedUserId: user._id.toString(),
      role: user.role,
    },
    reqMeta,
  });

  return user.toJSON();
};

export const updateUser = async (userId, payload, actor, reqMeta = {}) => {
  const user = await User.findById(userId);
  assertCanAccessUserTarget(user, actor);

  if (payload.role === ROLES.DEVELOPER && !isDeveloperActor(actor)) {
    throw new ApiError(403, 'FORBIDDEN_ROLE', 'You do not have permission to assign this role.');
  }

  if (
    payload.isActive === false &&
    user._id.toString() === actor._id.toString()
  ) {
    throw new ApiError(
      400,
      'SELF_DEACTIVATION_BLOCKED',
      'You cannot deactivate your own active administrator account.'
    );
  }

  await ensureLastAdminProtected(user, {
    nextRole: payload.role,
    nextIsActive: payload.isActive,
  });

  const changes = {};

  if (payload.username !== undefined && payload.username.trim() !== user.username) {
    const trimmed = payload.username.trim();
    const normalized = trimmed.toLowerCase();
    const conflict = await User.findOne({
      usernameNormalized: normalized,
      _id: { $ne: user._id },
    });
    if (conflict) {
      throw new ApiError(409, 'DUPLICATE_USERNAME', 'Username is already in use.');
    }
    changes.username = { from: user.username, to: trimmed };
    user.username = trimmed;
    user.usernameNormalized = normalized;
  }

  if (
    payload.displayName !== undefined &&
    payload.displayName.trim() !== user.displayName
  ) {
    changes.displayName = { from: user.displayName, to: payload.displayName.trim() };
    user.displayName = payload.displayName.trim();
  }

  if (payload.department !== undefined && payload.department.trim() !== user.department) {
    changes.department = { from: user.department, to: payload.department.trim() };
    user.department = payload.department.trim();
  }

  if (payload.role !== undefined && payload.role !== user.role) {
    changes.role = { from: user.role, to: payload.role };
    user.role = payload.role;
    user.tokenVersion += 1;
  }

  if (payload.isActive !== undefined && payload.isActive !== user.isActive) {
    changes.isActive = { from: user.isActive, to: payload.isActive };
    user.isActive = payload.isActive;
    if (!payload.isActive) {
      user.tokenVersion += 1;
    }
  }

  if (Object.keys(changes).length === 0) {
    return user.toJSON();
  }

  user.updatedBy = actor._id;
  await user.save();

  if (changes.username) {
    await recordAuditLog({
      actor,
      action: 'USER_RENAMED',
      entityType: 'User',
      entityId: user._id,
      targetUserId: user._id,
      metadata: {
        oldUsername: changes.username.from,
        newUsername: changes.username.to,
      },
      reqMeta,
    });
  }
  if (changes.displayName) {
    await recordAuditLog({
      actor,
      action: 'USER_DISPLAY_NAME_CHANGED',
      entityType: 'User',
      entityId: user._id,
      targetUserId: user._id,
      metadata: changes.displayName,
      reqMeta,
    });
  }
  if (changes.role) {
    await recordAuditLog({
      actor,
      action: 'USER_ROLE_CHANGED',
      entityType: 'User',
      entityId: user._id,
      targetUserId: user._id,
      metadata: changes.role,
      reqMeta,
    });
  }
  if (changes.isActive) {
    await recordAuditLog({
      actor,
      action: changes.isActive.to ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      entityType: 'User',
      entityId: user._id,
      targetUserId: user._id,
      metadata: { username: user.username },
      reqMeta,
    });
  }
  if (changes.department && Object.keys(changes).length === 1) {
    await recordAuditLog({
      actor,
      action: 'USER_UPDATED',
      entityType: 'User',
      entityId: user._id,
      targetUserId: user._id,
      metadata: { department: changes.department },
      reqMeta,
    });
  }

  return user.toJSON();
};

export const updateUserStatus = async (userId, isActive, actor, reqMeta = {}) => {
  return updateUser(userId, { isActive }, actor, reqMeta);
};

export const resetUserPassword = async (
  userId,
  { temporaryPassword, generateTemporary },
  actor,
  reqMeta = {}
) => {
  const user = await User.findById(userId);
  assertCanAccessUserTarget(user, actor);

  const nextTempPassword = generateTemporary
    ? generateTemporaryPassword()
    : temporaryPassword;

  user.passwordHash = await argon2.hash(nextTempPassword, {
    type: argon2.argon2id,
  });
  user.mustChangePassword = true;
  user.tokenVersion += 1;
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  user.updatedBy = actor._id;
  await user.save();

  await recordAuditLog({
    actor,
    action: 'USER_PASSWORD_RESET',
    entityType: 'User',
    entityId: user._id,
    targetUserId: user._id,
    metadata: {
      username: user.username,
      mustChangePassword: true,
      generated: Boolean(generateTemporary),
    },
    reqMeta,
  });

  return {
    user: user.toJSON(),
    temporaryPassword: generateTemporary ? nextTempPassword : null,
  };
};
