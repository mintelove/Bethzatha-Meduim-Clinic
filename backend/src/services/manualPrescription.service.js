import mongoose from 'mongoose';
import Prescription from '../models/Prescription.js';
import PrescriptionItem from '../models/PrescriptionItem.js';
import PatientVisit from '../models/PatientVisit.js';
import Patient from '../models/Patient.js';
import Consultation from '../models/Consultation.js';
import Medicine from '../models/Medicine.js';
import InventoryBatch from '../models/InventoryBatch.js';
import Invoice from '../models/Invoice.js';
import InvoiceItem from '../models/InvoiceItem.js';
import { ROLES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { getNextSequence } from '../models/Counter.js';
import { recordAuditLog } from './audit.service.js';
import { dispatchNotification } from './notification.service.js';
import { recordPatientTransfer } from './transfer.service.js';
import { getIO } from '../config/socket.js';

const getDateBucket = (date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

const formatCompactDate = (date = new Date()) => getDateBucket(date).replace(/-/g, '');

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

const getActorName = (actor) =>
  actor?.displayName || actor?.username || actor?.fullName || 'Clinic Staff';

const pushHistory = (rx, { action, status, actor, note = '', meta = {} }) => {
  if (!Array.isArray(rx.history)) rx.history = [];
  rx.history.push({
    action,
    status: status || rx.workflowStatus || '',
    actorId: actor?._id || null,
    actorName: getActorName(actor),
    actorRole: actor?.role || '',
    timestamp: new Date(),
    note: String(note || '').slice(0, 1000),
    meta,
  });
};

const emitSafe = (event, payload) => {
  const io = getIO();
  if (io) io.emit(event, payload);
};

const resolveVisitAndPatient = async (visitId, patientId = null) => {
  const visit = await PatientVisit.findById(visitId);
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'OPD visit not found.');
  }
  if (patientId && String(visit.patientId) !== String(patientId)) {
    throw new ApiError(400, 'PATIENT_VISIT_MISMATCH', 'Selected patient does not match the visit record.');
  }
  const patient = await Patient.findById(visit.patientId).lean();
  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }
  return { visit, patient };
};

/**
 * Computes real, live non-expired verified stock availability per medicine IDs.
 */
const getLiveStockByMedicineIds = async (medIds = [], session = null) => {
  const cleanIds = [...new Set(medIds.filter(Boolean).map((id) => String(id)))];
  if (!cleanIds.length) return new Map();

  const now = new Date();
  const query = InventoryBatch.find({
    medicineId: { $in: cleanIds },
    status: 'ACTIVE',
    isVerified: { $ne: false },
    expiryDate: { $gt: now },
    remainingQuantity: { $gt: 0 },
  }).lean();
  if (session) query.session(session);
  const batches = await query;

  const map = new Map();
  for (const b of batches) {
    const key = b.medicineId.toString();
    map.set(key, (map.get(key) || 0) + Number(b.remainingQuantity || 0));
  }
  return map;
};

/**
 * 1. Save Option A Manual Digital Prescription Draft (never sent to Reception).
 */
export const saveManualDigitalDraft = async (payload, actor, reqMeta = {}) => {
  const { visit, patient } = await resolveVisitAndPatient(payload.visitId, payload.patientId);
  const manualText = String(payload.manualText || '').trim();
  if (!manualText) {
    throw new ApiError(400, 'MANUAL_TEXT_REQUIRED', 'Please write prescription text before saving a draft.');
  }

  let rx = null;
  if (payload.draftId) {
    rx = await Prescription.findOne({
      _id: payload.draftId,
      visitId: visit._id,
      workflowOption: 'OPTION_A_MANUAL',
      prescriptionStatus: 'DRAFT',
    });
  }
  if (!rx) {
    rx = await Prescription.findOne({
      visitId: visit._id,
      workflowOption: 'OPTION_A_MANUAL',
      prescriptionStatus: 'DRAFT',
      isExternalPatientCopy: false,
    }).sort({ updatedAt: -1 });
  }

  const now = new Date();
  if (rx) {
    rx.manualText = manualText;
    rx.clinicalNotes = String(payload.clinicalNotes || '').trim();
    rx.prescribingDoctorName = getActorName(actor);
    rx.doctorId = actor._id;
    pushHistory(rx, {
      action: 'DRAFT_UPDATED',
      status: 'DRAFT',
      actor,
      note: 'Updated manual digital prescription draft.',
    });
    await rx.save();
  } else {
    const dateBucket = getDateBucket(now);
    const compactDate = formatCompactDate(now);
    const rxSeq = await getNextSequence(`rx:${dateBucket}`);
    const prescriptionNumber = `RX-${compactDate}-${String(rxSeq).padStart(4, '0')}`;
    const consultation = await Consultation.findOne({ visitId: visit._id }).lean();

    rx = new Prescription({
      prescriptionNumber,
      visitId: visit._id,
      patientId: patient._id,
      consultationId: consultation?._id || null,
      doctorId: actor._id,
      enteredBy: actor._id,
      prescribingDoctorName: getActorName(actor),
      sourceType: 'DIGITAL',
      workflowOption: 'OPTION_A_MANUAL',
      prescriptionMethod: 'MANUAL_DIGITAL',
      prescriptionStatus: 'DRAFT',
      workflowStatus: 'DRAFT',
      paymentStatus: 'UNPAID',
      dispenseStatus: 'PENDING',
      manualText,
      clinicalNotes: String(payload.clinicalNotes || '').trim(),
      issuedAt: now,
    });
    pushHistory(rx, {
      action: 'CREATED_DRAFT',
      status: 'DRAFT',
      actor,
      note: 'Created Option A manual digital prescription draft.',
    });
    await rx.save();
  }

  await recordAuditLog({
    actor,
    action: 'MANUAL_RX_DRAFT_SAVED',
    entityType: 'Prescription',
    entityId: rx._id,
    metadata: { visitId: visit._id.toString(), patientId: patient._id.toString() },
    reqMeta,
  });

  return { prescription: rx.toObject() };
};

/**
 * 2. Doctor approves and sends Option A Manual Digital Prescription to Reception.
 *    Does NOT create an invoice or deduct pharmacy stock yet.
 */
