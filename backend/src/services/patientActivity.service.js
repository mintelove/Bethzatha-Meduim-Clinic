import Patient from '../models/Patient.js';
import PatientVisit from '../models/PatientVisit.js';
import Consultation from '../models/Consultation.js';
import LaboratoryRequest from '../models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../models/LaboratoryRequestItem.js';
import Prescription from '../models/Prescription.js';
import UltrasoundReport from '../models/UltrasoundReport.js';
import Appointment from '../models/Appointment.js';
import Invoice from '../models/Invoice.js';
import Payment from '../models/Payment.js';
import { ROLES, VISIT_STATUSES } from '../config/constants.js';
import {
  expirePreviousDayOpdQueueEntries,
  getClinicTodayBucket,
} from './queueLifecycle.service.js';

const RECENT_ACTIVITY_WINDOW_MS = 2 * 60 * 60 * 1000;

export const STATUS_DEFINITIONS = Object.freeze({
  NEWLY_REGISTERED: {
    code: 'NEWLY_REGISTERED',
    label: 'Newly Registered',
    tone: 'info',
    department: 'RECEPTION',
  },
  REGISTRATION_PAYMENT_PENDING: {
    code: 'REGISTRATION_PAYMENT_PENDING',
    label: 'Registration Payment Pending',
    tone: 'warning',
    department: 'RECEPTION',
  },
  REGISTRATION_COMPLETED: {
    code: 'REGISTRATION_COMPLETED',
    label: 'Registration Completed',
    tone: 'success',
    department: 'RECEPTION',
  },
  WAITING_FOR_OPD: {
    code: 'WAITING_FOR_OPD',
    label: 'Waiting for OPD',
    tone: 'info',
    department: 'OPD',
  },
  UNDER_OPD_CONSULTATION: {
    code: 'UNDER_OPD_CONSULTATION',
    label: 'Under OPD Consultation',
    tone: 'info',
    department: 'OPD',
  },
  INVESTIGATION_REQUESTED: {
    code: 'INVESTIGATION_REQUESTED',
    label: 'Investigation Requested',
    tone: 'info',
    department: 'OPD',
  },
  AWAITING_INVESTIGATION_PAYMENT: {
    code: 'AWAITING_INVESTIGATION_PAYMENT',
    label: 'Awaiting Investigation Payment',
    tone: 'warning',
    department: 'RECEPTION',
  },
  LABORATORY_PROCESSING: {
    code: 'LABORATORY_PROCESSING',
    label: 'Laboratory Processing',
    tone: 'info',
    department: 'LABORATORY',
  },
  RADIOLOGY_PROCESSING: {
    code: 'RADIOLOGY_PROCESSING',
    label: 'Radiology Processing',
    tone: 'info',
    department: 'RADIOLOGY',
  },
  RESULTS_READY: {
    code: 'RESULTS_READY',
    label: 'Results Ready',
    tone: 'success',
    department: 'LABORATORY',
  },
  ULTRASOUND_PAYMENT_PENDING: {
    code: 'ULTRASOUND_PAYMENT_PENDING',
    label: 'Ultrasound Payment Pending',
    tone: 'warning',
    department: 'RECEPTION',
  },
  ULTRASOUND_READY: {
    code: 'ULTRASOUND_READY',
    label: 'Ultrasound Paid / Ready for Exam',
    tone: 'success',
    department: 'ULTRASOUND',
  },
  RETURNED_TO_OPD: {
    code: 'RETURNED_TO_OPD',
    label: 'Returned to OPD Doctor',
    tone: 'success',
    department: 'OPD',
  },
  PRESCRIPTION_SENT_TO_RECEPTION: {
    code: 'PRESCRIPTION_SENT_TO_RECEPTION',
    label: 'Prescription Sent to Reception',
    tone: 'warning',
    department: 'RECEPTION',
  },
  PHARMACY_PAYMENT_PENDING: {
    code: 'PHARMACY_PAYMENT_PENDING',
    label: 'Pharmacy Payment Pending',
    tone: 'warning',
    department: 'RECEPTION',
  },
  MEDICINE_DISPENSING: {
    code: 'MEDICINE_DISPENSING',
    label: 'Medicine Dispensing',
    tone: 'info',
    department: 'PHARMACY',
  },
  VISIT_COMPLETED: {
    code: 'VISIT_COMPLETED',
    label: 'Visit Completed',
    tone: 'success',
    department: 'CLINIC',
  },
  APPOINTMENT_SCHEDULED: {
    code: 'APPOINTMENT_SCHEDULED',
    label: 'Appointment Scheduled',
    tone: 'purple',
    department: 'APPOINTMENTS',
  },
  FOLLOW_UP_REQUIRED: {
    code: 'FOLLOW_UP_REQUIRED',
    label: 'Follow-up Required',
    tone: 'purple',
    department: 'OPD',
  },
  URGENT_ATTENTION: {
    code: 'URGENT_ATTENTION',
    label: 'Urgent / Overdue Attention',
    tone: 'danger',
    department: 'CLINIC',
  },
  EXPIRED: {
    code: 'EXPIRED',
    label: 'Queue Expired (Reactivate Required)',
    tone: 'muted',
    department: 'RECEPTION',
  },
  CANCELLED: {
    code: 'CANCELLED',
    label: 'Visit Cancelled',
    tone: 'danger',
    department: 'RECEPTION',
  },
});

