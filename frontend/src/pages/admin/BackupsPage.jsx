import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DatabaseBackup, ShieldCheck, Download, Plus } from 'lucide-react';
import {
  GlassPanel,
  GlassButton,
  GlassTable,
  GlassNotification,
} from '../../components/glass';
import { adminService } from '../../services/admin.service';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

export default function BackupsPage() {
  const { t } = useTranslation();

  const [backups, setBackups] = useState([]);
  const [policy, setPolicy] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const loadBackups = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminService.listBackups();
      setBackups(data.backups || []);
      setPolicy(data.policy || null);
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to load backups.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  const handleCreateBackup = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const b = await adminService.createBackup('Manual Admin Console Snapshot');
      setFeedback({
        type: 'success',
        message: `Backup ${b.backupNumber} created (${b.totalDocuments} documents, SHA-256 verified). Click Verify Restore to confirm restoration.`,
      });
      loadBackups();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Backup creation failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyRestore = async (backup) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await adminService.verifyBackupRestore(backup._id);
      setFeedback({
        type: 'success',
        message: `Restoration Test PASSED for ${backup.backupNumber}: ${res.restoredDocuments} documents verified across ${res.collectionsVerified} collections.`,
      });
      loadBackups();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Restore verification failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async (backup) => {
    try {
      const blob = await adminService.downloadBackup(backup._id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = backup.fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Download failed.' });
    }
  };

  const columns = [
    { key: 'backupNumber', header: 'Backup #', render: (r) => <code>{r.backupNumber}</code> },
    { key: 'createdAt', header: 'Timestamp', render: (r) => new Date(r.createdAt).toLocaleString() },
    { key: 'totalDocuments', header: 'Documents' },
    { key: 'sizeBytes', header: 'Compressed Size', render: (r) => `${(r.sizeBytes / 1024).toFixed(1)} KB` },
    { key: 'sha256', header: 'SHA-256', render: (r) => <code>{String(r.sha256).slice(0, 12)}...</code> },
    {
      key: 'status',
      header: t('common.status'),
      render: (r) => (
        <span
          className="glass-sidebar__badge"
          style={
            r.status === 'VERIFIED_RESTORABLE'
              ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
              : undefined
          }
        >
          {r.status}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      render: (r) => (
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          <GlassButton size="sm" variant="secondary" loading={busy} leftIcon={<ShieldCheck size={14} />} onClick={() => handleVerifyRestore(r)}>
            Verify Restore
          </GlassButton>
          <GlassButton size="sm" variant="ghost" leftIcon={<Download size={14} />} onClick={() => handleDownload(r)}>
            Download
          </GlassButton>
        </div>
      ),
    },
  ];

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.SYSTEM_ADMIN'), t('nav.backups')]}
        title={t('nav.backups')}
        description="Create encrypted-in-transit / gzipped SHA-256 EJSON snapshots of MongoDB Atlas and run automated sandbox restoration verification tests."
        actions={
          <GlassButton size="sm" loading={busy} leftIcon={<Plus size={15} />} onClick={handleCreateBackup}>
            Create Atlas Snapshot Backup
          </GlassButton>
        }
      />

      {policy && (
        <GlassPanel>
          <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', fontSize: '0.82rem' }}>
            <span className="glass-sidebar__badge">Schedule: {policy.schedule}</span>
            <span className="glass-sidebar__badge">Retention: {policy.retentionCount} Snapshots</span>
            <span className="glass-sidebar__badge">Storage: {policy.storageLocation}</span>
            <span className="glass-sidebar__badge">Access: SYSTEM_ADMIN Only</span>
          </div>
        </GlassPanel>
      )}

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      <GlassPanel>
        <GlassTable
          columns={columns}
          rows={backups}
          rowKey="_id"
          emptyMessage={loading ? t('common.loading') : 'No backup snapshots created yet.'}
        />
      </GlassPanel>
    </PageContent>
  );
}