export const approveAndSendManualPrescription = async (payload, actor, reqMeta = {}) => {
  if (!payload.approved) {
    throw new ApiError(
      400,
      'DOCTOR_APPROVAL_REQUIRED',
      'Doctor approval is required before sending a prescription to Reception.'
    );
  }

  const { visit, patient } = await resolveVisitAndPatient(payload.visitId, payload.patientId);
  const manualText = String(payload.manualText || '').trim();
  if (manualText.length < 3) {
    throw new ApiError(400, 'MANUAL_TEXT_REQUIRED', 'Please write the complete prescription before sending.');
  }

  // Idempotency guard against repeated clicks
  if (payload.idempotencyKey) {
    const existing = await Prescription.findOne({
      visitId: visit._id,
      idempotencyKey: payload.idempotencyKey,
    }).lean();
    if (existing) {
      return { prescription: existing, idempotentReplay: true };
    }
  }

  const now = new Date();
  const consultation = await Consultation.findOne({ visitId: visit._id }).lean();

  // Verify every selected medicine individually against live MongoDB InventoryBatch stock
  const selectedInput = Array.isArray(payload.selectedMedicines) ? payload.selectedMedicines : [];
  let verifiedSelected = [];
  if (selectedInput.length > 0) {
    const selIds = selectedInput.map((m) => m.medicineId).filter(Boolean);
    const [meds, liveStock] = await Promise.all([
      Medicine.find({ _id: { $in: selIds }, isActive: true }).lean(),
      getLiveStockByMedicineIds(selIds),
    ]);
    const medMap = new Map(meds.map((m) => [m._id.toString(), m]));
    const demandMap = new Map();
    for (const s of selectedInput) {
      demandMap.set(String(s.medicineId), (demandMap.get(String(s.medicineId)) || 0) + Math.max(1, Number(s.requestedQty || 1)));
    }
    verifiedSelected = selectedInput.map((s) => {
      const med = medMap.get(String(s.medicineId));
      if (!med) {
        throw new ApiError(
          409,
          'MEDICINE_UNAVAILABLE',
          `Medicine "${s.medicineName || 'Selected medicine'}" is inactive or unavailable in clinic pharmacy stock.`
        );
      }
      const avail = liveStock.get(med._id.toString()) || 0;
      const reqQty = Math.max(1, Number(s.requestedQty || 1));
      const totalReq = demandMap.get(med._id.toString()) || reqQty;
      if (avail < totalReq) {
        throw new ApiError(
          409,
          'INSUFFICIENT_VERIFIED_STOCK',
          `Out of stock: "${med.medicineName || med.genericName}" has ${avail} unit(s) available (requested ${totalReq}). Please prepare a paper prescription or choose another available medicine.`
        );
      }
      if (!(Number(med.sellingPrice || 0) > 0)) {
        throw new ApiError(
          409,
          'MEDICINE_PRICE_MISSING',
          `"${med.medicineName || med.genericName}" does not have a valid selling price configured in the pharmacy catalog.`
        );
      }
      return {
        medicineId: med._id,
        medicineName: med.medicineName || med.genericName,
        strength: s.strength || med.strength || '',
        requestedQty: reqQty,
        availableQtyAtCheck: avail,
        sellingPriceAtCheck: roundMoney(med.sellingPrice),
        dosage: String(s.dosage || '').trim(),
        frequency: String(s.frequency || '').trim(),
        durationDays: Math.max(1, Number(s.durationDays || 1)),
        instructions: String(s.instructions || '').trim(),
        source: 'PHARMACY_SEARCH',
        checkedAt: now,
      };
    });
  }

  // Strictly preserve manually typed medicine entries with NO assumed productId, price, or stock
  const normalizedManualEntries = (Array.isArray(payload.manualEntries) ? payload.manualEntries : [])
    .filter((e) => String(e?.medicineName || '').trim().length > 0)
    .map((e) => ({
      medicineName: String(e.medicineName).trim(),
      dosage: String(e.dosage || '').trim(),
      frequency: String(e.frequency || '').trim(),
      duration: String(e.duration || '').trim(),
      instructions: String(e.instructions || '').trim(),
      source: 'MANUAL_TEXT',
    }));

  // Determine Smart Processing Mode strictly from explicit source
  const hasSearched = verifiedSelected.length > 0;
  const hasManual = normalizedManualEntries.length > 0;
  const medicineProcessingMode =
    hasSearched && hasManual
      ? 'MIXED'
      : hasSearched
        ? 'DIRECT_PAYMENT'
        : 'POS_MATCH_REQUIRED';

  const normalizedSearchLog = (Array.isArray(payload.stockSearchLog) ? payload.stockSearchLog : [])
    .slice(-30)
    .map((entry) => ({
      query: String(entry.query || '').trim(),
      medicineId: entry.medicineId || null,
      medicineName: String(entry.medicineName || '').trim(),
      availableQtyAtCheck: Math.max(0, Number(entry.availableQtyAtCheck || 0)),
      sellingPriceAtCheck: Math.max(0, roundMoney(entry.sellingPriceAtCheck || 0)),
      status: entry.status === 'OUT_OF_STOCK' ? 'OUT_OF_STOCK' : 'AVAILABLE',
      checkedAt: now,
    }));

  let rx = null;
  if (payload.draftId) {
    rx = await Prescription.findOne({
      _id: payload.draftId,
      visitId: visit._id,
      workflowOption: 'OPTION_A_MANUAL',
      prescriptionStatus: 'DRAFT',
    });
  }

  const approvalNote =
    verifiedSelected.length > 0
      ? `Doctor verified stock (${verifiedSelected.map((m) => `${m.medicineName}: ${m.availableQtyAtCheck} in stock`).join(', ')}), approved, and sent to Reception for Pharmacy POS payment.`
      : 'Doctor reviewed, approved, and sent manual digital prescription to Reception for Pharmacy POS stock verification & payment.';

  if (rx) {
    rx.manualText = manualText;
    rx.clinicalNotes = String(payload.clinicalNotes || '').trim();
    rx.prescriptionStatus = 'SUBMITTED';
    rx.workflowStatus = 'SENT_TO_RECEPTION';
    rx.approvedBy = actor._id;
    rx.approvedAt = now;
    rx.sentToReceptionAt = now;
    rx.issuedAt = now;
    rx.idempotencyKey = payload.idempotencyKey || '';
    rx.prescribingDoctorName = getActorName(actor);
    rx.doctorId = actor._id;
    rx.selectedMedicines = verifiedSelected;
    rx.manualEntries = normalizedManualEntries;
    rx.medicineProcessingMode = medicineProcessingMode;
    rx.stockSearchLog = [...(rx.stockSearchLog || []), ...normalizedSearchLog];
    pushHistory(rx, {
      action: 'APPROVED_AND_SENT',
      status: 'SENT_TO_RECEPTION',
      actor,
      note: approvalNote,
    });
    await rx.save();
  } else {
    const dateBucket = getDateBucket(now);
    const compactDate = formatCompactDate(now);
    const rxSeq = await getNextSequence(`rx:${dateBucket}`);
    const prescriptionNumber = `RX-${compactDate}-${String(rxSeq).padStart(4, '0')}`;

    rx = new Prescription({
      prescriptionNumber,
      visitId: visit._id,
      patientId: patient._id,
      consultationId: consultation?._id || null,
      doctorId: actor._id,
      enteredBy: actor._id,
      prescribingDoctorName: getActorName(actor),
      sourceType: 'DIGITAL',
      workflowOption: 'OPTION_A_MANUAL',
      prescriptionMethod: 'MANUAL_DIGITAL',
      prescriptionStatus: 'SUBMITTED',
      workflowStatus: 'SENT_TO_RECEPTION',
      paymentStatus: 'UNPAID',
      dispenseStatus: 'PENDING',
      manualText,
      clinicalNotes: String(payload.clinicalNotes || '').trim(),
      selectedMedicines: verifiedSelected,
      manualEntries: normalizedManualEntries,
      medicineProcessingMode,
      stockSearchLog: normalizedSearchLog,
      approvedBy: actor._id,
      approvedAt: now,
      sentToReceptionAt: now,
      issuedAt: now,
      idempotencyKey: payload.idempotencyKey || '',
    });
    pushHistory(rx, {
      action: 'APPROVED_AND_SENT',
      status: 'SENT_TO_RECEPTION',
      actor,
      note: approvalNote,
    });
    await rx.save();
  }

  await dispatchNotification({
    recipientRole: ROLES.RECEPTIONIST,
    type: 'PRESCRIPTION',
    titleEn: `New Manual Prescription — ${patient.fullName}`,
    messageEn: `Dr. ${getActorName(actor)} sent manual digital prescription ${rx.prescriptionNumber} for ${patient.fullName} (${patient.patientCode}). Please open in Reception & Pharmacy POS.`,
    severity: 'INFO',
    entityType: 'Prescription',
    entityId: rx._id.toString(),
    relatedPatientId: patient._id,
    relatedVisitId: visit._id,
    targetRoute: `/reception/dispensing?prescriptionId=${rx._id.toString()}`,
    sourceDepartment: 'OPD',
    metadata: {
      prescriptionId: rx._id.toString(),
      prescriptionNumber: rx.prescriptionNumber,
      workflowOption: 'OPTION_A_MANUAL',
    },
    dedupeKey: `manual-rx-sent:${rx._id.toString()}`,
  });

  const estimatedSelectedTotal = roundMoney(
    verifiedSelected.reduce((sum, m) => sum + Number(m.sellingPriceAtCheck || 0) * Number(m.requestedQty || 1), 0)
  );
  const transferReason =
    medicineProcessingMode === 'DIRECT_PAYMENT'
      ? `Prescription payment required (${rx.prescriptionNumber} · ${verifiedSelected.map((m) => m.medicineName).join(', ')} · ~${estimatedSelectedTotal.toFixed(2)} ETB)`
      : medicineProcessingMode === 'MIXED'
        ? `Mixed Option A Prescription (${rx.prescriptionNumber} — Collect Payment & Match Manual Rx in POS)`
        : `Manual Prescription (${rx.prescriptionNumber}) — Open Pharmacy POS to match & sell`;

  await recordPatientTransfer({
    patientId: patient._id,
    visitId: visit._id,
    fromDepartment: 'OPD',
    toDepartment: 'RECEPTION',
    toRole: ROLES.RECEPTIONIST,
    fromUserId: actor._id,
    reason: transferReason.slice(0, 290),
    workflowStatus: 'PENDING_PAYMENT',
    priority: visit.priority || 'NORMAL',
    targetRoute: `/reception/dispensing?prescriptionId=${rx._id.toString()}`,
    entityType: 'Prescription',
    entityId: rx._id.toString(),
    metadata: {
      prescriptionId: rx._id.toString(),
      prescriptionNumber: rx.prescriptionNumber,
      workflowOption: 'OPTION_A_MANUAL',
      medicineProcessingMode,
      estimatedAmount: estimatedSelectedTotal,
      currency: 'ETB',
    },
  });

  emitSafe('pharmacy:prescription_created', {
    prescriptionId: rx._id.toString(),
    prescriptionNumber: rx.prescriptionNumber,
    visitId: visit._id.toString(),
    workflowOption: 'OPTION_A_MANUAL',
    workflowStatus: 'SENT_TO_RECEPTION',
  });
  emitSafe('queue:updated', {
    action: 'MANUAL_PRESCRIPTION_SENT',
    visitId: visit._id.toString(),
    prescriptionId: rx._id.toString(),
  });

  await recordAuditLog({
    actor,
    action: 'MANUAL_RX_APPROVED_AND_SENT',
    entityType: 'Prescription',
    entityId: rx._id,
    metadata: {
      prescriptionNumber: rx.prescriptionNumber,
      visitId: visit._id.toString(),
      patientId: patient._id.toString(),
    },
    reqMeta,
  });

  return { prescription: rx.toObject() };
};

