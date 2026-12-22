import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  FileText,
  Search,
  Eye,
  Printer,
  X,
  Pill,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  GlassPanel,
  GlassCard,
  GlassInput,
  GlassTable,
  GlassButton,
  GlassModal,
  GlassNotification,
  GlassDateFilterBar,
} from '../../components/glass';
import {
  buildDateFilterQueryParams,
  parseDateFilterFromSearchParams,
  applyDateFilterToSearchParams,
} from '../../utils/dateFilter';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import { opdService } from '../../services/opd.service';
import { formatCalendarDate } from '../../utils/visitStatus';

const getRxStatusMeta = (rx) => {
  const isExternal =
    rx?.prescriptionMethod === 'EXTERNAL_MANUAL' ||
    rx?.paymentStatus === 'EXTERNAL_PHARMACY';
  if (isExternal) {
    return { label: 'External Pharmacy', color: 'var(--accent-violet)', bg: 'rgba(139, 92, 246, 0.16)' };
  }
  if (rx?.dispenseStatus === 'DISPENSED') {
    return { label: 'Dispensed', color: 'var(--status-success)', bg: 'var(--status-success-bg)' };
  }
  if (rx?.paymentStatus === 'PAID') {
    return { label: 'Paid (Awaiting Dispense)', color: 'var(--accent-primary)', bg: 'var(--accent-soft)' };
  }
  if (rx?.paymentStatus === 'UNPAID') {
    return { label: 'Pending Payment', color: 'var(--status-warning)', bg: 'var(--status-warning-bg)' };
  }
  return { label: rx?.prescriptionStatus || rx?.dispenseStatus || 'SUBMITTED', color: 'var(--status-info)', bg: 'var(--status-info-bg)' };
};

