import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DatabaseBackup,
  ShieldCheck,
  Download,
  Plus,
  FileSpreadsheet,
  FileText,
  Upload,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';
import {
  GlassPanel,
  GlassButton,
  GlassTable,
  GlassNotification,
  GlassModal,
  GlassSelect,
  GlassInput,
} from '../../components/glass';
import { adminService } from '../../services/admin.service';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

const triggerDownload = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

const fileToBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });

export default function BackupsPage() {
  const { t } = useTranslation();
  const fileInputRef = useRef(null);

  const [backups, setBackups] = useState([]);
  const [policy, setPolicy] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState('');
  const [feedback, setFeedback] = useState(null);

  // Restore modal state
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreSource, setRestoreSource] = useState(null); // { type: 'STORED'|'UPLOAD', backup?, fileName?, archiveBase64? }
  const [restoreMode, setRestoreMode] = useState('MERGE');
  const [conflictPolicy, setConflictPolicy] = useState('SKIP');
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmOverwriteChecked, setConfirmOverwriteChecked] = useState(false);
  const [restoring, setRestoring] = useState(false);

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
        message: `Backup ${b.backupNumber} created (${b.totalDocuments} documents, indexes embedded, SHA-256 verified).`,
      });
      loadBackups();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Backup creation failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleExportExcel = async () => {
    setExporting('xlsx');
    setFeedback(null);
    try {
      const blob = await adminService.downloadExcelBackup();
      const stamp = new Date().toISOString().slice(0, 10);
      triggerDownload(blob, `bethzatha-clinic-backup-${stamp}.xlsx`);
      setFeedback({ type: 'success', message: 'Excel workbook backup downloaded (password hashes excluded).' });
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Excel export failed.' });
    } finally {
      setExporting('');
    }
  };

  const handleExportPdf = async () => {
    setExporting('pdf');
    setFeedback(null);
    try {
      const blob = await adminService.downloadPdfBackupReport();
      const stamp = new Date().toISOString().slice(0, 10);
      triggerDownload(blob, `bethzatha-clinic-backup-report-${stamp}.pdf`);
      setFeedback({
        type: 'info',
        message: 'PDF summary report downloaded. Note: PDF is readable-only; use .json.gz for full restoration.',
      });
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'PDF report export failed.' });
    } finally {
      setExporting('');
    }
  };

  const handleVerifyRestore = async (backup) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await adminService.verifyBackupRestore(backup._id);
      setFeedback({
        type: 'success',
        message: `Sandbox Restore Test PASSED for ${backup.backupNumber}: ${res.restoredDocuments} documents verified across ${res.collectionsVerified} collections.`,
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
      triggerDownload(blob, backup.fileName);
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Download failed.' });
    }
  };

  const runPreview = useCallback(async (source, mode, policyVal) => {
    if (!source) return;
    setPreviewLoading(true);
    setPreview(null);
    try {
      const data =
        source.type === 'STORED'
          ? await adminService.previewBackupRestore(source.backup._id, { mode, conflictPolicy: policyVal })
          : await adminService.previewUploadedBackupRestore({
              fileName: source.fileName,
              archiveBase64: source.archiveBase64,
              mode,
              conflictPolicy: policyVal,
            });
      setPreview(data);
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to preview backup restore.',
      });
    } finally {
      setPreviewLoading(false);
    }
  }, []);

  const openStoredRestore = (backup) => {
    const src = { type: 'STORED', backup, label: backup.backupNumber };
    setRestoreSource(src);
    setRestoreMode('MERGE');
    setConflictPolicy('SKIP');
    setPassword('');
    setConfirmPassword('');
    setConfirmOverwriteChecked(false);
    setRestoreOpen(true);
    runPreview(src, 'MERGE', 'SKIP');
  };

  const handleUploadArchiveSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.endsWith('.gz')) {
      setFeedback({ type: 'danger', message: 'Please select a valid MongoDB EJSON gzip backup file (.json.gz).' });
      return;
    }
    try {
      const archiveBase64 = await fileToBase64(file);
      const src = { type: 'UPLOAD', fileName: file.name, archiveBase64, label: file.name };
      setRestoreSource(src);
      setRestoreMode('MERGE');
      setConflictPolicy('SKIP');
      setPassword('');
      setConfirmPassword('');
      setConfirmOverwriteChecked(false);
      setRestoreOpen(true);
      runPreview(src, 'MERGE', 'SKIP');
    } catch (err) {
      setFeedback({ type: 'danger', message: err.message || 'Failed to load backup file.' });
    }
  };

  const handleExecuteRestore = async () => {
    if (!restoreSource) return;
    if (restoreMode === 'OVERWRITE') {
      if (!confirmOverwriteChecked) {
        setFeedback({ type: 'warning', message: 'Tick the overwrite confirmation checkbox before proceeding.' });
        return;
      }
      if (!password || !confirmPassword || password !== confirmPassword) {
        setFeedback({ type: 'danger', message: 'Enter matching Admin passwords in both fields for Overwrite restore.' });
        return;
      }
    }

    setRestoring(true);
    setFeedback(null);
    try {
      const payload = {
        mode: restoreMode,
        conflictPolicy,
        password: restoreMode === 'OVERWRITE' ? password : '',
        confirmPassword: restoreMode === 'OVERWRITE' ? confirmPassword : '',
        confirmedDestructive: restoreMode === 'OVERWRITE' ? confirmOverwriteChecked : true,
      };
      const result =
        restoreSource.type === 'STORED'
          ? await adminService.executeBackupRestore(restoreSource.backup._id, payload)
          : await adminService.executeUploadedBackupRestore({
              ...payload,
              fileName: restoreSource.fileName,
              archiveBase64: restoreSource.archiveBase64,
            });

      setRestoreOpen(false);
      setPassword('');
      setConfirmPassword('');
      setConfirmOverwriteChecked(false);
      setFeedback({
        type: 'success',
        message: `Restore (${result.mode}) succeeded from ${result.sourceLabel}: inserted ${result.totals.totalInserted}, updated ${result.totals.totalUpdated}, skipped ${result.totals.totalSkipped}${
          result.safetyBackupNumber ? ` · Safety backup: ${result.safetyBackupNumber}` : ''
        }.`,
      });
      await loadBackups();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Database restore failed.',
      });
    } finally {
      setRestoring(false);
    }
  };

  const columns = [
    { key: 'backupNumber', header: 'Backup #', render: (r) => <code>{r.backupNumber}</code> },
    { key: 'createdAt', header: 'Timestamp', render: (r) => new Date(r.createdAt).toLocaleString() },
    { key: 'totalDocuments', header: 'Documents', render: (r) => <span className="tabular-nums">{r.totalDocuments}</span> },
    { key: 'sizeBytes', header: 'Size', render: (r) => `${(r.sizeBytes / 1024).toFixed(1)} KB` },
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
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <GlassButton size="sm" variant="secondary" loading={busy} leftIcon={<ShieldCheck size={13} />} onClick={() => handleVerifyRestore(r)}>
            Verify
          </GlassButton>
          <GlassButton size="sm" variant="primary" leftIcon={<RotateCcw size={13} />} onClick={() => openStoredRestore(r)}>
            Restore
          </GlassButton>
          <GlassButton size="sm" variant="ghost" leftIcon={<Download size={13} />} onClick={() => handleDownload(r)}>
            .json.gz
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
        description="Full MongoDB EJSON snapshots (restorable), styled Excel workbooks, and readable PDF summary reports. Supports safe Merge and protected Overwrite restoration."
        actions={
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".gz,application/gzip"
              style={{ display: 'none' }}
              onChange={handleUploadArchiveSelected}
            />
            <GlassButton size="sm" variant="secondary" leftIcon={<Upload size={14} />} onClick={() => fileInputRef.current?.click()}>
              Restore Upload (.json.gz)
            </GlassButton>
            <GlassButton size="sm" variant="secondary" loading={exporting === 'xlsx'} leftIcon={<FileSpreadsheet size={14} />} onClick={handleExportExcel}>
              Export Excel
            </GlassButton>
            <GlassButton size="sm" variant="secondary" loading={exporting === 'pdf'} leftIcon={<FileText size={14} />} onClick={handleExportPdf}>
              Export PDF
            </GlassButton>
            <GlassButton size="sm" loading={busy} leftIcon={<Plus size={14} />} onClick={handleCreateBackup}>
              Create Snapshot
            </GlassButton>
          </div>
        }
      />

      {policy && (
        <GlassPanel>
          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', fontSize: '0.81rem' }}>
            <span className="glass-sidebar__badge">Schedule: {policy.schedule}</span>
            <span className="glass-sidebar__badge">Retention: {policy.retentionCount} Snapshots</span>
            <span className="glass-sidebar__badge">Preserved on Overwrite: auditlogs, backuprecords</span>
            <span className="glass-sidebar__badge">Access: SYSTEM_ADMIN Only</span>
          </div>
        </GlassPanel>
      )}

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      <GlassPanel>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.7rem' }}>
          <DatabaseBackup size={17} style={{ color: 'var(--accent-primary)' }} />
          <h3 style={{ fontSize: '0.98rem', fontWeight: 800 }}>MongoDB EJSON Snapshots (.json.gz)</h3>
        </div>
        <GlassTable
          columns={columns}
          rows={backups}
          rowKey="_id"
          emptyMessage={loading ? t('common.loading') : 'No backup snapshots created yet.'}
        />
      </GlassPanel>

      <GlassModal
        isOpen={restoreOpen}
        onClose={() => !restoring && setRestoreOpen(false)}
        title={`Restore Database — ${restoreSource?.label || ''}`}
        size="xl"
        footer={
          <>
            <GlassButton variant="secondary" disabled={restoring} onClick={() => setRestoreOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton
              variant={restoreMode === 'OVERWRITE' ? 'danger' : 'primary'}
              loading={restoring}
              disabled={!preview || previewLoading}
              leftIcon={<RotateCcw size={15} />}
              onClick={handleExecuteRestore}
            >
              {restoreMode === 'OVERWRITE' ? 'Backup & Execute Overwrite Restore' : 'Execute Merge Restore'}
            </GlassButton>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '0.75rem' }}>
            <GlassSelect
              label="Restore Mode"
              value={restoreMode}
              onChange={(e) => {
                const next = e.target.value;
                setRestoreMode(next);
                setConfirmOverwriteChecked(false);
                runPreview(restoreSource, next, conflictPolicy);
              }}
              options={[
                { value: 'MERGE', label: 'Merge (Safe — preserves existing records)' },
                { value: 'OVERWRITE', label: 'Overwrite (Replaces collections — auto safety backup)' },
              ]}
            />
            {restoreMode === 'MERGE' && (
              <GlassSelect
                label="Duplicate Record Policy"
                value={conflictPolicy}
                onChange={(e) => {
                  const next = e.target.value;
                  setConflictPolicy(next);
                  runPreview(restoreSource, restoreMode, next);
                }}
                options={[
                  { value: 'SKIP', label: 'Skip duplicates (Recommended)' },
                  { value: 'UPDATE', label: 'Update matching records from backup' },
                ]}
              />
            )}
          </div>

          {previewLoading && <GlassNotification type="info" message="Validating archive & analyzing duplicates..." />}

          {preview && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', fontSize: '0.8rem' }}>
                <span className="glass-sidebar__badge">Collections: {preview.totals.collectionsCount}</span>
                <span className="glass-sidebar__badge">Incoming Docs: {preview.totals.totalIncoming}</span>
                <span className="glass-sidebar__badge">New Docs: {preview.totals.totalNew}</span>
                {restoreMode === 'MERGE' && (
                  <span className="glass-sidebar__badge">Duplicates Detected: {preview.totals.totalDuplicates}</span>
                )}
                <span className="glass-sidebar__badge">SHA-256: <code>{String(preview.sha256).slice(0, 12)}...</code></span>
              </div>

              {(preview.warnings || []).map((w, idx) => (
                <GlassNotification key={idx} type={restoreMode === 'OVERWRITE' ? 'warning' : 'info'} message={w} />
              ))}

              <div style={{ maxHeight: '260px', overflowY: 'auto' }}>
                <GlassTable
                  columns={[
                    { key: 'collection', header: 'Collection', render: (c) => <code>{c.collection}</code> },
                    { key: 'incomingCount', header: 'Incoming' },
                    { key: 'existingCount', header: 'Existing' },
                    {
                      key: 'plan',
                      header: restoreMode === 'OVERWRITE' ? 'Action' : 'Insert / Update / Skip',
                      render: (c) =>
                        c.preserved ? (
                          <span className="glass-sidebar__badge">PRESERVED</span>
                        ) : restoreMode === 'OVERWRITE' ? (
                          <span style={{ color: 'var(--status-warning)', fontWeight: 700 }}>
                            Replace ({c.existingCount} → {c.incomingCount})
                          </span>
                        ) : (
                          <span className="tabular-nums">
                            +{c.wouldInsert} / ~{c.wouldUpdate} / ={c.wouldSkip}
                          </span>
                        ),
                    },
                  ]}
                  rows={preview.collections || []}
                  rowKey="collection"
                  emptyMessage="No collections found in archive."
                />
              </div>
            </>
          )}

          {restoreMode === 'OVERWRITE' && (
            <GlassPanel style={{ borderColor: 'rgba(239, 68, 68, 0.5)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.6rem', color: 'var(--status-danger)', fontWeight: 800 }}>
                <AlertTriangle size={16} />
                <span>Overwrite Protection — Double Admin Password Required</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: '0.65rem' }}>
                <GlassInput
                  type="password"
                  label="Admin Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
                <GlassInput
                  type="password"
                  label="Confirm Admin Password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.7rem', fontSize: '0.84rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={confirmOverwriteChecked}
                  onChange={(e) => setConfirmOverwriteChecked(e.target.checked)}
                />
                <span>I understand Overwrite replaces existing collections after creating an automatic safety backup.</span>
              </label>
            </GlassPanel>
          )}
        </div>
      </GlassModal>
    </PageContent>
  );
}