/**
 * 3. Receptionist opens/receives an Option A prescription.
 */
export const receiveManualPrescription = async (prescriptionId, actor, reqMeta = {}) => {
  const rx = await Prescription.findById(prescriptionId);
  if (!rx) {
    throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
  }

  const now = new Date();
  let updated = false;
  if (!rx.receivedBy) {
    rx.receivedBy = actor._id;
    rx.receivedAt = now;
    updated = true;
  }
  if (rx.workflowStatus === 'SENT_TO_RECEPTION') {
    rx.workflowStatus = 'STOCK_CHECK_PENDING';
    pushHistory(rx, {
      action: 'RECEIVED_BY_RECEPTION',
      status: 'STOCK_CHECK_PENDING',
      actor,
      note: 'Opened by Reception; pharmacy stock check pending.',
    });
    updated = true;
  }

  if (updated) {
    await rx.save();
    await recordAuditLog({
      actor,
      action: 'MANUAL_RX_RECEIVED',
      entityType: 'Prescription',
      entityId: rx._id,
      metadata: { prescriptionNumber: rx.prescriptionNumber },
      reqMeta,
    });
  }

  return { prescription: rx.toObject() };
};

/**
 * 4. Receptionist checks prescribed medicines against REAL current MongoDB InventoryBatch stock.
 *    If confirmAndCreateInvoice === true AND all checked items are available in clinic stock,
 *    creates verified PrescriptionItem rows + PHARMACY Invoice atomically inside a transaction
 *    so the existing payment & dispensing workflow completes safely (NO stock deducted yet!).
 */
