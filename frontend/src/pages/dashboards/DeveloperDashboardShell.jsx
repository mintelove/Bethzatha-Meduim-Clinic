import { useCallback, useEffect, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  Database,
  ShieldAlert,
  ShieldCheck,
  TerminalSquare,
  RefreshCw,
  HardDrive,
  UserCog,
  ArrowLeft,
  Info,
} from 'lucide-react';
import DashboardLayout from '../../layouts/DashboardLayout';
import {
  GlassPanel,
  GlassButton,
  GlassTable,
  GlassNotification,
  GlassStatCard,
} from '../../components/glass';
import { adminService } from '../../services/admin.service';
import { useAuth } from '../../context/AuthContext';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

function DeveloperOverviewPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminService.getDeveloperSystemStatus();
      setStatus(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load system diagnostics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const formatUptime = (sec = 0) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return `${h}h ${m}m ${sec % 60}s`;
  };

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.DEVELOPER', { defaultValue: 'System Developer' }), 'Diagnostics']}
        title="System Maintenance & Runtime Diagnostics"
        description="Isolated maintenance workspace showing runtime health, database collection metrics, and backup status without exposing patient, clinical, or financial records."
        actions={
          <GlassButton size="sm" variant="secondary" loading={loading} leftIcon={<RefreshCw size={14} />} onClick={load}>
            Refresh
          </GlassButton>
        }
      />

      {error && <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />}

      {status?.dataScopeNotice && (
        <GlassNotification type="info" title="Isolated Maintenance Scope" message={status.dataScopeNotice} />
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))', gap: '0.85rem' }}>
        <GlassStatCard
          label="Database Status"
          value={status?.database?.pingOk ? 'Healthy' : loading ? '...' : 'Unavailable'}
          icon={<Database size={18} />}
          subtitle={status?.database?.databaseName || 'MongoDB'}
          accent={status?.database?.pingOk ? 'emerald' : 'rose'}
        />
        <GlassStatCard
          label="API Uptime"
          value={status ? formatUptime(status.uptimeSeconds) : '...'}
          icon={<Activity size={18} />}
          subtitle={status ? `${status.nodeVersion} · ${status.platform}` : ''}
          accent="cyan"
        />
        <GlassStatCard
          label="Memory (RSS / Heap)"
          value={status ? `${status.memoryMb?.rss ?? 0} MB` : '...'}
          icon={<HardDrive size={18} />}
          subtitle={status ? `Heap used: ${status.memoryMb?.heapUsed ?? 0} MB` : ''}
          accent="violet"
        />
        <GlassStatCard
          label="Latest Backup"
          value={status?.latestBackup?.backupNumber || 'None'}
          icon={<ShieldCheck size={18} />}
          subtitle={status?.latestBackup?.status || 'No verified backup'}
          accent="amber"
        />
      </div>

      <GlassPanel>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>Database Collections (Estimated Counts)</h3>
          <span className="glass-sidebar__badge">
            {status?.database?.collections?.length || 0} collections
          </span>
        </div>
        <GlassTable
          columns={[
            { key: 'collection', header: 'Collection Name', render: (r) => <code>{r.collection}</code> },
            { key: 'count', header: 'Document Count', render: (r) => <span className="tabular-nums">{r.count}</span> },
          ]}
          rows={status?.database?.collections || []}
          rowKey="collection"
          emptyMessage={loading ? t('common.loading') : 'No collection stats available.'}
        />
      </GlassPanel>
    </PageContent>
  );
}

function DeveloperAuditPage() {
  const { t } = useTranslation();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminService.getDeveloperAuditLogs();
      setLogs(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load sanitized maintenance audit logs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.DEVELOPER', { defaultValue: 'System Developer' }), 'Maintenance Audit']}
        title="Sanitized Maintenance Audit Trail"
        description="Backup, restore, reset, developer access, and login events only. Patient, financial, and credential details are intentionally excluded."
        actions={
          <GlassButton size="sm" variant="secondary" loading={loading} leftIcon={<RefreshCw size={14} />} onClick={load}>
            Refresh
          </GlassButton>
        }
      />

      {error && <GlassNotification type="danger" message={error} onDismiss={() => setError('')} />}

      <GlassPanel>
        <GlassTable
          columns={[
            { key: 'timestamp', header: 'Timestamp', render: (r) => new Date(r.timestamp).toLocaleString() },
            { key: 'actorUsernameSnapshot', header: 'Actor', render: (r) => r.actorUsernameSnapshot || 'SYSTEM' },
            { key: 'actorRole', header: 'Role', render: (r) => <span className="glass-sidebar__badge">{r.actorRole || '—'}</span> },
            { key: 'action', header: 'Action', render: (r) => <code>{r.action}</code> },
            {
              key: 'status',
              header: 'Status',
              render: (r) => (
                <span
                  className="glass-sidebar__badge"
                  style={
                    r.status === 'SUCCESS'
                      ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
                      : { background: 'var(--status-danger-bg)', color: 'var(--status-danger)' }
                  }
                >
                  {r.status}
                </span>
              ),
            },
            { key: 'ipAddress', header: 'IP Address', render: (r) => r.ipAddress || '—' },
          ]}
          rows={logs}
          rowKey="_id"
          emptyMessage={loading ? t('common.loading') : 'No maintenance events logged yet.'}
        />
      </GlassPanel>
    </PageContent>
  );
}

export default function DeveloperDashboardShell() {
  const { t } = useTranslation();
  const { user } = useAuth();

  const navItems = [
    { group: 'Admin Workspace', to: '/admin', label: 'Back to Admin Dashboard', icon: ArrowLeft, end: true },
    { group: 'Maintenance', to: '/developer', label: 'System Diagnostics', icon: TerminalSquare, end: true },
    { group: 'Maintenance', to: '/developer/audit', label: 'Maintenance Audit', icon: ShieldAlert },
    { group: 'Account', to: '/account', label: t('nav.accountSettings', { defaultValue: 'Account Settings' }), icon: UserCog },
    { group: 'Clinic Information', to: '/about', label: t('nav.aboutUs', { defaultValue: 'About Us' }), icon: Info },
  ];

  return (
    <DashboardLayout
      title="Developer Maintenance Console"
      subtitle="Isolated diagnostics and system health"
      departmentLabel={t('roles.DEVELOPER', { defaultValue: 'System Developer' })}
      navItems={navItems}
    >
      <Routes>
        <Route index element={<DeveloperOverviewPage />} />
        <Route path="audit" element={<DeveloperAuditPage />} />
        <Route path="*" element={<DeveloperOverviewPage />} />
      </Routes>
    </DashboardLayout>
  );
}
