import Patient from '../models/Patient.js';
import PatientVisit from '../models/PatientVisit.js';
import Invoice from '../models/Invoice.js';
import LaboratoryRequest from '../models/LaboratoryRequest.js';
import Medicine from '../models/Medicine.js';
import Prescription from '../models/Prescription.js';
import StockTransaction from '../models/StockTransaction.js';
import { ROLES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { enrichPatientsWithStatusAndActivity } from './patientActivity.service.js';

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const ENTITY_ALLOWED_ROLES = {
  PATIENTS: [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER, ROLES.RECEPTIONIST, ROLES.OPD_DOCTOR, ROLES.LABORATORY],
  VISITS: [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER, ROLES.RECEPTIONIST, ROLES.OPD_DOCTOR],
  INVOICES: [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER, ROLES.RECEPTIONIST],
  LAB_REQUESTS: [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER, ROLES.OPD_DOCTOR, ROLES.LABORATORY],
  MEDICINES: [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER, ROLES.RECEPTIONIST, ROLES.OPD_DOCTOR],
  PRESCRIPTIONS: [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER, ROLES.RECEPTIONIST, ROLES.OPD_DOCTOR],
  STOCK_TRANSACTIONS: [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER],
};

export const executeAdvancedSearch = async ({
  q = '',
  entity = 'PATIENTS',
  page = 1,
  limit = 20,
  actor,
}) => {
  const allowed = ENTITY_ALLOWED_ROLES[entity];
  if (!allowed) {
    throw new ApiError(400, 'INVALID_SEARCH_ENTITY', 'Unsupported search entity.');
  }
  if (!allowed.includes(actor.role)) {
    throw new ApiError(403, 'FORBIDDEN_ROLE', `Your role (${actor.role}) is not permitted to search ${entity}.`);
  }

  const trimmed = String(q || '').trim();
  const regex = trimmed ? new RegExp(escapeRegex(trimmed), 'i') : null;
  const skip = (Number(page) - 1) * Number(limit);
  const lim = Math.min(50, Math.max(1, Number(limit)));

  let items = [];
  let total = 0;

  if (entity === 'PATIENTS') {
    const normalizedPhone = trimmed.replace(/[\s()-]/g, '');
    const phoneClauses = [];
    if (normalizedPhone.length >= 4) {
      phoneClauses.push({ phoneNormalized: new RegExp(escapeRegex(normalizedPhone), 'i') });
      const localEt = normalizedPhone.match(/^0([79]\d{3,})$/);
      if (localEt) {
        phoneClauses.push({ phoneNormalized: new RegExp(`251${escapeRegex(localEt[1])}`, 'i') });
      }
      const intlEt = normalizedPhone.match(/^\+?251([79]\d{3,})$/);
      if (intlEt) {
        phoneClauses.push({ phoneNormalized: new RegExp(`0${escapeRegex(intlEt[1])}`, 'i') });
      }
    }
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    const multiTokenNameClause =
      tokens.length > 1
        ? [
            {
              $and: tokens.map((tok) => ({
                fullName: new RegExp(escapeRegex(tok), 'i'),
              })),
            },
          ]
        : [];
    const orClauses = regex
      ? [
          { patientCode: regex },
          { fullName: regex },
          ...multiTokenNameClause,
          { phone: regex },
          { address: regex },
          ...phoneClauses,
        ]
      : [];
    const filter = regex
      ? { isActive: { $ne: false }, $or: orClauses }
      : { isActive: { $ne: false } };
    const [rawPatients, patientCount] = await Promise.all([
      Patient.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(lim)
        .select(
          actor.role === ROLES.LABORATORY
            ? 'patientCode fullName sex ageYears phone registrationDate createdAt updatedAt'
            : 'patientCode fullName sex ageYears phone address registrationDate createdAt updatedAt'
        )
        .lean(),
      Patient.countDocuments(filter),
    ]);
    const uniquePatients = [];
    const seenIds = new Set();
    for (const pat of rawPatients) {
      const idStr = String(pat._id);
      if (!seenIds.has(idStr)) {
        seenIds.add(idStr);
        uniquePatients.push(pat);
      }
    }
    items = await enrichPatientsWithStatusAndActivity(uniquePatients, actor.role);
    total = patientCount;
  } else if (entity === 'VISITS') {
    const matchingPatients = regex
      ? await Patient.find({ $or: [{ patientCode: regex }, { fullName: regex }] }).select('_id').lean()
      : [];
    const filter = regex
      ? { $or: [{ visitNumber: regex }, { status: regex }, { patientId: { $in: matchingPatients.map((p) => p._id) } }] }
      : {};
    [items, total] = await Promise.all([
      PatientVisit.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(lim)
        .populate('patientId', 'patientCode fullName')
        .populate('assignedDoctorId', 'username displayName')
        .lean(),
      PatientVisit.countDocuments(filter),
    ]);
  } else if (entity === 'INVOICES') {
    const matchingPatients = regex
      ? await Patient.find({ $or: [{ patientCode: regex }, { fullName: regex }] }).select('_id').lean()
      : [];
    const filter = regex
      ? { $or: [{ invoiceNumber: regex }, { status: regex }, { patientId: { $in: matchingPatients.map((p) => p._id) } }] }
      : {};
    [items, total] = await Promise.all([
      Invoice.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(lim)
        .populate('patientId', 'patientCode fullName')
        .lean(),
      Invoice.countDocuments(filter),
    ]);
  } else if (entity === 'LAB_REQUESTS') {
    const matchingPatients = regex
      ? await Patient.find({ $or: [{ patientCode: regex }, { fullName: regex }] }).select('_id').lean()
      : [];
    const filter = regex
      ? { $or: [{ requestNumber: regex }, { sampleNumber: regex }, { workflowStatus: regex }, { patientId: { $in: matchingPatients.map((p) => p._id) } }] }
      : {};
    [items, total] = await Promise.all([
      LaboratoryRequest.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(lim)
        .populate('patientId', 'patientCode fullName')
        .populate('orderedByDoctorId', 'username displayName')
        .lean(),
      LaboratoryRequest.countDocuments(filter),
    ]);
  } else if (entity === 'MEDICINES') {
    const filter = regex
      ? { $or: [{ sku: regex }, { genericName: regex }, { brandName: regex }, { category: regex }] }
      : {};
    [items, total] = await Promise.all([
      Medicine.find(filter).sort({ genericName: 1 }).skip(skip).limit(lim).lean(),
      Medicine.countDocuments(filter),
    ]);
  } else if (entity === 'PRESCRIPTIONS') {
    const matchingPatients = regex
      ? await Patient.find({ $or: [{ patientCode: regex }, { fullName: regex }] }).select('_id').lean()
      : [];
    const filter = regex
      ? { $or: [{ prescriptionNumber: regex }, { dispenseStatus: regex }, { patientId: { $in: matchingPatients.map((p) => p._id) } }] }
      : {};
    [items, total] = await Promise.all([
      Prescription.find(filter)
        .sort({ issuedAt: -1 })
        .skip(skip)
        .limit(lim)
        .populate('patientId', 'patientCode fullName')
        .populate('doctorId', 'username displayName')
        .lean(),
      Prescription.countDocuments(filter),
    ]);
  } else if (entity === 'STOCK_TRANSACTIONS') {
    const matchingMeds = regex
      ? await Medicine.find({ $or: [{ sku: regex }, { genericName: regex }] }).select('_id').lean()
      : [];
    const filter = regex
      ? { $or: [{ transactionNumber: regex }, { referenceNumber: regex }, { transactionType: regex }, { medicineId: { $in: matchingMeds.map((m) => m._id) } }] }
      : {};
    [items, total] = await Promise.all([
      StockTransaction.find(filter)
        .sort({ occurredAt: -1 })
        .skip(skip)
        .limit(lim)
        .populate('medicineId', 'sku genericName unit')
        .populate('batchId', 'batchNumber')
        .lean(),
      StockTransaction.countDocuments(filter),
    ]);
  }

  return {
    entity,
    items,
    allowedEntities: Object.entries(ENTITY_ALLOWED_ROLES)
      .filter(([, roles]) => roles.includes(actor.role))
      .map(([name]) => name),
    meta: {
      page: Number(page),
      limit: lim,
      total,
      totalPages: Math.max(1, Math.ceil(total / lim)),
    },
  };
};
