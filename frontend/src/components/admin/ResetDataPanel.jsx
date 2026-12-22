import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ShieldCheck, RefreshCw, Trash2 } from 'lucide-react';
import {
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassModal,
  GlassNotification,
} from '../glass';
import { adminService } from '../../services/admin.service';
import { ClinicLoadingAnimation } from '../common/ClinicLoadingAnimation';

export default function ResetDataPanel() {
  const [summary, setSummary] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(['FINANCIAL_TRANSACTIONS']);
  const [stockResetMode, setStockResetMode] = useState('ZERO');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [lastResult, setLastResult] = useState(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminService.getResetSummary();
      setSummary(data?.categories || []);
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to load reset summary.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const toggleCategory = (key) => {
    setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const selectedItems = summary.filter((c) => selected.includes(c.key));
  const totalAffectedEstimate = selectedItems.reduce((sum, c) => sum + Number(c.totalCount || 0), 0);

  const handleOpenConfirm = () => {
    setFeedback(null);
    if (selected.length === 0) {
      setFeedback({ type: 'warning', message: 'Select at least one data category to reset.' });
      return;
    }
    if (!password || !confirmPassword) {
      setFeedback({ type: 'warning', message: 'Enter your Admin password in both confirmation fields first.' });
      return;
    }
    if (password !== confirmPassword) {
      setFeedback({ type: 'danger', message: 'Both Admin password entries must match.' });
      return;
    }
    setConfirmModalOpen(true);
  };

  const handleExecuteReset = async () => {
    setExecuting(true);
    setFeedback(null);
    try {
      const res = await adminService.executeDataReset({
        categories: selected,
        stockResetMode,
        password,
        confirmPassword,
        confirmedDestructive: true,
      });
      setLastResult(res);
      setPassword('');
      setConfirmPassword('');
      setConfirmModalOpen(false);
      setFeedback({
        type: 'success',
        message: `Selected reset completed. Automatic safety backup saved as ${res.safetyBackupNumber}.`,
      });
      await loadSummary();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Data reset failed.',
      });
      setConfirmModalOpen(false);
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <GlassNotification
        type="warning"
        title="Protected Destructive Zone — Reset & Data Management"
        message="An automatic MongoDB EJSON safety backup is ALWAYS created before any reset runs. Double Admin password verification is enforced server-side. Resetting financial transactions never deletes patient records, medical history, or medicine catalog items."
      />

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      {lastResult && (
        <GlassPanel style={{ borderColor: 'rgba(16, 185, 129, 0.45)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.45rem' }}>
            <ShieldCheck size={18} style={{ color: 'var(--status-success)' }} />
            <strong>Last Reset Audit Summary</strong>
          </div>
          <div style={{ fontSize: '0.84rem', display: 'flex', flexWrap: 'wrap', gap: '0.55rem' }}>
            <span className="glass-sidebar__badge">Safety Backup: <code>{lastResult.safetyBackupNumber}</code></span>
            <span className="glass-sidebar__badge">Categories: {lastResult.categories.join(', ')}</span>
            {lastResult.stockResetMode && (
              <span className="glass-sidebar__badge">Stock Mode: {lastResult.stockResetMode}</span>
            )}
            <span className="glass-sidebar__badge">Executed: {new Date(lastResult.executedAt).toLocaleString()}</span>
          </div>
        </GlassPanel>
      )}

      <GlassPanel>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
          <div>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <AlertTriangle size={18} style={{ color: 'var(--status-danger)' }} />
              <span>Select Data Categories to Reset</span>
            </h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
              Financial Transactions is the primary reset option. Optional categories remain unchecked by default.
            </p>
          </div>
          <GlassButton size="sm" variant="ghost" loading={loading} leftIcon={<RefreshCw size={14} />} onClick={loadSummary}>
            Refresh Counts
          </GlassButton>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 275px), 1fr))', gap: '0.75rem' }}>
          {loading && summary.length === 0 && (
            <div style={{ gridColumn: '1 / -1' }}>
              <ClinicLoadingAnimation variant="modal" label="Loading reset category counts" />
            </div>
          )}
          {summary.map((cat) => {
            const isChecked = selected.includes(cat.key);
            return (
              <label
                key={cat.key}
                className="glass-surface"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem',
                  padding: '0.9rem',
                  borderRadius: 'var(--radius-md)',
                  cursor: 'pointer',
                  border: isChecked
                    ? '1.5px solid rgba(239, 68, 68, 0.65)'
                    : cat.isPrimary
                      ? '1px solid rgba(245, 158, 11, 0.4)'
                      : '1px solid var(--glass-border)',
                  background: isChecked ? 'rgba(239, 68, 68, 0.08)' : undefined,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleCategory(cat.key)}
                    />
                    <strong style={{ fontSize: '0.92rem' }}>{cat.label}</strong>
                  </div>
                  <span
                    className="glass-sidebar__badge tabular-nums"
                    style={cat.isPrimary ? { color: 'var(--status-warning)' } : undefined}
                  >
                    {cat.totalCount} records
                  </span>
                </div>

                {cat.isPrimary && (
                  <span className="glass-sidebar__badge" style={{ alignSelf: 'flex-start', fontSize: '0.68rem', color: 'var(--status-warning)' }}>
                    Primary Transaction Reset
                  </span>
                )}

                <p style={{ fontSize: '0.79rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                  {cat.description}
                </p>

                {cat.supportsMode && isChecked && (
                  <div style={{ marginTop: '0.25rem' }} onClick={(e) => e.stopPropagation()}>
                    <GlassSelect
                      label="Stock Quantity Reset Mode"
                      value={stockResetMode}
                      onChange={(e) => setStockResetMode(e.target.value)}
                      options={[
                        { value: 'ZERO', label: 'Set remaining quantities to 0 (DEPLETED)' },
                        { value: 'RESTORE_INITIAL', label: 'Restore each batch to initialQuantity' },
                      ]}
                    />
                  </div>
                )}
              </label>
            );
          })}
        </div>
      </GlassPanel>

      <GlassPanel style={{ borderColor: 'rgba(239, 68, 68, 0.35)' }}>
        <h3 style={{ fontSize: '0.98rem', fontWeight: 800, marginBottom: '0.65rem' }}>
          Double Administrative Password Confirmation
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '0.75rem' }}>
          <GlassInput
            type="password"
            label="Admin Password"
            placeholder="Enter Admin password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
          <GlassInput
            type="password"
            label="Confirm Admin Password"
            placeholder="Re-enter Admin password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="current-password"
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginTop: '1rem' }}>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Selected: <strong>{selected.length}</strong> categor{selected.length === 1 ? 'y' : 'ies'} · Est.{' '}
            <strong className="tabular-nums">{totalAffectedEstimate}</strong> affected records
          </div>
          <GlassButton
            variant="danger"
            leftIcon={<Trash2 size={15} />}
            disabled={selected.length === 0}
            onClick={handleOpenConfirm}
          >
            Review & Execute Reset
          </GlassButton>
        </div>
      </GlassPanel>

      <GlassModal
        isOpen={confirmModalOpen}
        onClose={() => !executing && setConfirmModalOpen(false)}
        title="Final Confirmation — Execute Data Reset"
        footer={
          <>
            <GlassButton variant="secondary" disabled={executing} onClick={() => setConfirmModalOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton variant="danger" loading={executing} leftIcon={<AlertTriangle size={15} />} onClick={handleExecuteReset}>
              Yes, Backup & Reset Selected Data
            </GlassButton>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.88rem' }}>
          <GlassNotification
            type="danger"
            message="You are about to permanently clear the selected database categories. An automatic MongoDB EJSON safety backup will be created BEFORE any deletion executes."
          />
          <div>
            <strong>Selected Categories:</strong>
            <ul style={{ marginTop: '0.35rem', paddingLeft: '1.2rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              {selectedItems.map((c) => (
                <li key={c.key}>
                  <strong>{c.label}</strong> — {c.totalCount} records
                  {c.supportsMode ? ` (Mode: ${stockResetMode})` : ''}
                </li>
              ))}
            </ul>
          </div>
          <div style={{ fontSize: '0.81rem', color: 'var(--text-secondary)' }}>
            Audit logs, backup records, user accounts, medicine catalog definitions, and lab test catalog definitions remain protected.
          </div>
        </div>
      </GlassModal>
    </div>
  );
}
