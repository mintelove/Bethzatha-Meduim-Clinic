import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Microscope,
  Search,
  ScanLine,
  FlaskConical,
  ArrowRight,
  Save,
} from 'lucide-react';
import {
  GlassPanel,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassButton,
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
import { formatCalendarDate } from '../../utils/visitStatus';

export default function LabResultEntryQueuePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const socketCtx = useSocket();

  const [tab, setTab] = useState(() => {
    const val = searchParams.get('tab');
    return ['ALL_ACTIVE', 'DRAFTS', 'SAMPLE_COLLECTED', 'IN_TESTING'].includes(val)
      ? val
      : 'ALL_ACTIVE';
  });
  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [departmentType, setDepartmentType] = useState(() => searchParams.get('departmentType') || 'ALL');
  const [dateFilter, setDateFilter] = useState(() =>
    parseDateFilterFromSearchParams(searchParams, 'ALL')
  );

  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams();
    if (tab !== 'ALL_ACTIVE') params.set('tab', tab);
    if (q.trim()) params.set('q', q.trim());
    if (departmentType !== 'ALL') params.set('departmentType', departmentType);
    applyDateFilterToSearchParams(params, dateFilter, 'ALL');
    setSearchParams(params, { replace: true });
  }, [tab, q, departmentType, dateFilter, setSearchParams]);

  const loadQueue = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const workflowStatus =
        tab === 'SAMPLE_COLLECTED'
          ? 'SAMPLE_COLLECTED'
          : tab === 'IN_TESTING'
            ? 'IN_TESTING'
            : 'ALL';
      const filterType = tab === 'DRAFTS' ? 'DRAFTS' : 'ALL';

      const res = await labService.listRequests({
        scope: 'ACTIVE',
        workflowStatus,
        filterType,
        departmentType,
        q: q.trim() || undefined,
        ...buildDateFilterQueryParams(dateFilter),
        limit: 50,
      });

      const raw = res.requests || [];
      const scoped =
        tab === 'ALL_ACTIVE'
          ? raw.filter((r) => ['SAMPLE_COLLECTED', 'IN_TESTING'].includes(r.workflowStatus))
          : raw;
      setRequests(scoped);
    } catch (err) {
      if (!silent) {
        setError(err.response?.data?.message || 'Failed to load result entry queue.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [tab, q, departmentType, dateFilter]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const silentRefresh = () => loadQueue({ silent: true });
    socket.on('payment:confirmed', silentRefresh);
    socket.on('queue:updated', silentRefresh);
    return () => {
      socket.off('payment:confirmed', silentRefresh);
      socket.off('queue:updated', silentRefresh);
    };
  }, [socketCtx?.socket, loadQueue]);

  useEffect(() => {
    if ((socketCtx?.reconnectCount || 0) > 0) {
      loadQueue({ silent: true });
    }
  }, [socketCtx?.reconnectCount, loadQueue]);

  useEffect(() => {
    if (socketCtx?.connected) return undefined;
    const timer = window.setInterval(() => {
      loadQueue({ silent: true });
    }, 8000);
    return () => window.clearInterval(timer);
  }, [socketCtx?.connected, loadQueue]);

  const columns = [
    {
      key: 'requestNumber',
      header: 'Request #',
      render: (r) => (
        <div>
          <code>{r.requestNumber}</code>
          {r.sampleNumber && (
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              Sample: <code>{r.sampleNumber}</code>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'patient',
      header: 'Patient',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{r.patientId?.fullName || '—'}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {r.patientId?.patientCode} · {r.visitId?.visitNumber || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'modality',
      header: 'Entry Mode',
      render: (r) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
          <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
            {(r.departmentTypes || ['LABORATORY']).map((dept) => (
              <span
                key={dept}
                className="glass-sidebar__badge"
                style={{ color: dept === 'RADIOLOGY' ? 'var(--accent-violet)' : 'var(--accent-primary)' }}
              >
                {dept === 'RADIOLOGY' ? <ScanLine size={11} /> : <FlaskConical size={11} />} {dept}
              </span>
            ))}
          </div>
          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
            {r.isRadiologyOnly
              ? 'Structured Radiology Narrative'
              : r.hasRadiologyItems
                ? 'Lab Parameters + Radiology Narrative'
                : 'Parameter Entry'}
          </span>
        </div>
      ),
    },
    {
      key: 'tests',
      header: 'Tests / Exams',
      render: (r) => (r.items || []).map((i) => i.testNameSnapshotEn).join(', '),
    },
    {
      key: 'progress',
      header: 'Draft & Finalization Progress',
      render: (r) => {
        const ds = r.draftSummary || {
          totalItems: r.items?.length || 0,
          draftItemsCount: 0,
          enteredParamsCount: 0,
          totalParamsCount: 0,
        };
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', fontSize: '0.78rem' }}>
            <span className="glass-sidebar__badge">
              {ds.draftItemsCount > 0 ? (
                <>
                  <Save size={11} style={{ color: 'var(--status-warning)' }} /> Drafts: {ds.draftItemsCount}/{ds.totalItems} items
                </>
              ) : (
                `0/${ds.totalItems} drafts started`
              )}
            </span>
            {!r.isRadiologyOnly && ds.totalParamsCount > 0 && (
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                {ds.enteredParamsCount}/{ds.totalParamsCount} params entered
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'stage',
      header: 'Stage',
      render: (r) => (
        <div>
          <span className="glass-sidebar__badge">{r.workflowStatus}</span>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
            {formatCalendarDate(r.createdAt)}
          </div>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (r) => (
        <GlassButton
          size="sm"
          variant="primary"
          leftIcon={<ArrowRight size={14} />}
          onClick={() => navigate(`/lab/requests/${r._id}`)}
        >
          Enter / Finalize Results
        </GlassButton>
      ),
    },
  ];

  const TABS = [
    { key: 'ALL_ACTIVE', label: 'All Active Testing' },
    { key: 'DRAFTS', label: 'Saved Drafts' },
    { key: 'SAMPLE_COLLECTED', label: 'Sample Collected' },
    { key: 'IN_TESTING', label: 'In Testing' },
  ];

  return (
    <PageContent>
      <PageHeader
        title="Result Entry & Pending Finalization"
        subtitle="Active samples and radiology exams currently in testing or awaiting final report delivery"
        icon={<Microscope size={20} />}
        actions={
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {TABS.map((tb) => (
              <GlassButton
                key={tb.key}
                size="sm"
                variant={tab === tb.key ? 'primary' : 'ghost'}
                onClick={() => setTab(tb.key)}
              >
                {tb.label}
              </GlassButton>
            ))}
          </div>
        }
      />

      {error && (
        <GlassNotification
          type="danger"
          message={error}
          action={{ label: 'Retry', onClick: loadQueue }}
          onDismiss={() => setError('')}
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
              ? 'Loading active testing workspace queue...'
              : 'No collected samples or tests awaiting finalization match this filter.'
          }
        />
      </GlassPanel>
    </PageContent>
  );
}
