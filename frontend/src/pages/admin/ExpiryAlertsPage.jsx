import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Pill, Settings } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import ExpiryAlertsSection from '../../components/admin/ExpiryAlertsSection';
import ExpirySettingsPanel from '../../components/admin/ExpirySettingsPanel';
import { GlassButton } from '../../components/glass';
import { useAuth } from '../../context/AuthContext';
import { useState } from 'react';

export default function ExpiryAlertsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [refreshTick, setRefreshTick] = useState(0);

  const roleLabel = t(user?.role === 'DEVELOPER' ? 'roles.DEVELOPER' : 'roles.SYSTEM_ADMIN', {
    defaultValue: user?.role === 'DEVELOPER' ? 'System Developer' : 'System Administrator',
  });

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[roleLabel, 'Drug Expiry Notifications']}
        title="Drug Expiry Notification Center"
        description="Monitor every medicine batch individually using Africa/Addis_Ababa timezone. Alerts appear strictly for Admin when batches reach your configured threshold."
        actions={
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<Pill size={14} />}
              onClick={() => navigate('/admin/store/catalog')}
            >
              Manage Stock Batches
            </GlassButton>
            <GlassButton
              size="sm"
              variant="ghost"
              leftIcon={<Settings size={14} />}
              onClick={() => navigate('/admin/settings?tab=expiry')}
            >
              Clinic Settings
            </GlassButton>
          </div>
        }
      />

      <ExpiryAlertsSection
        key={refreshTick}
        initialShowSafe={false}
        showConfigButton={false}
      />

      <ExpirySettingsPanel onSaved={() => setRefreshTick((n) => n + 1)} />
    </PageContent>
  );
}
