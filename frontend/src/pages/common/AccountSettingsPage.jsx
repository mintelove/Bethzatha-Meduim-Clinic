import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  KeyRound,
  UserCog,
  ShieldCheck,
  Save,
  Eye,
  EyeOff,
} from 'lucide-react';
import DashboardLayout from '../../layouts/DashboardLayout';
import {
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassNotification,
} from '../../components/glass';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import { useAuth, ROLE_HOME_PATHS } from '../../context/AuthContext';
import { authService } from '../../services/auth.service';

export default function AccountSettingsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, setUser, changePassword } = useAuth();

  const homePath = ROLE_HOME_PATHS[user?.role] || '/';

  // Change Username state
  const [newUsername, setNewUsername] = useState(user?.username || '');
  const [usernamePassword, setUsernamePassword] = useState('');
  const [savingUsername, setSavingUsername] = useState(false);
  const [usernameFeedback, setUsernameFeedback] = useState(null);

  // Change Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState(null);

  const handleUsernameSubmit = async (e) => {
    e.preventDefault();
    setUsernameFeedback(null);
    const trimmed = newUsername.trim();
    if (!trimmed || trimmed.length < 2) {
      setUsernameFeedback({ type: 'danger', message: 'Username must be at least 2 characters.' });
      return;
    }
    if (!usernamePassword) {
      setUsernameFeedback({ type: 'danger', message: 'Enter your current password to confirm username change.' });
      return;
    }
    setSavingUsername(true);
    try {
      const data = await authService.changeUsername({
        currentPassword: usernamePassword,
        newUsername: trimmed,
      });
      if (data?.user && setUser) {
        setUser(data.user);
      }
      setUsernamePassword('');
      setUsernameFeedback({
        type: 'success',
        message: `Username updated to "${data?.user?.username || trimmed}". Your account ID and historical records remain unchanged.`,
      });
    } catch (err) {
      setUsernameFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to change username.',
      });
    } finally {
      setSavingUsername(false);
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPasswordFeedback(null);
    if (!currentPassword) {
      setPasswordFeedback({ type: 'danger', message: 'Current password is required.' });
      return;
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setPasswordFeedback({
        type: 'danger',
        message: 'New password must be at least 8 characters and include at least one letter and one number.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({ type: 'danger', message: 'New password and confirmation do not match.' });
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordFeedback({ type: 'danger', message: 'New password must be different from your current password.' });
      return;
    }
    setSavingPassword(true);
    try {
      await changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordFeedback({
        type: 'success',
        message: 'Your password has been updated securely and your session has been refreshed.',
      });
    } catch (err) {
      setPasswordFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to change password.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const navItems = [
    { group: 'Navigation', to: homePath, label: 'Back to Dashboard', icon: ArrowLeft, end: true },
    { group: 'Account', to: '/account', label: t('nav.accountSettings', { defaultValue: 'Account Settings' }), icon: UserCog, end: true },
  ];

  return (
    <DashboardLayout
      title="Account Settings"
      subtitle="Manage your personal sign-in credentials"
      departmentLabel={t(`roles.${user?.role}`, { defaultValue: user?.role })}
      navItems={navItems}
    >
      <PageContent>
        <PageHeader
          breadcrumb={[t(`roles.${user?.role}`, { defaultValue: user?.role }), t('nav.accountSettings', { defaultValue: 'Account Settings' })]}
          title="My Account Settings"
          description="Update your own username or password securely. Your permanent User ID, role permissions, and historical audit links are preserved."
          actions={
            <GlassButton size="sm" variant="secondary" leftIcon={<ArrowLeft size={14} />} onClick={() => navigate(homePath)}>
              Back to Workspace
            </GlassButton>
          }
        />

        <GlassPanel>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', fontSize: '0.86rem' }}>
            <span className="glass-sidebar__badge">
              <ShieldCheck size={13} /> Role: {t(`roles.${user?.role}`, { defaultValue: user?.role })}
            </span>
            <span className="glass-sidebar__badge">Display Name: {user?.displayName || user?.username}</span>
            <span className="glass-sidebar__badge">
              Current Username: <strong>{user?.username}</strong>
            </span>
            <span className="glass-sidebar__badge">
              Account ID: <code>{user?._id || '—'}</code>
            </span>
          </div>
        </GlassPanel>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: '1rem' }}>
          {/* Change Username */}
          <GlassPanel>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <UserCog size={18} style={{ color: 'var(--accent-primary)' }} />
              <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>Change Username</h3>
            </div>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '0.9rem' }}>
              Must be unique across all clinic accounts. Requires your current password for verification.
            </p>

            {usernameFeedback && (
              <div style={{ marginBottom: '0.85rem' }}>
                <GlassNotification
                  type={usernameFeedback.type}
                  message={usernameFeedback.message}
                  onDismiss={() => setUsernameFeedback(null)}
                />
              </div>
            )}

            <form onSubmit={handleUsernameSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
              <GlassInput
                label="New Username"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="Enter desired username"
                autoComplete="username"
                required
              />
              <GlassInput
                type={showPasswords ? 'text' : 'password'}
                label="Current Password (Verification)"
                value={usernamePassword}
                onChange={(e) => setUsernamePassword(e.target.value)}
                placeholder="Enter current password"
                autoComplete="current-password"
                required
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <GlassButton type="submit" loading={savingUsername} leftIcon={<Save size={15} />}>
                  Update Username
                </GlassButton>
              </div>
            </form>
          </GlassPanel>

          {/* Change Password */}
          <GlassPanel>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <KeyRound size={18} style={{ color: 'var(--accent-primary)' }} />
                <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>Change Password</h3>
              </div>
              <GlassButton
                type="button"
                size="sm"
                variant="ghost"
                leftIcon={showPasswords ? <EyeOff size={14} /> : <Eye size={14} />}
                onClick={() => setShowPasswords((p) => !p)}
              >
                {showPasswords ? 'Hide' : 'Show'}
              </GlassButton>
            </div>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '0.9rem' }}>
              Minimum 8 characters with at least one letter and one number. Stored with Argon2id hashing.
            </p>

            {passwordFeedback && (
              <div style={{ marginBottom: '0.85rem' }}>
                <GlassNotification
                  type={passwordFeedback.type}
                  message={passwordFeedback.message}
                  onDismiss={() => setPasswordFeedback(null)}
                />
              </div>
            )}

            <form onSubmit={handlePasswordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
              <GlassInput
                type={showPasswords ? 'text' : 'password'}
                label="Current Password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
              <GlassInput
                type={showPasswords ? 'text' : 'password'}
                label="New Password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
              <GlassInput
                type={showPasswords ? 'text' : 'password'}
                label="Confirm New Password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <GlassButton type="submit" loading={savingPassword} leftIcon={<KeyRound size={15} />}>
                  Update Password
                </GlassButton>
              </div>
            </form>
          </GlassPanel>
        </div>
      </PageContent>
    </DashboardLayout>
  );
}
