import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  Search,
  X,
  UserCheck,
  Clock,
  ArrowRight,
  Building2,
  FlaskConical,
  CreditCard,
  Pill,
  Stethoscope,
  RefreshCw,
  PlayCircle,
  Eye,
} from 'lucide-react';
import {
  GlassPanel,
  GlassSelect,
  GlassTable,
  GlassButton,
  GlassNotification,
} from '../../components/glass';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { advancedService } from '../../services/advanced.service';
import { opdService } from '../../services/opd.service';
import {
  formatRelativeTime,
  getPatientStatusToneMeta,
} from '../../utils/visitStatus';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import PatientHistoryModal from '../../components/common/PatientHistoryModal';
import ReactivatePatientCardModal from '../../components/common/ReactivatePatientCardModal';

const ROLE_SCOPE_DESCRIPTION = {
  RECEPTIONIST:
    'Reception View: Registration, appointments, invoices, payments, prescription dispensing status, current workflow status & recent activity.',
  OPD_DOCTOR:
    'OPD Clinical View: Complete authorized medical history, consultations, vitals, diagnoses, lab/radiology reports, prescriptions & real-time status.',
  LABORATORY:
    'Laboratory & Radiology View: Investigation requests, test statuses, lab/radiology/ultrasound reports, current status & recent diagnostic activity.',
  SYSTEM_ADMIN:
    'Administrator Full Overview: Complete clinical, diagnostic, financial, pharmacy & audit visibility.',
};

