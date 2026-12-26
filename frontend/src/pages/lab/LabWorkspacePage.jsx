import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  Lock,
  ShieldCheck,
  TestTube2,
  Microscope,
  CheckCircle2,
  Download,
  ArrowLeft,
  AlertTriangle,
  Save,
  Send,
  History,
  FileEdit,
  Eye,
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
} from '../../components/glass';
import { labService } from '../../services/lab.service';
import { normalizeOpdDoctors } from '../../hooks/useOpdDoctors';
import RecipientSelect from '../../components/common/RecipientSelect';
import { transferService } from '../../services/transfer.service';
import TransferReasonHighlight from '../../components/common/TransferReasonHighlight';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { useTransferSuccess } from '../../context/TransferSuccessContext';
import {
  LAB_FLAG_OPTIONS,
  computeClientFlag,
  getLabFlagMeta,
  resolvePatientReferenceRange,
} from '../../utils/labFlags';
import {
  CLINICAL_INTERPRETATION_DISCLAIMER,
  inferInterpretationMode,
  getDefaultWholeTestInterpretationTemplates,
  getDefaultParameterInterpretationTemplates,
} from '../../utils/labInterpretationDefaults';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import PatientHistoryModal from '../../components/common/PatientHistoryModal';
import StructuredInterpretationCard from '../../components/lab/StructuredInterpretationCard';