const getActorName = (userObj, fallback = '') => {
  if (!userObj) return fallback || 'Clinic Staff';
  return userObj.displayName || userObj.username || fallback || 'Clinic Staff';
};

const isRadiologyItem = (it = {}) => {
  if (it.departmentTypeSnapshot === 'RADIOLOGY') return true;
  const hay = `${it.testCodeSnapshot || ''} ${it.testNameSnapshotEn || ''}`.toUpperCase();
  return hay.includes('RAD') || hay.includes('ULTRASOUND') || hay.includes('X-RAY') || hay.includes('XRAY') || hay.includes('US_');
};

export const computeCurrentPatientStatus = ({
  patient,
  latestVisit = null,
  activeLabRequests = [],
  activePrescriptions = [],
  upcomingAppointment = null,
  overdueAppointment = null,
  hasUrgentLab = false,
}) => {
  const now = new Date();
  let def = STATUS_DEFINITIONS.NEWLY_REGISTERED;
  let updatedAt = patient?.updatedAt || patient?.createdAt || now;
  let hasUrgentAlert = Boolean(hasUrgentLab || overdueAppointment);

  if (latestVisit) {
    updatedAt = latestVisit.updatedAt || latestVisit.createdAt || updatedAt;
    if (latestVisit.priority === 'EMERGENCY') {
      hasUrgentAlert = true;
    }

    const activeLabsForVisit = activeLabRequests.filter(
      (r) => String(r.visitId) === String(latestVisit._id) && r.workflowStatus !== 'CANCELLED'
    );
    const hasRadiologyPending = activeLabsForVisit.some(
      (r) =>
        ['PAYMENT_CONFIRMED', 'SAMPLE_COLLECTED', 'IN_TESTING'].includes(r.workflowStatus) &&
        Boolean(r.hasRadiology)
    );
    const pendingPayLab = activeLabsForVisit.find(
      (r) => r.workflowStatus === 'REQUESTED' && r.paymentStatus !== 'PAID' && r.paymentStatus !== 'WAIVED'
    );
    const readyLab = activeLabsForVisit.find((r) => r.workflowStatus === 'RESULTS_READY');
    const pendingRx = activePrescriptions.find(
      (rx) =>
        String(rx.visitId) === String(latestVisit._id) &&
        rx.prescriptionMethod === 'CLINIC_PHARMACY' &&
        rx.dispenseStatus !== 'DISPENSED' &&
        rx.dispenseStatus !== 'CANCELLED'
    );

    switch (latestVisit.status) {
      case VISIT_STATUSES.AWAITING_REGISTRATION_PAYMENT:
        def = STATUS_DEFINITIONS.REGISTRATION_PAYMENT_PENDING;
        break;
      case VISIT_STATUSES.OPD_WAITING:
        def = STATUS_DEFINITIONS.WAITING_FOR_OPD;
        break;
      case VISIT_STATUSES.IN_CONSULTATION:
        if (pendingPayLab) {
          def = STATUS_DEFINITIONS.AWAITING_INVESTIGATION_PAYMENT;
        } else if (
          readyLab &&
          (!latestVisit.consultationStartedAt ||
            new Date(readyLab.completedAt || readyLab.updatedAt) >= new Date(latestVisit.consultationStartedAt))
        ) {
          def = STATUS_DEFINITIONS.RETURNED_TO_OPD;
        } else {
          def = STATUS_DEFINITIONS.UNDER_OPD_CONSULTATION;
        }
        break;
      case VISIT_STATUSES.LAB_PAYMENT_PENDING:
        def = pendingPayLab
          ? STATUS_DEFINITIONS.AWAITING_INVESTIGATION_PAYMENT
          : STATUS_DEFINITIONS.INVESTIGATION_REQUESTED;
        break;
      case VISIT_STATUSES.LAB_PAYMENT_CONFIRMED:
      case VISIT_STATUSES.SAMPLE_COLLECTION:
      case VISIT_STATUSES.IN_TESTING:
        def = hasRadiologyPending
          ? STATUS_DEFINITIONS.RADIOLOGY_PROCESSING
          : STATUS_DEFINITIONS.LABORATORY_PROCESSING;
        break;
      case VISIT_STATUSES.LAB_RESULTS_READY:
        def = STATUS_DEFINITIONS.RESULTS_READY;
        break;
      case VISIT_STATUSES.ULTRASOUND_PAYMENT_PENDING:
        def = STATUS_DEFINITIONS.ULTRASOUND_PAYMENT_PENDING;
        break;
      case VISIT_STATUSES.ULTRASOUND_READY:
        def = STATUS_DEFINITIONS.ULTRASOUND_READY;
        break;
      case VISIT_STATUSES.PHARMACY_PAYMENT_PENDING:
        def = pendingRx && pendingRx.paymentStatus !== 'PAID'
          ? STATUS_DEFINITIONS.PHARMACY_PAYMENT_PENDING
          : STATUS_DEFINITIONS.PRESCRIPTION_SENT_TO_RECEPTION;
        break;
      case VISIT_STATUSES.PHARMACY_PAYMENT_CONFIRMED:
      case VISIT_STATUSES.DISPENSING:
        def = STATUS_DEFINITIONS.MEDICINE_DISPENSING;
        break;
      case VISIT_STATUSES.COMPLETED: {
        const completedAt = new Date(latestVisit.completedAt || latestVisit.updatedAt || 0).getTime();
        if (
          upcomingAppointment &&
          new Date(upcomingAppointment.createdAt || upcomingAppointment.scheduledAt).getTime() >= completedAt
        ) {
          def = STATUS_DEFINITIONS.APPOINTMENT_SCHEDULED;
        } else if (overdueAppointment) {
          def = STATUS_DEFINITIONS.FOLLOW_UP_REQUIRED;
        } else {
          def = STATUS_DEFINITIONS.VISIT_COMPLETED;
        }
        break;
      }
      case VISIT_STATUSES.EXPIRED:
        def = STATUS_DEFINITIONS.EXPIRED;
        break;
      case VISIT_STATUSES.CANCELLED:
        def = STATUS_DEFINITIONS.CANCELLED;
        hasUrgentAlert = true;
        break;
      default:
        def = STATUS_DEFINITIONS.WAITING_FOR_OPD;
    }
  } else if (upcomingAppointment) {
    def = STATUS_DEFINITIONS.APPOINTMENT_SCHEDULED;
    updatedAt = upcomingAppointment.updatedAt || upcomingAppointment.createdAt || updatedAt;
  } else if (overdueAppointment) {
    def = STATUS_DEFINITIONS.URGENT_ATTENTION;
    updatedAt = overdueAppointment.scheduledAt || updatedAt;
    hasUrgentAlert = true;
  }

  return {
    code: def.code,
    label: def.label,
    tone: hasUrgentAlert && def.tone !== 'danger' && ['IN_CONSULTATION', 'WAITING_FOR_OPD', 'LABORATORY_PROCESSING'].includes(def.code)
      ? 'danger'
      : def.tone,
    department: def.department,
    visitId: latestVisit ? String(latestVisit._id) : null,
    visitNumber: latestVisit?.visitNumber || null,
    tokenNumber: latestVisit?.tokenNumber ?? null,
    updatedAt,
    hasUrgentAlert,
  };
};

