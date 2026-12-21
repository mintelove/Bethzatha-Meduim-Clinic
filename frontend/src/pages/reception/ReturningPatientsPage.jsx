import { useCallback, useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, QrCode, Edit3, PlusCircle, Download, Printer, Send, RefreshCw } from 'lucide-react';
import {
  GlassPanel,
  GlassInput,
  GlassSelect,
  GlassButton,
  GlassTable,
  GlassModal,
  GlassNotification,
  GlassDateFilterBar,
} from '../../components/glass';
import {
  buildDateFilterQueryParams,
  parseDateFilterFromSearchParams,
  applyDateFilterToSearchParams,
} from '../../utils/dateFilter';
import { receptionService } from '../../services/reception.service';
import { labService } from '../../services/lab.service';
import { advancedService } from '../../services/advanced.service';
import { useTransferSuccess } from '../../context/TransferSuccessContext';
import { getPatientStatusToneMeta } from '../../utils/visitStatus';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import PatientHistoryModal from '../../components/common/PatientHistoryModal';
import ReactivatePatientCardModal from '../../components/common/ReactivatePatientCardModal';

export default function ReturningPatientsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showTransferSuccess } = useTransferSuccess();

  const [query, setQuery] = useState('');
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);

  const [profile, setProfile] = useState(null);
  const [qrCard, setQrCard] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [visitOpen, setVisitOpen] = useState(false);
  const [reactivateTarget, setReactivateTarget] = useState(null);
  const [qrScanOpen, setQrScanOpen] = useState(false);
  const [qrInput, setQrInput] = useState('');
  const [opdDoctors, setOpdDoctors] = useState([]);
  const [doctorSearch, setDoctorSearch] = useState('');
  const [patientAppointments, setPatientAppointments] = useState([]);
  const [visitForm, setVisitForm] = useState({
    visitType: 'FOLLOW_UP',
    priority: 'NORMAL',
    assignedDoctorId: '',
    chiefComplaint: '',
    includeRegistrationFee: false,
    includeConsultationFee: false,
  });
  const [submitting, setSubmitting] = useState(false);
  const [historyPatientId, setHistoryPatientId] = useState(null);

  useEffect(() => {
    if (typeof labService.getOpdDoctors === 'function') {
      labService
        .getOpdDoctors()
        .then((docs) => {
          if (Array.isArray(docs)) setOpdDoctors(docs);
        })
        .catch(() => {});
    }
  }, []);

  const registeredTodayOnly = searchParams.get('registeredToday') === 'true';
  const [dateFilter, setDateFilter] = useState(() =>
    registeredTodayOnly
      ? { ...parseDateFilterFromSearchParams(searchParams, 'TODAY'), preset: 'TODAY' }
      : parseDateFilterFromSearchParams(searchParams, 'ALL')
  );

  const handleDateFilterChange = (nextFilter) => {
    setDateFilter(nextFilter);
    const params = new URLSearchParams(searchParams);
    params.delete('registeredToday');
    ['preset', 'datePreset', 'date', 'singleDate', 'startDate', 'endDate', 'dateRanges'].forEach((k) =>
      params.delete(k)
    );
    applyDateFilterToSearchParams(params, nextFilter, 'ALL');
    setSearchParams(params, { replace: true });
  };

  const loadPatients = useCallback(async () => {
    setLoading(true);
    try {
      const effectiveFilter = registeredTodayOnly
        ? { ...dateFilter, preset: 'TODAY' }
        : dateFilter;
      const data = await receptionService.searchPatients({
        q: query.trim() || undefined,
        limit: effectiveFilter.preset === 'ALL' ? 25 : 100,
        ...buildDateFilterQueryParams(effectiveFilter),
      });
      setPatients(data.patients || []);
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to search patients.',
      });
    } finally {
      setLoading(false);
    }
  }, [query, registeredTodayOnly, dateFilter]);

  useEffect(() => {
    loadPatients();
  }, [loadPatients]);

  const openPatientProfile = useCallback(async (id) => {
    try {
      const [data, qr, apptRes] = await Promise.all([
        receptionService.getPatientProfile(id),
        receptionService.getPatientQrCard(id),
        advancedService.listAppointments({ patientId: id, limit: 15 }).catch(() => ({ data: { appointments: [] } })),
      ]);
      setProfile(data);
      setQrCard(qr);
      setPatientAppointments(apptRes?.data?.appointments || []);
      setEditForm({
        fullName:
          data.patient.fullName ||
          [data.patient.firstName, data.patient.middleName, data.patient.lastName]
            .filter(Boolean)
            .join(' '),
        sex: data.patient.sex,
        ageYears: data.patient.ageYears ?? '',
        phone: data.patient.phone,
        address: data.patient.address,
      });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load patient profile.',
      });
    }
  }, []);

  useEffect(() => {
    const selected = searchParams.get('selected');
    if (selected) {
      openPatientProfile(selected);
    }
  }, [searchParams, openPatientProfile]);

  useEffect(() => {
    if (searchParams.get('reactivate') === 'true' && profile?.patient) {
      setReactivateTarget({
        ...profile.patient,
        roleSummary: {
          ...(profile.roleSummary || {}),
          lastVisitDate: profile.visits?.[0]?.createdAt || null,
          lastVisitNumber: profile.visits?.[0]?.visitNumber || null,
          lastVisitStatus: profile.visits?.[0]?.status || null,
          totalVisits: profile.visits?.length || 0,
        },
      });
      setVisitOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('reactivate');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, profile, setSearchParams]);

  const openReactivateModal = (patientRow) => {
    setReactivateTarget(patientRow);
    setVisitForm({
      visitType: 'FOLLOW_UP',
      priority: 'NORMAL',
      assignedDoctorId: '',
      chiefComplaint: '',
      includeRegistrationFee: false,
      includeConsultationFee: false,
    });
    setDoctorSearch('');
    setVisitOpen(true);
  };

  const handleSaveDemographics = async (e) => {
    e.preventDefault();
    if (!profile?.patient) return;
    setSubmitting(true);
    try {
      await receptionService.updatePatientDemographics(profile.patient._id, {
        ...editForm,
        ageYears: editForm.ageYears === '' ? null : Number(editForm.ageYears),
      });
      setEditOpen(false);
      setFeedback({ type: 'success', message: 'Patient demographics updated.' });
      openPatientProfile(profile.patient._id);
      loadPatients();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to update demographics.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateVisit = async (e) => {
    e.preventDefault();
    const targetPatient = reactivateTarget || profile?.patient;
    if (!targetPatient) return;
    setSubmitting(true);
    try {
      const payload = {
        visitType: visitForm.visitType,
        priority: visitForm.priority,
        assignedDoctorId: visitForm.assignedDoctorId || null,
        chiefComplaint: visitForm.chiefComplaint,
        includeConsultationFee: Boolean(visitForm.includeConsultationFee),
      };
      const res =
        typeof receptionService.reactivatePatientCard === 'function'
          ? await receptionService.reactivatePatientCard(targetPatient._id, payload)
          : await receptionService.createVisit({
              patientId: targetPatient._id,
              ...payload,
              isReturningVisit: true,
              includeRegistrationFee: false,
            });
      setVisitOpen(false);
      setReactivateTarget(null);
      setFeedback({
        type: 'success',
        message: `Patient card reactivated (0.00 ETB registration fee). Visit ${res.visit.visitNumber} created (Token #${res.visit.tokenNumber}) and sent to OPD.`,
      });
      showTransferSuccess({
        title: 'PATIENT CARD REACTIVATED & SENT TO OPD!',
        description: `Returning patient reactivated (0.00 ETB registration fee) and transferred to OPD Queue (Token #${res.visit.tokenNumber}).`,
        meta: [
          { label: 'Patient', value: targetPatient.fullName },
          { label: 'Patient ID', value: targetPatient.patientCode },
          { label: 'New Visit', value: res.visit.visitNumber },
          { label: 'Reg Fee', value: '0.00 ETB' },
        ],
        dedupeKey: `reactivate-card:${res.visit._id}`,
      });
      await Promise.all([openPatientProfile(targetPatient._id), loadPatients()]);
    } catch (err) {
      setFeedback({
        type: 'warning',
        message: err.response?.data?.message || 'Failed to reactivate patient card.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadQrPdf = async () => {
    if (!profile?.patient) return;
    const blob = await receptionService.downloadPatientQrCardPdf(profile.patient._id);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${profile.patient.patientCode}-qr-card.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const columns = [
    {
      key: 'patientCode',
      header: t('patients.patientId'),
      render: (row) => <code>{row.patientCode}</code>,
    },
    { key: 'fullName', header: t('patients.fullName') },
    { key: 'phone', header: t('patients.phone') },
    {
      key: 'registrationDate',
      header: 'Registered',
      render: (row) =>
        row.registrationDate || row.createdAt
          ? new Date(row.registrationDate || row.createdAt).toLocaleDateString()
          : '—',
    },
    {
      key: 'previousVisit',
      header: 'Last Visit & Summary',
      render: (row) => (
        <div style={{ fontSize: '0.78rem' }}>
          <div>
            {row.roleSummary?.lastVisitDate
              ? new Date(row.roleSummary.lastVisitDate).toLocaleDateString()
              : 'No visits yet'}
          </div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.73rem' }}>
            {row.roleSummary?.previousVisitSummary || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'currentStatus',
      header: 'Status',
      render: (row) => {
        const st = row.currentStatus;
        if (!st) return <span className="glass-sidebar__badge">Registered</span>;
        const toneMeta = getPatientStatusToneMeta(st.tone);
        return (
          <span className={`patient-status-pill ${toneMeta.className}`}>
            {row.hasRecentActivity && <span className="activity-new-tag">NEW</span>}
            {st.label}
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: t('common.actions'),
      render: (row) => {
        const hasActive = Boolean(row.roleSummary?.hasActiveVisit);
        const hasUnpaidReg = Boolean(row.roleSummary?.hasUnpaidInitialRegistration);
        return (
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <GlassButton
              size="sm"
              variant="primary"
              disabled={hasActive || hasUnpaidReg}
              leftIcon={<RefreshCw size={13} />}
              title={
                hasActive
                  ? `Active visit: ${row.roleSummary?.activeVisitNumber || 'In Progress'}`
                  : hasUnpaidReg
                  ? 'Initial registration fee unpaid — collect in Cashier first'
                  : 'Reactivate returning patient card (0.00 ETB registration fee)'
              }
              onClick={() => openReactivateModal(row)}
              data-testid={`reactivate-btn-${row.patientCode}`}
            >
              {hasActive ? 'Active Visit' : 'Reactivate Patient Card'}
            </GlassButton>
            <GlassButton
              size="sm"
              variant="secondary"
              onClick={() => {
                setSearchParams({ selected: row._id });
                openPatientProfile(row._id);
              }}
            >
              {t('patients.openProfile')}
            </GlassButton>
            <GlassButton
              size="sm"
              variant="ghost"
              onClick={() => setHistoryPatientId(row._id)}
            >
              View History
            </GlassButton>
          </div>
        );
      },
    },
  ];

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.RECEPTIONIST'), t('nav.patientSearch')]}
        title={t('patients.returningTitle')}
        description={t('patients.returningSubtitle')}
        actions={
          <GlassButton size="sm" variant="secondary" leftIcon={<QrCode size={15} />} onClick={() => setQrScanOpen(true)}>
            Scan / Lookup QR Card
          </GlassButton>
        }
      />

      {feedback && (
        <GlassNotification
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <GlassPanel>
        <div style={{ marginBottom: '0.85rem' }}>
          <GlassDateFilterBar
            compact
            value={dateFilter}
            onChange={handleDateFilterChange}
            defaultPreset="ALL"
            clearPreset="ALL"
            label="Registration Date"
          />
        </div>
        <div style={{ marginBottom: '1rem', display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ flex: '1 1 260px' }}>
            <GlassInput
              placeholder={t('patients.searchPlaceholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              leftIcon={<Search size={16} />}
            />
          </div>
          {registeredTodayOnly && (
            <GlassButton
              size="sm"
              variant="secondary"
              onClick={() => {
                const next = new URLSearchParams(searchParams);
                next.delete('registeredToday');
                setSearchParams(next);
              }}
            >
              Filter: Today&apos;s Registrations ×
            </GlassButton>
          )}
        </div>
        <GlassTable
          columns={columns}
          rows={patients}
          rowKey="_id"
          emptyMessage={loading ? t('common.loading') : t('patients.noPatients')}
        />
      </GlassPanel>

      {profile && (
        <GlassPanel elevated>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              flexWrap: 'wrap',
              gap: '1rem',
              marginBottom: '1rem',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: '1.2rem', fontWeight: 800 }}>
                  {profile.patient.fullName}
                </h3>
                <span className="glass-sidebar__badge">{profile.patient.patientCode}</span>
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginTop: '0.25rem' }}>
                {profile.patient.sex} · {profile.patient.phone} · {profile.patient.address}
              </p>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginTop: '0.2rem' }}>
                Registered: {new Date(profile.patient.registrationDate || profile.patient.createdAt).toLocaleDateString()} · Last Visit:{' '}
                {profile.visits?.[0]?.createdAt ? new Date(profile.visits[0].createdAt).toLocaleString() : 'None yet'} · Total Visits: {profile.visits?.length || 0}
              </p>
            </div>

            <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
              <GlassButton
                size="sm"
                variant="secondary"
                leftIcon={<Edit3 size={15} />}
                onClick={() => setEditOpen(true)}
              >
                {t('patients.editDemographics')}
              </GlassButton>
              <GlassButton
                size="sm"
                variant="secondary"
                leftIcon={<Printer size={15} />}
                onClick={() => window.print()}
              >
                Print QR Card
              </GlassButton>
              <GlassButton
                size="sm"
                variant="secondary"
                leftIcon={<Download size={15} />}
                onClick={handleDownloadQrPdf}
              >
                {t('patients.downloadQrPdf')}
              </GlassButton>
              <GlassButton
                size="sm"
                leftIcon={<RefreshCw size={15} />}
                onClick={() =>
                  openReactivateModal({
                    ...profile.patient,
                    roleSummary: {
                      lastVisitDate: profile.visits?.[0]?.createdAt || null,
                      lastVisitNumber: profile.visits?.[0]?.visitNumber || null,
                      lastVisitStatus: profile.visits?.[0]?.status || null,
                      totalVisits: profile.visits?.length || 0,
                    },
                  })
                }
              >
                Reactivate Patient Card
              </GlassButton>
            </div>
          </div>

          {profile.visits?.some((v) => v.status === 'AWAITING_REGISTRATION_PAYMENT') && (
            <div style={{ marginBottom: '0.9rem' }}>
              <GlassNotification
                type="warning"
                title="Pending Initial Registration Payment"
                message="This patient's new-patient registration payment was interrupted. Collect the unpaid fee in Cashier before OPD dispatch — do not create a duplicate registration."
                action={{
                  label: 'Collect in Cashier',
                  onClick: () => navigate(`/reception/cashier?status=UNPAID&q=${encodeURIComponent(profile.patient.patientCode)}`),
                }}
              />
            </div>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: '1rem',
            }}
          >
            {qrCard && (
              <div
                className="glass-surface"
                style={{
                  padding: '1rem',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '1rem',
                }}
              >
                <img
                  src={qrCard.qrDataUrl}
                  alt={profile.patient.patientCode}
                  style={{ width: 96, height: 96, borderRadius: '8px', background: '#fff', padding: '4px' }}
                />
                <div style={{ fontSize: '0.82rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700 }}>
                    <QrCode size={15} />
                    <span>{t('patients.qrCard')}</span>
                  </div>
                  <div style={{ color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                    ID: {profile.patient.patientCode}
                  </div>
                  <div style={{ color: 'var(--text-muted)' }}>
                    Reg: {new Date(profile.patient.registrationDate).toLocaleDateString()}
                  </div>
                </div>
              </div>
            )}

            <div
              className="glass-surface"
              style={{ padding: '1rem', borderRadius: 'var(--radius-md)', gridColumn: 'span 2' }}
            >
              <div style={{ fontWeight: 700, marginBottom: '0.6rem' }}>
                {t('patients.visitHistory')} ({profile.visits?.length || 0})
              </div>
              <GlassTable
                columns={[
                  { key: 'visitNumber', header: t('queue.visitNumber') },
                  {
                    key: 'tokenNumber',
                    header: t('queue.token'),
                    render: (v) => `#${v.tokenNumber}`,
                  },
                  { key: 'visitType', header: t('patients.visitType') },
                  { key: 'status', header: t('common.status') },
                  {
                    key: 'createdAt',
                    header: t('queue.regTime'),
                    render: (v) => new Date(v.createdAt).toLocaleString(),
                  },
                ]}
                rows={profile.visits || []}
                rowKey="_id"
              />
            </div>
          </div>

          {patientAppointments.some((a) => ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'].includes(a.status)) && (
            <div className="glass-surface" style={{ padding: '0.9rem', borderRadius: 'var(--radius-md)', marginTop: '0.85rem' }}>
              <div style={{ fontWeight: 700, marginBottom: '0.5rem' }}>
                Scheduled Appointments (No Registration Fee on Check-In)
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                {patientAppointments
                  .filter((a) => ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'].includes(a.status))
                  .map((a) => (
                    <div key={a._id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.84rem' }}>
                      <div>
                        <code>{a.appointmentNumber}</code> · {a.appointmentDate} {a.appointmentTime} · Dr. {a.doctorId?.displayName || a.doctorId?.username || '—'} ({a.reason})
                      </div>
                      <GlassButton
                        size="sm"
                        leftIcon={<Send size={13} />}
                        onClick={async () => {
                          try {
                            const res = await advancedService.checkInAppointment(a._id, { doctorId: a.doctorId?._id });
                            setFeedback({
                              type: 'success',
                              message: `Appointment ${a.appointmentNumber} checked in (${res.visit?.visitNumber}) with 0 ETB registration fee & sent to OPD.`,
                            });
                            showTransferSuccess({
                              title: 'PATIENT SENT TO OPD SUCCESSFULLY!',
                              description: `Appointment ${a.appointmentNumber} checked in and transferred to OPD.`,
                              meta: [
                                { label: 'Patient', value: profile.patient.fullName },
                                ...(res.visit?.visitNumber ? [{ label: 'Visit', value: res.visit.visitNumber }] : []),
                              ],
                              dedupeKey: `checkin-returning:${a._id}`,
                            });
                            openPatientProfile(profile.patient._id);
                          } catch (err) {
                            setFeedback({ type: 'danger', message: err.response?.data?.message || 'Check-in failed.' });
                          }
                        }}
                      >
                        Check In &amp; Send to OPD
                      </GlassButton>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {profile.invoices?.some((inv) => inv.status !== 'PAID') && (
            <div style={{ marginTop: '0.85rem' }}>
              <GlassButton onClick={() => navigate('/reception/cashier')}>
                {t('cashier.collectPayment')}
              </GlassButton>
            </div>
          )}
        </GlassPanel>
      )}

      <GlassModal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        title={t('patients.editDemographics')}
        closeLabel={t('common.close')}
      >
        <form onSubmit={handleSaveDemographics} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <GlassInput
            label={t('patients.fullName')}
            value={editForm.fullName || ''}
            onChange={(e) => setEditForm((p) => ({ ...p, fullName: e.target.value }))}
            required
          />
          <GlassInput
            label={t('patients.phone')}
            value={editForm.phone || ''}
            onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))}
            required
          />
          <GlassInput
            label={t('patients.address')}
            value={editForm.address || ''}
            onChange={(e) => setEditForm((p) => ({ ...p, address: e.target.value }))}
            required
          />
          <GlassInput
            label={t('patients.ageYears')}
            type="number"
            value={editForm.ageYears ?? ''}
            onChange={(e) => setEditForm((p) => ({ ...p, ageYears: e.target.value }))}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <GlassButton variant="secondary" onClick={() => setEditOpen(false)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit" loading={submitting}>
              {t('common.save')}
            </GlassButton>
          </div>
        </form>
      </GlassModal>

      <ReactivatePatientCardModal
        isOpen={visitOpen}
        patient={reactivateTarget || profile?.patient || null}
        onClose={() => {
          setVisitOpen(false);
          setReactivateTarget(null);
        }}
        onSuccess={async (res) => {
          const targetId = (reactivateTarget || profile?.patient)?._id;
          setFeedback({
            type: 'success',
            message: `Patient card reactivated (0.00 ETB registration fee). Visit ${res.visit.visitNumber} created (Token #${res.visit.tokenNumber}) and sent to OPD.`,
          });
          await Promise.all([
            targetId ? openPatientProfile(targetId) : Promise.resolve(),
            loadPatients(),
          ]);
        }}
      />

      <GlassModal
        isOpen={qrScanOpen}
        onClose={() => setQrScanOpen(false)}
        title="Scan / Verify Patient QR Card"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!qrInput.trim()) return;
            setSubmitting(true);
            try {
              const res = await advancedService.lookupPatientByQr(qrInput.trim());
              setQrScanOpen(false);
              setQrInput('');
              setSearchParams({ selected: res.patient._id });
              openPatientProfile(res.patient._id);
              setFeedback({ type: 'success', message: `QR Verified: ${res.patient.fullName} (${res.patient.patientCode})` });
            } catch (err) {
              setFeedback({ type: 'danger', message: err.response?.data?.message || 'Invalid QR card reference.' });
            } finally {
              setSubmitting(false);
            }
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}
        >
          <GlassInput
            label="QR Scanner Input / Patient Code *"
            placeholder='Paste scanned QR JSON or Patient ID (e.g. BMC-000001)'
            required
            value={qrInput}
            onChange={(e) => setQrInput(e.target.value)}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <GlassButton type="button" variant="ghost" onClick={() => setQrScanOpen(false)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit" loading={submitting}>
              Verify & Open Profile
            </GlassButton>
          </div>
        </form>
      </GlassModal>

      <PatientHistoryModal
        isOpen={Boolean(historyPatientId)}
        patientId={historyPatientId}
        onClose={() => setHistoryPatientId(null)}
      />
    </PageContent>
  );
}
