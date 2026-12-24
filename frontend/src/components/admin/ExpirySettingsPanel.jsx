import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BellRing,
  CalendarClock,
  RotateCcw,
  Save,
  AlertTriangle,
  ArrowRight,
  Info,
} from 'lucide-react';
import {
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassNotification,
} from '../glass';
import { adminService } from '../../services/admin.service';
import { ClinicLoadingAnimation } from '../common/ClinicLoadingAnimation';

const QUICK_PRESETS = [
  { key: '7d', label: '7 days', leadTime: 7, unit: 'DAYS' },
  { key: '14d', label: '14 days', leadTime: 14, unit: 'DAYS' },
  { key: '30d', label: '30 days', leadTime: 30, unit: 'DAYS' },
  { key: '45d', label: '45 days', leadTime: 45, unit: 'DAYS' },
  { key: '60d', label: '60 days', leadTime: 60, unit: 'DAYS' },
  { key: '90d', label: '90 days', leadTime: 90, unit: 'DAYS' },
  { key: '2m', label: '2 months (Default)', leadTime: 2, unit: 'MONTHS' },
];

const UNIT_OPTIONS = [
  { value: 'DAYS', label: 'Days' },
  { value: 'WEEKS', label: 'Weeks' },
  { value: 'MONTHS', label: 'Months' },
];

const addPreviewLead = (baseYmd, leadTime, unit) => {
  if (!baseYmd || !/^\d{4}-\d{2}-\d{2}$/.test(baseYmd)) return '';
  const [y, m, d] = baseYmd.split('-').map(Number);
  const amount = Math.max(0, Math.floor(Number(leadTime) || 0));
  if (unit === 'DAYS') {
    return new Date(Date.UTC(y, m - 1, d + amount)).toISOString().slice(0, 10);
  }
  if (unit === 'WEEKS') {
    return new Date(Date.UTC(y, m - 1, d + amount * 7)).toISOString().slice(0, 10);
  }
  const targetIdx = m - 1 + amount;
  const ty = y + Math.floor(targetIdx / 12);
  const tm = ((targetIdx % 12) + 12) % 12;
  const maxD = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ty, tm, Math.min(d, maxD))).toISOString().slice(0, 10);
};

const humanPeriod = (leadTime, unit) => {
  const n = Math.max(1, Math.floor(Number(leadTime) || 1));
  const singular = { DAYS: 'day', WEEKS: 'week', MONTHS: 'month' }[unit] || 'day';
  return `${n} ${singular}${n === 1 ? '' : 's'}`;
};

const approxDays = (leadTime, unit) => {
  const n = Math.max(1, Math.floor(Number(leadTime) || 1));
  if (unit === 'WEEKS') return n * 7;
  if (unit === 'MONTHS') return n * 30;
  return n;
};

const matchPresetKey = (leadTime, unit) => {
  const found = QUICK_PRESETS.find(
    (p) => p.leadTime === Number(leadTime) && p.unit === String(unit).toUpperCase()
  );
  return found ? found.key : 'custom';
};