export const checkManualPrescriptionStock = async (prescriptionId, payload, actor, reqMeta = {}) => {
  const itemsInput = Array.isArray(payload.items) ? payload.items : [];
  if (itemsInput.length === 0) {
    throw new ApiError(400, 'STOCK_CHECK_ITEMS_REQUIRED', 'Add at least one medicine line to check pharmacy stock.');
  }

  const rxCheck = await Prescription.findById(prescriptionId).lean();
  if (!rxCheck) {
    throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
  }
  if (rxCheck.isExternalPatientCopy || rxCheck.prescriptionMethod === 'EXTERNAL_MANUAL') {
    throw new ApiError(409, 'EXTERNAL_RX_READ_ONLY', 'External patient-copy prescriptions cannot be invoiced from clinic pharmacy.');
  }
  if (rxCheck.invoiceId) {
    throw new ApiError(409, 'INVOICE_ALREADY_CREATED', 'A pharmacy invoice has already been generated for this prescription.');
  }

  const matchedIds = itemsInput.map((it) => it.matchedMedicineId).filter(Boolean);
  const [meds, liveStock] = await Promise.all([
    matchedIds.length
      ? Medicine.find({ _id: { $in: matchedIds }, isActive: true }).lean()
      : [],
    getLiveStockByMedicineIds(matchedIds),
  ]);
  const medMap = new Map(meds.map((m) => [m._id.toString(), m]));

  // Aggregate requested quantities per matched medicine so multi-line checks don't double-count stock
  const demandMap = new Map();
  for (const it of itemsInput) {
    if (it.matchedMedicineId) {
      const k = String(it.matchedMedicineId);
      demandMap.set(k, (demandMap.get(k) || 0) + Math.max(1, Number(it.requestedQty || 1)));
    }
  }

  const now = new Date();
  const checkedItems = itemsInput.map((it, idx) => {
    const qty = Math.max(1, Number(it.requestedQty || 1));
    const med = it.matchedMedicineId ? medMap.get(String(it.matchedMedicineId)) : null;
    if (!med) {
      return {
        lineId: it.lineId || `line-${idx + 1}`,
        medicineName: String(it.medicineName || 'Unnamed medicine').trim(),
        matchedMedicineId: null,
        matchedMedicineName: '',
        requestedQty: qty,
        availableQty: 0,
        unitPrice: 0,
        dosage: String(it.dosage || 'As prescribed').trim(),
        frequency: String(it.frequency || 'As directed').trim(),
        durationDays: Math.max(1, Number(it.durationDays || 1)),
        route: it.route || 'ORAL',
        instructions: String(it.instructions || '').trim(),
        status: 'UNAVAILABLE',
        source: it.source === 'PHARMACY_SEARCH' ? 'PHARMACY_SEARCH' : 'MANUAL_TEXT_MATCHED',
        matchedAt: null,
        note: String(it.note || 'Not matched to active clinic pharmacy stock').trim(),
      };
    }

    const avail = liveStock.get(med._id.toString()) || 0;
    const totalDemand = demandMap.get(med._id.toString()) || qty;
    const isAvailable = avail >= totalDemand && Number(med.sellingPrice || 0) > 0;

    return {
      lineId: it.lineId || `line-${idx + 1}`,
      medicineName: String(it.medicineName || med.medicineName || med.genericName).trim(),
      matchedMedicineId: med._id,
      matchedMedicineName: med.medicineName || med.genericName,
      requestedQty: qty,
      availableQty: avail,
      unitPrice: roundMoney(med.sellingPrice || 0),
      dosage: String(it.dosage || 'As prescribed').trim(),
      frequency: String(it.frequency || 'As directed').trim(),
      durationDays: Math.max(1, Number(it.durationDays || 1)),
      route: it.route || 'ORAL',
      instructions: String(it.instructions || '').trim(),
      status: isAvailable ? 'AVAILABLE' : 'UNAVAILABLE',
      source: it.source === 'PHARMACY_SEARCH' ? 'PHARMACY_SEARCH' : 'MANUAL_TEXT_MATCHED',
      matchedAt: now,
      note: isAvailable
        ? `${avail} verified unit(s) available`
        : !(Number(med.sellingPrice || 0) > 0)
          ? 'Selling price not configured in catalog'
          : `Insufficient stock (${avail} available, ${totalDemand} requested)`,
    };
  });

  const allAvailable = checkedItems.every((c) => c.status === 'AVAILABLE');
  const confirmInvoice = Boolean(payload.confirmAndCreateInvoice);

  if (confirmInvoice && !allAvailable) {
    throw new ApiError(
      409,
      'STOCK_UNAVAILABLE_CANNOT_INVOICE',
      'Cannot proceed to payment while one or more prescribed medicines are unavailable or out of stock. Notify the OPD doctor instead.'
    );
  }

  let invoiceDoc = null;
  let updatedRx = null;

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const rx = await Prescription.findById(prescriptionId).session(session);
      if (!rx) throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
      if (confirmInvoice && rx.invoiceId) {
        throw new ApiError(409, 'INVOICE_ALREADY_CREATED', 'Invoice already generated for this prescription.');
      }

      rx.receivedBy = rx.receivedBy || actor._id;
      rx.receivedAt = rx.receivedAt || now;
      rx.stockCheck = {
        checkedAt: now,
        checkedBy: actor._id,
        checkedByName: getActorName(actor),
        allAvailable,
        items: checkedItems,
      };

      if (confirmInvoice && allAvailable) {
        // Re-verify live stock inside the transaction to guard against concurrent dispensing
        const txStock = await getLiveStockByMedicineIds(
          checkedItems.map((c) => c.matchedMedicineId),
          session
        );
        const txDemand = new Map();
        for (const c of checkedItems) {
          const k = c.matchedMedicineId.toString();
          txDemand.set(k, (txDemand.get(k) || 0) + c.requestedQty);
        }
        for (const c of checkedItems) {
          const liveAvail = txStock.get(c.matchedMedicineId.toString()) || 0;
          const reqTotal = txDemand.get(c.matchedMedicineId.toString()) || c.requestedQty;
          if (liveAvail < reqTotal) {
            throw new ApiError(
              409,
              'INSUFFICIENT_VERIFIED_STOCK',
              `Stock changed for "${c.matchedMedicineName}" (${liveAvail} available, ${reqTotal} needed). Please re-check stock.`
            );
          }
        }

        // Remove any prior uninvoiced draft items for this rx, then create verified items
        await PrescriptionItem.deleteMany({ prescriptionId: rx._id }).session(session);
        const itemDocs = await PrescriptionItem.insertMany(
          checkedItems.map((c) => ({
            prescriptionId: rx._id,
            medicineId: c.matchedMedicineId,
            medicineName: c.matchedMedicineName,
            strength: '',
            dosage: c.dosage || 'As prescribed',
            frequency: c.frequency || 'As directed',
            durationDays: c.durationDays || 1,
            quantity: c.requestedQty,
            route: c.route || 'ORAL',
            instructions: c.instructions || '',
            unitPriceSnapshot: roundMoney(c.unitPrice),
            isAvailableInClinic: true,
            itemStatus: 'PENDING_PAYMENT',
          })),
          { session }
        );

        const totalAmount = roundMoney(
          itemDocs.reduce((sum, it) => sum + Number(it.unitPriceSnapshot) * Number(it.quantity), 0)
        );

        const dateBucket = getDateBucket(now);
        const compactDate = formatCompactDate(now);
        const invSeq = await getNextSequence(`invoice:${dateBucket}`, session);
        const invoiceNumber = `INV-${compactDate}-${String(invSeq).padStart(4, '0')}`;

        const [createdInv] = await Invoice.create(
          [
            {
              invoiceNumber,
              visitId: rx.visitId,
              patientId: rx.patientId,
              invoiceCategory: 'PHARMACY',
              subtotalAmount: totalAmount,
              discountAmount: 0,
              totalAmount,
              paidAmount: 0,
              refundedAmount: 0,
              balanceAmount: totalAmount,
              status: totalAmount > 0 ? 'UNPAID' : 'PAID',
              issuedBy: actor._id,
              issuedAt: now,
              notes: `Generated after pharmacy stock check for manual digital Rx ${rx.prescriptionNumber}`,
            },
          ],
          { session }
        );
        invoiceDoc = createdInv;

        await InvoiceItem.insertMany(
          itemDocs.map((it) => ({
            invoiceId: createdInv._id,
            itemType: 'PHARMACY',
            serviceCode: 'PHARMACY',
            description: `${it.medicineName} (x${it.quantity})`,
            quantity: it.quantity,
            unitPrice: it.unitPriceSnapshot,
            lineTotal: roundMoney(it.unitPriceSnapshot * it.quantity),
            referenceType: 'PrescriptionItem',
            referenceId: it._id,
          })),
          { session }
        );

        rx.invoiceId = createdInv._id;
        rx.paymentStatus = totalAmount > 0 ? 'UNPAID' : 'PAID';
        rx.workflowStatus = totalAmount > 0 ? 'AWAITING_PAYMENT' : 'PAID';
        pushHistory(rx, {
          action: 'STOCK_CONFIRMED_AND_INVOICED',
          status: rx.workflowStatus,
          actor,
          note: `All ${checkedItems.length} medicine(s) verified in stock. Pharmacy invoice ${invoiceNumber} (${totalAmount.toFixed(2)} ETB) created for payment.`,
          meta: { invoiceId: createdInv._id.toString(), invoiceNumber, totalAmount },
        });
      } else {
        rx.workflowStatus = allAvailable ? 'STOCK_CHECK_PENDING' : 'OUT_OF_STOCK';
        pushHistory(rx, {
          action: 'STOCK_CHECKED',
          status: rx.workflowStatus,
          actor,
          note: allAvailable
            ? `Stock checked: all ${checkedItems.length} medicine(s) available.`
            : `Stock checked: ${checkedItems.filter((c) => c.status === 'UNAVAILABLE').map((c) => c.medicineName).join(', ')} unavailable.`,
        });
      }

      await rx.save({ session });
      updatedRx = rx.toObject();
    });
  } finally {
    await session.endSession();
  }

  emitSafe('stock:updated', {
    action: confirmInvoice ? 'MANUAL_RX_INVOICED' : 'MANUAL_RX_STOCK_CHECKED',
    prescriptionId: updatedRx._id.toString(),
  });

  await recordAuditLog({
    actor,
    action: confirmInvoice ? 'MANUAL_RX_STOCK_CONFIRMED_INVOICED' : 'MANUAL_RX_STOCK_CHECKED',
    entityType: 'Prescription',
    entityId: updatedRx._id,
    metadata: {
      prescriptionNumber: updatedRx.prescriptionNumber,
      allAvailable,
      invoiceId: invoiceDoc?._id?.toString() || null,
    },
    reqMeta,
  });

  return {
    prescription: updatedRx,
    invoice: invoiceDoc ? invoiceDoc.toObject() : null,
    stockCheck: updatedRx.stockCheck,
  };
};

