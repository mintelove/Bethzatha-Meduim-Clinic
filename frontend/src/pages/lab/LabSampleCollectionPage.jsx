import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  TestTube2,
  Search,
  ScanLine,
  FlaskConical,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import {
  GlassPanel,
  GlassInput,
  GlassSelect,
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
import { labService } from '../../services/lab.service';
import { useSocket } from '../../context/SocketContext';
import { useTransferSuccess } from '../../context/TransferSuccessContext';

export default function LabSampleCollectionPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const socketCtx = useSocket();
  const { showTransferSuccess } = useTransferSuccess();

  const [tab, setTab] = useState(() =>
    searchParams.get('tab') === 'COLLECTED' ? 'COLLECTED' : 'AWAITING'
  );
  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [departmentType, setDepartmentType] = useState(() => searchParams.get('departmentType') || 'ALL');
  const [dateFilter, setDateFilter] = useState(() =>
    parseDateFilterFromSearchParams(searchParams, 'ALL')
  );

  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(null);

  const [collectTarget, setCollectTarget] = useState(null);
  const [sampleType, setSampleType] = useState('BLOOD');
  const [sampleNotes, setSampleNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams();
    if (tab !== 'AWAITING') params.set('tab', tab);
    if (q.trim()) params.set('q', q.trim());
    if (departmentType !== 'ALL') params.set('departmentType', departmentType);
    applyDateFilterToSearchParams(params, dateFilter, 'ALL');
    setSearchParams(params, { replace: true });
  }, [tab, q, departmentType, dateFilter, setSearchParams]);

  const loadSamples = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const wf = tab === 'COLLECTED' ? 'SAMPLE_COLLECTED' : 'PAYMENT_CONFIRMED';
      const res = await labService.listRequests({
        scope: 'ACTIVE',
        workflowStatus: wf,
        paymentStatus: 'PAID',
        departmentType,
        q: q.trim() || undefined,
        ...buildDateFilterQueryParams(dateFilter),
        limit: 50,
      });
      setRequests(res.requests || []);
    } catch (err) {
      if (!silent) {
        setError(err.response?.data?.message || 'Failed to load sample collection queue.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [tab, q, departmentType, dateFilter]);

  useEffect(() => {
    loadSamples();
  }, [loadSamples]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const silentRefresh = () => loadSamples({ silent: true });
    socket.on('payment:confirmed', silentRefresh);
    socket.on('queue:updated', silentRefresh);
    return () => {
      socket.off('payment:confirmed', silentRefresh);
      socket.off('queue:updated', silentRefresh);
    };
  }, [socketCtx?.socket, loadSamples]);

  useEffect(() => {
    if ((socketCtx?.reconnectCount || 0) > 0) {
      loadSamples({ silent: true });
    }
  }, [socketCtx?.reconnectCount, loadSamples]);

  useEffect(() => {
    if (socketCtx?.connected) return undefined;
    const timer = window.setInterval(() => {
      loadSamples({ silent: true });
    }, 8000);
    return () => window.clearInterval(timer);
  }, [socketCtx?.connected, loadSamples]);

  const getActiveItems = (req) =>
    (req?.items || []).filter((it) => it && it.itemStatus !== 'CANCELLED');

  const getItemSampleType = (item) =>
    String(
      item?.effectiveSampleType ||
        item?.sampleTypeSnapshot ||
        item?.testTypeId?.sampleType ||
        (item?.departmentTypeSnapshot === 'RADIOLOGY' ? 'IMAGING' : 'OTHER')
    ).toUpperCase();

  const getRequiredSampleTypes = (req) => {
    if (Array.isArray(req?.requiredSampleTypes) && req.requiredSampleTypes.length > 0) {
      return req.requiredSampleTypes;
    }
    const seen = [];
    for (const it of getActiveItems(req)) {
      const st = getItemSampleType(it);
      if (!seen.includes(st)) seen.push(st);
    }
    return seen;
  };

  const openCollectModal = (req) => {
    const activeItems = getActiveItems(req);
    const firstLabItem = activeItems.find((it) => it.departmentTypeSnapshot !== 'RADIOLOGY');
    const resolvedDefault =
      req?.defaultSampleType ||
      (req?.isRadiologyOnly
        ? 'IMAGING'
        : firstLabItem
          ? getItemSampleType(firstLabItem)
          : getItemSampleType(activeItems[0]) || 'BLOOD');
    setCollectTarget(req);
    setSampleType(resolvedDefault);
    setSampleNotes('');
  };

  const handleConfirmCollect = async (e) => {
    e.preventDefault();
    if (!collectTarget || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const updated = await labService.collectSample(collectTarget._id, {
        sampleType,
        sampleNotes,
      });
      setFeedback({
        type: 'success',
        message: collectTarget.isRadiologyOnly
          ? `Imaging check-in confirmed (${updated.sampleNumber || 'READY'}) for ${collectTarget.requestNumber}.`
          : `Sample ${updated.sampleNumber || ''} collected cleanly for ${collectTarget.requestNumber}.`,
      });
      showTransferSuccess({
        title: collectTarget.isRadiologyOnly
          ? 'IMAGING CHECK-IN CONFIRMED!'
          : 'SAMPLE COLLECTED SUCCESSFULLY!',
        description: `Moved ${collectTarget.requestNumber} to Result Entry & Testing.`,
        meta: [
          { label: 'Request', value: collectTarget.requestNumber },
          ...(updated.sampleNumber ? [{ label: 'Sample', value: updated.sampleNumber }] : []),
        ],
        dedupeKey: `sample-collect:${collectTarget._id}`,
      });
      setCollectTarget(null);
      await loadSamples();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Sample collection blocked.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const columns = [
    {
      key: 'requestNumber',
      header: 'Investigation Request ID',
      render: (r) => (
        <div>
          <code>{r.requestNumber}</code>
          {r.sampleNumber && (
            <div style={{ fontSize: '0.73rem', color: 'var(--status-success)' }}>
              Sample: <code>{r.sampleNumber}</code>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'patient',
      header: 'Patient / Visit ID',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{r.patientId?.fullName || '—'}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {r.patientId?.patientCode || '—'} · {r.visitId?.visitNumber || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'tests',
      header: 'Requested Test(s)',
      render: (r) => {
        const activeItems = getActiveItems(r);
        if (activeItems.length === 0) return '—';
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', minWidth: '175px' }}>
            {activeItems.map((item) => {
              const st = getItemSampleType(item);
              const isPkg = Boolean(item.isPackageSnapshot || item.testTypeId?.isPackage);
              const pkgComps = isPkg ? item.includedComponentsSnapshot || [] : [];
              return (
                <div
                  key={item._id || item.testTypeId?._id || item.testCodeSnapshot}
                  style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 600, fontSize: '0.84rem' }}>
                      {item.testNameSnapshotEn}
                    </span>
                    {isPkg && (
                      <span
                        className="glass-sidebar__badge"
                        style={{
                          fontSize: '0.64rem',
                          background: 'rgba(6, 182, 212, 0.18)',
                          color: 'var(--accent-primary)',
                          fontWeight: 800,
                        }}
                      >
                        PKG
                      </span>
                    )}
                    <span
                      className="glass-sidebar__badge"
                      style={{
                        fontSize: '0.64rem',
                        color:
                          st === 'IMAGING'
                            ? 'var(--accent-violet)'
                            : 'var(--accent-teal, var(--accent-primary))',
                      }}
                    >
                      {st}
                    </span>
                  </div>
                  {isPkg && pkgComps.length > 0 && (
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      Includes ({pkgComps.length}): {pkgComps.join(', ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      },
    },
    {
      key: 'sampleType',
      header: 'Sample Type',
      render: (r) => {
        const types = getRequiredSampleTypes(r);
        if (types.length === 0) return '—';
        return (
          <div style={{ display: 'flex', gap: '0.28rem', flexWrap: 'wrap' }}>
            {types.map((st) => (
              <span
                key={st}
                className="glass-sidebar__badge"
                style={{
                  color: st === 'IMAGING' ? 'var(--accent-violet)' : 'var(--accent-primary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.2rem',
                  fontWeight: 700,
                }}
              >
                {st === 'IMAGING' ? <ScanLine size={11} /> : <FlaskConical size={11} />}
                {st}
              </span>
            ))}
          </div>
        );
      },
    },
    {
      key: 'collectionStatus',
      header: 'Collection Status',
      render: (r) => {
        const activeItems = getActiveItems(r);
        const total = r.collectionSummary?.totalRequestedItems ?? activeItems.length;
        const collected =
          r.collectionSummary?.collectedItemsCount ??
          activeItems.filter((it) =>
            ['SAMPLE_COLLECTED', 'IN_TESTING', 'COMPLETED'].includes(it.itemStatus)
          ).length;
        const statusLabel =
          r.collectionSummary?.collectionStatus ||
          (collected === total && total > 0 ? 'COLLECTED' : 'AWAITING_COLLECTION');
        const isDone = ['COLLECTED', 'COMPLETED'].includes(statusLabel);
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
            <span
              className="glass-sidebar__badge"
              style={{
                color: isDone ? 'var(--status-success)' : 'var(--status-warning)',
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
            >
              {statusLabel.replace(/_/g, ' ')}
            </span>
            <span className="tabular-nums" style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              {collected}/{total} requested test{total === 1 ? '' : 's'}
            </span>
          </div>
        );
      },
    },
    {
      key: 'action',
      header: 'Actions',
      render: (r) => (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {tab === 'AWAITING' && (
            <GlassButton
              size="sm"
              variant="primary"
              leftIcon={<CheckCircle2 size={14} />}
              onClick={() => openCollectModal(r)}
            >
              {r.isRadiologyOnly ? 'Confirm Imaging Check-In' : 'Collect Sample'}
            </GlassButton>
          )}
          <GlassButton
            size="sm"
            variant={tab === 'COLLECTED' ? 'primary' : 'secondary'}
            leftIcon={<ArrowRight size={14} />}
            onClick={() => navigate(`/lab/requests/${r._id}`)}
          >
            {tab === 'COLLECTED' ? 'Enter Results' : 'Open Workspace'}
          </GlassButton>
        </div>
      ),
    },
  ];

  return (
    <PageContent>
      <PageHeader
        title="Sample Collection & Imaging Intake"
        subtitle="Paid investigation requests authorized by Cashier for specimen collection or radiology intake"
        icon={<TestTube2 size={20} />}
        actions={
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <GlassButton
              size="sm"
              variant={tab === 'AWAITING' ? 'primary' : 'ghost'}
              onClick={() => setTab('AWAITING')}
            >
              Awaiting Collection
            </GlassButton>
            <GlassButton
              size="sm"
              variant={tab === 'COLLECTED' ? 'primary' : 'ghost'}
              onClick={() => setTab('COLLECTED')}
            >
              Sample Collected
            </GlassButton>
          </div>
        }
      />

      {error && (
        <GlassNotification
          type="danger"
          message={error}
          action={{ label: 'Retry', onClick: loadSamples }}
          onDismiss={() => setError('')}
        />
      )}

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
            onChange={setDateFilter}
            defaultPreset="ALL"
            clearPreset="ALL"
            label="Request Date Filter"
          />
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
            gap: '0.75rem',
            marginBottom: '1rem',
          }}
        >
          <GlassInput
            placeholder="Search patient, ID, request #..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            leftIcon={<Search size={16} />}
          />
          <GlassSelect
            aria-label="Filter by department"
            value={departmentType}
            onChange={(e) => setDepartmentType(e.target.value)}
            options={[
              { value: 'ALL', label: 'Modality: All' },
              { value: 'LABORATORY', label: 'Laboratory Only' },
              { value: 'RADIOLOGY', label: 'Radiology Only' },
            ]}
          />
        </div>

        <GlassTable
          columns={columns}
          rows={requests}
          rowKey="_id"
          emptyMessage={
            loading
              ? 'Loading sample collection queue...'
              : tab === 'AWAITING'
                ? 'No paid requests are currently waiting for sample collection.'
                : 'No collected samples are waiting in this queue.'
          }
        />
      </GlassPanel>

      <GlassModal
        isOpen={Boolean(collectTarget)}
        onClose={() => setCollectTarget(null)}
        title={
          collectTarget?.isRadiologyOnly
            ? `Radiology Intake — ${collectTarget?.requestNumber}`
            : `Specimen Collection — ${collectTarget?.requestNumber}`
        }
        closeLabel="Cancel"
      >
        {collectTarget && (
          <form onSubmit={handleConfirmCollect} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div
              style={{
                padding: '0.68rem 0.82rem',
                borderRadius: '10px',
                border: '1px solid var(--glass-border)',
                background: 'rgba(15, 23, 42, 0.25)',
                fontSize: '0.85rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.25rem',
              }}
            >
              <div>
                <strong>{collectTarget.patientId?.fullName || '—'}</strong> · Patient ID:{' '}
                <code>{collectTarget.patientId?.patientCode || '—'}</code>
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Visit: <code>{collectTarget.visitId?.visitNumber || '—'}</code> · Request:{' '}
                <code>{collectTarget.requestNumber}</code>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                Exact Requested Tests ({getActiveItems(collectTarget).length})
              </div>
              <div
                data-testid="collect-modal-requested-tests"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.35rem',
                  maxHeight: '190px',
                  overflowY: 'auto',
                }}
              >
                {getActiveItems(collectTarget).map((item) => {
                  const st = getItemSampleType(item);
                  const isPkg = Boolean(item.isPackageSnapshot || item.testTypeId?.isPackage);
                  const pkgComps = isPkg ? item.includedComponentsSnapshot || [] : [];
                  return (
                    <div
                      key={item._id || item.testCodeSnapshot}
                      style={{
                        padding: '0.48rem 0.68rem',
                        borderRadius: '9px',
                        border: '1px solid var(--glass-border)',
                        background: 'rgba(20, 184, 166, 0.08)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.2rem',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700, fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                          {item.testNameSnapshotEn}
                          {isPkg && (
                            <span
                              className="glass-sidebar__badge"
                              style={{ fontSize: '0.64rem', color: 'var(--accent-primary)', fontWeight: 800 }}
                            >
                              PKG
                            </span>
                          )}
                        </span>
                        <span style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'center' }}>
                          <span className="glass-sidebar__badge" style={{ fontSize: '0.66rem', color: 'var(--accent-primary)' }}>
                            {st}
                          </span>
                          <span className="glass-sidebar__badge" style={{ fontSize: '0.66rem' }}>
                            {(item.itemStatus || 'READY_FOR_SAMPLE').replace(/_/g, ' ')}
                          </span>
                        </span>
                      </div>
                      {isPkg && pkgComps.length > 0 && (
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          Package includes ({pkgComps.length}): {pkgComps.join(', ')}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <GlassSelect
              label={collectTarget.isRadiologyOnly ? 'Imaging Modality Type' : 'Sample Type'}
              value={sampleType}
              onChange={(e) => setSampleType(e.target.value)}
              options={[
                { value: 'BLOOD', label: 'Blood' },
                { value: 'URINE', label: 'Urine' },
                { value: 'STOOL', label: 'Stool' },
                { value: 'SPUTUM', label: 'Sputum' },
                { value: 'SWAB', label: 'Swab' },
                { value: 'IMAGING', label: 'Radiology / Imaging' },
                { value: 'OTHER', label: 'Other' },
              ]}
            />
            <GlassInput
              label="Collection / Intake Notes"
              value={sampleNotes}
              onChange={(e) => setSampleNotes(e.target.value)}
              placeholder="Optional specimen quality or patient preparation note..."
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <GlassButton type="button" variant="ghost" onClick={() => setCollectTarget(null)}>
                Cancel
              </GlassButton>
              <GlassButton type="submit" loading={submitting}>
                {collectTarget.isRadiologyOnly ? 'Confirm Imaging Check-In' : 'Confirm Sample Collected'}
              </GlassButton>
            </div>
          </form>
        )}
      </GlassModal>
    </PageContent>
  );
}