export default function ExpirySettingsPanel({ onSaved = null, compact = false }) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [meta, setMeta] = useState(null);
  const [savedSnapshot, setSavedSnapshot] = useState(null);
  const [selectedChoice, setSelectedChoice] = useState('2m');
  const [form, setForm] = useState({
    enabled: true,
    leadTime: 2,
    unit: 'MONTHS',
  });

  const applyServerCfg = useCallback((cfg) => {
    const next = {
      enabled: cfg.enabled !== false,
      leadTime: cfg.leadTime ?? 2,
      unit: cfg.unit || 'MONTHS',
    };
    setForm(next);
    setSavedSnapshot(next);
    setSelectedChoice(matchPresetKey(next.leadTime, next.unit));
    setMeta(cfg);
  }, []);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const cfg = await adminService.getExpirySettings();
      applyServerCfg(cfg);
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load expiry notification settings.',
      });
    } finally {
      setLoading(false);
    }
  }, [applyServerCfg]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const isDirty = useMemo(() => {
    if (!savedSnapshot) return false;
    return (
      Boolean(form.enabled) !== Boolean(savedSnapshot.enabled) ||
      Number(form.leadTime) !== Number(savedSnapshot.leadTime) ||
      String(form.unit) !== String(savedSnapshot.unit)
    );
  }, [form, savedSnapshot]);

  const liveCutoffYmd = useMemo(
    () => addPreviewLead(meta?.todayYmd || new Date().toISOString().slice(0, 10), form.leadTime, form.unit),
    [meta?.todayYmd, form.leadTime, form.unit]
  );

  const liveDays = useMemo(() => approxDays(form.leadTime, form.unit), [form.leadTime, form.unit]);

  const handleSelectPreset = (preset) => {
    setFeedback(null);
    if (preset === 'custom') {
      setSelectedChoice('custom');
      return;
    }
    setSelectedChoice(preset.key);
    setForm((prev) => ({
      ...prev,
      enabled: true,
      leadTime: preset.leadTime,
      unit: preset.unit,
    }));
  };

  const handleSave = async (e) => {
    e?.preventDefault?.();
    const numericLead = Number(form.leadTime);
    if (!Number.isInteger(numericLead) || numericLead < 1 || numericLead > 3650) {
      setFeedback({
        type: 'warning',
        message: 'Enter a valid whole number between 1 and 3650 for the notification lead time.',
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await adminService.updateExpirySettings({
        enabled: Boolean(form.enabled),
        leadTime: numericLead,
        unit: form.unit,
      });
      applyServerCfg(updated);
      setFeedback({
        type: 'success',
        message: updated.enabled
          ? `Saved: Admin Dashboard notifications will appear ${humanPeriod(updated.leadTime, updated.unit)} before expiry.`
          : 'Saved: Upcoming expiry alerts disabled. Expired batches with remaining stock remain flagged.',
      });
      onSaved?.(updated);
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to save expiry settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setFeedback(null);
    try {
      const updated = await adminService.resetExpirySettings();
      applyServerCfg(updated);
      setFeedback({
        type: 'success',
        message: 'Reset to default: Notifications enabled · 2 months before expiry.',
      });
      onSaved?.(updated);
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to reset expiry settings.',
      });
    } finally {
      setResetting(false);
    }
  };

  if (loading && !meta) {
    return (
      <GlassPanel>
        <ClinicLoadingAnimation variant="inline" label="Loading expiry notification settings" />
      </GlassPanel>
    );
  }

  return (
    <GlassPanel id="expiry-notification-section">
      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* Clean Hana-inspired header */}
        <div className="bmc-exp-header">
          <div>
            <div className="bmc-exp-eyebrow">INVENTORY SAFETY &amp; ALERTS</div>
            <h3 style={{ margin: 0, fontSize: compact ? '1rem' : '1.16rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <BellRing size={18} style={{ color: 'var(--status-warning)' }} />
              <span>Drug Expiry Notification</span>
            </h3>
            <p style={{ margin: '0.22rem 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Choose how far in advance the Admin Dashboard alerts you before a medicine batch expires ({meta?.timezone || 'Africa/Addis_Ababa'}).
            </p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.25rem' }}>
            <span className={`bmc-exp-status-pill ${form.enabled ? 'bmc-exp-status-pill--active' : 'bmc-exp-status-pill--off'}`}>
              <span className="bmc-exp-status-dot" />
              {form.enabled ? `${humanPeriod(form.leadTime, form.unit)} Before Expiry` : 'Upcoming Alerts Off'}
            </span>
            {isDirty && (
              <span style={{ fontSize: '0.71rem', fontWeight: 700, color: 'var(--status-warning)' }}>
                Unsaved changes
              </span>
            )}
            {meta?.updatedAt && !isDirty && (
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                Saved {new Date(meta.updatedAt).toLocaleString()}
              </span>
            )}
          </div>
        </div>

        {feedback && (
          <GlassNotification
            type={feedback.type}
            message={feedback.message}
            onDismiss={() => setFeedback(null)}
          />
        )}

        {/* Simple Toggle Row */}
        <div
          className="glass-surface"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.9rem',
            padding: '0.8rem 0.95rem',
            borderRadius: '12px',
          }}
        >
          <div>
            <strong style={{ display: 'block', fontSize: '0.9rem' }}>
              Enable Expiry Notifications
            </strong>
            <span style={{ fontSize: '0.77rem', color: 'var(--text-secondary)' }}>
              Shows upcoming expiry alerts on the Default Admin Dashboard only. Expired stock always stays flagged while quantity remains.
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(form.enabled)}
            aria-label="Enable Expiry Notifications"
            className={`bmc-toggle ${form.enabled ? 'bmc-toggle--on' : ''}`}
            onClick={() => {
              setFeedback(null);
              setForm((p) => ({ ...p, enabled: !p.enabled }));
            }}
          >
            <span className="bmc-toggle__thumb" />
          </button>
        </div>

        {/* Quick-Select Preset Chips */}
        <div>
          <span style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '0.45rem' }}>
            Quick-Select Notification Period
          </span>
          <div className="bmc-exp-preset-row">
            {QUICK_PRESETS.map((preset) => {
              const active = form.enabled && selectedChoice === preset.key;
              return (
                <GlassButton
                  key={preset.key}
                  type="button"
                  size="sm"
                  variant={active ? 'primary' : 'ghost'}
                  onClick={() => handleSelectPreset(preset)}
                >
                  {preset.label}
                </GlassButton>
              );
            })}
            <GlassButton
              type="button"
              size="sm"
              variant={form.enabled && selectedChoice === 'custom' ? 'primary' : 'ghost'}
              onClick={() => handleSelectPreset('custom')}
            >
              Custom period
            </GlassButton>
          </div>
        </div>

        {/* Simple Lead Time & Unit Controls */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: '0.75rem' }}>
          <GlassInput
            type="number"
            min="1"
            max="3650"
            step="1"
            label="Notification Lead Time"
            disabled={!form.enabled}
            value={form.leadTime}
            onChange={(e) => {
              setFeedback(null);
              const val = e.target.value;
              setForm((p) => ({ ...p, leadTime: val }));
              setSelectedChoice(matchPresetKey(val, form.unit));
            }}
          />
          <GlassSelect
            label="Notification Unit"
            disabled={!form.enabled}
            value={form.unit}
            onChange={(e) => {
              setFeedback(null);
              const nextUnit = e.target.value;
              setForm((p) => ({ ...p, unit: nextUnit }));
              setSelectedChoice(matchPresetKey(form.leadTime, nextUnit));
            }}
            options={UNIT_OPTIONS}
          />
        </div>

        {/* Live Plain-Language Preview */}
        <div className={`bmc-exp-preview ${form.enabled ? '' : 'bmc-exp-preview--warn'}`} role="status">
          {form.enabled ? (
            <CalendarClock size={18} style={{ color: 'var(--accent-primary)', flexShrink: 0, marginTop: '2px' }} />
          ) : (
            <AlertTriangle size={18} style={{ color: 'var(--status-warning)', flexShrink: 0, marginTop: '2px' }} />
          )}
          <div>
            {form.enabled ? (
              <>
                <strong>Preview:</strong> Admin Dashboard notifications will appear when a drug batch reaches{' '}
                <strong>{humanPeriod(form.leadTime, form.unit)}</strong> (~{liveDays} days) before its expiry date.
                {liveCutoffYmd && (
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                    Today: {meta?.todayYmd || '—'} · Alert cutoff date: <strong>{liveCutoffYmd}</strong> ({meta?.timezone || 'Africa/Addis_Ababa'})
                  </div>
                )}
              </>
            ) : (
              <>
                <strong>Upcoming alerts paused:</strong> Safe and approaching-expiry batches will not trigger notifications. Already-expired batches with stock remaining will still be highlighted to Admin.
              </>
            )}
          </div>
        </div>

        {/* Count Definitions Micro-Legend */}
        <div className="bmc-exp-legend">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
            <Info size={12} /> <strong>Status Rules:</strong>
          </span>
          <span><strong style={{ color: '#ef4444' }}>Expired:</strong> Past expiry date (qty &gt; 0)</span>
          <span><strong style={{ color: '#f87171' }}>Critical:</strong> 0–7 days left</span>
          <span><strong style={{ color: '#f97316' }}>Urgent:</strong> 8–30 days left</span>
          <span><strong style={{ color: '#f59e0b' }}>Expiring Soon:</strong> Within lead time</span>
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          {!compact ? (
            <GlassButton
              type="button"
              size="sm"
              variant="ghost"
              rightIcon={<ArrowRight size={14} />}
              onClick={() => navigate('/admin/store/catalog')}
            >
              Manage Drug Batches
            </GlassButton>
          ) : (
            <span />
          )}

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <GlassButton
              type="button"
              size="sm"
              variant="secondary"
              loading={resetting}
              leftIcon={<RotateCcw size={14} />}
              onClick={handleReset}
            >
              Reset to Default
            </GlassButton>
            <GlassButton
              type="submit"
              size="sm"
              loading={saving}
              disabled={!isDirty && !saving}
              leftIcon={<Save size={14} />}
            >
              Save Settings
            </GlassButton>
          </div>
        </div>
      </form>
    </GlassPanel>
  );
}
