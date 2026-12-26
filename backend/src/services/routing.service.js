import mongoose from 'mongoose';
import User from '../models/User.js';
import PatientVisit from '../models/PatientVisit.js';
import LaboratoryRequest from '../models/LaboratoryRequest.js';
import UltrasoundRequest from '../models/UltrasoundRequest.js';
import PatientTransferEvent from '../models/PatientTransferEvent.js';
import { ROLES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';

const isValidObjectId = (val) =>
  Boolean(val && mongoose.Types.ObjectId.isValid(String(val)) && /^[a-f\d]{24}$/i.test(String(val)));

const formatUser = (u, department) => {
  if (!u) return null;
  const displayName = u.displayName || u.username || 'User';
  return {
    _id: String(u._id),
    username: u.username || '',
    displayName,
    role: u.role,
    department: department || roleToDepartment(u.role),
    isActive: u.isActive !== false,
  };
};

export const roleToDepartment = (role) => {
  switch (role) {
    case ROLES.OPD_DOCTOR:
      return 'OPD';
    case ROLES.LABORATORY:
      return 'LABORATORY';
    case ROLES.RECEPTIONIST:
      return 'RECEPTION';
    case ROLES.SYSTEM_ADMIN:
      return 'ADMIN';
    default:
      return 'SYSTEM';
  }
};

/**
 * Loads all active non-DEVELOPER accounts grouped cleanly by role/department.
 * Default Admin (SYSTEM_ADMIN) is ALWAYS kept separate from department lists and
 * NEVER confused with DEVELOPER (which is strictly excluded).
 */
export const getActiveAccountDirectory = async () => {
  const users = await User.find({
    role: { $in: [ROLES.OPD_DOCTOR, ROLES.LABORATORY, ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN] },
    isActive: true,
  })
    .select('_id username displayName role isActive createdAt')
    .sort({ createdAt: 1, displayName: 1, username: 1 })
    .lean();

  const opd = [];
  const lab = [];
  const radiology = [];
  const reception = [];
  let defaultAdmin = null;
  const admins = [];

  for (const u of users) {
    if (u.role === ROLES.DEVELOPER) continue;
    if (u.role === ROLES.OPD_DOCTOR) {
      opd.push(formatUser(u, 'OPD'));
    } else if (u.role === ROLES.LABORATORY) {
      lab.push(formatUser(u, 'LABORATORY'));
      // In Bethzatha schema, LABORATORY accounts cover both Lab and Radiology/Imaging
      radiology.push(formatUser(u, 'RADIOLOGY'));
    } else if (u.role === ROLES.RECEPTIONIST) {
      reception.push(formatUser(u, 'RECEPTION'));
    } else if (u.role === ROLES.SYSTEM_ADMIN) {
      const formatted = formatUser(u, 'ADMIN');
      admins.push(formatted);
      if (!defaultAdmin) {
        defaultAdmin = {
          ...formatted,
          isDefaultAdmin: true,
        };
      }
    }
  }

  const byName = (a, b) => a.displayName.localeCompare(b.displayName);
  opd.sort(byName);
  lab.sort(byName);
  radiology.sort(byName);
  reception.sort(byName);

  return {
    opd,
    lab,
    radiology,
    reception,
    defaultAdmin,
    admins,
  };
};

/**
 * Resolves the exact original sender account for a given visit/request/entity.
 * Always excludes DEVELOPER accounts from public recipient options.
 */
export const resolveOriginalSender = async ({
  visitId = null,
  requestId = null,
  entityType = '',
  workflow = '',
} = {}) => {
  let candidateUserId = null;
  let sourceKind = '';
  let originalRequestingOpdId = null;

  if (isValidObjectId(requestId)) {
    if (entityType === 'UltrasoundRequest' || workflow === 'RADIOLOGY_TO_OPD') {
      const usReq = await UltrasoundRequest.findById(requestId)
        .select('requestedBy originalSenderUserId visitId')
        .lean();
      if (usReq) {
        candidateUserId = usReq.originalSenderUserId || usReq.requestedBy || null;
        originalRequestingOpdId = usReq.requestedBy || candidateUserId;
        sourceKind = 'ULTRASOUND_REQUEST';
        if (!visitId && usReq.visitId) visitId = String(usReq.visitId);
      }
    }
    if (!candidateUserId) {
      const labReq = await LaboratoryRequest.findById(requestId)
        .select('orderedByDoctorId originalSenderUserId visitId')
        .lean();
      if (labReq) {
        candidateUserId = labReq.originalSenderUserId || labReq.orderedByDoctorId || null;
        originalRequestingOpdId = labReq.orderedByDoctorId || candidateUserId;
        sourceKind = 'LAB_REQUEST';
        if (!visitId && labReq.visitId) visitId = String(labReq.visitId);
      }
    }
  }

  if (!candidateUserId && isValidObjectId(visitId)) {
    const visit = await PatientVisit.findById(visitId)
      .select('originalSenderUserId registeredBy assignedDoctorId')
      .lean();
    if (visit) {
      if (workflow === 'LAB_TO_OPD' || workflow === 'RADIOLOGY_TO_OPD') {
        const latestLab = await LaboratoryRequest.findOne({ visitId })
          .sort({ createdAt: -1 })
          .select('orderedByDoctorId originalSenderUserId')
          .lean();
        candidateUserId =
          latestLab?.originalSenderUserId ||
          latestLab?.orderedByDoctorId ||
          visit.assignedDoctorId ||
          null;
        originalRequestingOpdId = candidateUserId;
        sourceKind = 'VISIT_OPD_REQUESTER';
      } else {
        // Default for Reception return: look at earliest Reception -> OPD transfer or visit.originalSenderUserId / registeredBy
        const regTransfer = await PatientTransferEvent.findOne({
          visitId,
          fromDepartment: 'RECEPTION',
          toDepartment: 'OPD',
          fromUserId: { $ne: null },
        })
          .sort({ transferredAt: 1 })
          .select('fromUserId originalSenderUserId')
          .lean();

        candidateUserId =
          regTransfer?.originalSenderUserId ||
          regTransfer?.fromUserId ||
          visit.originalSenderUserId ||
          visit.registeredBy ||
          null;
        originalRequestingOpdId = visit.assignedDoctorId || null;
        sourceKind = 'VISIT_RECEPTION_SENDER';
      }
    }
  }

  if (!isValidObjectId(candidateUserId)) {
    return { originalSender: null, originalRequestingOpdId: originalRequestingOpdId ? String(originalRequestingOpdId) : null };
  }

  const user = await User.findOne({
    _id: candidateUserId,
    role: { $ne: ROLES.DEVELOPER },
    isActive: true,
  })
    .select('_id username displayName role isActive')
    .lean();

  if (!user) {
    return { originalSender: null, originalRequestingOpdId: originalRequestingOpdId ? String(originalRequestingOpdId) : null };
  }

  return {
    originalSender: {
      ...formatUser(user, roleToDepartment(user.role)),
      sourceKind,
    },
    originalRequestingOpdId: originalRequestingOpdId ? String(originalRequestingOpdId) : null,
  };
};

/**
 * Returns structured, deduplicated, workflow-scoped dropdown options from live DB users.
 * Default Admin is ALWAYS included separately in every applicable workflow.
 */
export const getRecipientDirectoryForWorkflow = async ({
  workflow = 'GENERAL_FORWARD',
  visitId = null,
  requestId = null,
  entityType = '',
} = {}) => {
  const wf = String(workflow || 'GENERAL_FORWARD').toUpperCase();
  const dir = await getActiveAccountDirectory();
  const { originalSender, originalRequestingOpdId } = await resolveOriginalSender({
    visitId,
    requestId,
    entityType,
    workflow: wf,
  });

  const options = [];
  const seenKeys = new Set();

  const pushOpt = (opt) => {
    if (!opt || seenKeys.has(opt.value)) return;
    seenKeys.add(opt.value);
    options.push(opt);
  };

  if (originalSender && ['LAB_TO_OPD', 'RADIOLOGY_TO_OPD', 'OPD_TO_RECEPTION', 'GENERAL_FORWARD'].includes(wf)) {
    pushOpt({
      value: `RETURN_TO_SENDER:${originalSender._id}`,
      mode: 'RETURN_TO_SENDER',
      userId: originalSender._id,
      role: originalSender.role,
      department: originalSender.department,
      label: `Return to Original Sender — ${originalSender.displayName}`,
      group: 'Original Sender',
      isOriginalSender: true,
      isDefaultAdmin: false,
    });
  }

  const addOpdOptions = () => {
    pushOpt({
      value: 'ALL_OPD',
      mode: 'ALL_OPD',
      userId: null,
      role: ROLES.OPD_DOCTOR,
      department: 'OPD',
      label: `All OPD (${dir.opd.length})`,
      group: 'OPD Department',
      isOriginalSender: false,
      isDefaultAdmin: false,
    });
    for (const u of dir.opd) {
      pushOpt({
        value: `USER:${u._id}`,
        mode: 'SPECIFIC_USER',
        userId: u._id,
        role: u.role,
        department: 'OPD',
        label: u.displayName,
        subLabel: u.username,
        group: 'OPD Department',
        isOriginalSender: false,
        isDefaultAdmin: false,
      });
    }
  };

  const addLabOptions = () => {
    pushOpt({
      value: 'ALL_LAB',
      mode: 'ALL_LAB',
      userId: null,
      role: ROLES.LABORATORY,
      department: 'LABORATORY',
      label: `All Lab (${dir.lab.length})`,
      group: 'Laboratory Department',
      isOriginalSender: false,
      isDefaultAdmin: false,
    });
    for (const u of dir.lab) {
      pushOpt({
        value: `USER:${u._id}`,
        mode: 'SPECIFIC_USER',
        userId: u._id,
        role: u.role,
        department: 'LABORATORY',
        label: `${u.displayName}`,
        subLabel: u.username,
        group: 'Laboratory Department',
        isOriginalSender: false,
        isDefaultAdmin: false,
      });
    }
  };

  const addRadiologyOptions = () => {
    pushOpt({
      value: 'ALL_RADIOLOGY',
      mode: 'ALL_RADIOLOGY',
      userId: null,
      role: ROLES.LABORATORY,
      department: 'RADIOLOGY',
      label: `All Radiology (${dir.radiology.length})`,
      group: 'Radiology Department',
      isOriginalSender: false,
      isDefaultAdmin: false,
    });
    for (const u of dir.radiology) {
      pushOpt({
        value: `RAD_USER:${u._id}`,
        mode: 'SPECIFIC_USER',
        userId: u._id,
        role: u.role,
        department: 'RADIOLOGY',
        label: `${u.displayName}`,
        subLabel: u.username,
        group: 'Radiology Department',
        isOriginalSender: false,
        isDefaultAdmin: false,
      });
    }
  };

  const addReceptionOptions = () => {
    pushOpt({
      value: 'ALL_RECEPTION',
      mode: 'ALL_RECEPTION',
      userId: null,
      role: ROLES.RECEPTIONIST,
      department: 'RECEPTION',
      label: `All Receptionist (${dir.reception.length})`,
      group: 'Reception Department',
      isOriginalSender: false,
      isDefaultAdmin: false,
    });
    for (const u of dir.reception) {
      pushOpt({
        value: `USER:${u._id}`,
        mode: 'SPECIFIC_USER',
        userId: u._id,
        role: u.role,
        department: 'RECEPTION',
        label: u.displayName,
        subLabel: u.username,
        group: 'Reception Department',
        isOriginalSender: false,
        isDefaultAdmin: false,
      });
    }
  };

  if (wf === 'REGISTRATION_TO_OPD' || wf === 'OPD_DISPATCH') {
    addOpdOptions();
    addReceptionOptions();
  } else if (wf === 'OPD_TO_LAB') {
    addLabOptions();
    addRadiologyOptions();
  } else if (wf === 'OPD_TO_RADIOLOGY') {
    addRadiologyOptions();
  } else if (wf === 'LAB_TO_OPD' || wf === 'RADIOLOGY_TO_OPD') {
    addOpdOptions();
  } else if (wf === 'OPD_TO_RECEPTION') {
    addReceptionOptions();
  } else {
    addOpdOptions();
    addLabOptions();
    addRadiologyOptions();
    addReceptionOptions();
  }

  // ALWAYS append Default Admin separately (never Developer Admin)
  if (dir.defaultAdmin) {
    pushOpt({
      value: `DEFAULT_ADMIN:${dir.defaultAdmin._id}`,
      mode: 'DEFAULT_ADMIN',
      userId: dir.defaultAdmin._id,
      role: ROLES.SYSTEM_ADMIN,
      department: 'ADMIN',
      label: `Default Admin — ${dir.defaultAdmin.displayName}`,
      subLabel: dir.defaultAdmin.username,
      group: 'Administration',
      isOriginalSender: false,
      isDefaultAdmin: true,
    });
  }

  return {
    workflow: wf,
    originalSender,
    originalRequestingOpdId,
    defaultAdmin: dir.defaultAdmin,
    groups: {
      opd: dir.opd,
      lab: dir.lab,
      radiology: dir.radiology,
      reception: dir.reception,
    },
    options,
  };
};

/**
 * Validates and resolves the target user(s) + department/role metadata for any backend transfer.
 * Strictly enforces active non-DEVELOPER DB users on the backend (never trusts frontend labels).
 */
export const resolveRoutingTargets = async ({
  mode = 'ALL_OPD',
  targetUserId = null,
  department = null,
  visitId = null,
  requestId = null,
  entityType = '',
  workflow = '',
} = {}) => {
  const normalizedMode = String(mode || '').toUpperCase();
  const dir = await getActiveAccountDirectory();
  const { originalSender, originalRequestingOpdId } = await resolveOriginalSender({
    visitId,
    requestId,
    entityType,
    workflow,
  });

  if (normalizedMode === 'RETURN_TO_SENDER') {
    if (!originalSender) {
      throw new ApiError(
        400,
        'ORIGINAL_SENDER_UNAVAILABLE',
        'Original sender account could not be found or is inactive. Choose another active recipient.'
      );
    }
    return {
      mode: 'RETURN_TO_SENDER',
      isBroadcast: false,
      toRole: originalSender.role,
      toDepartment: originalSender.department,
      toUserId: originalSender._id,
      targetUsers: [originalSender],
      originalSenderUserId: originalSender._id,
      originalRequestingOpdId: originalRequestingOpdId || null,
      routingStatus: 'RETURNED',
    };
  }

  if (normalizedMode === 'DEFAULT_ADMIN') {
    if (!dir.defaultAdmin) {
      throw new ApiError(400, 'DEFAULT_ADMIN_UNAVAILABLE', 'No active Default Admin account is configured.');
    }
    return {
      mode: 'DEFAULT_ADMIN',
      isBroadcast: false,
      toRole: ROLES.SYSTEM_ADMIN,
      toDepartment: department || 'OPD',
      toUserId: dir.defaultAdmin._id,
      targetUsers: [dir.defaultAdmin],
      originalSenderUserId: originalSender?._id || null,
      originalRequestingOpdId: originalRequestingOpdId || null,
      routingStatus: 'SENT',
    };
  }

  if (normalizedMode === 'ALL_OPD' || normalizedMode === 'ALL') {
    return {
      mode: 'ALL_OPD',
      isBroadcast: true,
      toRole: ROLES.OPD_DOCTOR,
      toDepartment: 'OPD',
      toUserId: null,
      targetUsers: [...dir.opd, ...(dir.defaultAdmin ? [dir.defaultAdmin] : [])],
      originalSenderUserId: originalSender?._id || null,
      originalRequestingOpdId: originalRequestingOpdId || null,
      routingStatus: 'BROADCAST',
    };
  }

  if (normalizedMode === 'ALL_LAB') {
    return {
      mode: 'ALL_LAB',
      isBroadcast: true,
      toRole: ROLES.LABORATORY,
      toDepartment: 'LABORATORY',
      toUserId: null,
      targetUsers: dir.lab,
      originalSenderUserId: originalSender?._id || null,
      originalRequestingOpdId: originalRequestingOpdId || null,
      routingStatus: 'BROADCAST',
    };
  }

  if (normalizedMode === 'ALL_RADIOLOGY') {
    return {
      mode: 'ALL_RADIOLOGY',
      isBroadcast: true,
      toRole: ROLES.LABORATORY,
      toDepartment: 'RADIOLOGY',
      toUserId: null,
      targetUsers: dir.radiology,
      originalSenderUserId: originalSender?._id || null,
      originalRequestingOpdId: originalRequestingOpdId || null,
      routingStatus: 'BROADCAST',
    };
  }

  if (normalizedMode === 'ALL_RECEPTION') {
    return {
      mode: 'ALL_RECEPTION',
      isBroadcast: true,
      toRole: ROLES.RECEPTIONIST,
      toDepartment: 'RECEPTION',
      toUserId: null,
      targetUsers: dir.reception,
      originalSenderUserId: originalSender?._id || null,
      originalRequestingOpdId: originalRequestingOpdId || null,
      routingStatus: 'BROADCAST',
    };
  }

  if (normalizedMode === 'SPECIFIC_USER') {
    if (!isValidObjectId(targetUserId)) {
      throw new ApiError(400, 'INVALID_RECIPIENT', 'A valid recipient account ID is required.');
    }
    const user = await User.findOne({
      _id: targetUserId,
      role: { $in: [ROLES.OPD_DOCTOR, ROLES.LABORATORY, ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN] },
      isActive: true,
    })
      .select('_id username displayName role isActive')
      .lean();
    if (!user) {
      throw new ApiError(400, 'INVALID_RECIPIENT', 'Selected recipient account is invalid or inactive.');
    }
    const resolvedDept = department || roleToDepartment(user.role);
    const formatted = formatUser(user, resolvedDept);
    return {
      mode: user.role === ROLES.SYSTEM_ADMIN ? 'DEFAULT_ADMIN' : 'SPECIFIC_USER',
      isBroadcast: false,
      toRole: user.role,
      toDepartment: resolvedDept === 'ADMIN' ? 'OPD' : resolvedDept,
      toUserId: String(user._id),
      targetUsers: [formatted],
      originalSenderUserId: originalSender?._id || null,
      originalRequestingOpdId: originalRequestingOpdId || null,
      routingStatus: 'SENT',
    };
  }

  throw new ApiError(400, 'INVALID_RECIPIENT_MODE', `Unsupported recipient routing mode: ${mode}`);
};
