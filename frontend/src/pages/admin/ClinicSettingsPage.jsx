import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  Save,
  Plus,
  X,
  ScanLine,
  Settings,
  AlertTriangle,
  TerminalSquare,
  FlaskConical,
  DatabaseBackup,
  UserCog,
  CalendarX2,
} from 'lucide-react';
import {
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassNotification,
} from '../../components/glass';
import { adminService } from '../../services/admin.service';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import ResetDataPanel from '../../components/admin/ResetDataPanel';
import DeveloperAccessPanel from '../../components/admin/DeveloperAccessPanel';
import LabQuickAccessPanel from '../../components/admin/LabQuickAccessPanel';
import ExpirySettingsPanel from '../../components/admin/ExpirySettingsPanel';
import { useAuth } from '../../context/AuthContext';

const BASE_SETTINGS_TABS = [
  { key: 'config', label: 'Clinic Config', icon: Settings },
  { key: 'expiry', label: 'Expiry Notifications', icon: CalendarX2 },
  { key: 'reset', label: 'Reset & Data Management', icon: AlertTriangle, danger: true },
  { key: 'lab', label: 'Lab Quick Access', icon: FlaskConical },
  { key: 'backups', label: 'Backup & Restore', icon: DatabaseBackup },
];

export default function ClinicSettingsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isDeveloper = user?.role === 'DEVELOPER';
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab') || 'config';
  const activeTab = !isDeveloper && requestedTab === 'developer' ? 'config' : requestedTab;

  const settingsTabs = isDeveloper
    ? [
        ...BASE_SETTINGS_TABS.slice(0, 2),
        { key: 'developer', label: 'Developer Access', icon: TerminalSquare },
        ...BASE_SETTINGS_TABS.slice(2),
      ]
    : BASE_SETTINGS_TABS;

  const setActiveTab = (key) => {
    setSearchParams({ tab: key });
  };

  const [form, setForm] = useState(null);
  const [newExamType, setNewExamType] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const s = await adminService.getSettings();
      setForm({
        ...s,
        enabledPaymentMethodsText: (s.enabledPaymentMethods || []).join(', '),
      });
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to load clinic settings.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        clinicNameEn: form.clinicNameEn,
        clinicNameAm: form.clinicNameAm,
        clinicLogoUrl: form.clinicLogoUrl || '',
        address: form.address,
        phone: form.phone,
        email: form.email,
        currency: form.currency,
        timezone: form.timezone,
        defaultLanguage: form.defaultLanguage,
        defaultTheme: form.defaultTheme,
        patientIdPrefix: form.patientIdPrefix,
        receiptHeaderNote: form.receiptHeaderNote,
        receiptFooterNote: form.receiptFooterNote,
        labReportHeaderNote: form.labReportHeaderNote,
        labReportFooterNote: form.labReportFooterNote,
        appointmentSlotMinutes: Number(form.appointmentSlotMinutes),
        allowAppointments: Boolean(form.allowAppointments),
        registrationFee: Number(form.registrationFee),
        consultationFee: Number(form.consultationFee),
        receptionMaxReportDays: Number(form.receptionMaxReportDays || 7),
        allowPartialPayments: Boolean(form.allowPartialPayments),
        allowPartialDispensing: Boolean(form.allowPartialDispensing),
        maxDiscountPercent: Number(form.maxDiscountPercent),
        lowStockDefaultThreshold: Number(form.lowStockDefaultThreshold),
        expiryAlertDays: Number(form.expiryAlertDays),
        enabledPaymentMethods: (form.enabledPaymentMethodsText || 'CASH')
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean),
        ultrasoundExamTypes: (form.ultrasoundExamTypes || [])
          .map((s) => s.trim())
          .filter(Boolean),
      };
      await adminService.updateSettings(payload);
      await loadSettings();
      setFeedback({ type: 'success', message: 'Clinic settings saved cleanly and audited.' });
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to save settings.' });
    } finally {
      setSaving(false);
    }
  };

  if (loading && !form) {
    return (
      <GlassPanel>
        <ClinicLoadingAnimation
          variant="page"
          label="Loading clinic settings"
          subtitle="Bethzatha Medium Clinic · Administration"
        />
      </GlassPanel>
    );
  }

  if (!form) {
    return (
      <PageContent>
        <GlassNotification
          type="danger"
          message={feedback?.message || 'Unable to load clinic settings.'}
          action={{ label: t('common.retry', { defaultValue: 'Retry' }), onClick: loadSettings }}
        />
      </PageContent>
    );
  }

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.SYSTEM_ADMIN'), t('nav.settings')]}
        title="Clinic Configuration & Settings"
        description={
          isDeveloper
            ? 'Manage clinic identity, pricing, Reset & Data Management, Developer Access, Direct Lab Access, and Backup/Restore.'
            : 'Manage clinic identity, pricing, Reset & Data Management, Direct Lab Access, and Backup/Restore.'
        }
        actions={
          <GlassButton size="sm" variant="secondary" leftIcon={<UserCog size={14} />} onClick={() => navigate('/account')}>
            My Account Settings
          </GlassButton>
        }
      />

      <GlassPanel style={{ padding: '0.6rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }} role="tablist" aria-label="Settings sections">
          {settingsTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <GlassButton
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                size="sm"
                variant={isActive ? (tab.danger ? 'danger' : 'primary') : 'ghost'}
                leftIcon={<Icon size={14} />}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
              </GlassButton>
            );
          })}
        </div>
      </GlassPanel>

      {activeTab === 'expiry' && <ExpirySettingsPanel />}
      {activeTab === 'reset' && <ResetDataPanel />}
      {isDeveloper && activeTab === 'developer' && <DeveloperAccessPanel />}
      {activeTab === 'lab' && <LabQuickAccessPanel />}
      {activeTab === 'backups' && (
        <GlassPanel>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ fontSize: '1.02rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <DatabaseBackup size={18} style={{ color: 'var(--accent-primary)' }} />
                <span>Database Backup, Export & Restore</span>
              </h3>
              <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                Export full MongoDB EJSON snapshots (.json.gz), styled Excel workbooks (.xlsx), or PDF summary reports. Restore with Merge or Overwrite modes using live preview and double Admin password protection.
              </p>
            </div>
            <GlassButton size="sm" leftIcon={<DatabaseBackup size={14} />} onClick={() => navigate('/admin/backups')}>
              Open Backup & Restore Center
            </GlassButton>
          </div>
        </GlassPanel>
      )}

      {activeTab === 'config' && feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      {activeTab === 'config' && <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <GlassPanel>
          <h3 style={{ fontSize: '1rem', fontWeight: 800, marginBottom: '0.75rem' }}>Identity & Branding</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            <GlassInput label="Clinic Name (EN)" value={form.clinicNameEn || ''} onChange={(e) => setForm((p) => ({ ...p, clinicNameEn: e.target.value }))} />
            <GlassInput label="Clinic Name (AM)" value={form.clinicNameAm || ''} onChange={(e) => setForm((p) => ({ ...p, clinicNameAm: e.target.value }))} />
            <GlassInput label="Clinic Logo URL" value={form.clinicLogoUrl || ''} onChange={(e) => setForm((p) => ({ ...p, clinicLogoUrl: e.target.value }))} />
            <GlassInput label="Address" value={form.address || ''} onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))} />
            <GlassInput label="Phone" value={form.phone || ''} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} />
            <GlassInput label="Email" value={form.email || ''} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} />
          </div>
        </GlassPanel>

        <GlassPanel>
          <h3 style={{ fontSize: '1rem', fontWeight: 800, marginBottom: '0.75rem' }}>Locale, Theme & Identifiers</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.75rem' }}>
            <GlassInput label="Currency" value={form.currency || 'ETB'} onChange={(e) => setForm((p) => ({ ...p, currency: e.target.value }))} />
            <GlassInput label="Timezone (IANA)" value={form.timezone || 'Africa/Addis_Ababa'} onChange={(e) => setForm((p) => ({ ...p, timezone: e.target.value }))} />
            <GlassSelect
              label="Default Language"
              value={form.defaultLanguage || 'en'}
              onChange={(e) => setForm((p) => ({ ...p, defaultLanguage: e.target.value }))}
              options={[{ value: 'en', label: 'English' }, { value: 'am', label: 'አማርኛ' }]}
            />
            <GlassSelect
              label="Default Theme"
              value={form.defaultTheme || 'dark'}
              onChange={(e) => setForm((p) => ({ ...p, defaultTheme: e.target.value }))}
              options={[{ value: 'dark', label: 'Dark Glass' }, { value: 'light', label: 'Light Glass' }]}
            />
            <GlassInput label="Patient ID Prefix" value={form.patientIdPrefix || 'BMC'} onChange={(e) => setForm((p) => ({ ...p, patientIdPrefix: e.target.value }))} />
            <GlassInput type="number" label="Appointment Slot (Minutes)" value={form.appointmentSlotMinutes ?? 30} onChange={(e) => setForm((p) => ({ ...p, appointmentSlotMinutes: e.target.value }))} />
          </div>
        </GlassPanel>

        <GlassPanel>
          <h3 style={{ fontSize: '1rem', fontWeight: 800, marginBottom: '0.75rem' }}>Receipt, Lab Report, Finance & Inventory Policies</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            <GlassInput label="Receipt Header Note" value={form.receiptHeaderNote || ''} onChange={(e) => setForm((p) => ({ ...p, receiptHeaderNote: e.target.value }))} />
            <GlassInput label="Receipt Footer Note" value={form.receiptFooterNote || ''} onChange={(e) => setForm((p) => ({ ...p, receiptFooterNote: e.target.value }))} />
            <GlassInput label="Lab Report Header Note" value={form.labReportHeaderNote || ''} onChange={(e) => setForm((p) => ({ ...p, labReportHeaderNote: e.target.value }))} />
            <GlassInput label="Lab Report Footer Note" value={form.labReportFooterNote || ''} onChange={(e) => setForm((p) => ({ ...p, labReportFooterNote: e.target.value }))} />
            <GlassInput type="number" min="0" label="Consultation Fee" value={form.consultationFee ?? 200} onChange={(e) => setForm((p) => ({ ...p, consultationFee: e.target.value }))} />
            <GlassInput type="number" label="Expiry Alert Days" value={form.expiryAlertDays ?? 60} onChange={(e) => setForm((p) => ({ ...p, expiryAlertDays: e.target.value }))} />
            <GlassInput label="Payment Methods (comma-separated)" value={form.enabledPaymentMethodsText || ''} onChange={(e) => setForm((p) => ({ ...p, enabledPaymentMethodsText: e.target.value }))} />
          </div>

          <div
            className="glass-surface"
            style={{
              marginTop: '1rem',
              padding: '0.95rem 1rem',
              borderRadius: 'var(--radius-md)',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: '0.85rem',
            }}
          >
            <div>
              <GlassInput
                type="number"
                min="0"
                step="0.01"
                label={`Registration Fee Setting (${form.currency || 'ETB'})`}
                value={form.registrationFee ?? 100}
                onChange={(e) => setForm((p) => ({ ...p, registrationFee: e.target.value }))}
              />
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
                Applies to future registrations only (default 100 ETB).
                {form.registrationFeeUpdatedAt && (
                  <span>
                    {' '}Last updated {new Date(form.registrationFeeUpdatedAt).toLocaleString()}
                    {form.registrationFeeUpdatedBy?.displayName || form.registrationFeeUpdatedBy?.username
                      ? ` by ${form.registrationFeeUpdatedBy.displayName || form.registrationFeeUpdatedBy.username}`
                      : ''}
                  </span>
                )}
              </div>
            </div>

            <div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '0.6rem' }}>
                <GlassSelect
                  label="Reception Reporting Limit"
                  value={
                    [7, 15, 30].includes(Number(form.receptionMaxReportDays))
                      ? String(form.receptionMaxReportDays)
                      : 'CUSTOM'
                  }
                  onChange={(e) => {
                    if (e.target.value !== 'CUSTOM') {
                      setForm((p) => ({ ...p, receptionMaxReportDays: Number(e.target.value) }));
                    }
                  }}
                  options={[
                    { value: '7', label: 'Last 7 Days (Default)' },
                    { value: '15', label: 'Last 15 Days' },
                    { value: '30', label: 'Last 30 Days' },
                    { value: 'CUSTOM', label: 'Custom Days' },
                  ]}
                />
                <GlassInput
                  type="number"
                  min="1"
                  max="3650"
                  label="Allowed Days"
                  value={form.receptionMaxReportDays ?? 7}
                  onChange={(e) => setForm((p) => ({ ...p, receptionMaxReportDays: e.target.value }))}
                />
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
                Restricts Reception dashboard & transaction date filtering.
                {form.receptionMaxReportDaysUpdatedAt && (
                  <span>
                    {' '}Updated {new Date(form.receptionMaxReportDaysUpdatedAt).toLocaleString()}
                    {form.receptionMaxReportDaysUpdatedBy?.displayName || form.receptionMaxReportDaysUpdatedBy?.username
                      ? ` by ${form.receptionMaxReportDaysUpdatedBy.displayName || form.receptionMaxReportDaysUpdatedBy.username}`
                      : ''}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', marginTop: '1rem', fontSize: '0.88rem' }}>
            <label style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
              <input type="checkbox" checked={Boolean(form.allowPartialPayments)} onChange={(e) => setForm((p) => ({ ...p, allowPartialPayments: e.target.checked }))} />
              <span>Allow Partial Invoice Payments</span>
            </label>
            <label style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
              <input type="checkbox" checked={Boolean(form.allowPartialDispensing)} onChange={(e) => setForm((p) => ({ ...p, allowPartialDispensing: e.target.checked }))} />
              <span>Allow Partial Prescription Dispensing</span>
            </label>
            <label style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
              <input type="checkbox" checked={Boolean(form.allowAppointments)} onChange={(e) => setForm((p) => ({ ...p, allowAppointments: e.target.checked }))} />
              <span>Enable Appointment Scheduling</span>
            </label>
          </div>

          {/* Configurable Ultrasound Examination Types */}
          <div
            className="glass-surface"
            style={{
              marginTop: '1rem',
              padding: '0.95rem 1rem',
              borderRadius: 'var(--radius-md)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.65rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.9rem' }}>
                <ScanLine size={16} style={{ color: 'var(--accent-primary)' }} />
                <span>OPD Ultrasound Examination Types</span>
              </div>
              <GlassButton
                type="button"
                size="sm"
                variant="secondary"
                leftIcon={<ScanLine size={14} />}
                onClick={() => navigate('/admin/ultrasound-templates')}
              >
                Manage Report Templates
              </GlassButton>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
              {(form.ultrasoundExamTypes || []).map((typeName, idx) => (
                <span
                  key={`${typeName}-${idx}`}
                  className="glass-sidebar__badge"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.28rem 0.6rem' }}
                >
                  <span>{typeName}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${typeName}`}
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        ultrasoundExamTypes: (p.ultrasoundExamTypes || []).filter((_, i) => i !== idx),
                      }))
                    }
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'inherit',
                      cursor: 'pointer',
                      padding: 0,
                      display: 'inline-flex',
                    }}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'end', flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 240px', maxWidth: '340px' }}>
                <GlassInput
                  label="Add Ultrasound Examination Type"
                  placeholder="e.g. Doppler Carotid Ultrasound"
                  value={newExamType}
                  onChange={(e) => setNewExamType(e.target.value)}
                />
              </div>
              <GlassButton
                type="button"
                size="sm"
                variant="secondary"
                leftIcon={<Plus size={14} />}
                onClick={() => {
                  const val = newExamType.trim();
                  if (!val) return;
                  setForm((p) => ({
                    ...p,
                    ultrasoundExamTypes: (p.ultrasoundExamTypes || []).includes(val)
                      ? p.ultrasoundExamTypes
                      : [...(p.ultrasoundExamTypes || []), val],
                  }));
                  setNewExamType('');
                }}
              >
                Add Exam Type
              </GlassButton>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1rem' }}>
            <GlassButton type="submit" loading={saving} leftIcon={<Save size={16} />}>
              {t('common.save')}
            </GlassButton>
          </div>
        </GlassPanel>
      </form>}
    </PageContent>
  );
}