/**
 * 5. Receptionist notifies OPD Doctor that prescribed medicine(s) are out of stock.
 *    Does NOT alter the original manualText or dispense anything.
 */
export const reportManualPrescriptionOutOfStock = async (prescriptionId, payload, actor, reqMeta = {}) => {
  const unavailableList = (payload.unavailableMedicines || [])
    .map((n) => String(n || '').trim())
    .filter(Boolean);
  if (unavailableList.length === 0) {
    throw new ApiError(400, 'UNAVAILABLE_MEDICINE_REQUIRED', 'Specify at least one unavailable medicine name.');
  }

  const rx = await Prescription.findById(prescriptionId);
  if (!rx) {
    throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
  }
  if (rx.dispenseStatus === 'DISPENSED') {
    throw new ApiError(409, 'ALREADY_DISPENSED', 'Cannot flag an already-dispensed prescription as out of stock.');
  }

  const patient = await Patient.findById(rx.patientId).lean();
  const medNamesJoined = unavailableList.join(', ');
  const patientLabel = patient?.fullName || 'Patient';
  const alertMessage =
    String(payload.note || '').trim() ||
    `Out of stock: ${medNamesJoined} is unavailable for patient ${patientLabel}. Please review and provide a paper prescription or another suitable option.`;

  const now = new Date();
  rx.workflowStatus = 'AWAITING_DOCTOR_REVIEW';
  rx.outOfStockAlert = {
    flaggedAt: now,
    flaggedBy: actor._id,
    flaggedByName: getActorName(actor),
    unavailableMedicines: unavailableList,
    message: alertMessage,
    doctorReviewedAt: null,
    doctorAction: null,
  };
  pushHistory(rx, {
    action: 'OUT_OF_STOCK_REPORTED',
    status: 'AWAITING_DOCTOR_REVIEW',
    actor,
    note: alertMessage,
    meta: { unavailableMedicines: unavailableList },
  });
  await rx.save();

  // Notify prescribing doctor directly if known; otherwise notify OPD_DOCTOR role
  await dispatchNotification({
    recipientUserId: rx.doctorId || null,
    recipientRole: rx.doctorId ? null : ROLES.OPD_DOCTOR,
    type: 'PRESCRIPTION',
    titleEn: `Out of Stock — ${patientLabel}`,
    messageEn: alertMessage,
    severity: 'WARNING',
    entityType: 'Prescription',
    entityId: rx._id.toString(),
    relatedPatientId: rx.patientId,
    relatedVisitId: rx.visitId,
    targetRoute: `/opd/consultation/${rx.visitId.toString()}?tab=prescription&rxId=${rx._id.toString()}&reviewOos=1`,
    sourceDepartment: 'RECEPTION',
    metadata: {
      prescriptionId: rx._id.toString(),
      prescriptionNumber: rx.prescriptionNumber,
      unavailableMedicines: unavailableList,
      reviewOos: true,
    },
    dedupeKey: `rx-oos:${rx._id.toString()}:${medNamesJoined.toLowerCase()}`,
    dedupeWindowMs: 5 * 60 * 1000,
  });

  emitSafe('pharmacy:prescription_oos', {
    prescriptionId: rx._id.toString(),
    visitId: rx.visitId.toString(),
    unavailableMedicines: unavailableList,
  });

  await recordAuditLog({
    actor,
    action: 'MANUAL_RX_OUT_OF_STOCK_REPORTED',
    entityType: 'Prescription',
    entityId: rx._id,
    metadata: {
      prescriptionNumber: rx.prescriptionNumber,
      unavailableMedicines: unavailableList,
    },
    reqMeta,
  });

  return { prescription: rx.toObject(), message: alertMessage };
};

/**
 * 6. Doctor responds to an Out-of-Stock alert by selecting real available alternative medicine(s).
 *    NEVER overwrites the original prescription — creates a linked revised Prescription!
 */
