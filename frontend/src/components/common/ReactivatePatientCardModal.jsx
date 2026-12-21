import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Search, Send } from 'lucide-react';
import {
  GlassModal,
  GlassInput,
  GlassSelect,
  GlassButton,
  GlassNotification,
} from '../glass';
import { receptionService } from '../../services/reception.service';
import { labService } from '../../services/lab.service';
import { useTransferSuccess } from '../../context/TransferSuccessContext';

const EMPTY_FORM = {
  visitType: 'FOLLOW_UP',
  priority: 'NORMAL',
  assignedDoctorId: '',
  chiefComplaint: '',
  includeConsultationFee: false,
};

export default function ReactivatePatientCardModal({
  isOpen,
  patient,
  onClose,
  onSuccess,
  usePortal = false,
}) {
  const { t } = useTranslation();
  const { showTransferSuccess } = useTransferSuccess();

  const [opdDoctors, setOpdDoctors] = useState([]);
  const [doctorSearch, setDoctorSearch] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setForm(EMPTY_FORM);
    setDoctorSearch('');
    setErrorMsg('');
    if (typeof labService.getOpdDoctors === 'function') {
      labService
        .getOpdDoctors()
        .then((docs) => {
          if (Array.isArray(docs)) setOpdDoctors(docs);
        })
        .catch(() => {});
    }
  }, [isOpen, patient?._id]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!patient?._id || submitting) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const payload = {
        visitType: form.visitType,
        priority: form.priority,
        assignedDoctorId: form.assignedDoctorId || null,
        chiefComplaint: form.chiefComplaint,
        includeConsultationFee: Boolean(form.includeConsultationFee),
      };
      const res =
        typeof receptionService.reactivatePatientCard === 'function'
          ? await receptionService.reactivatePatientCard(patient._id, payload)
          : await receptionService.createVisit({
              patientId: patient._id,
              ...payload,
              isReturningVisit: true,
              includeRegistrationFee: false,
            });
      showTransferSuccess({
        title: 'PATIENT CARD REACTIVATED & SENT TO OPD!',
        description: `Returning patient reactivated (0.00 ETB registration fee) and transferred to OPD Queue (Token #${res.visit.tokenNumber}).`,
        meta: [
          { label: 'Patient', value: patient.fullName },
          { label: 'Patient ID', value: patient.patientCode },
          { label: 'New Visit', value: res.visit.visitNumber },
          { label: 'Reg Fee', value: '0.00 ETB' },
        ],
        dedupeKey: `reactivate-card:${res.visit._id}`,
      });
      if (onSuccess) await onSuccess(res);
      if (onClose) onClose();
    } catch (err) {
      setErrorMsg(
        err.response?.data?.message || 'Failed to reactivate patient card.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const filteredDoctors = doctorSearch.trim()
    ? opdDoctors.filter((doc) =>
        `${doc.displayName || ''} ${doc.username || ''}`
          .toLowerCase()
          .includes(doctorSearch.trim().toLowerCase())
      )
    : opdDoctors;

  const modalNode = (
    <GlassModal
      isOpen={isOpen}
      onClose={() => {
        if (!submitting && onClose) onClose();
      }}
      title="Reactivate Patient Card"
      closeLabel={t('common.close', { defaultValue: 'Close' })}
    >
      <form
        onSubmit={handleSubmit}
        data-testid="reactivate-card-modal"
        style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}
      >
        {patient && (
          <div
            className="glass-surface"
            style={{
              padding: '0.75rem 0.9rem',
              borderRadius: 'var(--radius-md)',
              fontSize: '0.84rem',
              display: 'grid',
              gap: '0.25rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <strong>{patient.fullName}</strong>
              <code>{patient.patientCode}</code>
            </div>
            <div style={{ color: 'var(--text-secondary)' }}>
              Phone: {patient.phone || '—'} · Registered:{' '}
              {patient.registrationDate || patient.createdAt
                ? new Date(patient.registrationDate || patient.createdAt).toLocaleDateString()
                : '—'}
            </div>
            {patient.roleSummary?.lastVisitDate && (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                Last Visit: {new Date(patient.roleSummary.lastVisitDate).toLocaleString()} (
                {patient.roleSummary.lastVisitNumber || '—'})
              </div>
            )}
          </div>
        )}

        <GlassNotification
          type="success"
          title="Registration Fee: 0.00 ETB (Free Returning Patient Card Reactivation)"
          message="Preserves the permanent Patient ID and all historical records. Creates a new visit for today and sends the patient directly to OPD. Normal consultation, lab, ultrasound, and medicine fees remain unchanged."
        />

        {errorMsg && (
          <GlassNotification
            type="warning"
            message={errorMsg}
            onDismiss={() => setErrorMsg('')}
          />
        )}

        <GlassSelect
          label={t('patients.visitType', { defaultValue: 'Visit Type' })}
          value={form.visitType}
          onChange={(e) => setForm((p) => ({ ...p, visitType: e.target.value }))}
          options={[
            { value: 'FOLLOW_UP', label: 'FOLLOW_UP' },
            { value: 'NEW', label: 'NEW' },
            { value: 'EMERGENCY', label: 'EMERGENCY' },
          ]}
        />
        <GlassSelect
          label={t('patients.priority', { defaultValue: 'Priority' })}
          value={form.priority}
          onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))}
          options={[
            { value: 'NORMAL', label: 'NORMAL' },
            { value: 'URGENT', label: 'URGENT' },
            { value: 'EMERGENCY', label: 'EMERGENCY' },
          ]}
        />
        <GlassInput
          label="Search OPD Doctor"
          placeholder="Filter OPD 1, OPD 2, OPD 3..."
          value={doctorSearch}
          onChange={(e) => setDoctorSearch(e.target.value)}
          leftIcon={<Search size={14} />}
        />
        <GlassSelect
          label="Send To OPD Doctor"
          value={form.assignedDoctorId}
          onChange={(e) => setForm((p) => ({ ...p, assignedDoctorId: e.target.value }))}
          options={[
            ...filteredDoctors.map((doc) => ({
              value: doc._id,
              label: doc.displayName || doc.username,
            })),
            { value: '', label: 'General OPD Queue (All Active Doctors)' },
          ]}
        />
        <GlassInput
          label={t('patients.chiefComplaint', { defaultValue: 'Chief Complaint' })}
          value={form.chiefComplaint}
          onChange={(e) => setForm((p) => ({ ...p, chiefComplaint: e.target.value }))}
        />
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.88rem' }}>
          <input
            type="checkbox"
            checked={form.includeConsultationFee}
            onChange={(e) =>
              setForm((p) => ({ ...p, includeConsultationFee: e.target.checked }))
            }
          />
          <span>{t('patients.includeConsultFee', { defaultValue: 'Include OPD Consultation Fee' })}</span>
        </label>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
          <GlassButton
            type="button"
            variant="secondary"
            disabled={submitting}
            onClick={() => onClose && onClose()}
          >
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </GlassButton>
          <GlassButton type="submit" loading={submitting} leftIcon={<Send size={14} />}>
            Reactivate &amp; Send to OPD
          </GlassButton>
        </div>
      </form>
    </GlassModal>
  );

  if (usePortal && typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}
