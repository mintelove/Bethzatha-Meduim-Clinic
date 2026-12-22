import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DatabaseBackup, Settings } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import ResetDataPanel from '../../components/admin/ResetDataPanel';
import { GlassButton } from '../../components/glass';
import { useAuth } from '../../context/AuthContext';

/**
 * Dedicated Admin page wrapping the single shared ResetDataPanel implementation.
 * Zero duplicated reset logic — reuses existing password verification,
 * automatic MongoDB EJSON safety backup, and server-side RBAC.
 */
export default function ResetDataPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const roleLabel = t(user?.role === 'DEVELOPER' ? 'roles.DEVELOPER' : 'roles.SYSTEM_ADMIN', {
    defaultValue: user?.role === 'DEVELOPER' ? 'System Developer' : 'System Administrator',
  });

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[roleLabel, t('nav.resetData', { defaultValue: 'Reset & Data Management' })]}
        title="Reset & Data Management"
        description="Safely reset selected clinic operational datasets with mandatory double Admin password verification and automatic MongoDB EJSON safety backup."
        actions={
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<DatabaseBackup size={14} />}
              onClick={() => navigate('/admin/backups')}
            >
              Backup & Restore
            </GlassButton>
            <GlassButton
              size="sm"
              variant="ghost"
              leftIcon={<Settings size={14} />}
              onClick={() => navigate('/admin/settings')}
            >
              Clinic Settings
            </GlassButton>
          </div>
        }
      />

      <ResetDataPanel />
    </PageContent>
  );
}