export default function OpdPrescriptionsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [searchInput, setSearchInput] = useState(() => searchParams.get('q') || '');
  const [debouncedQ, setDebouncedQ] = useState(() => searchParams.get('q') || '');
  const [dateFilter, setDateFilter] = useState(() =>
    parseDateFilterFromSearchParams(searchParams, 'ALL')
  );

  const [prescriptions, setPrescriptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [viewRx, setViewRx] = useState(null);
  const [printingId, setPrintingId] = useState(null);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(searchInput.trim());
    }, 260);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (debouncedQ) params.set('q', debouncedQ);
    applyDateFilterToSearchParams(params, dateFilter, 'ALL');
    setSearchParams(params, { replace: true });
  }, [debouncedQ, dateFilter, setSearchParams]);

  const loadPrescriptions = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError('');
    try {
      const list = await opdService.listPrescriptions({
        q: debouncedQ || undefined,
        ...buildDateFilterQueryParams(dateFilter),
        limit: 100,
      });
      if (seq !== loadSeqRef.current) return;
      setPrescriptions(list || []);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err.response?.data?.message || 'Failed to load prescriptions.');
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [debouncedQ, dateFilter]);

  useEffect(() => {
    loadPrescriptions();
  }, [loadPrescriptions]);

  const handlePrintPdf = async (rx) => {
    if (!rx?._id || printingId) return;
    setPrintingId(rx._id);
    try {
      const blob = await opdService.downloadPrescriptionPdf(rx._id);
      const url = URL.createObjectURL(blob);
      const win = window.open(url, '_blank', 'noopener,noreferrer');
      if (!win) {
        const a = document.createElement('a');
        a.href = url;
        a.download = `${rx.prescriptionNumber || 'prescription'}.pdf`;
        a.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 15000);
    } catch {
      setError('Failed to generate prescription PDF.');
    } finally {
      setPrintingId(null);
    }
  };

  const renderMedicineLines = (rx) => {
    const items = rx.items || [];
    if (items.length === 0) return '—';
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem', minWidth: 0 }}>
        {items.map((it) => (
          <div key={it._id || it.medicineName} style={{ fontSize: '0.8rem', lineHeight: 1.3 }}>
            <strong style={{ color: 'var(--text-primary)' }}>
              {it.medicineName} {it.strength || ''}
            </strong>{' '}
            <span style={{ color: 'var(--text-secondary)' }}>
              · {it.dosage} · {it.frequency} · {it.durationDays}d · Qty: <strong>{it.quantity}</strong>
            </span>
          </div>
        ))}
      </div>
    );
  };

  const columns = [
    {
      key: 'rxMeta',
      header: 'Prescription / Visit ID',
      render: (rx) => (
        <div style={{ fontSize: '0.8rem' }}>
          <div><code>{rx.prescriptionNumber}</code></div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.73rem' }}>
            {rx.visitId?.visitNumber || '—'}
          </div>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>
            {formatCalendarDate(rx.issuedAt || rx.createdAt)}
          </div>
        </div>
      ),
    },
    {
      key: 'patient',
      header: 'Patient',
      render: (rx) => (
        <div>
          <div style={{ fontWeight: 700 }}>{rx.patientId?.fullName || '—'}</div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            <code>{rx.patientId?.patientCode || '—'}</code>
          </div>
        </div>
      ),
    },
    {
      key: 'medicines',
      header: 'Medicine / Dosage / Frequency / Duration / Qty',
      render: renderMedicineLines,
    },
    {
      key: 'status',
      header: 'Status',
      render: (rx) => {
        const st = getRxStatusMeta(rx);
        return (
          <span
            className="glass-sidebar__badge"
            style={{ color: st.color, background: st.bg, fontWeight: 700, whiteSpace: 'nowrap' }}
          >
            {st.label}
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (rx) => (
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
          <GlassButton
            size="sm"
            variant="primary"
            leftIcon={<Eye size={13} />}
            onClick={() => setViewRx(rx)}
          >
            View Prescription
          </GlassButton>
          <GlassButton
            size="sm"
            variant="secondary"
            loading={printingId === rx._id}
            leftIcon={<Printer size={13} />}
            onClick={() => handlePrintPdf(rx)}
          >
            Print
          </GlassButton>
        </div>
      ),
    },
  ];

  const isEmpty = !loading && prescriptions.length === 0;

  return (
    <PageContent>
      <PageHeader
        title="Digital Prescriptions"
        subtitle="Search and filter issued prescriptions by date, patient name, Patient ID, Visit ID, Prescription ID, or medicine"
        icon={<FileText size={20} />}
        actions={
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <GlassButton
              size="sm"
              variant="ghost"
              leftIcon={<RefreshCw size={14} />}
              onClick={loadPrescriptions}
            >
              Refresh
            </GlassButton>
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<ExternalLink size={14} />}
              onClick={() => navigate('/opd/consultation')}
            >
              New Prescription
            </GlassButton>
          </div>
        }
      />

      {error && (
        <GlassNotification
          type="danger"
          message={error}
          action={{ label: 'Retry', onClick: loadPrescriptions }}
          onDismiss={() => setError('')}
        />
      )}

      <GlassPanel>
        <div style={{ marginBottom: '0.85rem' }}>
          <GlassDateFilterBar
            compact
            value={dateFilter}
            onChange={(next) => setDateFilter(next)}
            defaultPreset="ALL"
            clearPreset="ALL"
            clearLabel="Reset Filter"
            label="Prescription Issued Date Filter"
          />
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.3rem' }}>
            Filtering issued prescriptions by creation / issued date (Africa/Addis_Ababa) · {prescriptions.length} record{prescriptions.length === 1 ? '' : 's'} shown.
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <GlassInput
              aria-label="Search prescriptions by patient name, ID, visit ID, prescription ID, or medicine"
              placeholder="Search patient name, Patient ID, Visit ID, Prescription ID, or medicine..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              leftIcon={<Search size={15} />}
            />
          </div>
          {searchInput && (
            <GlassButton
              type="button"
              size="sm"
              variant="ghost"
              leftIcon={<X size={14} />}
              onClick={() => {
                setSearchInput('');
                setDebouncedQ('');
              }}
            >
              Clear Search
            </GlassButton>
          )}
        </div>

        {/* Desktop / Tablet Table */}
        <div className="opd-lr-desktop-table">
          <GlassTable
            columns={columns}
            rows={prescriptions}
            rowKey="_id"
            emptyMessage={
              loading
                ? 'Loading prescriptions...'
                : 'No prescriptions match the selected date filter and search.'
            }
          />
        </div>

        {/* Compact Mobile Cards (<= 767px) */}
        <div className="opd-lr-mobile-cards" data-testid="opd-rx-mobile-cards">
          {loading ? (
            <GlassCard style={{ padding: '0.75rem' }}>
              <ClinicLoadingAnimation variant="modal" label="Loading prescriptions" />
            </GlassCard>
          ) : isEmpty ? (
            <GlassCard style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1rem' }}>
              No prescriptions match the selected date filter and search.
            </GlassCard>
          ) : (
            prescriptions.map((rx) => {
              const st = getRxStatusMeta(rx);
              return (
                <GlassCard
                  key={rx._id}
                  style={{ padding: '0.82rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>{rx.patientId?.fullName || '—'}</div>
                      <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                        <code>{rx.patientId?.patientCode || '—'}</code> · <code>{rx.visitId?.visitNumber || '—'}</code>
                      </div>
                    </div>
                    <span
                      className="glass-sidebar__badge"
                      style={{ color: st.color, background: st.bg, fontWeight: 700 }}
                    >
                      {st.label}
                    </span>
                  </div>

                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    Prescription: <code>{rx.prescriptionNumber}</code> · {formatCalendarDate(rx.issuedAt || rx.createdAt)}
                  </div>

                  {renderMedicineLines(rx)}

                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <GlassButton
                      size="sm"
                      variant="primary"
                      leftIcon={<Eye size={13} />}
                      onClick={() => setViewRx(rx)}
                    >
                      View Prescription
                    </GlassButton>
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      loading={printingId === rx._id}
                      leftIcon={<Printer size={13} />}
                      onClick={() => handlePrintPdf(rx)}
                    >
                      Print
                    </GlassButton>
                  </div>
                </GlassCard>
              );
            })
          )}
        </div>
      </GlassPanel>

      {/* View Prescription Detail Modal */}
      <GlassModal
        isOpen={Boolean(viewRx)}
        onClose={() => setViewRx(null)}
        size="lg"
        title={`Prescription Details — ${viewRx?.prescriptionNumber || ''}`}
        footer={
          viewRx ? (
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <GlassButton
                size="sm"
                variant="secondary"
                loading={printingId === viewRx._id}
                leftIcon={<Printer size={14} />}
                onClick={() => handlePrintPdf(viewRx)}
              >
                Print Prescription PDF
              </GlassButton>
              <GlassButton size="sm" variant="primary" onClick={() => setViewRx(null)}>
                Close
              </GlassButton>
            </div>
          ) : null
        }
      >
        {viewRx && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <GlassCard padding="0.85rem">
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div>
                  <strong style={{ fontSize: '1rem' }}>{viewRx.patientId?.fullName || '—'}</strong>{' '}
                  <code>{viewRx.patientId?.patientCode || '—'}</code>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                    Visit: <code>{viewRx.visitId?.visitNumber || '—'}</code> · Issued:{' '}
                    {new Date(viewRx.issuedAt || viewRx.createdAt).toLocaleString()}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                    Prescriber: Dr. {viewRx.doctorId?.displayName || viewRx.doctorId?.username || 'OPD'}
                  </div>
                </div>
                <span
                  className="glass-sidebar__badge"
                  style={{
                    color: getRxStatusMeta(viewRx).color,
                    background: getRxStatusMeta(viewRx).bg,
                    fontWeight: 700,
                    alignSelf: 'flex-start',
                  }}
                >
                  {getRxStatusMeta(viewRx).label}
                </span>
              </div>
              {viewRx.clinicalNotes && (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.45rem' }}>
                  <strong>Clinical Notes:</strong> {viewRx.clinicalNotes}
                </div>
              )}
            </GlassCard>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {(viewRx.items || []).map((it, idx) => (
                <GlassCard key={it._id || idx} padding="0.72rem 0.85rem">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 800, fontSize: '0.9rem' }}>
                    <Pill size={14} style={{ color: 'var(--accent-primary)' }} />
                    {idx + 1}. {it.medicineName} {it.strength || ''}
                  </div>
                  <div style={{ fontSize: '0.81rem', color: 'var(--text-secondary)', marginTop: '0.28rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <span><strong>Dosage:</strong> {it.dosage}</span>
                    <span><strong>Frequency:</strong> {it.frequency}</span>
                    <span><strong>Duration:</strong> {it.durationDays} days</span>
                    <span><strong>Quantity:</strong> {it.quantity}</span>
                    {it.route && <span><strong>Route:</strong> {it.route}</span>}
                  </div>
                  {it.instructions && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                      Instructions: {it.instructions}
                    </div>
                  )}
                </GlassCard>
              ))}
            </div>
          </div>
        )}
      </GlassModal>
    </PageContent>
  );
}
