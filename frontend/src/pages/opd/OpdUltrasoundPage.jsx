import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import AutosaveStatusIndicator from '../../components/opd/AutosaveStatusIndicator';
import {
  ArrowLeft,
  ScanLine,
  Search,
  Save,
  CheckCircle2,
  Download,
  FileEdit,
  Plus,
  History,
  UserCheck,
  Trash2,
  Upload,
  Eye,
  Printer,
  FileSpreadsheet,
  FileText,
  ClipboardList,
  Layers,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import {
  GlassPanel,
  GlassCard,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassModal,
  GlassNotification,
  GlassDateFilterBar,
} from '../../components/glass';
import {
  buildDateFilterQueryParams,
  createDefaultDateFilter,
} from '../../utils/dateFilter';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import UltrasoundReportPreviewModal from '../../components/opd/UltrasoundReportPreviewModal';
import OpdSectionPreviewModal from '../../components/opd/OpdSectionPreviewModal';
import StandardUltrasoundTemplatePanel from '../../components/opd/StandardUltrasoundTemplatePanel';
import RecipientSelect from '../../components/common/RecipientSelect';
import {
  ETU_ULTRASOUND_TEMPLATES,
  findEtuUltrasoundTemplate,
  matchEtuUltrasoundTemplateByExamType,
} from '../../constants/etuUltrasoundTemplates';
import {
  convertReportFieldsToWordHtml,
  extractPlainTextFromHtml,
  sanitizeReportHtml,
} from '../../utils/sanitizeReportHtml';
import { opdService } from '../../services/opd.service';
import { receptionService } from '../../services/reception.service';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { useTransferSuccess } from '../../context/TransferSuccessContext';
import '../../styles/manual-prescription.css';

const WordStyleUltrasoundEditor = lazy(() =>
  import('../../components/opd/WordStyleUltrasoundEditor')
);

const CUSTOM_EXAM_OPTION = '__CUSTOM_ULTRASOUND__';

const REPORT_MODES = {
  STANDARD: 'STANDARD_TEMPLATE',
  WORD: 'WORD_EDITOR',
  STRUCTURED: 'STRUCTURED_TEMPLATE',
};

const DEFAULT_EXAM_TYPES = [
  'Abdominal Ultrasound',
  'Pelvic Ultrasound',
  'Obstetric Ultrasound',
  'Renal Ultrasound',
  'Thyroid Ultrasound',
  'Breast Ultrasound',
  'Prostate Ultrasound',
  'Soft Tissue Ultrasound',
];

const EMPTY_FORM = {
  reportMode: REPORT_MODES.STANDARD,
  standardTemplateKey: '',
  standardTemplateCategory: 'Ultrasound',
  clinicianReviewedTemplate: false,
  templateId: '',
  templateNameSnapshot: '',
  templateVersionSnapshot: null,
  reportTitle: '',
  examinationType: 'Abdominal Ultrasound',
  customExaminationType: '',
  examinationDate: '',
  clinicalIndication: '',
  technique: '',
  comparison: '',
  structuredFindings: [],
  measurements: [],
  findings: '',
  richReportHtml: '',
  impression: '',
  recommendations: '',
  attachments: [],
  indicationPlaceholder: 'Enter clinical indication / presenting symptoms',
  techniquePlaceholder: 'Enter examination technique, transducer type, and patient positioning',
  impressionPlaceholder: 'Concise diagnostic impression / conclusion...',
  recommendationsPlaceholder: 'Clinical follow-up or correlation notes...',
};

const toLocalDatetimeInput = (val) => {
  const d = val ? new Date(val) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const serializeDirtyForm = (f) =>
  JSON.stringify({
    reportMode: f.reportMode || REPORT_MODES.STANDARD,
    standardTemplateKey: f.standardTemplateKey || '',
    templateId: f.templateId || '',
    reportTitle: f.reportTitle || '',
    examinationType: f.examinationType || '',
    customExaminationType: f.customExaminationType || '',
    clinicalIndication: f.clinicalIndication || '',
    technique: f.technique || '',
    comparison: f.comparison || '',
    structuredFindings: (f.structuredFindings || []).map((s) => ({
      key: s.key,
      title: s.title,
      value: s.value || '',
    })),
    measurements: (f.measurements || []).map((m) => ({
      key: m.key,
      label: m.label,
      value: m.value || '',
    })),
    findings: f.findings || '',
    richReportHtml: f.richReportHtml || '',
    impression: f.impression || '',
    recommendations: f.recommendations || '',
    attachmentsCount: (f.attachments || []).length,
  });

const hasFormClinicalContent = (f) => {
  if (!f) return false;
  if (
    f.clinicalIndication?.trim() ||
    f.technique?.trim() ||
    f.comparison?.trim() ||
    f.findings?.trim() ||
    extractPlainTextFromHtml(f.richReportHtml || '').length > 0 ||
    f.impression?.trim() ||
    f.recommendations?.trim() ||
    (f.attachments || []).length > 0
  ) {
    return true;
  }
  if ((f.structuredFindings || []).some((s) => s.value?.trim())) return true;
  if ((f.measurements || []).some((m) => m.value?.trim())) return true;
  return false;
};

const isUntouchedPlaceholder = (val) =>
  typeof val === 'string' &&
  (/^\s*enter\s+(finding|measurement|clinical|concise|follow-up|examination)/i.test(val) ||
    /^\s*\[enter\b/i.test(val));

const getDraftStorageKey = (patientId, visitId) =>
  patientId && visitId ? `bmc_us_draft:${patientId}:${visitId}` : '';

const readLocalDraft = (patientId, visitId) => {
  const key = getDraftStorageKey(patientId, visitId);
  if (!key || typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

const writeLocalDraft = (patientId, visitId, formState) => {
  const key = getDraftStorageKey(patientId, visitId);
  if (!key || typeof sessionStorage === 'undefined') return;
  try {
    const payload = {
      reportMode: formState.reportMode || REPORT_MODES.STANDARD,
      standardTemplateKey: formState.standardTemplateKey || '',
      standardTemplateCategory: formState.standardTemplateCategory || 'Ultrasound',
      clinicianReviewedTemplate: Boolean(formState.clinicianReviewedTemplate),
      templateId: formState.templateId || '',
      templateNameSnapshot: formState.templateNameSnapshot || '',
      templateVersionSnapshot: formState.templateVersionSnapshot || null,
      reportTitle: formState.reportTitle || '',
      examinationType: formState.examinationType || 'Abdominal Ultrasound',
      customExaminationType: formState.customExaminationType || '',
      examinationDate: formState.examinationDate || '',
      clinicalIndication: formState.clinicalIndication || '',
      technique: formState.technique || '',
      comparison: formState.comparison || '',
      structuredFindings: formState.structuredFindings || [],
      measurements: formState.measurements || [],
      findings: formState.findings || '',
      richReportHtml: formState.richReportHtml || '',
      impression: formState.impression || '',
      recommendations: formState.recommendations || '',
      savedAt: Date.now(),
    };
    sessionStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
};

const clearLocalDraft = (patientId, visitId) => {
  const key = getDraftStorageKey(patientId, visitId);
  if (!key || typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
};

export default function OpdUltrasoundPage({
  embedded = false,
  embeddedPatient = null,
  embeddedVisit = null,
  embeddedUsRequestId = '',
  embeddedReportId = '',
  onReportSaved = null,
  onAutosaveStatusChange = null,
} = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useAuth();
  const currentUser = auth?.user;
  const socketCtx = useSocket();
  const { showTransferSuccess } = useTransferSuccess();

  const [examTypes, setExamTypes] = useState(DEFAULT_EXAM_TYPES);
  const [usServices, setUsServices] = useState([]);
  const [selectedPayExamType, setSelectedPayExamType] = useState('');
  const [usCurrency, setUsCurrency] = useState('ETB');
  const [usRequestPriority, setUsRequestPriority] = useState('ROUTINE');
  const [usRecipient, setUsRecipient] = useState({ mode: 'DEFAULT_ADMIN', userId: '', value: '' });
  const [clinicInfo, setClinicInfo] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [paidApprovalModal, setPaidApprovalModal] = useState(null);
  const pendingUsPayKeyRef = useRef({ signature: '', key: '' });
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  // Option A — ETU Standard Ultrasound Templates state (DEFAULT mode)
  const [standardTemplates, setStandardTemplates] = useState(ETU_ULTRASOUND_TEMPLATES);
  const [etuSubCategory, setEtuSubCategory] = useState('All');
  const [etuQuickFilter, setEtuQuickFilter] = useState('');
  const [standardTemplateConfirm, setStandardTemplateConfirm] = useState(null);
  const [modeSwitchConfirm, setModeSwitchConfirm] = useState(null);

  const [queueVisits, setQueueVisits] = useState([]);
  const [ultrasoundRequestsQueue, setUltrasoundRequestsQueue] = useState([]);
  const [queueDateFilter, setQueueDateFilter] = useState(() => createDefaultDateFilter('ALL'));
  const [selectedUltrasoundRequestId, setSelectedUltrasoundRequestId] = useState('');
  const [patientQuery, setPatientQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);

  const [selectedPatient, setSelectedPatient] = useState(null);
  const [patientVisits, setPatientVisits] = useState([]);
  const [selectedVisitId, setSelectedVisitId] = useState('');
  const [patientHistoryReports, setPatientHistoryReports] = useState([]);
  const [recentReports, setRecentReports] = useState([]);

  const [activeReport, setActiveReport] = useState(null);
  const [form, setForm] = useState(() => {
    const initial = { ...EMPTY_FORM, examinationDate: toLocalDatetimeInput() };
    return initial;
  });
  const savedSnapshotRef = useRef('');
  if (!savedSnapshotRef.current) {
    savedSnapshotRef.current = serializeDirtyForm(form);
  }

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Modals
  const [previewOpen, setPreviewOpen] = useState(false);
  const [usSectionPreviewOpen, setUsSectionPreviewOpen] = useState(false);
  const [amendOpen, setAmendOpen] = useState(false);
  const [amendReason, setAmendReason] = useState('');
  const [templateConfirm, setTemplateConfirm] = useState(null);
  const [unsavedBackOpen, setUnsavedBackOpen] = useState(false);
  const [restoredLocalDraft, setRestoredLocalDraft] = useState(false);
  const [dbAutosaveStatus, setDbAutosaveStatus] = useState('idle');
  const [dbAutosaveAt, setDbAutosaveAt] = useState(null);
  const [dbAutosaveError, setDbAutosaveError] = useState('');
  const dbAutosaveSeqRef = useRef(0);
  const dbAutosaveInFlightRef = useRef(false);
  const dbAutosavePendingRef = useRef(null);
  const dbAutosaveTimerRef = useRef(null);
  const lastSavedDbSerializedRef = useRef('');

  const updateUsAutosaveStatus = useCallback(
    (nextStatus, ts = null, errMsg = '') => {
      setDbAutosaveStatus(nextStatus);
      if (ts) setDbAutosaveAt(ts);
      setDbAutosaveError(errMsg || '');
      onAutosaveStatusChange?.(nextStatus, 'ultrasound', ts, errMsg);
    },
    [onAutosaveStatusChange]
  );

  const flushUltrasoundDraftToDb = useCallback(
    async ({ overrideVisitId = null, overridePatientId = null, overrideForm = null } = {}) => {
      if (dbAutosaveTimerRef.current) {
        window.clearTimeout(dbAutosaveTimerRef.current);
        dbAutosaveTimerRef.current = null;
      }
      const targetVisitId = overrideVisitId || dbAutosavePendingRef.current?.visitId || selectedVisitId;
      const targetPatientId = overridePatientId || dbAutosavePendingRef.current?.patientId || selectedPatient?._id;
      const draftForm = overrideForm || dbAutosavePendingRef.current?.form;
      if (!targetVisitId || !targetPatientId || !draftForm) return false;
      if (typeof opdService.saveWorkspaceDraft !== 'function') return false;
      if (dbAutosaveInFlightRef.current) return false;

      const seq = dbAutosavePendingRef.current?.seq || ++dbAutosaveSeqRef.current;
      const payloadData = {
        reportMode: draftForm.reportMode || REPORT_MODES.STANDARD,
        standardTemplateKey: draftForm.standardTemplateKey || '',
        standardTemplateCategory: draftForm.standardTemplateCategory || 'Ultrasound',
        clinicianReviewedTemplate: Boolean(draftForm.clinicianReviewedTemplate),
        templateId: draftForm.templateId || '',
        templateNameSnapshot: draftForm.templateNameSnapshot || '',
        templateVersionSnapshot: draftForm.templateVersionSnapshot || null,
        reportTitle: draftForm.reportTitle || '',
        examinationType: draftForm.examinationType || 'Abdominal Ultrasound',
        customExaminationType: draftForm.customExaminationType || '',
        examinationDate: draftForm.examinationDate || '',
        clinicalIndication: draftForm.clinicalIndication || '',
        technique: draftForm.technique || '',
        comparison: draftForm.comparison || '',
        structuredFindings: draftForm.structuredFindings || [],
        measurements: draftForm.measurements || [],
        findings: draftForm.findings || '',
        richReportHtml: draftForm.richReportHtml || '',
        impression: draftForm.impression || '',
        recommendations: draftForm.recommendations || '',
        ultrasoundRequestId: selectedUltrasoundRequestId || '',
        activeReportId: activeReport?._id || '',
      };

      dbAutosaveInFlightRef.current = true;
      updateUsAutosaveStatus('saving');
      try {
        const res = await opdService.saveWorkspaceDraft(targetVisitId, {
          patientId: targetPatientId,
          activeTab: 'ultrasound',
          section: 'ultrasound',
          data: payloadData,
          clientSeq: seq,
        });
        const savedAt = res?.draft?.lastSavedAt || res?.draft?.updatedAt || new Date().toISOString();
        lastSavedDbSerializedRef.current = `${targetVisitId}:${serializeDirtyForm(draftForm)}`;
        if (dbAutosavePendingRef.current?.seq === seq) {
          dbAutosavePendingRef.current = null;
        }
        updateUsAutosaveStatus('saved', savedAt, '');
        return true;
      } catch (err) {
        const msg = err?.response?.data?.message || err?.message || 'Failed to save ultrasound draft.';
        updateUsAutosaveStatus('error', null, msg);
        return false;
      } finally {
        dbAutosaveInFlightRef.current = false;
      }
    },
    [selectedVisitId, selectedPatient?._id, selectedUltrasoundRequestId, activeReport?._id, updateUsAutosaveStatus]
  );

  const isFinalized = activeReport?.reportStatus === 'FINALIZED';

  const commitBaselineSnapshot = useCallback((nextForm) => {
    savedSnapshotRef.current = serializeDirtyForm(nextForm);
  }, []);

  const isDirty = useMemo(() => {
    if (isFinalized) return false;
    return serializeDirtyForm(form) !== savedSnapshotRef.current;
  }, [form, isFinalized]);

  const reportMode = form.reportMode || REPORT_MODES.STANDARD;

  const resolvedExamType =
    reportMode === REPORT_MODES.STANDARD
      ? form.reportTitle?.trim() ||
        (form.examinationType === CUSTOM_EXAM_OPTION
          ? form.customExaminationType.trim()
          : form.examinationType) ||
        'Abdominal Ultrasound'
      : form.examinationType === CUSTOM_EXAM_OPTION
        ? form.customExaminationType.trim()
        : form.examinationType;

  const loadedStandardTemplate = useMemo(
    () =>
      standardTemplates.find(
        (t) => (t.key || t.id) === form.standardTemplateKey
      ) || findEtuUltrasoundTemplate(form.standardTemplateKey),
    [standardTemplates, form.standardTemplateKey]
  );

  const isStandardTemplateEdited = useMemo(() => {
    if (!loadedStandardTemplate) return false;
    return (
      String(form.findings || '').trim() !== String(loadedStandardTemplate.findings || '').trim() ||
      String(form.impression || '').trim() !== String(loadedStandardTemplate.impression || '').trim() ||
      String(form.clinicalIndication || '').trim() !== String(loadedStandardTemplate.clinicalInformation || '').trim()
    );
  }, [loadedStandardTemplate, form.findings, form.impression, form.clinicalIndication]);

  const findTemplateForExam = useCallback(
    (examTypeName, tplList = templates) => {
      if (!tplList || tplList.length === 0) return null;
      const target = String(examTypeName || '').trim().toLowerCase();
      if (!target) return tplList[0];
      return (
        tplList.find((t) => t.examinationType.trim().toLowerCase() === target && t.isDefaultForType) ||
        tplList.find((t) => t.examinationType.trim().toLowerCase() === target) ||
        tplList.find((t) => t.examinationType.toLowerCase().includes('custom')) ||
        tplList[0]
      );
    },
    [templates]
  );

  const populateFormFromReport = useCallback(
    (report, availableTypes) => {
      const types = availableTypes || examTypes;
      const inList = types.includes(report.examinationType);
      const structuredList = (report.structuredFindings || []).map((s) => ({
        key: s.key || '',
        title: s.title || '',
        value: s.value || '',
        placeholder: s.placeholder || 'Enter finding',
        required: Boolean(s.required),
        accentColor: s.accentColor || 'cyan',
      }));
      const compiledSummary = structuredList
        .filter((s) => s.value?.trim())
        .map((s) => `${s.title}: ${s.value.trim()}`)
        .join('\n')
        .trim();
      const rawFindings = String(report.findings || '').trim();
      const inferredMode =
        report.reportMode ||
        (report.richReportHtml && String(report.richReportHtml).trim()
          ? REPORT_MODES.WORD
          : structuredList.length > 0 || (report.measurements || []).length > 0
            ? REPORT_MODES.STRUCTURED
            : REPORT_MODES.STANDARD);
      const extraNotes =
        inferredMode === REPORT_MODES.STRUCTURED && structuredList.length > 0 && rawFindings === compiledSummary
          ? ''
          : report.findings || '';

      const nextForm = {
        ...EMPTY_FORM,
        reportMode: inferredMode,
        standardTemplateKey: report.standardTemplateKey || '',
        standardTemplateCategory: report.standardTemplateCategory || 'Ultrasound',
        clinicianReviewedTemplate: Boolean(report.clinicianReviewedTemplate),
        templateId: report.templateId || '',
        templateNameSnapshot: report.templateNameSnapshot || '',
        templateVersionSnapshot: report.templateVersionSnapshot || null,
        reportTitle: report.reportTitle || '',
        examinationType: inList ? report.examinationType : CUSTOM_EXAM_OPTION,
        customExaminationType: inList ? '' : report.examinationType || '',
        examinationDate: toLocalDatetimeInput(report.examinationDate || report.createdAt),
        clinicalIndication: report.clinicalIndication || '',
        technique: report.technique || '',
        comparison: report.comparison || '',
        structuredFindings: structuredList,
        measurements: (report.measurements || []).map((m) => ({
          key: m.key || '',
          label: m.label || '',
          value: m.value || '',
          unit: m.unit || '',
          referenceNote: m.referenceNote || '',
          required: Boolean(m.required),
        })),
        findings: extraNotes,
        richReportHtml: report.richReportHtml || '',
        impression: report.impression || '',
        recommendations: report.recommendations || '',
        attachments: report.attachments || [],
      };
      setActiveReport(report);
      setForm(nextForm);
      commitBaselineSnapshot(nextForm);
      if (report.templateId) {
        setSelectedTemplateId(String(report.templateId));
      }
    },
    [commitBaselineSnapshot, examTypes]
  );

  const loadPatientContext = useCallback(
    async (patientId, preferredVisitId = '', preferredReportId = '', availableTypes = null) => {
      if (!patientId) return;
      try {
        const [historyData, reports] = await Promise.all([
          opdService.getPatientClinicalHistory(patientId),
          opdService.listUltrasoundReports({ patientId, limit: 30 }),
        ]);

        setSelectedPatient(historyData?.patient || null);
        const visits = (historyData?.visitTimeline || []).map((t) => t.visit).filter(Boolean);
        setPatientVisits(visits);

        const chosenVisitId =
          preferredVisitId && visits.some((v) => String(v._id) === String(preferredVisitId))
            ? preferredVisitId
            : visits[0]?._id || '';
        setSelectedVisitId(chosenVisitId);

        setPatientHistoryReports(reports || []);

        if (preferredReportId) {
          const found = (reports || []).find((r) => String(r._id) === String(preferredReportId));
          if (found) {
            populateFormFromReport(found, availableTypes);
            setRestoredLocalDraft(false);
            return;
          }
          const fetched = await opdService.getUltrasoundReportById(preferredReportId).catch(() => null);
          if (fetched) {
            populateFormFromReport(fetched, availableTypes);
            setRestoredLocalDraft(false);
            return;
          }
        }

        // Restore unsaved database draft first (fallback to sessionStorage backup) for this patient + visit
        const dbWsDraft =
          chosenVisitId && typeof opdService.getWorkspaceDraft === 'function'
            ? await opdService.getWorkspaceDraft(chosenVisitId).catch(() => null)
            : null;
        const localDraft = dbWsDraft?.ultrasound || readLocalDraft(patientId, chosenVisitId);
        if (localDraft) {
          setActiveReport(null);
          const restoredForm = {
            ...EMPTY_FORM,
            ...localDraft,
            examinationDate: localDraft.examinationDate || toLocalDatetimeInput(),
          };
          setForm(restoredForm);
          lastSavedDbSerializedRef.current = `${chosenVisitId}:${serializeDirtyForm(restoredForm)}`;
          if (localDraft.ultrasoundRequestId) {
            setSelectedUltrasoundRequestId(localDraft.ultrasoundRequestId);
          }
          setRestoredLocalDraft(true);
          if (dbWsDraft?.sectionUpdatedAt?.ultrasound) {
            updateUsAutosaveStatus('saved', dbWsDraft.sectionUpdatedAt.ultrasound, '');
          }
        } else {
          setRestoredLocalDraft(false);
        }
      } catch (err) {
        setFeedback({
          type: 'danger',
          message: err.response?.data?.message || 'Failed to load patient ultrasound records.',
        });
      }
    },
    [populateFormFromReport]
  );

  const loadInitial = useCallback(async () => {
    setLoading(true);
    try {
      const [meta, tplList, queue, recent, usReqList] = await Promise.all([
        opdService.getUltrasoundMeta().catch(() => ({ types: DEFAULT_EXAM_TYPES, clinicInfo: null })),
        opdService.listUltrasoundTemplates().catch(() => []),
        embedded ? Promise.resolve([]) : opdService.getQueue().catch(() => []),
        embedded
          ? Promise.resolve([])
          : opdService.listUltrasoundReports({ limit: 15 }).catch(() => []),
        typeof opdService.listUltrasoundRequests === 'function'
          ? opdService
              .listUltrasoundRequests(
                embedded && embeddedVisit?._id
                  ? { visitId: embeddedVisit._id, limit: 25 }
                  : { limit: 25 }
              )
              .catch(() => [])
          : Promise.resolve([]),
      ]);

      const finalTypes = meta?.types?.length ? meta.types : examTypes;
      if (meta?.types?.length) {
        setExamTypes(meta.types);
      }
      if (Array.isArray(meta?.services)) {
        setUsServices(meta.services);
      }
      if (meta?.currency) {
        setUsCurrency(meta.currency);
      }
      if (Array.isArray(meta?.standardTemplates) && meta.standardTemplates.length > 0) {
        setStandardTemplates(meta.standardTemplates);
      }
      if (meta?.clinicInfo) {
        setClinicInfo(meta.clinicInfo);
      }
      setTemplates(tplList || []);
      const defaultMatch = findTemplateForExam(finalTypes[0] || 'Abdominal Ultrasound', tplList || []);
      if (defaultMatch) {
        setSelectedTemplateId(defaultMatch._id);
      }

      setQueueVisits(queue || []);
      setRecentReports(recent || []);
      const usQueue = Array.isArray(usReqList) ? usReqList : [];
      setUltrasoundRequestsQueue(usQueue);

      if (embedded && embeddedPatient?._id && embeddedVisit?._id) {
        setSelectedPatient(embeddedPatient);
        setPatientVisits([embeddedVisit]);
        setSelectedVisitId(embeddedVisit._id);
        if (embeddedUsRequestId) {
          setSelectedUltrasoundRequestId(embeddedUsRequestId);
        }
        const reports = await opdService
          .listUltrasoundReports({ patientId: embeddedPatient._id, limit: 30 })
          .catch(() => []);
        setPatientHistoryReports(reports || []);

        if (embeddedReportId) {
          const found = (reports || []).find((r) => String(r._id) === String(embeddedReportId));
          if (found) {
            populateFormFromReport(found, finalTypes);
            setRestoredLocalDraft(false);
          } else {
            const fetched = await opdService.getUltrasoundReportById(embeddedReportId).catch(() => null);
            if (fetched) {
              populateFormFromReport(fetched, finalTypes);
              setRestoredLocalDraft(false);
            }
          }
        } else {
          const dbWsDraft =
            embeddedVisit._id && typeof opdService.getWorkspaceDraft === 'function'
              ? await opdService.getWorkspaceDraft(embeddedVisit._id).catch(() => null)
              : null;
          const localDraft = dbWsDraft?.ultrasound || readLocalDraft(embeddedPatient._id, embeddedVisit._id);
          if (localDraft) {
            setActiveReport(null);
            const restoredForm = {
              ...EMPTY_FORM,
              ...localDraft,
              examinationDate: localDraft.examinationDate || toLocalDatetimeInput(),
            };
            setForm(restoredForm);
            lastSavedDbSerializedRef.current = `${embeddedVisit._id}:${serializeDirtyForm(restoredForm)}`;
            if (localDraft.ultrasoundRequestId) {
              setSelectedUltrasoundRequestId(localDraft.ultrasoundRequestId);
            }
            setRestoredLocalDraft(true);
            if (dbWsDraft?.sectionUpdatedAt?.ultrasound) {
              updateUsAutosaveStatus('saved', dbWsDraft.sectionUpdatedAt.ultrasound, '');
            }
          } else if (embeddedUsRequestId) {
            const matchedReq = usQueue.find((r) => String(r._id) === String(embeddedUsRequestId));
            if (matchedReq) {
              const matchedEtu = matchEtuUltrasoundTemplateByExamType(
                matchedReq.examinationType,
                embeddedPatient?.sex || ''
              );
              setForm((prev) => ({
                ...prev,
                ...(prev.reportMode === REPORT_MODES.STANDARD && matchedEtu
                  ? {
                      standardTemplateKey: matchedEtu.key || matchedEtu.id,
                      standardTemplateCategory: matchedEtu.subCategory || 'Ultrasound',
                      templateNameSnapshot: matchedEtu.name,
                      reportTitle: matchedEtu.examination || matchedReq.examinationType,
                      technique: matchedEtu.technique || '',
                      comparison: matchedEtu.comparison || 'None available.',
                      findings: matchedEtu.findings || '',
                      impression: matchedEtu.impression || '',
                      recommendations: matchedEtu.recommendation || '',
                      clinicianReviewedTemplate: false,
                    }
                  : {}),
                examinationType: finalTypes.includes(matchedReq.examinationType)
                  ? matchedReq.examinationType
                  : prev.examinationType,
                clinicalIndication: matchedReq.clinicalIndication || matchedEtu?.clinicalInformation || prev.clinicalIndication,
              }));
            }
          }
        }
        return;
      }

      const qPatientId = searchParams.get('patientId');
      const qVisitId = searchParams.get('visitId');
      const qReportId = searchParams.get('reportId');
      const qUsRequestId = searchParams.get('ultrasoundRequestId');

      if (qUsRequestId) {
        setSelectedUltrasoundRequestId(qUsRequestId);
        const matchedReq = usQueue.find((r) => String(r._id) === String(qUsRequestId));
        if (matchedReq && !qReportId) {
          setForm((prev) => ({
            ...prev,
            examinationType: finalTypes.includes(matchedReq.examinationType)
              ? matchedReq.examinationType
              : prev.examinationType,
            clinicalIndication: matchedReq.clinicalIndication || prev.clinicalIndication,
          }));
        }
      }

      if (qPatientId) {
        await loadPatientContext(qPatientId, qVisitId || '', qReportId || '', finalTypes);
      } else if (qReportId) {
        const rep = await opdService.getUltrasoundReportById(qReportId).catch(() => null);
        if (rep?.patientId?._id) {
          await loadPatientContext(rep.patientId._id, rep.visitId?._id || '', rep._id, finalTypes);
        }
      } else if (queue?.length > 0) {
        const firstActive = queue.find((v) => v.status === 'IN_CONSULTATION') || queue[0];
        const pid = firstActive?.patientId?._id || firstActive?.patientId;
        if (pid) {
          await loadPatientContext(pid, firstActive._id, '', finalTypes);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [embedded, embeddedPatient, embeddedReportId, embeddedUsRequestId, embeddedVisit, findTemplateForExam, loadPatientContext, populateFormFromReport, searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    loadInitial();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync embedded visit/request/report changes cleanly without reloading the entire consultation
  const embeddedVisitIdRef = useRef(embeddedVisit?._id || '');
  useEffect(() => {
    if (!embedded || !embeddedPatient?._id || !embeddedVisit?._id) return;
    const visitChanged = String(embeddedVisitIdRef.current) !== String(embeddedVisit._id);
    if (visitChanged) {
      embeddedVisitIdRef.current = embeddedVisit._id;
      setSelectedPatient(embeddedPatient);
      setPatientVisits([embeddedVisit]);
      setSelectedVisitId(embeddedVisit._id);
      const localDraft = readLocalDraft(embeddedPatient._id, embeddedVisit._id);
      if (localDraft) {
        setActiveReport(null);
        setForm({
          ...EMPTY_FORM,
          ...localDraft,
          examinationDate: localDraft.examinationDate || toLocalDatetimeInput(),
        });
        setRestoredLocalDraft(true);
      } else {
        const fresh = {
          ...EMPTY_FORM,
          examinationDate: toLocalDatetimeInput(),
        };
        setActiveReport(null);
        setForm(fresh);
        commitBaselineSnapshot(fresh);
        setRestoredLocalDraft(false);
      }
      opdService
        .listUltrasoundReports({ patientId: embeddedPatient._id, limit: 30 })
        .then((reps) => setPatientHistoryReports(reps || []))
        .catch(() => {});
    }
  }, [embedded, embeddedPatient, embeddedVisit, commitBaselineSnapshot]);

  // Handle explicit request/report selection from Consultation Investigation tab
  useEffect(() => {
    if (!embedded) return;
    if (embeddedUsRequestId) {
      setSelectedUltrasoundRequestId(embeddedUsRequestId);
    }
    if (embeddedReportId && String(activeReport?._id || '') !== String(embeddedReportId)) {
      const localMatch = (patientHistoryReports || []).find(
        (r) => String(r._id) === String(embeddedReportId)
      );
      if (localMatch) {
        populateFormFromReport(localMatch, examTypes);
        setRestoredLocalDraft(false);
      } else {
        opdService
          .getUltrasoundReportById(embeddedReportId)
          .then((rep) => {
            if (rep) {
              populateFormFromReport(rep, examTypes);
              setRestoredLocalDraft(false);
            }
          })
          .catch(() => {});
      }
    }
  }, [embedded, embeddedUsRequestId, embeddedReportId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-persist unsaved draft edits to sessionStorage AND debounced MongoDB workspace draft
  useEffect(() => {
    if (isFinalized || !selectedPatient?._id || !selectedVisitId) return undefined;
    if (!isDirty) return undefined;
    const serialized = `${selectedVisitId}:${serializeDirtyForm(form)}`;
    if (serialized === lastSavedDbSerializedRef.current) return undefined;

    // Instant local recovery backup
    const localTimer = window.setTimeout(() => {
      writeLocalDraft(selectedPatient._id, selectedVisitId, form);
    }, 200);

    // Debounced database autosave (900ms)
    const seq = ++dbAutosaveSeqRef.current;
    dbAutosavePendingRef.current = {
      seq,
      visitId: selectedVisitId,
      patientId: selectedPatient._id,
      form,
    };
    updateUsAutosaveStatus('editing');

    if (dbAutosaveTimerRef.current) {
      window.clearTimeout(dbAutosaveTimerRef.current);
    }
    dbAutosaveTimerRef.current = window.setTimeout(() => {
      dbAutosaveTimerRef.current = null;
      flushUltrasoundDraftToDb();
    }, 900);

    return () => {
      window.clearTimeout(localTimer);
      if (dbAutosaveTimerRef.current) {
        window.clearTimeout(dbAutosaveTimerRef.current);
        dbAutosaveTimerRef.current = null;
      }
    };
  }, [form, isDirty, isFinalized, selectedPatient, selectedVisitId, flushUltrasoundDraftToDb, updateUsAutosaveStatus]);

  // Flush any pending ultrasound draft when unmounting or hiding the tab
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && dbAutosavePendingRef.current) {
        flushUltrasoundDraftToDb();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (dbAutosavePendingRef.current) {
        flushUltrasoundDraftToDb();
      }
    };
  }, [flushUltrasoundDraftToDb]);

  const refreshUltrasoundQueue = useCallback(
    async (filterOverride = null) => {
      if (typeof opdService.listUltrasoundRequests !== 'function') return;
      const activeFilter = filterOverride || queueDateFilter;
      try {
        const list = await opdService.listUltrasoundRequests({
          limit: 40,
          ...buildDateFilterQueryParams(activeFilter),
        });
        setUltrasoundRequestsQueue(Array.isArray(list) ? list : []);
      } catch {
        // ignore transient refresh error
      }
    },
    [queueDateFilter]
  );

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket || typeof opdService.listUltrasoundRequests !== 'function') return undefined;
    const refreshQueue = () => refreshUltrasoundQueue();
    const handlePaidEvent = (payload) => {
      refreshUltrasoundQueue();
      if (!payload) return;
      const matchesVisit =
        !selectedVisitId ||
        String(payload.visitId || '') === String(selectedVisitId) ||
        String(payload.patientId || '') === String(selectedPatient?._id || '');
      if (matchesVisit) {
        setPaidApprovalModal({
          ultrasoundRequestId: payload.ultrasoundRequestId || '',
          requestNumber: payload.requestNumber || '',
          patientName: payload.patientName || selectedPatient?.fullName || 'Patient',
          patientCode: payload.patientCode || selectedPatient?.patientCode || '',
          examinationType: payload.examinationType || 'Ultrasound Examination',
          amountPaid: Number(payload.amountPaid ?? payload.feeAmount ?? 0),
          paidAt: payload.paidAt || new Date().toISOString(),
          transactionRef: payload.transactionRef || payload.paymentNumber || payload.invoiceNumber || '—',
          operatorName: payload.operatorName || 'Reception Cashier',
        });
      }
    };
    const handleSettingsUpdated = () => {
      if (typeof opdService.getUltrasoundMeta !== 'function') return;
      opdService
        .getUltrasoundMeta()
        .then((meta) => {
          if (meta?.types?.length) setExamTypes(meta.types);
          if (Array.isArray(meta?.services)) {
            setUsServices(meta.services);
            setSelectedPayExamType((prev) =>
              meta.services.some((s) => s.examinationType === prev) ? prev : ''
            );
          }
          if (meta?.currency) setUsCurrency(meta.currency);
        })
        .catch(() => {});
    };
    socket.on('ultrasound:paid', handlePaidEvent);
    socket.on('ultrasound:requested', refreshQueue);
    socket.on('payment:confirmed', refreshQueue);
    socket.on('ultrasound:updated', refreshQueue);
    socket.on('settings:updated', handleSettingsUpdated);
    return () => {
      socket.off('ultrasound:paid', handlePaidEvent);
      socket.off('ultrasound:requested', refreshQueue);
      socket.off('payment:confirmed', refreshQueue);
      socket.off('ultrasound:updated', refreshQueue);
      socket.off('settings:updated', handleSettingsUpdated);
    };
  }, [socketCtx?.socket, refreshUltrasoundQueue, selectedVisitId, selectedPatient?._id, selectedPatient?.fullName, selectedPatient?.patientCode]);

  const activeUsRequest = useMemo(() => {
    if (selectedUltrasoundRequestId) {
      return ultrasoundRequestsQueue.find((r) => String(r._id) === String(selectedUltrasoundRequestId)) || null;
    }
    if (selectedVisitId) {
      return (
        ultrasoundRequestsQueue.find(
          (r) =>
            String(r.visitId?._id || r.visitId) === String(selectedVisitId) &&
            r.status !== 'CANCELLED' &&
            !['REPORT_FINALIZED', 'COMPLETED'].includes(r.status)
        ) || null
      );
    }
    return null;
  }, [selectedUltrasoundRequestId, selectedVisitId, ultrasoundRequestsQueue]);

  const hasConfirmedPaidRequest = Boolean(
    activeUsRequest &&
      activeUsRequest.paymentStatus === 'PAID' &&
      activeUsRequest.status !== 'CANCELLED'
  );

  // Block examination & report saving whenever payment is unpaid, pending, reversed, or not yet requested
  const isPaymentLocked = Boolean(
    selectedPatient &&
      selectedVisitId &&
      !isFinalized &&
      (activeUsRequest
        ? activeUsRequest.paymentStatus !== 'PAID' || activeUsRequest.status === 'CANCELLED'
        : true)
  );

  const selectedPayService = useMemo(() => {
    const needle = String(selectedPayExamType || '').trim().toLowerCase();
    if (!needle) return null;
    return (
      (usServices || []).find(
        (s) => String(s.examinationType || '').trim().toLowerCase() === needle
      ) || null
    );
  }, [selectedPayExamType, usServices]);

  const handleQuickSendUsPayment = async () => {
    if (!selectedVisitId || saving || typeof opdService.createUltrasoundRequest !== 'function') return;
    if (!selectedPayService) {
      setFeedback({
        type: 'warning',
        message: 'Please select an ultrasound examination type from the dropdown before sending the patient for payment.',
      });
      return;
    }
    const examTypeValue = selectedPayService.examinationType;
    const authoritativePatientId = String(selectedPatient?._id || embeddedPatient?._id || '');
    const attemptSig = `${selectedVisitId}|${examTypeValue.trim().toLowerCase()}`;
    if (pendingUsPayKeyRef.current.signature !== attemptSig || !pendingUsPayKeyRef.current.key) {
      const freshKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `usreq-${crypto.randomUUID()}`
          : `usreq-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      pendingUsPayKeyRef.current = { signature: attemptSig, key: freshKey };
    }
    const idempotencyKey = pendingUsPayKeyRef.current.key;

    setSaving(true);
    setFeedback(null);
    try {
      // Price is NEVER sent from the client; backend resolves configured price from Admin settings.
      const res = await opdService.createUltrasoundRequest({
        ...(authoritativePatientId ? { patientId: authoritativePatientId } : {}),
        visitId: selectedVisitId,
        examinationType: examTypeValue,
        clinicalIndication: (form.clinicalIndication || '').trim(),
        priority: usRequestPriority || 'ROUTINE',
        ...(usRecipient.mode ? { recipientMode: usRecipient.mode } : {}),
        ...(usRecipient.userId ? { recipientUserId: usRecipient.userId } : {}),
        idempotencyKey,
      });
      pendingUsPayKeyRef.current = { signature: '', key: '' };
      setSelectedUltrasoundRequestId(res.ultrasoundRequest?._id || '');
      const chargedAmount = Number(
        res.ultrasoundRequest?.feeAmount ??
          res.invoice?.totalAmount ??
          selectedPayService.price ??
          0
      );
      const updatedQueue = await opdService.listUltrasoundRequests({ limit: 25 }).catch(() => []);
      setUltrasoundRequestsQueue(Array.isArray(updatedQueue) ? updatedQueue : []);
      if (res.reusedExisting || res.idempotentReplay) {
        setFeedback({
          type: 'info',
          message: `Existing active request ${res.ultrasoundRequest?.requestNumber || ''} (${res.ultrasoundRequest?.status || 'AWAITING_PAYMENT'}) is already sent to Reception Cashier.`,
        });
      } else {
        setFeedback({
          type: 'success',
          message: `Ultrasound request ${res.ultrasoundRequest?.requestNumber || ''} (${chargedAmount.toFixed(2)} ${usCurrency}) sent to Reception Cashier.`,
        });
        showTransferSuccess({
          title: 'PATIENT SENT TO RECEPTION FOR ULTRASOUND PAYMENT SUCCESSFULLY!',
          description: `${chargedAmount.toFixed(2)} ${usCurrency} ultrasound invoice (${examTypeValue}) transferred to Reception Cashier. Examination unlocks after payment.`,
          meta: [
            ...(res.ultrasoundRequest?.requestNumber
              ? [{ label: 'Request', value: res.ultrasoundRequest.requestNumber }]
              : []),
            { label: 'Examination', value: examTypeValue },
            { label: 'Fee', value: `${chargedAmount.toFixed(2)} ${usCurrency}` },
          ],
          dedupeKey: `opd-us-quick:${res.ultrasoundRequest?._id || selectedVisitId}`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to send patient for ultrasound payment.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Option A: Apply an ETU Standard Ultrasound Template cleanly
  const applyStandardTemplateToEditor = useCallback(
    (tpl, { startNewReport = false } = {}) => {
      if (!tpl) return;
      const examName = tpl.name || tpl.examination || 'Abdominal Ultrasound';
      const examInList = examTypes.includes(examName);
      const nextForm = {
        ...(startNewReport ? EMPTY_FORM : form),
        reportMode: REPORT_MODES.STANDARD,
        standardTemplateKey: tpl.key || tpl.id || '',
        standardTemplateCategory: tpl.subCategory || tpl.category || 'Ultrasound',
        templateNameSnapshot: tpl.name || tpl.examination || '',
        clinicianReviewedTemplate: false,
        reportTitle: tpl.examination || tpl.name || '',
        examinationType: examInList ? examName : CUSTOM_EXAM_OPTION,
        customExaminationType: examInList ? '' : examName,
        examinationDate: startNewReport
          ? toLocalDatetimeInput()
          : form.examinationDate || toLocalDatetimeInput(),
        clinicalIndication: tpl.clinicalInformation || '',
        technique: tpl.technique || '',
        comparison: tpl.comparison || 'None available.',
        findings: tpl.findings || '',
        impression: tpl.impression || '',
        recommendations: tpl.recommendation || '',
        attachments: startNewReport ? [] : form.attachments || [],
      };
      if (startNewReport) {
        setActiveReport(null);
      }
      setForm(nextForm);
      if (startNewReport) {
        commitBaselineSnapshot(nextForm);
      }
      setStandardTemplateConfirm(null);
      setFeedback({
        type: 'info',
        message: `Loaded standard ETU template "${tpl.name}". Review and edit all pre-populated findings for this patient before finalizing.`,
      });
    },
    [commitBaselineSnapshot, examTypes, form]
  );

  const handleSelectStandardTemplate = (templateKey) => {
    if (!templateKey) {
      setForm((prev) => ({ ...prev, standardTemplateKey: '' }));
      return;
    }
    const tpl =
      standardTemplates.find((t) => (t.key || t.id) === templateKey) ||
      findEtuUltrasoundTemplate(templateKey);
    if (!tpl) return;

    const alreadyHasSavedOrEdited =
      Boolean(activeReport?._id) ||
      isStandardTemplateEdited ||
      (!form.standardTemplateKey && hasFormClinicalContent(form));

    if (alreadyHasSavedOrEdited) {
      setStandardTemplateConfirm(tpl);
      return;
    }

    applyStandardTemplateToEditor(tpl, { startNewReport: !activeReport?._id });
  };

  const handleRequestModeSwitch = (nextMode) => {
    if (nextMode === reportMode) return;
    if (isDirty) {
      setModeSwitchConfirm(nextMode);
      return;
    }
    setForm((prev) => ({ ...prev, reportMode: nextMode }));
  };

  const handleConfirmModeSwitch = async (saveFirst = false) => {
    const targetMode = modeSwitchConfirm;
    if (!targetMode) return;
    if (saveFirst) {
      const savedOk = await handleSaveReport('DRAFT');
      if (!savedOk) return;
    }
    setForm((prev) => ({ ...prev, reportMode: targetMode }));
    setModeSwitchConfirm(null);
  };

  const handleImportFieldsToWordEditor = () => {
    const generated = convertReportFieldsToWordHtml({
      reportTitle: form.reportTitle,
      examinationType: resolvedExamType,
      clinicalIndication: form.clinicalIndication,
      technique: form.technique,
      comparison: form.comparison,
      findings: form.findings,
      structuredFindings: form.structuredFindings,
      measurements: form.measurements,
      impression: form.impression,
      recommendations: form.recommendations,
    });
    setForm((prev) => ({
      ...prev,
      richReportHtml: generated,
    }));
    setFeedback({
      type: 'info',
      message: 'Populated Word-style editor from the current report fields. You can now edit and format freely.',
    });
  };

  // Auto-sync template selector when exam type changes (never overwrites editor fields until doctor clicks Load Report Template)
  const handleExamTypeChange = (nextType) => {
    setForm((p) => ({ ...p, examinationType: nextType }));
    const lookupType = nextType === CUSTOM_EXAM_OPTION ? 'Other / Custom Examination' : nextType;
    const matched = findTemplateForExam(lookupType);
    if (matched) {
      setSelectedTemplateId(matched._id);
    }
  };

  const applyTemplateToEditor = useCallback(
    (tpl, { startNewReport = false } = {}) => {
      if (!tpl) return;
      const examInList = examTypes.includes(tpl.examinationType);
      const nextForm = {
        ...EMPTY_FORM,
        reportMode: REPORT_MODES.STRUCTURED,
        templateId: tpl._id,
        templateNameSnapshot: tpl.name,
        templateVersionSnapshot: tpl.version || 1,
        reportTitle: tpl.reportTitle || '',
        examinationType: examInList ? tpl.examinationType : CUSTOM_EXAM_OPTION,
        customExaminationType: examInList ? '' : tpl.examinationType,
        examinationDate: toLocalDatetimeInput(),
        clinicalIndication: startNewReport ? '' : form.clinicalIndication || '',
        technique: '',
        structuredFindings: (tpl.sections || []).map((sec) => ({
          key: sec.key,
          title: sec.title,
          value: '',
          placeholder: sec.placeholder || 'Enter finding',
          required: Boolean(sec.required),
          accentColor: sec.accentColor || 'cyan',
        })),
        measurements: (tpl.measurements || []).map((m) => ({
          key: m.key,
          label: m.label,
          value: '',
          unit: m.unit || '',
          referenceNote: m.referenceNote || '',
          required: Boolean(m.required),
        })),
        findings: '',
        impression: '',
        recommendations: '',
        attachments: startNewReport ? [] : form.attachments || [],
        indicationPlaceholder: tpl.indicationPlaceholder || EMPTY_FORM.indicationPlaceholder,
        techniquePlaceholder: tpl.techniquePlaceholder || EMPTY_FORM.techniquePlaceholder,
        impressionPlaceholder: tpl.impressionPlaceholder || EMPTY_FORM.impressionPlaceholder,
        recommendationsPlaceholder: tpl.recommendationsPlaceholder || EMPTY_FORM.recommendationsPlaceholder,
      };

      if (startNewReport) {
        setActiveReport(null);
      }
      setForm(nextForm);
      if (startNewReport) {
        commitBaselineSnapshot(nextForm);
      }
      setTemplateConfirm(null);
      setFeedback({
        type: 'info',
        message: `Loaded template "${tpl.name}". Enter actual patient findings and verify measurements before saving.`,
      });
    },
    [commitBaselineSnapshot, examTypes, form.attachments, form.clinicalIndication]
  );

  const handleLoadTemplateClick = () => {
    const tpl =
      templates.find((t) => String(t._id) === String(selectedTemplateId)) ||
      findTemplateForExam(
        form.examinationType === CUSTOM_EXAM_OPTION ? 'Other / Custom Examination' : form.examinationType
      );
    if (!tpl) {
      setFeedback({ type: 'warning', message: 'No ultrasound template is currently available for this type.' });
      return;
    }

    if (activeReport?._id || hasFormClinicalContent(form)) {
      setTemplateConfirm(tpl);
      return;
    }

    applyTemplateToEditor(tpl, { startNewReport: true });
  };

  const resetToNewReport = () => {
    if (selectedPatient?._id && selectedVisitId) {
      clearLocalDraft(selectedPatient._id, selectedVisitId);
    }
    setRestoredLocalDraft(false);
    const fresh = {
      ...EMPTY_FORM,
      reportMode: form.reportMode || REPORT_MODES.STANDARD,
      examinationType: examTypes[0] || 'Abdominal Ultrasound',
      examinationDate: toLocalDatetimeInput(),
    };
    setActiveReport(null);
    setForm(fresh);
    commitBaselineSnapshot(fresh);
    const matched = findTemplateForExam(fresh.examinationType);
    if (matched) setSelectedTemplateId(matched._id);
  };

  const handlePatientSearch = async (e) => {
    if (e) e.preventDefault();
    const term = patientQuery.trim();
    if (!term) {
      setSearchResults([]);
      return;
    }
    try {
      const res = await receptionService.searchPatients({ q: term, limit: 10 });
      setSearchResults(res.patients || []);
    } catch {
      setSearchResults([]);
    }
  };

  const handleImageAttachment = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      setFeedback({ type: 'warning', message: 'Upload PNG, JPG, or WEBP ultrasound images only.' });
      return;
    }
    if (file.size > 1500000) {
      setFeedback({ type: 'warning', message: 'Image must be smaller than 1.5 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({
        ...prev,
        attachments: [
          ...(prev.attachments || []).slice(0, 3),
          { name: file.name, url: String(reader.result || ''), mimeType: file.type },
        ],
      }));
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveReport = async (targetStatus) => {
    if (!selectedPatient?._id || !selectedVisitId) {
      setFeedback({
        type: 'danger',
        message: 'Select a patient and an active or historical visit before saving the ultrasound report.',
      });
      return false;
    }
    if (!resolvedExamType || resolvedExamType.length < 2) {
      setFeedback({ type: 'danger', message: 'Specify an ultrasound examination type.' });
      return false;
    }

    if (targetStatus === 'FINALIZED') {
      if (reportMode === REPORT_MODES.WORD) {
        const plainRich = extractPlainTextFromHtml(form.richReportHtml || '');
        if (plainRich.length < 5 && !form.findings?.trim() && !form.impression?.trim()) {
          setFeedback({
            type: 'danger',
            message: 'Enter or paste ultrasound report content in the Word-Style Editor before finalizing.',
          });
          return false;
        }
      } else if (reportMode === REPORT_MODES.STANDARD) {
        if (!form.findings?.trim() || !form.impression?.trim()) {
          setFeedback({
            type: 'danger',
            message: 'Document anatomical findings and impression/conclusion before finalizing.',
          });
          return false;
        }
        if (
          loadedStandardTemplate &&
          !isStandardTemplateEdited &&
          !form.clinicianReviewedTemplate
        ) {
          setFeedback({
            type: 'warning',
            message:
              'Clinical Safety Check: Please edit the pre-populated template findings or check "I have reviewed & verified all findings for this patient" before finalizing.',
          });
          return false;
        }
      } else {
        const sections = form.structuredFindings || [];
        const meas = form.measurements || [];
        const missingSections = sections.filter((s) => s.required && !s.value?.trim());
        const missingMeas = meas.filter((m) => m.required && !m.value?.trim());
        const placeholderViolations = [
          ...sections.filter((s) => isUntouchedPlaceholder(s.value)).map((s) => s.title),
          ...meas.filter((m) => isUntouchedPlaceholder(m.value)).map((m) => m.label),
        ];
        if (isUntouchedPlaceholder(form.impression)) placeholderViolations.push('Impression / Conclusion');

        if (placeholderViolations.length > 0) {
          setFeedback({
            type: 'danger',
            message: `Replace template placeholder text before finalizing: ${placeholderViolations.join(', ')}.`,
          });
          return false;
        }
        if (missingSections.length > 0) {
          setFeedback({
            type: 'danger',
            message: `Complete required finding section(s) before finalizing: ${missingSections.map((s) => s.title).join(', ')}.`,
          });
          return false;
        }
        if (missingMeas.length > 0) {
          setFeedback({
            type: 'danger',
            message: `Enter required measurement(s) before finalizing: ${missingMeas.map((m) => m.label).join(', ')}.`,
          });
          return false;
        }

        const hasStructuredValue = sections.some((s) => s.value?.trim());
        if ((!form.findings.trim() && !hasStructuredValue) || !form.impression.trim()) {
          setFeedback({
            type: 'danger',
            message: 'Document sonographic findings and impression/conclusion before finalizing.',
          });
          return false;
        }
      }
    }

    setSaving(true);
    setFeedback(null);
    try {
      const sanitizedWordHtml =
        reportMode === REPORT_MODES.WORD
          ? sanitizeReportHtml(form.richReportHtml || '')
          : sanitizeReportHtml(form.richReportHtml || '');
      const payload = {
        ultrasoundRequestId: selectedUltrasoundRequestId || activeReport?.ultrasoundRequestId || null,
        reportMode,
        standardTemplateKey: form.standardTemplateKey || '',
        standardTemplateCategory: form.standardTemplateCategory || 'Ultrasound',
        clinicianReviewedTemplate: Boolean(form.clinicianReviewedTemplate || isStandardTemplateEdited),
        templateId: form.templateId || null,
        templateNameSnapshot: form.templateNameSnapshot || '',
        templateVersionSnapshot: form.templateVersionSnapshot || null,
        reportTitle: form.reportTitle || `${resolvedExamType.toUpperCase()} REPORT`,
        examinationType: resolvedExamType,
        examinationDate: form.examinationDate
          ? new Date(form.examinationDate).toISOString()
          : new Date().toISOString(),
        clinicalIndication: form.clinicalIndication,
        technique: form.technique,
        comparison: form.comparison || '',
        structuredFindings: (form.structuredFindings || []).map((s) => ({
          key: s.key || '',
          title: s.title,
          value: s.value || '',
          placeholder: s.placeholder || '',
          required: Boolean(s.required),
          accentColor: s.accentColor || 'cyan',
        })),
        measurements: (form.measurements || []).map((m) => ({
          key: m.key || '',
          label: m.label,
          value: m.value || '',
          unit: m.unit || '',
          referenceNote: m.referenceNote || '',
          required: Boolean(m.required),
        })),
        findings:
          reportMode === REPORT_MODES.WORD
            ? extractPlainTextFromHtml(sanitizedWordHtml) || form.findings?.trim() || ''
            : form.findings,
        richReportHtml: sanitizedWordHtml,
        impression: form.impression,
        recommendations: form.recommendations,
        attachments: form.attachments || [],
        reportStatus: targetStatus,
      };

      let saved;
      if (activeReport?._id) {
        saved = await opdService.updateUltrasoundReport(activeReport._id, payload);
      } else {
        saved = await opdService.createUltrasoundReport({
          ...payload,
          patientId: selectedPatient._id,
          visitId: selectedVisitId,
        });
      }

      populateFormFromReport(saved, examTypes);
      clearLocalDraft(selectedPatient._id, selectedVisitId);
      dbAutosavePendingRef.current = null;
      if (dbAutosaveTimerRef.current) {
        window.clearTimeout(dbAutosaveTimerRef.current);
        dbAutosaveTimerRef.current = null;
      }
      if (typeof opdService.clearWorkspaceDraftSection === 'function') {
        opdService.clearWorkspaceDraftSection(selectedVisitId, 'ultrasound').catch(() => {});
      }
      updateUsAutosaveStatus('saved', new Date().toISOString(), '');
      setRestoredLocalDraft(false);
      setPreviewOpen(false);
      if (!embedded) {
        setSearchParams(
          {
            patientId: selectedPatient._id,
            visitId: selectedVisitId,
            reportId: saved._id,
            ...(selectedUltrasoundRequestId ? { ultrasoundRequestId: selectedUltrasoundRequestId } : {}),
          },
          { replace: true, state: location.state }
        );
      }
      if (typeof onReportSaved === 'function') {
        onReportSaved(saved);
      }

      const [updatedPatientReps, updatedRecent, updatedUsQueue] = await Promise.all([
        opdService.listUltrasoundReports({ patientId: selectedPatient._id, limit: 30 }),
        opdService.listUltrasoundReports({ limit: 15 }),
        typeof opdService.listUltrasoundRequests === 'function'
          ? opdService.listUltrasoundRequests({ limit: 25 }).catch(() => [])
          : Promise.resolve([]),
      ]);
      setPatientHistoryReports(updatedPatientReps);
      setRecentReports(updatedRecent);
      setUltrasoundRequestsQueue(Array.isArray(updatedUsQueue) ? updatedUsQueue : []);

      setFeedback({
        type: 'success',
        message:
          targetStatus === 'FINALIZED'
            ? `Ultrasound report ${saved.reportNumber} finalized and added to patient history.`
            : `Ultrasound draft ${saved.reportNumber} saved cleanly.`,
      });
      if (targetStatus === 'FINALIZED') {
        showTransferSuccess({
          title: 'ULTRASOUND REPORT FINALIZED SUCCESSFULLY!',
          description: `Finalized report ${saved.reportNumber} delivered to patient clinical history.`,
          meta: [
            ...(saved.reportNumber ? [{ label: 'Report', value: saved.reportNumber }] : []),
            ...(selectedPatient?.fullName ? [{ label: 'Patient', value: selectedPatient.fullName }] : []),
          ],
          dedupeKey: `us-finalize:${saved._id}`,
        });
      }
      return true;
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to save ultrasound report.',
      });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleAmendSubmit = async (e) => {
    e.preventDefault();
    if (!activeReport?._id || !amendReason.trim()) return;
    setSaving(true);
    try {
      const cleanAmendHtml = sanitizeReportHtml(form.richReportHtml || '');
      const updated = await opdService.amendUltrasoundReport(activeReport._id, {
        reason: amendReason.trim(),
        reportMode,
        reportTitle: form.reportTitle,
        examinationType: resolvedExamType,
        clinicalIndication: form.clinicalIndication,
        technique: form.technique,
        comparison: form.comparison || '',
        structuredFindings: form.structuredFindings,
        measurements: form.measurements,
        findings:
          reportMode === REPORT_MODES.WORD
            ? extractPlainTextFromHtml(cleanAmendHtml) || form.findings
            : form.findings,
        richReportHtml: cleanAmendHtml,
        impression: form.impression,
        recommendations: form.recommendations,
      });
      populateFormFromReport(updated, examTypes);
      setAmendOpen(false);
      setAmendReason('');
      const [updatedPatientReps, updatedRecent] = await Promise.all([
        opdService.listUltrasoundReports({ patientId: selectedPatient._id, limit: 30 }),
        opdService.listUltrasoundReports({ limit: 15 }),
      ]);
      setPatientHistoryReports(updatedPatientReps);
      setRecentReports(updatedRecent);
      setFeedback({
        type: 'success',
        message: `Finalized report ${updated.reportNumber} amended cleanly (v${updated.version}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to amend ultrasound report.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPdf = async (report) => {
    if (!report?._id) return;
    try {
      const blob = await opdService.downloadUltrasoundPdf(report._id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${report.reportNumber || 'ultrasound'}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setFeedback({ type: 'danger', message: 'Failed to generate ultrasound PDF.' });
    }
  };

  useEffect(() => {
    const incomingFrom = location.state?.from;
    if (incomingFrom && incomingFrom !== '/opd' && incomingFrom !== '/opd/' && !incomingFrom.startsWith('/opd/ultrasound')) {
      try {
        sessionStorage.setItem('bmc_us_return_to', incomingFrom);
      } catch {
        // ignore storage errors
      }
    }
  }, [location.state]);

  // Back Button Navigation Logic
  const executeBackNavigation = useCallback(() => {
    let storedFrom = '';
    try {
      storedFrom = sessionStorage.getItem('bmc_us_return_to') || '';
    } catch {
      storedFrom = '';
    }
    const candidateFrom = location.state?.from || storedFrom;
    if (
      candidateFrom &&
      candidateFrom !== '/opd' &&
      candidateFrom !== '/opd/' &&
      !candidateFrom.startsWith('/opd/ultrasound')
    ) {
      navigate(candidateFrom, {
        state: { patientId: selectedPatient?._id || '', visitId: selectedVisitId || '' },
      });
      return;
    }
    const fallbackRoute = selectedVisitId
      ? `/opd/consultation/${selectedVisitId}?tab=investigations`
      : '/opd/investigations';
    navigate(fallbackRoute, {
      state: { patientId: selectedPatient?._id || '', visitId: selectedVisitId || '' },
    });
  }, [location.state, navigate, selectedPatient, selectedVisitId]);

  const handleBackClick = () => {
    if (isDirty) {
      setUnsavedBackOpen(true);
      return;
    }
    executeBackNavigation();
  };

  const activeVisitObj = useMemo(
    () => patientVisits.find((v) => String(v._id) === String(selectedVisitId)) || null,
    [patientVisits, selectedVisitId]
  );

  const previewReportObject = useMemo(
    () => ({
      reportMode,
      reportNumber: activeReport?.reportNumber || 'Draft (Unsaved)',
      reportTitle: form.reportTitle || `${resolvedExamType || 'ULTRASOUND'} REPORT`,
      templateNameSnapshot: form.templateNameSnapshot,
      examinationType: resolvedExamType,
      examinationDate: form.examinationDate
        ? new Date(form.examinationDate).toISOString()
        : new Date().toISOString(),
      clinicalIndication: form.clinicalIndication,
      technique: form.technique,
      comparison: form.comparison || '',
      structuredFindings: form.structuredFindings || [],
      measurements: form.measurements || [],
      findings: form.findings,
      richReportHtml: form.richReportHtml || '',
      impression: form.impression,
      recommendations: form.recommendations,
      attachments: form.attachments || [],
      reportStatus: activeReport?.reportStatus || 'DRAFT',
      version: activeReport?.version || 1,
    }),
    [activeReport, form, reportMode, resolvedExamType]
  );

  const WrapperComponent = embedded ? 'div' : PageContent;
  const wrapperProps = embedded
    ? { className: 'us-embedded-workspace', 'data-testid': 'opd-embedded-ultrasound-tab' }
    : {};

  return (
    <WrapperComponent {...wrapperProps}>
      {/* Standalone Top-left Back Navigation Bar (hidden when embedded as native OPD Consultation tab) */}
      {!embedded && (
        <div className="us-top-nav-row">
          <button
            type="button"
            className="us-back-btn"
            onClick={handleBackClick}
            aria-label="Back to previous clinical page"
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>

          <AutosaveStatusIndicator
            compact
            status={dbAutosaveStatus}
            lastSavedAt={dbAutosaveAt}
            lastSavedSection="ultrasound"
            errorMessage={dbAutosaveError}
            onRetry={() => flushUltrasoundDraftToDb()}
          />
          {restoredLocalDraft && (
            <span
              className="glass-sidebar__badge"
              style={{ background: 'rgba(6, 182, 212, 0.16)', color: 'var(--accent-primary)' }}
            >
              Restored Unsaved Draft
            </span>
          )}
        </div>
      )}

      {embedded && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.5rem',
            marginBottom: '0.7rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <AutosaveStatusIndicator
              compact
              status={dbAutosaveStatus}
              lastSavedAt={dbAutosaveAt}
              lastSavedSection="ultrasound"
              errorMessage={dbAutosaveError}
              onRetry={() => flushUltrasoundDraftToDb()}
            />
            {restoredLocalDraft && (
              <span
                className="glass-sidebar__badge"
                style={{ background: 'rgba(6, 182, 212, 0.16)', color: 'var(--accent-primary)' }}
              >
                Restored Saved Draft
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <GlassButton size="sm" variant="secondary" leftIcon={<Plus size={14} />} onClick={resetToNewReport}>
              New Examination
            </GlassButton>
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<Eye size={14} />}
              disabled={!selectedPatient}
              onClick={() => setPreviewOpen(true)}
            >
              Preview A4 Report
            </GlassButton>
          </div>
        </div>
      )}

      {!embedded && (
        <PageHeader
          breadcrumb={['OPD Physician', 'Ultrasound Examination']}
          title="Ultrasound Examination & Clinical Reporting"
          subtitle="Load exam-specific clinical templates, document patient-verified findings & measurements, preview A4 report, and finalize"
          actions={
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <GlassButton size="sm" variant="secondary" leftIcon={<Plus size={14} />} onClick={resetToNewReport}>
                New Examination
              </GlassButton>
              <GlassButton
                size="sm"
                variant="secondary"
                data-section-preview="ultrasound"
                leftIcon={<Eye size={14} />}
                disabled={!selectedPatient || !selectedVisitId}
                onClick={() => setUsSectionPreviewOpen(true)}
              >
                Preview
              </GlassButton>
              <GlassButton
                size="sm"
                variant="secondary"
                leftIcon={<Eye size={14} />}
                disabled={!selectedPatient}
                onClick={() => setPreviewOpen(true)}
              >
                Preview Report
              </GlassButton>
              {selectedVisitId && (
                <GlassButton
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    navigate(`/opd/consultation/${selectedVisitId}?tab=investigations`, {
                      state: { patientId: selectedPatient?._id || '', visitId: selectedVisitId },
                    })
                  }
                >
                  Open Investigation Requests
                </GlassButton>
              )}
            </div>
          }
        />
      )}

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      {/* Paid & Pending Ultrasound Examination Queue */}
      {(queueDateFilter.preset !== 'ALL' ||
        ultrasoundRequestsQueue.filter((r) => !['COMPLETED', 'REPORT_FINALIZED', 'CANCELLED'].includes(r.status)).length > 0) && (
        <GlassPanel>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.7rem' }}>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 800 }}>
              Ultrasound Examination Queue (Paid Ready for Examination)
            </h3>
            <span className="glass-sidebar__badge" style={{ background: 'rgba(20,184,166,0.16)', color: '#2dd4bf' }}>
              {ultrasoundRequestsQueue.filter((r) => r.paymentStatus === 'PAID' && !['COMPLETED', 'REPORT_FINALIZED', 'CANCELLED'].includes(r.status)).length} Paid & Ready
            </span>
          </div>
          <div style={{ marginBottom: '0.75rem' }}>
            <GlassDateFilterBar
              compact
              value={queueDateFilter}
              onChange={(next) => {
                setQueueDateFilter(next);
                refreshUltrasoundQueue(next);
              }}
              defaultPreset="ALL"
              clearPreset="ALL"
              label="Request Date Filter"
            />
          </div>
          {ultrasoundRequestsQueue.filter((r) => !['COMPLETED', 'REPORT_FINALIZED', 'CANCELLED'].includes(r.status)).length === 0 ? (
            <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', padding: '0.4rem 0' }}>
              No ultrasound examination requests match the selected date filter.
            </div>
          ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '0.65rem' }}>
            {ultrasoundRequestsQueue
              .filter((r) => !['COMPLETED', 'REPORT_FINALIZED', 'CANCELLED'].includes(r.status))
              .map((req) => {
                const pid = req.patientId?._id || req.patientId;
                const vid = req.visitId?._id || req.visitId;
                const isPaid = req.paymentStatus === 'PAID';
                const isSelected = String(selectedUltrasoundRequestId) === String(req._id);
                return (
                  <GlassCard
                    key={req._id}
                    style={{
                      padding: '0.75rem',
                      border: isSelected ? '1px solid var(--accent-cyan)' : undefined,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '0.88rem' }}>
                        {req.patientId?.fullName || 'Patient'} <code>{req.patientId?.patientCode || ''}</code>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {req.examinationType} · <code>{req.requestNumber}</code> · {Number(req.feeAmount ?? 0).toFixed(2)} {usCurrency}
                      </div>
                      <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                        Visit: <code>{req.visitId?.visitNumber || '—'}</code> · Requested by:{' '}
                        {req.requestedBy?.displayName || req.requestedBy?.username || 'OPD Doctor'}
                        {req.paidAt ? ` · Paid: ${new Date(req.paidAt).toLocaleString()}` : ''}
                      </div>
                      <div style={{ marginTop: '0.25rem', display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <span
                          className="glass-sidebar__badge"
                          style={
                            isPaid
                              ? { background: 'rgba(34,197,94,0.16)', color: '#4ade80' }
                              : { background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }
                          }
                        >
                          {isPaid ? `${Number(req.feeAmount ?? 0).toFixed(2)} ${usCurrency} PAID` : 'AWAITING_PAYMENT'}
                        </span>
                        <span className="glass-sidebar__badge">
                          {req.examinationStatus || req.status}
                        </span>
                      </div>
                    </div>
                    <GlassButton
                      size="sm"
                      variant={isPaid ? 'primary' : 'secondary'}
                      onClick={async () => {
                        setSelectedUltrasoundRequestId(req._id);
                        if (isPaid && req.status === 'PAID' && typeof opdService.startUltrasoundRequest === 'function') {
                          try {
                            await opdService.startUltrasoundRequest(req._id);
                            setUltrasoundRequestsQueue((prev) =>
                              prev.map((x) =>
                                String(x._id) === String(req._id)
                                  ? { ...x, status: 'EXAMINATION_IN_PROGRESS', examinationStatus: 'EXAMINATION_IN_PROGRESS' }
                                  : x
                              )
                            );
                          } catch (err) {
                            setFeedback({
                              type: 'danger',
                              message: err.response?.data?.message || 'Unable to start ultrasound examination.',
                            });
                            return;
                          }
                        }
                        resetToNewReport();
                        const matchedEtu = matchEtuUltrasoundTemplateByExamType(
                          req.examinationType,
                          req.patientId?.sex || ''
                        );
                        setForm((prev) => ({
                          ...prev,
                          ...(prev.reportMode === REPORT_MODES.STANDARD && matchedEtu
                            ? {
                                standardTemplateKey: matchedEtu.key || matchedEtu.id,
                                standardTemplateCategory: matchedEtu.subCategory || 'Ultrasound',
                                templateNameSnapshot: matchedEtu.name,
                                reportTitle: matchedEtu.examination || req.examinationType,
                                technique: matchedEtu.technique || '',
                                comparison: matchedEtu.comparison || 'None available.',
                                findings: matchedEtu.findings || '',
                                impression: matchedEtu.impression || '',
                                recommendations: matchedEtu.recommendation || '',
                                clinicianReviewedTemplate: false,
                              }
                            : {}),
                          examinationType: examTypes.includes(req.examinationType) ? req.examinationType : prev.examinationType,
                          clinicalIndication: req.clinicalIndication || matchedEtu?.clinicalInformation || prev.clinicalIndication,
                        }));
                        if (!embedded) {
                          setSearchParams(
                            { patientId: pid, visitId: vid, ultrasoundRequestId: req._id },
                            { replace: true, state: location.state }
                          );
                          loadPatientContext(pid, vid, '', examTypes);
                        }
                      }}
                    >
                      {isPaid
                        ? req.status === 'EXAMINATION_IN_PROGRESS'
                          ? 'Continue Examination'
                          : 'Start Examination'
                        : 'Inspect (Unpaid)'}
                    </GlassButton>
                  </GlassCard>
                );
              })}
          </div>
          )}
        </GlassPanel>
      )}

      {isPaymentLocked && activeUsRequest && activeUsRequest.status !== 'CANCELLED' && (
        <GlassNotification
          type="warning"
          title="Waiting for Ultrasound Payment Confirmation"
          message={`Request ${activeUsRequest?.requestNumber || ''} (${activeUsRequest?.examinationType || 'Ultrasound'}) is ${activeUsRequest?.status || 'AWAITING_PAYMENT'}. Examination and report finalization remain locked until Reception confirms payment.`}
        />
      )}

      {!hasConfirmedPaidRequest && selectedPatient && selectedVisitId && !isFinalized && (
        <div
          className="us-pay-gate-banner"
          data-testid="ultrasound-payment-gate"
          style={{ flexDirection: 'column', alignItems: 'stretch', gap: '0.75rem' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.6rem' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
              <strong style={{ fontSize: '0.94rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <AlertTriangle size={17} style={{ color: '#ef4444' }} />
                Payment Confirmation Required Before Ultrasound Examination
              </strong>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                {activeUsRequest && activeUsRequest.status !== 'CANCELLED'
                  ? `Request ${activeUsRequest.requestNumber || ''} (${activeUsRequest.examinationType} · ${Number(activeUsRequest.feeAmount ?? 0).toFixed(2)} ${usCurrency}) is awaiting payment confirmation at Reception Cashier.`
                  : 'Select an active ultrasound examination type configured by Admin, enter clinical indication, and send the patient to Reception Cashier.'}
              </span>
            </div>
            {selectedPayService && (
              <span
                className="glass-sidebar__badge"
                data-testid="us-configured-fee-badge"
                style={{ background: 'rgba(20,184,166,0.18)', color: '#2dd4bf', fontWeight: 800, fontSize: '0.82rem' }}
              >
                {selectedPayService.examinationType} — {Number(selectedPayService.price).toFixed(2)} {usCurrency}
              </span>
            )}
          </div>

          <div className="bmc-form-grid bmc-form-grid--auto bmc-form-grid--end" style={{ gap: '0.65rem' }}>
            <GlassSelect
              label="Select Ultrasound Examination Type *"
              data-testid="us-exam-type-selector"
              disabled={saving || Boolean(activeUsRequest && activeUsRequest.status !== 'CANCELLED')}
              value={selectedPayExamType}
              onChange={(e) => {
                const nextType = e.target.value;
                setSelectedPayExamType(nextType);
                if (nextType) {
                  handleExamTypeChange(nextType);
                }
              }}
              options={[
                { value: '', label: 'Select an ultrasound examination...' },
                ...(usServices || []).map((svc) => ({
                  value: svc.examinationType,
                  label: `${svc.examinationType} – ${Number(svc.price).toFixed(2)} ${usCurrency}`,
                })),
              ]}
            />
            <GlassSelect
              label="Priority"
              disabled={saving || Boolean(activeUsRequest && activeUsRequest.status !== 'CANCELLED')}
              value={usRequestPriority}
              onChange={(e) => setUsRequestPriority(e.target.value)}
              options={[
                { value: 'ROUTINE', label: 'Routine' },
                { value: 'URGENT', label: 'Urgent' },
                { value: 'STAT', label: 'Emergency / STAT' },
              ]}
            />
            <GlassInput
              label="Clinical Indication"
              disabled={saving || Boolean(activeUsRequest && activeUsRequest.status !== 'CANCELLED')}
              placeholder="e.g. RUQ abdominal pain, rule out gallstones"
              value={form.clinicalIndication}
              onChange={(e) => setForm((p) => ({ ...p, clinicalIndication: e.target.value }))}
            />
            <RecipientSelect
              label="Radiology Recipient"
              workflow="OPD_TO_RADIOLOGY"
              visitId={selectedVisitId}
              value={usRecipient.value}
              defaultMode="DEFAULT_ADMIN"
              onChange={setUsRecipient}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="us-pay-gate-btn"
              disabled={
                saving ||
                !selectedPayService ||
                Boolean(activeUsRequest && activeUsRequest.status !== 'CANCELLED')
              }
              onClick={handleQuickSendUsPayment}
              data-testid="send-ultrasound-payment-btn"
            >
              <AlertTriangle size={17} />
              <span>Send Patient to Reception for Ultrasound Payment</span>
            </button>
          </div>
        </div>
      )}

      {/* Standalone Patient Selection & Queue Picker (hidden when embedded in Consultation Workspace) */}
      {!embedded && (
      <GlassPanel>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '0.85rem', alignItems: 'end' }}>
          <form onSubmit={handlePatientSearch} style={{ display: 'flex', gap: '0.5rem', alignItems: 'end' }}>
            <div style={{ flex: 1 }}>
              <GlassInput
                label="Search Patient (Name, BMC ID, or Phone)"
                placeholder="Search any clinic patient..."
                value={patientQuery}
                onChange={(e) => setPatientQuery(e.target.value)}
                leftIcon={<Search size={15} />}
              />
            </div>
            <GlassButton type="submit" variant="secondary" size="sm">
              Search
            </GlassButton>
          </form>

          {queueVisits.length > 0 && (
            <GlassSelect
              label="Or Pick Patient from Today's OPD Queue"
              value={selectedVisitId || ''}
              onChange={(e) => {
                const vid = e.target.value;
                const qv = queueVisits.find((v) => String(v._id) === String(vid));
                const pid = qv?.patientId?._id || qv?.patientId;
                if (pid) {
                  resetToNewReport();
                  setSearchParams({ patientId: pid, visitId: vid }, { replace: true, state: location.state });
                  loadPatientContext(pid, vid);
                }
              }}
              options={[
                { value: '', label: 'Select queued OPD visit...' },
                ...queueVisits.map((v) => ({
                  value: v._id,
                  label: `#${v.tokenNumber} · ${v.patientId?.fullName || 'Patient'} (${v.visitNumber})`,
                })),
              ]}
            />
          )}

          {selectedPatient && (
            <GlassSelect
              label="Selected Patient Visit"
              value={selectedVisitId}
              onChange={(e) => setSelectedVisitId(e.target.value)}
              options={
                patientVisits.length > 0
                  ? patientVisits.map((v) => ({
                      value: v._id,
                      label: `${v.visitNumber} · ${v.status} (${new Date(v.createdAt).toLocaleDateString()})`,
                    }))
                  : [{ value: '', label: 'No visit found for patient' }]
              }
            />
          )}
        </div>

        {searchResults.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.75rem' }}>
            {searchResults.map((pt) => (
              <GlassButton
                key={pt._id}
                type="button"
                size="sm"
                variant={selectedPatient?._id === pt._id ? 'primary' : 'secondary'}
                leftIcon={<UserCheck size={14} />}
                onClick={() => {
                  resetToNewReport();
                  setSearchResults([]);
                  setSearchParams({ patientId: pt._id }, { replace: true, state: location.state });
                  loadPatientContext(pt._id);
                }}
              >
                {pt.fullName} ({pt.patientCode})
              </GlassButton>
            ))}
          </div>
        )}
      </GlassPanel>
      )}

      {/* Main Two-Column Ultrasound Form & Chronological History */}
      <div className="us-main-grid">
        {/* Ultrasound Report Entry Form */}
        <GlassPanel elevated>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.6rem' }}>
            <div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <ScanLine size={18} style={{ color: 'var(--accent-primary)' }} />
                {activeReport ? `Ultrasound Report · ${activeReport.reportNumber}` : 'New Ultrasound Examination Report'}
              </h3>
              {selectedPatient ? (
                <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                  Patient: <strong>{selectedPatient.fullName}</strong> (<code>{selectedPatient.patientCode}</code>) ·{' '}
                  {selectedPatient.sex} · {selectedPatient.ageYears ?? '—'} yrs · Visit:{' '}
                  <strong>{activeVisitObj?.visitNumber || '—'}</strong> · Performing Doctor:{' '}
                  <strong>{currentUser?.displayName || currentUser?.username || 'OPD Doctor'}</strong>
                </p>
              ) : loading ? (
                <ClinicLoadingAnimation
                  variant="inline"
                  label="Loading patient context"
                />
              ) : (
                <p style={{ fontSize: '0.82rem', color: 'var(--status-warning)', marginTop: '0.2rem' }}>
                  Select a patient above to perform and document an ultrasound examination.
                </p>
              )}
              {form.templateNameSnapshot && (
                <div style={{ fontSize: '0.76rem', color: 'var(--accent-primary)', marginTop: '0.2rem', fontWeight: 600 }}>
                  Active Template: {form.templateNameSnapshot} (v{form.templateVersionSnapshot || 1})
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
              {activeReport && (
                <span
                  className="glass-sidebar__badge"
                  style={
                    isFinalized
                      ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
                      : { background: 'rgba(245, 158, 11, 0.16)', color: 'var(--status-warning)' }
                  }
                >
                  {activeReport.reportStatus} · v{activeReport.version || 1}
                </span>
              )}
              <GlassButton
                type="button"
                size="sm"
                variant="secondary"
                leftIcon={<Eye size={14} />}
                disabled={!selectedPatient}
                onClick={() => setPreviewOpen(true)}
              >
                Preview A4 Report
              </GlassButton>
              {activeReport?._id && (
                <GlassButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  leftIcon={<Download size={14} />}
                  onClick={() => handleDownloadPdf(activeReport)}
                >
                  Download PDF
                </GlassButton>
              )}
            </div>
          </div>

          {/* ── THREE-MODE ULTRASOUND REPORTING SELECTOR ──────────────── */}
          <div className="us-mode-switcher" role="tablist" aria-label="Ultrasound Reporting Modes">
            <button
              type="button"
              role="tab"
              aria-selected={reportMode === REPORT_MODES.STANDARD}
              data-testid="mode-btn-option-a"
              className={`us-mode-btn ${reportMode === REPORT_MODES.STANDARD ? 'is-active' : ''}`}
              onClick={() => handleRequestModeSwitch(REPORT_MODES.STANDARD)}
            >
              <span className="us-mode-btn__top">
                <span className="us-mode-btn__title">
                  <ClipboardList size={14} />
                  <span>Option A: Standard Templates</span>
                </span>
                <span className="us-mode-default-pill">Default</span>
              </span>
              <span className="us-mode-btn__sub">
                ETU 22-template ultrasound library · Quick filter &amp; editable findings
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={reportMode === REPORT_MODES.WORD}
              data-testid="mode-btn-option-b"
              className={`us-mode-btn ${reportMode === REPORT_MODES.WORD ? 'is-active' : ''}`}
              onClick={() => handleRequestModeSwitch(REPORT_MODES.WORD)}
            >
              <span className="us-mode-btn__top">
                <span className="us-mode-btn__title">
                  <FileText size={14} />
                  <span>Option B: Word Editor</span>
                </span>
              </span>
              <span className="us-mode-btn__sub">
                Copy &amp; paste from MS Word · Rich formatting &amp; A4 canvas
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={reportMode === REPORT_MODES.STRUCTURED}
              data-testid="mode-btn-option-c"
              className={`us-mode-btn ${reportMode === REPORT_MODES.STRUCTURED ? 'is-active' : ''}`}
              onClick={() => handleRequestModeSwitch(REPORT_MODES.STRUCTURED)}
            >
              <span className="us-mode-btn__top">
                <span className="us-mode-btn__title">
                  <Layers size={14} />
                  <span>Option C: Structured Mode</span>
                </span>
              </span>
              <span className="us-mode-btn__sub">
                Organ-specific section cards &amp; biometry measurements
              </span>
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {/* ══ OPTION A: STANDARD ULTRASOUND TEMPLATE MODE (DEFAULT) ══ */}
            {reportMode === REPORT_MODES.STANDARD && (
              <>
                <StandardUltrasoundTemplatePanel
                  templates={standardTemplates}
                  subCategory={etuSubCategory}
                  onSubCategoryChange={setEtuSubCategory}
                  quickFilter={etuQuickFilter}
                  onQuickFilterChange={setEtuQuickFilter}
                  selectedTemplateKey={form.standardTemplateKey}
                  onSelectTemplate={handleSelectStandardTemplate}
                  form={form}
                  onFieldChange={(field, val) => setForm((p) => ({ ...p, [field]: val }))}
                  patient={selectedPatient}
                  visit={activeVisitObj}
                  activeReport={activeReport}
                  activeUsRequest={activeUsRequest}
                  doctorName={currentUser?.displayName || currentUser?.username || 'OPD Doctor'}
                  clinicInfo={clinicInfo}
                  isFinalized={isFinalized}
                  templateEditedByClinician={isStandardTemplateEdited}
                />
                <div className="catalog-grid-2">
                  <GlassInput
                    label="Examination Date & Time"
                    type="datetime-local"
                    disabled={isFinalized}
                    value={form.examinationDate}
                    onChange={(e) => setForm((p) => ({ ...p, examinationDate: e.target.value }))}
                  />
                </div>
              </>
            )}

            {/* ══ OPTION B: PROFESSIONAL WORD-STYLE REPORT EDITOR ══ */}
            {reportMode === REPORT_MODES.WORD && (
              <>
                <div className="catalog-grid-2">
                  <GlassInput
                    label="Examination Report Title *"
                    disabled={isFinalized}
                    placeholder="e.g. ABDOMINAL ULTRASOUND EXAMINATION REPORT"
                    value={form.reportTitle}
                    onChange={(e) => setForm((p) => ({ ...p, reportTitle: e.target.value }))}
                  />
                  <GlassInput
                    label="Examination Date & Time"
                    type="datetime-local"
                    disabled={isFinalized}
                    value={form.examinationDate}
                    onChange={(e) => setForm((p) => ({ ...p, examinationDate: e.target.value }))}
                  />
                </div>

                <div className="catalog-grid-2">
                  <GlassSelect
                    label="Ultrasound Examination Type"
                    disabled={isFinalized}
                    value={form.examinationType}
                    onChange={(e) => handleExamTypeChange(e.target.value)}
                    options={[
                      ...examTypes.map((type) => ({ value: type, label: type })),
                      { value: CUSTOM_EXAM_OPTION, label: 'Other / Custom Examination' },
                    ]}
                  />
                  <GlassInput
                    label="Clinical Indication"
                    disabled={isFinalized}
                    placeholder="Enter clinical indication / presenting symptoms..."
                    value={form.clinicalIndication}
                    onChange={(e) => setForm((p) => ({ ...p, clinicalIndication: e.target.value }))}
                  />
                </div>

                <GlassInput
                  label="Technique / Protocol"
                  disabled={isFinalized}
                  placeholder="Enter scanning technique, transducer frequency, or protocol..."
                  value={form.technique}
                  onChange={(e) => setForm((p) => ({ ...p, technique: e.target.value }))}
                />

                {form.examinationType === CUSTOM_EXAM_OPTION && (
                  <GlassInput
                    label="Custom Ultrasound Examination Type *"
                    required
                    disabled={isFinalized}
                    placeholder="Enter examination name..."
                    value={form.customExaminationType}
                    onChange={(e) => setForm((p) => ({ ...p, customExaminationType: e.target.value }))}
                  />
                )}

                <Suspense
                  fallback={
                    <ClinicLoadingAnimation variant="inline" label="Loading Word-style editor" />
                  }
                >
                  <WordStyleUltrasoundEditor
                    value={form.richReportHtml}
                    onChange={(nextHtml) => setForm((p) => ({ ...p, richReportHtml: nextHtml }))}
                    disabled={isFinalized}
                    onImportFromOtherMode={handleImportFieldsToWordEditor}
                    onStartNewReport={resetToNewReport}
                    onAmendReport={() => {
                      setAmendReason('');
                      setAmendOpen(true);
                    }}
                  />
                </Suspense>

                <div className="catalog-grid-2">
                  <div className="glass-field">
                    <label className="glass-field__label">Impression / Conclusion (Optional if already inside document)</label>
                    <textarea
                      rows={2}
                      className="glass-input"
                      disabled={isFinalized}
                      placeholder="Concise diagnostic impression / conclusion..."
                      value={form.impression}
                      onChange={(e) => setForm((p) => ({ ...p, impression: e.target.value }))}
                    />
                  </div>
                  <div className="glass-field">
                    <label className="glass-field__label">Recommendations (Optional)</label>
                    <textarea
                      rows={2}
                      className="glass-input"
                      disabled={isFinalized}
                      placeholder="Clinical follow-up or correlation notes..."
                      value={form.recommendations}
                      onChange={(e) => setForm((p) => ({ ...p, recommendations: e.target.value }))}
                    />
                  </div>
                </div>
              </>
            )}

            {/* ══ OPTION C: EXISTING STRUCTURED TEMPLATE MODE ══ */}
            {reportMode === REPORT_MODES.STRUCTURED && (
              <>
            {/* Examination Type & Date */}
            <div className="catalog-grid-2">
              <GlassSelect
                label="Ultrasound Examination Type *"
                disabled={isFinalized}
                value={form.examinationType}
                onChange={(e) => handleExamTypeChange(e.target.value)}
                options={[
                  ...examTypes.map((type) => ({ value: type, label: type })),
                  { value: CUSTOM_EXAM_OPTION, label: 'Other / Custom Examination' },
                ]}
              />
              <GlassInput
                label="Examination Date & Time"
                type="datetime-local"
                disabled={isFinalized}
                value={form.examinationDate}
                onChange={(e) => setForm((p) => ({ ...p, examinationDate: e.target.value }))}
              />
            </div>

            {form.examinationType === CUSTOM_EXAM_OPTION && (
              <GlassInput
                label="Custom Ultrasound Examination Type *"
                required
                disabled={isFinalized}
                placeholder="Enter examination name (e.g. Doppler Carotid Ultrasound)..."
                value={form.customExaminationType}
                onChange={(e) => setForm((p) => ({ ...p, customExaminationType: e.target.value }))}
              />
            )}

            {/* Template Loader Strip */}
            <div className="us-template-bar">
              <GlassSelect
                label="Clinical Ultrasound Report Template"
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                options={
                  templates.length > 0
                    ? templates.map((t) => ({
                        value: t._id,
                        label: `${t.name} (${t.examinationType})`,
                      }))
                    : [{ value: '', label: 'Loading clinical templates...' }]
                }
              />
              <GlassButton
                type="button"
                variant="secondary"
                disabled={templates.length === 0}
                leftIcon={<FileSpreadsheet size={15} />}
                onClick={handleLoadTemplateClick}
              >
                Load Report Template
              </GlassButton>
            </div>

            <GlassInput
              label="Examination Report Title"
              disabled={isFinalized}
              placeholder="e.g. ABDOMINAL ULTRASOUND EXAMINATION REPORT"
              value={form.reportTitle}
              onChange={(e) => setForm((p) => ({ ...p, reportTitle: e.target.value }))}
            />

            <div className="catalog-grid-2">
              <GlassInput
                label="Clinical Indication"
                disabled={isFinalized}
                placeholder={form.indicationPlaceholder || 'Enter clinical indication...'}
                value={form.clinicalIndication}
                onChange={(e) => setForm((p) => ({ ...p, clinicalIndication: e.target.value }))}
              />
              <GlassInput
                label="Examination Technique"
                disabled={isFinalized}
                placeholder={form.techniquePlaceholder || 'Enter probe / scanning technique...'}
                value={form.technique}
                onChange={(e) => setForm((p) => ({ ...p, technique: e.target.value }))}
              />
            </div>

            {/* Structured Organ-Specific Findings Sections */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                <div style={{ fontSize: '0.86rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Sparkles size={15} style={{ color: 'var(--accent-primary)' }} />
                  <span>
                    Structured Sonographic Findings ({(form.structuredFindings || []).length})
                  </span>
                </div>
                {!isFinalized && (
                  <GlassButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    leftIcon={<Plus size={13} />}
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        structuredFindings: [
                          ...(p.structuredFindings || []),
                          {
                            key: `custom_${Date.now()}`,
                            title: 'Additional Organ / Region',
                            value: '',
                            placeholder: 'Enter finding — describe organ appearance and abnormalities',
                            required: false,
                            accentColor: 'teal',
                          },
                        ],
                      }))
                    }
                  >
                    Add Finding Section
                  </GlassButton>
                )}
              </div>

              {(form.structuredFindings || []).length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {form.structuredFindings.map((sec, idx) => (
                    <div
                      key={`${sec.key || 'sec'}-${idx}`}
                      className={`us-section-card us-section-card--${sec.accentColor || 'cyan'}`}
                    >
                      <div className="us-section-card__head">
                        <div className="us-section-card__title">
                          {isFinalized ? (
                            <span>{sec.title}</span>
                          ) : (
                            <input
                              type="text"
                              aria-label={`Section title ${idx + 1}`}
                              value={sec.title}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  structuredFindings: p.structuredFindings.map((item, i) =>
                                    i === idx ? { ...item, title: e.target.value } : item
                                  ),
                                }))
                              }
                              style={{
                                background: 'transparent',
                                border: 'none',
                                borderBottom: '1px dashed rgba(148,163,184,0.35)',
                                color: 'inherit',
                                fontWeight: 800,
                                fontSize: '0.88rem',
                                minWidth: '180px',
                              }}
                            />
                          )}
                          {sec.required && <span className="us-req-badge">Required</span>}
                        </div>
                        {!isFinalized && !sec.required && (
                          <button
                            type="button"
                            aria-label={`Remove ${sec.title}`}
                            onClick={() =>
                              setForm((p) => ({
                                ...p,
                                structuredFindings: p.structuredFindings.filter((_, i) => i !== idx),
                              }))
                            }
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: 'var(--status-danger)',
                              cursor: 'pointer',
                              fontSize: '0.74rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.2rem',
                            }}
                          >
                            <Trash2 size={13} />
                            Remove
                          </button>
                        )}
                      </div>
                      <textarea
                        rows={2}
                        className="glass-input"
                        disabled={isFinalized}
                        aria-label={sec.title}
                        placeholder={sec.placeholder || 'Enter finding'}
                        value={sec.value}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            structuredFindings: p.structuredFindings.map((item, i) =>
                              i === idx ? { ...item, value: e.target.value } : item
                            ),
                          }))
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Structured Measurements */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.86rem', fontWeight: 800 }}>
                  Measurements ({(form.measurements || []).length})
                </span>
                {!isFinalized && (
                  <GlassButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    leftIcon={<Plus size={13} />}
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        measurements: [
                          ...(p.measurements || []),
                          {
                            key: `meas_${Date.now()}`,
                            label: 'Additional Measurement',
                            value: '',
                            unit: 'cm',
                            referenceNote: '',
                            required: false,
                          },
                        ],
                      }))
                    }
                  >
                    Add Measurement
                  </GlassButton>
                )}
              </div>

              {(form.measurements || []).length > 0 && (
                <div className="us-measurements-grid">
                  {form.measurements.map((m, idx) => (
                    <div key={`${m.key || 'm'}-${idx}`} className="us-measurement-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem' }}>
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {m.label}
                          {m.required && (
                            <span style={{ color: 'var(--status-danger)', marginLeft: '0.25rem' }}>*</span>
                          )}
                        </span>
                        {!isFinalized && !m.required && (
                          <button
                            type="button"
                            aria-label={`Remove ${m.label}`}
                            onClick={() =>
                              setForm((p) => ({
                                ...p,
                                measurements: p.measurements.filter((_, i) => i !== idx),
                              }))
                            }
                            style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                      <div className="us-measurement-card__input-wrap">
                        <input
                          type="text"
                          className="glass-input"
                          disabled={isFinalized}
                          aria-label={m.label}
                          placeholder="Enter measurement"
                          value={m.value}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              measurements: p.measurements.map((item, i) =>
                                i === idx ? { ...item, value: e.target.value } : item
                              ),
                            }))
                          }
                        />
                        {m.unit && <span className="us-measurement-unit">{m.unit}</span>}
                      </div>
                      {m.referenceNote && (
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          {m.referenceNote}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Additional Free-Text Findings / Legacy Notes */}
            <div className="glass-field">
              <label className="glass-field__label">
                {form.structuredFindings?.length > 0
                  ? 'Additional Sonographic Notes (Optional)'
                  : 'Ultrasound Findings *'}
              </label>
              <textarea
                rows={form.structuredFindings?.length > 0 ? 3 : 5}
                className="glass-input"
                disabled={isFinalized}
                placeholder={
                  form.structuredFindings?.length > 0
                    ? 'Enter any extra clinical notes or observations beyond the structured organ sections above...'
                    : 'Click "Load Report Template" above or document detailed sonographic findings...'
                }
                value={form.findings}
                onChange={(e) => setForm((p) => ({ ...p, findings: e.target.value }))}
              />
            </div>

            <div className="glass-field">
              <label className="glass-field__label">Impression / Conclusion *</label>
              <textarea
                rows={3}
                className="glass-input"
                disabled={isFinalized}
                placeholder={form.impressionPlaceholder || 'Concise diagnostic impression / conclusion...'}
                value={form.impression}
                onChange={(e) => setForm((p) => ({ ...p, impression: e.target.value }))}
              />
            </div>

            <div className="glass-field">
              <label className="glass-field__label">Recommendations</label>
              <textarea
                rows={2}
                className="glass-input"
                disabled={isFinalized}
                placeholder={form.recommendationsPlaceholder || 'Clinical follow-up or correlation notes...'}
                value={form.recommendations}
                onChange={(e) => setForm((p) => ({ ...p, recommendations: e.target.value }))}
              />
            </div>
              </>
            )}

            {/* Optional Image Attachment */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                  Ultrasound Image Attachments (Optional)
                </span>
                {!isFinalized && (
                  <label
                    className="glass-btn glass-btn--secondary glass-btn--sm"
                    style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                  >
                    <Upload size={13} />
                    <span>Attach Scan Image</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      style={{ display: 'none' }}
                      onChange={handleImageAttachment}
                    />
                  </label>
                )}
              </div>
              {form.attachments?.length > 0 && (
                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  {form.attachments.map((att, idx) => (
                    <div key={`${att.name}-${idx}`} className="glass-surface" style={{ padding: '0.4rem', borderRadius: '10px', width: '125px' }}>
                      <img
                        src={att.url}
                        alt={att.name}
                        style={{ width: '100%', height: '74px', objectFit: 'cover', borderRadius: '6px' }}
                      />
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem', fontSize: '0.7rem' }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{att.name}</span>
                        {!isFinalized && (
                          <button
                            type="button"
                            onClick={() =>
                              setForm((p) => ({
                                ...p,
                                attachments: p.attachments.filter((_, i) => i !== idx),
                              }))
                            }
                            style={{ background: 'transparent', border: 'none', color: 'var(--status-danger)', cursor: 'pointer' }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {activeReport?.amendmentHistory?.length > 0 && (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <History size={14} />
                <span>
                  Amended {activeReport.amendmentHistory.length} time(s) · Latest reason:{' '}
                  {activeReport.amendmentHistory[activeReport.amendmentHistory.length - 1].reason}
                </span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', flexWrap: 'wrap', paddingTop: '0.3rem' }}>
              <GlassButton
                type="button"
                variant="secondary"
                leftIcon={<Printer size={15} />}
                disabled={!selectedPatient}
                onClick={() => setPreviewOpen(true)}
              >
                Preview &amp; Print A4
              </GlassButton>
              {!isFinalized ? (
                <>
                  <GlassButton
                    type="button"
                    variant="secondary"
                    leftIcon={<Save size={15} />}
                    loading={saving}
                    disabled={!selectedPatient || !selectedVisitId || isPaymentLocked}
                    onClick={() => handleSaveReport('DRAFT')}
                  >
                    Save Draft
                  </GlassButton>
                  <GlassButton
                    type="button"
                    leftIcon={<CheckCircle2 size={15} />}
                    loading={saving}
                    disabled={!selectedPatient || !selectedVisitId || isPaymentLocked}
                    onClick={() => handleSaveReport('FINALIZED')}
                  >
                    Finalize Ultrasound Report
                  </GlassButton>
                </>
              ) : (
                <GlassButton
                  type="button"
                  variant="secondary"
                  leftIcon={<FileEdit size={15} />}
                  onClick={() => {
                    setAmendReason('');
                    setAmendOpen(true);
                  }}
                >
                  Amend Finalized Report
                </GlassButton>
              )}
            </div>
          </div>
        </GlassPanel>

        {/* Patient & Recent Ultrasound Reports History */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <GlassPanel>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.75rem' }}>
              <History size={16} style={{ color: 'var(--accent-primary)' }} />
              {selectedPatient
                ? `Ultrasound History — ${selectedPatient.fullName} (${patientHistoryReports.length})`
                : `Recent Clinic Ultrasound Reports (${recentReports.length})`}
            </h3>

            {(selectedPatient ? patientHistoryReports : recentReports).length === 0 ? (
              <p style={{ fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                No saved ultrasound reports yet for this selection.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', maxHeight: '620px', overflowY: 'auto' }}>
                {(selectedPatient ? patientHistoryReports : recentReports).map((rep) => {
                  const isCurrent = activeReport?._id === rep._id;
                  return (
                    <GlassCard
                      key={rep._id}
                      style={{
                        padding: '0.75rem 0.85rem',
                        borderColor: isCurrent ? 'var(--accent-primary)' : undefined,
                        background: isCurrent ? 'rgba(6, 182, 212, 0.12)' : undefined,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: '0.5rem' }}>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: '0.88rem' }}>{rep.examinationType}</div>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            <code>{rep.reportNumber}</code> · {new Date(rep.examinationDate || rep.createdAt).toLocaleString()}
                          </div>
                          {rep.templateNameSnapshot && (
                            <div style={{ fontSize: '0.71rem', color: 'var(--accent-primary)', marginTop: '0.1rem' }}>
                              Template: {rep.templateNameSnapshot}
                            </div>
                          )}
                          {rep.reportMode && (
                            <div style={{ fontSize: '0.69rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                              Mode:{' '}
                              {rep.reportMode === 'WORD_EDITOR'
                                ? 'Option B · Word Editor'
                                : rep.reportMode === 'STRUCTURED_TEMPLATE'
                                  ? 'Option C · Structured'
                                  : 'Option A · Standard Template'}
                            </div>
                          )}
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                            {rep.patientId?.fullName || selectedPatient?.fullName || ''} · Visit {rep.visitId?.visitNumber || '—'} · Dr.{' '}
                            {rep.doctorId?.displayName || rep.doctorId?.username || 'OPD'}
                          </div>
                        </div>
                        <span
                          className="glass-sidebar__badge"
                          style={
                            rep.reportStatus === 'FINALIZED'
                              ? { background: 'var(--status-success-bg)', color: 'var(--status-success)', fontSize: '0.68rem' }
                              : { background: 'rgba(245, 158, 11, 0.16)', color: 'var(--status-warning)', fontSize: '0.68rem' }
                          }
                        >
                          {rep.reportStatus === 'DRAFT' ? 'DRAFT · Resume' : rep.reportStatus}
                        </span>
                      </div>

                      {rep.impression && (
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.4rem' }}>
                          <strong>Impression:</strong> {rep.impression}
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: '0.45rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                        <GlassButton
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            const pid = rep.patientId?._id || selectedPatient?._id;
                            const vid = rep.visitId?._id || selectedVisitId;
                            if (!embedded && pid && String(pid) !== String(selectedPatient?._id)) {
                              setSearchParams(
                                { patientId: pid, visitId: vid || '', reportId: rep._id },
                                { replace: true, state: location.state }
                              );
                              loadPatientContext(pid, vid, rep._id);
                            } else {
                              populateFormFromReport(rep);
                              setRestoredLocalDraft(false);
                              if (vid) setSelectedVisitId(vid);
                              if (!embedded) {
                                setSearchParams(
                                  { patientId: pid || '', visitId: vid || '', reportId: rep._id },
                                  { replace: true, state: location.state }
                                );
                              }
                            }
                          }}
                        >
                          {rep.reportStatus === 'DRAFT' ? 'Resume Draft' : 'Open Report'}
                        </GlassButton>
                        <GlassButton
                          size="sm"
                          variant="ghost"
                          leftIcon={<Download size={13} />}
                          onClick={() => handleDownloadPdf(rep)}
                        >
                          PDF
                        </GlassButton>
                      </div>
                    </GlassCard>
                  );
                })}
              </div>
            )}
          </GlassPanel>
        </div>
      </div>

      {/* Realistic A4 Ultrasound Report Preview Modal */}
      <UltrasoundReportPreviewModal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        reportData={previewReportObject}
        patient={selectedPatient}
        visit={activeVisitObj}
        caseReference={activeReport?.reportNumber || activeUsRequest?.requestNumber || activeVisitObj?.visitNumber || ''}
        doctorName={currentUser?.displayName || currentUser?.username || 'OPD Doctor'}
        clinicInfo={clinicInfo}
        onDownloadPdf={activeReport?._id ? () => handleDownloadPdf(activeReport) : null}
        onSaveDraft={!isFinalized ? () => handleSaveReport('DRAFT') : null}
        onFinalize={!isFinalized ? () => handleSaveReport('FINALIZED') : null}
        saving={saving}
      />

      {/* Option A ETU Standard Template Overwrite Protection Modal */}
      <GlassModal
        isOpen={Boolean(standardTemplateConfirm)}
        onClose={() => setStandardTemplateConfirm(null)}
        title="Protect Existing Ultrasound Report Content"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <GlassNotification
            type="warning"
            message={
              activeReport?._id
                ? `You currently have saved report ${activeReport.reportNumber} (${activeReport.reportStatus}) open. Loading "${standardTemplateConfirm?.name}" can replace the current draft or start a fresh report without modifying the saved record.`
                : `You already have edited ultrasound findings. Loading standard template "${standardTemplateConfirm?.name}" will overwrite your current fields.`
            }
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.55rem', flexWrap: 'wrap' }}>
            <GlassButton type="button" variant="ghost" onClick={() => setStandardTemplateConfirm(null)}>
              Cancel
            </GlassButton>
            {!isFinalized && (
              <GlassButton
                type="button"
                variant="secondary"
                onClick={() => applyStandardTemplateToEditor(standardTemplateConfirm, { startNewReport: false })}
              >
                Load into Current Draft
              </GlassButton>
            )}
            <GlassButton
              type="button"
              onClick={() => applyStandardTemplateToEditor(standardTemplateConfirm, { startNewReport: true })}
            >
              Start New Report with Template
            </GlassButton>
          </div>
        </div>
      </GlassModal>

      {/* Cross-Mode Unsaved Changes Warning Modal */}
      <GlassModal
        isOpen={Boolean(modeSwitchConfirm)}
        onClose={() => setModeSwitchConfirm(null)}
        title="Switch Reporting Mode with Unsaved Changes?"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', color: 'var(--status-warning)', fontSize: '0.9rem' }}>
            <AlertTriangle size={20} />
            <span>
              You have unsaved edits in the current mode. Switching modes keeps your current text in memory on the same report record (no duplicate report is created), or you can save a persistent draft first.
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.55rem', flexWrap: 'wrap' }}>
            <GlassButton type="button" variant="ghost" onClick={() => setModeSwitchConfirm(null)}>
              Cancel
            </GlassButton>
            <GlassButton
              type="button"
              variant="secondary"
              onClick={() => handleConfirmModeSwitch(false)}
            >
              Switch &amp; Keep in Editor
            </GlassButton>
            {!isFinalized && selectedPatient && selectedVisitId && (
              <GlassButton
                type="button"
                loading={saving}
                leftIcon={<Save size={14} />}
                onClick={() => handleConfirmModeSwitch(true)}
              >
                Save Draft &amp; Switch
              </GlassButton>
            )}
          </div>
        </div>
      </GlassModal>

      {/* Template Load Overwrite Protection Modal */}
      <GlassModal
        isOpen={Boolean(templateConfirm)}
        onClose={() => setTemplateConfirm(null)}
        title="Protect Existing Ultrasound Report Content"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <GlassNotification
            type="warning"
            message={
              activeReport?._id
                ? `You currently have saved report ${activeReport.reportNumber} (${activeReport.reportStatus}) open. Loading "${templateConfirm?.name}" as a new report preserves your existing record untouched.`
                : `You already have unsaved clinical text entered. Loading "${templateConfirm?.name}" will replace the current form structure.`
            }
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.55rem', flexWrap: 'wrap' }}>
            <GlassButton type="button" variant="ghost" onClick={() => setTemplateConfirm(null)}>
              Cancel
            </GlassButton>
            {!isFinalized && activeReport?._id && (
              <GlassButton
                type="button"
                variant="secondary"
                onClick={() => applyTemplateToEditor(templateConfirm, { startNewReport: false })}
              >
                Apply Template to Current Draft
              </GlassButton>
            )}
            <GlassButton
              type="button"
              onClick={() => applyTemplateToEditor(templateConfirm, { startNewReport: true })}
            >
              Start New Report with Template
            </GlassButton>
          </div>
        </div>
      </GlassModal>

      {/* Unsaved Changes Confirmation Modal on Back */}
      <GlassModal
        isOpen={unsavedBackOpen}
        onClose={() => setUnsavedBackOpen(false)}
        title="Unsaved Ultrasound Changes"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', color: 'var(--status-warning)', fontSize: '0.9rem' }}>
            <AlertTriangle size={20} />
            <span>
              You have unsaved changes in this ultrasound report. Save a persistent draft before returning or discard them.
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.55rem', flexWrap: 'wrap' }}>
            <GlassButton type="button" variant="ghost" onClick={() => setUnsavedBackOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton
              type="button"
              variant="danger"
              onClick={() => {
                setUnsavedBackOpen(false);
                executeBackNavigation();
              }}
            >
              Discard Changes &amp; Go Back
            </GlassButton>
            <GlassButton
              type="button"
              loading={saving}
              leftIcon={<Save size={14} />}
              onClick={async () => {
                const ok = await handleSaveReport('DRAFT');
                if (ok) {
                  setUnsavedBackOpen(false);
                  executeBackNavigation();
                }
              }}
            >
              Save Draft &amp; Go Back
            </GlassButton>
          </div>
        </div>
      </GlassModal>

      {/* Amendment Modal */}
      <GlassModal
        isOpen={amendOpen}
        onClose={() => setAmendOpen(false)}
        title={`Amend Finalized Ultrasound Report — ${activeReport?.reportNumber || ''}`}
      >
        <form onSubmit={handleAmendSubmit} className="bmc-form">
          <GlassNotification
            type="warning"
            message="Previous finalized structured findings, measurements, and impression will be preserved inside the permanent amendment history log."
          />
          {form.structuredFindings?.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '240px', overflowY: 'auto' }}>
              {form.structuredFindings.map((sec, idx) => (
                <div key={`amend-${sec.key || idx}`} className="glass-field">
                  <label className="glass-field__label">{sec.title}</label>
                  <textarea
                    rows={2}
                    className="glass-input"
                    value={sec.value}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        structuredFindings: p.structuredFindings.map((item, i) =>
                          i === idx ? { ...item, value: e.target.value } : item
                        ),
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          )}
          {reportMode === REPORT_MODES.WORD ? (
            <div className="glass-field">
              <label className="glass-field__label">Updated Word-Style Document *</label>
              <Suspense
                fallback={
                  <ClinicLoadingAnimation variant="inline" label="Loading Word-style editor" />
                }
              >
                <WordStyleUltrasoundEditor
                  value={form.richReportHtml}
                  onChange={(nextHtml) => setForm((p) => ({ ...p, richReportHtml: nextHtml }))}
                  disabled={false}
                />
              </Suspense>
            </div>
          ) : (
            <div className="glass-field">
              <label className="glass-field__label">
                {form.structuredFindings?.length > 0 ? 'Additional Notes' : 'Updated Findings *'}
              </label>
              <textarea
                rows={3}
                className="glass-input"
                required={!(form.structuredFindings?.length > 0)}
                value={form.findings}
                onChange={(e) => setForm((p) => ({ ...p, findings: e.target.value }))}
              />
            </div>
          )}
          <div className="glass-field">
            <label className="glass-field__label">
              {reportMode === REPORT_MODES.WORD ? 'Updated Impression (Optional)' : 'Updated Impression *'}
            </label>
            <textarea
              rows={2}
              className="glass-input"
              required={reportMode !== REPORT_MODES.WORD}
              value={form.impression}
              onChange={(e) => setForm((p) => ({ ...p, impression: e.target.value }))}
            />
          </div>
          <GlassInput
            label="Amendment Reason *"
            required
            placeholder="Reason for amending finalized ultrasound report..."
            value={amendReason}
            onChange={(e) => setAmendReason(e.target.value)}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.55rem' }}>
            <GlassButton type="button" variant="secondary" onClick={() => setAmendOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" loading={saving}>
              Save Amendment
            </GlassButton>
          </div>
        </form>
      </GlassModal>
      <OpdSectionPreviewModal
        isOpen={usSectionPreviewOpen}
        sectionKey="ultrasound"
        patient={selectedPatient}
        visit={patientVisits.find((v) => String(v._id) === String(selectedVisitId)) || (selectedVisitId ? { _id: selectedVisitId } : null)}
        initialData={{
          ultrasoundRequests: ultrasoundRequestsQueue.filter((r) => String(r.visitId?._id || r.visitId) === String(selectedVisitId)),
        }}
        onClose={() => setUsSectionPreviewOpen(false)}
        onNavigateRoute={(routePath) => {
          setUsSectionPreviewOpen(false);
          navigate(routePath);
        }}
      />

      {/* Prominent Payment Confirmed Approval Modal */}
      <GlassModal
        isOpen={Boolean(paidApprovalModal)}
        onClose={() => setPaidApprovalModal(null)}
        title="Ultrasound Payment Approved"
        size="md"
      >
        {paidApprovalModal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }} data-testid="ultrasound-paid-approval-modal">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span className="mrx-badge mrx-badge--success" style={{ fontSize: '0.8rem', padding: '0.32rem 0.78rem' }}>
                <CheckCircle2 size={14} /> Payment Confirmed
              </span>
              {paidApprovalModal.requestNumber && (
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 700 }}>
                  {paidApprovalModal.requestNumber}
                </span>
              )}
            </div>

            <div className="mrx-doc-meta">
              <div>
                <div className="mrx-meta-label">Patient</div>
                <div className="mrx-meta-value">
                  {paidApprovalModal.patientName} {paidApprovalModal.patientCode ? `(${paidApprovalModal.patientCode})` : ''}
                </div>
              </div>
              <div>
                <div className="mrx-meta-label">Ultrasound Service</div>
                <div className="mrx-meta-value">{paidApprovalModal.examinationType}</div>
              </div>
              <div>
                <div className="mrx-meta-label">Amount Paid</div>
                <div className="mrx-meta-value" style={{ color: '#10b981' }}>
                  {Number(paidApprovalModal.amountPaid || 0).toFixed(2)} ETB
                </div>
              </div>
              <div>
                <div className="mrx-meta-label">Payment Date &amp; Time</div>
                <div className="mrx-meta-value">
                  {paidApprovalModal.paidAt ? new Date(paidApprovalModal.paidAt).toLocaleString() : '—'}
                </div>
              </div>
              <div>
                <div className="mrx-meta-label">Transaction Reference</div>
                <div className="mrx-meta-value">{paidApprovalModal.transactionRef}</div>
              </div>
              <div>
                <div className="mrx-meta-label">Receptionist / Operator</div>
                <div className="mrx-meta-value">{paidApprovalModal.operatorName}</div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.55rem' }}>
              <GlassButton variant="secondary" onClick={() => setPaidApprovalModal(null)}>
                Close
              </GlassButton>
              <GlassButton
                variant="primary"
                leftIcon={<ScanLine size={15} />}
                data-testid="proceed-ultrasound-exam-btn"
                onClick={async () => {
                  const reqId = paidApprovalModal.ultrasoundRequestId;
                  if (reqId) {
                    setSelectedUltrasoundRequestId(reqId);
                    if (typeof opdService.startUltrasoundRequest === 'function') {
                      try {
                        await opdService.startUltrasoundRequest(reqId);
                        await refreshUltrasoundQueue();
                      } catch (err) {
                        setFeedback({
                          type: 'danger',
                          message: err.response?.data?.message || 'Payment verification failed on server.',
                        });
                        setPaidApprovalModal(null);
                        return;
                      }
                    }
                  }
                  setPaidApprovalModal(null);
                  setFeedback({
                    type: 'success',
                    message: 'Payment verified. You may now proceed with the ultrasound examination.',
                  });
                }}
              >
                Proceed to Ultrasound Examination
              </GlassButton>
            </div>
          </div>
        )}
      </GlassModal>
    </WrapperComponent>
  );
}
