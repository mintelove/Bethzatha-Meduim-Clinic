import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  BellRing,
  Clock,
  Stethoscope,
  FlaskConical,
  FileSearch,
  CheckCircle2,
  ArrowRight,
  Pill,
  FileText,
  Search,
  Users,
  CalendarClock,
  ScanLine,
} from 'lucide-react';
import {
  GlassButton,
  GlassInput,
  GlassNotification,
  GlassStatCard,
} from '../../components/glass';
import CommandCenterHeader from '../../components/dashboard/CommandCenterHeader';
import DashboardSection from '../../components/dashboard/DashboardSection';
import NewPatientArrivalsSection from '../../components/dashboard/NewPatientArrivalsSection';
import LiveQueueBoard from '../../components/dashboard/LiveQueueBoard';
import { CircularProgressRing } from '../../components/dashboard/InteractiveCharts';
import PatientFlowPipeline from '../../components/dashboard/PatientFlowPipeline';
import AppointmentsCommandCard from '../../components/dashboard/AppointmentsCommandCard';
import { SystemNotificationsPanel } from '../../components/dashboard/RecentActivityTables';
import { opdService } from '../../services/opd.service';
import { receptionService } from '../../services/reception.service';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import PatientHistoryModal from '../../components/common/PatientHistoryModal';
import { getPatientStatusToneMeta } from '../../utils/visitStatus';