export const createAlternativePrescriptionRevision = async (
  originalPrescriptionId,
  payload,
  actor,
  reqMeta = {}
) => {
  const original = await Prescription.findById(originalPrescriptionId);
  if (!original) {
    throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Original prescription not found.');
  }

  const itemsInput = Array.isArray(payload.items) ? payload.items : [];
  if (itemsInput.length === 0) {
    throw new ApiError(400, 'ITEMS_REQUIRED', 'Select at least one available alternative medicine.');
  }

  const medIds = itemsInput.map((i) => i.medicineId).filter(Boolean);
  if (medIds.length !== itemsInput.length) {
    throw new ApiError(400, 'MEDICINE_ID_REQUIRED', 'Each alternative medicine must be selected from clinic pharmacy stock.');
  }

  const now = new Date();
  const session = await mongoose.startSession();
  let revisedRx = null;
  let invoiceDoc = null;
  let revisedItems = [];

  try {
    await session.withTransaction(async () => {
      const origInTx = await Prescription.findById(originalPrescriptionId).session(session);
      const meds = await Medicine.find({ _id: { $in: medIds }, isActive: true }).session(session).lean();
      const medMap = new Map(meds.map((m) => [m._id.toString(), m]));
      const liveStock = await getLiveStockByMedicineIds(medIds, session);

      const demandMap = new Map();
      for (const it of itemsInput) {
        demandMap.set(String(it.medicineId), (demandMap.get(String(it.medicineId)) || 0) + Number(it.quantity || 1));
      }

      const resolvedItems = itemsInput.map((it) => {
        const med = medMap.get(String(it.medicineId));
        if (!med) {
          throw new ApiError(409, 'MEDICINE_UNAVAILABLE', 'Selected alternative medicine is inactive or missing.');
        }
        const qty = Math.max(1, Number(it.quantity || 1));
        const avail = liveStock.get(med._id.toString()) || 0;
        const reqTotal = demandMap.get(med._id.toString()) || qty;
        if (avail < reqTotal) {
          throw new ApiError(
            409,
            'INSUFFICIENT_VERIFIED_STOCK',
            `"${med.medicineName || med.genericName}" has only ${avail} verified unit(s) available.`
          );
        }
        if (!(Number(med.sellingPrice) > 0)) {
          throw new ApiError(409, 'MEDICINE_PRICE_MISSING', `"${med.medicineName || med.genericName}" has no selling price configured.`);
        }
        return {
          medicineId: med._id,
          medicineName: med.medicineName || med.genericName,
          strength: it.strength || med.strength || '',
          dosage: String(it.dosage || 'As prescribed').trim(),
          frequency: String(it.frequency || 'As directed').trim(),
          durationDays: Math.max(1, Number(it.durationDays || 5)),
          quantity: qty,
          route: it.route || 'ORAL',
          instructions: String(it.instructions || '').trim(),
          unitPriceSnapshot: roundMoney(med.sellingPrice),
          isAvailableInClinic: true,
          itemStatus: 'PENDING_PAYMENT',
        };
      });

      const dateBucket = getDateBucket(now);
      const compactDate = formatCompactDate(now);
      const rxSeq = await getNextSequence(`rx:${dateBucket}`, session);
      const prescriptionNumber = `RX-${compactDate}-${String(rxSeq).padStart(4, '0')}`;
      const totalAmount = roundMoney(
        resolvedItems.reduce((sum, it) => sum + it.unitPriceSnapshot * it.quantity, 0)
      );

      const invSeq = await getNextSequence(`invoice:${dateBucket}`, session);
      const invoiceNumber = `INV-${compactDate}-${String(invSeq).padStart(4, '0')}`;
      const [createdInv] = await Invoice.create(
        [
          {
            invoiceNumber,
            visitId: origInTx.visitId,
            patientId: origInTx.patientId,
            invoiceCategory: 'PHARMACY',
            subtotalAmount: totalAmount,
            discountAmount: 0,
            totalAmount,
            paidAmount: 0,
            refundedAmount: 0,
            balanceAmount: totalAmount,
            status: totalAmount > 0 ? 'UNPAID' : 'PAID',
            issuedBy: actor._id,
            issuedAt: now,
            notes: `Alternative prescription revising ${origInTx.prescriptionNumber}`,
          },
        ],
        { session }
      );
      invoiceDoc = createdInv;

      const [createdRx] = await Prescription.create(
        [
          {
            prescriptionNumber,
            visitId: origInTx.visitId,
            patientId: origInTx.patientId,
            consultationId: origInTx.consultationId,
            doctorId: actor._id,
            enteredBy: actor._id,
            prescribingDoctorName: getActorName(actor),
            sourceType: 'DIGITAL',
            workflowOption: 'OPTION_A_MANUAL',
            prescriptionMethod: 'CLINIC_PHARMACY',
            prescriptionStatus: 'SUBMITTED',
            workflowStatus: 'AWAITING_PAYMENT',
            paymentStatus: totalAmount > 0 ? 'UNPAID' : 'PAID',
            dispenseStatus: 'PENDING',
            manualText: String(payload.notes || origInTx.manualText || '').trim(),
            clinicalNotes: String(payload.clinicalNotes || `Alternative to ${origInTx.prescriptionNumber}`).trim(),
            invoiceId: createdInv._id,
            originalPrescriptionId: origInTx.originalPrescriptionId || origInTx._id,
            revisionNumber: Number(origInTx.revisionNumber || 1) + 1,
            approvedBy: actor._id,
            approvedAt: now,
            sentToReceptionAt: now,
            issuedAt: now,
            history: [
              {
                action: 'ALTERNATIVE_CREATED',
                status: 'AWAITING_PAYMENT',
                actorId: actor._id,
                actorName: getActorName(actor),
                actorRole: actor.role || '',
                timestamp: now,
                note: `Doctor selected available alternative medicine(s) in response to OOS alert on ${origInTx.prescriptionNumber}. Invoice ${invoiceNumber} created.`,
                meta: {
                  originalPrescriptionId: origInTx._id.toString(),
                  originalPrescriptionNumber: origInTx.prescriptionNumber,
                },
              },
            ],
          },
        ],
        { session }
      );
      revisedRx = createdRx;

      revisedItems = await PrescriptionItem.insertMany(
        resolvedItems.map((it) => ({ ...it, prescriptionId: createdRx._id })),
        { session }
      );

      await InvoiceItem.insertMany(
        revisedItems.map((it) => ({
          invoiceId: createdInv._id,
          itemType: 'PHARMACY',
          serviceCode: 'PHARMACY',
          description: `${it.medicineName} (x${it.quantity})`,
          quantity: it.quantity,
          unitPrice: it.unitPriceSnapshot,
          lineTotal: roundMoney(it.unitPriceSnapshot * it.quantity),
          referenceType: 'PrescriptionItem',
          referenceId: it._id,
        })),
        { session }
      );

      // Preserve original prescription completely; just mark superseded & doctor reviewed
      origInTx.supersededByPrescriptionId = createdRx._id;
      origInTx.workflowStatus = 'UPDATED_PRESCRIPTION';
      if (origInTx.outOfStockAlert) {
        origInTx.outOfStockAlert.doctorReviewedAt = now;
        origInTx.outOfStockAlert.doctorAction = 'ALTERNATIVE_SELECTED';
      }
      pushHistory(origInTx, {
        action: 'SUPERSEDED_BY_ALTERNATIVE',
        status: 'UPDATED_PRESCRIPTION',
        actor,
        note: `Doctor issued revised prescription ${prescriptionNumber} with available clinic alternatives.`,
        meta: { revisedPrescriptionId: createdRx._id.toString(), revisedPrescriptionNumber: prescriptionNumber },
      });
      await origInTx.save({ session });
    });
  } finally {
    await session.endSession();
  }

  const patient = await Patient.findById(original.patientId).lean();
  await dispatchNotification({
    recipientRole: ROLES.RECEPTIONIST,
    type: 'PRESCRIPTION',
    titleEn: `Updated Prescription — ${patient?.fullName || 'Patient'}`,
    messageEn: `Dr. ${getActorName(actor)} provided alternative prescription ${revisedRx.prescriptionNumber} replacing out-of-stock ${original.prescriptionNumber}. Ready for payment & dispensing.`,
    severity: 'INFO',
    entityType: 'Prescription',
    entityId: revisedRx._id.toString(),
    relatedPatientId: original.patientId,
    relatedVisitId: original.visitId,
    targetRoute: `/reception/dispensing?prescriptionId=${revisedRx._id.toString()}`,
    sourceDepartment: 'OPD',
    dedupeKey: `rx-alt:${revisedRx._id.toString()}`,
  });

  emitSafe('pharmacy:prescription_created', {
    prescriptionId: revisedRx._id.toString(),
    visitId: original.visitId.toString(),
    revisionOf: original._id.toString(),
  });

  await recordAuditLog({
    actor,
    action: 'MANUAL_RX_ALTERNATIVE_ISSUED',
    entityType: 'Prescription',
    entityId: revisedRx._id,
    metadata: {
      originalPrescriptionId: original._id.toString(),
      prescriptionNumber: revisedRx.prescriptionNumber,
      invoiceId: invoiceDoc._id.toString(),
    },
    reqMeta,
  });

  return {
    prescription: revisedRx.toObject(),
    items: revisedItems.map((i) => i.toObject()),
    invoice: invoiceDoc.toObject(),
  };
};

/**
 * 7. Doctor writes a manual external prescription directly for the patient (no invoice, no sale, no stock deduction!).
 */