export default function AdvancedSearchPage() {
  const { t } = useTranslation();
  const auth = useAuth();
  const navigate = useNavigate();
  const socketCtx = useSocket();
  const [searchParams, setSearchParams] = useSearchParams();

  const role = auth?.user?.role || 'RECEPTIONIST';
  const canReactivate = ['RECEPTIONIST', 'SYSTEM_ADMIN', 'DEVELOPER'].includes(role);
  const canStartConsultation = ['OPD_DOCTOR', 'SYSTEM_ADMIN', 'DEVELOPER'].includes(role);
  const initialQuery = searchParams.get('q') || '';

  const [entity, setEntity] = useState('PATIENTS');
  const [allowedEntities, setAllowedEntities] = useState(['PATIENTS']);
  const [q, setQ] = useState(initialQuery);
  const [debouncedQ, setDebouncedQ] = useState(initialQuery);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [historyPatientId, setHistoryPatientId] = useState(null);
  const [reactivatePatient, setReactivatePatient] = useState(null);
  const [startingPatientId, setStartingPatientId] = useState(null);
  const searchSeqRef = useRef(0);
  const startingLockRef = useRef(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [q]);

  const handleStartConsultation = async (e, patient) => {
    e.preventDefault();
    e.stopPropagation();
    const targetId = patient?._id;
    if (!targetId || startingLockRef.current || startingPatientId) return;
    startingLockRef.current = true;
    setStartingPatientId(targetId);
    setError('');
    try {
      const res = await opdService.startConsultationForPatient(targetId);
      const visitId = res?.visit?._id;
      if (!visitId) {
        setError('Unable to open consultation workspace — visit ID missing.');
        return;
      }
      navigate(`/opd/consultation/${visitId}`);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to start consultation.');
    } finally {
      startingLockRef.current = false;
      setStartingPatientId(null);
    }
  };

  useEffect(() => {
    const paramQ = searchParams.get('q');
    if (paramQ !== null && paramQ !== q) {
      setQ(paramQ);
      setDebouncedQ(paramQ.trim());
      setPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const runSearch = useCallback(async () => {
    const seq = ++searchSeqRef.current;
    setLoading(true);
    setError('');
    try {
      const res = await advancedService.search({
        q: debouncedQ || undefined,
        entity,
        page,
        limit: 20,
      });
      if (seq !== searchSeqRef.current) return;
      setItems(res.data?.items || []);
      if (res.data?.allowedEntities?.length) setAllowedEntities(res.data.allowedEntities);
      setMeta(res.meta || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      if (seq !== searchSeqRef.current) return;
      setError(err.response?.data?.message || 'Search failed.');
    } finally {
      if (seq === searchSeqRef.current) setLoading(false);
    }
  }, [entity, debouncedQ, page]);

  useEffect(() => {
    runSearch();
  }, [runSearch]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => runSearch();
    socket.on('queue:updated', refresh);
    socket.on('transfer:arrived', refresh);
    socket.on('payment:confirmed', refresh);
    socket.on('lab:result_ready', refresh);
    socket.on('pharmacy:prescription_created', refresh);
    socket.on('pharmacy:prescription_dispensed', refresh);
    return () => {
      socket.off('queue:updated', refresh);
      socket.off('transfer:arrived', refresh);
      socket.off('payment:confirmed', refresh);
      socket.off('lab:result_ready', refresh);
      socket.off('pharmacy:prescription_created', refresh);
      socket.off('pharmacy:prescription_dispensed', refresh);
    };
  }, [socketCtx?.socket, runSearch]);

  const handleOpenPatient = (patientId) => {
    setHistoryPatientId(patientId);
  };

  const getColumns = () => {
    if (entity === 'VISITS') {
      return [
        { key: 'visitNumber', header: 'Visit #', render: (r) => <code>{r.visitNumber}</code> },
        { key: 'patient', header: 'Patient', render: (r) => r.patientId?.fullName || '—' },
        { key: 'tokenNumber', header: 'Token' },
        { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
      ];
    }
    if (entity === 'INVOICES') {
      return [
        { key: 'invoiceNumber', header: 'Invoice #', render: (r) => <code>{r.invoiceNumber}</code> },
        { key: 'patient', header: 'Patient', render: (r) => r.patientId?.fullName || '—' },
        { key: 'invoiceCategory', header: 'Category' },
        { key: 'totalAmount', header: 'Total' },
        { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
      ];
    }
    if (entity === 'LAB_REQUESTS') {
      return [
        { key: 'requestNumber', header: 'Request #', render: (r) => <code>{r.requestNumber}</code> },
        { key: 'patient', header: 'Patient', render: (r) => r.patientId?.fullName || '—' },
        { key: 'sampleNumber', header: 'Sample #' },
        { key: 'workflowStatus', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.workflowStatus}</span> },
      ];
    }
    if (entity === 'MEDICINES') {
      return [
        { key: 'sku', header: 'SKU', render: (r) => <code>{r.sku}</code> },
        { key: 'genericName', header: 'Medicine' },
        { key: 'category', header: 'Category' },
        { key: 'sellingPrice', header: 'Price' },
      ];
    }
    if (entity === 'PRESCRIPTIONS') {
      return [
        { key: 'prescriptionNumber', header: 'Rx #', render: (r) => <code>{r.prescriptionNumber}</code> },
        { key: 'patient', header: 'Patient', render: (r) => r.patientId?.fullName || '—' },
        { key: 'paymentStatus', header: 'Payment' },
        { key: 'dispenseStatus', header: 'Dispense Status' },
      ];
    }
    return [
      { key: 'transactionNumber', header: 'Tx #', render: (r) => <code>{r.transactionNumber}</code> },
      { key: 'transactionType', header: 'Type' },
      { key: 'medicine', header: 'Medicine', render: (r) => r.medicineId?.genericName || '—' },
      { key: 'quantityChange', header: 'Change' },
    ];
  };

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t(`roles.${role}`, { defaultValue: role }), t('common.search')]}
        title="Role-Based Patient Search & Live Status"
        description={ROLE_SCOPE_DESCRIPTION[role] || 'Fast, role-scoped search across clinic records.'}
      />

      {error && <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />}

      <GlassPanel elevated>
        <div
          className={`patient-search-controls ${allowedEntities.length <= 1 ? 'patient-search-controls--single' : ''}`.trim()}
        >
          {allowedEntities.length > 1 && (
            <GlassSelect
              aria-label="Search Entity"
              value={entity}
              onChange={(e) => {
                setPage(1);
                setEntity(e.target.value);
              }}
              options={allowedEntities.map((e) => ({ value: e, label: e.replace(/_/g, ' ') }))}
            />
          )}

          <div className="patient-search-bar" data-testid="lemon-patient-search-bar">
            <Search size={18} style={{ color: '#a3e635', flexShrink: 0 }} />
            <input
              type="text"
              aria-label="Search patient by name, permanent ID, or phone number"
              className="patient-search-bar__input"
              placeholder={
                entity === 'PATIENTS'
                  ? 'Search patient by full name, permanent ID (BMC-...), or phone number...'
                  : 'Search authorized records...'
              }
              value={q}
              onChange={(e) => {
                const next = e.target.value;
                setPage(1);
                setQ(next);
                if (next.trim()) {
                  setSearchParams({ q: next }, { replace: true });
                } else {
                  setSearchParams({}, { replace: true });
                }
              }}
            />
            {q && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQ('');
                  setPage(1);
                  setSearchParams({}, { replace: true });
                }}
                style={{
                  border: 'none',
                  background: 'rgba(255,255,255,0.1)',
                  color: 'var(--text-primary)',
                  borderRadius: '999px',
                  width: 24,
                  height: 24,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {entity === 'PATIENTS' ? (
          loading && items.length === 0 ? (
            <ClinicLoadingAnimation
              variant="modal"
              label="Searching clinic records"
            />
          ) : items.length === 0 ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
              No matching patients found. Try searching by patient name, BMC ID, or phone number.
            </div>
          ) : (
            <div className="patient-search-grid">
              {items.map((p) => {
                const st = p.currentStatus || {
                  label: 'Newly Registered',
                  tone: 'info',
                  department: 'RECEPTION',
                };
                const toneMeta = getPatientStatusToneMeta(st.tone);
                const latest = p.latestActivity || null;
                const summary = p.roleSummary || {};

                return (
                  <div
                    key={p._id}
                    role="button"
                    tabIndex={0}
                    className="patient-search-card"
                    onClick={() => handleOpenPatient(p._id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenPatient(p._id);
                      }
                    }}
                    data-testid={`patient-card-${p.patientCode || p._id}`}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: '0.5rem',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '1rem', lineHeight: 1.25 }}>
                          {p.fullName}
                        </div>
                        <div
                          style={{
                            fontSize: '0.77rem',
                            color: 'var(--text-secondary)',
                            marginTop: '0.18rem',
                            display: 'flex',
                            gap: '0.45rem',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                          }}
                        >
                          <code>{p.patientCode}</code>
                          <span>· {p.sex || '—'}</span>
                          {p.ageYears != null && <span>· {p.ageYears}y</span>}
                          {p.phone && <span>· {p.phone}</span>}
                        </div>
                      </div>

                      <span className={`patient-status-pill ${toneMeta.className}`}>
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '999px',
                            background: toneMeta.dotColor,
                            flexShrink: 0,
                          }}
                        />
                        {st.label}
                      </span>
                    </div>

                    {/* Role-Specific Summary Chips (Never cross-role data) */}
                    <div
                      style={{
                        display: 'flex',
                        gap: '0.4rem',
                        flexWrap: 'wrap',
                        fontSize: '0.73rem',
                      }}
                    >
                      {summary.totalVisits != null && (
                        <span className="glass-sidebar__badge">
                          <Stethoscope size={11} style={{ marginRight: 4 }} />
                          Visits: {summary.totalVisits}
                        </span>
                      )}
                      {summary.lastVisitDate && (
                        <span className="glass-sidebar__badge">
                          <Clock size={11} style={{ marginRight: 4 }} />
                          Last Visit: {new Date(summary.lastVisitDate).toLocaleDateString()}
                        </span>
                      )}
                      {summary.outstandingBalance !== undefined && (
                        <span
                          className="glass-sidebar__badge"
                          style={
                            Number(summary.outstandingBalance) > 0
                              ? { background: 'rgba(245, 158, 11, 0.18)', color: 'var(--status-warning)' }
                              : { background: 'rgba(34, 197, 94, 0.14)', color: 'var(--status-success)' }
                          }
                        >
                          <CreditCard size={11} style={{ marginRight: 4 }} />
                          Balance: {Number(summary.outstandingBalance || 0).toFixed(2)} ETB
                        </span>
                      )}
                      {summary.pendingPrescriptionsCount > 0 && (
                        <span
                          className="glass-sidebar__badge"
                          style={{ background: 'rgba(245, 158, 11, 0.18)', color: 'var(--status-warning)' }}
                        >
                          <Pill size={11} style={{ marginRight: 4 }} />
                          {summary.pendingPrescriptionsCount} Rx Pending
                        </span>
                      )}
                      {summary.totalLabRequests !== undefined && (
                        <span className="glass-sidebar__badge">
                          <FlaskConical size={11} style={{ marginRight: 4 }} />
                          Investigations: {summary.totalLabRequests}
                          {summary.activeLabRequestsCount > 0
                            ? ` (${summary.activeLabRequestsCount} Active)`
                            : ''}
                        </span>
                      )}
                    </div>

                    {/* Latest Activity Strip with animated NEW tag */}
                    {latest ? (
                      <div className="patient-latest-activity-strip">
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '0.4rem',
                            flexWrap: 'wrap',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            {latest.isRecent && <span className="activity-new-tag">NEW</span>}
                            <strong style={{ fontSize: '0.78rem' }}>{latest.title}</strong>
                          </div>
                          <span
                            style={{
                              fontSize: '0.71rem',
                              color: 'var(--text-muted)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                            }}
                          >
                            <Clock size={11} />
                            {formatRelativeTime(latest.timestamp)}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          {latest.description}
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            fontSize: '0.7rem',
                            color: 'var(--text-muted)',
                            marginTop: '0.1rem',
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                            <Building2 size={11} />
                            {latest.department} · {latest.actorRole}
                          </span>
                          <span
                            style={{
                              color: 'var(--accent-primary)',
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                            }}
                          >
                            View History <ArrowRight size={12} />
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span><UserCheck size={12} style={{ display: 'inline', marginRight: 4 }} />Registered patient</span>
                        <span style={{ color: 'var(--accent-primary)', fontWeight: 700 }}>View History →</span>
                      </div>
                    )}
                    {/* Role-Specific Direct Action Buttons */}
                    <div
                      style={{
                        display: 'flex',
                        gap: '0.45rem',
                        flexWrap: 'wrap',
                        marginTop: '0.2rem',
                      }}
                    >
                      {canReactivate && (
                        <GlassButton
                          type="button"
                          size="sm"
                          variant="primary"
                          disabled={Boolean(summary.hasActiveVisit) || Boolean(summary.hasUnpaidInitialRegistration)}
                          leftIcon={<RefreshCw size={12} />}
                          onClick={(e) => {
                            e.stopPropagation();
                            setReactivatePatient(p);
                          }}
                        >
                          {summary.hasActiveVisit
                            ? 'Active Visit'
                            : summary.hasUnpaidInitialRegistration
                            ? 'Reg Unpaid'
                            : 'Reactivate Patient Card'}
                        </GlassButton>
                      )}
                      {canStartConsultation && (
                        <GlassButton
                          type="button"
                          size="sm"
                          variant="primary"
                          loading={startingPatientId === p._id}
                          leftIcon={<PlayCircle size={12} />}
                          onClick={(e) => handleStartConsultation(e, p)}
                        >
                          Start New Consultation
                        </GlassButton>
                      )}
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="secondary"
                        leftIcon={<Eye size={12} />}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenPatient(p._id);
                        }}
                      >
                        View History
                      </GlassButton>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <GlassTable
            columns={getColumns()}
            rows={items}
            rowKey="_id"
            emptyMessage={loading ? t('common.loading') : 'No matching records found.'}
          />
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: '1rem',
            flexWrap: 'wrap',
            gap: '0.5rem',
          }}
        >
          <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            {t('common.pageOf', { page: meta.page, totalPages: meta.totalPages })} ({meta.total} records)
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <GlassButton size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              {t('common.previous')}
            </GlassButton>
            <GlassButton size="sm" variant="secondary" disabled={page >= meta.totalPages} onClick={() => setPage((p) => p + 1)}>
              {t('common.next')}
            </GlassButton>
          </div>
        </div>
      </GlassPanel>

      <PatientHistoryModal
        isOpen={Boolean(historyPatientId)}
        patientId={historyPatientId}
        onClose={() => setHistoryPatientId(null)}
      />

      {reactivatePatient && (
        <ReactivatePatientCardModal
          isOpen={Boolean(reactivatePatient)}
          patient={reactivatePatient}
          onClose={() => setReactivatePatient(null)}
          onSuccess={() => runSearch()}
        />
      )}
    </PageContent>
  );
}
