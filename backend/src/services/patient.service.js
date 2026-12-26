import crypto from 'node:crypto';
import mongoose from 'mongoose';
import QRCode from 'qrcode';
import PDFDocument from 'pdfkit';
import { getOfficialClinicLogoPath } from '../utils/clinicLogo.js';
import { CLINIC_PDF_COLORS } from '../utils/exportDesignSystem.js';
import Patient from '../models/Patient.js';
import PatientVisit from '../models/PatientVisit.js';
import Invoice from '../models/Invoice.js';
import InvoiceItem from '../models/InvoiceItem.js';
import Payment from '../models/Payment.js';
import Receipt from '../models/Receipt.js';
import User from '../models/User.js';
import Appointment from '../models/Appointment.js';
import Consultation from '../models/Consultation.js';
import VitalSign from '../models/VitalSign.js';
import Diagnosis from '../models/Diagnosis.js';
import Allergy from '../models/Allergy.js';
import LaboratoryRequest from '../models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../models/LaboratoryRequestItem.js';
import LaboratoryResult from '../models/LaboratoryResult.js';
import UltrasoundRequest from '../models/UltrasoundRequest.js';
import UltrasoundReport from '../models/UltrasoundReport.js';
import Prescription from '../models/Prescription.js';
import PrescriptionItem from '../models/PrescriptionItem.js';
import Admission from '../models/Admission.js';
import AuditLog from '../models/AuditLog.js';
import { getOrCreateGlobalSettings } from '../models/Setting.js';
import { getNextSequence } from '../models/Counter.js';
import { ROLES, VISIT_STATUSES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import {
  getLocalYmd,
  resolveDateIntervals,
  buildDateIntervalsMongoClause,
  buildVisitDateMongoClause,
} from '../utils/dateFilter.js';
import {
  computeVisitQueueStatus,
  expirePreviousDayOpdQueueEntries,
  getClinicTodayBucket,
} from './queueLifecycle.service.js';
import { recordAuditLog } from './audit.service.js';
import { getIO } from '../config/socket.js';
import { dispatchNotification } from './notification.service.js';
import { recordPatientTransfer } from './transfer.service.js';
import {
  buildPatientActivityTimeline,
  computeCurrentPatientStatus,
  enrichPatientsWithStatusAndActivity,
} from './patientActivity.service.js';

const PRIORITY_RANK = { EMERGENCY: 0, URGENT: 1, NORMAL: 2 };
const enrichQueueVisits = (visits = []) => {
  const now = Date.now();
  const waiting = visits
    .filter((v) => v.status === VISIT_STATUSES.OPD_WAITING)
    .sort((a, b) => {
      const pa = PRIORITY_RANK[a.priority] ?? 2;
      const pb = PRIORITY_RANK[b.priority] ?? 2;
      if (pa !== pb) return pa - pb;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

  const posMap = new Map();
  let lastReceivedId = null;
  let maxTime = -1;
  waiting.forEach((v, idx) => {
    posMap.set(String(v._id), idx + 1);
    const t = new Date(v.createdAt).getTime();
    if (t >= maxTime) {
      maxTime = t;
      lastReceivedId = String(v._id);
    }
  });

  return visits.map((v) => {
    const vid = String(v._id);
    const queuePosition = posMap.get(vid) ?? null;
    return {
      ...v,
      arrivedAt: v.createdAt,
      waitingMinutes: Math.max(0, Math.round((now - new Date(v.createdAt).getTime()) / 60000)),
      queuePosition,
      isNext: queuePosition === 1,
      isLastReceived: waiting.length > 1 && vid === lastReceivedId,
    };
  });
};

const roundMoney = (val) => Math.round((Number(val) || 0) * 100) / 100;

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getDateBucket = (date = new Date()) => getLocalYmd(date, 'Africa/Addis_Ababa');
const formatCompactDate = (date = new Date()) =>
  getDateBucket(date).replace(/-/g, '');

const emitQueueUpdate = (payload) => {
  const io = getIO();
  if (io) {
    io.emit('queue:updated', payload);
  }
};

export const notifyOpdOfQueuedPatient = async ({
  patient,
  visit,
  actor = null,
  fromDepartment = 'RECEPTION',
  reason = '',
}) => {
  let assignedDoctor = null;
  if (visit.assignedDoctorId) {
    assignedDoctor = await User.findById(visit.assignedDoctorId)
      .select('_id role displayName username isActive')
      .lean();
  }

  const doctorName = assignedDoctor ? assignedDoctor.displayName || assignedDoctor.username : null;
  const targetRoute = `/opd/consultation/${visit._id}?patientId=${patient._id}&visitId=${visit._id}`;
  const titleEn = `New Patient Waiting: Token #${visit.tokenNumber}`;
  const titleAm = `አዲስ ታካሚ በOPD ወረፋ ላይ: ቁጥር #${visit.tokenNumber}`;
  const messageEn = `Patient: ${patient.fullName} · ID: ${patient.patientCode} · Sent from: ${fromDepartment === 'APPOINTMENT' ? 'Appointment Check-In' : 'Reception'} · Status: Waiting for Consultation${doctorName ? ` · Assigned: ${doctorName}` : ''}`;
  const messageAm = `ታካሚ: ${patient.fullName} · መለያ: ${patient.patientCode} · ከመቀበያ የተላከ · የOPD ምርመራ በመጠባበቅ ላይ`;

  await recordPatientTransfer({
    patientId: patient._id,
    visitId: visit._id,
    fromDepartment,
    toDepartment: 'OPD',
    toRole: assignedDoctor?.isActive ? (assignedDoctor.role || ROLES.OPD_DOCTOR) : ROLES.OPD_DOCTOR,
    fromUserId: actor?._id || visit.originalSenderUserId || visit.registeredBy || null,
    toUserId: assignedDoctor?.isActive ? assignedDoctor._id : null,
    originalSenderUserId: visit.originalSenderUserId || actor?._id || visit.registeredBy || null,
    recipientMode:
      visit.recipientMode ||
      (assignedDoctor?.isActive
        ? assignedDoctor.role === ROLES.SYSTEM_ADMIN
          ? 'DEFAULT_ADMIN'
          : 'SPECIFIC_USER'
        : 'ALL_OPD'),
    routingStatus: assignedDoctor?.isActive ? 'SENT' : 'BROADCAST',
    reason:
      reason ||
      (visit.chiefComplaint
        ? `OPD consultation (${visit.chiefComplaint})`
        : 'Referred for OPD clinical consultation'),
    workflowStatus: visit.priority === 'EMERGENCY' ? 'URGENT' : 'NEW_ARRIVAL',
    priority: visit.priority || 'NORMAL',
    targetRoute,
    entityType: 'PatientVisit',
    entityId: String(visit._id),
    dedupeKey: `transfer-opd:${visit._id}`,
  });

  if (assignedDoctor && assignedDoctor.isActive) {
    await dispatchNotification({
      recipientUserId: assignedDoctor._id,
      recipientRole: assignedDoctor.role || ROLES.OPD_DOCTOR,
      type: 'QUEUE',
      titleEn,
      titleAm,
      messageEn,
      messageAm,
      entityType: 'PatientVisit',
      entityId: visit._id,
      relatedPatientId: patient._id,
      relatedVisitId: visit._id,
      targetRoute,
      sourceDepartment: fromDepartment,
      metadata: {
        visitNumber: visit.visitNumber,
        tokenNumber: visit.tokenNumber,
        assignedDoctorId: String(assignedDoctor._id),
      },
      dedupeKey: `visit-queued:${visit._id}`,
    });
    return;
  }

  await dispatchNotification({
    recipientRole: ROLES.OPD_DOCTOR,
    type: 'QUEUE',
    titleEn,
    titleAm,
    messageEn,
    messageAm,
    entityType: 'PatientVisit',
    entityId: visit._id,
    relatedPatientId: patient._id,
    relatedVisitId: visit._id,
    targetRoute,
    sourceDepartment: fromDepartment,
    metadata: {
      visitNumber: visit.visitNumber,
      tokenNumber: visit.tokenNumber,
    },
    dedupeKey: `visit-queued:${visit._id}`,
  });
};

const createVisitAndOptionalInvoice = async ({
  patient,
  payload,
  actor,
  session,
  reqMeta,
}) => {
  const dateBucket = getDateBucket();
  const compactDate = formatCompactDate();
  const [visitSeq, tokenNumber] = await Promise.all([
    getNextSequence(`visit:${dateBucket}`, session),
    getNextSequence(`token:${dateBucket}`, session),
  ]);

  const visitNumber = `VIS-${compactDate}-${String(visitSeq).padStart(4, '0')}`;

  const settings = await getOrCreateGlobalSettings();
  const feeItems = [];

  if (payload.includeRegistrationFee && !payload.isReturningVisit && settings.registrationFee > 0) {
    const existingRegInvoices = await Invoice.find({ patientId: patient._id, status: { $ne: 'VOIDED' } })
      .select('_id')
      .session(session)
      .lean();
    const regAlreadyCharged =
      existingRegInvoices.length > 0
        ? await InvoiceItem.exists({
            invoiceId: { $in: existingRegInvoices.map((i) => i._id) },
            itemType: 'REGISTRATION',
          }).session(session)
        : false;
    if (!regAlreadyCharged) {
      feeItems.push({
        itemType: 'REGISTRATION',
        descriptionEn: 'Patient Registration Fee',
        descriptionAm: 'የታካሚ ምዝገባ ክፍያ',
        quantity: 1,
        unitPrice: settings.registrationFee,
        lineTotal: settings.registrationFee,
      });
    }
  }

  if (payload.includeConsultationFee && settings.consultationFee > 0) {
    feeItems.push({
      itemType: 'CONSULTATION',
      descriptionEn: 'OPD Consultation Fee',
      descriptionAm: 'የተመላላሽ ሕክምና ምርመራ ክፍያ',
      quantity: 1,
      unitPrice: settings.consultationFee,
      lineTotal: settings.consultationFee,
    });
  }

  const hasRegFee = feeItems.some((f) => f.itemType === 'REGISTRATION');
  const gateBeforeOpd = Boolean(payload.requireRegistrationPaymentGate && hasRegFee);
  const initialStatus = gateBeforeOpd
    ? VISIT_STATUSES.AWAITING_REGISTRATION_PAYMENT
    : VISIT_STATUSES.OPD_WAITING;

  const [visit] = await PatientVisit.create(
    [
      {
        visitNumber,
        patientId: patient._id,
        visitDateBucket: dateBucket,
        tokenNumber,
        visitType: payload.visitType || 'NEW',
        priority: payload.priority || 'NORMAL',
        assignedDepartment: payload.assignedDepartment || 'OPD',
        assignedDoctorId: gateBeforeOpd ? null : payload.assignedDoctorId || null,
        recipientMode:
          payload.recipientMode ||
          (payload.assignedDoctorId ? 'SPECIFIC_USER' : 'ALL_OPD'),
        originalSenderUserId: actor._id,
        chiefComplaint: payload.chiefComplaint || '',
        status: initialStatus,
        registeredBy: actor._id,
        statusHistory: [
          {
            status: initialStatus,
            changedBy: actor._id,
            changedAt: new Date(),
            note: gateBeforeOpd
              ? 'Registered at Reception (Awaiting mandatory registration fee payment)'
              : 'Registered at Reception',
          },
        ],
      },
    ],
    { session }
  );

  let createdInvoice = null;

  if (feeItems.length > 0) {
    const invSeq = await getNextSequence(`invoice:${dateBucket}`, session);
    const invoiceNumber = `INV-${compactDate}-${String(invSeq).padStart(4, '0')}`;
    const subtotal = feeItems.reduce((sum, i) => sum + i.lineTotal, 0);

    const [invoice] = await Invoice.create(
      [
        {
          invoiceNumber,
          visitId: visit._id,
          patientId: patient._id,
          invoiceCategory: 'REGISTRATION_CONSULTATION',
          subtotalAmount: subtotal,
          discountAmount: 0,
          totalAmount: subtotal,
          paidAmount: 0,
          refundedAmount: 0,
          balanceAmount: subtotal,
          status: 'UNPAID',
          createdBy: actor._id,
        },
      ],
      { session }
    );

    await InvoiceItem.insertMany(
      feeItems.map((item) => ({
        invoiceId: invoice._id,
        ...item,
      })),
      { session }
    );

    createdInvoice = invoice;
  }

  if (!payload.deferAuditLog) {
    await recordAuditLog({
      actor,
      action: 'VISIT_CREATED',
      entityType: 'PatientVisit',
      entityId: visit._id,
      metadata: {
        visitNumber: visit.visitNumber,
        patientCode: patient.patientCode,
        tokenNumber: visit.tokenNumber,
        invoiceNumber: createdInvoice?.invoiceNumber || null,
      },
      reqMeta,
    });
  }

  return { visit, invoice: createdInvoice, feeItems };
};

export const registerPatient = async (payload, actor, reqMeta = {}) => {
  const collectPayment = payload.collectRegistrationPayment || null;
  const resolvedIdempotencyKey = String(
    reqMeta.idempotencyKey || collectPayment?.idempotencyKey || ''
  ).trim();

  if (collectPayment && resolvedIdempotencyKey) {
    const existingPayment = await Payment.findOne({ idempotencyKey: resolvedIdempotencyKey })
      .populate('receiptId')
      .lean();
    if (existingPayment) {
      const [patient, visit, invoice] = await Promise.all([
        existingPayment.patientId ? Patient.findById(existingPayment.patientId).lean() : null,
        existingPayment.visitId ? PatientVisit.findById(existingPayment.visitId).lean() : null,
        existingPayment.invoiceId ? Invoice.findById(existingPayment.invoiceId).lean() : null,
      ]);
      return {
        patient,
        visit,
        invoice,
        payment: existingPayment,
        receipt: existingPayment.receiptId || null,
        idempotentReplay: true,
      };
    }
  }

  const fullName = String(payload.fullName || '')
    .trim()
    .replace(/\s+/g, ' ');
  const fullNameNormalized = fullName.toLowerCase();
  const phoneNormalized = payload.phone.replace(/[\s()-]/g, '');

  const existingDuplicate = await Patient.findOne({
    fullNameNormalized,
    phoneNormalized,
  });

  if (existingDuplicate) {
    throw new ApiError(
      409,
      'DUPLICATE_PATIENT',
      `A patient with the same name and phone already exists (${existingDuplicate.patientCode}). Open their returning profile instead.`,
      [{ existingPatientId: existingDuplicate._id.toString(), patientCode: existingDuplicate.patientCode }]
    );
  }

  let settingsSnapshot = null;
  let paymentMethod = '';
  if (collectPayment) {
    settingsSnapshot = await getOrCreateGlobalSettings();
    paymentMethod = String(collectPayment.paymentMethod || '').trim().toUpperCase();
    if (!settingsSnapshot.enabledPaymentMethods.includes(paymentMethod)) {
      throw new ApiError(
        400,
        'PAYMENT_METHOD_DISABLED',
        `Payment method "${paymentMethod}" is not enabled in clinic configuration.`
      );
    }
  }

  const session = await mongoose.startSession();
  let output = null;
  let deferredVisitAudit = null;

  try {
    await session.withTransaction(async () => {
      const seq = await getNextSequence('patientCode', session);
      const patientCode = `BMC-${String(seq).padStart(6, '0')}`;
      const qrPayloadHash = crypto.randomBytes(16).toString('hex');

      const [patient] = await Patient.create(
        [
          {
            patientCode,
            fullName,
            fullNameNormalized,
            sex: payload.sex,
            ageYears: payload.ageYears ?? null,
            phone: payload.phone.trim(),
            address: payload.address.trim(),
            bloodGroup: payload.bloodGroup || 'UNKNOWN',
            maritalStatus: payload.maritalStatus || '',
            qrPayloadHash,
            registeredBy: actor._id,
            updatedBy: actor._id,
          },
        ],
        { session }
      );

      let visitResult = { visit: null, invoice: null, feeItems: [] };
      const effectivePayload = collectPayment
        ? {
            ...payload,
            includeRegistrationFee: true,
            requireRegistrationPaymentGate: false,
            deferAuditLog: true,
          }
        : payload;

      if (payload.createInitialVisit !== false || collectPayment) {
        visitResult = await createVisitAndOptionalInvoice({
          patient,
          payload: effectivePayload,
          actor,
          session,
          reqMeta,
        });
      }

      let paymentDoc = null;
      let receiptDoc = null;
      let invoiceDoc = visitResult.invoice;

      if (collectPayment) {
        const settings = settingsSnapshot || (await getOrCreateGlobalSettings());
        if (!invoiceDoc || roundMoney(invoiceDoc.totalAmount) <= 0) {
          throw new ApiError(
            400,
            'REGISTRATION_INVOICE_REQUIRED',
            'Unable to create registration fee invoice for payment confirmation.'
          );
        }

        const expectedAmount = roundMoney(invoiceDoc.totalAmount);
        const paymentAmount =
          collectPayment.amount != null
            ? roundMoney(collectPayment.amount)
            : expectedAmount;

        if (paymentAmount <= 0 || paymentAmount !== expectedAmount) {
          throw new ApiError(
            400,
            'REGISTRATION_PAYMENT_AMOUNT_MISMATCH',
            `Registration payment amount (${paymentAmount} ${settings.currency}) must match the Admin-configured fee (${expectedAmount} ${settings.currency}).`
          );
        }

        const now = new Date();
        const dateBucket = getDateBucket(now);
        const compactDate = formatCompactDate(now);
        const [paySeq, rcpSeq] = await Promise.all([
          getNextSequence(`payment:${dateBucket}`, session),
          getNextSequence(`receipt:${dateBucket}`, session),
        ]);

        const paymentNumber = `PAY-${compactDate}-${String(paySeq).padStart(4, '0')}`;
        const receiptNumber = `RCP-${compactDate}-${String(rcpSeq).padStart(4, '0')}`;
        const idempotencyKey = resolvedIdempotencyKey || `reg-pay-${crypto.randomUUID()}`;

        const [createdPayment] = await Payment.create(
          [
            {
              paymentNumber,
              invoiceId: invoiceDoc._id,
              visitId: visitResult.visit._id,
              patientId: patient._id,
              amount: paymentAmount,
              paymentMethod,
              externalTransactionRef: collectPayment.externalTransactionRef || '',
              status: 'COMPLETED',
              collectedBy: actor._id,
              collectedAt: now,
              idempotencyKey,
              notes: collectPayment.notes || 'Collected at registration confirmation',
            },
          ],
          { session }
        );

        const invoiceItems = visitResult.feeItems || [];
        const snapshotData = {
          clinicNameEn: settings.clinicNameEn,
          clinicNameAm: settings.clinicNameAm,
          currency: settings.currency,
          receiptNumber,
          paymentNumber,
          invoiceNumber: invoiceDoc.invoiceNumber,
          invoiceCategory: invoiceDoc.invoiceCategory,
          patientCode: patient.patientCode,
          patientName: patient.fullName,
          items: invoiceItems.map((i) => ({
            descriptionEn: i.descriptionEn,
            descriptionAm: i.descriptionAm,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            lineTotal: i.lineTotal,
          })),
          subtotalAmount: invoiceDoc.subtotalAmount,
          discountAmount: invoiceDoc.discountAmount,
          totalAmount: invoiceDoc.totalAmount,
          amountPaidNow: paymentAmount,
          totalPaidToDate: paymentAmount,
          balanceRemaining: 0,
          paymentMethod,
          externalTransactionRef: collectPayment.externalTransactionRef || '',
          paymentDate: now.toISOString(),
          cashierName: actor.displayName || actor.username,
        };

        const [createdReceipt] = await Receipt.create(
          [
            {
              receiptNumber,
              paymentId: createdPayment._id,
              invoiceId: invoiceDoc._id,
              patientId: patient._id,
              issuedBy: actor._id,
              issuedAt: now,
              snapshotData,
            },
          ],
          { session }
        );

        createdPayment.receiptId = createdReceipt._id;
        await createdPayment.save({ session });

        invoiceDoc.paidAmount = paymentAmount;
        invoiceDoc.balanceAmount = 0;
        invoiceDoc.status = 'PAID';
        invoiceDoc.paidAt = now;
        await invoiceDoc.save({ session });

        if (visitResult.visit) {
          visitResult.visit.statusHistory.push({
            status: VISIT_STATUSES.OPD_WAITING,
            changedBy: actor._id,
            changedAt: now,
            note: `Registration payment confirmed (${paymentNumber}) and queued to OPD`,
          });
          await visitResult.visit.save({ session });
        }

        paymentDoc = createdPayment.toObject();
        receiptDoc = createdReceipt.toObject();
      }

      if (!collectPayment) {
        await recordAuditLog({
          actor,
          action: 'PATIENT_REGISTERED',
          entityType: 'Patient',
          entityId: patient._id,
          metadata: {
            patientCode: patient.patientCode,
            fullName: patient.fullName,
          },
          reqMeta,
        });
      } else {
        deferredVisitAudit = {
          patientId: patient._id,
          patientCode: patient.patientCode,
          fullName: patient.fullName,
          visitId: visitResult.visit?._id || null,
          visitNumber: visitResult.visit?.visitNumber || null,
          tokenNumber: visitResult.visit?.tokenNumber || null,
          invoiceNumber: invoiceDoc?.invoiceNumber || null,
          paymentId: paymentDoc?._id || null,
          paymentNumber: paymentDoc?.paymentNumber || null,
          receiptNumber: receiptDoc?.receiptNumber || null,
          amount: paymentDoc?.amount || 0,
        };
      }

      output = {
        patient: patient.toJSON(),
        visit: visitResult.visit,
        invoice: invoiceDoc ? (invoiceDoc.toObject ? invoiceDoc.toObject() : invoiceDoc) : null,
        payment: paymentDoc,
        receipt: receiptDoc,
        idempotentReplay: false,
      };
    });
  } finally {
    await session.endSession();
  }

  if (deferredVisitAudit && output) {
    await Promise.all([
      recordAuditLog({
        actor,
        action: 'PATIENT_REGISTERED',
        entityType: 'Patient',
        entityId: deferredVisitAudit.patientId,
        metadata: {
          patientCode: deferredVisitAudit.patientCode,
          fullName: deferredVisitAudit.fullName,
        },
        reqMeta,
      }),
      deferredVisitAudit.visitId
        ? recordAuditLog({
            actor,
            action: 'VISIT_CREATED',
            entityType: 'PatientVisit',
            entityId: deferredVisitAudit.visitId,
            metadata: {
              visitNumber: deferredVisitAudit.visitNumber,
              patientCode: deferredVisitAudit.patientCode,
              tokenNumber: deferredVisitAudit.tokenNumber,
              invoiceNumber: deferredVisitAudit.invoiceNumber,
            },
            reqMeta,
          })
        : null,
      deferredVisitAudit.paymentId
        ? recordAuditLog({
            actor,
            action: 'PAYMENT_CONFIRMED',
            entityType: 'Payment',
            entityId: deferredVisitAudit.paymentId,
            metadata: {
              paymentNumber: deferredVisitAudit.paymentNumber,
              receiptNumber: deferredVisitAudit.receiptNumber,
              invoiceNumber: deferredVisitAudit.invoiceNumber,
              amount: deferredVisitAudit.amount,
              paymentMethod,
              invoiceStatus: 'PAID',
            },
            reqMeta,
          })
        : null,
    ]);
  }

  if (output?.payment && output?.invoice) {
    const io = getIO();
    if (io) {
      io.emit('payment:confirmed', {
        invoiceId: output.invoice._id.toString(),
        status: output.invoice.status,
        category: output.invoice.invoiceCategory,
      });
    }
  }

  if (output?.visit && output.visit.status !== VISIT_STATUSES.AWAITING_REGISTRATION_PAYMENT) {
    emitQueueUpdate({ action: 'VISIT_CREATED', visitId: output.visit._id.toString() });
    await notifyOpdOfQueuedPatient({
      patient: output.patient,
      visit: output.visit,
      actor,
      fromDepartment: 'RECEPTION',
      reason: output.payment
        ? 'New registration payment confirmed & queued to OPD'
        : 'New patient registration queued to OPD',
    });
  } else if (output?.invoice && !output?.payment) {
    emitQueueUpdate({ action: 'REGISTRATION_PAYMENT_PENDING', visitId: output.visit._id.toString() });
  }

  return output;
};

export const searchPatients = async (
  { q, preset, datePreset, date, singleDate, startDate, endDate, dateRanges, timezone, page = 1, limit = 20 },
  actor = null
) => {
  const filter = {};
  const andClauses = [];
  const resolvedDates = resolveDateIntervals(
    { preset, datePreset, date, singleDate, startDate, endDate, dateRanges, timezone },
    { defaultPreset: null }
  );
  const dateClause = buildDateIntervalsMongoClause(resolvedDates, ['createdAt']);
  if (dateClause) {
    andClauses.push(dateClause);
  }
  if (q) {
    const trimmed = q.trim();
    const regex = new RegExp(escapeRegex(trimmed), 'i');
    const normalizedPhone = trimmed.replace(/[\s()-]/g, '');
    const searchOr = [
      { patientCode: regex },
      { fullName: regex },
      { phone: regex },
      { qrPayloadHash: trimmed },
    ];
    if (normalizedPhone.length >= 4) {
      searchOr.push({ phoneNormalized: new RegExp(escapeRegex(normalizedPhone), 'i') });
      const localEt = normalizedPhone.match(/^0([79]\d{3,})$/);
      if (localEt) {
        searchOr.push({ phoneNormalized: new RegExp(`251${escapeRegex(localEt[1])}`, 'i') });
      }
      const intlEt = normalizedPhone.match(/^\+?251([79]\d{3,})$/);
      if (intlEt) {
        searchOr.push({ phoneNormalized: new RegExp(`0${escapeRegex(intlEt[1])}`, 'i') });
      }
    }
    andClauses.push({ $or: searchOr });
  }
  if (andClauses.length === 1) {
    Object.assign(filter, andClauses[0]);
  } else if (andClauses.length > 1) {
    filter.$and = andClauses;
  }

  const skip = (page - 1) * limit;
  const [patientsRaw, total] = await Promise.all([
    Patient.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('registeredBy', 'username displayName')
      .lean(),
    Patient.countDocuments(filter),
  ]);

  const patients = await enrichPatientsWithStatusAndActivity(
    patientsRaw,
    actor?.role || ROLES.SYSTEM_ADMIN
  );

  return {
    patients,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

export const getPatientProfile = async (patientId, actor = null) => {
  const patient = await Patient.findById(patientId)
    .populate('registeredBy', 'username displayName')
    .lean();

  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }

  const role = actor?.role || ROLES.SYSTEM_ADMIN;
  const canViewFinancials = [ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(role);
  const isLab = role === ROLES.LABORATORY;

  const visitSelect =
    role === ROLES.RECEPTIONIST || isLab
      ? 'visitNumber patientId visitDateBucket tokenNumber visitType priority assignedDepartment assignedDoctorId status registeredBy completedAt consultationStartedAt createdAt updatedAt'
      : undefined;

  const [visits, invoices, recentActivities] = await Promise.all([
    PatientVisit.find({ patientId })
      .select(visitSelect)
      .sort({ createdAt: -1 })
      .populate('registeredBy', 'username displayName')
      .populate('assignedDoctorId', 'username displayName')
      .lean(),
    canViewFinancials
      ? Invoice.find({ patientId })
          .sort({ createdAt: -1 })
          .limit(20)
          .lean()
      : Promise.resolve(undefined),
    buildPatientActivityTimeline(patientId, { viewerRole: role, limit: 15 }),
  ]);

  const enriched = await enrichPatientsWithStatusAndActivity([patient], role);
  const currentStatus = enriched[0]?.currentStatus || null;
  const latestActivity = recentActivities[0] || enriched[0]?.latestActivity || null;

  const safePatient = isLab
    ? {
        _id: patient._id,
        patientCode: patient.patientCode,
        fullName: patient.fullName,
        sex: patient.sex,
        ageYears: patient.ageYears,
        phone: patient.phone,
        registrationDate: patient.registrationDate,
      }
    : patient;

  const result = {
    patient: safePatient,
    visits,
    currentStatus,
    latestActivity,
    recentActivities,
  };

  if (canViewFinancials) {
    result.invoices = invoices || [];
  }

  return result;
};

const FINALIZED_HISTORY_RESULT_STATUSES = new Set([
  'FINALIZED',
  'FINAL',
  'COMPLETED',
  'VERIFIED',
  'PUBLISHED',
  'READY',
]);

const isFinalizedHistoryResult = (res) =>
  Boolean(res && FINALIZED_HISTORY_RESULT_STATUSES.has(String(res.resultStatus || '').trim().toUpperCase()));

const isReportVisibleInHistory = (reqDoc, viewerUser) => {
  if (!reqDoc) return false;
  if (!viewerUser) return true;
  if ([ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER, ROLES.LABORATORY].includes(viewerUser.role)) return true;
  if (viewerUser.role === ROLES.OPD_DOCTOR) {
    if (reqDoc.workflowStatus !== 'RESULTS_READY') return true;
    if (reqDoc.reportRecipientMode !== 'SELECTED') return true;
    const allowedIds = Array.isArray(reqDoc.deliveredToDoctorIds)
      ? reqDoc.deliveredToDoctorIds.map(String)
      : [];
    if (allowedIds.length === 0) return true;
    if (String(reqDoc.orderedByDoctorId?._id || reqDoc.orderedByDoctorId) === String(viewerUser._id)) {
      return true;
    }
    return allowedIds.includes(String(viewerUser._id));
  }
  return false;
};

const detectImagingModality = (it = {}) => {
  const hay = `${it.departmentTypeSnapshot || ''} ${it.testCodeSnapshot || ''} ${it.testNameSnapshotEn || ''}`.toUpperCase();
  if (/\bCT\b|CT[-_\s]|COMPUTED TOMOGRAPHY/.test(hay)) return 'CT';
  if (/\bMRI\b|MRI[-_\s]|MAGNETIC RESONANCE/.test(hay)) return 'MRI';
  if (/X-RAY|XRAY|\bCXR\b|RADIOGRAPH/.test(hay)) return 'XRAY';
  if (/ULTRASOUND|SONOGRAPH|\bUS_|DOPPLER|ECHO/.test(hay)) return 'ULTRASOUND';
  if (it.departmentTypeSnapshot === 'RADIOLOGY' || /\bRAD\b|RADIOLOGY|IMAGING/.test(hay)) return 'RADIOLOGY';
  return 'LABORATORY';
};

const isRadiologyRequestItem = (it = {}) => detectImagingModality(it) !== 'LABORATORY';

export const getRoleScopedPatientHistory = async (patientId, actor, reqMeta = {}) => {
  const patient = await Patient.findById(patientId)
    .populate('registeredBy', 'username displayName role')
    .lean();

  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }

  const role = actor?.role;
  const accessScopeMap = {
    [ROLES.RECEPTIONIST]: 'RECEPTION',
    [ROLES.OPD_DOCTOR]: 'OPD_CLINICAL',
    [ROLES.LABORATORY]: 'LABORATORY_DIAGNOSTICS',
    [ROLES.SYSTEM_ADMIN]: 'ADMIN_FULL',
    [ROLES.DEVELOPER]: 'ADMIN_FULL',
  };
  const accessScope = accessScopeMap[role];
  if (!accessScope) {
    throw new ApiError(403, 'FORBIDDEN_ROLE', 'Not authorized to access patient history.');
  }

  const [enrichedPatientList, activityTimeline] = await Promise.all([
    enrichPatientsWithStatusAndActivity([patient], role),
    buildPatientActivityTimeline(patientId, { viewerRole: role, limit: 80 }),
  ]);

  const currentStatus = enrichedPatientList[0]?.currentStatus || null;
  const latestActivity = activityTimeline[0] || enrichedPatientList[0]?.latestActivity || null;

  await recordAuditLog({
    actor,
    action: 'PATIENT_HISTORY_VIEWED',
    entityType: 'Patient',
    entityId: patient._id,
    metadata: {
      patientCode: patient.patientCode,
      role,
      accessScope,
      sensitiveClinicalAccess: role !== ROLES.RECEPTIONIST,
    },
    reqMeta,
  });

  if (role === ROLES.RECEPTIONIST) {
    const [visits, appointments, invoices, payments, receipts, prescriptions] = await Promise.all([
      PatientVisit.find({ patientId })
        .select(
          'visitNumber patientId visitDateBucket tokenNumber visitType priority assignedDepartment assignedDoctorId status registeredBy completedAt createdAt updatedAt'
        )
        .sort({ createdAt: -1 })
        .populate('registeredBy', 'username displayName')
        .populate('assignedDoctorId', 'username displayName')
        .lean(),
      Appointment.find({ patientId })
        .select(
          'appointmentNumber patientId doctorId appointmentDate appointmentTime scheduledAt reason status visitId checkedInAt createdAt updatedAt'
        )
        .sort({ scheduledAt: -1 })
        .populate('doctorId', 'username displayName')
        .lean(),
      Invoice.find({ patientId }).sort({ createdAt: -1 }).lean(),
      Payment.find({ patientId })
        .sort({ collectedAt: -1 })
        .populate('collectedBy', 'username displayName')
        .populate('invoiceId', 'invoiceNumber invoiceCategory status')
        .lean(),
      Receipt.find({ patientId }).sort({ issuedAt: -1 }).lean(),
      Prescription.find({ patientId, prescriptionStatus: { $ne: 'DRAFT' } })
        .select(
          'prescriptionNumber visitId patientId doctorId prescribingDoctorName sourceType prescriptionMethod invoiceId paymentStatus dispenseStatus dispensedBy dispensedAt issuedAt createdAt'
        )
        .sort({ issuedAt: -1 })
        .populate('doctorId', 'username displayName')
        .populate('dispensedBy', 'username displayName')
        .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount')
        .lean(),
    ]);

    const invoiceIds = invoices.map((i) => i._id);
    const rxIds = prescriptions.map((r) => r._id);
    const [invoiceItems, rxItems] = await Promise.all([
      invoiceIds.length ? InvoiceItem.find({ invoiceId: { $in: invoiceIds } }).lean() : Promise.resolve([]),
      rxIds.length
        ? PrescriptionItem.find({ prescriptionId: { $in: rxIds } })
            .select(
              'prescriptionId medicineName strength quantity unitPriceSnapshot dispensedQuantity dispensedBatches itemStatus'
            )
            .lean()
        : Promise.resolve([]),
    ]);

    const itemsByInv = new Map();
    for (const it of invoiceItems) {
      const k = String(it.invoiceId);
      if (!itemsByInv.has(k)) itemsByInv.set(k, []);
      itemsByInv.get(k).push(it);
    }

    const enrichedInvoices = invoices.map((inv) => ({
      ...inv,
      items: itemsByInv.get(String(inv._id)) || [],
    }));

    const regInvoiceItem = invoiceItems.find((it) => it.itemType === 'REGISTRATION');
    const regInvoice = regInvoiceItem
      ? invoices.find((inv) => String(inv._id) === String(regInvoiceItem.invoiceId))
      : null;

    const outstandingBalance = invoices
      .filter((inv) => ['UNPAID', 'PARTIALLY_PAID'].includes(inv.status))
      .reduce((sum, inv) => sum + Number(inv.balanceAmount || 0), 0);

    const rxItemsByRx = new Map();
    for (const ri of rxItems) {
      const k = String(ri.prescriptionId);
      if (!rxItemsByRx.has(k)) rxItemsByRx.set(k, []);
      rxItemsByRx.get(k).push(ri);
    }

    const safePrescriptions = prescriptions.map((rx) => ({
      ...rx,
      items: rxItemsByRx.get(String(rx._id)) || [],
    }));

    return {
      accessScope,
      patient: {
        _id: patient._id,
        patientCode: patient.patientCode,
        fullName: patient.fullName,
        sex: patient.sex,
        ageYears: patient.ageYears,
        phone: patient.phone,
        address: patient.address,
        registrationDate: patient.registrationDate || patient.createdAt,
        registeredBy: patient.registeredBy || null,
        isActive: patient.isActive,
      },
      registrationPaymentStatus: {
        status: regInvoice ? regInvoice.status : 'NOT_APPLICABLE',
        invoiceNumber: regInvoice?.invoiceNumber || null,
        amount: regInvoiceItem ? Number(regInvoiceItem.lineTotal || 0) : 0,
        paidAt:
          regInvoice?.status === 'PAID'
            ? payments.find((p) => String(p.invoiceId?._id || p.invoiceId) === String(regInvoice._id))
                ?.collectedAt || null
            : null,
      },
      currentStatus,
      latestActivity,
      activityTimeline,
      summary: {
        totalVisits: visits.length,
        outstandingBalance: Math.round(outstandingBalance * 100) / 100,
        unpaidInvoicesCount: invoices.filter((i) => ['UNPAID', 'PARTIALLY_PAID'].includes(i.status)).length,
        pendingPrescriptionsCount: safePrescriptions.filter(
          (r) =>
            r.prescriptionMethod === 'CLINIC_PHARMACY' &&
            r.dispenseStatus !== 'DISPENSED' &&
            r.dispenseStatus !== 'CANCELLED'
        ).length,
        upcomingAppointmentsCount: appointments.filter(
          (a) => ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'].includes(a.status) && new Date(a.scheduledAt) >= new Date()
        ).length,
      },
      visits,
      appointments,
      invoices: enrichedInvoices,
      payments,
      receipts,
      outstandingBalance: Math.round(outstandingBalance * 100) / 100,
      prescriptions: safePrescriptions,
    };
  }

  if (role === ROLES.LABORATORY) {
    const [labRequests, ultrasoundReports] = await Promise.all([
      LaboratoryRequest.find({ patientId })
        .select(
          'requestNumber visitId patientId orderedByDoctorId priority workflowStatus paymentStatus sampleNumber sampleType sampleNotes sampleCollectedAt testingStartedAt completedAt reportRecipientMode deliveredToDoctorIds createdAt updatedAt'
        )
        .sort({ createdAt: -1 })
        .populate('orderedByDoctorId', 'username displayName')
        .populate('sampleCollectedBy', 'username displayName')
        .populate('visitId', 'visitNumber tokenNumber status priority createdAt')
        .lean(),
      UltrasoundReport.find({ patientId, reportStatus: 'FINALIZED' })
        .select(
          'reportNumber visitId examinationType reportTitle clinicalIndication technique structuredFindings measurements findings impression recommendations reportStatus finalizedAt examinationDate doctorId'
        )
        .sort({ finalizedAt: -1, createdAt: -1 })
        .populate('doctorId', 'username displayName')
        .populate('visitId', 'visitNumber')
        .lean(),
    ]);

    const reqIds = labRequests.map((r) => r._id);
    const [labItems, labResults] = reqIds.length
      ? await Promise.all([
          LaboratoryRequestItem.find({ labRequestId: { $in: reqIds } })
            .select(
              'labRequestId visitId testTypeId testCodeSnapshot testNameSnapshotEn testNameSnapshotAm departmentTypeSnapshot isPackageSnapshot includedComponentsSnapshot itemStatus createdAt'
            )
            .lean(),
          LaboratoryResult.find({ labRequestId: { $in: reqIds } })
            .populate('enteredBy verifiedBy', 'username displayName')
            .lean(),
        ])
      : [[], []];

    const resultByItemId = new Map(labResults.map((res) => [String(res.labRequestItemId), res]));

    const structuredRequests = labRequests.map((req) => {
      const items = labItems
        .filter((it) => String(it.labRequestId) === String(req._id))
        .map((it) => ({
          ...it,
          isRadiology: isRadiologyRequestItem(it),
          result: resultByItemId.get(String(it._id)) || null,
        }));
      const { paymentStatus, ...safeReq } = req;
      return {
        ...safeReq,
        paymentVerified: paymentStatus === 'PAID' || paymentStatus === 'WAIVED',
        hasRadiology: items.some((it) => it.isRadiology),
        items,
      };
    });

    const radiologyRequests = structuredRequests.filter((r) => r.hasRadiology);

    return {
      accessScope,
      patient: {
        _id: patient._id,
        patientCode: patient.patientCode,
        fullName: patient.fullName,
        sex: patient.sex,
        ageYears: patient.ageYears,
        phone: patient.phone,
        registrationDate: patient.registrationDate || patient.createdAt,
      },
      currentStatus,
      latestActivity,
      activityTimeline,
      summary: {
        totalRequests: structuredRequests.length,
        completedRequests: structuredRequests.filter((r) => r.workflowStatus === 'RESULTS_READY').length,
        pendingRequests: structuredRequests.filter(
          (r) => !['RESULTS_READY', 'CANCELLED'].includes(r.workflowStatus)
        ).length,
        radiologyCount: radiologyRequests.length + ultrasoundReports.length,
      },
      labRequests: structuredRequests,
      radiologyRequests,
      ultrasoundReports,
    };
  }

  // OPD_DOCTOR or SYSTEM_ADMIN clinical & diagnostic records
  const [
    settings,
    visits,
    allergies,
    vitals,
    consultations,
    diagnoses,
    labRequests,
    labResults,
    ultrasoundRequests,
    ultrasoundReports,
    prescriptions,
    appointments,
    rawAdmissions,
  ] = await Promise.all([
    getOrCreateGlobalSettings(),
    PatientVisit.find({ patientId })
      .sort({ createdAt: -1 })
      .populate('registeredBy', 'username displayName')
      .populate('assignedDoctorId', 'username displayName')
      .lean(),
    Allergy.find({ patientId }).sort({ createdAt: -1 }).populate('recordedBy', 'username displayName').lean(),
    VitalSign.find({ patientId }).sort({ recordedAt: -1 }).populate('recordedBy', 'username displayName').lean(),
    Consultation.find({ patientId }).sort({ createdAt: -1 }).populate('doctorId', 'username displayName').lean(),
    Diagnosis.find({ patientId }).sort({ createdAt: -1 }).lean(),
    LaboratoryRequest.find({ patientId })
      .sort({ createdAt: -1 })
      .populate('orderedByDoctorId', 'username displayName')
      .populate('sampleCollectedBy', 'username displayName')
      .lean(),
    LaboratoryResult.find({ patientId }).populate('enteredBy verifiedBy', 'username displayName').lean(),
    UltrasoundRequest.find({ patientId })
      .sort({ createdAt: -1 })
      .populate('requestedBy performedBy', 'username displayName')
      .lean(),
    UltrasoundReport.find({ patientId })
      .sort({ examinationDate: -1, createdAt: -1 })
      .populate('doctorId lastModifiedBy', 'username displayName')
      .lean(),
    Prescription.find({ patientId, prescriptionStatus: { $ne: 'DRAFT' } })
      .select(
        [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(role)
          ? undefined
          : 'prescriptionNumber visitId patientId consultationId doctorId prescribingDoctorName sourceType prescriptionMethod prescriptionStatus paymentStatus dispenseStatus dispensedBy dispensedAt clinicalNotes issuedAt createdAt'
      )
      .sort({ issuedAt: -1 })
      .populate('doctorId', 'username displayName')
      .populate('dispensedBy', 'username displayName')
      .populate(
        [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(role)
          ? { path: 'invoiceId', select: 'invoiceNumber status totalAmount paidAmount balanceAmount' }
          : { path: 'doctorId', select: 'username displayName' }
      )
      .lean(),
    Appointment.find({ patientId })
      .sort({ scheduledAt: -1 })
      .populate('doctorId', 'username displayName')
      .lean(),
    Admission.find({ patientId })
      .sort({ admittedAt: -1, createdAt: -1 })
      .populate('admittingDoctorId', 'username displayName')
      .populate('dischargedBy', 'username displayName')
      .populate('extensionHistory.extendedBy', 'username displayName')
      .populate('invoiceId', 'invoiceNumber status totalAmount paidAmount balanceAmount paidAt')
      .lean(),
  ]);

  const reqIds = labRequests.map((r) => r._id);
  const rxIds = prescriptions.map((p) => p._id);
  const admissionInvoiceIds = rawAdmissions
    .map((a) => a.invoiceId?._id || a.invoiceId)
    .filter(Boolean);
  const [labItems, rxItems, admissionPayments] = await Promise.all([
    reqIds.length ? LaboratoryRequestItem.find({ labRequestId: { $in: reqIds } }).lean() : Promise.resolve([]),
    rxIds.length ? PrescriptionItem.find({ prescriptionId: { $in: rxIds } }).lean() : Promise.resolve([]),
    admissionInvoiceIds.length
      ? Payment.find({ invoiceId: { $in: admissionInvoiceIds } })
          .sort({ collectedAt: -1 })
          .populate('collectedBy', 'username displayName')
          .populate('receiptId', 'receiptNumber issuedAt')
          .lean()
      : Promise.resolve([]),
  ]);

  const admPayByInv = new Map();
  for (const pay of admissionPayments) {
    const invKey = String(pay.invoiceId);
    if (!admPayByInv.has(invKey)) admPayByInv.set(invKey, []);
    admPayByInv.get(invKey).push(pay);
  }

  const admissions = rawAdmissions.map((adm) => {
    const invIdStr = adm.invoiceId?._id ? String(adm.invoiceId._id) : adm.invoiceId ? String(adm.invoiceId) : '';
    return {
      ...adm,
      payments: invIdStr ? admPayByInv.get(invIdStr) || [] : [],
    };
  });

  const visitById = new Map(visits.map((v) => [String(v._id), v]));

  const structuredLabRequests = labRequests.map((req) => {
    const canViewFinal = isReportVisibleInHistory(req, actor);
    const reqItems = labItems.filter((it) => String(it.labRequestId) === String(req._id));
    const items = reqItems.map((it) => {
      const matched =
        labResults.find(
          (res) => String(res.labRequestItemId) === String(it._id) && isFinalizedHistoryResult(res)
        ) ||
        (reqItems.length === 1
          ? labResults.find(
              (res) => String(res.labRequestId) === String(req._id) && isFinalizedHistoryResult(res)
            )
          : null) ||
        null;
      const modality = detectImagingModality(it);
      return {
        ...it,
        modality,
        isRadiology: modality !== 'LABORATORY',
        result: canViewFinal && matched ? { ...matched, resultStatus: 'FINALIZED' } : null,
      };
    });
    const v = visitById.get(String(req.visitId));
    const safeReq = [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(role) ? req : (({ invoiceId, ...rest }) => rest)(req);
    const finalizedItemsCount = items.filter((it) => Boolean(it.result)).length;
    const modalities = [...new Set(items.map((it) => it.modality))];
    return {
      ...safeReq,
      visitNumber: v?.visitNumber || null,
      isFinalized: req.workflowStatus === 'RESULTS_READY' || finalizedItemsCount > 0,
      hasFinalizedResults: finalizedItemsCount > 0,
      reportAccessRestricted: !canViewFinal,
      hasRadiology: items.some((it) => it.isRadiology),
      hasCt: modalities.includes('CT'),
      hasMri: modalities.includes('MRI'),
      modalities,
      items,
    };
  });

  const radiologyReports = structuredLabRequests.filter((r) => r.hasRadiology);
  const ctReports = structuredLabRequests.filter((r) => r.hasCt);
  const mriReports = structuredLabRequests.filter((r) => r.hasMri);

  const structuredPrescriptions = prescriptions.map((rx) => ({
    ...rx,
    visitNumber: visitById.get(String(rx.visitId))?.visitNumber || null,
    items: rxItems.filter((it) => String(it.prescriptionId) === String(rx._id)),
  }));

  let adminFinance = {};
  let auditLogs = [];
  if ([ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(role)) {
    const [invoices, payments, receipts] = await Promise.all([
      Invoice.find({ patientId }).sort({ createdAt: -1 }).lean(),
      Payment.find({ patientId })
        .sort({ collectedAt: -1 })
        .populate('collectedBy', 'username displayName')
        .populate('invoiceId', 'invoiceNumber invoiceCategory status')
        .lean(),
      Receipt.find({ patientId }).sort({ issuedAt: -1 }).lean(),
    ]);
    const invoiceIds = invoices.map((i) => i._id);
    const invoiceItems = invoiceIds.length
      ? await InvoiceItem.find({ invoiceId: { $in: invoiceIds } }).lean()
      : [];
    const itemsByInv = new Map();
    for (const it of invoiceItems) {
      const k = String(it.invoiceId);
      if (!itemsByInv.has(k)) itemsByInv.set(k, []);
      itemsByInv.get(k).push(it);
    }
    const enrichedInvoices = invoices.map((inv) => ({
      ...inv,
      items: itemsByInv.get(String(inv._id)) || [],
    }));
    const regInvoiceItem = invoiceItems.find((it) => it.itemType === 'REGISTRATION');
    const regInvoice = regInvoiceItem
      ? invoices.find((inv) => String(inv._id) === String(regInvoiceItem.invoiceId))
      : null;
    const outstandingBalance = invoices
      .filter((inv) => ['UNPAID', 'PARTIALLY_PAID'].includes(inv.status))
      .reduce((sum, inv) => sum + Number(inv.balanceAmount || 0), 0);

    const relatedIds = [
      String(patient._id),
      ...visits.map((v) => String(v._id)),
      ...invoices.map((i) => String(i._id)),
      ...labRequests.map((l) => String(l._id)),
      ...prescriptions.map((p) => String(p._id)),
      ...ultrasoundReports.map((u) => String(u._id)),
    ];
    auditLogs = await AuditLog.find({
      $or: [
        { entityId: { $in: relatedIds } },
        { 'metadata.patientCode': patient.patientCode },
      ],
      ...(role === ROLES.DEVELOPER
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
    })
      .sort({ timestamp: -1 })
      .limit(60)
      .lean();

    adminFinance = {
      registrationPaymentStatus: {
        status: regInvoice ? regInvoice.status : 'NOT_APPLICABLE',
        invoiceNumber: regInvoice?.invoiceNumber || null,
        amount: regInvoiceItem ? Number(regInvoiceItem.lineTotal || 0) : 0,
      },
      invoices: enrichedInvoices,
      payments,
      receipts,
      outstandingBalance: Math.round(outstandingBalance * 100) / 100,
    };
  }

  const visitTimeline = visits.map((v) => {
    const vId = String(v._id);
    return {
      visit: v,
      vitals: vitals.filter((vt) => String(vt.visitId) === vId),
      consultation: consultations.find((c) => String(c.visitId) === vId) || null,
      diagnoses: diagnoses.filter((d) => String(d.visitId) === vId),
      labRequests: structuredLabRequests.filter((r) => String(r.visitId) === vId),
      ultrasoundRequests: ultrasoundRequests.filter((ur) => String(ur.visitId) === vId),
      ultrasoundReports: ultrasoundReports.filter((u) => String(u.visitId) === vId),
      prescriptions: structuredPrescriptions.filter((p) => String(p.visitId) === vId),
      admissions: admissions.filter((a) => String(a.visitId) === vId),
      ...([ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(role)
        ? { invoices: (adminFinance.invoices || []).filter((inv) => String(inv.visitId) === vId) }
        : {}),
    };
  });

  // Build unified chronological clinical timeline (newest first) for filtering & nested full previews
  const unifiedTimeline = [];
  for (const c of consultations) {
    const v = visitById.get(String(c.visitId));
    const visitDiag = diagnoses.filter((d) => String(d.visitId) === String(c.visitId));
    unifiedTimeline.push({
      id: `tl-consult-${c._id}`,
      entityType: 'CONSULTATION',
      entityId: String(c._id),
      visitId: String(c.visitId || ''),
      visitNumber: v?.visitNumber || '',
      recordType: 'OPD Consultation',
      category: 'CONSULTATION',
      timestamp: c.finalizedAt || c.updatedAt || c.createdAt,
      providerName: c.doctorId?.displayName || c.doctorId?.username || 'OPD Doctor',
      status: c.clinicalStatus || 'DRAFT',
      title: c.chiefComplaint || visitDiag[0]?.description || `OPD Consultation (${v?.visitNumber || ''})`,
      previewText: [
        c.chiefComplaint ? `CC: ${c.chiefComplaint}` : '',
        visitDiag.length ? `Dx: ${visitDiag.map((d) => d.description || d.diagnosisName).join(', ')}` : '',
        c.assessment ? `Assessment: ${c.assessment}` : '',
      ]
        .filter(Boolean)
        .join(' · ') || 'Clinical consultation record',
    });
  }
  for (const vt of vitals) {
    const v = visitById.get(String(vt.visitId));
    unifiedTimeline.push({
      id: `tl-vitals-${vt._id}`,
      entityType: 'VITALS',
      entityId: String(vt._id),
      visitId: String(vt.visitId || ''),
      visitNumber: v?.visitNumber || '',
      recordType: 'Vital Signs',
      category: 'VITALS',
      timestamp: vt.recordedAt || vt.createdAt,
      providerName: vt.recordedBy?.displayName || vt.recordedBy?.username || 'Clinical Staff',
      status: 'RECORDED',
      title: `Vital Signs (${v?.visitNumber || 'Encounter'})`,
      previewText: `BP ${vt.bloodPressureSystolic ?? '—'}/${vt.bloodPressureDiastolic ?? '—'} mmHg · Temp ${vt.temperatureC ?? '—'} °C · Pulse ${vt.pulseBpm ?? vt.pulseRate ?? '—'} bpm · SpO2 ${vt.spo2Percent ?? vt.oxygenSaturation ?? '—'}%`,
    });
  }
  for (const lr of structuredLabRequests) {
    const isCt = lr.hasCt;
    const isMri = lr.hasMri;
    const isRad = lr.hasRadiology;
    const recCategory = isCt ? 'CT' : isMri ? 'MRI' : isRad ? 'RADIOLOGY' : 'LAB_REPORT';
    const recLabel = isCt
      ? 'CT Report'
      : isMri
        ? 'MRI Report'
        : isRad
          ? 'Radiology Report'
          : 'Laboratory Report';
    const testNames = (lr.items || []).map((i) => i.testNameSnapshotEn).filter(Boolean);
    unifiedTimeline.push({
      id: `tl-lab-${lr._id}`,
      entityType: 'LAB_REQUEST',
      entityId: String(lr._id),
      visitId: String(lr.visitId || ''),
      visitNumber: lr.visitNumber || '',
      recordType: recLabel,
      category: recCategory,
      timestamp: lr.completedAt || lr.updatedAt || lr.createdAt,
      providerName: lr.orderedByDoctorId?.displayName || lr.orderedByDoctorId?.username || 'Laboratory',
      status: lr.workflowStatus || 'PENDING',
      title: `${lr.requestNumber} — ${testNames.slice(0, 3).join(', ') || recLabel}${testNames.length > 3 ? ` (+${testNames.length - 3})` : ''}`,
      previewText: `${testNames.length} test(s) · Status: ${lr.workflowStatus}${lr.hasFinalizedResults ? ' · Finalized results available' : ''}`,
    });
  }
  for (const us of ultrasoundReports) {
    const v = visitById.get(String(us.visitId));
    unifiedTimeline.push({
      id: `tl-us-${us._id}`,
      entityType: 'ULTRASOUND_REPORT',
      entityId: String(us._id),
      visitId: String(us.visitId || ''),
      visitNumber: v?.visitNumber || '',
      recordType: 'Ultrasound Report',
      category: 'ULTRASOUND',
      timestamp: us.finalizedAt || us.examinationDate || us.updatedAt || us.createdAt,
      providerName: us.doctorId?.displayName || us.doctorId?.username || 'Sonographer / OPD Doctor',
      status: us.reportStatus || us.status || 'DRAFT',
      title: `${us.reportNumber || ''} — ${us.reportTitle || us.examinationType || 'Ultrasound Examination'}`,
      previewText: us.impression || us.findings || us.clinicalIndication || 'Ultrasound examination report',
    });
  }
  for (const rx of structuredPrescriptions) {
    const medSummary = (rx.items || [])
      .map((i) => `${i.medicineName}${i.strength ? ` ${i.strength}` : ''}`)
      .filter(Boolean);
    unifiedTimeline.push({
      id: `tl-rx-${rx._id}`,
      entityType: 'PRESCRIPTION',
      entityId: String(rx._id),
      visitId: String(rx.visitId || ''),
      visitNumber: rx.visitNumber || '',
      recordType: 'Prescription',
      category: 'PRESCRIPTION',
      timestamp: rx.issuedAt || rx.createdAt,
      providerName: rx.doctorId?.displayName || rx.prescribingDoctorName || 'OPD Doctor',
      status: rx.dispenseStatus || rx.prescriptionStatus || 'SUBMITTED',
      title: `${rx.prescriptionNumber} — ${medSummary.slice(0, 3).join(', ') || 'Medication Order'}${medSummary.length > 3 ? ` (+${medSummary.length - 3})` : ''}`,
      previewText: `${(rx.items || []).length} medicine(s) · ${rx.prescriptionMethod || 'CLINIC_PHARMACY'} · Payment: ${rx.paymentStatus || '—'} · Dispense: ${rx.dispenseStatus || '—'}`,
    });
  }
  for (const adm of admissions) {
    const v = visitById.get(String(adm.visitId));
    unifiedTimeline.push({
      id: `tl-adm-${adm._id}`,
      entityType: 'ADMISSION',
      entityId: String(adm._id),
      visitId: String(adm.visitId || ''),
      visitNumber: v?.visitNumber || '',
      recordType: 'Clinic Admission',
      category: 'ADMISSION',
      timestamp: adm.admittedAt || adm.createdAt,
      providerName: adm.admittingDoctorId?.displayName || adm.admittingDoctorId?.username || 'OPD Doctor',
      status: adm.admissionStatus || 'ADMITTED',
      title: `${adm.admissionNumber} — Room ${adm.roomNumberSnapshot} / Bed ${adm.bedNumberSnapshot}`,
      previewText: `${adm.billableDays || 1} day(s) @ ${Number(adm.dailyRateSnapshot || 0).toFixed(0)} ${adm.currencySnapshot || 'ETB'}/day · Total: ${Number(adm.totalAdmissionFee || 0).toFixed(2)} · Balance: ${Number(adm.remainingBalance || 0).toFixed(2)} (${adm.paymentStatus})`,
    });
    if (adm.actualDischargeAt) {
      unifiedTimeline.push({
        id: `tl-disc-${adm._id}`,
        entityType: 'ADMISSION',
        entityId: String(adm._id),
        visitId: String(adm.visitId || ''),
        visitNumber: v?.visitNumber || '',
        recordType: 'Discharge Record',
        category: 'DISCHARGE',
        timestamp: adm.actualDischargeAt,
        providerName: adm.dischargedBy?.displayName || adm.dischargedBy?.username || 'OPD Doctor',
        status: 'DISCHARGED',
        title: `Discharged — ${adm.admissionNumber} (Bed ${adm.bedNumberSnapshot})`,
        previewText: adm.dischargeNotes || `Released from Room ${adm.roomNumberSnapshot} / Bed ${adm.bedNumberSnapshot}`,
      });
    }
  }
  unifiedTimeline.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());

  const followUpRecommendations = [
    ...consultations
      .filter((c) => Boolean(c.followUpInstructions?.trim()) || Boolean(c.followUpDate))
      .map((c) => {
        const v = visitById.get(String(c.visitId));
        return {
          id: `fu-c-${c._id}`,
          source: 'CONSULTATION',
          visitNumber: v?.visitNumber || null,
          date: c.finalizedAt || c.updatedAt || c.createdAt,
          followUpDate: c.followUpDate || null,
          doctorName: c.doctorId?.displayName || c.doctorId?.username || 'OPD Doctor',
          text: c.followUpInstructions || 'Scheduled clinical follow-up',
        };
      }),
    ...ultrasoundReports
      .filter((u) => Boolean(u.recommendations?.trim()))
      .map((u) => {
        const v = visitById.get(String(u.visitId));
        return {
          id: `fu-us-${u._id}`,
          source: 'ULTRASOUND',
          visitNumber: v?.visitNumber || null,
          date: u.finalizedAt || u.examinationDate || u.updatedAt || u.createdAt,
          followUpDate: null,
          doctorName: u.doctorId?.displayName || u.doctorId?.username || 'OPD Doctor',
          text: u.recommendations,
        };
      }),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const servicePaymentSummary = {
    totalVisits: visits.length,
    labRequestsCount: structuredLabRequests.length,
    paidLabRequestsCount: structuredLabRequests.filter((r) =>
      ['PAID', 'WAIVED'].includes(r.paymentStatus)
    ).length,
    unpaidLabRequestsCount: structuredLabRequests.filter(
      (r) => !['PAID', 'WAIVED', 'CANCELLED'].includes(r.paymentStatus) && r.workflowStatus !== 'CANCELLED'
    ).length,
    ultrasoundRequestsCount: ultrasoundRequests.length,
    paidUltrasoundRequestsCount: ultrasoundRequests.filter((u) =>
      ['PAID', 'WAIVED'].includes(u.paymentStatus)
    ).length,
    unpaidUltrasoundRequestsCount: ultrasoundRequests.filter(
      (u) => u.paymentStatus === 'AWAITING_PAYMENT' && u.status !== 'CANCELLED'
    ).length,
    prescriptionsCount: structuredPrescriptions.length,
    paidPrescriptionsCount: structuredPrescriptions.filter((p) => p.paymentStatus === 'PAID').length,
    dispensedPrescriptionsCount: structuredPrescriptions.filter(
      (p) => p.dispenseStatus === 'DISPENSED'
    ).length,
  };

  const payload = {
    accessScope,
    clinicInfo: {
      clinicNameEn: settings?.clinicNameEn || 'Bethzatha Medium Clinic',
      address: settings?.address || '',
      phone: settings?.phone || '',
      email: settings?.email || '',
      currency: settings?.currency || 'ETB',
      timezone: settings?.timezone || 'Africa/Addis_Ababa',
    },
    patient,
    currentStatus,
    latestActivity,
    activityTimeline,
    unifiedTimeline,
    servicePaymentSummary,
    summary: {
      totalVisits: visits.length,
      totalConsultations: consultations.length,
      totalVitalSigns: vitals.length,
      totalLabRequests: structuredLabRequests.length,
      totalRadiologyReports: radiologyReports.length,
      totalCtReports: ctReports.length,
      totalMriReports: mriReports.length,
      totalPrescriptions: structuredPrescriptions.length,
      totalUltrasounds: ultrasoundReports.length,
      totalAdmissions: admissions.length,
      activeAdmissionsCount: admissions.filter((a) => !['DISCHARGED', 'CANCELLED'].includes(a.admissionStatus)).length,
      totalAdmissionExtensions: admissions.reduce((acc, a) => acc + (a.extensionHistory?.length || 0), 0),
      activeAllergiesCount: allergies.filter((a) => a.status === 'ACTIVE').length,
      ...([ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(role)
        ? {
            outstandingBalance: adminFinance.outstandingBalance,
            auditEventsCount: auditLogs.length,
          }
        : {}),
    },
    allergies,
    appointments,
    followUpRecommendations,
    visits,
    visitTimeline,
    consultations,
    vitalSigns: vitals,
    diagnoses,
    labRequests: structuredLabRequests,
    radiologyReports,
    ctReports,
    mriReports,
    ultrasoundRequests,
    ultrasoundReports,
    prescriptions: structuredPrescriptions,
    admissions,
  };

  if ([ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(role)) {
    Object.assign(payload, adminFinance, { auditLogs });
  }

  return payload;
};

export const updatePatientDemographics = async (patientId, payload, actor, reqMeta = {}) => {
  const patient = await Patient.findById(patientId);
  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }

  const editableFields = [
    'fullName',
    'sex',
    'ageYears',
    'phone',
    'address',
    'bloodGroup',
    'maritalStatus',
  ];

  for (const field of editableFields) {
    if (payload[field] !== undefined) {
      patient[field] =
        typeof payload[field] === 'string' ? payload[field].trim() : payload[field];
    }
  }

  patient.updatedBy = actor._id;
  await patient.save();

  await recordAuditLog({
    actor,
    action: 'PATIENT_DEMOGRAPHICS_UPDATED',
    entityType: 'Patient',
    entityId: patient._id,
    metadata: {
      patientCode: patient.patientCode,
      updatedFields: Object.keys(payload),
    },
    reqMeta,
  });

  return patient.toJSON();
};

export const sendVisitToOpd = async (visitId, payload = {}, actor, reqMeta = {}) => {
  const visit = await PatientVisit.findById(visitId);
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit record not found.');
  }

  // Enforce mandatory registration fee payment gate before sending to OPD
  const visitInvoices = await Invoice.find({
    visitId: visit._id,
    status: { $ne: 'VOIDED' },
  }).lean();
  if (visitInvoices.length > 0) {
    const regItems = await InvoiceItem.find({
      invoiceId: { $in: visitInvoices.map((i) => i._id) },
      itemType: 'REGISTRATION',
    }).lean();
    if (regItems.length > 0) {
      const regInvoiceIds = new Set(regItems.map((ri) => ri.invoiceId.toString()));
      const unpaidRegInv = visitInvoices.find(
        (inv) => regInvoiceIds.has(inv._id.toString()) && inv.status !== 'PAID'
      );
      if (unpaidRegInv) {
        throw new ApiError(
          409,
          'REGISTRATION_PAYMENT_REQUIRED',
          `Registration fee payment (${Number(unpaidRegInv.balanceAmount).toFixed(2)} ETB on ${unpaidRegInv.invoiceNumber}) must be completed before sending this patient to OPD.`
        );
      }
    }
  }

  let assignedDoctor = null;
  if (payload.recipientMode === 'DEFAULT_ADMIN') {
    assignedDoctor = await User.findOne({ role: ROLES.SYSTEM_ADMIN, isActive: true })
      .select('_id username displayName role isActive')
      .sort({ createdAt: 1 })
      .lean();
    if (!assignedDoctor) {
      throw new ApiError(400, 'INVALID_DOCTOR', 'No active Default Admin account configured.');
    }
    visit.assignedDoctorId = assignedDoctor._id;
    visit.recipientMode = 'DEFAULT_ADMIN';
  } else if (payload.recipientMode === 'ALL_OPD') {
    visit.assignedDoctorId = null;
    visit.recipientMode = 'ALL_OPD';
  } else if (payload.assignedDoctorId) {
    assignedDoctor = await User.findById(payload.assignedDoctorId).lean();
    if (
      !assignedDoctor ||
      ![ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN].includes(assignedDoctor.role) ||
      !assignedDoctor.isActive
    ) {
      throw new ApiError(400, 'INVALID_DOCTOR', 'Selected OPD physician is invalid or inactive.');
    }
    visit.assignedDoctorId = assignedDoctor._id;
    visit.recipientMode =
      assignedDoctor.role === ROLES.SYSTEM_ADMIN ? 'DEFAULT_ADMIN' : 'SPECIFIC_USER';
  }
  if (!visit.originalSenderUserId && actor?._id) {
    visit.originalSenderUserId = actor._id;
  }

  if (payload.priority) visit.priority = payload.priority;
  if (payload.chiefComplaint !== undefined && payload.chiefComplaint.trim()) {
    visit.chiefComplaint = payload.chiefComplaint.trim();
  }

  visit.assignedDepartment = 'OPD';
  visit.status = VISIT_STATUSES.OPD_WAITING;
  visit.statusHistory.push({
    status: VISIT_STATUSES.OPD_WAITING,
    changedBy: actor._id,
    changedAt: new Date(),
    note: assignedDoctor
      ? `Sent from Reception to Dr. ${assignedDoctor.displayName || assignedDoctor.username}`
      : 'Sent from Reception to OPD Queue',
  });
  await visit.save();

  const patient = await Patient.findById(visit.patientId).lean();

  await recordAuditLog({
    actor,
    action: 'PATIENT_SENT_TO_OPD',
    entityType: 'PatientVisit',
    entityId: visit._id,
    metadata: {
      visitNumber: visit.visitNumber,
      patientCode: patient?.patientCode || '',
      assignedDoctorId: visit.assignedDoctorId ? String(visit.assignedDoctorId) : null,
      assignedDoctorName: assignedDoctor ? assignedDoctor.displayName || assignedDoctor.username : null,
    },
    reqMeta,
  });

  emitQueueUpdate({
    action: 'PATIENT_SENT_TO_OPD',
    visitId: visit._id.toString(),
    assignedDoctorId: visit.assignedDoctorId ? String(visit.assignedDoctorId) : null,
  });

  if (patient) {
    await notifyOpdOfQueuedPatient({
      patient,
      visit,
      actor,
      fromDepartment: 'RECEPTION',
      reason: 'Sent from Reception to OPD consultation',
    });
  }

  const populated = await PatientVisit.findById(visit._id)
    .populate('patientId', 'patientCode fullName sex ageYears phone address')
    .populate('assignedDoctorId', 'username displayName')
    .lean();

  return populated;
};

const ACTIVE_VISIT_STATUSES = [
  VISIT_STATUSES.OPD_WAITING,
  VISIT_STATUSES.IN_CONSULTATION,
  VISIT_STATUSES.LAB_PAYMENT_PENDING,
  VISIT_STATUSES.LAB_PAYMENT_CONFIRMED,
  VISIT_STATUSES.SAMPLE_COLLECTION,
  VISIT_STATUSES.IN_TESTING,
  VISIT_STATUSES.LAB_RESULTS_READY,
  VISIT_STATUSES.ULTRASOUND_PAYMENT_PENDING,
  VISIT_STATUSES.ULTRASOUND_READY,
];

const ensureCanCreateReturningVisit = async (patientId) => {
  // First expire any previous-day unfinished OPD queue entries so returning patients
  // from prior clinic days are never blocked by stale active visits.
  await expirePreviousDayOpdQueueEntries({ force: true, emitSocket: false });
  const todayBucket = getClinicTodayBucket();

  const unpaidInitial = await PatientVisit.findOne({
    patientId,
    status: VISIT_STATUSES.AWAITING_REGISTRATION_PAYMENT,
  })
    .sort({ createdAt: -1 })
    .lean();

  if (unpaidInitial) {
    throw new ApiError(
      409,
      'REGISTRATION_PAYMENT_REQUIRED',
      `Initial new-patient registration payment for ${unpaidInitial.visitNumber} must be completed at Cashier before reactivating this card.`
    );
  }

  // Strictly block duplicate ACTIVE OPD queue entries on the SAME clinic day only
  const existingActive = await PatientVisit.findOne({
    patientId,
    visitDateBucket: todayBucket,
    status: { $in: ACTIVE_VISIT_STATUSES },
  })
    .sort({ createdAt: -1 })
    .lean();

  if (existingActive) {
    throw new ApiError(
      409,
      'ACTIVE_VISIT_EXISTS',
      `Patient already has an active OPD queue entry for today (${existingActive.visitNumber} · ${existingActive.status}). Open today's existing visit instead of creating a duplicate queue entry.`,
      { activeVisit: existingActive }
    );
  }
};

export const reactivatePatientCard = async (patientId, payload = {}, actor, reqMeta = {}) => {
  const patient = await Patient.findById(patientId);
  if (!patient || !patient.isActive) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Active patient record not found.');
  }

  await ensureCanCreateReturningVisit(patient._id);

  let assignedDoctor = null;
  if (payload.assignedDoctorId) {
    assignedDoctor = await User.findById(payload.assignedDoctorId).lean();
    if (
      !assignedDoctor ||
      ![ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN].includes(assignedDoctor.role) ||
      !assignedDoctor.isActive
    ) {
      throw new ApiError(400, 'INVALID_DOCTOR', 'Selected OPD physician is invalid or inactive.');
    }
  }

  const session = await mongoose.startSession();
  let result = null;
  let demographicsChanged = false;

  try {
    await session.withTransaction(async () => {
      const demo = payload.demographics || {};
      if (demo.fullName !== undefined) {
        const cleanedName = String(demo.fullName).trim().replace(/\s+/g, ' ');
        if (cleanedName) {
          patient.fullName = cleanedName;
          patient.fullNameNormalized = cleanedName.toLowerCase();
          demographicsChanged = true;
        }
      }
      if (demo.sex !== undefined) {
        patient.sex = demo.sex;
        demographicsChanged = true;
      }
      if (demo.ageYears !== undefined) {
        patient.ageYears = demo.ageYears;
        demographicsChanged = true;
      }
      if (demo.phone !== undefined) {
        const cleanedPhone = String(demo.phone).trim();
        if (cleanedPhone) {
          patient.phone = cleanedPhone;
          patient.phoneNormalized = cleanedPhone.replace(/[\s()-]/g, '');
          demographicsChanged = true;
        }
      }
      if (demo.address !== undefined) {
        const cleanedAddress = String(demo.address).trim();
        if (cleanedAddress) {
          patient.address = cleanedAddress;
          demographicsChanged = true;
        }
      }
      if (demographicsChanged) {
        await patient.save({ session });
      }

      result = await createVisitAndOptionalInvoice({
        patient,
        payload: {
          visitType: payload.visitType || 'FOLLOW_UP',
          priority: payload.priority || 'NORMAL',
          assignedDepartment: 'OPD',
          assignedDoctorId: assignedDoctor ? assignedDoctor._id : null,
          chiefComplaint: payload.chiefComplaint || '',
          includeConsultationFee: Boolean(payload.includeConsultationFee),
          // Hardcoded server-side rule: returning patient card reactivation is always 0 ETB registration fee
          isReturningVisit: true,
          includeRegistrationFee: false,
          requireRegistrationPaymentGate: false,
        },
        actor,
        session,
        reqMeta,
      });
    });
  } finally {
    await session.endSession();
  }

  await recordAuditLog({
    actor,
    action: 'PATIENT_CARD_REACTIVATED',
    entityType: 'PatientVisit',
    entityId: result.visit._id,
    metadata: {
      patientCode: patient.patientCode,
      visitNumber: result.visit.visitNumber,
      tokenNumber: result.visit.tokenNumber,
      registrationFeeAmount: 0,
      assignedDoctorId: assignedDoctor ? String(assignedDoctor._id) : null,
      demographicsChanged,
    },
    reqMeta,
  });

  emitQueueUpdate({
    action: 'PATIENT_CARD_REACTIVATED',
    visitId: result.visit._id.toString(),
    assignedDoctorId: assignedDoctor ? String(assignedDoctor._id) : null,
  });

  await notifyOpdOfQueuedPatient({
    patient,
    visit: result.visit,
    actor,
    fromDepartment: 'RECEPTION',
    reason: 'Returning patient card reactivated (0 ETB registration fee) and sent to OPD',
  });

  const populatedVisit = await PatientVisit.findById(result.visit._id)
    .populate('patientId', 'patientCode fullName sex ageYears phone address')
    .populate('assignedDoctorId', 'username displayName')
    .lean();

  return {
    patient: patient.toJSON(),
    visit: populatedVisit || result.visit,
    invoice: result.invoice,
    registrationFeeAmount: 0,
    reactivated: true,
  };
};

export const createNewVisitForPatient = async (payload, actor, reqMeta = {}) => {
  const patient = await Patient.findById(payload.patientId);
  if (!patient || !patient.isActive) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Active patient record not found.');
  }

  await ensureCanCreateReturningVisit(patient._id);

  const session = await mongoose.startSession();
  let result = null;

  try {
    await session.withTransaction(async () => {
      result = await createVisitAndOptionalInvoice({
        patient,
        payload: {
          ...payload,
          // Always enforce 0 ETB registration fee for returning patient visits
          isReturningVisit: true,
          includeRegistrationFee: false,
          requireRegistrationPaymentGate: false,
        },
        actor,
        session,
        reqMeta,
      });
    });
  } finally {
    await session.endSession();
  }

  emitQueueUpdate({ action: 'VISIT_CREATED', visitId: result.visit._id.toString() });
  await notifyOpdOfQueuedPatient({
    patient,
    visit: result.visit,
    actor,
    fromDepartment: 'RECEPTION',
    reason: 'Returning patient check-in queued to OPD (0 ETB registration fee)',
  });

  return {
    patient: patient.toJSON(),
    visit: result.visit,
    invoice: result.invoice,
    registrationFeeAmount: 0,
  };
};

export const listVisitQueue = async ({
  q,
  status = 'ALL',
  priority = 'ALL',
  date,
  preset,
  datePreset,
  singleDate,
  startDate,
  endDate,
  dateRanges,
  timezone,
  sortBy = 'tokenNumber',
  sortDir = 'asc',
  page = 1,
  limit = 30,
}) => {
  await expirePreviousDayOpdQueueEntries({ emitSocket: false });
  const todayBucket = getClinicTodayBucket();

  const filter = {};
  const andClauses = [];
  const hasExplicitDate = Boolean(
    date || preset || datePreset || singleDate || startDate || endDate || dateRanges
  );
  const resolvedDates = resolveDateIntervals(
    { date, preset, datePreset, singleDate, startDate, endDate, dateRanges, timezone },
    { defaultPreset: hasExplicitDate ? null : 'TODAY' }
  );
  const visitDateClause = buildVisitDateMongoClause(resolvedDates);
  if (visitDateClause) {
    andClauses.push(visitDateClause);
  }

  if (status && status !== 'ALL') {
    filter.status = status;
  }
  if (priority && priority !== 'ALL') {
    filter.priority = priority;
  }

  if (q) {
    const trimmed = q.trim();
    const regex = new RegExp(escapeRegex(trimmed), 'i');
    const matchingPatients = await Patient.find({
      $or: [{ patientCode: regex }, { fullName: regex }, { phone: regex }],
    })
      .select('_id')
      .lean();
    const patientIds = matchingPatients.map((p) => p._id);

    const orClauses = [{ visitNumber: regex }, { patientId: { $in: patientIds } }];
    if (/^\d+$/.test(trimmed)) {
      orClauses.push({ tokenNumber: Number(trimmed) });
    }
    andClauses.push({ $or: orClauses });
  }

  if (andClauses.length === 1) {
    Object.assign(filter, andClauses[0]);
  } else if (andClauses.length > 1) {
    filter.$and = andClauses;
  }

  const dir = sortDir === 'desc' ? -1 : 1;
  const sortObj = { [sortBy]: dir };

  const skip = (page - 1) * limit;
  const [visits, total] = await Promise.all([
    PatientVisit.find(filter)
      .sort(sortObj)
      .skip(skip)
      .limit(limit)
      .populate('patientId', 'patientCode fullName sex phone ageYears')
      .populate('registeredBy', 'username displayName')
      .populate('assignedDoctorId', 'username displayName')
      .lean(),
    PatientVisit.countDocuments(filter),
  ]);

  const enriched = enrichQueueVisits(visits).map((v) => ({
    ...v,
    queueStatus: computeVisitQueueStatus(v, todayBucket),
  }));

  return {
    visits: enriched,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

export const updateVisitQueueStatus = async (visitId, { status, note }, actor, reqMeta = {}) => {
  const visit = await PatientVisit.findById(visitId);
  if (!visit) {
    throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit record not found.');
  }

  if (status === VISIT_STATUSES.IN_CONSULTATION) {
    if (![ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(actor.role)) {
      throw new ApiError(
        403,
        'FORBIDDEN_ROLE',
        'Only an OPD Doctor can accept a patient into consultation.'
      );
    }
    if (visit.status !== VISIT_STATUSES.OPD_WAITING) {
      throw new ApiError(
        409,
        'INVALID_TRANSITION',
        `Cannot move visit from ${visit.status} to IN_CONSULTATION.`
      );
    }
    visit.assignedDoctorId = actor._id;
  } else if (status === VISIT_STATUSES.CANCELLED) {
    if (![ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(actor.role)) {
      throw new ApiError(403, 'FORBIDDEN_ROLE', 'Not authorized to cancel visit.');
    }
    if (visit.status !== VISIT_STATUSES.OPD_WAITING) {
      throw new ApiError(
        409,
        'INVALID_TRANSITION',
        'Only waiting visits before clinical consultation can be cancelled.'
      );
    }
  } else {
    throw new ApiError(
      400,
      'INVALID_TRANSITION',
      `Transition to ${status} is not permitted from this endpoint.`
    );
  }

  const prevStatus = visit.status;
  visit.status = status;
  if (status === VISIT_STATUSES.CANCELLED || status === VISIT_STATUSES.COMPLETED) {
    visit.queueStatus = 'COMPLETED';
  }
  visit.statusHistory.push({
    status,
    changedBy: actor._id,
    changedAt: new Date(),
    note: note || '',
  });
  await visit.save();

  await recordAuditLog({
    actor,
    action: 'VISIT_STATUS_UPDATED',
    entityType: 'PatientVisit',
    entityId: visit._id,
    metadata: {
      visitNumber: visit.visitNumber,
      from: prevStatus,
      to: status,
    },
    reqMeta,
  });

  emitQueueUpdate({
    action: 'VISIT_STATUS_UPDATED',
    visitId: visit._id.toString(),
    status,
  });

  return visit;
};

export const generatePatientQrCard = async (patientId) => {
  const patient = await Patient.findById(patientId).lean();
  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient record not found.');
  }

  const settings = await getOrCreateGlobalSettings();
  const qrPayload = JSON.stringify({
    v: 1,
    ref: patient.qrPayloadHash,
    code: patient.patientCode,
  });
  const qrDataUrl = await QRCode.toDataURL(qrPayload, { width: 220, margin: 1 });

  return {
    patient,
    clinicName: settings.clinicNameEn,
    qrDataUrl,
    qrPayload,
  };
};

export const lookupPatientByQrPayload = async (qrData, actor, reqMeta = {}) => {
  const raw = String(qrData || '').trim();
  let tokenRef = raw;
  let patientCodeRef = null;

  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      tokenRef = parsed.ref || parsed.token || raw;
      patientCodeRef = parsed.code || parsed.patientCode || null;
    }
  } catch {
    // Plain QR token hash or BMC patient code
  }

  const orClauses = [{ qrPayloadHash: tokenRef }];
  if (patientCodeRef) {
    orClauses.push({ patientCode: String(patientCodeRef).trim().toUpperCase() });
  } else if (/^[A-Z0-9-]+$/i.test(raw)) {
    orClauses.push({ patientCode: raw.toUpperCase() });
  }

  const patient = await Patient.findOne({ $or: orClauses })
    .select('patientCode fullName sex ageYears phone address registrationDate isActive')
    .lean();

  if (!patient) {
    throw new ApiError(404, 'QR_PATIENT_NOT_FOUND', 'No matching clinic patient found for this QR reference.');
  }

  await recordAuditLog({
    actor,
    action: 'PATIENT_QR_SCANNED',
    entityType: 'Patient',
    entityId: patient._id,
    metadata: { patientCode: patient.patientCode },
    reqMeta,
  });

  const canViewVisits = [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER, ROLES.RECEPTIONIST, ROLES.OPD_DOCTOR].includes(actor.role);
  const recentVisits = canViewVisits
    ? await PatientVisit.find({ patientId: patient._id })
        .sort({ createdAt: -1 })
        .limit(5)
        .select('visitNumber tokenNumber status visitType createdAt')
        .lean()
    : [];

  return {
    patient,
    recentVisits,
  };
};

export const generatePatientQrCardPdfBuffer = async (patientId) => {
  const { patient, clinicName, qrDataUrl } = await generatePatientQrCard(patientId);
  const qrBuffer = Buffer.from(qrDataUrl.split(',')[1], 'base64');

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [340, 210], margin: 0 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Outer card border & top branded header bar
    doc.roundedRect(6, 6, 328, 198, 8).fillAndStroke('#FFFFFF', CLINIC_PDF_COLORS.teal);
    doc.rect(6, 6, 328, 44).fill(CLINIC_PDF_COLORS.navy);
    doc.rect(6, 48, 328, 3).fill(CLINIC_PDF_COLORS.teal);

    const logoPath = getOfficialClinicLogoPath();
    let titleX = 16;
    if (logoPath) {
      try {
        doc.image(logoPath, 14, 11, { fit: [34, 30] });
        titleX = 54;
      } catch {
        titleX = 16;
      }
    }

    doc.font('Helvetica-Bold').fontSize(11).fillColor('#FFFFFF').text(String(clinicName).toUpperCase(), titleX, 15, { width: 265, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#99F6E4').text('PERMANENT PATIENT IDENTIFICATION CARD', titleX, 31);

    doc.font('Helvetica-Bold').fontSize(11.5).fillColor(CLINIC_PDF_COLORS.navy).text(patient.fullName || '—', 16, 62, { width: 200 });
    doc.roundedRect(16, 86, 130, 18, 3).fill(CLINIC_PDF_COLORS.softTeal);
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(CLINIC_PDF_COLORS.tealDark).text(`ID: ${patient.patientCode}`, 22, 91, { width: 120 });

    doc.font('Helvetica').fontSize(8.2).fillColor(CLINIC_PDF_COLORS.textSecondary);
    doc.text(`Sex / Age: ${patient.sex || '—'} / ${patient.ageYears != null ? `${patient.ageYears} yrs` : '—'}`, 16, 114);
    doc.text(`Phone: ${patient.phone || '—'}`, 16, 129);
    doc.text(`Registered: ${new Date(patient.registrationDate).toLocaleDateString()}`, 16, 144);

    doc.roundedRect(224, 60, 98, 98, 5).fillAndStroke('#FFFFFF', CLINIC_PDF_COLORS.border);
    doc.image(qrBuffer, 228, 64, { width: 90, height: 90 });

    doc.moveTo(16, 174).lineTo(324, 174).lineWidth(0.5).strokeColor(CLINIC_PDF_COLORS.borderLight).stroke();
    doc.font('Helvetica-Oblique').fontSize(6.8).fillColor(CLINIC_PDF_COLORS.muted).text('Present this permanent card on every clinic visit.', 16, 181, { width: 308, align: 'center' });
    doc.end();
  });
};