export const issueManualPatientCopyPrescription = async (payload, actor, reqMeta = {}) => {
  const { visit, patient } = await resolveVisitAndPatient(payload.visitId, payload.patientId);
  const manualText = String(payload.manualText || '').trim();
  if (manualText.length < 3) {
    throw new ApiError(400, 'MANUAL_TEXT_REQUIRED', 'Please write the manual prescription content.');
  }

  const now = new Date();
  const dateBucket = getDateBucket(now);
  const compactDate = formatCompactDate(now);
  const rxSeq = await getNextSequence(`rx:${dateBucket}`);
  const prescriptionNumber = `RX-${compactDate}-${String(rxSeq).padStart(4, '0')}`;
  const consultation = await Consultation.findOne({ visitId: visit._id }).lean();

  let originalRx = null;
  if (payload.originalPrescriptionId) {
    originalRx = await Prescription.findById(payload.originalPrescriptionId);
  }

  const rx = new Prescription({
    prescriptionNumber,
    visitId: visit._id,
    patientId: patient._id,
    consultationId: consultation?._id || null,
    doctorId: actor._id,
    enteredBy: actor._id,
    prescribingDoctorName: getActorName(actor),
    sourceType: 'MANUAL',
    workflowOption: 'OPTION_A_MANUAL',
    prescriptionMethod: 'EXTERNAL_MANUAL',
    prescriptionStatus: 'SUBMITTED',
    workflowStatus: payload.dischargePatient ? 'DISCHARGED' : 'UPDATED_PRESCRIPTION',
    paymentStatus: 'EXTERNAL_PHARMACY',
    dispenseStatus: 'PENDING',
    isExternalPatientCopy: true,
    isPaperPrescription: true,
    manualText,
    clinicalNotes: String(payload.clinicalNotes || 'External patient-copy manual prescription (no clinic sale or stock deduction).').trim(),
    originalPrescriptionId: originalRx ? originalRx.originalPrescriptionId || originalRx._id : null,
    revisionNumber: originalRx ? Number(originalRx.revisionNumber || 1) + 1 : 1,
    approvedBy: actor._id,
    approvedAt: now,
    issuedAt: now,
    dischargedAt: payload.dischargePatient ? now : null,
    dischargedBy: payload.dischargePatient ? actor._id : null,
  });

  pushHistory(rx, {
    action: 'MANUAL_EXTERNAL_ISSUED',
    status: rx.workflowStatus,
    actor,
    note: 'Doctor issued manual external prescription directly for the patient (no pharmacy sale, invoice, or inventory deduction).',
  });

  await rx.save();

  if (originalRx) {
    originalRx.supersededByPrescriptionId = rx._id;
    originalRx.workflowStatus = payload.dischargePatient ? 'DISCHARGED' : 'UPDATED_PRESCRIPTION';
    if (originalRx.outOfStockAlert) {
      originalRx.outOfStockAlert.doctorReviewedAt = now;
      originalRx.outOfStockAlert.doctorAction = 'MANUAL_EXTERNAL';
    }
    pushHistory(originalRx, {
      action: 'MANUAL_EXTERNAL_FALLBACK',
      status: originalRx.workflowStatus,
      actor,
      note: `Doctor issued external manual prescription ${rx.prescriptionNumber} for patient to obtain outside clinic.`,
      meta: { revisedPrescriptionId: rx._id.toString() },
    });
    await originalRx.save();
  }

  if (payload.dischargePatient) {
    visit.status = 'COMPLETED';
    visit.completedAt = visit.completedAt || now;
    await visit.save();
    pushHistory(rx, {
      action: 'DISCHARGED',
      status: 'DISCHARGED',
      actor,
      note: 'Patient discharged after receiving manual external prescription.',
    });
    await rx.save();
  }

  await recordAuditLog({
    actor,
    action: 'MANUAL_EXTERNAL_RX_ISSUED',
    entityType: 'Prescription',
    entityId: rx._id,
    metadata: {
      prescriptionNumber: rx.prescriptionNumber,
      visitId: visit._id.toString(),
      dischargePatient: Boolean(payload.dischargePatient),
    },
    reqMeta,
  });

  return { prescription: rx.toObject(), visitDischarged: Boolean(payload.dischargePatient) };
};

/**
 * 8. Full Prescription History & Revision Chain.
 */
export const getPrescriptionFullHistory = async (prescriptionId) => {
  const rx = await Prescription.findById(prescriptionId)
    .populate('patientId', 'patientCode fullName sex ageYears phone')
    .populate('visitId', 'visitNumber tokenNumber status')
    .populate('doctorId', 'username displayName')
    .populate('approvedBy', 'username displayName')
    .populate('receivedBy', 'username displayName')
    .populate('dispensedBy', 'username displayName')
    .populate('dischargedBy', 'username displayName')
    .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
    .lean();
  if (!rx) {
    throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
  }

  const rootId = rx.originalPrescriptionId || rx._id;
  const [chain, items] = await Promise.all([
    Prescription.find({
      $or: [{ _id: rootId }, { originalPrescriptionId: rootId }],
    })
      .sort({ revisionNumber: 1, issuedAt: 1 })
      .select('prescriptionNumber revisionNumber workflowOption prescriptionMethod workflowStatus paymentStatus dispenseStatus manualText issuedAt approvedAt sentToReceptionAt receivedAt dispensedAt dischargedAt isExternalPatientCopy history')
      .lean(),
    PrescriptionItem.find({ prescriptionId: rx._id }).lean(),
  ]);

  return {
    prescription: rx,
    items,
    revisionChain: chain,
    history: rx.history || [],
  };
};

/**
 * 9. Mark prescription discharged (after dispensing or doctor completion).
 */
export const markPrescriptionDischarged = async (prescriptionId, actor, reqMeta = {}) => {
  const rx = await Prescription.findById(prescriptionId);
  if (!rx) {
    throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
  }

  const now = new Date();
  rx.workflowStatus = 'DISCHARGED';
  rx.dischargedAt = now;
  rx.dischargedBy = actor._id;
  pushHistory(rx, {
    action: 'DISCHARGED',
    status: 'DISCHARGED',
    actor,
    note: 'Patient marked as discharged.',
  });
  await rx.save();

  const visit = await PatientVisit.findById(rx.visitId);
  if (visit && visit.status !== 'COMPLETED') {
    visit.status = 'COMPLETED';
    visit.completedAt = visit.completedAt || now;
    await visit.save();
  }

  await recordAuditLog({
    actor,
    action: 'PRESCRIPTION_PATIENT_DISCHARGED',
    entityType: 'Prescription',
    entityId: rx._id,
    metadata: { prescriptionNumber: rx.prescriptionNumber },
    reqMeta,
  });

  return { prescription: rx.toObject() };
};

/**
 * 10. Case A / Mixed: Prepare UNPAID PHARMACY Invoice from doctor-selected medicines
 *     using CURRENT LIVE MongoDB selling price and stock availability (never stale snapshot,
 *     never auto-marks payment completed!).
 */
