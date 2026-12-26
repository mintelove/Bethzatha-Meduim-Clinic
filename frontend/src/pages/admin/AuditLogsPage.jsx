import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import {
  GlassPanel,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassButton,
  GlassNotification,
} from '../../components/glass';
import { userService } from '../../services/user.service';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

const ACTION_OPTIONS = [
  'ALL',
  'INITIAL_ACCOUNTS_SEEDED',
  'AUTH_LOGIN_SUCCESS',
  'AUTH_LOGIN_FAILED',
  'AUTH_LOGIN_BLOCKED_INACTIVE',
  'AUTH_LOGOUT',
  'AUTH_PASSWORD_CHANGED',
  'USER_CREATED',
  'USER_RENAMED',
  'USER_DISPLAY_NAME_CHANGED',
  'USER_ROLE_CHANGED',
  'USER_ACTIVATED',
  'USER_DEACTIVATED',
  'USER_PASSWORD_RESET',
  'PATIENT_REGISTERED',
  'CONSULTATION_FINALIZED',
  'CONSULTATION_AMENDED',
  'LAB_SAMPLE_COLLECTED',
  'LAB_REPORT_FINALIZED',
  'PAYMENT_CONFIRMED',
  'PAYMENT_REVERSED',
  'STORE_PURCHASE_CREATED',
  'PRESCRIPTION_DISPENSED',
  'CLINIC_SETTINGS_UPDATED',
];

const MODULE_OPTIONS = [
  'ALL',
  'User',
  'Patient',
  'PatientVisit',
  'Consultation',
  'LaboratoryRequest',
  'Invoice',
  'Payment',
  'Refund',
  'Medicine',
  'InventoryBatch',
  'Purchase',
  'Prescription',
  'Setting',
];

export default function AuditLogsPage() {
  const { t } = useTranslation();

  const [logs, setLogs] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [q, setQ] = useState('');
  const [action, setAction] = useState('ALL');
  const [entityType, setEntityType] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await userService.listAuditLogs({
        q: q.trim() || undefined,
        action,
        entityType,
        status,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        timezone: 'Africa/Addis_Ababa',
        page,
        limit: 20,
      });
      setLogs(data.logs || []);
      setMeta(data.meta || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load audit logs.');
    } finally {
      setLoading(false);
    }
  }, [q, action, entityType, status, startDate, endDate, page]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const columns = [
    {
      key: 'timestamp',
      header: t('audit.timestamp'),
      render: (row) => (
        <span style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
          {new Date(row.timestamp).toLocaleString()}
        </span>
      ),
    },
    {
      key: 'actor',
      header: t('audit.actor'),
      render: (row) => (
        <div>
          <div style={{ fontWeight: 700 }}>{row.actorUsernameSnapshot}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{row.actorRole}</div>
        </div>
      ),
    },
    {
      key: 'action',
      header: t('audit.action'),
      render: (row) => <code style={{ fontSize: '0.78rem' }}>{row.action}</code>,
    },
    {
      key: 'target',
      header: t('audit.target'),
      render: (row) =>
        row.targetUserId?.username || row.entityId || row.entityType,
    },
    {
      key: 'status',
      header: t('audit.outcome'),
      render: (row) => (
        <span
          style={{
            padding: '0.16rem 0.5rem',
            borderRadius: '999px',
            fontSize: '0.74rem',
            fontWeight: 700,
            background:
              row.status === 'SUCCESS'
                ? 'var(--status-success-bg)'
                : 'var(--status-danger-bg)',
            color:
              row.status === 'SUCCESS'
                ? 'var(--status-success)'
                : 'var(--status-danger)',
          }}
        >
          {row.status}
        </span>
      ),
    },
    {
      key: 'details',
      header: t('audit.details'),
      render: (row) => (
        <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
          {row.metadata && Object.keys(row.metadata).length > 0
            ? JSON.stringify(row.metadata)
            : '—'}
        </span>
      ),
    },
  ];

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.SYSTEM_ADMIN'), t('nav.auditLogs')]}
        title={t('audit.title')}
        description={t('audit.subtitle')}
      />

      {error && (
        <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />
      )}

      <GlassPanel>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))',
            gap: '0.85rem',
            marginBottom: '1rem',
          }}
        >
          <GlassInput
            placeholder={t('audit.searchPlaceholder')}
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            leftIcon={<Search size={16} />}
          />
          <GlassSelect
            aria-label={t('audit.filterAction')}
            value={action}
            onChange={(e) => {
              setPage(1);
              setAction(e.target.value);
            }}
            options={ACTION_OPTIONS.map((a) => ({
              value: a,
              label: a === 'ALL' ? `${t('audit.filterAction')}: ${t('common.all')}` : a,
            }))}
          />
          <GlassSelect
            aria-label="Filter by module"
            value={entityType}
            onChange={(e) => {
              setPage(1);
              setEntityType(e.target.value);
            }}
            options={MODULE_OPTIONS.map((m) => ({
              value: m,
              label: m === 'ALL' ? `Module: ${t('common.all')}` : m,
            }))}
          />
          <GlassSelect
            aria-label={t('audit.filterStatus')}
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            options={[
              { value: 'ALL', label: `${t('audit.filterStatus')}: ${t('common.all')}` },
              { value: 'SUCCESS', label: 'SUCCESS' },
              { value: 'FAILURE', label: 'FAILURE' },
            ]}
          />
          <GlassInput
            type="date"
            aria-label="Audit Start Date"
            value={startDate}
            onChange={(e) => {
              setPage(1);
              setStartDate(e.target.value);
            }}
          />
          <GlassInput
            type="date"
            aria-label="Audit End Date"
            value={endDate}
            onChange={(e) => {
              setPage(1);
              setEndDate(e.target.value);
            }}
          />
        </div>

        <GlassTable
          columns={columns}
          rows={logs}
          rowKey="_id"
          emptyMessage={loading ? t('common.loading') : t('audit.empty')}
        />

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
          <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            {t('common.pageOf', { page: meta.page, totalPages: meta.totalPages })}
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <GlassButton
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {t('common.previous')}
            </GlassButton>
            <GlassButton
              variant="secondary"
              size="sm"
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              {t('common.next')}
            </GlassButton>
          </div>
        </div>
      </GlassPanel>
    </PageContent>
  );
}
