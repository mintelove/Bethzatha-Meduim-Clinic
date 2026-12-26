import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { UserPlus, CheckCircle2, ArrowRight, Receipt, Lock, Send, CreditCard, Printer, Search } from 'lucide-react';
import {
  GlassPanel,
  GlassInput,
  GlassSelect,
  GlassButton,
  GlassModal,
  GlassNotification,
  GlassToast,
} from '../../components/glass';
import { receptionService } from '../../services/reception.service';
import {
  useOpdDoctors,
  formatOpdDoctorLabel,
  buildOpdDoctorSelectOptions,
} from '../../hooks/useOpdDoctors';
import { useTransferSuccess } from '../../context/TransferSuccessContext';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

const INITIAL_FORM = {
  fullName: '',
  sex: 'MALE',
  ageYears: '',
  phone: '',
  address: '',
  bloodGroup: 'UNKNOWN',
  createInitialVisit: true,
  visitType: 'NEW',
  priority: 'NORMAL',
  assignedDoctorId: '',
  chiefComplaint: '',
  includeRegistrationFee: true,
  includeConsultationFee: false,
};

export default function PatientRegistrationPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { showTransferSuccess } = useTransferSuccess();

  const [form, setForm] = useState(INITIAL_FORM);
  const [policy, setPolicy] = useState({
    registrationFee: 100,
    consultationFee: 0,
    currency: 'ETB',
    enabledPaymentMethods: ['CASH'],
  });
  const {
    doctors: opdDoctors,
    loading: opdDoctorsLoading,
    error: opdDoctorsError,
  } = useOpdDoctors();
  const [doctorSearch, setDoctorSearch] = useState('');
  const [selectedDoctorId, setSelectedDoctorId] = useState('');
  const [regPaymentMethod, setRegPaymentMethod] = useState('CASH');
  const [regExternalRef, setRegExternalRef] = useState('');
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentIdempotencyKey, setPaymentIdempotencyKey] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [regReceipt, setRegReceipt] = useState(null);
  const [sentVisit, setSentVisit] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [duplicatePatientId, setDuplicatePatientId] = useState(null);
  const [createdResult, setCreatedResult] = useState(null);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    let active = true;
    receptionService
      .getBillingPolicy()
      .then((pol) => {
        if (active && pol) {
          setPolicy({
            registrationFee: Number(pol.registrationFee ?? 100),
            consultationFee: Number(pol.consultationFee ?? 0),
            currency: pol.currency || 'ETB',
            enabledPaymentMethods: pol.enabledPaymentMethods || ['CASH'],
          });
          if (pol.enabledPaymentMethods?.length) {
            setRegPaymentMethod(pol.enabledPaymentMethods[0]);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (opdDoctors[0]?._id) {
      setSelectedDoctorId((prev) => prev || opdDoctors[0]._id);
      setForm((prev) =>
        prev.assignedDoctorId ? prev : { ...prev, assignedDoctorId: opdDoctors[0]._id }
      );
    }
  }, [opdDoctors]);

  const update = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));

  const effectiveRegFee = form.includeRegistrationFee ? Number(policy.registrationFee ?? 100) : 0;
  const effectiveConsultFee = form.includeConsultationFee ? Number(policy.consultationFee ?? 0) : 0;
  const totalPayable = Math.round((effectiveRegFee + effectiveConsultFee) * 100) / 100;

  const getDoctorLabel = (docId) => {
    if (!docId) return 'General OPD Queue';
    const found = opdDoctors.find((d) => String(d._id) === String(docId));
    return found ? formatOpdDoctorLabel(found) : 'Selected OPD Doctor';
  };

  const submitRegistration = async ({ collectPayment = false, idempotencyKey = '' } = {}) => {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    setPaymentError('');
    setDuplicatePatientId(null);

    try {
      const targetDoctorId = form.assignedDoctorId || selectedDoctorId || null;
      const targetDocObj = targetDoctorId
        ? opdDoctors.find((d) => String(d._id) === String(targetDoctorId))
        : null;
      const resolvedRegRecipientMode = !targetDoctorId
        ? 'ALL_OPD'
        : targetDocObj?.role === 'SYSTEM_ADMIN'
        ? 'DEFAULT_ADMIN'
        : 'SPECIFIC_USER';
      const payload = {
        fullName: form.fullName.trim(),
        sex: form.sex,
        ageYears: Number(form.ageYears),
        phone: form.phone.trim(),
        address: form.address.trim(),
        bloodGroup: form.bloodGroup,
        createInitialVisit: form.createInitialVisit,
        visitType: form.visitType,
        priority: form.priority,
        assignedDoctorId: targetDoctorId,
        recipientMode: resolvedRegRecipientMode,
        chiefComplaint: form.chiefComplaint.trim(),
        includeRegistrationFee: form.includeRegistrationFee,
        includeConsultationFee: form.includeConsultationFee,
        requireRegistrationPaymentGate: false,
      };
      if (collectPayment) {
        payload.collectRegistrationPayment = {
          paymentMethod: regPaymentMethod || 'CASH',
          amount: totalPayable,
          externalTransactionRef: regExternalRef.trim(),
          notes: 'Collected at registration confirmation',
          idempotencyKey,
        };
      }

      const result = await receptionService.registerPatient(
        payload,
        collectPayment ? idempotencyKey : undefined
      );
      setCreatedResult(result);
      setRegReceipt(result.receipt || null);
      setSentVisit(
        result.visit && result.visit.status !== 'AWAITING_REGISTRATION_PAYMENT'
          ? result.visit
          : null
      );
      setSelectedDoctorId(targetDoctorId || opdDoctors[0]?._id || '');
      setPaymentModalOpen(false);
      setPaymentIdempotencyKey('');
      setRegExternalRef('');
      setForm({
        ...INITIAL_FORM,
        assignedDoctorId: opdDoctors[0]?._id || '',
      });

      const paidAmountText = `${Number(result.payment?.amount ?? totalPayable).toFixed(2)} ${policy.currency || 'ETB'}`;
      const docName =
        result.visit?.assignedDoctorId?.displayName ||
        result.visit?.assignedDoctorId?.username ||
        getDoctorLabel(targetDoctorId);

      setToast({
        title: collectPayment
          ? 'Registration Payment Confirmed & Sent to OPD'
          : t('patients.registerSuccessToastTitle'),
        message: collectPayment
          ? `${result.patient.fullName} (${result.patient.patientCode}) paid ${paidAmountText} (${result.receipt?.receiptNumber || result.payment?.paymentNumber || 'PAID'}) and was queued to ${docName}.`
          : `${result.patient.fullName} (${result.patient.patientCode}) registered and queued to ${docName}.`,
        details: [
          { label: t('patients.patientId'), value: result.patient.patientCode },
          { label: t('patients.fullName'), value: result.patient.fullName },
          ...(result.receipt?.receiptNumber
            ? [{ label: 'Receipt #', value: result.receipt.receiptNumber }]
            : []),
          { label: 'Assigned OPD Doctor', value: docName },
          {
            label: t('patients.registrationFeeLabel'),
            value: result.invoice
              ? `${paidAmountText} (${result.invoice.status})`
              : t('common.none', { defaultValue: 'Not billed' }),
          },
        ],
      });

      const isSentToOpd = result?.visit && result.visit.status !== 'AWAITING_REGISTRATION_PAYMENT';
      if (isSentToOpd) {
        showTransferSuccess({
          title: 'PATIENT SENT TO OPD SUCCESSFULLY!',
          description: `Successfully transferred to ${docName}.`,
          meta: [
            { label: 'Patient', value: result.patient.fullName },
            { label: 'ID', value: result.patient.patientCode },
            ...(result.receipt?.receiptNumber
              ? [{ label: 'Receipt', value: result.receipt.receiptNumber }]
              : []),
          ],
          dedupeKey: `reg-opd:${result.visit?._id || result.patient?._id}`,
        });
      } else {
        showTransferSuccess({
          title: 'PATIENT REGISTERED SUCCESSFULLY!',
          description: `Patient record created (${result.patient.patientCode}). Complete registration fee to send to OPD.`,
          meta: [
            { label: 'Patient', value: result.patient.fullName },
            { label: 'ID', value: result.patient.patientCode },
          ],
          dedupeKey: `reg-only:${result.patient?._id}`,
        });
      }
    } catch (err) {
      const details = err.response?.data?.details || [];
      const errMsg =
        details[0]?.message ||
        err.response?.data?.message ||
        (collectPayment
          ? 'Registration payment failed. Patient was not registered or queued to OPD.'
          : 'Failed to register patient.');
      if (err.response?.data?.errorCode === 'DUPLICATE_PATIENT' && details[0]?.existingPatientId) {
        setDuplicatePatientId(details[0].existingPatientId);
        setPaymentModalOpen(false);
        setError(errMsg);
      } else if (collectPayment) {
        setPaymentError(errMsg);
      } else {
        setError(errMsg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setPaymentError('');
    setDuplicatePatientId(null);

    if (!form.fullName.trim() || !form.phone.trim() || !form.address.trim()) {
      setError('Full name, phone number, and address are required.');
      return;
    }
    if (form.ageYears === '' || form.ageYears === null) {
      setError('Age (Years) is required.');
      return;
    }

    if (form.includeRegistrationFee && totalPayable > 0) {
      const freshKey = `reg_popup_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      setPaymentIdempotencyKey(freshKey);
      setPaymentModalOpen(true);
      return;
    }

    await submitRegistration({ collectPayment: false });
  };

  const handleCollectRegFee = async () => {
    if (!createdResult?.invoice || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const idempotencyKey = `reg_${createdResult.invoice._id}_${Date.now()}`;
      const payRes = await receptionService.confirmPayment(
        {
          invoiceId: createdResult.invoice._id,
          amount: Number(createdResult.invoice.balanceAmount ?? createdResult.invoice.totalAmount),
          paymentMethod: regPaymentMethod || 'CASH',
          notes: 'Mandatory initial patient registration payment',
        },
        idempotencyKey
      );
      setCreatedResult((prev) => (prev ? { ...prev, invoice: payRes.invoice } : prev));
      setRegReceipt(payRes.receipt);
      setToast({
        title: 'Registration Payment Confirmed',
        message: `Receipt ${payRes.receipt.receiptNumber} issued. Select an OPD doctor below and click Send to OPD.`,
        details: [
          { label: 'Receipt #', value: payRes.receipt.receiptNumber },
          { label: 'Paid', value: `${Number(payRes.payment.amount).toFixed(2)} ${policy.currency || 'ETB'}` },
        ],
      });
      showTransferSuccess({
        title: 'PAYMENT CONFIRMED SUCCESSFULLY!',
        description: `Registration fee confirmed (${payRes.receipt?.receiptNumber || 'PAID'}). Ready to send patient to OPD.`,
        meta: [
          { label: 'Receipt', value: payRes.receipt?.receiptNumber || 'PAID' },
          { label: 'Paid', value: `${Number(payRes.payment?.amount || 0).toFixed(2)} ${policy.currency || 'ETB'}` },
        ],
        dedupeKey: `reg-pay:${payRes.payment?._id || payRes.receipt?._id}`,
      });
    } catch (err) {
      setError(err.response?.data?.message || 'Registration payment confirmation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendToOpd = async () => {
    if (!createdResult?.visit || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const pickedDoc = selectedDoctorId
        ? opdDoctors.find((d) => String(d._id) === String(selectedDoctorId))
        : null;
      const updated = await receptionService.sendVisitToOpd(createdResult.visit._id, {
        assignedDoctorId: selectedDoctorId || null,
        recipientMode: !selectedDoctorId
          ? 'ALL_OPD'
          : pickedDoc?.role === 'SYSTEM_ADMIN'
          ? 'DEFAULT_ADMIN'
          : 'SPECIFIC_USER',
      });
      setSentVisit(updated);
      const docName = updated.assignedDoctorId?.displayName || updated.assignedDoctorId?.username || 'General OPD Queue';
      setToast({
        title: 'Sent to OPD Queue',
        message: `${createdResult.patient.fullName} (${createdResult.patient.patientCode}) is now waiting for ${docName}.`,
      });
      showTransferSuccess({
        title: 'PATIENT SENT TO OPD SUCCESSFULLY!',
        description: `Successfully transferred to ${docName}.`,
        meta: [
          { label: 'Patient', value: createdResult.patient.fullName },
          { label: 'ID', value: createdResult.patient.patientCode },
        ],
        dedupeKey: `send-opd:${updated._id || createdResult.visit._id}`,
      });
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to send patient to OPD.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageContent>
      <GlassToast
        isOpen={Boolean(toast)}
        type="success"
        title={toast?.title}
        message={toast?.message}
        details={toast?.details || []}
        onClose={() => setToast(null)}
        action={
          createdResult?.invoice && createdResult.invoice.status !== 'PAID'
            ? {
                label: `${t('cashier.collectPayment')} (${createdResult.invoice.invoiceNumber})`,
                onClick: () => {
                  setToast(null);
                  navigate(`/reception/cashier?invoiceId=${createdResult.invoice._id}`);
                },
              }
            : null
        }
      />

      <PageHeader
        breadcrumb={[t('roles.RECEPTIONIST'), t('nav.patientRegistration')]}
        title={t('patients.title')}
        description={t('patients.subtitle')}
      />

      <GlassNotification type="info" message={t('patients.autoIdNotice')} />

      {error && (
        <GlassNotification
          type="danger"
          message={error}
          onDismiss={() => setError('')}
        />
      )}

      {duplicatePatientId && (
        <div>
          <GlassButton
            variant="secondary"
            leftIcon={<ArrowRight size={16} />}
            onClick={() => navigate(`/reception/patients?selected=${duplicatePatientId}`)}
          >
            {t('patients.openProfile')}
          </GlassButton>
        </div>
      )}

      {createdResult && (
        <GlassPanel elevated>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', marginBottom: '0.45rem' }}>
            <CheckCircle2 size={21} style={{ color: 'var(--status-success)' }} />
            <h3 style={{ fontSize: '1.05rem', fontWeight: 800 }}>{t('patients.registerSuccess')}</h3>
          </div>
          <div style={{ display: 'flex', gap: '0.4rem 1rem', flexWrap: 'wrap', fontSize: '0.88rem', marginBottom: '0.6rem' }}>
            <div>
              <strong>{t('patients.patientId')}:</strong>{' '}
              <code>{createdResult.patient.patientCode}</code>
            </div>
            <div>
              <strong>{t('patients.fullName')}:</strong> {createdResult.patient.fullName}
            </div>
            <div>
              <strong>{t('patients.registrationFeeLabel')}:</strong>{' '}
              <code>{Number(policy.registrationFee ?? 100).toFixed(2)} {policy.currency || 'ETB'}</code>
            </div>
            {createdResult.visit && (
              <>
                <div>
                  <strong>{t('queue.visitNumber')}:</strong>{' '}
                  <code>{createdResult.visit.visitNumber}</code>
                </div>
                <div>
                  <strong>{t('queue.token')}:</strong>{' '}
                  <span className="glass-sidebar__badge">#{createdResult.visit.tokenNumber}</span>
                </div>
              </>
            )}
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.65rem' }}>
            <GlassButton
              variant="secondary"
              onClick={() =>
                navigate(`/reception/patients?selected=${createdResult.patient._id}`)
              }
            >
              {t('patients.openProfile')} &amp; {t('patients.qrCard')}
            </GlassButton>
            {createdResult.invoice && createdResult.invoice.status !== 'PAID' && (
              <GlassButton
                variant="secondary"
                leftIcon={<Receipt size={16} />}
                onClick={() => navigate(`/reception/cashier?invoiceId=${createdResult.invoice._id}`)}
              >
                {t('cashier.collectPayment')} ({createdResult.invoice.invoiceNumber})
              </GlassButton>
            )}
          </div>

          {/* Step 2 & Step 3: Registration Fee Gate -> OPD Doctor Assignment */}
          {createdResult.visit && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '0.85rem' }}>
              {createdResult.invoice && (
                <div className="glass-surface" style={{ padding: '0.85rem', borderRadius: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                  <div style={{ fontWeight: 800, fontSize: '0.9rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Step 2: Registration Payment</span>
                    <span
                      className="glass-sidebar__badge"
                      style={
                        createdResult.invoice.status === 'PAID'
                          ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
                          : { background: 'var(--status-warning-bg)', color: 'var(--status-warning)' }
                      }
                    >
                      {createdResult.invoice.status}
                    </span>
                  </div>
                  {createdResult.invoice.status !== 'PAID' ? (
                    <>
                      <div style={{ fontSize: '0.82rem', color: 'var(--status-warning)', fontWeight: 600 }}>
                        OPD dispatch is locked until {Number(createdResult.invoice.balanceAmount ?? createdResult.invoice.totalAmount).toFixed(2)} {policy.currency || 'ETB'} registration payment is confirmed.
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'end' }}>
                        <GlassSelect
                          label="Method"
                          value={regPaymentMethod}
                          onChange={(e) => setRegPaymentMethod(e.target.value)}
                          options={(policy.enabledPaymentMethods || ['CASH']).map((m) => ({ value: m, label: m }))}
                        />
                        <GlassButton
                          size="sm"
                          loading={submitting}
                          leftIcon={<CreditCard size={14} />}
                          onClick={handleCollectRegFee}
                        >
                          Collect {Number(createdResult.invoice.balanceAmount ?? createdResult.invoice.totalAmount).toFixed(2)} {policy.currency || 'ETB'}
                        </GlassButton>
                      </div>
                    </>
                  ) : (
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', fontSize: '0.84rem' }}>
                      <span style={{ color: 'var(--status-success)', fontWeight: 700 }}>
                        Paid ({regReceipt?.receiptNumber || createdResult.invoice.invoiceNumber})
                      </span>
                      {regReceipt?._id && (
                        <GlassButton
                          size="sm"
                          variant="secondary"
                          leftIcon={<Printer size={13} />}
                          onClick={async () => {
                            const blob = await receptionService.downloadReceiptPdf(regReceipt._id);
                            const url = URL.createObjectURL(blob);
                            window.open(url, '_blank', 'noopener,noreferrer') || Object.assign(document.createElement('a'), { href: url, download: `${regReceipt.receiptNumber}.pdf` }).click();
                          }}
                        >
                          Receipt PDF
                        </GlassButton>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="glass-surface" style={{ padding: '0.85rem', borderRadius: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                <div style={{ fontWeight: 800, fontSize: '0.9rem' }}>
                  Step 3: Assign OPD Doctor &amp; Send to OPD
                </div>
                {sentVisit ? (
                  <div style={{ color: 'var(--status-success)', fontWeight: 700, fontSize: '0.86rem' }}>
                    Sent to{' '}
                    {sentVisit.assignedDoctorId?.displayName ||
                      sentVisit.assignedDoctorId?.username ||
                      (typeof sentVisit.assignedDoctorId === 'string'
                        ? getDoctorLabel(sentVisit.assignedDoctorId)
                        : 'OPD Queue')}{' '}
                    (Status: {sentVisit.status})
                  </div>
                ) : (
                  <>
                    <GlassInput
                      placeholder="Search OPD doctor (e.g. OPD 1, OPD 2)..."
                      value={doctorSearch}
                      onChange={(e) => setDoctorSearch(e.target.value)}
                      leftIcon={<Search size={14} />}
                    />
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'end' }}>
                      <div style={{ flex: '1 1 180px' }}>
                        <GlassSelect
                          label="Select OPD Doctor *"
                          value={selectedDoctorId}
                          disabled={createdResult.invoice && createdResult.invoice.status !== 'PAID'}
                          onChange={(e) => setSelectedDoctorId(e.target.value)}
                          options={buildOpdDoctorSelectOptions(opdDoctors, {
                            search: doctorSearch,
                            loading: opdDoctorsLoading,
                            error: opdDoctorsError,
                            includeGeneralQueue: true,
                            generalQueueLabel: 'General OPD Queue',
                          })}
                        />
                      </div>
                      <GlassButton
                        size="sm"
                        disabled={(createdResult.invoice && createdResult.invoice.status !== 'PAID') || submitting}
                        loading={submitting}
                        leftIcon={<Send size={14} />}
                        onClick={handleSendToOpd}
                      >
                        Send to OPD
                      </GlassButton>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </GlassPanel>
      )}

      <GlassPanel>
        <form onSubmit={handleSubmit} className="bmc-form">
          <div className="glass-surface bmc-form-section">
            <div className="bmc-form-section__head">
              <h3 className="bmc-form-section__title">
                <UserPlus size={15} style={{ color: 'var(--accent-primary)' }} />
                <span>Patient Demographics</span>
              </h3>
              <span className="bmc-form-section__sub">
                Required fields marked with *
              </span>
            </div>
            <div className="bmc-form-grid bmc-form-grid--3">
              <GlassInput
                label={`${t('patients.fullName')} *`}
                placeholder="e.g. Abebe Kebede"
                value={form.fullName}
                onChange={(e) => update('fullName', e.target.value)}
                required
              />
              <GlassSelect
                label={`${t('patients.sex')} *`}
                value={form.sex}
                onChange={(e) => update('sex', e.target.value)}
                options={[
                  { value: 'MALE', label: t('patients.male') },
                  { value: 'FEMALE', label: t('patients.female') },
                ]}
              />
              <GlassInput
                label={`${t('patients.ageYears')} *`}
                type="number"
                min="0"
                max="130"
                value={form.ageYears}
                onChange={(e) => update('ageYears', e.target.value)}
                required
              />
              <GlassInput
                label={`${t('patients.phone')} *`}
                placeholder="e.g. +251911223344"
                value={form.phone}
                onChange={(e) => update('phone', e.target.value)}
                required
              />
              <GlassInput
                label={`${t('patients.address')} *`}
                placeholder="e.g. Addis Ababa"
                value={form.address}
                onChange={(e) => update('address', e.target.value)}
                required
              />
              <GlassSelect
                label={t('patients.bloodGroup')}
                value={form.bloodGroup}
                onChange={(e) => update('bloodGroup', e.target.value)}
                options={['UNKNOWN', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map(
                  (bg) => ({ value: bg, label: bg })
                )}
              />
            </div>
          </div>

          <div className="glass-surface bmc-form-section">
            <div className="bmc-form-section__head">
              <h3 className="bmc-form-section__title">{t('patients.newVisit')}</h3>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  padding: '0.2rem 0.6rem',
                  borderRadius: '999px',
                  background: 'var(--accent-soft)',
                  color: 'var(--accent-primary)',
                }}
              >
                <Lock size={12} />
                <span>
                  {t('patients.registrationFeeLabel')}:{' '}
                  {Number(policy.registrationFee ?? 100).toFixed(2)} {policy.currency || 'ETB'}
                </span>
              </div>
            </div>

            <div className="bmc-form-grid bmc-form-grid--3">
              <GlassSelect
                label={t('patients.visitType')}
                value={form.visitType}
                onChange={(e) => update('visitType', e.target.value)}
                options={[
                  { value: 'NEW', label: 'NEW' },
                  { value: 'FOLLOW_UP', label: 'FOLLOW_UP' },
                  { value: 'EMERGENCY', label: 'EMERGENCY' },
                ]}
              />
              <GlassSelect
                label={t('patients.priority')}
                value={form.priority}
                onChange={(e) => update('priority', e.target.value)}
                options={[
                  { value: 'NORMAL', label: 'NORMAL' },
                  { value: 'URGENT', label: 'URGENT' },
                  { value: 'EMERGENCY', label: 'EMERGENCY' },
                ]}
              />
              <GlassInput
                label={t('patients.chiefComplaint')}
                value={form.chiefComplaint}
                onChange={(e) => update('chiefComplaint', e.target.value)}
              />
              <GlassInput
                label={`${t('patients.registrationFeeLabel')} (${t('common.fixedByAdmin', { defaultValue: 'Admin Controlled' })})`}
                value={`${Number(policy.registrationFee ?? 100).toFixed(2)} ${policy.currency || 'ETB'}`}
                readOnly
                disabled
              />
              <GlassInput
                label="Search OPD Doctor"
                placeholder="Filter OPD doctor..."
                value={doctorSearch}
                onChange={(e) => setDoctorSearch(e.target.value)}
                leftIcon={<Search size={14} />}
              />
              <GlassSelect
                label="Select OPD Doctor"
                value={form.assignedDoctorId || ''}
                onChange={(e) => {
                  update('assignedDoctorId', e.target.value);
                  setSelectedDoctorId(e.target.value);
                }}
                options={buildOpdDoctorSelectOptions(opdDoctors, {
                  search: doctorSearch,
                  loading: opdDoctorsLoading,
                  error: opdDoctorsError,
                  includeGeneralQueue: true,
                  generalQueueLabel: 'General OPD Queue',
                })}
              />
            </div>

            <div className="bmc-form-meta-row">
              <span
                className="glass-sidebar__badge"
                style={{
                  padding: '0.26rem 0.6rem',
                  background: 'var(--status-info-bg)',
                  color: 'var(--status-info)',
                  fontWeight: 700,
                }}
              >
                Registration Fee: {Number(policy.registrationFee ?? 100).toFixed(2)} {policy.currency || 'ETB'} (Collected via payment confirmation popup before OPD dispatch)
              </span>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={form.includeConsultationFee}
                  onChange={(e) => update('includeConsultationFee', e.target.checked)}
                />
                <span>{t('patients.includeConsultFee')}</span>
              </label>
            </div>

            <div className="bmc-form-actions bmc-form-actions--between bmc-form-actions--divider">
              <span className="bmc-form-actions__note">
                <Receipt size={14} />
                <span>
                  Payable at confirmation:{' '}
                  <strong>
                    {totalPayable.toFixed(2)} {policy.currency || 'ETB'}
                  </strong>
                </span>
              </span>
              <GlassButton
                type="submit"
                loading={submitting}
                disabled={submitting}
                leftIcon={<UserPlus size={16} />}
              >
                {t('reception.registerNewPatient')}
              </GlassButton>
            </div>
          </div>
        </form>
      </GlassPanel>

      <GlassModal
        isOpen={paymentModalOpen}
        onClose={() => {
          if (submitting) return;
          setPaymentModalOpen(false);
          setPaymentError('');
        }}
        title="Confirm Registration Payment"
        size="lg"
        footer={
          <>
            <GlassButton
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => {
                setPaymentModalOpen(false);
                setPaymentError('');
              }}
            >
              Back to Registration
            </GlassButton>
            <GlassButton
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => {
                setPaymentModalOpen(false);
                setPaymentError('');
              }}
            >
              Cancel
            </GlassButton>
            <GlassButton
              type="button"
              loading={submitting}
              disabled={submitting}
              leftIcon={<CreditCard size={16} />}
              onClick={() =>
                submitRegistration({
                  collectPayment: true,
                  idempotencyKey: paymentIdempotencyKey,
                })
              }
            >
              Confirm Payment & Register Patient
            </GlassButton>
          </>
        }
      >
        <div className="bmc-form">
          {paymentError && (
            <GlassNotification
              type="danger"
              message={paymentError}
              onDismiss={() => setPaymentError('')}
            />
          )}

          <div
            className="glass-surface bmc-form-section bmc-form-grid bmc-form-grid--2"
            style={{ fontSize: '0.88rem' }}
          >
            <div>
              <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Patient Full Name</div>
              <div style={{ fontWeight: 700 }}>{form.fullName.trim() || '—'}</div>
            </div>
            <div>
              <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Patient ID</div>
              <div style={{ fontWeight: 700 }}>Auto-generated on payment confirmation</div>
            </div>
            <div>
              <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Registration Date</div>
              <div style={{ fontWeight: 600 }}>{new Date().toLocaleDateString()}</div>
            </div>
            <div>
              <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Selected OPD Doctor</div>
              <div style={{ fontWeight: 700, color: 'var(--accent-primary)' }}>
                {getDoctorLabel(form.assignedDoctorId || selectedDoctorId)}
              </div>
            </div>
          </div>

          <div className="glass-surface bmc-form-section bmc-form-section--compact">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem' }}>
              <span>Payment Description</span>
              <strong>New Patient Registration Fee</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem' }}>
              <span>Registration Fee (Admin Controlled)</span>
              <span>
                {effectiveRegFee.toFixed(2)} {policy.currency || 'ETB'}
              </span>
            </div>
            {effectiveConsultFee > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem' }}>
                <span>OPD Consultation Fee</span>
                <span>
                  {effectiveConsultFee.toFixed(2)} {policy.currency || 'ETB'}
                </span>
              </div>
            )}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                paddingTop: '0.4rem',
                borderTop: '1px solid var(--glass-border)',
                fontSize: '1rem',
                fontWeight: 800,
              }}
            >
              <span>Total Payable</span>
              <span style={{ color: 'var(--accent-primary)' }}>
                {totalPayable.toFixed(2)} {policy.currency || 'ETB'}
              </span>
            </div>
          </div>

          <div className="bmc-form-grid bmc-form-grid--2">
            <GlassSelect
              label="Payment Method"
              value={regPaymentMethod}
              onChange={(e) => setRegPaymentMethod(e.target.value)}
              options={(policy.enabledPaymentMethods || ['CASH']).map((m) => ({
                value: m,
                label: m,
              }))}
            />
            <GlassInput
              label="Transaction / Receipt Reference (Optional)"
              placeholder="e.g. TXN-12345"
              value={regExternalRef}
              onChange={(e) => setRegExternalRef(e.target.value)}
            />
          </div>
        </div>
      </GlassModal>
    </PageContent>
  );
}