export const prepareSelectedMedicinesPayment = async (
  prescriptionId,
  payload = {},
  actor,
  reqMeta = {}
) => {
  const rxSnap = await Prescription.findById(prescriptionId).lean();
  if (!rxSnap) {
    throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
  }
  if (rxSnap.isExternalPatientCopy || rxSnap.isPaperPrescription || rxSnap.prescriptionMethod === 'EXTERNAL_MANUAL') {
    throw new ApiError(409, 'EXTERNAL_RX_NOT_BILLABLE', 'Paper / external prescriptions cannot be billed in clinic pharmacy.');
  }
  if (rxSnap.invoiceId) {
    const existingInv = await Invoice.findById(rxSnap.invoiceId).lean();
    if (existingInv) {
      return { prescription: rxSnap, invoice: existingInv, alreadyPrepared: true };
    }
  }

  const selected = Array.isArray(rxSnap.selectedMedicines) ? rxSnap.selectedMedicines : [];
  if (selected.length === 0) {
    throw new ApiError(
      400,
      'NO_SELECTED_PHARMACY_MEDICINES',
      'No pharmacy-search-selected medicines found on this prescription. Use Open Pharmacy POS to match manually typed medicines.'
    );
  }

  const now = new Date();
  let updatedRx = null;
  let createdInvoice = null;

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const rx = await Prescription.findById(prescriptionId).session(session);
      if (!rx) throw new ApiError(404, 'PRESCRIPTION_NOT_FOUND', 'Prescription not found.');
      if (rx.invoiceId) {
        const existingInv = await Invoice.findById(rx.invoiceId).session(session).lean();
        if (existingInv) {
          updatedRx = rx.toObject();
          createdInvoice = existingInv;
          return;
        }
      }

      const medIds = selected.map((s) => s.medicineId).filter(Boolean);
      const [meds, liveStock] = await Promise.all([
        Medicine.find({ _id: { $in: medIds }, isActive: true }).session(session).lean(),
        getLiveStockByMedicineIds(medIds, session),
      ]);
      const medMap = new Map(meds.map((m) => [m._id.toString(), m]));

      const demandMap = new Map();
      for (const s of selected) {
        const k = String(s.medicineId);
        demandMap.set(k, (demandMap.get(k) || 0) + Math.max(1, Number(s.requestedQty || 1)));
      }

      const lineDocs = selected.map((s) => {
        const med = medMap.get(String(s.medicineId));
        if (!med) {
          throw new ApiError(
            409,
            'MEDICINE_UNAVAILABLE',
            `Medicine "${s.medicineName}" is inactive or removed from pharmacy inventory.`
          );
        }
        const liveAvail = liveStock.get(med._id.toString()) || 0;
        const qty = Math.max(1, Number(s.requestedQty || 1));
        const totalDemand = demandMap.get(med._id.toString()) || qty;
        if (liveAvail < totalDemand) {
          throw new ApiError(
            409,
            'INSUFFICIENT_VERIFIED_STOCK',
            `Out of stock: "${med.medicineName || med.genericName}" has ${liveAvail} unit(s) available (requested ${totalDemand}). Notify the OPD doctor.`
          );
        }
        const livePrice = roundMoney(med.sellingPrice || 0);
        if (!(livePrice > 0)) {
          throw new ApiError(
            409,
            'MEDICINE_PRICE_MISSING',
            `"${med.medicineName || med.genericName}" does not have a valid current selling price.`
          );
        }
        return {
          prescriptionId: rx._id,
          medicineId: med._id,
          medicineName: med.medicineName || med.genericName,
          strength: s.strength || med.strength || '',
          dosage: s.dosage || 'As prescribed',
          frequency: s.frequency || 'As directed',
          durationDays: Math.max(1, Number(s.durationDays || 1)),
          quantity: qty,
          route: 'ORAL',
          instructions: s.instructions || '',
          unitPriceSnapshot: livePrice,
          isAvailableInClinic: true,
          itemStatus: 'PENDING_PAYMENT',
          priceChangedFromDoctor: livePrice !== roundMoney(s.sellingPriceAtCheck || 0),
          doctorSnapshotPrice: roundMoney(s.sellingPriceAtCheck || 0),
        };
      });

      await PrescriptionItem.deleteMany({ prescriptionId: rx._id }).session(session);
      const insertedItems = await PrescriptionItem.insertMany(
        lineDocs.map(({ priceChangedFromDoctor, doctorSnapshotPrice, ...rest }) => rest),
        { session }
      );

      const totalAmount = roundMoney(
        insertedItems.reduce((sum, it) => sum + Number(it.unitPriceSnapshot) * Number(it.quantity), 0)
      );

      const dateBucket = getDateBucket(now);
      const compactDate = formatCompactDate(now);
      const invSeq = await getNextSequence(`invoice:${dateBucket}`, session);
      const invoiceNumber = `INV-${compactDate}-${String(invSeq).padStart(4, '0')}`;

      const [invDoc] = await Invoice.create(
        [
          {
            invoiceNumber,
            visitId: rx.visitId,
            patientId: rx.patientId,
            invoiceCategory: 'PHARMACY',
            subtotalAmount: totalAmount,
            discountAmount: 0,
            totalAmount,
            paidAmount: 0,
            refundedAmount: 0,
            balanceAmount: totalAmount,
            status: 'UNPAID',
            createdBy: actor._id,
            issuedBy: actor._id,
            issuedAt: now,
            notes: `Generated from doctor-selected pharmacy medicines for ${rx.prescriptionNumber} using live selling prices`,
          },
        ],
        { session }
      );
      createdInvoice = invDoc.toObject();

      await InvoiceItem.insertMany(
        insertedItems.map((it) => ({
          invoiceId: invDoc._id,
          itemType: 'MEDICINE',
          referenceModel: 'Medicine',
          referenceId: it.medicineId,
          descriptionEn: `${it.medicineName} ${it.strength || ''}`.trim(),
          quantity: it.quantity,
          unitPrice: it.unitPriceSnapshot,
          lineTotal: roundMoney(it.unitPriceSnapshot * it.quantity),
        })),
        { session }
      );

      rx.invoiceId = invDoc._id;
      rx.receivedBy = rx.receivedBy || actor._id;
      rx.receivedAt = rx.receivedAt || now;
      rx.paymentStatus = 'UNPAID';
      rx.workflowStatus = 'AWAITING_PAYMENT';
      pushHistory(rx, {
        action: 'PAYMENT_INVOICE_PREPARED',
        status: 'AWAITING_PAYMENT',
        actor,
        note: `Invoice ${invoiceNumber} (${totalAmount.toFixed(2)} ETB) prepared from doctor-selected medicines using live current selling prices.${payload.priceChangeAcknowledged ? ' Price/stock update acknowledged by Reception.' : ''}`,
        meta: {
          invoiceId: invDoc._id.toString(),
          invoiceNumber,
          totalAmount,
          items: lineDocs.map((l) => ({
            medicineId: String(l.medicineId),
            medicineName: l.medicineName,
            quantity: l.quantity,
            doctorPrice: l.doctorSnapshotPrice,
            livePrice: l.unitPriceSnapshot,
            priceChanged: l.priceChangedFromDoctor,
          })),
        },
      });
      await rx.save({ session });
      updatedRx = rx.toObject();
    });
  } finally {
    await session.endSession();
  }

  emitSafe('queue:updated', {
    action: 'PRESCRIPTION_INVOICE_PREPARED',
    prescriptionId: updatedRx._id.toString(),
  });

  await recordAuditLog({
    actor,
    action: 'MANUAL_RX_PAYMENT_PREPARED',
    entityType: 'Prescription',
    entityId: updatedRx._id,
    metadata: {
      prescriptionNumber: updatedRx.prescriptionNumber,
      invoiceNumber: createdInvoice?.invoiceNumber || '',
      totalAmount: createdInvoice?.totalAmount || 0,
    },
    reqMeta,
  });

  return { prescription: updatedRx, invoice: createdInvoice };
};