export default function OpdDashboardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const auth = useAuth();
  const socketCtx = useSocket();
  const user = auth?.user;

  const [compact, setCompact] = useState(false);
  const [arrivalVisitIds, setArrivalVisitIds] = useState([]);
  const [newArrivalsCount, setNewArrivalsCount] = useState(0);
  const [data, setData] = useState({
    waitingCount: 0,
    inConsultationCount: 0,
    awaitingInvestigationCount: 0,
    awaitingLabResultsCount: 0,
    completedConsultationsCount: 0,
    liveQueue: [],
    commandCenter: null,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [patientQuery, setPatientQuery] = useState('');
  const [patientResults, setPatientResults] = useState([]);
  const [searchingPatients, setSearchingPatients] = useState(false);
  const [historyPatientId, setHistoryPatientId] = useState(null);

  const loadDashboard = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await opdService.getDashboard();
      setData(res);
    } catch (err) {
      if (!silent) {
        setError(err.response?.data?.message || 'Failed to load OPD dashboard.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadDashboard({ silent: true });
    socket.on('queue:updated', refresh);
    socket.on('payment:confirmed', refresh);
    socket.on('lab:result_ready', refresh);
    socket.on('ultrasound:updated', refresh);
    socket.on('ultrasound:paid', refresh);
    socket.on('pharmacy:prescription_created', refresh);
    socket.on('pharmacy:prescription_paid', refresh);
    socket.on('pharmacy:prescription_dispensed', refresh);
    return () => {
      socket.off('queue:updated', refresh);
      socket.off('payment:confirmed', refresh);
      socket.off('lab:result_ready', refresh);
      socket.off('ultrasound:updated', refresh);
      socket.off('ultrasound:paid', refresh);
      socket.off('pharmacy:prescription_created', refresh);
      socket.off('pharmacy:prescription_paid', refresh);
      socket.off('pharmacy:prescription_dispensed', refresh);
    };
  }, [socketCtx?.socket, loadDashboard]);

  useEffect(() => {
    if ((socketCtx?.reconnectCount || 0) > 0) {
      loadDashboard({ silent: true });
    }
  }, [socketCtx?.reconnectCount, loadDashboard]);

  useEffect(() => {
    if (socketCtx?.connected) return undefined;
    const timer = window.setInterval(() => {
      loadDashboard({ silent: true });
    }, 8000);
    return () => window.clearInterval(timer);
  }, [socketCtx?.connected, loadDashboard]);

  const handleOpenVisit = async (visit) => {
    try {
      if (['OPD_WAITING', 'LAB_RESULTS_READY'].includes(visit.status)) {
        await opdService.acceptVisit(visit._id);
      }
      navigate(`/opd/consultation/${visit._id}`);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to open consultation.');
    }
  };

  const handlePatientSearch = async (e) => {
    if (e) e.preventDefault();
    const term = patientQuery.trim();
    if (!term) {
      setPatientResults([]);
      return;
    }
    setSearchingPatients(true);
    try {
      const res = await receptionService.searchPatients({ q: term, limit: 8 });
      setPatientResults(res.patients || []);
    } catch {
      setPatientResults([]);
    } finally {
      setSearchingPatients(false);
    }
  };

  const cc = data.commandCenter || {};
  const finalizedReports = cc.recentFinalizedReports || [];
  const recentUltrasounds = cc.recentUltrasoundReports || [];
  const activeQueue = data.activeLiveQueue || data.liveQueue || [];
  const nextWaitingVisit =
    data.nextWaitingVisit ||
    activeQueue.find((v) => v.status === 'OPD_WAITING') ||
    activeQueue.find((v) => v.status === 'LAB_RESULTS_READY') ||
    null;

  const handleArrivalsChange = useCallback((state) => {
    setNewArrivalsCount(state?.unacknowledgedCount || 0);
    setArrivalVisitIds(
      (state?.newArrivals || [])
        .map((tr) => tr.visitId?._id || tr.visitId)
        .filter(Boolean)
    );
  }, []);

  const kpis = [
    { label: t('opd.waitingPatients'), value: data.waitingCount, sub: 'Waiting consultation', icon: Clock, color: 'blue', variant: 'floating', actionLabel: 'Queue →', to: '/opd/queue?status=OPD_WAITING' },
    { label: 'New Patient Arrivals', value: newArrivalsCount, sub: 'Unacknowledged transfers', icon: BellRing, color: 'cyan', variant: 'kpi', isAlert: newArrivalsCount > 0, actionLabel: 'Arrivals →', to: '/opd/queue' },
    { label: t('opd.inConsultation'), value: data.inConsultationCount, sub: 'Active examinations', icon: Stethoscope, color: 'teal', variant: 'feature', actionLabel: 'Consults →', to: '/opd/queue?status=IN_CONSULTATION' },
    { label: t('opd.awaitingInvestigation'), value: data.awaitingInvestigationCount, sub: 'Lab & Radiology ordered', icon: FlaskConical, color: 'amber', variant: 'kpi', actionLabel: 'Ordered →', to: '/opd/queue?status=LAB_PAYMENT_PENDING' },
    { label: t('opd.awaitingResults'), value: data.awaitingLabResultsCount, sub: 'Diagnostic results ready', icon: FileSearch, color: 'indigo', variant: 'kpi', actionLabel: 'Results →', to: '/opd/lab-results' },
    { label: 'Pending Prescriptions', value: cc.pendingPrescriptionsCount ?? 0, sub: 'Awaiting Reception', icon: Pill, color: 'violet', variant: 'kpi', actionLabel: 'Rx →', to: '/opd/prescriptions' },
    { label: t('opd.completedConsultations'), value: data.completedConsultationsCount, sub: 'Finished consultations', icon: CheckCircle2, color: 'emerald', variant: 'kpi', actionLabel: 'Completed →', to: '/opd/queue?status=COMPLETED' },
  ];

  return (
    <div className={`cc-root ${compact ? 'cc-root--compact' : ''}`} data-loaded={String(!loading)}>
      <CommandCenterHeader
        workspaceTitle={t('dashboards.opd.welcome')}
        displayName={user?.displayName || user?.username || t('roles.OPD_DOCTOR')}
        roleLabel={t('roles.OPD_DOCTOR')}
        subtitle={t('dashboards.opd.description')}
        compact={compact}
        onToggleDensity={() => setCompact((v) => !v)}
        role="opd"
        quickActions={[
          ...(nextWaitingVisit
            ? [
                {
                  label: 'Start New Consultation',
                  icon: ArrowRight,
                  variant: 'primary',
                  onClick: () => handleOpenVisit(nextWaitingVisit),
                },
              ]
            : []),
          {
            label: 'OPD Queue',
            icon: Stethoscope,
            variant: nextWaitingVisit ? 'secondary' : 'primary',
            onClick: () => navigate('/opd/queue'),
          },
          {
            label: 'Patient History',
            icon: Users,
            variant: 'secondary',
            onClick: () => navigate('/opd/history'),
          },
          {
            label: 'Ultrasound',
            icon: ScanLine,
            variant: 'secondary',
            onClick: () => navigate('/opd/ultrasound'),
          },
          {
            label: 'Lab Results',
            icon: FlaskConical,
            variant: 'secondary',
            onClick: () => navigate('/opd/lab-results'),
          },
          {
            label: 'Appointments',
            icon: CalendarClock,
            variant: 'secondary',
            onClick: () => navigate('/opd/appointments'),
          },
        ]}
        highlights={[
          {
            label: 'Waiting Consultation',
            value: `${data.waitingCount ?? 0} patients`,
            tone: 'orange',
            icon: Clock,
            onClick: () => navigate('/opd/queue?status=OPD_WAITING'),
          },
          {
            label: 'In Consultation',
            value: `${data.inConsultationCount ?? 0} active`,
            tone: 'teal',
            icon: Stethoscope,
            onClick: () => navigate('/opd/queue?status=IN_CONSULTATION'),
          },
          {
            label: 'Lab Results Ready',
            value: `${data.awaitingLabResultsCount ?? 0} ready`,
            tone: 'green',
            icon: FileSearch,
            onClick: () => navigate('/opd/lab-results'),
          },
          {
            label: 'Awaiting Investigation',
            value: `${data.awaitingInvestigationCount ?? 0} ordered`,
            tone: 'violet',
            icon: FlaskConical,
            onClick: () => navigate('/opd/queue?status=LAB_PAYMENT_PENDING'),
          },
          {
            label: 'Completed Today',
            value: `${data.completedConsultationsCount ?? 0} done`,
            tone: 'green',
            icon: CheckCircle2,
            onClick: () => navigate('/opd/queue?status=COMPLETED'),
          },
        ]}
      />

      {error && (
        <GlassNotification
          type="danger"
          message={error}
          action={{ label: t('common.retry', { defaultValue: 'Retry' }), onClick: loadDashboard }}
          onDismiss={() => setError('')}
        />
      )}

      <NewPatientArrivalsSection
        department="OPD"
        fallbackRoute="/opd/queue"
        onArrivalsChange={handleArrivalsChange}
      />

      <div className="cc-kpi-row">
        {kpis.map((kpi) => (
          <GlassStatCard
            key={kpi.label}
            title={kpi.label}
            value={loading ? '—' : kpi.value}
            subtitle={kpi.sub}
            icon={kpi.icon}
            color={kpi.color}
            variant={kpi.variant}
            isAlert={kpi.isAlert}
            actionLabel={kpi.actionLabel}
            onClick={() => navigate(kpi.to)}
          />
        ))}
      </div>

      <div className="cc-main-split">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <DashboardSection
            title={t('opd.liveQueue')}
            subtitle="Active consultation queue — patients sent to Reception pharmacy leave active OPD automatically"
            icon={Stethoscope}
            badge={`${activeQueue.length} Active`}
            headerRight={
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                {nextWaitingVisit && (
                  <GlassButton size="sm" leftIcon={<ArrowRight size={14} />} onClick={() => handleOpenVisit(nextWaitingVisit)}>
                    Start New Consultation (#{nextWaitingVisit.tokenNumber})
                  </GlassButton>
                )}
                <GlassButton size="sm" variant="secondary" onClick={() => navigate('/opd/queue')}>
                  Full Queue View
                </GlassButton>
              </div>
            }
          >
            <LiveQueueBoard
              visits={activeQueue}
              newArrivalVisitIds={arrivalVisitIds}
              onSelectVisit={handleOpenVisit}
              actionLabelBuilder={(r) =>
                r.status === 'OPD_WAITING'
                  ? t('opd.acceptAndExamine')
                  : ['IN_CONSULTATION', 'LAB_RESULTS_READY', 'LAB_PAYMENT_PENDING', 'LAB_PAYMENT_CONFIRMED'].includes(r.status)
                  ? t('opd.openConsultation')
                  : t('users.viewDetails')
              }
              emptyMessage={t('queue.noVisits')}
            />
          </DashboardSection>

          {finalizedReports.length > 0 && (
            <DashboardSection
              title="Finalized Lab & Radiology Reports Ready for Review"
              subtitle="Verified diagnostic results awaiting physician review & prescription"
              icon={FlaskConical}
              badge={`${finalizedReports.length} Ready`}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {finalizedReports.map((req) => (
                  <div
                    key={req._id}
                    className="glass-surface"
                    style={{ padding: '0.65rem 0.85rem', borderRadius: 'var(--radius-md)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}
                  >
                    <div>
                      <strong>{req.patientId?.fullName || 'Patient'}</strong>{' '}
                      <code>{req.patientId?.patientCode}</code>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {req.requestNumber} · Visit {req.visitId?.visitNumber}
                      </div>
                    </div>
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        navigate(
                          `/opd/consultation/${req.visitId?._id || ''}?patientId=${req.patientId?._id || ''}&visitId=${req.visitId?._id || ''}&labRequestId=${req._id}&tab=results`
                        )
                      }
                    >
                      Review Results
                    </GlassButton>
                  </div>
                ))}
              </div>
            </DashboardSection>
          )}

          {recentUltrasounds.length > 0 && (
            <DashboardSection
              title="Recent OPD Ultrasound Examinations"
              subtitle="Latest saved ultrasound findings & impressions (open directly or review history)"
              icon={ScanLine}
              badge={`${recentUltrasounds.length} Recent`}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {recentUltrasounds.map((us) => (
                  <div
                    key={us._id}
                    className="glass-surface"
                    style={{ padding: '0.65rem 0.85rem', borderRadius: 'var(--radius-md)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}
                  >
                    <div>
                      <strong>{us.patientId?.fullName || 'Patient'}</strong>{' '}
                      <code>{us.patientId?.patientCode}</code> ·{' '}
                      <span style={{ color: 'var(--accent-primary)', fontWeight: 700 }}>{us.examinationType}</span>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {us.reportNumber} · Visit {us.visitId?.visitNumber || '—'} · {us.reportStatus} ·{' '}
                        {new Date(us.examinationDate || us.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        navigate(
                          `/opd/ultrasound?patientId=${us.patientId?._id || ''}&visitId=${us.visitId?._id || ''}&reportId=${us._id}`
                        )
                      }
                    >
                      Open Ultrasound
                    </GlassButton>
                  </div>
                ))}
              </div>
            </DashboardSection>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <CircularProgressRing
            title="OPD Consultation Throughput"
            value={data.completedConsultationsCount || 0}
            max={Math.max(1, (data.waitingCount || 0) + (data.inConsultationCount || 0) + (data.completedConsultationsCount || 0))}
            subtitle={`${data.waitingCount || 0} waiting · ${data.inConsultationCount || 0} active`}
            accent="var(--wf-completed)"
            onClick={() => navigate('/opd/queue?status=COMPLETED')}
          />
          <AppointmentsCommandCard
            summary={cc.appointmentsSummary || {}}
            canManage
            onOpenAppointments={() => navigate('/opd/appointments')}
            onSelectStatus={(status) => navigate(`/opd/appointments?status=${status}`)}
            onSelectAppointment={(apt) =>
              navigate(`/opd/appointments?q=${encodeURIComponent(apt.appointmentNumber || '')}`)
            }
          />

          {cc.clinicalOperations && (
            <DashboardSection
              title="Diagnostic & Prescription Command"
              subtitle="Live lab results & pending prescriptions"
              icon={FileText}
              collapsible={false}
            >
              <div className="cc-two-col">
                <div
                  className="glass-surface glass-card--interactive"
                  style={{ padding: '0.65rem', borderRadius: 'var(--radius-md)' }}
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate('/opd/prescriptions')}
                >
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Pending Prescriptions</div>
                  <div className="tabular-nums" style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--accent-primary)' }}>
                    {cc.pendingPrescriptionsCount ?? cc.todayPrescriptionsCount ?? 0}
                  </div>
                </div>
                <div
                  className="glass-surface glass-card--interactive"
                  style={{ padding: '0.65rem', borderRadius: 'var(--radius-md)' }}
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate('/opd/lab-results')}
                >
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Finalized Lab Reports</div>
                  <div className="tabular-nums" style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--status-success)' }}>
                    {cc.clinicalOperations.lab?.finalizedReports ?? 0}
                  </div>
                </div>
              </div>
            </DashboardSection>
          )}

          {(cc.recentPatients || []).length > 0 && (
            <DashboardSection
              title="Recent Patients"
              subtitle="Click any patient to view complete chronological medical history"
              icon={Users}
              collapsible={false}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                {cc.recentPatients.map((pt) => (
                  <div
                    key={pt._id}
                    className="glass-surface glass-card--interactive"
                    style={{ padding: '0.55rem 0.75rem', borderRadius: 'var(--radius-md)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}
                    role="button"
                    tabIndex={0}
                    onClick={() => setHistoryPatientId(pt._id)}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>
                        {pt.fullName} <code style={{ fontSize: '0.72rem' }}>{pt.patientCode}</code>
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        {pt.lastVisitNumber} · {pt.lastVisitStatus}
                      </div>
                    </div>
                    <ArrowRight size={14} style={{ color: 'var(--accent-primary)' }} />
                  </div>
                ))}
              </div>
            </DashboardSection>
          )}

          <SystemNotificationsPanel
            notifications={cc.recentNotifications || []}
            onOpenRoute={(route) => navigate(route)}
          />
        </div>
      </div>

      {/* Clinic-Wide OPD Patient Search (Any Registered Patient, Not Queue-Limited) */}
      <DashboardSection
        title="Search Any Clinic Patient Record"
        subtitle="Look up any registered patient by Full Name, BMC Card ID, or Phone Number anytime"
        icon={Search}
        collapsible={false}
        headerRight={
          <GlassButton size="sm" variant="secondary" onClick={() => navigate('/opd/history')}>
            Full Patient Directory
          </GlassButton>
        }
      >
        <form onSubmit={handlePatientSearch} style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ flex: '1 1 260px' }}>
            <GlassInput
              placeholder="Search patient by Full Name, BMC-xxxxxx ID, or Phone..."
              value={patientQuery}
              onChange={(e) => setPatientQuery(e.target.value)}
              leftIcon={<Search size={16} />}
            />
          </div>
          <GlassButton type="submit" loading={searchingPatients}>
            Search Patients
          </GlassButton>
        </form>
        {patientResults.length > 0 && (
          <div style={{ marginTop: '0.75rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '0.55rem' }}>
            {patientResults.map((pt) => {
              const toneMeta = pt.currentStatus ? getPatientStatusToneMeta(pt.currentStatus.tone) : null;
              return (
                <div
                  key={pt._id}
                  className="glass-surface glass-card--interactive"
                  style={{ padding: '0.7rem 0.85rem', borderRadius: 'var(--radius-md)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}
                  role="button"
                  tabIndex={0}
                  onClick={() => setHistoryPatientId(pt._id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setHistoryPatientId(pt._id);
                    }
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span>{pt.fullName}</span>
                      {toneMeta && (
                        <span className={`patient-status-pill ${toneMeta.className}`} style={{ fontSize: '0.68rem' }}>
                          {pt.currentStatus.label}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      <code>{pt.patientCode}</code> · {pt.phone}
                    </div>
                    {pt.roleSummary?.previousVisitSummary && (
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                        {pt.roleSummary.previousVisitSummary}
                      </div>
                    )}
                  </div>
                  <ArrowRight size={15} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
                </div>
              );
            })}
          </div>
        )}
      </DashboardSection>

      {cc.patientFlowStages && (
        <PatientFlowPipeline
          flow={cc.patientFlowStages}
          onStageSelect={(stage) => {
            if (stage === 'RESULTS') navigate('/opd/lab-results');
            else if (stage === 'PRESCRIPTION') navigate('/opd/prescriptions');
            else navigate('/opd/queue');
          }}
        />
      )}

      <PatientHistoryModal
        isOpen={Boolean(historyPatientId)}
        patientId={historyPatientId}
        onClose={() => setHistoryPatientId(null)}
      />
    </div>
  );
}
