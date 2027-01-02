import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  Activity,
  Stethoscope,
  FlaskConical,
  FileSearch,
  Pill,
  History,
  AlertTriangle,
  Plus,
  Trash2,
  CheckCircle2,
  Lock,
  Receipt,
  Printer,
  ExternalLink,
  Search,
  Save,
  RotateCcw,
  ScanLine,
  ArrowRight,
  Users,
  Eye,
  X,
  BedDouble,
  ChevronDown,
  FileText,
  ChevronUp,
} from 'lucide-react';
import {
  GlassPanel,
  GlassCard,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassModal,
  GlassNotification,
} from '../../components/glass';
import { opdService } from '../../services/opd.service';
import { receptionService } from '../../services/reception.service';
import { transferService } from '../../services/transfer.service';
import TransferReasonHighlight from '../../components/common/TransferReasonHighlight';
import RecipientSelect from '../../components/common/RecipientSelect';
import LabTestSelector from '../../components/opd/LabTestSelector';
import { labService } from '../../services/lab.service';
import { useSocket } from '../../context/SocketContext';
import { useTransferSuccess } from '../../context/TransferSuccessContext';
import { getLabFlagMeta } from '../../utils/labFlags';
import { ACTIVE_OPD_STATUSES, getVisitStatusMeta } from '../../utils/visitStatus';
import '../../components/glass/PaymentSuccessToast.css';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import PatientHistoryModal from '../../components/common/PatientHistoryModal';
import OpdSectionPreviewModal from '../../components/opd/OpdSectionPreviewModal';
import PosPrescriptionPanel from '../../components/opd/PosPrescriptionPanel';
import ManualPrescriptionPanel from '../../components/opd/ManualPrescriptionPanel';
import ClinicAdmissionTab from '../../components/opd/ClinicAdmissionTab';
import AutosaveStatusIndicator from '../../components/opd/AutosaveStatusIndicator';
import { useConsultationAutosave } from '../../hooks/useConsultationAutosave';
import { useAuth } from '../../context/AuthContext';
import '../../styles/manual-prescription.css';

const OpdUltrasoundPage = lazy(() => import('./OpdUltrasoundPage'));
import {
  DOSAGE_OPTIONS,
  FREQUENCY_OPTIONS,
  DURATION_OPTIONS,
  createEmptyRxItem,
  findCatalogMedicine,
  composePrescriptionInstructions,
  validatePrescriptionItems,
} from '../../constants/prescriptionOptions';