export const buildPatientActivityTimeline = async (
  patientId,
  { viewerRole = ROLES.SYSTEM_ADMIN, limit = 60 } = {}
) => {
  const isClinical = [ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(viewerRole);
  const isLab = viewerRole === ROLES.LABORATORY;
  const isReception = viewerRole === ROLES.RECEPTIONIST;

  const [
    patient,
    visits,
    payments,
    consultations,
    labRequests,
    prescriptions,
    ultrasoundReports,
    appointments,
  ] = await Promise.all([
    Patient.findById(patientId).populate('registeredBy', 'username displayName role').lean(),
    PatientVisit.find({ patientId })
      .sort({ createdAt: -1 })
      .limit(20)
      .populate('registeredBy', 'username displayName role')
      .populate('assignedDoctorId', 'username displayName role')
      .lean(),
    isReception || [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(viewerRole)
      ? Payment.find({ patientId, status: 'COMPLETED' })
          .sort({ collectedAt: -1 })
          .limit(30)
          .populate('collectedBy', 'username displayName role')
          .populate('invoiceId', 'invoiceNumber invoiceCategory totalAmount')
          .lean()
      : Payment.find({ patientId, status: 'COMPLETED' })
          .sort({ collectedAt: -1 })
          .limit(30)
          .populate('collectedBy', 'username displayName role')
          .populate('invoiceId', 'invoiceCategory')
          .lean(),
    Consultation.find({ patientId })
      .sort({ updatedAt: -1 })
      .limit(20)
      .populate('doctorId', 'username displayName role')
      .lean(),
    LaboratoryRequest.find({ patientId })
      .sort({ createdAt: -1 })
      .limit(30)
      .populate('orderedByDoctorId', 'username displayName role')
      .populate('sampleCollectedBy', 'username displayName role')
      .lean(),
    Prescription.find({ patientId, prescriptionStatus: { $ne: 'DRAFT' } })
      .sort({ issuedAt: -1 })
      .limit(30)
      .populate('doctorId', 'username displayName role')
      .populate('dispensedBy', 'username displayName role')
      .lean(),
    UltrasoundReport.find({ patientId })
      .sort({ updatedAt: -1 })
      .limit(20)
      .populate('doctorId', 'username displayName role')
      .lean(),
    Appointment.find({ patientId })
      .sort({ createdAt: -1 })
      .limit(20)
      .populate('doctorId', 'username displayName role')
      .populate('createdBy', 'username displayName role')
      .lean(),
  ]);

  if (!patient) return [];

  const visitById = new Map(visits.map((v) => [String(v._id), v]));
  const labReqIds = labRequests.map((r) => r._id);
  const labItems = labReqIds.length
    ? await LaboratoryRequestItem.find({ labRequestId: { $in: labReqIds } }).lean()
    : [];
  const itemsByLabReq = new Map();
  for (const it of labItems) {
    const k = String(it.labRequestId);
    if (!itemsByLabReq.has(k)) itemsByLabReq.set(k, []);
    itemsByLabReq.get(k).push(it);
  }

  const nowMs = Date.now();
  const events = [];
  const pushEvent = (evt) => {
    if (!evt.timestamp) return;
    const ts = new Date(evt.timestamp);
    events.push({
      ...evt,
      timestamp: ts.toISOString(),
      isRecent: nowMs - ts.getTime() <= RECENT_ACTIVITY_WINDOW_MS,
    });
  };

  // 1. Patient Registration
  pushEvent({
    id: `reg:${patient._id}`,
    type: 'PATIENT_REGISTERED',
    title: 'Reception registered patient',
    description: `Registered patient ID ${patient.patientCode} at front desk.`,
    timestamp: patient.createdAt,
    department: 'RECEPTION',
    actorName: getActorName(patient.registeredBy, 'Reception'),
    actorRole: ROLES.RECEPTIONIST,
    workflowStatus: 'REGISTRATION_COMPLETED',
    statusLabel: 'Registration Completed',
    tone: 'success',
    visitId: null,
    visitNumber: null,
  });

  // 2. Visit Milestones
  for (const v of visits) {
    const visitNumber = v.visitNumber;
    const visitId = String(v._id);
    if (v.status !== VISIT_STATUSES.AWAITING_REGISTRATION_PAYMENT) {
      pushEvent({
        id: `visit-opd:${visitId}`,
        type: 'SENT_TO_OPD',
        title: 'Patient sent to OPD Doctor',
        description: `Visit ${visitNumber} (Token #${v.tokenNumber}) queued to ${v.assignedDoctorId ? `Dr. ${getActorName(v.assignedDoctorId)}` : 'OPD queue'}.`,
        timestamp: v.createdAt,
        department: 'RECEPTION',
        actorName: getActorName(v.registeredBy, 'Reception'),
        actorRole: ROLES.RECEPTIONIST,
        workflowStatus: 'WAITING_FOR_OPD',
        statusLabel: 'Waiting for OPD',
        tone: 'info',
        visitId,
        visitNumber,
      });
    }
    if (v.consultationStartedAt) {
      pushEvent({
        id: `visit-consult-start:${visitId}`,
        type: 'CONSULTATION_STARTED',
        title: 'Doctor started consultation',
        description: isLab
          ? `OPD consultation initiated for visit ${visitNumber}.`
          : `Dr. ${getActorName(v.assignedDoctorId, 'OPD Doctor')} accepted visit ${visitNumber} for OPD consultation.`,
        timestamp: v.consultationStartedAt,
        department: 'OPD',
        actorName: getActorName(v.assignedDoctorId, 'OPD Doctor'),
        actorRole: ROLES.OPD_DOCTOR,
        workflowStatus: 'UNDER_OPD_CONSULTATION',
        statusLabel: 'Under OPD Consultation',
        tone: 'info',
        visitId,
        visitNumber,
      });
    }
    if (v.completedAt || v.status === VISIT_STATUSES.COMPLETED) {
      pushEvent({
        id: `visit-done:${visitId}`,
        type: 'VISIT_COMPLETED',
        title: 'Visit completed',
        description: `Visit ${visitNumber} completed cleanly across clinic workflow.`,
        timestamp: v.completedAt || v.updatedAt,
        department: 'CLINIC',
        actorName: 'Clinic Workflow',
        actorRole: v.assignedDoctorId ? ROLES.OPD_DOCTOR : ROLES.RECEPTIONIST,
        workflowStatus: 'VISIT_COMPLETED',
        statusLabel: 'Visit Completed',
        tone: 'success',
        visitId,
        visitNumber,
      });
    }
  }

  // 3. Payments (scrub exact amounts & invoice/receipt refs for Laboratory role)
  for (const pay of payments) {
    const v = pay.visitId ? visitById.get(String(pay.visitId)) : null;
    const cat = pay.invoiceId?.invoiceCategory || 'CLINIC';
    let title = 'Payment confirmed';
    let description = isLab
      ? `Payment clearance confirmed for ${cat === 'LABORATORY' ? 'laboratory/radiology investigations' : 'clinic service'}.`
      : `Confirmed ${Number(pay.amount || 0).toFixed(2)} ETB (${pay.paymentMethod}) on ${pay.invoiceId?.invoiceNumber || 'invoice'}.`;

    if (cat === 'REGISTRATION_CONSULTATION') {
      title = 'Registration fee payment confirmed';
      if (isLab) continue; // Unrelated front-desk registration fee
    } else if (cat === 'LABORATORY') {
      title = 'Laboratory payment confirmed';
    } else if (cat === 'PHARMACY' || cat === 'PHARMACY_WALK_IN') {
      title = 'Reception collected medicine payment';
      if (isLab) continue; // Unrelated pharmacy cashier receipt
    }

    pushEvent({
      id: `pay:${pay._id}`,
      type: 'PAYMENT_CONFIRMED',
      title,
      description,
      timestamp: pay.collectedAt || pay.createdAt,
      department: 'RECEPTION',
      actorName: isLab ? 'Cashier / Reception' : getActorName(pay.collectedBy, 'Reception'),
      actorRole: ROLES.RECEPTIONIST,
      workflowStatus: cat === 'LABORATORY' ? 'LABORATORY_PROCESSING' : 'REGISTRATION_COMPLETED',
      statusLabel: title,
      tone: 'success',
      visitId: pay.visitId ? String(pay.visitId) : null,
      visitNumber: v?.visitNumber || null,
    });
  }

  // 4. Consultations finalized (never leak clinical notes/assessment to Reception or Lab)
  for (const c of consultations) {
    if (c.clinicalStatus !== 'FINALIZED') continue;
    const v = visitById.get(String(c.visitId));
    pushEvent({
      id: `consult-final:${c._id}`,
      type: 'CONSULTATION_FINALIZED',
      title: 'OPD consultation documented',
      description: isClinical
        ? `Finalized consultation notes${c.assessment ? ` — Assessment recorded` : ''} (v${c.version || 1}).`
        : `Clinical consultation completed by ${getActorName(c.doctorId, 'OPD Doctor')}.`,
      timestamp: c.finalizedAt || c.updatedAt,
      department: 'OPD',
      actorName: getActorName(c.doctorId, 'OPD Doctor'),
      actorRole: ROLES.OPD_DOCTOR,
      workflowStatus: 'UNDER_OPD_CONSULTATION',
      statusLabel: 'Consultation Documented',
      tone: 'info',
      visitId: String(c.visitId),
      visitNumber: v?.visitNumber || null,
    });
  }

  // 5. Laboratory & Radiology Requests
  for (const req of labRequests) {
    const v = visitById.get(String(req.visitId));
    const reqItems = itemsByLabReq.get(String(req._id)) || [];
    const hasRad = reqItems.some(isRadiologyItem);
    const deptLabel = hasRad ? 'RADIOLOGY' : 'LABORATORY';
    const testSummary =
      isClinical || isLab
        ? reqItems.map((i) => i.testNameSnapshotEn).slice(0, 4).join(', ')
        : `${reqItems.length} diagnostic investigation(s)`;

    pushEvent({
      id: `lab-req:${req._id}`,
      type: 'INVESTIGATION_REQUESTED',
      title: 'Doctor requested laboratory tests',
      description: isReception
        ? `Investigation order ${req.requestNumber} (${reqItems.length} item(s)) ordered for ${v?.visitNumber || 'visit'}.`
        : `${req.requestNumber}: ${testSummary || 'Laboratory investigations'} (${req.priority}).`,
      timestamp: req.createdAt,
      department: 'OPD',
      actorName: getActorName(req.orderedByDoctorId, 'OPD Doctor'),
      actorRole: ROLES.OPD_DOCTOR,
      workflowStatus:
        req.paymentStatus === 'PAID' ? 'LABORATORY_PROCESSING' : 'AWAITING_INVESTIGATION_PAYMENT',
      statusLabel: req.paymentStatus === 'PAID' ? 'Laboratory Processing' : 'Awaiting Investigation Payment',
      tone: req.paymentStatus === 'PAID' ? 'info' : 'warning',
      visitId: String(req.visitId),
      visitNumber: v?.visitNumber || null,
    });

    if (req.sampleCollectedAt) {
      pushEvent({
        id: `lab-sample:${req._id}`,
        type: 'LAB_SAMPLE_COLLECTED',
        title: 'Laboratory received patient',
        description: isReception
          ? `${deptLabel} sample processing initiated for ${req.requestNumber}.`
          : `Sample ${req.sampleNumber || ''} (${req.sampleType || 'Specimen'}) collected by ${getActorName(req.sampleCollectedBy, 'Lab Tech')}.`.trim(),
        timestamp: req.sampleCollectedAt,
        department: deptLabel,
        actorName: getActorName(req.sampleCollectedBy, 'Laboratory'),
        actorRole: ROLES.LABORATORY,
        workflowStatus: hasRad ? 'RADIOLOGY_PROCESSING' : 'LABORATORY_PROCESSING',
        statusLabel: hasRad ? 'Radiology Processing' : 'Laboratory Processing',
        tone: 'info',
        visitId: String(req.visitId),
        visitNumber: v?.visitNumber || null,
      });
    }

    if (req.completedAt || req.workflowStatus === 'RESULTS_READY') {
      pushEvent({
        id: `lab-done:${req._id}`,
        type: 'LAB_RESULTS_FINALIZED',
        title: 'Laboratory finalized results',
        description: isReception
          ? `Diagnostic report ${req.requestNumber} completed and returned to OPD Doctor.`
          : `Finalized report ${req.requestNumber} (${testSummary || 'tests'}) delivered back to OPD Doctor.`,
        timestamp: req.completedAt || req.updatedAt,
        department: deptLabel,
        actorName: 'Laboratory',
        actorRole: ROLES.LABORATORY,
        workflowStatus: 'RESULTS_READY',
        statusLabel: 'Results Ready',
        tone: 'success',
        visitId: String(req.visitId),
        visitNumber: v?.visitNumber || null,
      });
    }
  }

  // 6. Ultrasound Reports (visible as clinical/diagnostic milestone to OPD, Admin, and finalized Ultrasound to Lab)
  for (const us of ultrasoundReports) {
    if (isReception) continue; // Reception must not inspect clinical/ultrasound diagnostic reports
    if (isLab && us.reportStatus !== 'FINALIZED') continue;
    const v = visitById.get(String(us.visitId));
    pushEvent({
      id: `us:${us._id}`,
      type: 'ULTRASOUND_REPORT',
      title: us.reportStatus === 'FINALIZED' ? 'Ultrasound report finalized' : 'Ultrasound examination drafted',
      description: `${us.reportTitle || us.examinationType} (${us.reportNumber}) performed by Dr. ${getActorName(us.doctorId, 'OPD Doctor')}.`,
      timestamp: us.finalizedAt || us.updatedAt || us.createdAt,
      department: 'RADIOLOGY',
      actorName: getActorName(us.doctorId, 'OPD Doctor'),
      actorRole: ROLES.OPD_DOCTOR,
      workflowStatus: 'RESULTS_READY',
      statusLabel: us.reportStatus === 'FINALIZED' ? 'Ultrasound Finalized' : 'Ultrasound Draft',
      tone: us.reportStatus === 'FINALIZED' ? 'success' : 'info',
      visitId: String(us.visitId),
      visitNumber: v?.visitNumber || null,
    });
  }

  // 7. Prescriptions & Dispensing (never expose detailed prescription drugs/clinical notes to Lab)
  for (const rx of prescriptions) {
    if (isLab) continue;
    const v = visitById.get(String(rx.visitId));
    const isExternal = rx.prescriptionMethod === 'EXTERNAL_MANUAL';
    pushEvent({
      id: `rx-sent:${rx._id}`,
      type: 'PRESCRIPTION_SENT',
      title: isExternal ? 'External prescription issued' : 'Doctor sent prescription to Reception',
      description: isExternal
        ? `External prescription ${rx.prescriptionNumber} issued for outside pharmacy.`
        : `Prescription ${rx.prescriptionNumber} sent to Reception for pharmacy payment & dispensing.`,
      timestamp: rx.issuedAt || rx.createdAt,
      department: 'OPD',
      actorName: rx.prescribingDoctorName || getActorName(rx.doctorId, 'OPD Doctor'),
      actorRole: ROLES.OPD_DOCTOR,
      workflowStatus: isExternal ? 'VISIT_COMPLETED' : 'PHARMACY_PAYMENT_PENDING',
      statusLabel: isExternal ? 'External Prescription' : 'Prescription Sent to Reception',
      tone: isExternal ? 'info' : 'warning',
      visitId: String(rx.visitId),
      visitNumber: v?.visitNumber || null,
    });

    if (rx.dispensedAt && rx.dispenseStatus === 'DISPENSED') {
      pushEvent({
        id: `rx-disp:${rx._id}`,
        type: 'MEDICINES_DISPENSED',
        title: 'Medicines dispensed',
        description: `Prescription ${rx.prescriptionNumber} dispensed via verified FEFO clinic stock.`,
        timestamp: rx.dispensedAt,
        department: 'PHARMACY',
        actorName: getActorName(rx.dispensedBy, 'Reception / Pharmacy'),
        actorRole: ROLES.RECEPTIONIST,
        workflowStatus: 'VISIT_COMPLETED',
        statusLabel: 'Medicines Dispensed',
        tone: 'success',
        visitId: String(rx.visitId),
        visitNumber: v?.visitNumber || null,
      });
    }
  }

  // 8. Appointments (Reception, OPD, Admin only)
  if (!isLab) {
    for (const appt of appointments) {
      pushEvent({
        id: `appt:${appt._id}`,
        type: 'APPOINTMENT_SCHEDULED',
        title: `Appointment ${appt.status.toLowerCase().replace(/_/g, ' ')}`,
        description: isReception
          ? `${appt.appointmentNumber}: ${appt.appointmentDate} at ${appt.appointmentTime} with Dr. ${getActorName(appt.doctorId)}.`
          : `${appt.appointmentNumber}: ${appt.appointmentDate} ${appt.appointmentTime} — ${appt.reason}.`,
        timestamp: appt.checkedInAt || appt.updatedAt || appt.createdAt,
        department: 'APPOINTMENTS',
        actorName: getActorName(appt.createdBy, 'Reception'),
        actorRole: ROLES.RECEPTIONIST,
        workflowStatus: 'APPOINTMENT_SCHEDULED',
        statusLabel: 'Appointment Scheduled',
        tone: 'purple',
        visitId: appt.visitId ? String(appt.visitId) : null,
        visitNumber: null,
      });
    }
  }

  events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  return events.slice(0, limit);
};

const ACTIVE_CLINICAL_VISIT_STATUSES = [
  'OPD_WAITING',
  'IN_CONSULTATION',
  'LAB_PAYMENT_PENDING',
  'LAB_PAYMENT_CONFIRMED',
  'SAMPLE_COLLECTION',
  'IN_TESTING',
  'LAB_RESULTS_READY',
  'ULTRASOUND_PAYMENT_PENDING',
  'ULTRASOUND_READY',
];

export const enrichPatientsWithStatusAndActivity = async (patients = [], actorRole = ROLES.SYSTEM_ADMIN) => {
  if (!Array.isArray(patients) || patients.length === 0) return [];
  await expirePreviousDayOpdQueueEntries({ emitSocket: false });
  const todayBucket = getClinicTodayBucket();
  const patientIds = patients.map((p) => p._id);
  const now = new Date();
  const isFinancialVisible = [ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(actorRole);
  const isLabVisible = [ROLES.LABORATORY, ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER].includes(actorRole);

  const [visits, labRequests, prescriptions, appointments, unpaidInvoices] = await Promise.all([
    PatientVisit.find({ patientId: { $in: patientIds } })
      .sort({ createdAt: -1 })
      .populate('assignedDoctorId', 'username displayName')
      .lean(),
    LaboratoryRequest.find({ patientId: { $in: patientIds } })
      .sort({ createdAt: -1 })
      .populate('orderedByDoctorId', 'username displayName')
      .lean(),
    Prescription.find({ patientId: { $in: patientIds }, prescriptionStatus: { $ne: 'DRAFT' } })
      .sort({ issuedAt: -1 })
      .populate('doctorId', 'username displayName')
      .lean(),
    Appointment.find({
      patientId: { $in: patientIds },
      status: { $in: ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'] },
    })
      .sort({ scheduledAt: 1 })
      .lean(),
    isFinancialVisible
      ? Invoice.find({
          patientId: { $in: patientIds },
          status: { $in: ['UNPAID', 'PARTIALLY_PAID'] },
        })
          .select('patientId balanceAmount invoiceCategory')
          .lean()
      : Promise.resolve([]),
  ]);

  const labReqIds = labRequests.map((r) => r._id);
  const labItems = labReqIds.length
    ? await LaboratoryRequestItem.find({ labRequestId: { $in: labReqIds } })
        .select('labRequestId departmentTypeSnapshot testCodeSnapshot testNameSnapshotEn')
        .lean()
    : [];

  const radByReqId = new Map();
  for (const it of labItems) {
    if (isRadiologyItem(it)) {
      radByReqId.set(String(it.labRequestId), true);
    }
  }

  const visitsByPatient = new Map();
  for (const v of visits) {
    const pid = String(v.patientId);
    if (!visitsByPatient.has(pid)) visitsByPatient.set(pid, []);
    visitsByPatient.get(pid).push(v);
  }

  const labsByPatient = new Map();
  for (const r of labRequests) {
    const pid = String(r.patientId);
    if (!labsByPatient.has(pid)) labsByPatient.set(pid, []);
    labsByPatient.get(pid).push({ ...r, hasRadiology: radByReqId.get(String(r._id)) || false });
  }

  const rxByPatient = new Map();
  for (const rx of prescriptions) {
    const pid = String(rx.patientId);
    if (!rxByPatient.has(pid)) rxByPatient.set(pid, []);
    rxByPatient.get(pid).push(rx);
  }

  const apptsByPatient = new Map();
  for (const ap of appointments) {
    const pid = String(ap.patientId);
    if (!apptsByPatient.has(pid)) apptsByPatient.set(pid, []);
    apptsByPatient.get(pid).push(ap);
  }

  const unpaidByPatient = new Map();
  for (const inv of unpaidInvoices) {
    const pid = String(inv.patientId);
    const cur = unpaidByPatient.get(pid) || { count: 0, balance: 0 };
    cur.count += 1;
    cur.balance = Math.round((cur.balance + Number(inv.balanceAmount || 0)) * 100) / 100;
    unpaidByPatient.set(pid, cur);
  }

  return patients.map((p) => {
    const pid = String(p._id);
    const pVisits = visitsByPatient.get(pid) || [];
    const latestVisit = pVisits[0] || null;
    const pLabs = labsByPatient.get(pid) || [];
    const pRx = rxByPatient.get(pid) || [];
    const pAppts = apptsByPatient.get(pid) || [];
    const upcomingAppointment = pAppts.find((a) => new Date(a.scheduledAt) >= now) || null;
    const overdueAppointment = pAppts.find((a) => new Date(a.scheduledAt) < now) || null;
    const hasUrgentLab = pLabs.some(
      (l) => ['URGENT', 'STAT'].includes(l.priority) && !['RESULTS_READY', 'CANCELLED'].includes(l.workflowStatus)
    );

    const currentStatus = computeCurrentPatientStatus({
      patient: p,
      latestVisit,
      activeLabRequests: pLabs,
      activePrescriptions: pRx,
      upcomingAppointment,
      overdueAppointment,
      hasUrgentLab,
    });

    // Derive lightweight, role-safe latestActivity without extra per-patient DB calls
    const candidates = [
      {
        title: 'Reception registered patient',
        description: `Registered ${p.patientCode}`,
        timestamp: p.createdAt,
        department: 'RECEPTION',
        actorRole: ROLES.RECEPTIONIST,
        tone: 'success',
      },
    ];
    if (latestVisit) {
      candidates.push({
        title: currentStatus.label,
        description: `Visit ${latestVisit.visitNumber} · ${currentStatus.label}`,
        timestamp: latestVisit.updatedAt || latestVisit.createdAt,
        department: currentStatus.department,
        actorRole: currentStatus.department === 'OPD' ? ROLES.OPD_DOCTOR : ROLES.RECEPTIONIST,
        tone: currentStatus.tone,
      });
    }
    if (pLabs[0]) {
      const latestLab = pLabs[0];
      const labTs = latestLab.completedAt || latestLab.sampleCollectedAt || latestLab.createdAt;
      const labTitle =
        latestLab.workflowStatus === 'RESULTS_READY'
          ? 'Laboratory finalized results'
          : latestLab.sampleCollectedAt
          ? 'Laboratory received patient'
          : 'Doctor requested laboratory tests';
      candidates.push({
        title: labTitle,
        description:
          actorRole === ROLES.RECEPTIONIST
            ? `Order ${latestLab.requestNumber} · ${labTitle}`
            : `${latestLab.requestNumber} · ${labTitle}`,
        timestamp: labTs,
        department: latestLab.hasRadiology ? 'RADIOLOGY' : 'LABORATORY',
        actorRole: latestLab.workflowStatus === 'REQUESTED' ? ROLES.OPD_DOCTOR : ROLES.LABORATORY,
        tone: latestLab.workflowStatus === 'RESULTS_READY' ? 'success' : 'info',
      });
    }
    if (pRx[0] && actorRole !== ROLES.LABORATORY) {
      const latestRx = pRx[0];
      const isDisp = latestRx.dispenseStatus === 'DISPENSED';
      candidates.push({
        title: isDisp ? 'Medicines dispensed' : 'Doctor sent prescription to Reception',
        description: `Prescription ${latestRx.prescriptionNumber} · ${isDisp ? 'Dispensed' : latestRx.paymentStatus}`,
        timestamp: latestRx.dispensedAt || latestRx.issuedAt || latestRx.createdAt,
        department: isDisp ? 'PHARMACY' : 'OPD',
        actorRole: isDisp ? ROLES.RECEPTIONIST : ROLES.OPD_DOCTOR,
        tone: isDisp ? 'success' : 'warning',
      });
    }
    if (upcomingAppointment && actorRole !== ROLES.LABORATORY) {
      candidates.push({
        title: 'Appointment scheduled',
        description: `${upcomingAppointment.appointmentDate} ${upcomingAppointment.appointmentTime}`,
        timestamp: upcomingAppointment.updatedAt || upcomingAppointment.createdAt,
        department: 'APPOINTMENTS',
        actorRole: ROLES.RECEPTIONIST,
        tone: 'purple',
      });
    }

    candidates.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    const topEvt = candidates[0];
    const latestActivity = topEvt
      ? {
          ...topEvt,
          isRecent: Date.now() - new Date(topEvt.timestamp).getTime() <= RECENT_ACTIVITY_WINDOW_MS,
        }
      : null;

    // Daily queue validity: only TODAY's active queue entry blocks reactivation.
    const activeVisit =
      pVisits.find(
        (v) =>
          v.visitDateBucket === todayBucket &&
          ACTIVE_CLINICAL_VISIT_STATUSES.includes(v.status)
      ) || null;
    const unpaidInitialVisit =
      pVisits.find((v) => v.status === 'AWAITING_REGISTRATION_PAYMENT') || null;
    const previousVisitSummary =
      pVisits.length === 0
        ? 'No previous visits'
        : `${pVisits.length} visit${pVisits.length === 1 ? '' : 's'} · Last: ${latestVisit.visitNumber} (${latestVisit.status})`;

    const roleSummary = {
      totalVisits: pVisits.length,
      lastVisitDate: latestVisit?.createdAt || null,
      lastVisitNumber: latestVisit?.visitNumber || null,
      lastVisitStatus: latestVisit?.status || null,
      lastVisitType: latestVisit?.visitType || null,
      hasActiveVisit: Boolean(activeVisit),
      activeVisitId: activeVisit?._id ? String(activeVisit._id) : null,
      activeVisitNumber: activeVisit?.visitNumber || null,
      hasUnpaidInitialRegistration: Boolean(unpaidInitialVisit),
      previousVisitSummary,
    };

    if (isFinancialVisible) {
      const fin = unpaidByPatient.get(pid) || { count: 0, balance: 0 };
      roleSummary.outstandingBalance = fin.balance;
      roleSummary.unpaidInvoiceCount = fin.count;
      roleSummary.pendingPrescriptionsCount = pRx.filter(
        (r) =>
          r.prescriptionMethod === 'CLINIC_PHARMACY' &&
          r.dispenseStatus !== 'DISPENSED' &&
          r.dispenseStatus !== 'CANCELLED'
      ).length;
    }

    if (isLabVisible) {
      roleSummary.totalLabRequests = pLabs.length;
      roleSummary.activeLabRequestsCount = pLabs.filter(
        (l) => !['RESULTS_READY', 'CANCELLED'].includes(l.workflowStatus)
      ).length;
    }

    return {
      ...p,
      registrationDate: p.registrationDate || p.createdAt,
      currentStatus,
      latestActivity,
      hasRecentActivity: Boolean(latestActivity?.isRecent),
      roleSummary,
    };
  });
};
