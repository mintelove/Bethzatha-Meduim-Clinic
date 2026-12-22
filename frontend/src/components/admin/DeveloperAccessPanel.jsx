import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TerminalSquare, ShieldCheck, ShieldOff, RefreshCw, ExternalLink } from 'lucide-react';
import {
  GlassPanel,
  GlassButton,
  GlassTable,
  GlassNotification,
} from '../glass';
import { adminService } from '../../services/admin.service';

export default function DeveloperAccessPanel() {
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [feedback, setFeedback] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminService.getDeveloperAccess();
      setAccounts(data.accounts || []);
      setEvents(data.recentEvents || []);
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to load developer access status.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleToggle = async (acc) => {
    setBusyId(acc._id);
    setFeedback(null);
    try {
      const updated = await adminService.toggleDeveloperAccess(acc._id, !acc.isActive);
      setFeedback({
        type: 'success',
        message: `Developer account "${updated.username}" is now ${updated.isActive ? 'ENABLED' : 'DISABLED (active sessions revoked)'}.`,
      });
      await load();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Unable to update developer access.' });
    } finally {
      setBusyId('');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <GlassNotification
        type="info"
        title="Auditable Developer Maintenance Access"
        message="The DEVELOPER role is strictly isolated to runtime diagnostics and sanitized maintenance logs. It cannot access patient records, clinical history, financial transactions, or Admin reset controls. Credentials are never stored or displayed in the interface."
      />

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      <GlassPanel>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <TerminalSquare size={18} style={{ color: 'var(--accent-primary)' }} />
            <span>Provisioned Developer Accounts</span>
          </h3>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <GlassButton size="sm" variant="secondary" leftIcon={<ExternalLink size={14} />} onClick={() => navigate('/developer')}>
              Open Developer Console
            </GlassButton>
            <GlassButton size="sm" variant="ghost" loading={loading} leftIcon={<RefreshCw size={14} />} onClick={load}>
              Refresh
            </GlassButton>
          </div>
        </div>

        <GlassTable
          columns={[
            { key: 'username', header: 'Username', render: (r) => <strong>{r.username}</strong> },
            { key: 'displayName', header: 'Display Name', render: (r) => r.displayName || '—' },
            {
              key: 'isActive',
              header: 'Access Status',
              render: (r) => (
                <span
                  className="glass-sidebar__badge"
                  style={
                    r.isActive
                      ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
                      : { background: 'var(--status-danger-bg)', color: 'var(--status-danger)' }
                  }
                >
                  {r.isActive ? 'ACTIVE' : 'DISABLED / REVOKED'}
                </span>
              ),
            },
            {
              key: 'mustChangePassword',
              header: 'Password State',
              render: (r) => (
                <span className="glass-sidebar__badge">
                  {r.mustChangePassword ? 'Must change on next login' : 'User-managed'}
                </span>
              ),
            },
            {
              key: 'lastLoginAt',
              header: 'Last Login',
              render: (r) => (r.lastLoginAt ? new Date(r.lastLoginAt).toLocaleString() : 'Never'),
            },
            {
              key: 'actions',
              header: 'Control',
              render: (r) => (
                <GlassButton
                  size="sm"
                  variant={r.isActive ? 'danger' : 'secondary'}
                  loading={busyId === r._id}
                  leftIcon={r.isActive ? <ShieldOff size={14} /> : <ShieldCheck size={14} />}
                  onClick={() => handleToggle(r)}
                >
                  {r.isActive ? 'Disable & Revoke' : 'Enable Access'}
                </GlassButton>
              ),
            },
          ]}
          rows={accounts}
          rowKey="_id"
          emptyMessage={loading ? 'Loading...' : 'No Developer account provisioned yet.'}
        />
      </GlassPanel>

      <GlassPanel>
        <h3 style={{ fontSize: '0.96rem', fontWeight: 800, marginBottom: '0.7rem' }}>
          Recent Developer & Access Audit Events
        </h3>
        <GlassTable
          columns={[
            { key: 'timestamp', header: 'Timestamp', render: (r) => new Date(r.timestamp).toLocaleString() },
            { key: 'actorUsernameSnapshot', header: 'Actor', render: (r) => r.actorUsernameSnapshot || 'SYSTEM' },
            { key: 'action', header: 'Action', render: (r) => <code>{r.action}</code> },
            { key: 'status', header: 'Status', render: (r) => <span className="glass-sidebar__badge">{r.status}</span> },
          ]}
          rows={events}
          rowKey="_id"
          emptyMessage="No developer activity recorded yet."
        />
      </GlassPanel>
    </div>
  );
}