export default function ConsultationWorkspacePage({ initialTab = 'vitals' }) {
  const { visitId: paramVisitId } = useParams();
  const [searchParams] = useSearchParams();
  const visitId = paramVisitId || searchParams.get('visitId') || '';
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const socketCtx = useSocket();
  const { user: currentUser } = useAuth();
  const { showTransferSuccess } = useTransferSuccess();

  const [queueList, setQueueList] = useState([]);
  const [activeVisit, setActiveVisit] = useState(null);
  const [historyData, setHistoryData] = useState(null);
  const [labCatalog, setLabCatalog] = useState({ categories: [], tests: [] });
  const [labRequests, setLabRequests] = useState([]);
  const [recentLabReports, setRecentLabReports] = useState([]);
  const [labResultsError, setLabResultsError] = useState('');
  const [visitUltrasoundRequests, setVisitUltrasoundRequests] = useState([]);
  const [stockMedicines, setStockMedicines] = useState([]);

  const [tab, setTab] = useState(initialTab);
  const [ultrasoundActivated, setUltrasoundActivated] = useState(initialTab === 'ultrasound');
  const [embeddedUsTarget, setEmbeddedUsTarget] = useState({ requestId: '', reportId: '' });
  const [mobileTabsExpanded, setMobileTabsExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Allergy modal
  const [allergyOpen, setAllergyOpen] = useState(false);
  const [allergyForm, setAllergyForm] = useState({
    allergen: '',
    category: 'MEDICATION',
    severity: 'MODERATE',
    reaction: '',
  });

  // Vital Signs form
  const [vitalsForm, setVitalsForm] = useState({
    bloodPressureSystolic: '',
    bloodPressureDiastolic: '',
    temperatureC: '',
    weightKg: '',
    heightCm: '',
    pulseBpm: '',
    respiratoryRate: '',
    spo2Percent: '',
    notes: '',
  });
  const [customMeasurements, setCustomMeasurements] = useState([]);

  // Consultation form
  const [consultForm, setConsultForm] = useState({
    chiefComplaint: '',
    historyOfPresentIllness: '',
    relevantMedicalHistory: '',
    physicalExamination: '',
    clinicalFindings: '',
    assessment: '',
    treatmentPlan: '',
    followUpInstructions: '',
  });
  const [diagnoses, setDiagnoses] = useState([]);
  const [consultationDoc, setConsultationDoc] = useState(null);
  const [amendOpen, setAmendOpen] = useState(false);
  const [amendReason, setAmendReason] = useState('');
  const [returnPayOpen, setReturnPayOpen] = useState(false);
  const [returnPayForm, setReturnPayForm] = useState({
    reason: 'Required payment for ordered clinic services',
    amount: '',
  });
  const [returnRecipient, setReturnRecipient] = useState({
    value: '',
    mode: 'RETURN_TO_SENDER',
    userId: null,
    label: '',
  });

  // Investigation request form
  const [selectedTestIds, setSelectedTestIds] = useState([]);
  const [labPriority, setLabPriority] = useState('ROUTINE');
  const [labNotes, setLabNotes] = useState('');
  const [labRecipient, setLabRecipient] = useState({
    value: '',
    mode: 'ALL_LAB',
    userId: null,
    label: '',
  });
  const [usRecipient, setUsRecipient] = useState({
    value: '',
    mode: 'DEFAULT_ADMIN',
    userId: null,
    label: '',
  });
  const [usRequestForm, setUsRequestForm] = useState({
    examinationType: 'Abdominal Ultrasound',
    clinicalIndication: '',
    priority: 'ROUTINE',
  });
  const [usServiceOptions, setUsServiceOptions] = useState([
    { examinationType: 'Abdominal Ultrasound', price: 500 },
    { examinationType: 'Obstetric / Pelvic Ultrasound', price: 500 },
    { examinationType: 'Pelvic Ultrasound', price: 500 },
    { examinationType: 'Renal Ultrasound', price: 500 },
    { examinationType: 'Thyroid Ultrasound', price: 500 },
    { examinationType: 'Breast Ultrasound', price: 500 },
    { examinationType: 'Prostate Ultrasound', price: 500 },
    { examinationType: 'Soft Tissue Ultrasound', price: 500 },
  ]);
  const [usCurrency, setUsCurrency] = useState('ETB');

  useEffect(() => {
    if (tab !== 'investigations') return undefined;
    let active = true;
    if (typeof opdService.getUltrasoundMeta !== 'function') return undefined;
    const refreshUsServices = () => {
      opdService
        .getUltrasoundMeta()
        .then((meta) => {
          if (!active) return;
          if (Array.isArray(meta?.services) && meta.services.length > 0) {
            setUsServiceOptions(meta.services);
            setUsRequestForm((prev) =>
              meta.services.some((s) => s.examinationType === prev.examinationType)
                ? prev
                : { ...prev, examinationType: meta.services[0].examinationType }
            );
          }
          if (meta?.currency) setUsCurrency(meta.currency);
        })
        .catch(() => {});
    };
    refreshUsServices();
    const socket = socketCtx?.socket;
    if (socket) {
      socket.on('settings:updated', refreshUsServices);
    }
    return () => {
      active = false;
      if (socket) {
        socket.off('settings:updated', refreshUsServices);
      }
    };
  }, [tab, socketCtx?.socket]);

  const selectedInvUsService =
    usServiceOptions.find((s) => s.examinationType === usRequestForm.examinationType) ||
    usServiceOptions[0] ||
    null;

  // Digital prescription options: Option A (Manual, default) | Option B (Existing POS Digital)
  const [rxOption, setRxOption] = useState('OPTION_A');
  const [manualText, setManualText] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [manualDraftId, setManualDraftId] = useState('');

  // Digital prescription form (uses shared createEmptyRxItem from constants/prescriptionOptions.js)
  const [rxMode, setRxMode] = useState('CLINIC_PHARMACY'); // CLINIC_PHARMACY | EXTERNAL_MANUAL
  const [rxNotes, setRxNotes] = useState('');
  const [medSearchQuery, setMedSearchQuery] = useState('');
  const [rxIdempotencyKey, setRxIdempotencyKey] = useState(() => `rx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const [rxDraftSavedAt, setRxDraftSavedAt] = useState(null);
  const [savingRxDraft, setSavingRxDraft] = useState(false);
  const [rxReviewOpen, setRxReviewOpen] = useState(false);
  const [rxInlineError, setRxInlineError] = useState('');
  const [rxModalError, setRxModalError] = useState('');
  const [rxToasts, setRxToasts] = useState([]);
  const rxToastIdRef = useRef(0);
  const pushRxToast = useCallback(({ type = 'success', title, message, meta = [] }) => {
    const id = ++rxToastIdRef.current;
    setRxToasts((prev) => [{ id, type, title, message, meta }, ...prev].slice(0, 3));
    window.setTimeout(() => {
      setRxToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5200);
  }, []);
  const [historyPopupOpen, setHistoryPopupOpen] = useState(false);
  const [activePreviewSection, setActivePreviewSection] = useState(null);
  const [lastSavedExternalRx, setLastSavedExternalRx] = useState(null);
  const [handoffBanner, setHandoffBanner] = useState(() => location.state?.handoffBanner || null);
  const [visitTransfer, setVisitTransfer] = useState(null);
  const lastLoadedDraftVisitRef = useRef(null);
  const hydratedDraftVisitRef = useRef('');
  const [admissionDraft, setAdmissionDraft] = useState(null);
  const workspaceSeqRef = useRef(0);
  const activeVisitIdRef = useRef('');
  const medSearchInputRef = useRef(null);
  const [rxItems, setRxItems] = useState(() => [createEmptyRxItem()]);

  const autosave = useConsultationAutosave({
    visitId: activeVisit?._id || '',
    patientId: activeVisit?.patientId?._id || activeVisit?.patientId || null,
    consultationId: consultationDoc?._id || null,
    activeTab: tab,
    debounceMs: 900,
    enabled: Boolean(activeVisit?._id),
  });

  const handleSwitchTab = useCallback(
    (nextTab) => {
      autosave.flush();
      setTab(nextTab);
      setMobileTabsExpanded(false);
    },
    [autosave]
  );

  // Immediately clear stale patient/visit state whenever the target visitId changes
  useEffect(() => {
    const nextVid = visitId ? String(visitId) : '';
    if (activeVisitIdRef.current && activeVisitIdRef.current !== nextVid) {
      autosave.flush({ overrideVisitId: activeVisitIdRef.current });
      activeVisitIdRef.current = '';
      hydratedDraftVisitRef.current = '';
      setAdmissionDraft(null);
      setActiveVisit(null);
      setVisitTransfer(null);
      setHistoryData(null);
      setLabRequests([]);
      setVisitUltrasoundRequests([]);
      setConsultationDoc(null);
      setDiagnoses([]);
      setSelectedTestIds([]);
      setLabNotes('');
      setVitalsForm({
        bloodPressureSystolic: '',
        bloodPressureDiastolic: '',
        temperatureC: '',
        weightKg: '',
        heightCm: '',
        pulseBpm: '',
        respiratoryRate: '',
        spo2Percent: '',
        notes: '',
      });
      setCustomMeasurements([]);
      setRxReviewOpen(false);
      setHistoryPopupOpen(false);
      setActivePreviewSection(null);
      setUltrasoundActivated(false);
      setEmbeddedUsTarget({ requestId: '', reportId: '' });
      setFeedback(null);
    }
  }, [visitId]);

  useEffect(() => {
    const queryTab = searchParams.get('tab');
    const labReqIdParam = searchParams.get('labRequestId');
    const reviewOosParam = searchParams.get('reviewOos');
    if (reviewOosParam === '1') {
      setRxOption('OPTION_A');
    }
    if (['vitals', 'consultation', 'ultrasound', 'investigations', 'results', 'prescription', 'admission', 'history'].includes(queryTab)) {
      setTab(queryTab);
    } else if (labReqIdParam) {
      setTab('results');
    } else {
      setTab(initialTab);
    }
  }, [initialTab, searchParams]);

  useEffect(() => {
    if (tab === 'ultrasound') {
      setUltrasoundActivated(true);
    }
  }, [tab]);

  const loadWorkspace = useCallback(async () => {
    const seq = ++workspaceSeqRef.current;
    setLoading(true);
    setLabResultsError('');
    try {
      const [queue, catalog, stockRes, recentReports] = await Promise.all([
        opdService.getQueue(),
        opdService.getLabCatalog(),
        receptionService.getStockOverview({ limit: 500 }).catch(() => ({ items: [] })),
        typeof opdService.getRecentLabReports === 'function'
          ? Promise.resolve(opdService.getRecentLabReports({ limit: 25 })).catch(() => [])
          : Promise.resolve([]),
      ]);
      if (seq !== workspaceSeqRef.current) return;
      const activeQueueList = (queue || []).filter((v) => ACTIVE_OPD_STATUSES.includes(v.status));
      setQueueList(activeQueueList);
      setLabCatalog(catalog || { categories: [], tests: [] });
      setStockMedicines(stockRes?.items || []);
      setRecentLabReports(Array.isArray(recentReports) ? recentReports : []);

      const wantsResultsTab = initialTab === 'results' || searchParams.get('tab') === 'results';
      let targetVisit = visitId
        ? (queue || []).find((v) => v._id === visitId)
        : wantsResultsTab
        ? activeQueueList.find((v) => v.status === 'LAB_RESULTS_READY') ||
          activeQueueList.find((v) => v.status === 'IN_CONSULTATION') ||
          activeQueueList.find((v) => v.status === 'ULTRASOUND_READY') ||
          activeQueueList[0] ||
          null
        : activeQueueList.find((v) => v.status === 'IN_CONSULTATION') || null;

      if (!targetVisit && visitId) {
        targetVisit = await opdService.getVisitById(visitId).catch(() => null);
        if (seq !== workspaceSeqRef.current) return;
      }

      if (!targetVisit) {
        activeVisitIdRef.current = '';
        setActiveVisit(null);
        setHistoryData(null);
        setLabRequests([]);
        setVisitUltrasoundRequests([]);
        return;
      }

      const targetPatientId = String(targetVisit.patientId?._id || targetVisit.patientId || '');
      const [hist, visitLabResultOutcome, visitUsOutcome, rxDraft, wsDraft] = await Promise.all([
        targetPatientId
          ? Promise.resolve(opdService.getPatientClinicalHistory(targetPatientId)).catch(() => null)
          : Promise.resolve(null),
        Promise.resolve(opdService.getVisitLabResults(targetVisit._id))
          .then((rows) => ({ ok: true, rows: rows || [] }))
          .catch((err) => ({
            ok: false,
            error: err?.response?.data?.message || err?.message || 'Failed to load visit laboratory reports.',
            rows: [],
          })),
        typeof opdService.listUltrasoundRequests === 'function'
          ? Promise.resolve(opdService.listUltrasoundRequests({ visitId: targetVisit._id })).catch(() => [])
          : Promise.resolve([]),
        typeof opdService.getPrescriptionDraft === 'function'
          ? Promise.resolve(opdService.getPrescriptionDraft(targetVisit._id)).catch(() => null)
          : Promise.resolve(null),
        typeof opdService.getWorkspaceDraft === 'function'
          ? Promise.resolve(opdService.getWorkspaceDraft(targetVisit._id)).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (seq !== workspaceSeqRef.current) return;
      activeVisitIdRef.current = String(targetVisit._id);
      setActiveVisit(targetVisit);
      if (typeof transferService?.getLatestTransferForVisit === 'function') {
        transferService
          .getLatestTransferForVisit(targetVisit._id)
          .then((tr) => {
            if (seq === workspaceSeqRef.current) setVisitTransfer(tr || null);
          })
          .catch(() => {
            if (seq === workspaceSeqRef.current) setVisitTransfer(null);
          });
      }
      const validHist =
        hist?.patient?._id && String(hist.patient._id) === targetPatientId ? hist : null;
      setHistoryData(validHist);
      if (!visitLabResultOutcome.ok) {
        setLabResultsError(visitLabResultOutcome.error);
      }
      setLabRequests(
        (visitLabResultOutcome.rows || []).filter(
          (req) => !req.visitId || String(req.visitId?._id || req.visitId) === String(targetVisit._id)
        )
      );
      setVisitUltrasoundRequests(Array.isArray(visitUsOutcome) ? visitUsOutcome : []);

      const isVisitSwitch = lastLoadedDraftVisitRef.current !== targetVisit._id;
      lastLoadedDraftVisitRef.current = targetVisit._id;

      // Helper to restore normalized prescription items from either workspace draft or legacy Prescription draft
      const mapDraftRxItems = (items = []) =>
        items.map((it) => {
          const matched = findCatalogMedicine(it, stockRes?.items || []);
          const restoredDosage = it.dosage || '';
          const restoredFreq = it.frequency || '';
          const restoredDur = it.durationDays ?? 5;
          return {
            ...createEmptyRxItem(),
            ...it,
            medicineId: it.medicineId ? String(it.medicineId) : matched ? String(matched._id) : '',
            medicineName:
              it.medicineName ||
              matched?.medicineName ||
              `${matched?.genericName || ''} ${matched?.strength || ''}`.trim(),
            strength: it.strength || matched?.strength || '',
            dosageForm: it.dosageForm || matched?.dosageForm || '',
            dosage: restoredDosage,
            dosageCustomMode: Boolean(restoredDosage && !DOSAGE_OPTIONS.includes(restoredDosage)),
            frequency: restoredFreq,
            frequencyCustomMode: Boolean(restoredFreq && !FREQUENCY_OPTIONS.includes(restoredFreq)),
            durationDays: restoredDur,
            durationCustomMode: Boolean(restoredDur && !DURATION_OPTIONS.includes(Number(restoredDur))),
            quantity: it.quantity ?? 1,
            route: it.route || 'ORAL',
          };
        });

      const wsRxUpdatedMs = wsDraft?.sectionUpdatedAt?.prescription
        ? new Date(wsDraft.sectionUpdatedAt.prescription).getTime()
        : 0;
      const legacyRxUpdatedMs = rxDraft?.updatedAt ? new Date(rxDraft.updatedAt).getTime() : 0;

      if (isVisitSwitch) {
        if (wsDraft?.prescription && wsRxUpdatedMs >= legacyRxUpdatedMs) {
          const pMode = wsDraft.prescription.rxMode === 'EXTERNAL_MANUAL' ? 'EXTERNAL_MANUAL' : 'CLINIC_PHARMACY';
          const pNotes = wsDraft.prescription.rxNotes || '';
          const pItems =
            Array.isArray(wsDraft.prescription.rxItems) && wsDraft.prescription.rxItems.length > 0
              ? mapDraftRxItems(wsDraft.prescription.rxItems)
              : [createEmptyRxItem()];
          setRxMode(pMode);
          setRxNotes(pNotes);
          setRxItems(pItems);
          setRxDraftSavedAt(wsDraft.sectionUpdatedAt?.prescription || wsDraft.lastSavedAt || new Date().toISOString());
          autosave.seedSectionBaseline('prescription', { rxMode: pMode, rxNotes: pNotes, rxItems: pItems }, targetVisit._id);
        } else if (rxDraft?.draftItems?.length > 0) {
          const pMode = rxDraft.prescriptionMethod === 'EXTERNAL_MANUAL' ? 'EXTERNAL_MANUAL' : 'CLINIC_PHARMACY';
          const pNotes = rxDraft.clinicalNotes || '';
          const pItems = mapDraftRxItems(rxDraft.draftItems);
          setRxMode(pMode);
          setRxNotes(pNotes);
          setRxItems(pItems);
          setRxDraftSavedAt(rxDraft.updatedAt || rxDraft.createdAt || new Date().toISOString());
          autosave.seedSectionBaseline('prescription', { rxMode: pMode, rxNotes: pNotes, rxItems: pItems }, targetVisit._id);
        } else {
          setRxDraftSavedAt(null);
          autosave.seedSectionBaseline(
            'prescription',
            { rxMode: 'CLINIC_PHARMACY', rxNotes: '', rxItems: [createEmptyRxItem()] },
            targetVisit._id
          );
        }

        // Restore Vital Signs draft
        if (wsDraft?.vitals) {
          const v = wsDraft.vitals;
          const nextVitals = {
            bloodPressureSystolic: v.bloodPressureSystolic ?? '',
            bloodPressureDiastolic: v.bloodPressureDiastolic ?? '',
            temperatureC: v.temperatureC ?? '',
            weightKg: v.weightKg ?? '',
            heightCm: v.heightCm ?? '',
            pulseBpm: v.pulseBpm ?? '',
            respiratoryRate: v.respiratoryRate ?? '',
            spo2Percent: v.spo2Percent ?? '',
            notes: v.notes ?? '',
          };
          const nextCustom = Array.isArray(v.customMeasurements) ? v.customMeasurements : [];
          setVitalsForm(nextVitals);
          setCustomMeasurements(nextCustom);
          autosave.seedSectionBaseline('vitals', { ...nextVitals, customMeasurements: nextCustom }, targetVisit._id);
        } else {
          autosave.seedSectionBaseline(
            'vitals',
            {
              bloodPressureSystolic: '',
              bloodPressureDiastolic: '',
              temperatureC: '',
              weightKg: '',
              heightCm: '',
              pulseBpm: '',
              respiratoryRate: '',
              spo2Percent: '',
              notes: '',
              customMeasurements: [],
            },
            targetVisit._id
          );
        }

        // Restore Investigations & Ultrasound Request draft
        if (wsDraft?.investigations) {
          const inv = wsDraft.investigations;
          const nextIds = Array.isArray(inv.selectedTestIds) ? inv.selectedTestIds : [];
          const nextPri = inv.labPriority || 'ROUTINE';
          const nextNotes = inv.labNotes || '';
          const nextLabRec = inv.labRecipient || { mode: 'ALL_LAB', userId: '', value: 'ALL_LAB' };
          const nextUsForm = inv.usRequestForm || {
            examinationType: 'Abdominal Ultrasound',
            clinicalIndication: '',
            priority: 'ROUTINE',
          };
          const nextUsRec = inv.usRecipient || { mode: 'DEFAULT_ADMIN', userId: '', value: 'DEFAULT_ADMIN' };
          setSelectedTestIds(nextIds);
          setLabPriority(nextPri);
          setLabNotes(nextNotes);
          setLabRecipient(nextLabRec);
          setUsRequestForm(nextUsForm);
          setUsRecipient(nextUsRec);
          autosave.seedSectionBaseline(
            'investigations',
            {
              selectedTestIds: nextIds,
              labPriority: nextPri,
              labNotes: nextNotes,
              labRecipient: nextLabRec,
              usRequestForm: nextUsForm,
              usRecipient: nextUsRec,
            },
            targetVisit._id
          );
        } else {
          autosave.seedSectionBaseline(
            'investigations',
            {
              selectedTestIds: [],
              labPriority: 'ROUTINE',
              labNotes: '',
              labRecipient,
              usRequestForm,
              usRecipient,
            },
            targetVisit._id
          );
        }

        // Restore Admission draft
        setAdmissionDraft(wsDraft?.admission || null);

        // Restore Allergy draft if present
        if (wsDraft?.allergy) {
          setAllergyForm({
            allergen: wsDraft.allergy.allergen || '',
            category: wsDraft.allergy.category || 'MEDICATION',
            severity: wsDraft.allergy.severity || 'MODERATE',
            reaction: wsDraft.allergy.reaction || '',
          });
        }
      }

      const currentEntry = hist?.visitTimeline?.find(
        (entry) => entry.visit._id === targetVisit._id
      );
      const isConsultFinalized = currentEntry?.consultation?.clinicalStatus === 'FINALIZED';
      const wsConsultUpdatedMs = wsDraft?.sectionUpdatedAt?.consultation
        ? new Date(wsDraft.sectionUpdatedAt.consultation).getTime()
        : 0;
      const dbConsultUpdatedMs = currentEntry?.consultation?.updatedAt
        ? new Date(currentEntry.consultation.updatedAt).getTime()
        : 0;

      if (isVisitSwitch && !isConsultFinalized && wsDraft?.consultation && wsConsultUpdatedMs >= dbConsultUpdatedMs) {
        const dc = wsDraft.consultation;
        setConsultationDoc(currentEntry?.consultation || null);
        const nextConsultForm = {
          chiefComplaint: dc.chiefComplaint ?? targetVisit.chiefComplaint ?? '',
          historyOfPresentIllness: dc.historyOfPresentIllness ?? '',
          relevantMedicalHistory: dc.relevantMedicalHistory ?? '',
          physicalExamination: dc.physicalExamination ?? '',
          clinicalFindings: dc.clinicalFindings ?? '',
          assessment: dc.assessment ?? '',
          treatmentPlan: dc.treatmentPlan ?? '',
          followUpInstructions: dc.followUpInstructions ?? '',
        };
        const nextDiagnoses = Array.isArray(dc.diagnoses) ? dc.diagnoses : [];
        setConsultForm(nextConsultForm);
        setDiagnoses(nextDiagnoses);
        autosave.seedSectionBaseline('consultation', { ...nextConsultForm, diagnoses: nextDiagnoses }, targetVisit._id);
      } else if (currentEntry?.consultation) {
        const c = currentEntry.consultation;
        setConsultationDoc(c);
        const nextConsultForm = {
          chiefComplaint: c.chiefComplaint || '',
          historyOfPresentIllness: c.historyOfPresentIllness || '',
          relevantMedicalHistory: c.relevantMedicalHistory || '',
          physicalExamination: c.physicalExamination || '',
          clinicalFindings: c.clinicalFindings || '',
          assessment: c.assessment || '',
          treatmentPlan: c.treatmentPlan || '',
          followUpInstructions: c.followUpInstructions || '',
        };
        const nextDiagnoses = currentEntry.diagnoses || [];
        setConsultForm(nextConsultForm);
        setDiagnoses(nextDiagnoses);
        autosave.seedSectionBaseline('consultation', { ...nextConsultForm, diagnoses: nextDiagnoses }, targetVisit._id);
      } else {
        setConsultationDoc(null);
        const nextConsultForm = {
          chiefComplaint: targetVisit.chiefComplaint || '',
          historyOfPresentIllness: '',
          relevantMedicalHistory: '',
          physicalExamination: '',
          clinicalFindings: '',
          assessment: '',
          treatmentPlan: '',
          followUpInstructions: '',
        };
        setConsultForm(nextConsultForm);
        setDiagnoses([]);
        autosave.seedSectionBaseline('consultation', { ...nextConsultForm, diagnoses: [] }, targetVisit._id);
      }

      if (isVisitSwitch && wsDraft?.lastSavedAt) {
        autosave.setSavedSnapshot(wsDraft.lastSavedAt, wsDraft.lastSavedSection || '');
      }
      hydratedDraftVisitRef.current = String(targetVisit._id);
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load OPD workspace.',
      });
    } finally {
      if (seq !== workspaceSeqRef.current) return;
      setLoading(false);
    }
  }, [visitId, initialTab, searchParams]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  // Automatic non-finalizing draft saving across every OPD consultation tab
  const isHydratedForActiveVisit =
    Boolean(activeVisit?._id) && hydratedDraftVisitRef.current === String(activeVisit._id);

  useEffect(() => {
    if (!isHydratedForActiveVisit) return;
    autosave.queueSectionSave('vitals', {
      ...vitalsForm,
      customMeasurements,
    });
  }, [isHydratedForActiveVisit, vitalsForm, customMeasurements]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isHydratedForActiveVisit || consultationDoc?.clinicalStatus === 'FINALIZED') return;
    autosave.queueSectionSave('consultation', {
      ...consultForm,
      diagnoses,
    });
  }, [isHydratedForActiveVisit, consultForm, diagnoses, consultationDoc?.clinicalStatus]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isHydratedForActiveVisit) return;
    autosave.queueSectionSave('investigations', {
      selectedTestIds,
      labPriority,
      labNotes,
      labRecipient,
      usRequestForm,
      usRecipient,
    });
  }, [isHydratedForActiveVisit, selectedTestIds, labPriority, labNotes, labRecipient, usRequestForm, usRecipient]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isHydratedForActiveVisit) return;
    autosave.queueSectionSave('prescription', {
      rxMode,
      rxNotes,
      rxItems,
    });
  }, [isHydratedForActiveVisit, rxMode, rxNotes, rxItems]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isHydratedForActiveVisit || !allergyOpen) return;
    if (!allergyForm.allergen.trim() && !allergyForm.reaction.trim()) return;
    autosave.queueSectionSave('allergy', allergyForm);
  }, [isHydratedForActiveVisit, allergyOpen, allergyForm]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refreshStock = () => {
      receptionService
        .getStockOverview({ limit: 500 })
        .then((stockRes) => setStockMedicines(stockRes?.items || []))
        .catch(() => {});
    };
    const refreshQueueList = () => {
      opdService
        .getQueue()
        .then((q) => setQueueList((q || []).filter((v) => ACTIVE_OPD_STATUSES.includes(v.status))))
        .catch(() => {});
    };
    const refreshDiagnostics = () => {
      if (typeof opdService.getRecentLabReports === 'function') {
        opdService.getRecentLabReports({ limit: 25 }).then((r) => setRecentLabReports(r || [])).catch(() => {});
      }
      if (activeVisit?._id) {
        const expectedVisitId = String(activeVisit._id);
        const expectedPatientId = String(activeVisit.patientId?._id || activeVisit.patientId || '');
        if (typeof opdService.getVisitById === 'function') {
          opdService
            .getVisitById(expectedVisitId)
            .then((freshVisit) => {
              if (activeVisitIdRef.current !== expectedVisitId || !freshVisit?._id) return;
              setActiveVisit((prev) =>
                prev && String(prev._id) === expectedVisitId
                  ? { ...prev, ...freshVisit, status: freshVisit.status || prev.status }
                  : prev
              );
            })
            .catch(() => {});
        }
        opdService
          .getVisitLabResults(expectedVisitId)
          .then((r) => {
            if (activeVisitIdRef.current !== expectedVisitId) return;
            setLabRequests(
              (r || []).filter(
                (req) => !req.visitId || String(req.visitId?._id || req.visitId) === expectedVisitId
              )
            );
            setLabResultsError('');
          })
          .catch(() => {});
        if (typeof opdService.listUltrasoundRequests === 'function') {
          opdService
            .listUltrasoundRequests({ visitId: expectedVisitId })
            .then((r) => {
              if (activeVisitIdRef.current !== expectedVisitId) return;
              setVisitUltrasoundRequests(r || []);
            })
            .catch(() => {});
        }
        if (expectedPatientId && typeof opdService.getPatientClinicalHistory === 'function') {
          opdService
            .getPatientClinicalHistory(expectedPatientId)
            .then((h) => {
              if (activeVisitIdRef.current !== expectedVisitId) return;
              if (h?.patient?._id && String(h.patient._id) === expectedPatientId) {
                setHistoryData(h);
              }
            })
            .catch(() => {});
        }
      }
      refreshQueueList();
    };
    const handlePaymentConfirmed = (payload = {}) => {
      refreshQueueList();
      if (!activeVisit?._id) return;
      const expectedVisitId = String(activeVisit._id);
      const expectedPatientId = String(activeVisit.patientId?._id || activeVisit.patientId || '');
      const matchesActiveVisit =
        (payload?.visitId && String(payload.visitId) === expectedVisitId) ||
        (!payload?.visitId &&
          payload?.patientId &&
          expectedPatientId &&
          String(payload.patientId) === expectedPatientId);
      if (!matchesActiveVisit) return;

      const status = String(payload?.status || payload?.paymentStatus || '').toUpperCase();
      if (status === 'PAID' && (payload?.labRequestId || payload?.invoiceId)) {
        setLabRequests((prev) =>
          (prev || []).map((req) => {
            const reqInvoiceId = req?.invoiceId?._id || req?.invoiceId;
            const matchesReq =
              (payload.labRequestId && String(req._id) === String(payload.labRequestId)) ||
              (payload.invoiceId && reqInvoiceId && String(reqInvoiceId) === String(payload.invoiceId));
            if (!matchesReq) return req;
            return {
              ...req,
              paymentStatus: 'PAID',
              workflowStatus: ['REQUESTED', 'AWAITING_PAYMENT'].includes(req.workflowStatus)
                ? 'PAYMENT_CONFIRMED'
                : req.workflowStatus,
              invoiceId:
                req.invoiceId && typeof req.invoiceId === 'object'
                  ? { ...req.invoiceId, status: 'PAID', balanceAmount: 0 }
                  : req.invoiceId,
            };
          })
        );
      }
      refreshDiagnostics();
    };
    socket.on('stock:updated', refreshStock);
    socket.on('queue:updated', refreshQueueList);
    socket.on('pharmacy:prescription_dispensed', refreshQueueList);
    socket.on('lab:result_ready', refreshDiagnostics);
    socket.on('ultrasound:paid', refreshDiagnostics);
    socket.on('ultrasound:report_ready', refreshDiagnostics);
    socket.on('payment:confirmed', handlePaymentConfirmed);
    return () => {
      socket.off('stock:updated', refreshStock);
      socket.off('queue:updated', refreshQueueList);
      socket.off('pharmacy:prescription_dispensed', refreshQueueList);
      socket.off('lab:result_ready', refreshDiagnostics);
      socket.off('ultrasound:paid', refreshDiagnostics);
      socket.off('ultrasound:report_ready', refreshDiagnostics);
      socket.off('payment:confirmed', handlePaymentConfirmed);
    };
  }, [socketCtx?.socket, activeVisit?._id, activeVisit?.patientId]);

  useEffect(() => {
    if ((socketCtx?.reconnectCount || 0) <= 0) return;
    opdService
      .getQueue()
      .then((q) => setQueueList((q || []).filter((v) => ACTIVE_OPD_STATUSES.includes(v.status))))
      .catch(() => {});
    if (activeVisit?._id) {
      const expectedVisitId = String(activeVisit._id);
      const expectedPatientId = String(activeVisit.patientId?._id || activeVisit.patientId || '');
      opdService
        .getVisitLabResults(expectedVisitId)
        .then((r) => {
          if (activeVisitIdRef.current !== expectedVisitId) return;
          setLabRequests(
            (r || []).filter(
              (req) => !req.visitId || String(req.visitId?._id || req.visitId) === expectedVisitId
            )
          );
          setLabResultsError('');
        })
        .catch(() => {});
      if (typeof opdService.listUltrasoundRequests === 'function') {
        opdService
          .listUltrasoundRequests({ visitId: expectedVisitId })
          .then((r) => {
            if (activeVisitIdRef.current !== expectedVisitId) return;
            setVisitUltrasoundRequests(r || []);
          })
          .catch(() => {});
      }
      if (expectedPatientId && typeof opdService.getPatientClinicalHistory === 'function') {
        opdService
          .getPatientClinicalHistory(expectedPatientId)
          .then((h) => {
            if (activeVisitIdRef.current !== expectedVisitId) return;
            if (h?.patient?._id && String(h.patient._id) === expectedPatientId) {
              setHistoryData(h);
            }
          })
          .catch(() => {});
      }
    }
  }, [socketCtx?.reconnectCount, activeVisit?._id, activeVisit?.patientId]);

  useEffect(() => {
    if (socketCtx?.connected || !activeVisit?._id) return undefined;
    const hasUnpaidLab = (labRequests || []).some((r) => r.paymentStatus !== 'PAID');
    const hasUnpaidUs = (visitUltrasoundRequests || []).some((r) => r.paymentStatus !== 'PAID');
    if (!hasUnpaidLab && !hasUnpaidUs) return undefined;

    const expectedVisitId = String(activeVisit._id);
    const timer = window.setInterval(() => {
      opdService
        .getVisitLabResults(expectedVisitId)
        .then((r) => {
          if (activeVisitIdRef.current !== expectedVisitId) return;
          setLabRequests(
            (r || []).filter(
              (req) => !req.visitId || String(req.visitId?._id || req.visitId) === expectedVisitId
            )
          );
        })
        .catch(() => {});
      if (typeof opdService.listUltrasoundRequests === 'function') {
        opdService
          .listUltrasoundRequests({ visitId: expectedVisitId })
          .then((r) => {
            if (activeVisitIdRef.current !== expectedVisitId) return;
            setVisitUltrasoundRequests(r || []);
          })
          .catch(() => {});
      }
    }, 8000);
    return () => window.clearInterval(timer);
  }, [socketCtx?.connected, activeVisit?._id, labRequests, visitUltrasoundRequests]);

  const currentVisitTimeline = useMemo(
    () =>
      historyData?.visitTimeline?.find(
        (entry) => entry.visit._id === activeVisit?._id
      ) || null,
    [historyData, activeVisit]
  );

  const pendingClinicPrescriptions = useMemo(
    () =>
      (currentVisitTimeline?.prescriptions || []).filter(
        (r) =>
          r.prescriptionMethod === 'CLINIC_PHARMACY' &&
          r.paymentStatus !== 'EXTERNAL_PHARMACY' &&
          ['PENDING', 'PARTIALLY_DISPENSED'].includes(r.dispenseStatus)
      ),
    [currentVisitTimeline]
  );

  const rxEvaluation = useMemo(() => {
    const nonBlank = rxItems.filter(
      (i) => i.medicineId || i.medicineName.trim() || i.dosage.trim() || i.frequency.trim() || i.instructions.trim()
    );
    const lines = nonBlank.map((item, idx) => {
      const med = findCatalogMedicine(item, stockMedicines);
      const rawPrice = med?.sellingPrice;
      const hasValidPrice =
        rawPrice !== undefined && rawPrice !== null && Number.isFinite(Number(rawPrice)) && Number(rawPrice) > 0;
      const unitPrice = hasValidPrice ? Number(rawPrice) : null;
      const qty = Number(item.quantity);
      const validQty = Number.isFinite(qty) && qty > 0 ? qty : 0;
      const subtotal = unitPrice !== null && validQty > 0 ? Number((unitPrice * validQty).toFixed(2)) : null;
      const availableStock = med ? Number(med.availableQuantity || 0) : 0;
      const batchNumber =
        med?.earliestBatchNumber ||
        med?.activeBatchesSummary?.[0]?.batchNumber ||
        med?.unverifiedBatchesSummary?.[0]?.batchNumber ||
        '';
      let clinicIssue = null;
      if (!med) {
        clinicIssue = 'Manual / non-catalog medicine (use External Prescription)';
      } else if (med.isActive === false) {
        clinicIssue = 'Medicine is inactive in clinic catalog';
      } else if (unitPrice === null) {
        clinicIssue = 'Selling price not configured by Admin';
      } else if (availableStock <= 0) {
        clinicIssue =
          med.unverifiedQuantity > 0
            ? `Unverified stock (${med.unverifiedQuantity} ${med.unit || 'units'} awaiting Admin expiry date verification)`
            : med.expiredQuantity > 0
            ? 'Expired stock only — cannot dispense from clinic pharmacy'
            : 'Out of verified stock';
      } else if (validQty > availableStock) {
        clinicIssue = `Requested ${validQty} exceeds available verified stock (${availableStock})`;
      }

      return {
        index: idx,
        item,
        med,
        resolvedMedicineId: med ? String(med._id) : '',
        unitPrice,
        qty: validQty,
        subtotal,
        availableStock,
        unverifiedStock: med ? Number(med.unverifiedQuantity || 0) : 0,
        expiredStock: med ? Number(med.expiredQuantity || 0) : 0,
        batchNumber,
        earliestExpiry: med?.earliestExpiry || null,
        hasNearExpiry: Boolean(med?.hasNearExpiry),
        clinicIssue,
      };
    });

    const estimatedTotal = Number(
      lines.reduce((sum, line) => sum + (line.subtotal !== null ? line.subtotal : 0), 0).toFixed(2)
    );
    const hasMissingPrice = lines.some((l) => l.med && l.unitPrice === null);
    const hasIneligibleClinicLines = lines.some((l) => Boolean(l.clinicIssue));
    const canSubmitClinic = lines.length > 0 && !hasMissingPrice && !hasIneligibleClinicLines;

    return {
      lines,
      estimatedTotal,
      hasMissingPrice,
      hasIneligibleClinicLines,
      canSubmitClinic,
    };
  }, [rxItems, stockMedicines]);

  const liveBmi = useMemo(() => {
    const w = Number(vitalsForm.weightKg);
    const h = Number(vitalsForm.heightCm);
    if (w > 0 && h > 0) {
      return (w / ((h / 100) * (h / 100))).toFixed(1);
    }
    return null;
  }, [vitalsForm.weightKg, vitalsForm.heightCm]);

  const handleSaveVitals = async (e) => {
    e.preventDefault();
    if (!activeVisit) return;
    setSubmitting(true);
    try {
      const payload = {};
      for (const key of [
        'bloodPressureSystolic',
        'bloodPressureDiastolic',
        'temperatureC',
        'weightKg',
        'heightCm',
        'pulseBpm',
        'respiratoryRate',
        'spo2Percent',
      ]) {
        if (vitalsForm[key] !== '') payload[key] = Number(vitalsForm[key]);
      }
      payload.notes = vitalsForm.notes;
      payload.customMeasurements = customMeasurements.filter((m) => m.label && m.value);

      await opdService.recordVitals(activeVisit._id, payload);
      setVitalsForm({
        bloodPressureSystolic: '',
        bloodPressureDiastolic: '',
        temperatureC: '',
        weightKg: '',
        heightCm: '',
        pulseBpm: '',
        respiratoryRate: '',
        spo2Percent: '',
        notes: '',
      });
      setCustomMeasurements([]);
      await autosave.clearSection('vitals', activeVisit._id);
      setFeedback({ type: 'success', message: 'Vital signs saved.' });
      await loadWorkspace();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message:
          err.response?.data?.details?.[0]?.message ||
          err.response?.data?.message ||
          'Failed to save vital signs.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveConsultation = async (clinicalStatus) => {
    if (!activeVisit) return;
    setSubmitting(true);
    try {
      await opdService.saveConsultation(activeVisit._id, {
        ...consultForm,
        clinicalStatus,
        diagnoses: diagnoses.filter((d) => d.description.trim()),
      });
      await autosave.clearSection('consultation', activeVisit._id);
      setFeedback({
        type: 'success',
        message:
          clinicalStatus === 'FINALIZED'
            ? 'Consultation finalized.'
            : 'Consultation draft saved.',
      });
      await loadWorkspace();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to save consultation.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAmendConsultation = async (e) => {
    e.preventDefault();
    if (!activeVisit) return;
    setSubmitting(true);
    try {
      await opdService.amendConsultation(activeVisit._id, {
        ...consultForm,
        diagnoses: diagnoses.filter((d) => d.description.trim()),
        correctionReason: amendReason,
      });
      setAmendOpen(false);
      setAmendReason('');
      setFeedback({
        type: 'success',
        message: 'Authorized clinical amendment saved with previous version preserved.',
      });
      await loadWorkspace();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Amendment failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddAllergy = async (e) => {
    e.preventDefault();
    if (!activeVisit?.patientId) return;
    setSubmitting(true);
    try {
      await opdService.addAllergy(activeVisit.patientId._id, {
        ...allergyForm,
        visitId: activeVisit._id,
      });
      setAllergyOpen(false);
      setAllergyForm({ allergen: '', category: 'MEDICATION', severity: 'MODERATE', reaction: '' });
      await autosave.clearSection('allergy', activeVisit._id);
      setFeedback({ type: 'success', message: 'Allergy recorded.' });
      await loadWorkspace();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to add allergy.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturnForPayment = async (e) => {
    e.preventDefault();
    if (!activeVisit) return;
    setSubmitting(true);
    try {
      const payload = {
        reason: returnPayForm.reason.trim() || 'Required payment for clinic services',
        ...(returnPayForm.amount !== '' && Number(returnPayForm.amount) > 0
          ? { amount: Number(returnPayForm.amount) }
          : {}),
        ...(returnRecipient.mode ? { recipientMode: returnRecipient.mode } : {}),
        ...(returnRecipient.userId ? { recipientUserId: returnRecipient.userId } : {}),
      };
      const res = await opdService.returnForPayment(activeVisit._id, payload);
      setReturnPayOpen(false);
      setReturnPayForm({ reason: 'Required payment for ordered clinic services', amount: '' });
      setFeedback({
        type: 'warning',
        message: res.invoice
          ? `Patient returned to Reception (${res.invoice.invoiceNumber} · ${Number(res.invoice.balanceAmount).toFixed(2)} ETB).`
          : 'Reception notified: Pending payment alert dispatched.',
      });
      showTransferSuccess({
        title: 'PATIENT TRANSFERRED SUCCESSFULLY!',
        description: 'Successfully transferred patient back to Reception Cashier for pending payment.',
        meta: [
          ...(activeVisit?.patientId?.fullName ? [{ label: 'Patient', value: activeVisit.patientId.fullName }] : []),
          ...(res.invoice?.invoiceNumber ? [{ label: 'Invoice', value: res.invoice.invoiceNumber }] : []),
        ],
        dedupeKey: `opd-ret-pay:${activeVisit._id}:${res.invoice?._id || 'alert'}`,
      });
      await loadWorkspace();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to return patient for payment.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitLabRequest = async (e) => {
    e.preventDefault();
    if (!activeVisit || selectedTestIds.length === 0) return;
    const authoritativePatientId = String(activeVisit.patientId?._id || activeVisit.patientId || '');
    const displayedPatientId = historyData?.patient?._id ? String(historyData.patient._id) : authoritativePatientId;
    if (!authoritativePatientId || displayedPatientId !== authoritativePatientId) {
      setFeedback({
        type: 'danger',
        message: 'Patient/visit mismatch detected. Reloading active consultation before submitting.',
      });
      await loadWorkspace();
      return;
    }
    const orderPatientName =
      (historyData?.patient && String(historyData.patient._id) === authoritativePatientId
        ? historyData.patient.fullName
        : activeVisit.patientId?.fullName) || 'Patient';
    const orderPatientCode =
      (historyData?.patient && String(historyData.patient._id) === authoritativePatientId
        ? historyData.patient.patientCode
        : activeVisit.patientId?.patientCode) || '';
    setSubmitting(true);
    try {
      const res = await opdService.createLabRequest({
        patientId: authoritativePatientId,
        visitId: activeVisit._id,
        consultationId: consultationDoc?._id || null,
        priority: labPriority,
        clinicalNotes: labNotes,
        ...(labRecipient.mode ? { recipientMode: labRecipient.mode } : {}),
        ...(labRecipient.userId ? { recipientUserId: labRecipient.userId } : {}),
        testTypeIds: selectedTestIds,
      });
      setSelectedTestIds([]);
      setLabNotes('');
      await autosave.clearSection('investigations', activeVisit._id);
      setFeedback({
        type: 'success',
        message: `Investigation ${res.labRequest.requestNumber} for ${orderPatientName} (${orderPatientCode}) sent to Laboratory & Cashier (${res.invoice.invoiceNumber}).`,
      });
      showTransferSuccess({
        title: 'INVESTIGATION REQUEST SENT SUCCESSFULLY!',
        description: `Transferred ${orderPatientName} (${orderPatientCode}) to Laboratory/Radiology and Reception Cashier.`,
        meta: [
          { label: 'Patient', value: `${orderPatientName} (${orderPatientCode})` },
          { label: 'Visit', value: activeVisit.visitNumber },
          ...(res.labRequest?.requestNumber ? [{ label: 'Request', value: res.labRequest.requestNumber }] : []),
          ...(res.invoice?.invoiceNumber ? [{ label: 'Invoice', value: res.invoice.invoiceNumber }] : []),
        ],
        dedupeKey: `opd-lab:${res.labRequest?._id}`,
      });
      await loadWorkspace();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to submit investigation request.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestUltrasoundOnly = async (e) => {
    e.preventDefault();
    if (!activeVisit || typeof opdService.createUltrasoundRequest !== 'function') return;
    const authoritativePatientId = String(activeVisit.patientId?._id || activeVisit.patientId || '');
    if (!authoritativePatientId) {
      setFeedback({ type: 'danger', message: 'Active patient ID missing. Reloading consultation.' });
      await loadWorkspace();
      return;
    }
    setSubmitting(true);
    try {
      const res = await opdService.createUltrasoundRequest({
        patientId: authoritativePatientId,
        visitId: activeVisit._id,
        consultationId: consultationDoc?._id || null,
        examinationType: usRequestForm.examinationType,
        clinicalIndication: usRequestForm.clinicalIndication.trim(),
        priority: usRequestForm.priority,
        ...(usRecipient.mode ? { recipientMode: usRecipient.mode } : {}),
        ...(usRecipient.userId ? { recipientUserId: usRecipient.userId } : {}),
      });
      setUsRequestForm((prev) => ({ ...prev, clinicalIndication: '' }));
      await autosave.clearSection('investigations', activeVisit._id);
      const chargedAmt = Number(res.ultrasoundRequest?.feeAmount ?? res.invoice?.totalAmount ?? 0);
      setFeedback({
        type: 'success',
        message: `Ultrasound request ${res.ultrasoundRequest?.requestNumber || ''} (${chargedAmt.toFixed(2)} ETB) sent directly to Reception Cashier (${res.invoice?.invoiceNumber || ''}) — Patient NOT routed to Laboratory.`,
      });
      showTransferSuccess({
        title: 'PATIENT SENT TO RECEPTION FOR ULTRASOUND PAYMENT SUCCESSFULLY!',
        description: `${chargedAmt.toFixed(2)} ETB ultrasound invoice transferred to Reception Cashier. Examination unlocks after payment.`,
        meta: [
          ...(res.ultrasoundRequest?.requestNumber
            ? [{ label: 'Request', value: res.ultrasoundRequest.requestNumber }]
            : []),
          ...(res.invoice?.invoiceNumber ? [{ label: 'Invoice', value: res.invoice.invoiceNumber }] : []),
          { label: 'Amount', value: `${chargedAmt.toFixed(2)} ETB` },
        ],
        dedupeKey: `opd-us:${res.ultrasoundRequest?._id || res.invoice?._id}`,
      });
      await loadWorkspace();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to request ultrasound examination.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearPrescriptionForm = () => {
    setRxItems([createEmptyRxItem()]);
    setRxNotes('');
    setRxDraftSavedAt(null);
    setRxIdempotencyKey(`rx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    if (activeVisit?._id) {
      autosave.clearSection('prescription', activeVisit._id);
    }
  };

  const handleSavePrescriptionDraft = async () => {
    if (!activeVisit || savingRxDraft || submitting) return;
    const draftLines = rxItems.filter(
      (i) => i.medicineId || i.medicineName.trim() || i.dosage.trim() || i.frequency.trim() || i.instructions.trim()
    );
    if (draftLines.length === 0) {
      setFeedback({
        type: 'warning',
        message: 'Select or enter at least one medicine before saving a draft.',
      });
      return;
    }
    setSavingRxDraft(true);
    try {
      const saved = await opdService.savePrescriptionDraft({
        visitId: activeVisit._id,
        prescriptionMethod: rxMode,
        clinicalNotes: rxNotes,
        items: draftLines.map((i) => ({
          medicineId: rxMode === 'CLINIC_PHARMACY' ? i.medicineId || null : null,
          medicineName: i.medicineName.trim(),
          strength: i.strength || '',
          dosageForm: i.dosageForm || '',
          dosage: i.dosage.trim(),
          frequency: i.frequency.trim(),
          durationDays: Math.max(1, Number(i.durationDays) || 5),
          quantity: Math.max(1, Number(i.quantity) || 1),
          route: i.route || 'ORAL',
          instructions: composePrescriptionInstructions(i),
        })),
      });
      setRxDraftSavedAt(saved?.updatedAt || new Date().toISOString());
      setFeedback({
        type: 'success',
        message: `Prescription draft saved (${draftLines.length} medicine line(s)). It will automatically restore when you return.`,
      });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to save prescription draft.',
      });
    } finally {
      setSavingRxDraft(false);
    }
  };

  const validatePrescriptionForm = () => {
    const result = validatePrescriptionItems(rxItems);
    if (!result.valid) {
      console.warn('[OPD:Prescription] validation failed:', result.message, { errors: result.errors });
      setRxInlineError(result.message);
      setRxModalError(result.message);
      setFeedback({ type: 'danger', message: result.message });
      pushRxToast({ type: 'danger', title: 'PRESCRIPTION INCOMPLETE', message: result.message });
      return null;
    }
    setRxInlineError('');
    setRxModalError('');
    return result.validRows;
  };

  const handleOpenPrescriptionReview = (e) => {
    e.preventDefault();
    if (!activeVisit) {
      const msg = 'No active patient encounter selected. Select a patient from the OPD queue first.';
      console.warn('[OPD:Prescription] review blocked: no activeVisit');
      setRxInlineError(msg);
      pushRxToast({ type: 'danger', title: 'NO ACTIVE VISIT', message: msg });
      return;
    }
    if (submitting) return;
    console.info('[OPD:Prescription] opening review modal', {
      visitId: activeVisit._id,
      rxMode,
      lineCount: rxItems.length,
    });
    const validRows = validatePrescriptionForm();
    if (!validRows) return;
    setFeedback(null);
    setRxInlineError('');
    setRxModalError('');
    setRxReviewOpen(true);
  };

  const executeSubmitPrescription = async (modeToSubmit = rxMode) => {
    if (!activeVisit || submitting) return;
    const nonBlankRows = validatePrescriptionForm();
    if (!nonBlankRows) return;

    setRxModalError('');
    setSubmitting(true);
    try {
      const payloadItems = nonBlankRows.map((i) => {
        const matchedMed = findCatalogMedicine(i, stockMedicines);
        const resolvedId = i.medicineId || (matchedMed ? String(matchedMed._id) : null);
        return {
          medicineId: modeToSubmit === 'CLINIC_PHARMACY' ? resolvedId : null,
          medicineName: matchedMed && modeToSubmit === 'CLINIC_PHARMACY'
            ? (matchedMed.medicineName || `${matchedMed.genericName} ${matchedMed.strength || ''}`.trim())
            : i.medicineName.trim(),
          strength: i.strength || matchedMed?.strength || '',
          dosage: i.dosage.trim(),
          frequency: i.frequency.trim(),
          durationDays: Number(i.durationDays),
          quantity: Number(i.quantity),
          route: i.route || 'ORAL',
          instructions: composePrescriptionInstructions(i),
        };
      });

      if (modeToSubmit === 'CLINIC_PHARMACY') {
        const missingClinicSelection = payloadItems.filter((it) => !it.medicineId);
        if (missingClinicSelection.length > 0) {
          const msg = `Select each clinic medicine from verified available stock, or switch to External / Manual Prescription for: ${missingClinicSelection
            .map((x) => x.medicineName)
            .join(', ')}.`;
          setRxModalError(msg);
          setFeedback({ type: 'danger', message: msg });
          pushRxToast({ type: 'danger', title: 'CLINIC SELECTION REQUIRED', message: msg });
          setSubmitting(false);
          return;
        }
        const selectedStockConflicts = payloadItems.filter((it) => {
          const m = stockMedicines.find((s) => String(s._id) === String(it.medicineId));
          return !m || (m.availableQuantity || 0) <= 0 || it.quantity > m.availableQuantity;
        });
        if (selectedStockConflicts.length > 0) {
          const msg = `Insufficient or unverified clinic stock for: ${selectedStockConflicts
            .map((x) => x.medicineName)
            .join(', ')}. Reduce quantity or switch to External / Manual Prescription.`;
          setRxModalError(msg);
          setFeedback({ type: 'danger', message: msg });
          pushRxToast({ type: 'danger', title: 'STOCK UNAVAILABLE', message: msg });
          setSubmitting(false);
          return;
        }
        const missingPriceConflicts = payloadItems.filter((it) => {
          const m = stockMedicines.find((s) => String(s._id) === String(it.medicineId));
          return !m || !(Number(m.sellingPrice) > 0);
        });
        if (missingPriceConflicts.length > 0) {
          const msg = `Valid selling price missing for: ${missingPriceConflicts
            .map((x) => x.medicineName)
            .join(', ')}. Ask Admin to configure selling price or use External / Manual Prescription.`;
          setRxModalError(msg);
          setFeedback({ type: 'danger', message: msg });
          pushRxToast({ type: 'danger', title: 'MISSING SELLING PRICE', message: msg });
          setSubmitting(false);
          return;
        }
      }

      const authoritativePatientId = String(activeVisit.patientId?._id || activeVisit.patientId || '');
      console.info('[OPD:Prescription] sending POST /opd/prescriptions', {
        patientId: authoritativePatientId,
        visitId: activeVisit._id,
        consultationId: consultationDoc?._id || null,
        prescriptionMethod: modeToSubmit,
        itemCount: payloadItems.length,
      });
      const res = await opdService.createPrescription({
        patientId: authoritativePatientId || undefined,
        visitId: activeVisit._id,
        consultationId: consultationDoc?._id || null,
        prescriptionMethod: modeToSubmit,
        idempotencyKey: rxIdempotencyKey,
        clinicalNotes: rxNotes,
        items: payloadItems,
      });
      console.info('[OPD:Prescription] saved successfully:', res?.prescription?.prescriptionNumber);
      setRxReviewOpen(false);
      setRxInlineError('');
      setRxModalError('');
      setRxNotes('');
      setRxDraftSavedAt(null);
      setRxIdempotencyKey(`rx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      setRxItems([createEmptyRxItem()]);
      await autosave.clearSection('prescription', activeVisit._id);
      if (modeToSubmit === 'EXTERNAL_MANUAL') {
        setLastSavedExternalRx(res.prescription);
        await loadWorkspace();
        setFeedback({
          type: 'success',
          message: `External prescription ${res.prescription.prescriptionNumber} (${payloadItems.length} medicine(s)) saved to medical history (no clinic billing or stock deduction). You may print it or Complete Visit.`,
        });
        pushRxToast({
          type: 'success',
          title: 'EXTERNAL PRESCRIPTION SAVED!',
          message: `${res.prescription.prescriptionNumber} saved to patient clinical history.`,
          meta: [{ label: 'Items', value: `${payloadItems.length}` }],
        });
        showTransferSuccess({
          title: 'PRESCRIPTION SAVED SUCCESSFULLY!',
          description: 'External prescription recorded to patient clinical history.',
          meta: [
            ...(res.prescription?.prescriptionNumber
              ? [{ label: 'Rx #', value: res.prescription.prescriptionNumber }]
              : []),
            { label: 'Items', value: `${payloadItems.length}` },
          ],
          dedupeKey: `opd-rx-ext:${res.prescription?._id}`,
        });
      } else if (['ADMITTED', 'ADMISSION_PAYMENT_PENDING'].includes(activeVisit?.status)) {
        // Admitted patients stay in their active inpatient consultation workspace so the doctor can keep managing care & creating additional prescriptions
        setLastSavedExternalRx(null);
        await loadWorkspace();
        setFeedback({
          type: 'success',
          message: `Inpatient prescription ${res.prescription.prescriptionNumber} (${payloadItems.length} medicine(s)) linked to this admission and sent to Reception/Pharmacy (${res.invoice?.invoiceNumber || 'Pending payment'}).`,
        });
        pushRxToast({
          type: 'success',
          title: 'INPATIENT PRESCRIPTION SENT!',
          message: `${res.prescription.prescriptionNumber} sent to Reception/Pharmacy while patient remains admitted.`,
          meta: [{ label: 'Items', value: `${payloadItems.length}` }],
        });
        showTransferSuccess({
          title: 'PRESCRIPTION SENT TO PHARMACY SUCCESSFULLY!',
          description: 'Additional prescription linked to active clinic admission and transferred to Reception/Pharmacy.',
          meta: [
            ...(res.prescription?.prescriptionNumber
              ? [{ label: 'Rx #', value: res.prescription.prescriptionNumber }]
              : []),
            { label: 'Items', value: `${payloadItems.length}` },
          ],
          dedupeKey: `opd-rx:${res.prescription?._id}`,
        });
      } else {
        const nextBanner = {
          kind: 'PRESCRIPTION_SENT',
          prescriptionNumber: res.prescription.prescriptionNumber,
          invoiceNumber: res.invoice?.invoiceNumber || 'Pending payment',
          patientName: p?.fullName || activeVisit?.patientId?.fullName || 'Patient',
          patientCode: p?.patientCode || activeVisit?.patientId?.patientCode || '',
          totalAmount: Number(res.invoice?.totalAmount ?? rxEvaluation.estimatedTotal ?? 0),
          itemCount: payloadItems.length,
        };
        setLastSavedExternalRx(null);
        setHandoffBanner(nextBanner);
        setActiveVisit(null);
        setHistoryData(null);
        setConsultationDoc(null);
        setDiagnoses([]);
        setLabRequests([]);
        opdService
          .getQueue()
          .then((q) => setQueueList((q || []).filter((v) => ACTIVE_OPD_STATUSES.includes(v.status))))
          .catch(() => {});
        navigate('/opd/consultation', { replace: true, state: { handoffBanner: nextBanner } });
        setFeedback({
          type: 'success',
          message: `Prescription ${res.prescription.prescriptionNumber} sent to Reception (${res.invoice?.invoiceNumber || 'Pending payment'}). Ready for next patient consultation.`,
        });
        showTransferSuccess({
          title: 'PRESCRIPTION SENT TO PHARMACY SUCCESSFULLY!',
          description: 'Successfully transferred to Reception/Pharmacy for billing and dispensing.',
          meta: [
            ...(res.prescription?.prescriptionNumber
              ? [{ label: 'Rx #', value: res.prescription.prescriptionNumber }]
              : []),
            { label: 'Items', value: `${payloadItems.length}` },
          ],
          dedupeKey: `opd-rx:${res.prescription?._id}`,
        });
      }
    } catch (err) {
      const msg =
        err.response?.data?.details?.[0]?.message ||
        err.response?.data?.message ||
        err.message ||
        'Failed to issue prescription.';
      console.error('[OPD:Prescription] submit error:', err.response?.status, err.response?.data || err.message);
      setRxModalError(msg);
      setRxInlineError(msg);
      setFeedback({ type: 'danger', message: msg });
      pushRxToast({ type: 'danger', title: 'PRESCRIPTION SUBMISSION FAILED', message: msg });
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrintPrescriptionPdf = async (prescriptionId, rxNum) => {
    try {
      const blob = await opdService.downloadPrescriptionPdf(prescriptionId);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer') || Object.assign(document.createElement('a'), { href: url, download: `${rxNum || 'prescription'}.pdf` }).click();
    } catch {
      setFeedback({ type: 'danger', message: 'Failed to generate prescription PDF.' });
    }
  };

  const handleStartNewConsultation = async (targetVisit = null) => {
    const candidate =
      targetVisit ||
      queueList.find((v) => v._id !== activeVisit?._id && ['OPD_WAITING', 'LAB_RESULTS_READY'].includes(v.status)) ||
      queueList.find((v) => v._id !== activeVisit?._id);
    if (!candidate) {
      navigate('/opd/queue');
      return;
    }
    setSubmitting(true);
    try {
      if (['OPD_WAITING', 'LAB_RESULTS_READY'].includes(candidate.status)) {
        await opdService.acceptVisit(candidate._id);
      }
      setHandoffBanner(null);
      navigate(`/opd/consultation/${candidate._id}`);
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Unable to start next consultation.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteVisit = async () => {
    if (!activeVisit) return;
    setSubmitting(true);
    try {
      await opdService.completeVisit(activeVisit._id);
      const completedBanner = {
        kind: 'VISIT_COMPLETED',
        patientName: p?.fullName || activeVisit?.patientId?.fullName || 'Patient',
        patientCode: p?.patientCode || activeVisit?.patientId?.patientCode || '',
        visitNumber: activeVisit.visitNumber,
      };
      setHandoffBanner(completedBanner);
      setActiveVisit(null);
      setVisitTransfer(null);
      setHistoryData(null);
      setConsultationDoc(null);
      setDiagnoses([]);
      setLabRequests([]);
      opdService
        .getQueue()
        .then((q) => setQueueList((q || []).filter((v) => ACTIVE_OPD_STATUSES.includes(v.status))))
        .catch(() => {});
      navigate('/opd/consultation', { replace: true, state: { handoffBanner: completedBanner } });
      setFeedback({ type: 'success', message: 'Visit consultation marked completed. Ready for next patient.' });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to complete visit.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !activeVisit) {
    return (
      <GlassPanel>
        <ClinicLoadingAnimation
          variant="page"
          label="Loading OPD consultation workspace"
          subtitle="Bethzatha Medium Clinic · OPD"
        />
      </GlassPanel>
    );
  }

  const nextWaitingVisit =
    queueList.find((v) => v._id !== activeVisit?._id && ['OPD_WAITING', 'LAB_RESULTS_READY'].includes(v.status)) ||
    queueList.find((v) => v._id !== activeVisit?._id) ||
    null;

  if (!activeVisit) {
    return (
      <PageContent>
        {feedback && (
          <GlassNotification
            type={feedback.type}
            message={feedback.message}
            onDismiss={() => setFeedback(null)}
          />
        )}

        {handoffBanner && (
          <GlassPanel elevated style={{ borderColor: 'rgba(16, 185, 129, 0.45)', background: 'rgba(16, 185, 129, 0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.85rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: 'var(--status-success)', fontWeight: 900, fontSize: '1rem' }}>
                  <CheckCircle2 size={18} />
                  <span>
                    {handoffBanner.kind === 'VISIT_COMPLETED'
                      ? `Visit ${handoffBanner.visitNumber} Completed`
                      : `Prescription Sent to Reception (${handoffBanner.prescriptionNumber})`}
                  </span>
                </div>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.25rem', marginBottom: 0 }}>
                  {handoffBanner.patientName} ({handoffBanner.patientCode}) has been moved out of your active consultation workspace.
                  {handoffBanner.kind === 'PRESCRIPTION_SENT'
                    ? ` Invoice ${handoffBanner.invoiceNumber} (${Number(handoffBanner.totalAmount || 0).toFixed(2)} ETB · ${handoffBanner.itemCount} medicine(s)) is now queued at Reception for payment & FEFO dispensing.`
                    : ''}
                </p>
              </div>
              <GlassButton size="sm" variant="ghost" onClick={() => setHandoffBanner(null)}>
                Dismiss
              </GlassButton>
            </div>
          </GlassPanel>
        )}

        <PageHeader
          breadcrumb={[t('roles.OPD_DOCTOR'), t('nav.consultation')]}
          title="Ready for Next Consultation"
          description={
            nextWaitingVisit
              ? `Next patient waiting: ${nextWaitingVisit.patientId?.fullName || 'Patient'} (${nextWaitingVisit.visitNumber} · Token #${nextWaitingVisit.tokenNumber}).`
              : queueList.length === 0
              ? t('queue.noVisits')
              : 'Select a waiting patient from your active OPD queue or search patient history.'
          }
          actions={
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {nextWaitingVisit && (
                <GlassButton
                  leftIcon={<ArrowRight size={15} />}
                  loading={submitting}
                  onClick={() => handleStartNewConsultation(nextWaitingVisit)}
                >
                  Start New Consultation
                </GlassButton>
              )}
              <GlassButton variant="secondary" onClick={() => navigate('/opd/queue')}>
                {t('nav.opdQueue')}
              </GlassButton>
              <GlassButton variant="ghost" leftIcon={<Users size={14} />} onClick={() => navigate('/opd/history')}>
                Search Patient History
              </GlassButton>
            </div>
          }
        />

        {tab === 'results' && (
          <GlassPanel>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
              <div>
                <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>Finalized Laboratory Reports</h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Showing finalized laboratory results ready for OPD / Admin physician review.
                </p>
              </div>
              <GlassButton size="sm" variant="secondary" leftIcon={<RotateCcw size={14} />} onClick={loadWorkspace}>
                Refresh Reports
              </GlassButton>
            </div>
            {recentLabReports.length === 0 ? (
              <p style={{ color: 'var(--text-muted)' }}>{t('opd.lab.noResults')}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {recentLabReports.map((req) =>
                  req.items
                    ?.filter((it) => it.result)
                    .map((it) => (
                      <GlassCard key={it._id}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: '0.6rem', gap: '0.5rem' }}>
                          <div>
                            <strong>{it.testNameSnapshotEn}</strong>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                              {req.patientId?.fullName || 'Patient'} ({req.patientId?.patientCode || ''}) · {req.visitId?.visitNumber || ''} · <code>{req.requestNumber}</code>
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                              Tech: {it.result.verifiedBy?.displayName || it.result.enteredBy?.displayName || 'Lab'} ·{' '}
                              {it.result.finalizedAt ? new Date(it.result.finalizedAt).toLocaleString() : ''}
                            </span>
                            {req.visitId?._id && (
                              <GlassButton
                                size="sm"
                                variant="ghost"
                                onClick={() => navigate(`/opd/consultation/${req.visitId._id}?tab=results`)}
                              >
                                Open {req.patientId?.fullName ? `${req.patientId.fullName}'s Visit` : 'Visit'}
                              </GlassButton>
                            )}
                            <GlassButton
                              size="sm"
                              variant="secondary"
                              onClick={async () => {
                                const blob = await labService.downloadReportPdf(req._id);
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = `${req.requestNumber}-report.pdf`;
                                a.click();
                                URL.revokeObjectURL(url);
                              }}
                            >
                              PDF
                            </GlassButton>
                          </div>
                        </div>
                        <GlassTable
                          columns={[
                            { key: 'label', header: 'Parameter' },
                            { key: 'value', header: 'Result' },
                            { key: 'unit', header: 'Unit' },
                            { key: 'referenceRange', header: 'Reference Range' },
                            {
                              key: 'flag',
                              header: 'Flag',
                              render: (pRow) => {
                                const fm = getLabFlagMeta(pRow.flag);
                                return (
                                  <span className={`lab-flag-pill lab-flag-pill--${fm.key}`}>
                                    {fm.isAlert && <AlertTriangle size={11} />}
                                    {fm.label}
                                  </span>
                                );
                              },
                            },
                            { key: 'comment', header: 'Comments' },
                          ]}
                          rows={it.result.parameters || []}
                          rowKey="key"
                        />
                      </GlassCard>
                    ))
                )}
              </div>
            )}
          </GlassPanel>
        )}

        {queueList.length > 0 && (
          <GlassPanel>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 800, marginBottom: '0.75rem' }}>
              Active OPD Patients Waiting ({queueList.length})
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {queueList.map((qv) => {
                const stMeta = getVisitStatusMeta(qv.status, { short: true });
                return (
                  <GlassCard key={qv._id} style={{ padding: '0.75rem 0.9rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
                    <div>
                      <div style={{ fontWeight: 800 }}>
                        #{qv.tokenNumber} · {qv.patientId?.fullName || 'Patient'} <code>{qv.patientId?.patientCode}</code>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {qv.visitNumber} ·{' '}
                        <span style={{ color: stMeta.color, fontWeight: 700 }}>{stMeta.label}</span>
                      </div>
                    </div>
                    <GlassButton size="sm" leftIcon={<ArrowRight size={14} />} onClick={() => handleStartNewConsultation(qv)}>
                      Start New Consultation
                    </GlassButton>
                  </GlassCard>
                );
              })}
            </div>
          </GlassPanel>
        )}
      </PageContent>
    );
  }

  const visitPatientId = String(activeVisit?.patientId?._id || activeVisit?.patientId || '');
  const historyMatchesActiveVisit =
    Boolean(historyData?.patient?._id) && String(historyData.patient._id) === visitPatientId;
  const p = historyMatchesActiveVisit ? historyData.patient : activeVisit.patientId;
  const previousPatientLabRequests = (historyMatchesActiveVisit ? historyData?.labRequests || [] : []).filter(
    (req) =>
      String(req.visitId?._id || req.visitId) !== String(activeVisit._id) &&
      String(req.patientId?._id || req.patientId) === visitPatientId &&
      req.items?.some((it) => it.result)
  );
  const isFinalized = consultationDoc?.clinicalStatus === 'FINALIZED';

  const previewInitialData = {
    historyData,
    labRequests,
    ultrasoundRequests: visitUltrasoundRequests,
  };

  const tabItems = [
    { key: 'vitals', label: t('opd.tabs.vitals'), icon: Activity },
    { key: 'consultation', label: t('opd.tabs.consultation'), icon: Stethoscope },
    { key: 'ultrasound', label: 'Ultrasound Examination', icon: ScanLine },
    { key: 'investigations', label: t('opd.tabs.investigations'), icon: FlaskConical },
    { key: 'results', label: t('opd.tabs.labResults'), icon: FileSearch },
    { key: 'prescription', label: t('opd.tabs.prescription'), icon: Pill },
    { key: 'admission', label: 'Clinic Admission & Bed Assignment', icon: BedDouble },
    { key: 'history', label: t('opd.tabs.history'), icon: History },
  ];

  return (
    <PageContent>
      {visitTransfer && (
        <TransferReasonHighlight
          transfer={visitTransfer}
          label="Main Transfer Reason"
        />
      )}

      {/* Visit Switcher + Patient Demographics & Allergies Header */}
      <GlassPanel elevated>
        <div className="opd-consult-header">
          <div className="opd-consult-header__identity">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 800 }}>{p?.fullName}</h2>
              <span className="glass-sidebar__badge">{p?.patientCode}</span>
              <span className="glass-sidebar__badge">#{activeVisit.tokenNumber}</span>
              {(() => {
                const stMeta = getVisitStatusMeta(activeVisit.status, { short: true });
                return (
                  <span className="glass-sidebar__badge" style={{ background: stMeta.bg, color: stMeta.color }}>
                    {stMeta.label}
                  </span>
                );
              })()}
              <AutosaveStatusIndicator
                status={autosave.status}
                lastSavedAt={autosave.lastSavedAt}
                lastSavedSection={autosave.lastSavedSection}
                errorMessage={autosave.errorMessage}
                onRetry={autosave.retry}
              />
            </div>
            <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginTop: '0.3rem' }}>
              {p?.sex} · {p?.ageYears != null ? `${p.ageYears} yrs` : ''} · {p?.phone} · {p?.address}
            </p>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.55rem' }}>
              {(historyData?.allergies || [])
                .filter((a) => a.status === 'ACTIVE')
                .map((a) => (
                  <span
                    key={a._id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      padding: '0.2rem 0.55rem',
                      borderRadius: '999px',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      background: 'var(--status-danger-bg)',
                      color: 'var(--status-danger)',
                    }}
                  >
                    <AlertTriangle size={12} />
                    <span>
                      {a.allergen} ({a.severity})
                    </span>
                  </span>
                ))}
              <GlassButton
                size="sm"
                variant="secondary"
                leftIcon={<Plus size={13} />}
                onClick={() => setAllergyOpen(true)}
              >
                {t('opd.addAllergy')}
              </GlassButton>
            </div>
          </div>

          <div className="opd-consult-header__actions">
            {queueList.length > 1 && (
              <div className="opd-consult-header__switcher">
                <GlassSelect
                  aria-label="Switch active visit"
                  value={activeVisit._id}
                  onChange={(e) => navigate(`/opd/consultation/${e.target.value}`)}
                  options={queueList.map((q) => ({
                    value: q._id,
                    label: `#${q.tokenNumber} · ${q.patientId?.fullName || q.visitNumber}`,
                  }))}
                />
              </div>
            )}
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<History size={15} />}
              onClick={() => setHistoryPopupOpen(true)}
            >
              View History
            </GlassButton>
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<Receipt size={15} />}
              onClick={() => setReturnPayOpen(true)}
              disabled={submitting || activeVisit.status === 'COMPLETED'}
            >
              Return for Payment
            </GlassButton>
            {['OPD_WAITING', 'LAB_RESULTS_READY'].includes(activeVisit.status) && (
              <GlassButton
                size="sm"
                leftIcon={<Stethoscope size={15} />}
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    await opdService.acceptVisit(activeVisit._id);
                    setFeedback({ type: 'success', message: 'Patient accepted into OPD consultation.' });
                    loadWorkspace();
                  } catch (err) {
                    setFeedback({
                      type: 'danger',
                      message: err.response?.data?.message || 'Unable to accept patient.',
                    });
                  } finally {
                    setSubmitting(false);
                  }
                }}
                disabled={submitting}
              >
                {t('opd.acceptAndExamine')}
              </GlassButton>
            )}
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<CheckCircle2 size={15} />}
              onClick={handleCompleteVisit}
              disabled={submitting || activeVisit.status === 'COMPLETED' || pendingClinicPrescriptions.length > 0}
              title={
                pendingClinicPrescriptions.length > 0
                  ? 'Pending clinic pharmacy prescription must be paid and dispensed by Reception before visit completion.'
                  : ''
              }
            >
              {pendingClinicPrescriptions.length > 0
                ? 'Awaiting Reception Dispensing'
                : t('opd.completeVisit')}
            </GlassButton>
            {nextWaitingVisit && (
              <GlassButton
                size="sm"
                variant="ghost"
                leftIcon={<ArrowRight size={14} />}
                onClick={() => handleStartNewConsultation(nextWaitingVisit)}
                disabled={submitting}
              >
                Start New Consultation
              </GlassButton>
            )}
          </div>
        </div>

        {/* Clinical Navigation Tabs — Desktop Row */}
        <div className="opd-tabs-desktop">
          {tabItems.map((item) => {
            const Icon = item.icon;
            return (
              <GlassButton
                key={item.key}
                size="sm"
                data-opd-tab={item.key}
                variant={tab === item.key ? 'primary' : 'secondary'}
                leftIcon={<Icon size={15} />}
                onClick={() => handleSwitchTab(item.key)}
              >
                {item.label}
              </GlassButton>
            );
          })}
        </div>

        {/* Clinical Navigation — Mobile Compact Dropdown + Expandable 2-Col Grid */}
        <div className="opd-tabs-mobile" data-testid="opd-mobile-nav">
          <div className="opd-tabs-mobile__bar">
            <div className="opd-tabs-mobile__select-wrap">
              <GlassSelect
                aria-label="Select OPD Consultation Section"
                value={tab}
                onChange={(e) => handleSwitchTab(e.target.value)}
                options={[
                  { value: 'vitals', label: `Section: ${t('opd.tabs.vitals')}` },
                  { value: 'consultation', label: `Section: ${t('opd.tabs.consultation')}` },
                  { value: 'ultrasound', label: 'Section: Ultrasound Examination' },
                  { value: 'investigations', label: `Section: ${t('opd.tabs.investigations')}` },
                  { value: 'results', label: `Section: ${t('opd.tabs.labResults')}` },
                  { value: 'prescription', label: `Section: ${t('opd.tabs.prescription')}` },
                  { value: 'admission', label: 'Section: Clinic Admission & Bed Assignment' },
                  { value: 'history', label: `Section: ${t('opd.tabs.history')}` },
                ]}
              />
            </div>
            <GlassButton
              type="button"
              size="sm"
              variant="secondary"
              leftIcon={mobileTabsExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              onClick={() => setMobileTabsExpanded((prev) => !prev)}
            >
              {mobileTabsExpanded ? 'Hide' : 'All Tabs'}
            </GlassButton>
          </div>

          {mobileTabsExpanded && (
            <div className="opd-tabs-mobile__grid">
              {tabItems.map((item) => {
                const Icon = item.icon;
                return (
                  <GlassButton
                    key={`mob-${item.key}`}
                    type="button"
                    size="sm"
                    className="opd-tabs-mobile__btn"
                    variant={tab === item.key ? 'primary' : 'secondary'}
                    leftIcon={<Icon size={15} />}
                    onClick={() => handleSwitchTab(item.key)}
                  >
                    {item.label}
                  </GlassButton>
                );
              })}
            </div>
          )}
        </div>
      </GlassPanel>

      {feedback && (
        <GlassNotification
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* NATIVE TAB: ULTRASOUND EXAMINATION (Stays mounted once opened to preserve 100% of reporting state across tab switches) */}
      {ultrasoundActivated && activeVisit && (
        <div style={{ display: tab === 'ultrasound' ? 'block' : 'none' }}>
          <Suspense
            fallback={
              <GlassPanel>
                <ClinicLoadingAnimation variant="inline" label="Opening Ultrasound reporting workspace" />
              </GlassPanel>
            }
          >
            <OpdUltrasoundPage
              key={activeVisit._id}
              embedded
              embeddedPatient={p}
              embeddedVisit={activeVisit}
              embeddedUsRequestId={embeddedUsTarget.requestId}
              embeddedReportId={embeddedUsTarget.reportId}
              onAutosaveStatusChange={autosave.notifyExternalStatus}
              onReportSaved={() => {
                if (typeof opdService.listUltrasoundRequests === 'function') {
                  opdService
                    .listUltrasoundRequests({ visitId: activeVisit._id })
                    .then((reqs) => setVisitUltrasoundRequests(reqs || []))
                    .catch(() => {});
                }
                if (p?._id) {
                  opdService
                    .getPatientClinicalHistory(p._id)
                    .then((hist) => setHistoryData(hist))
                    .catch(() => {});
                }
              }}
            />
          </Suspense>
        </div>
      )}

      {/* TAB 1: VITAL SIGNS */}
      {tab === 'vitals' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <GlassPanel>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.55rem' }}>
              <h3 style={{ fontSize: '0.95rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Activity size={15} /> {t('opd.tabs.vitals')}
              </h3>
              <GlassButton
                type="button"
                size="sm"
                variant="secondary"
                data-section-preview="vitals"
                leftIcon={<Eye size={14} />}
                onClick={() => setActivePreviewSection('vitals')}
              >
                Preview
              </GlassButton>
            </div>
            <form onSubmit={handleSaveVitals} className="bmc-form">
              <div className="bmc-form-grid bmc-form-grid--vitals">
                <GlassInput
                  label={t('opd.vitals.bpSystolic')}
                  type="number"
                  value={vitalsForm.bloodPressureSystolic}
                  onChange={(e) => setVitalsForm((s) => ({ ...s, bloodPressureSystolic: e.target.value }))}
                />
                <GlassInput
                  label={t('opd.vitals.bpDiastolic')}
                  type="number"
                  value={vitalsForm.bloodPressureDiastolic}
                  onChange={(e) => setVitalsForm((s) => ({ ...s, bloodPressureDiastolic: e.target.value }))}
                />
                <GlassInput
                  label={t('opd.vitals.temperature')}
                  type="number"
                  step="0.1"
                  value={vitalsForm.temperatureC}
                  onChange={(e) => setVitalsForm((s) => ({ ...s, temperatureC: e.target.value }))}
                />
                <GlassInput
                  label={t('opd.vitals.weight')}
                  type="number"
                  step="0.1"
                  value={vitalsForm.weightKg}
                  onChange={(e) => setVitalsForm((s) => ({ ...s, weightKg: e.target.value }))}
                />
                <GlassInput
                  label={t('opd.vitals.height')}
                  type="number"
                  step="0.1"
                  value={vitalsForm.heightCm}
                  onChange={(e) => setVitalsForm((s) => ({ ...s, heightCm: e.target.value }))}
                />
                <GlassInput
                  label={t('opd.vitals.pulse')}
                  type="number"
                  value={vitalsForm.pulseBpm}
                  onChange={(e) => setVitalsForm((s) => ({ ...s, pulseBpm: e.target.value }))}
                />
                <GlassInput
                  label={t('opd.vitals.respRate')}
                  type="number"
                  value={vitalsForm.respiratoryRate}
                  onChange={(e) => setVitalsForm((s) => ({ ...s, respiratoryRate: e.target.value }))}
                />
                <GlassInput
                  label={t('opd.vitals.spo2')}
                  type="number"
                  value={vitalsForm.spo2Percent}
                  onChange={(e) => setVitalsForm((s) => ({ ...s, spo2Percent: e.target.value }))}
                />
              </div>

              {customMeasurements.map((m, idx) => (
                <div
                  key={idx}
                  className="bmc-form-grid bmc-form-grid--auto bmc-form-grid--end"
                >
                  <GlassInput
                    label="Measurement"
                    value={m.label}
                    onChange={(e) =>
                      setCustomMeasurements((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                      )
                    }
                  />
                  <GlassInput
                    label="Value"
                    value={m.value}
                    onChange={(e) =>
                      setCustomMeasurements((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x))
                      )
                    }
                  />
                  <GlassInput
                    label="Unit"
                    value={m.unit}
                    onChange={(e) =>
                      setCustomMeasurements((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x))
                      )
                    }
                  />
                  <GlassButton
                    variant="danger"
                    size="sm"
                    onClick={() =>
                      setCustomMeasurements((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Trash2 size={14} />
                  </GlassButton>
                </div>
              ))}

              <GlassInput
                label="Notes"
                value={vitalsForm.notes}
                onChange={(e) => setVitalsForm((s) => ({ ...s, notes: e.target.value }))}
              />

              <div className="bmc-form-actions bmc-form-actions--between bmc-form-actions--divider">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <GlassButton
                    variant="secondary"
                    size="sm"
                    leftIcon={<Plus size={14} />}
                    onClick={() =>
                      setCustomMeasurements((prev) => [...prev, { label: '', value: '', unit: '' }])
                    }
                  >
                    {t('opd.vitals.extraMeasurement')}
                  </GlassButton>
                  {liveBmi && (
                    <span className="glass-sidebar__badge" style={{ color: 'var(--accent-secondary)', fontWeight: 800 }}>
                      BMI: {liveBmi} kg/m²
                    </span>
                  )}
                </div>
                <GlassButton type="submit" loading={submitting}>
                  {t('opd.vitals.recordVitals')}
                </GlassButton>
              </div>
            </form>
          </GlassPanel>

          <GlassPanel>
            <GlassTable
              columns={[
                {
                  key: 'recordedAt',
                  header: 'Time',
                  render: (r) => new Date(r.recordedAt).toLocaleString(),
                },
                {
                  key: 'bp',
                  header: 'BP',
                  render: (r) =>
                    r.bloodPressureSystolic
                      ? `${r.bloodPressureSystolic}/${r.bloodPressureDiastolic || '-'} mmHg`
                      : '—',
                },
                {
                  key: 'temperatureC',
                  header: 'Temp',
                  render: (r) => (r.temperatureC != null ? `${r.temperatureC} °C` : '—'),
                },
                {
                  key: 'pulseBpm',
                  header: 'Pulse',
                  render: (r) => (r.pulseBpm != null ? `${r.pulseBpm} bpm` : '—'),
                },
                {
                  key: 'spo2Percent',
                  header: 'SpO2',
                  render: (r) => (r.spo2Percent != null ? `${r.spo2Percent}%` : '—'),
                },
                {
                  key: 'bmi',
                  header: 'BMI',
                  render: (r) => (r.bmi != null ? `${r.bmi}` : '—'),
                },
                {
                  key: 'recordedBy',
                  header: 'Doctor',
                  render: (r) => r.recordedBy?.displayName || r.recordedBy?.username || '—',
                },
              ]}
              rows={currentVisitTimeline?.vitals || []}
              rowKey="_id"
            />
          </GlassPanel>
        </div>
      )}

      {/* TAB 2: CONSULTATION & DIAGNOSES */}
      {tab === 'consultation' && (
        <GlassPanel>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.55rem' }}>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Stethoscope size={15} /> {t('opd.tabs.consultation')}
            </h3>
            <GlassButton
              type="button"
              size="sm"
              variant="secondary"
              data-section-preview="consultation"
              leftIcon={<Eye size={14} />}
              onClick={() => setActivePreviewSection('consultation')}
            >
              Preview
            </GlassButton>
          </div>
          {isFinalized && (
            <div style={{ marginBottom: '0.65rem' }}>
              <GlassNotification
                type="warning"
                title={`Finalized (Version ${consultationDoc.version})`}
                message={t('opd.consult.finalizedLockNotice')}
              />
            </div>
          )}

          <div className="bmc-form">
            <div className="bmc-form-grid bmc-form-grid--2">
              <GlassInput
                label={t('opd.consult.chiefComplaint')}
                value={consultForm.chiefComplaint}
                onChange={(e) => setConsultForm((s) => ({ ...s, chiefComplaint: e.target.value }))}
              />
              <GlassInput
                label={t('opd.consult.followUp')}
                value={consultForm.followUpInstructions}
                onChange={(e) =>
                  setConsultForm((s) => ({ ...s, followUpInstructions: e.target.value }))
                }
              />
            </div>

            <div className="bmc-form-grid bmc-form-grid--2">
              {[
                ['historyOfPresentIllness', t('opd.consult.hpi')],
                ['relevantMedicalHistory', t('opd.consult.relevantHistory')],
                ['physicalExamination', t('opd.consult.physicalExam')],
                ['clinicalFindings', t('opd.consult.clinicalFindings')],
                ['assessment', t('opd.consult.assessment')],
                ['treatmentPlan', t('opd.consult.treatmentPlan')],
              ].map(([field, label]) => (
                <div key={field} className="glass-field">
                  <label className="glass-field__label">{label}</label>
                  <textarea
                    rows={2}
                    className="glass-input"
                    value={consultForm[field]}
                    onChange={(e) =>
                      setConsultForm((s) => ({ ...s, [field]: e.target.value }))
                    }
                  />
                </div>
              ))}
            </div>

            {/* Diagnoses Builder */}
            <div className="glass-surface bmc-form-section bmc-form-section--compact">
              <div className="bmc-form-section__head bmc-form-section__head--plain">
                <strong className="bmc-form-section__title">{t('opd.consult.diagnoses')}</strong>
                <GlassButton
                  size="sm"
                  variant="secondary"
                  leftIcon={<Plus size={14} />}
                  onClick={() =>
                    setDiagnoses((prev) => [
                      ...prev,
                      { description: '', icd10Code: '', diagnosisType: 'PROVISIONAL', isPrimary: prev.length === 0 },
                    ])
                  }
                >
                  {t('opd.consult.addDiagnosis')}
                </GlassButton>
              </div>
              {diagnoses.map((d, idx) => (
                <div
                  key={idx}
                  className="bmc-form-grid bmc-form-grid--auto bmc-form-grid--end"
                >
                  <GlassInput
                    label="Diagnosis"
                    value={d.description}
                    onChange={(e) =>
                      setDiagnoses((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x))
                      )
                    }
                  />
                  <GlassInput
                    label="ICD-10"
                    value={d.icd10Code}
                    onChange={(e) =>
                      setDiagnoses((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, icd10Code: e.target.value } : x))
                      )
                    }
                  />
                  <GlassSelect
                    label="Type"
                    value={d.diagnosisType}
                    onChange={(e) =>
                      setDiagnoses((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, diagnosisType: e.target.value } : x))
                      )
                    }
                    options={[
                      { value: 'PROVISIONAL', label: 'PROVISIONAL' },
                      { value: 'CONFIRMED', label: 'CONFIRMED' },
                      { value: 'DIFFERENTIAL', label: 'DIFFERENTIAL' },
                    ]}
                  />
                  <GlassButton
                    size="sm"
                    variant="danger"
                    onClick={() => setDiagnoses((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 size={14} />
                  </GlassButton>
                </div>
              ))}
            </div>

            <div className="bmc-form-actions bmc-form-actions--divider">
              {isFinalized ? (
                <GlassButton
                  leftIcon={<Lock size={15} />}
                  onClick={() => setAmendOpen(true)}
                >
                  {t('opd.consult.amend')}
                </GlassButton>
              ) : (
                <>
                  <GlassButton
                    variant="secondary"
                    loading={submitting}
                    onClick={() => handleSaveConsultation('DRAFT')}
                  >
                    {t('opd.consult.saveDraft')}
                  </GlassButton>
                  <GlassButton
                    loading={submitting}
                    onClick={() => handleSaveConsultation('FINALIZED')}
                  >
                    {t('opd.consult.finalize')}
                  </GlassButton>
                </>
              )}
            </div>
          </div>
        </GlassPanel>
      )}

      {/* TAB 3: INVESTIGATION REQUESTS */}
      {tab === 'investigations' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <GlassPanel>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.55rem' }}>
              <div>
                <h3 style={{ fontSize: '1rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <ScanLine size={17} /> Ultrasound Examination Request (Independent Workflow)
                </h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                  Send directly to Reception Cashier for {Number(selectedInvUsService?.price ?? 500).toFixed(2)} {usCurrency} payment. Once paid, Admin receives confirmation to perform and finalize the ultrasound report (bypasses Laboratory queue).
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span className="glass-sidebar__badge" style={{ background: 'rgba(20,184,166,0.16)', color: '#2dd4bf', fontWeight: 800 }}>
                  Configured Fee: {Number(selectedInvUsService?.price ?? 500).toFixed(2)} {usCurrency}
                </span>
                <GlassButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  data-section-preview="ultrasound"
                  leftIcon={<Eye size={14} />}
                  onClick={() => setActivePreviewSection('ultrasound')}
                >
                  Preview
                </GlassButton>
              </div>
            </div>

            <form onSubmit={handleRequestUltrasoundOnly} className="bmc-form-grid bmc-form-grid--auto bmc-form-grid--end">
              <GlassSelect
                label="Ultrasound Examination Type"
                value={usRequestForm.examinationType}
                onChange={(e) => setUsRequestForm((s) => ({ ...s, examinationType: e.target.value }))}
                options={usServiceOptions.map((svc) => ({
                  value: svc.examinationType,
                  label: `${svc.examinationType} (${Number(svc.price).toFixed(0)} ${usCurrency})`,
                }))}
              />
              <GlassSelect
                label="Priority"
                value={usRequestForm.priority}
                onChange={(e) => setUsRequestForm((s) => ({ ...s, priority: e.target.value }))}
                options={[
                  { value: 'ROUTINE', label: 'Routine' },
                  { value: 'URGENT', label: 'Urgent' },
                  { value: 'EMERGENCY', label: 'Emergency' },
                ]}
              />
              <GlassInput
                label="Clinical Indication"
                placeholder="e.g. RUQ abdominal pain, rule out gallstones"
                value={usRequestForm.clinicalIndication}
                onChange={(e) => setUsRequestForm((s) => ({ ...s, clinicalIndication: e.target.value }))}
              />
              <RecipientSelect
                label="Radiology Recipient"
                workflow="OPD_TO_RADIOLOGY"
                visitId={activeVisit._id}
                value={usRecipient.value}
                defaultMode="DEFAULT_ADMIN"
                onChange={setUsRecipient}
              />
              <GlassButton type="submit" leftIcon={<ScanLine size={15} />} loading={submitting}>
                Send Patient to Reception for Ultrasound Payment
              </GlassButton>
            </form>

            {visitUltrasoundRequests.length > 0 && (
              <div style={{ marginTop: '0.9rem' }}>
                <GlassTable
                  columns={[
                    { key: 'requestNumber', header: 'US Request #', render: (r) => <code>{r.requestNumber}</code> },
                    { key: 'examinationType', header: 'Examination' },
                    { key: 'feeAmount', header: 'Fee', render: (r) => `${Number(r.feeAmount ?? 0).toFixed(2)} ${usCurrency}` },
                    {
                      key: 'paymentStatus',
                      header: 'Payment',
                      render: (r) => (
                        <span
                          className="glass-sidebar__badge"
                          style={
                            r.paymentStatus === 'PAID'
                              ? { background: 'rgba(34,197,94,0.16)', color: '#4ade80' }
                              : r.status === 'CANCELLED'
                                ? { background: 'var(--status-danger-bg)', color: 'var(--status-danger)' }
                                : { background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }
                          }
                        >
                          {r.paymentStatus}
                        </span>
                      ),
                    },
                    {
                      key: 'status',
                      header: 'Status',
                      render: (r) => (
                        <span className="glass-sidebar__badge">
                          {r.examinationStatus || r.status}
                        </span>
                      ),
                    },
                    {
                      key: 'actions',
                      header: 'Action',
                      render: (r) => {
                        if (r.status === 'CANCELLED') {
                          return <span style={{ fontSize: '0.78rem', color: 'var(--status-danger)' }}>Cancelled</span>;
                        }
                        if (r.paymentStatus === 'PAID') {
                          const isFinalUs = ['REPORT_FINALIZED', 'COMPLETED'].includes(r.status);
                          return (
                            <GlassButton
                              size="sm"
                              variant={isFinalUs ? 'primary' : 'secondary'}
                              onClick={() => {
                                setEmbeddedUsTarget({
                                  requestId: r._id,
                                  reportId: r.ultrasoundReportId?._id || '',
                                });
                                setTab('ultrasound');
                              }}
                            >
                              {isFinalUs ? 'View Report' : 'Perform Exam'}
                            </GlassButton>
                          );
                        }
                        return (
                          <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                              Awaiting {Number(r.feeAmount ?? 0).toFixed(0)} {usCurrency}
                            </span>
                            {typeof opdService.cancelUltrasoundRequest === 'function' && (
                              <GlassButton
                                size="sm"
                                variant="ghost"
                                onClick={async () => {
                                  setSubmitting(true);
                                  try {
                                    await opdService.cancelUltrasoundRequest(r._id, {
                                      reason: 'Cancelled from OPD consultation',
                                    });
                                    setFeedback({
                                      type: 'info',
                                      message: `Ultrasound request ${r.requestNumber} cancelled cleanly.`,
                                    });
                                    await loadWorkspace();
                                  } catch (err) {
                                    setFeedback({
                                      type: 'danger',
                                      message: err.response?.data?.message || 'Unable to cancel request.',
                                    });
                                  } finally {
                                    setSubmitting(false);
                                  }
                                }}
                              >
                                Cancel
                              </GlassButton>
                            )}
                          </div>
                        );
                      },
                    },
                  ]}
                  rows={visitUltrasoundRequests}
                  rowKey="_id"
                />
              </div>
            )}

            {(currentVisitTimeline?.ultrasoundReports || []).filter((u) => u.reportStatus === 'FINALIZED').length > 0 && (
              <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                <h4 style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--status-success)' }}>
                  Finalized Ultrasound Reports for This Consultation
                </h4>
                {(currentVisitTimeline?.ultrasoundReports || [])
                  .filter((u) => u.reportStatus === 'FINALIZED')
                  .map((rep) => (
                    <GlassCard
                      key={rep._id}
                      style={{
                        padding: '0.8rem',
                        borderLeft: '3px solid var(--status-success)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.65rem',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                          <strong>{rep.examinationType}</strong>
                          <code>{rep.reportNumber}</code>
                          <span className="glass-sidebar__badge" style={{ background: 'var(--status-success-bg)', color: 'var(--status-success)' }}>
                            REPORT_FINALIZED
                          </span>
                        </div>
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                          <strong>Impression:</strong> {rep.impression || '—'}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                          Finalized: {rep.finalizedAt ? new Date(rep.finalizedAt).toLocaleString() : '—'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <GlassButton
                          size="sm"
                          variant="primary"
                          leftIcon={<Eye size={14} />}
                          onClick={() => setActivePreviewSection('ultrasound')}
                        >
                          Preview Report
                        </GlassButton>
                        {typeof opdService.downloadUltrasoundPdf === 'function' && (
                          <GlassButton
                            size="sm"
                            variant="secondary"
                            leftIcon={<Printer size={14} />}
                            onClick={async () => {
                              try {
                                const blob = await opdService.downloadUltrasoundPdf(rep._id);
                                const url = URL.createObjectURL(blob);
                                window.open(url, '_blank', 'noopener,noreferrer');
                                window.setTimeout(() => URL.revokeObjectURL(url), 15000);
                              } catch {
                                setFeedback({ type: 'danger', message: 'Failed to generate ultrasound PDF.' });
                              }
                            }}
                          >
                            PDF
                          </GlassButton>
                        )}
                      </div>
                    </GlassCard>
                  ))}
              </div>
            )}
          </GlassPanel>

          <div
            className="glass-surface"
            data-testid="lab-order-patient-banner"
            style={{
              padding: '0.65rem 0.9rem',
              borderRadius: 'var(--radius-md)',
              borderLeft: '3px solid var(--accent-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.5rem',
              fontSize: '0.84rem',
            }}
          >
            <div>
              <strong>Ordering For:</strong>{' '}
              <span>{p?.fullName || 'Patient'}</span>{' '}
              <code>{p?.patientCode || '—'}</code> · Visit{' '}
              <code>{activeVisit.visitNumber}</code>
            </div>
            <span className="glass-sidebar__badge">Authoritative Patient-Visit Link Verified</span>
          </div>

          <GlassPanel>
            <div style={{ maxWidth: '420px' }}>
              <RecipientSelect
                label="Laboratory / Radiology Recipient"
                workflow="OPD_TO_LAB"
                visitId={activeVisit._id}
                value={labRecipient.value}
                defaultMode="ALL_LAB"
                onChange={setLabRecipient}
                helperText="Choose All Lab, All Radiology, a specific account, or Default Admin."
              />
            </div>
          </GlassPanel>

          <LabTestSelector
            catalog={labCatalog}
            selectedTestIds={selectedTestIds}
            onChangeSelectedIds={setSelectedTestIds}
            priority={labPriority}
            onPriorityChange={setLabPriority}
            clinicalNotes={labNotes}
            onClinicalNotesChange={setLabNotes}
            onSubmit={handleSubmitLabRequest}
            submitting={submitting}
          />

          <GlassPanel>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
              <h3 style={{ fontSize: '0.96rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <FlaskConical size={16} /> {t('opd.tabs.investigations')} ({labRequests.length})
              </h3>
              <GlassButton
                type="button"
                size="sm"
                variant="secondary"
                data-section-preview="investigations"
                leftIcon={<Eye size={14} />}
                onClick={() => setActivePreviewSection('investigations')}
              >
                Preview
              </GlassButton>
            </div>
            <GlassTable
              columns={[
                { key: 'requestNumber', header: 'Request #', render: (r) => <code>{r.requestNumber}</code> },
                {
                  key: 'items',
                  header: 'Tests',
                  render: (r) => r.items?.map((i) => i.testNameSnapshotEn).join(', '),
                },
                { key: 'priority', header: t('patients.priority') },
                {
                  key: 'paymentStatus',
                  header: 'Payment',
                  render: (r) => <span className="glass-sidebar__badge">{r.paymentStatus}</span>,
                },
                {
                  key: 'workflowStatus',
                  header: 'Lab Status',
                  render: (r) => <span className="glass-sidebar__badge">{r.workflowStatus}</span>,
                },
              ]}
              rows={labRequests}
              rowKey="_id"
            />
          </GlassPanel>
        </div>
      )}

      {/* TAB 4: LAB & RADIOLOGY RESULTS (READ-ONLY) */}
      {tab === 'results' && (
        <GlassPanel>
          <div style={{ marginBottom: '1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <GlassNotification type="info" message={t('opd.lab.readOnlyNotice')} />
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <GlassButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  data-section-preview="lab_results"
                  leftIcon={<Eye size={14} />}
                  onClick={() => setActivePreviewSection('lab_results')}
                >
                  Preview
                </GlassButton>
                <GlassButton size="sm" variant="secondary" leftIcon={<RotateCcw size={14} />} onClick={loadWorkspace}>
                  Refresh Results
                </GlassButton>
              </div>
            </div>
            {labResultsError && (
              <GlassNotification
                type="danger"
                message={`${labResultsError} Click "Refresh Results" to retry.`}
              />
            )}
            {labRequests.some((req) => req.reportAccessRestricted) && (
              <GlassNotification
                type="warning"
                message="Some finalized reports on this visit were addressed to selected OPD physicians only."
              />
            )}
          </div>
          {labRequests.every((req) => req.items?.every((it) => !it.result)) ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <p style={{ color: 'var(--text-muted)' }}>{t('opd.lab.noResults')}</p>
              {labRequests.length > 0 && (
                <GlassCard style={{ padding: '0.75rem' }}>
                  <strong style={{ fontSize: '0.86rem' }}>Active Visit Lab Requests ({labRequests.length})</strong>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.45rem' }}>
                    {labRequests.map((req) => (
                      <span key={req._id} className="glass-sidebar__badge">
                        {req.requestNumber} · {req.paymentStatus} · {req.workflowStatus}
                      </span>
                    ))}
                  </div>
                </GlassCard>
              )}
              {previousPatientLabRequests.length > 0 && (
                <div style={{ marginTop: '0.5rem' }}>
                  <h4 style={{ fontSize: '0.92rem', fontWeight: 800, marginBottom: '0.6rem' }}>
                    Previous Finalized Reports for {p?.fullName || 'This Patient'} ({previousPatientLabRequests.length})
                  </h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                    {previousPatientLabRequests.map((req) =>
                      req.items
                        ?.filter((it) => it.result)
                        .map((it) => (
                          <GlassCard key={`prev-pat-${it._id}`}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: '0.5rem', gap: '0.5rem' }}>
                              <div>
                                <strong>{it.testNameSnapshotEn}</strong>
                                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                  {p?.fullName || 'Patient'} ({p?.patientCode || ''}) · {req.visitNumber || req.visitId?.visitNumber || 'Previous Visit'} · <code>{req.requestNumber}</code>
                                </div>
                              </div>
                              <GlassButton
                                size="sm"
                                variant="secondary"
                                onClick={async () => {
                                  const blob = await labService.downloadReportPdf(req._id);
                                  const url = URL.createObjectURL(blob);
                                  const a = document.createElement('a');
                                  a.href = url;
                                  a.download = `${req.requestNumber}-report.pdf`;
                                  a.click();
                                  URL.revokeObjectURL(url);
                                }}
                              >
                                PDF
                              </GlassButton>
                            </div>
                            <GlassTable
                              columns={[
                                { key: 'label', header: 'Parameter' },
                                { key: 'value', header: 'Result' },
                                { key: 'unit', header: 'Unit' },
                                { key: 'referenceRange', header: 'Reference Range' },
                                {
                                  key: 'flag',
                                  header: 'Flag',
                                  render: (pRow) => {
                                    const fm = getLabFlagMeta(pRow.flag);
                                    return (
                                      <span className={`lab-flag-pill lab-flag-pill--${fm.key}`}>
                                        {fm.isAlert && <AlertTriangle size={11} />}
                                        {fm.label}
                                      </span>
                                    );
                                  },
                                },
                              ]}
                              rows={it.result.parameters || []}
                              rowKey="key"
                            />
                          </GlassCard>
                        ))
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {labRequests.map((req) =>
                req.items
                  ?.filter((it) => it.result)
                  .map((it) => (
                    <GlassCard key={it._id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: '0.6rem', gap: '0.5rem' }}>
                        <strong>{it.testNameSnapshotEn}</strong>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                            Tech: {it.result.verifiedBy?.displayName || it.result.enteredBy?.displayName || 'Lab'} ·{' '}
                            {it.result.finalizedAt ? new Date(it.result.finalizedAt).toLocaleString() : ''}
                          </span>
                          <GlassButton
                            size="sm"
                            variant="secondary"
                            onClick={async () => {
                              const blob = await labService.downloadReportPdf(req._id);
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `${req.requestNumber}-report.pdf`;
                              a.click();
                              URL.revokeObjectURL(url);
                            }}
                          >
                            PDF
                          </GlassButton>
                        </div>
                      </div>
                      {it.departmentTypeSnapshot === 'RADIOLOGY' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.86rem' }}>
                          <div><strong>Findings:</strong> {it.result.radiologyFindings || '—'}</div>
                          <div><strong>Impression:</strong> {it.result.impression || '—'}</div>
                          {it.result.recommendations && (
                            <div><strong>Recommendations:</strong> {it.result.recommendations}</div>
                          )}
                        </div>
                      ) : (
                        <GlassTable
                          columns={[
                            { key: 'label', header: 'Parameter' },
                            { key: 'value', header: 'Result' },
                            { key: 'unit', header: 'Unit' },
                            { key: 'referenceRange', header: 'Reference Range' },
                            {
                              key: 'flag',
                              header: 'Flag',
                              render: (pRow) => {
                                const fm = getLabFlagMeta(pRow.flag);
                                return (
                                  <span className={`lab-flag-pill lab-flag-pill--${fm.key}`}>
                                    {fm.isAlert && <AlertTriangle size={11} />}
                                    {fm.label}
                                  </span>
                                );
                              },
                            },
                            { key: 'comment', header: 'Comments' },
                          ]}
                          rows={it.result.parameters || []}
                          rowKey="key"
                        />
                      )}
                    </GlassCard>
                  ))
              )}
            </div>
          )}

          {((currentVisitTimeline?.ultrasoundReports || []).length > 0 || visitUltrasoundRequests.length > 0) && (
            <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              <h4 style={{ fontSize: '0.95rem', fontWeight: 800 }}>Ultrasound Examination Requests & Finalized Reports</h4>
              {(currentVisitTimeline?.ultrasoundReports || []).map((us) => (
                <GlassCard key={us._id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.45rem' }}>
                    <strong>
                      {us.examinationType} · <code>{us.reportNumber}</code>
                    </strong>
                    <span className="glass-sidebar__badge" style={us.reportStatus === 'FINALIZED' ? { background: 'rgba(34,197,94,0.16)', color: '#4ade80' } : undefined}>
                      {us.reportStatus}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.84rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                    <div><strong>Findings:</strong> {us.findings || '—'}</div>
                    <div><strong>Impression:</strong> {us.impression || '—'}</div>
                    {us.recommendations && <div><strong>Recommendations:</strong> {us.recommendations}</div>}
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </GlassPanel>
      )}

      {/* TAB 5: DIGITAL PRESCRIPTION (CLINIC PHARMACY vs EXTERNAL/MANUAL) */}
      {tab === 'prescription' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Prescription Method Switcher: Option A (Default) vs Option B (Existing) */}
          <div className="mrx-switcher" role="tablist" aria-label="Digital prescription options">
            <button
              type="button"
              role="tab"
              aria-selected={rxOption === 'OPTION_A'}
              data-testid="rx-option-a-tab"
              className={`mrx-switch-btn ${rxOption === 'OPTION_A' ? 'mrx-switch-btn--active' : ''}`}
              onClick={() => setRxOption('OPTION_A')}
            >
              <span className="mrx-switch-btn__title">
                <FileText size={16} />
                Option A — Manual Digital Prescription
                <span className="mrx-default-tag">Default</span>
              </span>
              <span className="mrx-switch-btn__sub">
                Word-style free writing, doctor review &amp; approval, Reception live stock check
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={rxOption === 'OPTION_B'}
              data-testid="rx-option-b-tab"
              className={`mrx-switch-btn ${rxOption === 'OPTION_B' ? 'mrx-switch-btn--active' : ''}`}
              onClick={() => setRxOption('OPTION_B')}
            >
              <span className="mrx-switch-btn__title">
                <Pill size={16} />
                Option B — Existing Digital Prescription
              </span>
              <span className="mrx-switch-btn__sub">
                Current catalog-linked POS prescription workflow (unchanged)
              </span>
            </button>
          </div>

          {rxOption === 'OPTION_A' ? (
            <ManualPrescriptionPanel
              activeVisit={activeVisit}
              doctorUser={currentUser}
              manualText={manualText}
              setManualText={setManualText}
              manualNotes={manualNotes}
              setManualNotes={setManualNotes}
              manualDraftId={manualDraftId}
              setManualDraftId={setManualDraftId}
              prescriptions={currentVisitTimeline?.prescriptions || []}
              stockMedicines={stockMedicines}
              focusRxId={searchParams.get('rxId') || ''}
              onRefreshVisitData={loadWorkspace}
              onPrintPrescriptionPdf={handlePrintPrescriptionPdf}
              onNotify={(note) => {
                setFeedback(note);
                if (note?.message) {
                  pushRxToast({
                    type: note.type || 'info',
                    title: note.type === 'danger' ? 'PRESCRIPTION ERROR' : 'PRESCRIPTION UPDATE',
                    message: note.message,
                  });
                }
              }}
            />
          ) : (
            <PosPrescriptionPanel
              rxMode={rxMode}
              setRxMode={setRxMode}
              rxItems={rxItems}
              setRxItems={setRxItems}
              rxNotes={rxNotes}
              setRxNotes={setRxNotes}
              rxEvaluation={rxEvaluation}
              stockMedicines={stockMedicines}
              medSearchQuery={medSearchQuery}
              setMedSearchQuery={setMedSearchQuery}
              medSearchInputRef={medSearchInputRef}
              rxDraftSavedAt={rxDraftSavedAt}
              savingRxDraft={savingRxDraft}
              submitting={submitting}
              activeVisit={activeVisit}
              pendingClinicPrescriptions={pendingClinicPrescriptions}
              lastSavedExternalRx={lastSavedExternalRx}
              createEmptyRxItem={createEmptyRxItem}
              onSaveDraft={handleSavePrescriptionDraft}
              onClearForm={handleClearPrescriptionForm}
              onOpenPreview={() => setActivePreviewSection('prescription')}
              onOpenReview={handleOpenPrescriptionReview}
              onCompleteVisit={handleCompleteVisit}
              onPrintExternalRx={handlePrintPrescriptionPdf}
              rxInlineError={rxInlineError}
              onDismissInlineError={() => setRxInlineError('')}
            />
          )}

          <GlassPanel>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
              <h3 style={{ fontSize: '0.96rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <FlaskConical size={16} /> {t('opd.tabs.investigations')} ({labRequests.length})
              </h3>
              <GlassButton
                type="button"
                size="sm"
                variant="secondary"
                data-section-preview="investigations"
                leftIcon={<Eye size={14} />}
                onClick={() => setActivePreviewSection('investigations')}
              >
                Preview
              </GlassButton>
            </div>
            <GlassTable
              columns={[
                { key: 'prescriptionNumber', header: 'Rx #', render: (r) => <code>{r.prescriptionNumber}</code> },
                {
                  key: 'method',
                  header: 'Method',
                  render: (r) => (
                    <span className="glass-sidebar__badge">
                      {r.prescriptionMethod === 'EXTERNAL_MANUAL' || r.paymentStatus === 'EXTERNAL_PHARMACY'
                        ? 'External Rx'
                        : 'Clinic Pharmacy'}
                    </span>
                  ),
                },
                {
                  key: 'items',
                  header: 'Medicines',
                  render: (r) =>
                    r.items?.map((i) => `${i.medicineName} ${i.strength || ''} ×${i.quantity} (${i.dosage}, ${i.frequency})`).join('; '),
                },
                {
                  key: 'paymentStatus',
                  header: 'Payment',
                  render: (r) => <span className="glass-sidebar__badge">{r.paymentStatus}</span>,
                },
                {
                  key: 'dispenseStatus',
                  header: 'Dispense',
                  render: (r) => <span className="glass-sidebar__badge">{r.dispenseStatus}</span>,
                },
                {
                  key: 'print',
                  header: 'Print',
                  render: (r) => (
                    <GlassButton
                      size="sm"
                      variant="ghost"
                      leftIcon={<Printer size={13} />}
                      onClick={() => handlePrintPrescriptionPdf(r._id, r.prescriptionNumber)}
                    >
                      PDF
                    </GlassButton>
                  ),
                },
              ]}
              rows={currentVisitTimeline?.prescriptions || []}
              rowKey="_id"
            />
          </GlassPanel>
        </div>
      )}

      {/* TAB 6: CLINIC ADMISSION & BED ASSIGNMENT */}
      {tab === 'admission' && (
        <ClinicAdmissionTab
          activeVisit={activeVisit}
          patient={p}
          consultationId={consultationDoc?._id || null}
          draftData={admissionDraft}
          onDraftChange={(data) => {
            setAdmissionDraft(data);
            autosave.queueSectionSave('admission', data);
          }}
          onDraftClear={() => {
            setAdmissionDraft(null);
            autosave.clearSection('admission', activeVisit?._id);
          }}
          onOpenPrescriptionTab={() => handleSwitchTab('prescription')}
          onWorkspaceRefresh={loadWorkspace}
        />
      )}

      {/* TAB 7: COMPLETE CHRONOLOGICAL PATIENT MEDICAL HISTORY */}
      {tab === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {historyData?.patient && (
            <GlassPanel elevated>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.55rem' }}>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 800 }}>
                  Permanent Patient Record &amp; Appointments ({historyData.patient.patientCode})
                </h3>
                <GlassButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  data-section-preview="history"
                  leftIcon={<Eye size={14} />}
                  onClick={() => setHistoryPopupOpen(true)}
                >
                  Preview
                </GlassButton>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.6rem', fontSize: '0.84rem' }}>
                <div><strong>Name:</strong> {historyData.patient.fullName}</div>
                <div><strong>Registered:</strong> {historyData.patient.createdAt ? new Date(historyData.patient.createdAt).toLocaleDateString() : '—'}</div>
                <div><strong>Contact:</strong> {historyData.patient.phone || '—'} · {historyData.patient.address || '—'}</div>
                <div><strong>Appointments:</strong> {(historyData.appointments || []).length} recorded</div>
              </div>
              {(historyData.appointments || []).length > 0 && (
                <div style={{ marginTop: '0.65rem', display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  {historyData.appointments.slice(0, 6).map((a) => (
                    <span key={a._id} className="glass-sidebar__badge">
                      {a.appointmentDate} {a.appointmentTime} · {a.status} · Dr. {a.doctorId?.displayName || a.doctorId?.username || '—'}
                    </span>
                  ))}
                </div>
              )}
            </GlassPanel>
          )}

          {(historyData?.visitTimeline || []).map((entry) => (
            <GlassPanel key={entry.visit._id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <strong>{entry.visit.visitNumber}</strong>
                  <span className="glass-sidebar__badge">{entry.visit.visitType}</span>
                  <span className="glass-sidebar__badge">{entry.visit.status}</span>
                  {entry.visit.assignedDoctorId && (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      Dr. {entry.visit.assignedDoctorId.displayName || entry.visit.assignedDoctorId.username}
                    </span>
                  )}
                </div>
                <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Started: {new Date(entry.visit.createdAt).toLocaleString()}
                  {entry.visit.completedAt ? ` · Completed: ${new Date(entry.visit.completedAt).toLocaleString()}` : ''}
                </span>
              </div>

              {entry.vitals.length > 0 && (
                <div className="glass-surface" style={{ padding: '0.6rem 0.75rem', borderRadius: '0.6rem', marginBottom: '0.6rem', fontSize: '0.82rem' }}>
                  <strong>Vital Signs:</strong>{' '}
                  {entry.vitals
                    .map((vt) =>
                      [
                        vt.bloodPressureSystolic && vt.bloodPressureDiastolic
                          ? `BP ${vt.bloodPressureSystolic}/${vt.bloodPressureDiastolic}`
                          : null,
                        vt.temperatureC ? `Temp ${vt.temperatureC}°C` : null,
                        vt.pulseRate ? `Pulse ${vt.pulseRate} bpm` : null,
                        vt.weightKg ? `Wt ${vt.weightKg}kg` : null,
                        vt.oxygenSaturation ? `SpO2 ${vt.oxygenSaturation}%` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    )
                    .join(' | ')}
                </div>
              )}

              {entry.consultation && (
                <div className="glass-surface" style={{ padding: '0.6rem 0.75rem', borderRadius: '0.6rem', marginBottom: '0.6rem', fontSize: '0.84rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                  <div><strong>Chief Complaint:</strong> {entry.consultation.chiefComplaint || '—'} · <strong>Clinical Notes:</strong> {entry.consultation.clinicalFindings || entry.consultation.assessment || '—'}</div>
                  <div><strong>Diagnoses:</strong> {entry.diagnoses.length ? entry.diagnoses.map((d) => d.description).join(', ') : 'None recorded'}</div>
                  <div><strong>Plan / Advice:</strong> {entry.consultation.treatmentPlan || '—'} {entry.consultation.followUpInstructions ? `· Follow-up: ${entry.consultation.followUpInstructions}` : ''}</div>
                </div>
              )}

              {entry.labRequests.length > 0 && (
                <div className="glass-surface" style={{ padding: '0.6rem 0.75rem', borderRadius: '0.6rem', marginBottom: '0.6rem', fontSize: '0.82rem' }}>
                  <strong>Laboratory &amp; Radiology ({entry.labRequests.length}):</strong>
                  {entry.labRequests.map((lr) => (
                    <div key={lr._id} style={{ marginTop: '0.25rem' }}>
                      <code>{lr.requestNumber}</code> ({lr.workflowStatus}) —{' '}
                      {(lr.items || [])
                        .map((it) => `${it.testNameSnapshotEn}: ${it.result?.radiologyImpression || it.result?.summaryNote || (it.result ? 'Finalized Result Ready' : it.itemStatus)}`)
                        .join('; ')}
                    </div>
                  ))}
                </div>
              )}

              {entry.ultrasoundReports?.length > 0 && (
                <div className="glass-surface" style={{ padding: '0.6rem 0.75rem', borderRadius: '0.6rem', marginBottom: '0.6rem', fontSize: '0.82rem' }}>
                  <strong>OPD Ultrasound Examinations ({entry.ultrasoundReports.length}):</strong>
                  {entry.ultrasoundReports.map((us) => (
                    <div key={us._id} style={{ marginTop: '0.25rem' }}>
                      <code>{us.reportNumber}</code> · <strong>{us.examinationType}</strong> ({us.reportStatus})
                      {us.templateNameSnapshot ? ` [${us.templateNameSnapshot}]` : ''} —{' '}
                      {us.impression || us.findings || 'Saved'}
                    </div>
                  ))}
                </div>
              )}

              <div className="glass-surface" style={{ padding: '0.6rem 0.75rem', borderRadius: '0.6rem', fontSize: '0.82rem' }}>
                <strong>Prescriptions &amp; Dispensing ({entry.prescriptions.length}):</strong>
                {entry.prescriptions.length === 0 ? (
                  <span style={{ color: 'var(--text-muted)', marginLeft: '0.4rem' }}>None recorded</span>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.35rem' }}>
                    {entry.prescriptions.map((rx) => {
                      const isExternal = rx.prescriptionMethod === 'EXTERNAL_MANUAL' || rx.paymentStatus === 'EXTERNAL_PHARMACY';
                      const statusLabel = isExternal
                        ? 'External Prescription'
                        : rx.dispenseStatus === 'DISPENSED'
                        ? 'Dispensed'
                        : rx.dispenseStatus === 'CANCELLED'
                        ? 'Cancelled'
                        : rx.paymentStatus === 'PAID'
                        ? 'Paid (Awaiting Dispense)'
                        : rx.paymentStatus === 'UNPAID'
                        ? 'Pending Payment'
                        : 'Prescribed';
                      return (
                        <div key={rx._id} style={{ padding: '0.4rem 0.55rem', borderRadius: '0.5rem', border: '1px solid var(--glass-border)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                            <span>
                              <code>{rx.prescriptionNumber}</code> · {new Date(rx.issuedAt).toLocaleDateString()} · Dr. {rx.doctorId?.displayName || rx.prescribingDoctorName || 'OPD'}
                            </span>
                            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                              <span className="glass-sidebar__badge">
                                {isExternal ? 'External / Manual' : 'Clinic Pharmacy'}
                              </span>
                              <span className="glass-sidebar__badge">{statusLabel}</span>
                            </div>
                          </div>
                          <div style={{ marginTop: '0.2rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                            {(rx.items || []).map((it) => (
                              <div key={it._id}>
                                <strong>{it.medicineName} {it.strength || ''}</strong> ({it.dosage}, {it.frequency}, {it.durationDays}d) · Prescribed: <strong>{it.quantity}</strong> · Actually Dispensed:{' '}
                                <strong style={{ color: (it.dispensedQuantity || 0) > 0 ? 'var(--status-success)' : 'var(--text-muted)' }}>
                                  {isExternal ? 'External' : `${it.dispensedQuantity || 0}/${it.quantity}`}
                                </strong>
                                {it.dispensedBatches?.length > 0 && (
                                  <span style={{ color: 'var(--status-success)', marginLeft: '0.35rem' }}>
                                    [Batches: {it.dispensedBatches.map((b) => `${b.batchNumber} (${b.quantity})`).join(', ')}]
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </GlassPanel>
          ))}
        </div>
      )}

      {/* Add Allergy Modal */}
      <GlassModal
        isOpen={allergyOpen}
        onClose={() => setAllergyOpen(false)}
        title={t('opd.addAllergy')}
        closeLabel={t('common.close')}
      >
        <form onSubmit={handleAddAllergy} className="bmc-form">
          <GlassInput
            label={t('opd.allergen')}
            value={allergyForm.allergen}
            onChange={(e) => setAllergyForm((s) => ({ ...s, allergen: e.target.value }))}
            required
          />
          <GlassSelect
            label="Category"
            value={allergyForm.category}
            onChange={(e) => setAllergyForm((s) => ({ ...s, category: e.target.value }))}
            options={['MEDICATION', 'FOOD', 'ENVIRONMENTAL', 'OTHER'].map((c) => ({ value: c, label: c }))}
          />
          <GlassSelect
            label={t('opd.severity')}
            value={allergyForm.severity}
            onChange={(e) => setAllergyForm((s) => ({ ...s, severity: e.target.value }))}
            options={['MILD', 'MODERATE', 'SEVERE', 'LIFE_THREATENING'].map((sv) => ({ value: sv, label: sv }))}
          />
          <GlassInput
            label={t('opd.reaction')}
            value={allergyForm.reaction}
            onChange={(e) => setAllergyForm((s) => ({ ...s, reaction: e.target.value }))}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <GlassButton variant="secondary" onClick={() => setAllergyOpen(false)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit" loading={submitting}>
              {t('common.save')}
            </GlassButton>
          </div>
        </form>
      </GlassModal>

      {/* Amend Finalized Consultation Modal */}
      <GlassModal
        isOpen={amendOpen}
        onClose={() => setAmendOpen(false)}
        title={t('opd.consult.amend')}
        closeLabel={t('common.close')}
      >
        <form onSubmit={handleAmendConsultation} className="bmc-form">
          <GlassNotification
            type="warning"
            message={t('opd.consult.finalizedLockNotice')}
          />
          <GlassInput
            label={t('opd.consult.amendReason')}
            value={amendReason}
            onChange={(e) => setAmendReason(e.target.value)}
            required
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <GlassButton variant="secondary" onClick={() => setAmendOpen(false)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit" loading={submitting}>
              {t('common.save')}
            </GlassButton>
          </div>
        </form>
      </GlassModal>

      {/* Return Patient to Reception for Payment Modal */}
      <GlassModal
        isOpen={returnPayOpen}
        onClose={() => setReturnPayOpen(false)}
        title="Return Patient to Reception for Payment"
        closeLabel={t('common.close')}
      >
        <form onSubmit={handleReturnForPayment} className="bmc-form">
          <GlassNotification
            type="warning"
            message="Sends an immediate pending-payment notification to Reception / Cashier for this patient visit."
          />
          <GlassInput
            label="Reason for Payment *"
            value={returnPayForm.reason}
            onChange={(e) => setReturnPayForm((s) => ({ ...s, reason: e.target.value }))}
            required
          />
          <GlassInput
            type="number"
            min="0"
            step="0.01"
            label="Fee Amount in ETB (optional if invoice already exists)"
            placeholder="Leave empty if lab/pharmacy invoice already exists"
            value={returnPayForm.amount}
            onChange={(e) => setReturnPayForm((s) => ({ ...s, amount: e.target.value }))}
          />
          <RecipientSelect
            label="Return / Send To Recipient"
            workflow="OPD_TO_RECEPTION"
            visitId={activeVisit._id}
            value={returnRecipient.value}
            defaultToOriginalSender
            onChange={setReturnRecipient}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <GlassButton variant="secondary" onClick={() => setReturnPayOpen(false)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit" loading={submitting} leftIcon={<Receipt size={15} />}>
              Notify Reception
            </GlassButton>
          </div>
        </form>
      </GlassModal>

      {/* Transparent Glassmorphism Prescription Review & Confirmation Popup */}
      <GlassModal
        isOpen={rxReviewOpen}
        onClose={() => !submitting && setRxReviewOpen(false)}
        title="Review & Confirm Prescription"
        closeLabel={t('common.close')}
        size="xl"
      >
        <div className="bmc-form">
          <div
            className="glass-surface bmc-form-section bmc-form-grid bmc-form-grid--3"
            style={{ fontSize: '0.82rem' }}
          >
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>Patient Name</div>
              <strong>{p?.fullName || '—'}</strong>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>Patient ID</div>
              <strong>{p?.patientCode || '—'}</strong>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>Visit Number</div>
              <strong>{activeVisit?.visitNumber || '—'}</strong>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>OPD Doctor</div>
              <strong>{activeVisit?.assignedDoctorId?.displayName || activeVisit?.assignedDoctorId?.username || 'OPD Doctor'}</strong>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>Prescription Date</div>
              <strong>{new Date().toLocaleString()}</strong>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>Workflow Mode</div>
              <span className="glass-sidebar__badge">
                {rxMode === 'EXTERNAL_MANUAL' ? 'External / Manual Prescription' : 'Clinic Pharmacy Dispensing'}
              </span>
            </div>
          </div>

          {rxModalError && (
            <GlassNotification
              type="danger"
              title="Submission Error"
              message={rxModalError}
              onDismiss={() => setRxModalError('')}
            />
          )}

          {rxMode === 'CLINIC_PHARMACY' && rxEvaluation.hasIneligibleClinicLines && (
            <GlassNotification
              type="warning"
              title="Clinic Dispensing Eligibility Notice"
              message={`One or more medicines cannot be dispensed by Clinic Pharmacy: ${rxEvaluation.lines
                .filter((l) => l.clinicIssue)
                .map((l) => `${l.item.medicineName} (${l.clinicIssue})`)
                .join('; ')}. Return to edit, remove ineligible items, or choose "Use External Prescription".`}
            />
          )}

          {rxMode === 'EXTERNAL_MANUAL' && (
            <GlassNotification
              type="info"
              message="External / Manual Prescription: Patient purchases these medicines outside the clinic. No Reception payment task or clinic stock deduction will be created."
            />
          )}

          <GlassTable
            columns={[
              {
                key: 'medicine',
                header: 'Medicine & Instructions',
                render: (l) => (
                  <div>
                    <div style={{ fontWeight: 700 }}>
                      {l.item.medicineName} {l.item.strength || ''}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                      {l.item.dosage} · {l.item.route || 'ORAL'} · {l.item.frequency} · {l.item.durationDays} day(s)
                      {l.item.instructions ? ` · ${l.item.instructions}` : ''}
                    </div>
                  </div>
                ),
              },
              {
                key: 'stock',
                header: 'Stock & Batch Expiry',
                render: (l) =>
                  rxMode === 'EXTERNAL_MANUAL' ? (
                    l.med && l.availableStock > 0 ? (
                      <div style={{ fontSize: '0.78rem' }}>
                        <span className="glass-sidebar__badge">External Pharmacy</span>
                        <div style={{ color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                          (Clinic verified: {l.availableStock} {l.med.unit} · Batch {l.batchNumber || '—'})
                        </div>
                      </div>
                    ) : (
                      <span className="glass-sidebar__badge">External Pharmacy</span>
                    )
                  ) : l.clinicIssue ? (
                    <div style={{ fontSize: '0.78rem' }}>
                      <div style={{ color: 'var(--status-warning)', fontWeight: 600 }}>{l.clinicIssue}</div>
                      {l.batchNumber && (
                        <div style={{ color: 'var(--text-muted)' }}>Batch: {l.batchNumber} (No Expiry Verified)</div>
                      )}
                    </div>
                  ) : (
                    <div style={{ fontSize: '0.78rem' }}>
                      <div style={{ color: 'var(--status-success)', fontWeight: 700 }}>
                        {l.availableStock} {l.med?.unit || 'units'}
                        {l.batchNumber ? ` · Batch ${l.batchNumber}` : ''}
                      </div>
                      <div style={{ color: 'var(--text-muted)' }}>
                        Exp: {l.earliestExpiry ? new Date(l.earliestExpiry).toLocaleDateString() : 'Verified Batch'}
                      </div>
                    </div>
                  ),
              },
              {
                key: 'quantity',
                header: 'Qty',
                render: (l) => <strong>{l.qty}</strong>,
              },
              {
                key: 'unitPrice',
                header: 'Unit Price',
                render: (l) =>
                  l.med && l.unitPrice !== null ? (
                    <span>
                      {l.unitPrice.toFixed(2)} ETB
                      {rxMode === 'EXTERNAL_MANUAL' ? ' (Catalog)' : ''}
                    </span>
                  ) : l.med ? (
                    <span style={{ color: 'var(--status-danger)' }}>Missing Price</span>
                  ) : (
                    'Manual'
                  ),
              },
              {
                key: 'subtotal',
                header: 'Subtotal',
                render: (l) => (
                  <strong style={{ color: l.subtotal !== null && rxMode === 'CLINIC_PHARMACY' ? 'var(--accent-primary)' : 'inherit' }}>
                    {l.med && l.subtotal !== null
                      ? `${l.subtotal.toFixed(2)} ETB`
                      : l.med
                      ? 'Price Not Set'
                      : 'External'}
                  </strong>
                ),
              },
            ]}
            rows={rxEvaluation.lines}
            rowKey={(l) => `${l.index}-${l.item.medicineId || l.item.medicineName}`}
          />

          {rxNotes.trim() && (
            <div className="glass-surface" style={{ padding: '0.65rem 0.9rem', borderRadius: 'var(--radius-md)', fontSize: '0.82rem' }}>
              <strong>Clinical Notes:</strong> {rxNotes}
            </div>
          )}

          <div
            className="glass-surface"
            style={{
              padding: '0.9rem 1rem',
              borderRadius: 'var(--radius-md)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.5rem',
              borderColor: 'var(--accent-primary)',
            }}
          >
            {rxMode === 'CLINIC_PHARMACY' ? (
              <>
                <span style={{ fontWeight: 700 }}>
                  Estimated Total ({rxEvaluation.lines.length} medicine(s)):
                </span>
                <div style={{ textAlign: 'right' }}>
                  <strong style={{ fontSize: '1.15rem', color: rxEvaluation.canSubmitClinic ? 'var(--accent-primary)' : 'var(--status-warning)' }}>
                    {rxEvaluation.estimatedTotal > 0
                      ? `Estimated Total: ${rxEvaluation.estimatedTotal.toFixed(2)} ETB`
                      : 'Resolve missing price or stock eligibility'}
                  </strong>
                  {!rxEvaluation.canSubmitClinic && rxEvaluation.estimatedTotal > 0 && (
                    <div style={{ fontSize: '0.76rem', color: 'var(--status-warning)', marginTop: '0.15rem' }}>
                      Clinic dispensing blocked (unverified/ineligible stock) — click &ldquo;Use External Prescription&rdquo;.
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <span style={{ fontWeight: 700 }}>External / Manual Total:</span>
                <strong>Patient purchases outside clinic (0.00 ETB clinic payment)</strong>
              </>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.65rem', paddingTop: '0.25rem' }}>
            <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
              <GlassButton
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => setRxReviewOpen(false)}
              >
                Back to Edit
              </GlassButton>
              {rxMode === 'CLINIC_PHARMACY' ? (
                <GlassButton
                  type="button"
                  variant="ghost"
                  disabled={submitting}
                  onClick={() => setRxMode('EXTERNAL_MANUAL')}
                >
                  Use External Prescription
                </GlassButton>
              ) : (
                <GlassButton
                  type="button"
                  variant="ghost"
                  disabled={submitting}
                  onClick={() => setRxMode('CLINIC_PHARMACY')}
                >
                  Switch to Clinic Pharmacy
                </GlassButton>
              )}
            </div>
            {rxMode === 'CLINIC_PHARMACY' ? (
              <GlassButton
                type="button"
                variant="primary"
                loading={submitting}
                disabled={submitting || !rxEvaluation.canSubmitClinic}
                onClick={() => executeSubmitPrescription('CLINIC_PHARMACY')}
              >
                Send Prescription to Reception
              </GlassButton>
            ) : (
              <GlassButton
                type="button"
                variant="primary"
                loading={submitting}
                disabled={submitting}
                onClick={() => executeSubmitPrescription('EXTERNAL_MANUAL')}
              >
                Confirm &amp; Save External Prescription
              </GlassButton>
            )}
          </div>
        </div>
      </GlassModal>

      <PatientHistoryModal
        isOpen={historyPopupOpen}
        patientId={p?._id || activeVisit?.patientId?._id || activeVisit?.patientId}
        onClose={() => setHistoryPopupOpen(false)}
      />

      <OpdSectionPreviewModal
        isOpen={Boolean(activePreviewSection)}
        sectionKey={activePreviewSection}
        patient={p}
        visit={activeVisit}
        initialData={previewInitialData}
        onClose={() => setActivePreviewSection(null)}
        onNavigateTab={(targetTab) => {
          setActivePreviewSection(null);
          setTab(targetTab);
        }}
        onNavigateRoute={(routePath) => {
          setActivePreviewSection(null);
          if (typeof routePath === 'string' && routePath.startsWith('/opd/ultrasound')) {
            try {
              const url = new URL(routePath, window.location.origin);
              setEmbeddedUsTarget({
                requestId: url.searchParams.get('ultrasoundRequestId') || '',
                reportId: url.searchParams.get('reportId') || '',
              });
            } catch {
              // ignore query parse errors
            }
            setTab('ultrasound');
            return;
          }
          navigate(routePath);
        }}
      />

      {rxToasts.length > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="payment-toast-container" aria-label="Prescription notifications" data-testid="rx-toast-container">
            {rxToasts.map((toast) => {
              const isDanger = toast.type === 'danger';
              return (
                <div
                  key={toast.id}
                  className="payment-toast-card"
                  role={isDanger ? 'alert' : 'status'}
                  aria-live={isDanger ? 'assertive' : 'polite'}
                  style={
                    isDanger
                      ? {
                          borderColor: 'rgba(239, 68, 68, 0.72)',
                          boxShadow:
                            '0 20px 50px rgba(0,0,0,0.48), 0 0 0 1px rgba(248,113,113,0.22) inset, 0 0 28px rgba(239,68,68,0.28)',
                        }
                      : undefined
                  }
                >
                  <div className="payment-toast-accent-glow" aria-hidden="true" />
                  <div className="payment-toast-header">
                    <div
                      className="payment-toast-icon-wrap"
                      aria-hidden="true"
                      style={isDanger ? { background: 'rgba(239, 68, 68, 0.18)', color: '#f87171' } : undefined}
                    >
                      {isDanger ? <AlertTriangle size={22} strokeWidth={2.4} /> : <CheckCircle2 size={22} strokeWidth={2.5} />}
                    </div>
                    <div className="payment-toast-heading">
                      <span className="payment-toast-title" style={isDanger ? { color: '#fca5a5' } : undefined}>
                        {toast.title}
                      </span>
                      <p className="payment-toast-summary">{toast.message}</p>
                    </div>
                    <button
                      type="button"
                      className="payment-toast-close"
                      aria-label="Close notification"
                      onClick={() => setRxToasts((prev) => prev.filter((item) => item.id !== toast.id))}
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>,
          document.body
        )}
    </PageContent>
  );
}
