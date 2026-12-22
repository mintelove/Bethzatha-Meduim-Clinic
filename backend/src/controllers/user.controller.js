import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  listUsers,
  getUserDetails,
  createUser,
  updateUser,
  renameUsername,
  updateUserStatus,
  resetUserPassword,
} from '../services/user.service.js';

const extractReqMeta = (req) => ({
  ip: req.ip,
  userAgent: req.get('user-agent') || '',
});

export const getUsers = asyncHandler(async (req, res) => {
  const result = await listUsers(req.query, req.user);
  return sendSuccess(res, {
    message: 'Users retrieved successfully.',
    data: {
      users: result.users,
      summary: result.summary,
    },
    meta: result.meta,
  });
});

export const getUserById = asyncHandler(async (req, res) => {
  const data = await getUserDetails(req.params.id, req.user);
  return sendSuccess(res, {
    message: 'User details retrieved.',
    data,
  });
});

export const postUser = asyncHandler(async (req, res) => {
  const user = await createUser(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'User account created successfully.',
    data: { user },
  });
});

export const patchUser = asyncHandler(async (req, res) => {
  const user = await updateUser(req.params.id, req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    message: 'User account updated successfully.',
    data: { user },
  });
});

export const patchUserRename = asyncHandler(async (req, res) => {
  const user = await renameUsername(
    req.params.id,
    req.body.newUsername,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Username updated successfully.',
    data: { user },
  });
});

export const patchUserStatus = asyncHandler(async (req, res) => {
  const user = await updateUserStatus(
    req.params.id,
    req.body.isActive,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: `User account ${req.body.isActive ? 'activated' : 'deactivated'}.`,
    data: { user },
  });
});

export const postUserResetPassword = asyncHandler(async (req, res) => {
  const result = await resetUserPassword(
    req.params.id,
    req.body,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    message: 'Password reset successfully. User must change password on next login.',
    data: result,
  });
});
