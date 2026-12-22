import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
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
  FileSpreadsheet,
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
import { opdService } from '../../services/opd.service';
import { receptionService } from '../../services/reception.service';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { useTransferSuccess } from '../../context/TransferSuccessContext';

const CUSTOM_EXAM_OPTION = '__CUSTOM_ULTRASOUND__';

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
  templateId: '',
  templateNameSnapshot: '',
  templateVersionSnapshot: null,
  reportTitle: '',
  examinationType: 'Abdominal Ultrasound',
  customExaminationType: '',
  examinationDate: '',
  clinicalIndication: '',
  technique: '',
  structuredFindings: [],
  measurements: [],
  findings: '',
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
    templateId: f.templateId || '',
    reportTitle: f.reportTitle || '',
    examinationType: f.examinationType || '',
    customExaminationType: f.customExaminationType || '',
    clinicalIndication: f.clinicalIndication || '',
    technique: f.technique || '',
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
    impression: f.impression || '',
    recommendations: f.recommendations || '',
    attachmentsCount: (f.attachments || []).length,
  });

const hasFormClinicalContent = (f) => {
  if (!f) return false;
  if (
    f.clinicalIndication?.trim() ||
    f.technique?.trim() ||
    f.findings?.trim() ||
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

export default function OpdUltrasoundPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useAuth();
  const currentUser = auth?.user;
  const socketCtx = useSocket();
  const { showTransferSuccess } = useTransferSuccess();

  const [examTypes, setExamTypes] = useState(DEFAULT_EXAM_TYPES);
  const [clinicInfo, setClinicInfo] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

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

  const isFinalized = activeReport?.reportStatus === 'FINALIZED';

  const commitBaselineSnapshot = useCallback((nextForm) => {
    savedSnapshotRef.current = serializeDirtyForm(nextForm);
  }, []);

  useEffect(() => {
    if (!savedSnapshotRef.current) {
      savedSnapshotRef.current = serializeDirtyForm(form);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const isDirty = useMemo(() => {
    if (isFinalized) return false;
    return serializeDirtyForm(form) !== savedSnapshotRef.current;
  }, [form, isFinalized]);

  const resolvedExamType =
    form.examinationType === CUSTOM_EXAM_OPTION
      ? form.customExaminationType.trim()
      : form.examinationType;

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
      const extraNotes =
        structuredList.length > 0 && rawFindings === compiledSummary ? '' : report.findings || '';

      const nextForm = {
        ...EMPTY_FORM,
        templateId: report.templateId || '',
        templateNameSnapshot: report.templateNameSnapshot || '',
        templateVersionSnapshot: report.templateVersionSnapshot || null,
        reportTitle: report.reportTitle || '',
        examinationType: inList ? report.examinationType : CUSTOM_EXAM_OPTION,
        customExaminationType: inList ? '' : report.examinationType || '',
        examinationDate: toLocalDatetimeInput(report.examinationDate || report.createdAt),
        clinicalIndication: report.clinicalIndication || '',
        technique: report.technique || '',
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
            return;
          }
          const fetched = await opdService.getUltrasoundReportById(preferredReportId).catch(() => null);
          if (fetched) {
            populateFormFromReport(fetched, availableTypes);
            return;
          }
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
        opdService.getQueue().catch(() => []),
        opdService.listUltrasoundReports({ limit: 15 }).catch(() => []),
        typeof opdService.listUltrasoundRequests === 'function'
          ? opdService.listUltrasoundRequests({ limit: 25 }).catch(() => [])
          : Promise.resolve([]),
      ]);

      const finalTypes = meta?.types?.length ? meta.types : examTypes;
      if (meta?.types?.length) {
        setExamTypes(meta.types);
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
  }, [findTemplateForExam, loadPatientContext, searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    loadInitial();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
    socket.on('ultrasound:paid', refreshQueue);
    socket.on('ultrasound:requested', refreshQueue);
    socket.on('payment:confirmed', refreshQueue);
    return () => {
      socket.off('ultrasound:paid', refreshQueue);
      socket.off('ultrasound:requested', refreshQueue);
      socket.off('payment:confirmed', refreshQueue);
    };
  }, [socketCtx?.socket, refreshUltrasoundQueue]);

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

  const isPaymentLocked = Boolean(
    activeUsRequest && activeUsRequest.paymentStatus !== 'PAID' && activeUsRequest.status !== 'CANCELLED'
  );

  const handleQuickSendUsPayment = async () => {
    if (!selectedVisitId || saving || typeof opdService.createUltrasoundRequest !== 'function') return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await opdService.createUltrasoundRequest({
        visitId: selectedVisitId,
        examinationType: resolvedExamType || form.examinationType || 'Abdominal Ultrasound',
        clinicalIndication: form.clinicalIndication || '',
        priority: 'ROUTINE',
      });
      setSelectedUltrasoundRequestId(res.ultrasoundRequest?._id || '');
      const updatedQueue = await opdService.listUltrasoundRequests({ limit: 25 }).catch(() => []);
      setUltrasoundRequestsQueue(Array.isArray(updatedQueue) ? updatedQueue : []);
      setFeedback({
        type: 'success',
        message: `Ultrasound request ${res.ultrasoundRequest?.requestNumber || ''} (500.00 ETB) sent to Reception Cashier.`,
      });
      showTransferSuccess({
        title: 'PATIENT SENT TO RECEPTION FOR ULTRASOUND PAYMENT SUCCESSFULLY!',
        description: '500.00 ETB ultrasound invoice transferred to Reception Cashier. Examination unlocks after payment.',
        meta: [
          ...(res.ultrasoundRequest?.requestNumber
            ? [{ label: 'Request', value: res.ultrasoundRequest.requestNumber }]
            : []),
          { label: 'Fee', value: '500.00 ETB' },
        ],
        dedupeKey: `opd-us-quick:${res.ultrasoundRequest?._id || selectedVisitId}`,
      });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to send patient for ultrasound payment.',
      });
    } finally {
      setSaving(false);
    }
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
    const fresh = {
      ...EMPTY_FORM,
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

    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        ultrasoundRequestId: selectedUltrasoundRequestId || activeReport?.ultrasoundRequestId || null,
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
        findings: form.findings,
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
      setPreviewOpen(false);
      setSearchParams(
        {
          patientId: selectedPatient._id,
          visitId: selectedVisitId,
          reportId: saved._id,
          ...(selectedUltrasoundRequestId ? { ultrasoundRequestId: selectedUltrasoundRequestId } : {}),
        },
        { replace: true, state: location.state }
      );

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
      const updated = await opdService.amendUltrasoundReport(activeReport._id, {
        reason: amendReason.trim(),
        reportTitle: form.reportTitle,
        examinationType: resolvedExamType,
        clinicalIndication: form.clinicalIndication,
        technique: form.technique,
        structuredFindings: form.structuredFindings,
        measurements: form.measurements,
        findings: form.findings,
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
      reportNumber: activeReport?.reportNumber || 'Draft (Unsaved)',
      reportTitle: form.reportTitle || `${resolvedExamType || 'ULTRASOUND'} REPORT`,
      templateNameSnapshot: form.templateNameSnapshot,
      examinationType: resolvedExamType,
      examinationDate: form.examinationDate
        ? new Date(form.examinationDate).toISOString()
        : new Date().toISOString(),
      clinicalIndication: form.clinicalIndication,
      technique: form.technique,
      structuredFindings: form.structuredFindings || [],
      measurements: form.measurements || [],
      findings: form.findings,
      impression: form.impression,
      recommendations: form.recommendations,
      attachments: form.attachments || [],
      reportStatus: activeReport?.reportStatus || 'DRAFT',
      version: activeReport?.version || 1,
    }),
    [activeReport, form, resolvedExamType]
  );

  return (
    <PageContent>
      {/* Top-left Back Navigation Bar */}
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

        {isDirty && (
          <span
            className="glass-sidebar__badge"
            style={{ background: 'rgba(245, 158, 11, 0.16)', color: 'var(--status-warning)' }}
          >
            Unsaved Draft Changes
          </span>
        )}
      </div>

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

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      {/* Paid & Pending Ultrasound Examination Queue (500 ETB Workflow) */}
      {(queueDateFilter.preset !== 'ALL' ||
        ultrasoundRequestsQueue.filter((r) => !['COMPLETED', 'REPORT_FINALIZED', 'CANCELLED'].includes(r.status)).length > 0) && (
        <GlassPanel>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.7rem' }}>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 800 }}>
              Ultrasound Examination Queue (500.00 ETB Paid Ready for Examination)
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
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.65rem' }}>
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
                        {req.examinationType} · <code>{req.requestNumber}</code> · {Number(req.feeAmount || 500).toFixed(2)} ETB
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
                          {isPaid ? '500.00 ETB PAID' : 'AWAITING_PAYMENT'}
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
                        setForm((prev) => ({
                          ...prev,
                          examinationType: examTypes.includes(req.examinationType) ? req.examinationType : prev.examinationType,
                          clinicalIndication: req.clinicalIndication || prev.clinicalIndication,
                        }));
                        setSearchParams(
                          { patientId: pid, visitId: vid, ultrasoundRequestId: req._id },
                          { replace: true, state: location.state }
                        );
                        loadPatientContext(pid, vid, '', examTypes);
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

      {isPaymentLocked && (
        <GlassNotification
          type="warning"
          title="Waiting for 500.00 ETB Reception Payment"
          message={`Request ${activeUsRequest?.requestNumber || ''} (${activeUsRequest?.examinationType || 'Ultrasound'}) is AWAITING_PAYMENT. Examination and report finalization are locked until Reception confirms 500.00 ETB payment.`}
        />
      )}

      {!activeUsRequest && selectedPatient && selectedVisitId && !isFinalized && currentUser?.role === 'OPD_DOCTOR' && (
        <GlassNotification
          type="info"
          title="Ultrasound Payment Authorization"
          message="Send the patient to Reception Cashier to collect the fixed 500.00 ETB ultrasound fee before examination proceeds."
          action={{
            label: 'Send Patient to Reception for Ultrasound Payment',
            onClick: handleQuickSendUsPayment,
          }}
        />
      )}

      {/* Patient Selection & Queue Picker */}
      <GlassPanel>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '0.85rem', alignItems: 'end' }}>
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

      {/* Main Two-Column Ultrasound Form & Chronological History */}
      <div className="us-main-grid">
        {/* Ultrasound Report Entry Form */}
        <GlassPanel elevated>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.9rem' }}>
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
                Preview Report
              </GlassButton>
              {activeReport?._id && (
                <GlassButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  leftIcon={<Download size={14} />}
                  onClick={() => handleDownloadPdf(activeReport)}
                >
                  Print / PDF
                </GlassButton>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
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
                leftIcon={<Eye size={15} />}
                disabled={!selectedPatient}
                onClick={() => setPreviewOpen(true)}
              >
                Preview Report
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
                            if (pid && String(pid) !== String(selectedPatient?._id)) {
                              setSearchParams(
                                { patientId: pid, visitId: vid || '', reportId: rep._id },
                                { replace: true, state: location.state }
                              );
                              loadPatientContext(pid, vid, rep._id);
                            } else {
                              populateFormFromReport(rep);
                              if (vid) setSelectedVisitId(vid);
                              setSearchParams(
                                { patientId: pid || '', visitId: vid || '', reportId: rep._id },
                                { replace: true, state: location.state }
                              );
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
        doctorName={currentUser?.displayName || currentUser?.username || 'OPD Doctor'}
        clinicInfo={clinicInfo}
        onDownloadPdf={activeReport?._id ? () => handleDownloadPdf(activeReport) : null}
        onSaveDraft={!isFinalized ? () => handleSaveReport('DRAFT') : null}
        onFinalize={!isFinalized ? () => handleSaveReport('FINALIZED') : null}
        saving={saving}
      />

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
        <form onSubmit={handleAmendSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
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
          <div className="glass-field">
            <label className="glass-field__label">Updated Impression *</label>
            <textarea
              rows={2}
              className="glass-input"
              required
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
    </PageContent>
  );
}