export default function LabWorkspacePage() {
  const { requestId } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const auth = useAuth();
  const socketCtx = useSocket();
  const currentUser = auth?.user;
  const { showTransferSuccess } = useTransferSuccess();

  const [details, setDetails] = useState(null);
  const [opdDoctors, setOpdDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [sampleType, setSampleType] = useState('BLOOD');
  const [sampleNotes, setSampleNotes] = useState('');
  const [itemForms, setItemForms] = useState({});
  const [draftStatuses, setDraftStatuses] = useState({});
  const [generatingItemId, setGeneratingItemId] = useState('');

  // Final report recipient selector
  const [recipientMode, setRecipientMode] = useState('ALL');
  const [selectedDoctorIds, setSelectedDoctorIds] = useState([]);
  const [recipientPick, setRecipientPick] = useState({
    value: '',
    mode: '',
    userId: null,
    label: '',
  });

  // Authorized amendment modal & transparent pre-finalization review modal
  const [amendTargetItem, setAmendTargetItem] = useState(null);
  const [amendReason, setAmendReason] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [visitTransfer, setVisitTransfer] = useState(null);

  const autoSaveTimersRef = useRef({});
  const itemFormsRef = useRef({});
  const detailsRef = useRef(null);
  const dirtyItemIdsRef = useRef(new Set());
  const loadSeqRef = useRef(0);
  const recipientTouchedRef = useRef(false);

  useEffect(() => {
    itemFormsRef.current = itemForms;
  }, [itemForms]);

  useEffect(() => {
    detailsRef.current = details;
  }, [details]);

  // Immediately clear stale request/patient state whenever switching Lab requests
  useEffect(() => {
    setDetails(null);
    setVisitTransfer(null);
    setItemForms({});
    setDraftStatuses({});
    setFeedback(null);
    setReviewOpen(false);
    setHistoryModalOpen(false);
    dirtyItemIdsRef.current.clear();
    recipientTouchedRef.current = false;
  }, [requestId]);

  // Load latest transfer event for this visit so receiving Lab staff immediately see transfer reason
  useEffect(() => {
    const vId = details?.visitId?._id || details?.visitId;
    if (!vId || typeof transferService?.getLatestTransferForVisit !== 'function') return undefined;
    let cancelled = false;
    transferService
      .getLatestTransferForVisit(vId)
      .then((tr) => {
        if (!cancelled) setVisitTransfer(tr || null);
      })
      .catch(() => {
        if (!cancelled) setVisitTransfer(null);
      });
    return () => {
      cancelled = true;
    };
  }, [details?.visitId]);

  useEffect(
    () => () => {
      Object.values(autoSaveTimersRef.current).forEach((timerId) => {
        if (timerId) window.clearTimeout(timerId);
      });
    },
    []
  );

  const loadDetails = useCallback(async ({ preserveUnsavedExceptId = null, forceResetDirty = false, silent = false } = {}) => {
    if (!requestId) return;
    const reqSeq = ++loadSeqRef.current;
    if (!silent) setLoading(true);
    try {
      const [data, doctors] = await Promise.all([
        labService.getRequestDetails(requestId),
        typeof labService.getOpdDoctors === 'function'
          ? labService.getOpdDoctors().catch(() => [])
          : Promise.resolve([]),
      ]);
      if (reqSeq !== loadSeqRef.current) return;
      setDetails(data);
      setOpdDoctors(normalizeOpdDoctors(doctors || []));

      const firstLabItem = (data.items || []).find((i) => i.departmentTypeSnapshot !== 'RADIOLOGY');
      const firstSampleType =
        data.defaultSampleType ||
        firstLabItem?.effectiveSampleType ||
        firstLabItem?.sampleTypeSnapshot ||
        firstLabItem?.testTypeId?.sampleType ||
        data.items?.[0]?.effectiveSampleType ||
        data.items?.[0]?.testTypeId?.sampleType ||
        'BLOOD';
      setSampleType(firstSampleType);

      if (forceResetDirty || !recipientTouchedRef.current) {
        if (data.reportRecipientMode) {
          setRecipientMode(data.reportRecipientMode);
        }
        if (data.deliveredToDoctorIds?.length) {
          setSelectedDoctorIds(data.deliveredToDoctorIds.map((d) => d._id || d));
        } else if (data.orderedByDoctorId?._id) {
          setSelectedDoctorIds([data.orderedByDoctorId._id]);
        }
      }

      if (forceResetDirty) {
        dirtyItemIdsRef.current.clear();
      }

      setItemForms((prev) => {
        const nextForms = {};
        for (const item of data.items || []) {
          const isDirtyProtected = !forceResetDirty && dirtyItemIdsRef.current.has(item._id) && prev[item._id];
          const isPreserved = preserveUnsavedExceptId && item._id !== preserveUnsavedExceptId && prev[item._id];
          if ((isDirtyProtected || isPreserved) && prev[item._id]) {
            nextForms[item._id] = prev[item._id];
            continue;
          }
          const existing = item.result;
          const templates = item.testTypeId?.parameterTemplates || [];
          const templateByKey = new Map(templates.map((tpl) => [tpl.key, tpl]));

          const patientObj = data.patientId;
          const params =
            existing?.parameters?.length > 0
              ? existing.parameters.map((ep) => {
                  const tpl = templateByKey.get(ep.key);
                  const eff = resolvePatientReferenceRange(tpl, patientObj);
                  const val = ep.value ?? '';
                  return {
                    ...ep,
                    referenceRange: ep.referenceRange || eff?.referenceRangeText || tpl?.referenceRangeText || '',
                    minNormal: eff?.minNormal ?? tpl?.minNormal ?? ep.minNormal,
                    maxNormal: eff?.maxNormal ?? tpl?.maxNormal ?? ep.maxNormal,
                    criticalMin: eff?.criticalMin ?? tpl?.criticalMin ?? ep.criticalMin,
                    criticalMax: eff?.criticalMax ?? tpl?.criticalMax ?? ep.criticalMax,
                    sexRanges: tpl?.sexRanges || ep.sexRanges || [],
                    interpretationTemplates: tpl?.interpretationTemplates || ep.interpretationTemplates || {},
                    interpretation: ep.interpretation || '',
                    inputType: tpl?.inputType ?? ep.inputType,
                    flag: val === '' ? 'PENDING' : ep.flag || 'PENDING',
                  };
                })
              : templates.length > 0
              ? templates.map((tpl) => {
                  const eff = resolvePatientReferenceRange(tpl, patientObj);
                  return {
                    key: tpl.key,
                    label: tpl.labelEn,
                    value: '',
                    unit: tpl.unit || '',
                    referenceRange: eff?.referenceRangeText || tpl.referenceRangeText || '',
                    flag: 'PENDING',
                    comment: '',
                    interpretation: '',
                    interpretationTemplates: tpl.interpretationTemplates || {},
                    minNormal: eff?.minNormal ?? tpl.minNormal,
                    maxNormal: eff?.maxNormal ?? tpl.maxNormal,
                    criticalMin: eff?.criticalMin ?? tpl.criticalMin,
                    criticalMax: eff?.criticalMax ?? tpl.criticalMax,
                    sexRanges: tpl.sexRanges || [],
                    inputType: tpl.inputType,
                  };
                })
              : [
                  {
                    key: 'result',
                    label: item.testNameSnapshotEn,
                    value: '',
                    unit: '',
                    referenceRange: '',
                    flag: 'PENDING',
                    comment: '',
                    interpretation: '',
                  },
                ];

          nextForms[item._id] = {
            parameters: params,
            interpretation: existing?.interpretation || '',
            structuredInterpretation: existing?.structuredInterpretation || null,
            examinationType: existing?.examinationType || item.testNameSnapshotEn,
            clinicalIndication: existing?.clinicalIndication || data.clinicalNotes || '',
            technique: existing?.technique || '',
            radiologyFindings: existing?.radiologyFindings || '',
            impression: existing?.impression || '',
            recommendations: existing?.recommendations || '',
            limitations: existing?.limitations || '',
            version: existing?.version || null,
            resultStatus: existing?.resultStatus || 'NOT_ENTERED',
            lastSavedAt: existing?.lastSavedAt || existing?.updatedAt || null,
            enteredByName: existing?.enteredBy?.displayName || existing?.enteredBy?.username || '',
            lastModifiedByName:
              existing?.lastModifiedBy?.displayName ||
              existing?.lastModifiedBy?.username ||
              existing?.enteredBy?.displayName ||
              '',
          };
        }
        return nextForms;
      });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load test request.',
      });
    } finally {
      if (reqSeq === loadSeqRef.current && !silent) setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;

    const handlePaymentConfirmed = (payload = {}) => {
      const current = detailsRef.current;
      const currentInvoiceId = current?.invoiceId?._id || current?.invoiceId;
      const currentVisitId = current?.visitId?._id || current?.visitId;
      const matchesRequest =
        (payload?.labRequestId && String(payload.labRequestId) === String(requestId)) ||
        (payload?.invoiceId && currentInvoiceId && String(payload.invoiceId) === String(currentInvoiceId)) ||
        (!payload?.labRequestId &&
          !payload?.invoiceId &&
          payload?.visitId &&
          currentVisitId &&
          String(payload.visitId) === String(currentVisitId));

      if (!matchesRequest) return;

      const status = String(payload?.status || payload?.paymentStatus || '').toUpperCase();
      if (status === 'PAID') {
        setDetails((prev) => {
          if (!prev) return prev;
          const nextWorkflow = ['REQUESTED', 'AWAITING_PAYMENT'].includes(prev.workflowStatus)
            ? 'PAYMENT_CONFIRMED'
            : prev.workflowStatus;
          return {
            ...prev,
            paymentStatus: 'PAID',
            workflowStatus: nextWorkflow,
            invoiceId:
              prev.invoiceId && typeof prev.invoiceId === 'object'
                ? { ...prev.invoiceId, status: 'PAID', balanceAmount: 0 }
                : prev.invoiceId,
          };
        });
      }
      loadDetails({ silent: true });
    };

    const handleQueueUpdated = (payload = {}) => {
      const currentVisitId = detailsRef.current?.visitId?._id || detailsRef.current?.visitId;
      if (
        (payload?.labRequestId && String(payload.labRequestId) === String(requestId)) ||
        (payload?.visitId && currentVisitId && String(payload.visitId) === String(currentVisitId))
      ) {
        loadDetails({ silent: true });
      }
    };

    socket.on('payment:confirmed', handlePaymentConfirmed);
    socket.on('queue:updated', handleQueueUpdated);
    return () => {
      socket.off('payment:confirmed', handlePaymentConfirmed);
      socket.off('queue:updated', handleQueueUpdated);
    };
  }, [socketCtx?.socket, requestId, loadDetails]);

  useEffect(() => {
    if ((socketCtx?.reconnectCount || 0) > 0) {
      loadDetails({ silent: true });
    }
  }, [socketCtx?.reconnectCount, loadDetails]);

  useEffect(() => {
    if (socketCtx?.connected) return undefined;
    if (!details || details.paymentStatus === 'PAID') return undefined;
    const timer = window.setInterval(() => {
      loadDetails({ silent: true });
    }, 6000);
    return () => window.clearInterval(timer);
  }, [socketCtx?.connected, details?.paymentStatus, details?._id, loadDetails]);

  const persistItemDraft = useCallback(
    async (item, { isAutoSave = false, manageSubmitting = true } = {}) => {
      const form = itemFormsRef.current[item._id];
      if (!form) return null;

      setDraftStatuses((prev) => ({
        ...prev,
        [item._id]: { state: 'saving', text: isAutoSave ? 'Auto-saving draft...' : 'Saving draft...' },
      }));
      if (!isAutoSave && manageSubmitting) setSubmitting(true);

      try {
        const isRadiology = item.departmentTypeSnapshot === 'RADIOLOGY';
        const payload = isRadiology
          ? {
              labRequestItemId: item._id,
              expectedVersion: form.version || undefined,
              isAutoSave,
              examinationType: form.examinationType,
              clinicalIndication: form.clinicalIndication,
              technique: form.technique || '',
              radiologyFindings: form.radiologyFindings,
              impression: form.impression,
              recommendations: form.recommendations,
              limitations: form.limitations || '',
              structuredInterpretation: form.structuredInterpretation || null,
            }
          : {
              labRequestItemId: item._id,
              expectedVersion: form.version || undefined,
              isAutoSave,
              parameters: form.parameters.map((p) => ({
                key: p.key,
                label: p.label,
                value: p.value ?? '',
                unit: p.unit || '',
                referenceRange: p.referenceRange || '',
                flag: p.flag || 'PENDING',
                comment: p.comment || '',
                interpretation: p.interpretation || '',
              })),
              interpretation: form.interpretation || '',
              structuredInterpretation: form.structuredInterpretation || null,
            };

        const saved = await labService.saveResult(requestId, payload);
        dirtyItemIdsRef.current.delete(item._id);
        const savedAt = saved.lastSavedAt || saved.updatedAt || new Date().toISOString();
        const modName =
          saved.lastModifiedBy?.displayName ||
          saved.lastModifiedBy?.username ||
          saved.enteredBy?.displayName ||
          '';

        setItemForms((prev) => ({
          ...prev,
          [item._id]: prev[item._id]
            ? {
                ...prev[item._id],
                version: saved.version,
                resultStatus: saved.resultStatus,
                lastSavedAt: savedAt,
                enteredByName:
                  prev[item._id].enteredByName ||
                  saved.enteredBy?.displayName ||
                  saved.enteredBy?.username ||
                  '',
                lastModifiedByName: modName,
              }
            : prev[item._id],
        }));

        setDetails((prev) =>
          prev
            ? {
                ...prev,
                workflowStatus:
                  prev.workflowStatus === 'SAMPLE_COLLECTED' || prev.workflowStatus === 'PAYMENT_CONFIRMED'
                    ? 'IN_TESTING'
                    : prev.workflowStatus,
                items: (prev.items || []).map((it) =>
                  it._id === item._id ? { ...it, result: saved } : it
                ),
              }
            : prev
        );

        setDraftStatuses((prev) => ({
          ...prev,
          [item._id]: {
            state: 'saved',
            text: `Saved at ${new Date(savedAt).toLocaleTimeString()} · v${saved.version}`,
          },
        }));

        if (!isAutoSave) {
          setFeedback({
            type: 'success',
            message: `Draft saved persistently for ${item.testNameSnapshotEn} (v${saved.version}).`,
          });
        }
        return saved;
      } catch (err) {
        const msg = err.response?.data?.message || 'Failed to save result draft.';
        const isConflict = err.response?.data?.errorCode === 'DRAFT_CONFLICT';
        setDraftStatuses((prev) => ({
          ...prev,
          [item._id]: {
            state: 'error',
            isConflict,
            text: msg,
          },
        }));
        if (!isAutoSave || isConflict) {
          setFeedback({ type: 'danger', message: msg });
        }
        return null;
      } finally {
        if (!isAutoSave && manageSubmitting) setSubmitting(false);
      }
    },
    [requestId]
  );

  const scheduleAutoSave = useCallback(
    (item) => {
      const currentDetails = detailsRef.current;
      if (!currentDetails) return;
      const paid = currentDetails.invoiceId?.status === 'PAID' || currentDetails.paymentStatus === 'PAID';
      const finalized = currentDetails.workflowStatus === 'RESULTS_READY';
      const canEdit =
        paid &&
        !finalized &&
        (['SAMPLE_COLLECTED', 'IN_TESTING'].includes(currentDetails.workflowStatus) ||
          (item.departmentTypeSnapshot === 'RADIOLOGY' &&
            currentDetails.workflowStatus === 'PAYMENT_CONFIRMED'));
      if (!canEdit) return;

      if (autoSaveTimersRef.current[item._id]) {
        window.clearTimeout(autoSaveTimersRef.current[item._id]);
      }
      setDraftStatuses((prev) => ({
        ...prev,
        [item._id]: { state: 'pending', text: 'Unsaved edits (auto-saving...)' },
      }));
      autoSaveTimersRef.current[item._id] = window.setTimeout(() => {
        persistItemDraft(item, { isAutoSave: true });
      }, 1200);
    },
    [persistItemDraft]
  );

  const updateItemForm = (item, updater) => {
    dirtyItemIdsRef.current.add(item._id);
    setItemForms((prev) => {
      const updated = {
        ...prev,
        [item._id]: typeof updater === 'function' ? updater(prev[item._id]) : updater,
      };
      itemFormsRef.current = updated;
      return updated;
    });
    scheduleAutoSave(item);
  };

  const handleCollectSample = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await labService.collectSample(requestId, { sampleType, sampleNotes });
      recipientTouchedRef.current = false;
      await loadDetails({ forceResetDirty: true });
      setFeedback({ type: 'success', message: 'Sample collected successfully.' });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Sample collection blocked.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartTesting = async () => {
    setSubmitting(true);
    try {
      await labService.startTesting(requestId);
      recipientTouchedRef.current = false;
      await loadDetails({ forceResetDirty: true });
      setFeedback({ type: 'success', message: 'Testing started.' });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Cannot start testing.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinalize = async () => {
    if (recipientMode === 'SELECTED' && selectedDoctorIds.length === 0) {
      setFeedback({
        type: 'danger',
        message: 'Select at least one OPD Doctor recipient, or choose All Active OPD Doctors.',
      });
      return;
    }

    // Flush any pending debounce timers and save dirty drafts before finalizing
    Object.values(autoSaveTimersRef.current).forEach((timerId) => {
      if (timerId) window.clearTimeout(timerId);
    });

    setSubmitting(true);
    try {
      for (const item of detailsRef.current?.items || details?.items || []) {
        const status = draftStatuses[item._id];
        if (!item.result || dirtyItemIdsRef.current.has(item._id) || status?.state === 'pending') {
          const saved = await persistItemDraft(item, {
            isAutoSave: false,
            manageSubmitting: false,
          });
          if (!saved) return;
        }
      }

      const res = await labService.finalizeReport(requestId, {
        recipientMode,
        recipientUserId:
          ['RETURN_TO_SENDER', 'DEFAULT_ADMIN', 'SPECIFIC_USER'].includes(recipientMode)
            ? recipientPick.userId || selectedDoctorIds[0] || null
            : null,
        recipientDoctorIds: recipientMode === 'SELECTED' ? selectedDoctorIds : [],
      });
      setFeedback({
        type: 'success',
        message:
          res.message ||
          res.labRequest?.deliverySummaryText ||
          'Report finalized and delivered to selected OPD recipients.',
      });
      showTransferSuccess({
        title: 'LABORATORY REPORT SENT TO OPD SUCCESSFULLY!',
        description:
          res.labRequest?.deliverySummaryText ||
          'Successfully transferred finalized report to OPD Doctor/Admin.',
        meta: [
          ...(details?.requestNumber ? [{ label: 'Request', value: details.requestNumber }] : []),
          ...(details?.patientId?.fullName ? [{ label: 'Patient', value: details.patientId.fullName }] : []),
        ],
        dedupeKey: `lab-finalize:${requestId}`,
      });
      setReviewOpen(false);
      recipientTouchedRef.current = false;
      await loadDetails({ forceResetDirty: true });
    } catch (err) {
      setReviewOpen(false);
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Cannot finalize report.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateStructuredInterpretation = async (item) => {
    const form = itemFormsRef.current[item._id];
    if (!form) return;
    setGeneratingItemId(item._id);
    setFeedback(null);
    try {
      const isRadiology = item.departmentTypeSnapshot === 'RADIOLOGY';
      const generated = await labService.generateInterpretation(requestId, {
        labRequestItemId: item._id,
        parameters: isRadiology
          ? []
          : (form.parameters || []).map((p) => ({
              key: p.key,
              label: p.label,
              value: p.value ?? '',
              unit: p.unit || '',
              referenceRange: p.referenceRange || '',
              flag: p.flag || 'PENDING',
              inputType: p.inputType,
            })),
        examinationType: form.examinationType || '',
        clinicalIndication: form.clinicalIndication || '',
        technique: form.technique || '',
        radiologyFindings: form.radiologyFindings || '',
        impression: form.impression || '',
        recommendations: form.recommendations || '',
        limitations: form.limitations || '',
      });

      updateItemForm(item, (cur) => {
        const nextParams =
          generated.mode === 'PER_PARAMETER' && Array.isArray(generated.parameterInterpretations)
            ? cur.parameters.map((p) => {
                const match = generated.parameterInterpretations.find((gi) => gi.key === p.key);
                const evalMatch = generated.evaluatedParameters?.find((ep) => ep.key === p.key);
                return {
                  ...p,
                  flag: evalMatch?.flag || p.flag,
                  interpretation: match?.interpretation || p.interpretation || '',
                };
              })
            : cur.parameters.map((p) => {
                const evalMatch = generated.evaluatedParameters?.find((ep) => ep.key === p.key);
                return {
                  ...p,
                  flag: evalMatch?.flag || p.flag,
                  interpretation: '',
                };
              });

        return {
          ...cur,
          parameters: nextParams,
          structuredInterpretation: generated,
          interpretation:
            generated.mode === 'WHOLE_TEST'
              ? generated.formattedText || cur.interpretation
              : cur.interpretation,
        };
      });

      setFeedback({
        type: generated.warnings?.length ? 'warning' : 'success',
        message: generated.warnings?.length
          ? `Structured draft generated with ${generated.warnings.length} clinical warning(s). Review carefully before saving/finalizing.`
          : 'Structured clinical interpretation draft generated. Review and edit before finalizing.',
      });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to generate structured interpretation.',
      });
    } finally {
      setGeneratingItemId('');
    }
  };

  const handleOpenReviewPopup = () => {
    if (recipientMode === 'SELECTED' && selectedDoctorIds.length === 0) {
      setFeedback({
        type: 'danger',
        message: 'Select at least one OPD Doctor recipient, or choose All Active OPD Doctors.',
      });
      return;
    }
    setReviewOpen(true);
  };

  const reviewSummary = useMemo(() => {
    const counts = { critical: 0, high: 0, low: 0, normal: 0, pending: 0 };
    for (const item of details?.items || []) {
      const form = itemForms[item._id];
      if (!form || item.departmentTypeSnapshot === 'RADIOLOGY') continue;
      for (const p of form.parameters || []) {
        const f = String(p.flag || 'PENDING').toUpperCase();
        if (f === 'CRITICAL_HIGH' || f === 'CRITICAL_LOW' || f === 'CRITICAL') counts.critical += 1;
        else if (f === 'HIGH') counts.high += 1;
        else if (f === 'LOW') counts.low += 1;
        else if (f === 'NORMAL') counts.normal += 1;
        else counts.pending += 1;
      }
    }
    return counts;
  }, [details?.items, itemForms]);

  const handleAmendSubmit = async (e) => {
    e.preventDefault();
    if (!amendTargetItem || !amendReason.trim()) return;
    const form = itemForms[amendTargetItem._id];
    if (!form) return;

    setSubmitting(true);
    try {
      const isRadiology = amendTargetItem.departmentTypeSnapshot === 'RADIOLOGY';
      const payload = isRadiology
        ? {
            labRequestItemId: amendTargetItem._id,
            reason: amendReason.trim(),
            examinationType: form.examinationType,
            clinicalIndication: form.clinicalIndication,
            radiologyFindings: form.radiologyFindings,
            impression: form.impression,
            recommendations: form.recommendations,
          }
        : {
            labRequestItemId: amendTargetItem._id,
            reason: amendReason.trim(),
            parameters: form.parameters.map((p) => ({
              key: p.key,
              label: p.label,
              value: p.value ?? '',
              unit: p.unit || '',
              referenceRange: p.referenceRange || '',
              flag: p.flag || 'NORMAL',
              comment: p.comment || '',
              interpretation: p.interpretation || '',
            })),
            interpretation: form.interpretation || '',
          };

      await labService.amendResult(requestId, payload);
      setAmendTargetItem(null);
      setAmendReason('');
      setFeedback({ type: 'success', message: 'Finalized report amended with full audit history.' });
      recipientTouchedRef.current = false;
      await loadDetails({ forceResetDirty: true });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to amend report.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = async () => {
    const blob = await labService.downloadReportPdf(requestId);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${details.requestNumber}-report.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReturnForPayment = async () => {
    setSubmitting(true);
    try {
      const res = await labService.returnForPayment(requestId, {
        reason: `Unpaid investigation request ${details.requestNumber}`,
      });
      setFeedback({
        type: 'warning',
        message: `Reception notified: ${res.notification?.titleEn || 'Pending payment alert dispatched.'}`,
      });
      showTransferSuccess({
        title: 'PATIENT TRANSFERRED SUCCESSFULLY!',
        description: 'Successfully transferred pending laboratory payment alert to Reception Cashier.',
        meta: [
          ...(details?.requestNumber ? [{ label: 'Request', value: details.requestNumber }] : []),
          ...(details?.patientId?.fullName ? [{ label: 'Patient', value: details.patientId.fullName }] : []),
        ],
        dedupeKey: `lab-ret-pay:${requestId}`,
      });
      loadDetails();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to return patient for payment.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !details) {
    return (
      <GlassPanel>
        <ClinicLoadingAnimation
          variant="page"
          label="Loading laboratory diagnostic workspace"
          subtitle="Bethzatha Medium Clinic · Laboratory"
        />
      </GlassPanel>
    );
  }

  if (!details) {
    return (
      <PageContent>
        <GlassNotification
          type="danger"
          message={feedback?.message || 'Unable to load laboratory request details.'}
          action={{ label: t('common.retry', { defaultValue: 'Retry' }), onClick: () => loadDetails() }}
        />
        <div>
          <GlassButton variant="secondary" leftIcon={<ArrowLeft size={15} />} onClick={() => navigate('/lab')}>
            Back
          </GlassButton>
        </div>
      </PageContent>
    );
  }

  const isPaid = details.invoiceId?.status === 'PAID' || details.paymentStatus === 'PAID';
  const isFinalized = details.workflowStatus === 'RESULTS_READY';
  const isRadiologyRequest = details.items?.every((i) => i.departmentTypeSnapshot === 'RADIOLOGY');
  const canCollectSample =
    isPaid &&
    !isRadiologyRequest &&
    ['REQUESTED', 'PAYMENT_CONFIRMED'].includes(details.workflowStatus);
  const canStartTesting =
    isPaid &&
    (details.workflowStatus === 'SAMPLE_COLLECTED' ||
      (isRadiologyRequest && details.workflowStatus === 'PAYMENT_CONFIRMED'));
  const canEnterResults =
    isPaid &&
    (['SAMPLE_COLLECTED', 'IN_TESTING', 'RESULTS_READY'].includes(details.workflowStatus) ||
      (isRadiologyRequest && details.workflowStatus === 'PAYMENT_CONFIRMED'));

  const existingDraftItems = (details.items || []).filter(
    (it) => it.result?.resultStatus === 'DRAFT'
  );

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.LABORATORY'), details.requestNumber]}
        title={`${details.requestNumber} — ${details.patientId?.fullName || ''}`}
        description={`${details.visitId?.visitNumber || ''} · ${t('labModule.doctor')}: ${
          details.orderedByDoctorId?.displayName || details.orderedByDoctorId?.username || '—'
        } · ${t('labModule.invoiceRef')} ${details.invoiceId?.invoiceNumber || '—'}${
          details.sampleNumber ? ` · ${t('labModule.sampleNumber')} ${details.sampleNumber}` : ''
        }`}
        badges={
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <span className="glass-sidebar__badge">{details.patientId?.patientCode}</span>
            <span className="glass-sidebar__badge">{details.workflowStatus}</span>
          </div>
        }
        actions={
          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
            <GlassButton
              size="sm"
              variant="ghost"
              leftIcon={<ArrowLeft size={15} />}
              onClick={() => {
                if (typeof window !== 'undefined' && window.history.length > 1) {
                  navigate(-1);
                } else {
                  navigate('/lab/requests');
                }
              }}
            >
              Back
            </GlassButton>
            {(details.patientId?._id || details.patientId) && (
              <GlassButton
                size="sm"
                variant="secondary"
                leftIcon={<History size={15} />}
                onClick={() => setHistoryModalOpen(true)}
              >
                View History
              </GlassButton>
            )}
            {!isPaid && details.workflowStatus !== 'CANCELLED' && (
              <GlassButton
                size="sm"
                variant="secondary"
                leftIcon={<AlertTriangle size={15} />}
                onClick={handleReturnForPayment}
                disabled={submitting}
              >
                Return to Reception for Payment
              </GlassButton>
            )}
            {isFinalized && (
              <GlassButton size="sm" leftIcon={<Download size={15} />} onClick={handleDownloadPdf}>
                {t('labModule.downloadPdf')}
              </GlassButton>
            )}
          </div>
        }
      />

      {/* Strict Backend Payment Gate Banner */}
      {visitTransfer && (
        <TransferReasonHighlight
          transfer={visitTransfer}
          label="Main Transfer Reason"
          showLockedHint={!isPaid}
        />
      )}

      <GlassNotification
        type={isPaid ? 'success' : 'danger'}
        title={isPaid ? 'PAID' : 'UNPAID'}
        message={isPaid ? t('labModule.paymentGatePassed') : t('labModule.paymentGateLocked')}
      />

      {/* Resume Saved Draft Notification Banner */}
      {!isFinalized && existingDraftItems.length > 0 && (
        <GlassNotification
          type="info"
          title="Resume Saved Draft"
          message={`Restored persisted MongoDB draft for ${existingDraftItems
            .map((it) => `${it.testNameSnapshotEn} (v${it.result.version || 1})`)
            .join(', ')}. Last saved ${new Date(
            existingDraftItems[0].result.lastSavedAt || existingDraftItems[0].result.updatedAt
          ).toLocaleString()} by ${
            existingDraftItems[0].result.lastModifiedBy?.displayName ||
            existingDraftItems[0].result.lastModifiedBy?.username ||
            existingDraftItems[0].result.enteredBy?.displayName ||
            'Lab Staff'
          }.`}
          action={{ label: 'Reload Latest Draft', onClick: () => loadDetails({ forceResetDirty: true }) }}
        />
      )}

      {isFinalized && details.deliverySummaryText && (
        <GlassNotification
          type="success"
          title="Report Finalized & Delivered"
          message={details.deliverySummaryText}
        />
      )}

      {feedback && (
        <GlassNotification
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* Sample Collection Section */}
      {canCollectSample && (
        <GlassPanel>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, marginBottom: '0.65rem' }}>
            <TestTube2 size={18} style={{ color: 'var(--accent-primary)' }} />
            <span>{t('labModule.collectSample')}</span>
          </div>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '0.4rem',
              marginBottom: '0.8rem',
              padding: '0.55rem 0.7rem',
              borderRadius: '10px',
              border: '1px solid var(--glass-border)',
              background: 'rgba(20, 184, 166, 0.08)',
              fontSize: '0.8rem',
              alignItems: 'center',
            }}
          >
            <strong style={{ marginRight: '0.25rem' }}>
              Requested Tests ({(details.items || []).filter((i) => i.itemStatus !== 'CANCELLED').length}):
            </strong>
            {(details.items || [])
              .filter((i) => i.itemStatus !== 'CANCELLED')
              .map((it) => {
                const st =
                  it.effectiveSampleType ||
                  it.sampleTypeSnapshot ||
                  it.testTypeId?.sampleType ||
                  (it.departmentTypeSnapshot === 'RADIOLOGY' ? 'IMAGING' : 'OTHER');
                return (
                  <span key={it._id} className="glass-sidebar__badge" style={{ fontSize: '0.73rem' }}>
                    {it.testNameSnapshotEn} · <strong>{st}</strong>
                  </span>
                );
              })}
          </div>
          <form onSubmit={handleCollectSample} className="bmc-form-grid bmc-form-grid--auto bmc-form-grid--end">
            <GlassSelect
              label={t('labModule.sampleType')}
              value={sampleType}
              onChange={(e) => setSampleType(e.target.value)}
              options={['BLOOD', 'URINE', 'STOOL', 'SPUTUM', 'SWAB', 'IMAGING', 'OTHER'].map((s) => ({
                value: s,
                label: s,
              }))}
            />
            <GlassInput
              label={t('labModule.sampleNotes')}
              value={sampleNotes}
              onChange={(e) => setSampleNotes(e.target.value)}
            />
            <GlassButton type="submit" loading={submitting} leftIcon={<ShieldCheck size={16} />}>
              {t('labModule.collectSample')}
            </GlassButton>
          </form>
        </GlassPanel>
      )}

      {canStartTesting && (
        <div>
          <GlassButton
            leftIcon={<Microscope size={16} />}
            loading={submitting}
            onClick={handleStartTesting}
          >
            {t('labModule.startTesting')}
          </GlassButton>
        </div>
      )}

      {/* Per-Test Result Entry */}
      {canEnterResults && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {(details.items || []).map((item) => {
            const form = itemForms[item._id];
            if (!form) return null;
            const isRadiology = item.departmentTypeSnapshot === 'RADIOLOGY';
            const draftState = draftStatuses[item._id];
            const isEditingAllowed = !isFinalized || amendTargetItem?._id === item._id;

            return (
              <GlassCard key={item._id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <h3 style={{ fontSize: '1.05rem', fontWeight: 800 }}>
                        {item.testNameSnapshotEn}
                      </h3>
                      {(item.isPackageSnapshot || item.testTypeId?.isPackage) && (
                        <span
                          className="glass-sidebar__badge"
                          style={{
                            fontSize: '0.7rem',
                            background: 'rgba(6, 182, 212, 0.18)',
                            color: 'var(--accent-primary)',
                            fontWeight: 800,
                          }}
                        >
                          COMPLETE PACKAGE
                        </span>
                      )}
                      {item.testTypeId?.categoryId?.nameEn && (
                        <span className="glass-sidebar__badge" style={{ fontSize: '0.72rem' }}>
                          {item.testTypeId.categoryId.nameEn}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {item.departmentTypeSnapshot} · {item.testCodeSnapshot}
                      {item.unitPriceSnapshot > 0 ? ` · ${item.unitPriceSnapshot} ETB` : ' · Unpriced / 0 ETB'}
                      {form.version ? ` · Draft v${form.version}` : ''}
                      {form.lastSavedAt ? ` · Last saved ${new Date(form.lastSavedAt).toLocaleString()}` : ''}
                      {form.lastModifiedByName ? ` · By ${form.lastModifiedByName}` : ''}
                    </div>
                    {(item.includedComponentsSnapshot?.length > 0 ||
                      item.testTypeId?.includedComponents?.length > 0) && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.28rem' }}>
                        <strong>Package Includes:</strong>{' '}
                        {(item.includedComponentsSnapshot?.length
                          ? item.includedComponentsSnapshot
                          : item.testTypeId.includedComponents
                        ).join(' · ')}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    {draftState && (
                      <span
                        className="glass-sidebar__badge"
                        style={
                          draftState.state === 'error'
                            ? { background: 'var(--status-danger-bg)', color: 'var(--status-danger)' }
                            : draftState.state === 'saved'
                            ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
                            : {}
                        }
                      >
                        {draftState.text}
                      </span>
                    )}
                    <span className="glass-sidebar__badge">
                      {item.result?.resultStatus || form.resultStatus || 'NOT_ENTERED'}
                    </span>
                  </div>
                </div>

                {isRadiology ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: '0.8rem' }}>
                      <GlassInput
                        label={t('labModule.examinationType')}
                        disabled={!isEditingAllowed}
                        value={form.examinationType}
                        onChange={(e) =>
                          updateItemForm(item, (cur) => ({ ...cur, examinationType: e.target.value }))
                        }
                      />
                      <GlassInput
                        label={t('labModule.clinicalIndication')}
                        disabled={!isEditingAllowed}
                        value={form.clinicalIndication}
                        onChange={(e) =>
                          updateItemForm(item, (cur) => ({ ...cur, clinicalIndication: e.target.value }))
                        }
                      />
                    </div>
                    <div className="glass-field">
                      <label className="glass-field__label">{t('labModule.findings')}</label>
                      <textarea
                        rows={3}
                        className="glass-input"
                        disabled={!isEditingAllowed}
                        value={form.radiologyFindings}
                        onChange={(e) =>
                          updateItemForm(item, (cur) => ({ ...cur, radiologyFindings: e.target.value }))
                        }
                      />
                    </div>
                    <div className="glass-field">
                      <label className="glass-field__label">{t('labModule.impression')}</label>
                      <textarea
                        rows={2}
                        className="glass-input"
                        disabled={!isEditingAllowed}
                        value={form.impression}
                        onChange={(e) =>
                          updateItemForm(item, (cur) => ({ ...cur, impression: e.target.value }))
                        }
                      />
                    </div>
                    <GlassInput
                      label={t('labModule.recommendations')}
                      disabled={!isEditingAllowed}
                      value={form.recommendations}
                      onChange={(e) =>
                        updateItemForm(item, (cur) => ({ ...cur, recommendations: e.target.value }))
                      }
                    />
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '0.8rem' }}>
                      <GlassInput
                        label="Technique"
                        disabled={!isEditingAllowed}
                        placeholder="e.g. Transabdominal real-time grayscale & Doppler"
                        value={form.technique || ''}
                        onChange={(e) =>
                          updateItemForm(item, (cur) => ({ ...cur, technique: e.target.value }))
                        }
                      />
                      <GlassInput
                        label="Limitations"
                        disabled={!isEditingAllowed}
                        placeholder="e.g. Acoustic window limited by bowel gas"
                        value={form.limitations || ''}
                        onChange={(e) =>
                          updateItemForm(item, (cur) => ({ ...cur, limitations: e.target.value }))
                        }
                      />
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    {form.parameters.map((prm, idx) => {
                      const flagMeta = getLabFlagMeta(prm.flag);
                      const isNumericParam = prm.inputType === 'NUMBER';
                      return (
                        <div
                          key={prm.key}
                          className="lab-param-row"
                          style={{
                            '--flag-accent': flagMeta.color,
                            '--flag-border': flagMeta.border,
                          }}
                        >
                          <GlassInput label="Parameter" value={prm.label} readOnly />
                          <div className={isNumericParam ? 'lab-input--numeric' : 'lab-input--text'}>
                            <GlassInput
                              label={isNumericParam ? 'Numeric Result *' : 'Result / Finding *'}
                              type="text"
                              inputMode={isNumericParam ? 'decimal' : 'text'}
                              data-lab-result-input="true"
                              disabled={!isEditingAllowed}
                              placeholder={isNumericParam ? 'Enter value...' : 'Enter finding...'}
                              value={prm.value}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const inputs = Array.from(
                                    document.querySelectorAll('input[data-lab-result-input="true"]:not([disabled])')
                                  );
                                  const nextIdx = inputs.indexOf(e.currentTarget) + 1;
                                  if (nextIdx > 0 && inputs[nextIdx]) {
                                    inputs[nextIdx].focus();
                                  }
                                }
                              }}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateItemForm(item, (cur) => {
                                  const nextParams = cur.parameters.map((x, i) => {
                                    if (i !== idx) return x;
                                    const nextFlag = computeClientFlag(
                                      val,
                                      x,
                                      x.flag,
                                      details?.patientId
                                    );
                                    return { ...x, value: val, flag: nextFlag };
                                  });
                                  return { ...cur, parameters: nextParams };
                                });
                              }}
                            />
                          </div>
                          <GlassInput label="Unit" value={prm.unit || '—'} readOnly />
                          <GlassInput label="Ref Range" value={prm.referenceRange || 'Configured by Admin'} readOnly />
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                Status Flag
                              </span>
                              <span className={`lab-flag-pill lab-flag-pill--${flagMeta.key}`}>
                                {flagMeta.isAlert && <AlertTriangle size={11} />}
                                {flagMeta.label}
                              </span>
                            </div>
                            <GlassSelect
                              aria-label={`Flag for ${prm.label}`}
                              disabled={!isEditingAllowed}
                              value={prm.flag || 'PENDING'}
                              onChange={(e) =>
                                updateItemForm(item, (cur) => ({
                                  ...cur,
                                  parameters: cur.parameters.map((x, i) =>
                                    i === idx ? { ...x, flag: e.target.value } : x
                                  ),
                                }))
                              }
                              options={LAB_FLAG_OPTIONS}
                            />
                          </div>
                          <div className="lab-input--comment">
                            <GlassInput
                              label={t('labModule.comments')}
                              disabled={!isEditingAllowed}
                              placeholder="Optional note..."
                              value={prm.comment || ''}
                              onChange={(e) =>
                                updateItemForm(item, (cur) => ({
                                  ...cur,
                                  parameters: cur.parameters.map((x, i) =>
                                    i === idx ? { ...x, comment: e.target.value } : x
                                  ),
                                }))
                              }
                            />
                          </div>
                          {inferInterpretationMode({
                            category: item.testTypeId?.categoryId || null,
                            test: item.testTypeId || { code: item.testCodeSnapshot, nameEn: item.testNameSnapshotEn },
                          }) === 'PER_PARAMETER' && (() => {
                            const pTpls =
                              prm.interpretationTemplates && Object.values(prm.interpretationTemplates).some(Boolean)
                                ? prm.interpretationTemplates
                                : getDefaultParameterInterpretationTemplates({
                                    param: { labelEn: prm.label, inputType: prm.inputType },
                                    category: item.testTypeId?.categoryId || null,
                                    test: item.testTypeId || { code: item.testCodeSnapshot, nameEn: item.testNameSnapshotEn },
                                  });
                            const sampleButtons = [
                              ['Normal', pTpls.normal],
                              ['Low', pTpls.low],
                              ['High', pTpls.high],
                              ['Positive', pTpls.positive],
                              ['Negative', pTpls.negative],
                              ['Abnormal', pTpls.abnormal],
                            ].filter(([, txt]) => Boolean(txt));
                            return (
                              <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '0.28rem', paddingTop: '0.25rem' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.35rem' }}>
                                  <span style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                    Parameter Interpretation ({prm.label}) — editable sample
                                  </span>
                                  {isEditingAllowed && sampleButtons.length > 0 && (
                                    <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                                      {sampleButtons.map(([btnLbl, btnTxt]) => (
                                        <button
                                          key={btnLbl}
                                          type="button"
                                          className="glass-sidebar__badge"
                                          style={{ cursor: 'pointer', fontSize: '0.67rem' }}
                                          onClick={() =>
                                            updateItemForm(item, (cur) => ({
                                              ...cur,
                                              parameters: cur.parameters.map((x, i) =>
                                                i === idx ? { ...x, interpretation: btnTxt } : x
                                              ),
                                            }))
                                          }
                                        >
                                          Use {btnLbl}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <textarea
                                  rows={2}
                                  className="glass-input"
                                  disabled={!isEditingAllowed}
                                  placeholder="Enter clinical interpretation for this parameter..."
                                  value={prm.interpretation || ''}
                                  onChange={(e) =>
                                    updateItemForm(item, (cur) => ({
                                      ...cur,
                                      parameters: cur.parameters.map((x, i) =>
                                        i === idx ? { ...x, interpretation: e.target.value } : x
                                      ),
                                    }))
                                  }
                                />
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                    {(() => {
                      const mode = inferInterpretationMode({
                        category: item.testTypeId?.categoryId || null,
                        test: item.testTypeId || { code: item.testCodeSnapshot, nameEn: item.testNameSnapshotEn },
                      });
                      const wTpls =
                        item.wholeTestInterpretationTemplates ||
                        item.testTypeId?.wholeTestInterpretationTemplates ||
                        getDefaultWholeTestInterpretationTemplates({
                          category: item.testTypeId?.categoryId || null,
                          test: item.testTypeId || { code: item.testCodeSnapshot, nameEn: item.testNameSnapshotEn },
                        });
                      const isWhole = mode === 'WHOLE_TEST';
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.3rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                            <strong style={{ fontSize: '0.84rem' }}>
                              {isWhole
                                ? 'Overall Clinical Interpretation (Unified Whole-Test)'
                                : 'Overall Summary Note (Optional)'}
                            </strong>
                            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
                              {isEditingAllowed && (
                                <GlassButton
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  loading={generatingItemId === item._id}
                                  leftIcon={<Sparkles size={13} />}
                                  onClick={() => handleGenerateStructuredInterpretation(item)}
                                >
                                  Generate Structured Draft
                                </GlassButton>
                              )}
                              {isEditingAllowed && isWhole && (
                                [
                                  ['Normal Sample', wTpls.normal],
                                  ['Abnormal Sample', wTpls.commonAbnormal],
                                  ...(wTpls.samplePatterns || []).map((sp) => [sp.label, sp.templateText]),
                                ]
                                  .filter(([lbl, txt]) => lbl && txt)
                                  .slice(0, 5)
                                  .map(([lbl, txt]) => (
                                    <button
                                      key={lbl}
                                      type="button"
                                      className="glass-sidebar__badge"
                                      style={{ cursor: 'pointer', fontSize: '0.68rem' }}
                                      onClick={() =>
                                        updateItemForm(item, (cur) => ({ ...cur, interpretation: txt }))
                                      }
                                    >
                                      {lbl}
                                    </button>
                                  ))
                              )}
                            </div>
                          </div>
                          {form.structuredInterpretation && (
                            <StructuredInterpretationCard
                              structured={form.structuredInterpretation}
                              title={isWhole ? 'Structured Whole-Test Draft (Review & Edit)' : 'Structured Summary Draft'}
                              compact
                            />
                          )}
                          <textarea
                            rows={isWhole ? 3 : 2}
                            className="glass-input"
                            aria-label={t('labModule.interpretation')}
                            disabled={!isEditingAllowed}
                            placeholder={
                              isWhole
                                ? 'Enter unified clinical interpretation for the entire test result...'
                                : 'Optional overall note...'
                            }
                            value={form.interpretation}
                            onChange={(e) =>
                              updateItemForm(item, (cur) => ({ ...cur, interpretation: e.target.value }))
                            }
                          />
                          {isWhole && (
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                              {CLINICAL_INTERPRETATION_DISCLAIMER}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', marginTop: '0.85rem', flexWrap: 'wrap' }}>
                  {item.result?.amendmentHistory?.length > 0 ? (
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                      <History size={13} />
                      Amended {item.result.amendmentHistory.length} time(s)
                    </span>
                  ) : (
                    <span />
                  )}

                  {!isFinalized ? (
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      {draftState?.isConflict && (
                        <GlassButton
                          size="sm"
                          variant="ghost"
                          onClick={() => loadDetails()}
                        >
                          Reload Latest Draft
                        </GlassButton>
                      )}
                      <GlassButton
                        size="sm"
                        variant="secondary"
                        leftIcon={<Save size={14} />}
                        loading={submitting}
                        onClick={() => persistItemDraft(item, { isAutoSave: false })}
                      >
                        {t('labModule.saveDraft')}
                      </GlassButton>
                    </div>
                  ) : (
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      leftIcon={<FileEdit size={14} />}
                      onClick={() => {
                        setAmendTargetItem(item);
                        setAmendReason('');
                      }}
                    >
                      Amend Finalized Result
                    </GlassButton>
                  )}
                </div>
              </GlassCard>
            );
          })}

          {!isFinalized && (
            <GlassPanel>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '0.85rem', alignItems: 'start' }}>
                  <RecipientSelect
                    label="Send Final Report To"
                    workflow="LAB_TO_OPD"
                    visitId={details?.visitId?._id || details?.visitId || ''}
                    requestId={requestId}
                    entityType="LaboratoryRequest"
                    value={recipientPick.value}
                    defaultToOriginalSender
                    onChange={(pick) => {
                      recipientTouchedRef.current = true;
                      setRecipientPick(pick);
                      if (pick?.mode === 'ALL_OPD') {
                        setRecipientMode('ALL');
                        setSelectedDoctorIds([]);
                      } else if (pick?.mode) {
                        setRecipientMode(pick.mode);
                        setSelectedDoctorIds(pick.userId ? [pick.userId] : []);
                      }
                    }}
                  />
                  <GlassSelect
                    label="Delivery Mode"
                    value={
                      recipientMode === 'SELECTED'
                        ? 'SELECTED'
                        : recipientMode === 'RETURN_TO_SENDER' ||
                          recipientMode === 'DEFAULT_ADMIN' ||
                          recipientMode === 'SPECIFIC_USER'
                        ? recipientMode
                        : 'ALL'
                    }
                    onChange={(e) => {
                      recipientTouchedRef.current = true;
                      const nextMode = e.target.value;
                      setRecipientMode(nextMode);
                      if (nextMode === 'ALL') {
                        setSelectedDoctorIds([]);
                        setRecipientPick({ value: 'ALL_OPD', mode: 'ALL_OPD', userId: null, label: `All Active OPD Doctors (${opdDoctors.length})` });
                      }
                    }}
                    options={[
                      {
                        value: 'RETURN_TO_SENDER',
                        label: `Return to Original Sender${
                          details?.orderedByDoctorId?.displayName
                            ? ` (${details.orderedByDoctorId.displayName})`
                            : ''
                        }`,
                      },
                      {
                        value: 'ALL',
                        label: `All Active OPD Doctors (${opdDoctors.length})`,
                      },
                      {
                        value: 'SELECTED',
                        label: 'Select Specific OPD Doctors (Multi-Select)',
                      },
                      {
                        value: 'DEFAULT_ADMIN',
                        label: 'Default Admin',
                      },
                      ...(recipientMode === 'SPECIFIC_USER'
                        ? [{ value: 'SPECIFIC_USER', label: recipientPick.label || 'Selected OPD Account' }]
                        : []),
                    ]}
                  />

                  {recipientMode === 'SELECTED' && (
                    <div className="glass-surface" style={{ padding: '0.75rem', borderRadius: 'var(--radius-md)' }}>
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                        Select OPD Physician Recipients ({selectedDoctorIds.length} selected)
                      </div>
                      {opdDoctors.length === 0 ? (
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          No active OPD doctor accounts found.
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                          {opdDoctors.map((doc) => {
                            const checked = selectedDoctorIds.includes(doc._id);
                            return (
                              <label
                                key={doc._id}
                                className="glass-surface"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.45rem',
                                  padding: '0.4rem 0.7rem',
                                  borderRadius: '999px',
                                  cursor: 'pointer',
                                  fontSize: '0.82rem',
                                  borderColor: checked ? 'var(--accent-primary)' : undefined,
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    recipientTouchedRef.current = true;
                                    if (e.target.checked) {
                                      setSelectedDoctorIds((prev) => [...new Set([...prev, doc._id])]);
                                    } else {
                                      setSelectedDoctorIds((prev) => prev.filter((id) => id !== doc._id));
                                    }
                                  }}
                                />
                                <span>{doc.displayName || doc.username}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <GlassButton
                    type="button"
                    data-testid="review-send-opd-btn"
                    leftIcon={<Eye size={16} />}
                    loading={submitting}
                    onClick={handleOpenReviewPopup}
                  >
                    Review &amp; Send to OPD
                  </GlassButton>
                </div>
              </div>
            </GlassPanel>
          )}

          {isFinalized && details.reportDeliveries?.length > 0 && (
            <GlassPanel>
              <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: '0.5rem' }}>
                Report Delivery Log ({details.reportRecipientMode || 'ALL'})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {details.reportDeliveries.map((del, idx) => (
                  <span
                    key={`${del.doctorId?._id || del.doctorId || idx}`}
                    className="glass-sidebar__badge"
                    style={
                      del.deliveryStatus === 'DELIVERED'
                        ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
                        : { background: 'var(--status-danger-bg)', color: 'var(--status-danger)' }
                    }
                  >
                    <CheckCircle2 size={12} style={{ marginRight: '0.25rem' }} />
                    {del.doctorName || del.doctorId?.displayName || del.doctorId?.username} · {del.deliveryStatus}
                  </span>
                ))}
              </div>
            </GlassPanel>
          )}
        </div>
      )}

      {!isPaid && (
        <GlassPanel>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', color: 'var(--status-danger)', fontWeight: 700 }}>
            <Lock size={18} />
            <span>{t('labModule.paymentGateLocked')}</span>
          </div>
        </GlassPanel>
      )}

      {/* Amendment Confirmation Modal */}
      <GlassModal
        isOpen={Boolean(amendTargetItem)}
        onClose={() => setAmendTargetItem(null)}
        title={`Amend Finalized Result — ${amendTargetItem?.testNameSnapshotEn || ''}`}
        closeLabel={t('common.close')}
      >
        <form onSubmit={handleAmendSubmit} className="bmc-form">
          <GlassNotification
            type="warning"
            message="Edits the locked result above and preserves the original finalized values inside the amendment history log."
          />
          {amendTargetItem && itemForms[amendTargetItem._id] && (
            amendTargetItem.departmentTypeSnapshot === 'RADIOLOGY' ? (
              <>
                <div className="glass-field">
                  <label className="glass-field__label">{t('labModule.findings')}</label>
                  <textarea
                    rows={3}
                    className="glass-input"
                    value={itemForms[amendTargetItem._id].radiologyFindings}
                    onChange={(e) =>
                      setItemForms((prev) => ({
                        ...prev,
                        [amendTargetItem._id]: {
                          ...prev[amendTargetItem._id],
                          radiologyFindings: e.target.value,
                        },
                      }))
                    }
                  />
                </div>
                <div className="glass-field">
                  <label className="glass-field__label">{t('labModule.impression')}</label>
                  <textarea
                    rows={2}
                    className="glass-input"
                    value={itemForms[amendTargetItem._id].impression}
                    onChange={(e) =>
                      setItemForms((prev) => ({
                        ...prev,
                        [amendTargetItem._id]: {
                          ...prev[amendTargetItem._id],
                          impression: e.target.value,
                        },
                      }))
                    }
                  />
                </div>
              </>
            ) : (
              <>
                {itemForms[amendTargetItem._id].parameters.map((prm, idx) => {
                  const amendMode = inferInterpretationMode({
                    category: amendTargetItem.testTypeId?.categoryId || null,
                    test:
                      amendTargetItem.testTypeId || {
                        code: amendTargetItem.testCodeSnapshot,
                        nameEn: amendTargetItem.testNameSnapshotEn,
                      },
                  });
                  return (
                    <div key={prm.key} style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                      <GlassInput
                        label={`${prm.label} (${prm.unit || 'Value'})`}
                        value={prm.value}
                        onChange={(e) => {
                          const val = e.target.value;
                          setItemForms((prev) => ({
                            ...prev,
                            [amendTargetItem._id]: {
                              ...prev[amendTargetItem._id],
                              parameters: prev[amendTargetItem._id].parameters.map((x, i) =>
                                i === idx ? { ...x, value: val } : x
                              ),
                            },
                          }));
                        }}
                      />
                      {amendMode === 'PER_PARAMETER' && (
                        <textarea
                          rows={2}
                          className="glass-input"
                          placeholder={`Clinical interpretation for ${prm.label}...`}
                          value={prm.interpretation || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setItemForms((prev) => ({
                              ...prev,
                              [amendTargetItem._id]: {
                                ...prev[amendTargetItem._id],
                                parameters: prev[amendTargetItem._id].parameters.map((x, i) =>
                                  i === idx ? { ...x, interpretation: val } : x
                                ),
                              },
                            }));
                          }}
                        />
                      )}
                    </div>
                  );
                })}
                <div className="glass-field">
                  <label className="glass-field__label">
                    {inferInterpretationMode({
                      category: amendTargetItem.testTypeId?.categoryId || null,
                      test:
                        amendTargetItem.testTypeId || {
                          code: amendTargetItem.testCodeSnapshot,
                          nameEn: amendTargetItem.testNameSnapshotEn,
                        },
                    }) === 'WHOLE_TEST'
                      ? 'Clinical Interpretation (Unified Whole-Test)'
                      : 'Overall Summary Note (Optional)'}
                  </label>
                  <textarea
                    rows={3}
                    className="glass-input"
                    value={itemForms[amendTargetItem._id].interpretation || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setItemForms((prev) => ({
                        ...prev,
                        [amendTargetItem._id]: {
                          ...prev[amendTargetItem._id],
                          interpretation: val,
                        },
                      }));
                    }}
                  />
                </div>
              </>
            )
          )}
          <GlassInput
            label="Amendment Reason *"
            value={amendReason}
            onChange={(e) => setAmendReason(e.target.value)}
            required
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <GlassButton variant="secondary" onClick={() => setAmendTargetItem(null)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit" loading={submitting}>
              Save Amendment
            </GlassButton>
          </div>
        </form>
      </GlassModal>

      {/* Transparent Laboratory Result Review Popup */}
      <GlassModal
        isOpen={reviewOpen}
        onClose={() => !submitting && setReviewOpen(false)}
        title={`Review Diagnostic Report — ${details?.requestNumber || ''}`}
        size="xl"
        closeLabel={t('common.close')}
        footer={
          <>
            <GlassButton
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => setReviewOpen(false)}
            >
              Back to Edit
            </GlassButton>
            <GlassButton
              type="button"
              data-testid="confirm-send-opd-btn"
              leftIcon={<Send size={15} />}
              loading={submitting}
              onClick={handleFinalize}
            >
              Confirm &amp; Send to OPD
            </GlassButton>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Patient, Visit, Requesting Doctor & Reporter Header */}
          <div
            className="glass-surface"
            style={{
              padding: '0.85rem 1rem',
              borderRadius: 'var(--radius-md)',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: '0.6rem 1rem',
              fontSize: '0.84rem',
            }}
          >
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Patient:</span>{' '}
              <strong>{details?.patientId?.fullName || '—'}</strong>{' '}
              <code>{details?.patientId?.patientCode || ''}</code>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                {details?.patientId?.sex || ''} {details?.patientId?.ageYears != null ? `· ${details.patientId.ageYears} yrs` : ''}
              </div>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Visit / Request:</span>{' '}
              <strong>{details?.visitId?.visitNumber || '—'}</strong> · <code>{details?.requestNumber || ''}</code>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Requesting OPD Doctor:</span>{' '}
              <strong>{details?.orderedByDoctorId?.displayName || details?.orderedByDoctorId?.username || '—'}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Delivering To:</span>{' '}
              <strong>
                {recipientMode === 'ALL' || recipientMode === 'ALL_OPD'
                  ? `All Active OPD Doctors (${opdDoctors.length})`
                  : recipientMode === 'RETURN_TO_SENDER'
                  ? `Return to Original Sender (${
                      recipientPick.label ||
                      details?.orderedByDoctorId?.displayName ||
                      details?.orderedByDoctorId?.username ||
                      'Requesting Doctor'
                    })`
                  : recipientMode === 'DEFAULT_ADMIN'
                  ? `Default Admin (${recipientPick.label || 'System Admin'})`
                  : recipientMode === 'SPECIFIC_USER'
                  ? recipientPick.label || 'Selected OPD Account'
                  : opdDoctors
                      .filter((d) => selectedDoctorIds.includes(d._id))
                      .map((d) => d.displayName || d.username)
                      .join(', ') || 'Selected Doctors'}
              </strong>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Report Date &amp; Time:</span>{' '}
              <strong>{new Date().toLocaleString()}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Reported By:</span>{' '}
              <strong>{currentUser?.displayName || currentUser?.username || 'Laboratory Staff'}</strong>
            </div>
          </div>

          {/* Color-Coded Summary Flags Bar */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
            <span className="lab-flag-pill lab-flag-pill--CRITICAL_HIGH">
              <AlertTriangle size={12} /> Critical: {reviewSummary.critical}
            </span>
            <span className="lab-flag-pill lab-flag-pill--HIGH">
              High: {reviewSummary.high}
            </span>
            <span className="lab-flag-pill lab-flag-pill--LOW">
              Low: {reviewSummary.low}
            </span>
            <span className="lab-flag-pill lab-flag-pill--NORMAL">
              Normal: {reviewSummary.normal}
            </span>
            {reviewSummary.pending > 0 && (
              <span className="lab-flag-pill lab-flag-pill--PENDING">
                Pending: {reviewSummary.pending}
              </span>
            )}
          </div>

          {/* Detailed Investigation Breakdown */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', maxHeight: '48vh', overflowY: 'auto', paddingRight: '0.2rem' }}>
            {(details?.items || []).map((item) => {
              const form = itemForms[item._id];
              if (!form) return null;
              const isRad = item.departmentTypeSnapshot === 'RADIOLOGY';

              return (
                <GlassCard key={item._id} style={{ padding: '0.85rem 1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.6rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.96rem' }}>{item.testNameSnapshotEn}</strong>
                      {item.testTypeId?.categoryId?.nameEn && (
                        <span className="glass-sidebar__badge" style={{ fontSize: '0.7rem' }}>
                          {item.testTypeId.categoryId.nameEn}
                        </span>
                      )}
                      {(item.isPackageSnapshot || item.testTypeId?.isPackage) && (
                        <span className="glass-sidebar__badge" style={{ fontSize: '0.68rem', color: 'var(--accent-primary)' }}>
                          PACKAGE
                        </span>
                      )}
                    </div>
                  </div>

                  {isRad ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.84rem' }}>
                      <div><strong>Examination:</strong> {form.examinationType || '—'}</div>
                      <div><strong>Findings:</strong> {form.radiologyFindings || '—'}</div>
                      <div><strong>Impression:</strong> {form.impression || '—'}</div>
                      {form.recommendations && <div><strong>Recommendations:</strong> {form.recommendations}</div>}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      {(form.parameters || []).map((p) => {
                        const fm = getLabFlagMeta(p.flag);
                        return (
                          <div
                            key={p.key}
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '1.3fr 0.8fr 0.6fr 1fr 0.9fr 1fr',
                              gap: '0.5rem',
                              alignItems: 'center',
                              padding: '0.45rem 0.65rem',
                              borderRadius: '8px',
                              borderLeft: `3px solid ${fm.color}`,
                              background: fm.bg,
                              fontSize: '0.82rem',
                            }}
                          >
                            <strong>{p.label}</strong>
                            <span className="tabular-nums" style={{ fontWeight: 800 }}>
                              {p.value || '—'}
                            </span>
                            <span style={{ color: 'var(--text-muted)' }}>{p.unit || '—'}</span>
                            <span style={{ color: 'var(--text-muted)' }}>{p.referenceRange || '—'}</span>
                            <span className={`lab-flag-pill lab-flag-pill--${fm.key}`}>
                              {fm.isAlert && <AlertTriangle size={11} />}
                              {fm.label}
                            </span>
                            <span style={{ color: 'var(--text-secondary)' }}>{p.comment || '—'}</span>
                            {p.interpretation &&
                              inferInterpretationMode({
                                category: item.testTypeId?.categoryId || null,
                                test: item.testTypeId || { code: item.testCodeSnapshot, nameEn: item.testNameSnapshotEn },
                              }) === 'PER_PARAMETER' && (
                                <div style={{ gridColumn: '1 / -1', fontSize: '0.76rem', color: 'var(--text-secondary)', paddingTop: '0.2rem' }}>
                                  <em>Interpretation:</em> {p.interpretation}
                                </div>
                              )}
                          </div>
                        );
                      })}
                      {form.interpretation && (
                        <div style={{ fontSize: '0.82rem', marginTop: '0.25rem', color: 'var(--text-secondary)' }}>
                          <strong>
                            {inferInterpretationMode({
                              category: item.testTypeId?.categoryId || null,
                              test: item.testTypeId || { code: item.testCodeSnapshot, nameEn: item.testNameSnapshotEn },
                            }) === 'WHOLE_TEST'
                              ? 'Clinical Interpretation (Unified):'
                              : 'Overall Note:'}
                          </strong>{' '}
                          {form.interpretation}
                        </div>
                      )}
                    </div>
                  )}
                </GlassCard>
              );
            })}
          </div>
        </div>
      </GlassModal>

      <PatientHistoryModal
        isOpen={historyModalOpen}
        patientId={details?.patientId?._id || details?.patientId}
        onClose={() => setHistoryModalOpen(false)}
      />
    </PageContent>
  );
}
