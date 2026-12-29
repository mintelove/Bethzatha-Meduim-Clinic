import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  KeyRound,
  ShieldCheck,
  LogOut,
  Eye,
  EyeOff,
  CheckCircle2,
  Circle,
  Sun,
  Moon,
  Languages,
} from 'lucide-react';
import {
  GlassPanel,
  GlassInput,
  GlassButton,
  GlassNotification,
} from '../../components/glass';
import { useAuth, ROLE_HOME_PATHS } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { persistLanguage } from '../../i18n';
import { AboutStudioFooterLink } from '../../components/common/AboutStudioFooterLink';

const evaluateStrength = (pwd, currentPwd) => {
  const checks = {
    min8: pwd.length >= 8,
    letter: /[A-Za-z]/.test(pwd),
    number: /[0-9]/.test(pwd),
    specialOrMixed: /(?=.*[a-z])(?=.*[A-Z])|[^A-Za-z0-9]/.test(pwd),
    different: Boolean(pwd) && pwd !== currentPwd,
  };

  const score = [
    checks.min8,
    checks.letter,
    checks.number,
    checks.specialOrMixed,
    pwd.length >= 12,
  ].filter(Boolean).length;

  let level = 'weak';
  let color = 'var(--status-danger)';
  if (score >= 5) {
    level = 'strong';
    color = 'var(--status-success)';
  } else if (score >= 4) {
    level = 'good';
    color = 'var(--accent-primary)';
  } else if (score >= 3) {
    level = 'fair';
    color = 'var(--status-warning)';
  }

  return { checks, score, level, color };
};

export default function ForceChangePasswordPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user, changePassword, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const strength = useMemo(
    () => evaluateStrength(newPassword, currentPassword),
    [newPassword, currentPassword]
  );

  const validate = () => {
    const nextErrors = {};
    if (!currentPassword) {
      nextErrors.currentPassword = t('auth.validation.currentPasswordRequired');
    }
    if (!newPassword) {
      nextErrors.newPassword = t('auth.validation.newPasswordRequired');
    } else if (newPassword.length < 8) {
      nextErrors.newPassword = t('auth.validation.passwordMinLength');
    } else if (!/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      nextErrors.newPassword = t('auth.validation.passwordComplexity');
    } else if (newPassword === currentPassword) {
      nextErrors.newPassword = t('auth.validation.passwordSameAsCurrent');
    }
    if (confirmPassword !== newPassword) {
      nextErrors.confirmPassword = t('auth.validation.passwordMismatch');
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    if (!validate()) return;

    setSubmitting(true);
    try {
      const data = await changePassword({ currentPassword, newPassword });
      navigate(ROLE_HOME_PATHS[data.user.role] || '/', { replace: true });
    } catch (err) {
      setServerError(err.response?.data?.message || t('auth.validation.loginFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const toggleBtn = (shown, onToggle, labelShow, labelHide) => (
    <button
      type="button"
      className="glass-field__action-right"
      onClick={onToggle}
      aria-label={shown ? labelHide : labelShow}
    >
      {shown ? <EyeOff size={17} /> : <Eye size={17} />}
    </button>
  );

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '0.9rem',
      }}
    >
      <GlassPanel elevated style={{ width: '100%', maxWidth: '500px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '1rem',
            gap: '0.5rem',
          }}
        >
          <GlassButton
            variant="secondary"
            size="sm"
            leftIcon={<Languages size={15} />}
            onClick={() => persistLanguage(i18n.language === 'en' ? 'am' : 'en')}
          >
            {i18n.language === 'en' ? 'አማርኛ' : 'English'}
          </GlassButton>
          <GlassButton
            variant="secondary"
            size="sm"
            leftIcon={theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            onClick={toggleTheme}
          >
            {theme === 'dark' ? t('common.light') : t('common.dark')}
          </GlassButton>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem' }}>
          <ShieldCheck size={28} style={{ color: 'var(--accent-primary)' }} />
          <div>
            <h1 style={{ fontSize: '1.2rem', fontWeight: 800 }}>
              {t('auth.forceChangeTitle')}
            </h1>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              {user?.username} — {t(`roles.${user?.role}`)}
            </p>
          </div>
        </div>

        <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginBottom: '0.68rem' }}>
          {t('auth.forceChangeSubtitle')}
        </p>

        {serverError && (
          <div style={{ marginBottom: '0.65rem' }}>
            <GlassNotification
              type="danger"
              message={serverError}
              onDismiss={() => setServerError('')}
            />
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          noValidate
          style={{ display: 'flex', flexDirection: 'column', gap: '0.68rem' }}
        >
          <GlassInput
            label={t('auth.currentPassword')}
            type={showCurrent ? 'text' : 'password'}
            value={currentPassword}
            onChange={(e) => {
              setCurrentPassword(e.target.value);
              if (errors.currentPassword) setErrors((p) => ({ ...p, currentPassword: '' }));
            }}
            error={errors.currentPassword}
            leftIcon={<KeyRound size={16} />}
            rightAction={toggleBtn(
              showCurrent,
              () => setShowCurrent((p) => !p),
              t('auth.showPassword'),
              t('auth.hidePassword')
            )}
          />

          <GlassInput
            label={t('auth.newPassword')}
            type={showNew ? 'text' : 'password'}
            value={newPassword}
            onChange={(e) => {
              setNewPassword(e.target.value);
              if (errors.newPassword) setErrors((p) => ({ ...p, newPassword: '' }));
            }}
            error={errors.newPassword}
            leftIcon={<KeyRound size={16} />}
            rightAction={toggleBtn(
              showNew,
              () => setShowNew((p) => !p),
              t('auth.showPassword'),
              t('auth.hidePassword')
            )}
          />

          {newPassword && (
            <div
              className="glass-surface"
              style={{
                padding: '0.8rem 0.95rem',
                borderRadius: 'var(--radius-md)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontWeight: 700 }}>
                <span>{t('auth.strengthLabel')}</span>
                <span style={{ color: strength.color }}>
                  {t(`auth.strength.${strength.level}`)}
                </span>
              </div>
              <div
                style={{
                  height: '6px',
                  borderRadius: '999px',
                  background: 'var(--input-bg)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${(strength.score / 5) * 100}%`,
                    background: strength.color,
                    transition: 'width 220ms ease, background 220ms ease',
                  }}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(130px, 100%), 1fr))', gap: '0.35rem', fontSize: '0.76rem' }}>
                {['min8', 'letter', 'number', 'different', 'specialOrMixed'].map((ruleKey) => {
                  const ok = strength.checks[ruleKey];
                  return (
                    <div
                      key={ruleKey}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        color: ok ? 'var(--status-success)' : 'var(--text-muted)',
                      }}
                    >
                      {ok ? <CheckCircle2 size={13} /> : <Circle size={13} />}
                      <span>{t(`auth.rules.${ruleKey}`)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <GlassInput
            label={t('auth.confirmPassword')}
            type={showConfirm ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              if (errors.confirmPassword) setErrors((p) => ({ ...p, confirmPassword: '' }));
            }}
            error={errors.confirmPassword}
            leftIcon={<KeyRound size={16} />}
            rightAction={toggleBtn(
              showConfirm,
              () => setShowConfirm((p) => !p),
              t('auth.showPassword'),
              t('auth.hidePassword')
            )}
          />

          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.35rem' }}>
            <GlassButton
              variant="secondary"
              leftIcon={<LogOut size={16} />}
              onClick={async () => {
                await logout();
                navigate('/login', { replace: true });
              }}
            >
              {t('common.logout')}
            </GlassButton>
            <GlassButton type="submit" fullWidth loading={submitting}>
              {submitting ? t('auth.updatingPassword') : t('auth.updatePassword')}
            </GlassButton>
          </div>
        </form>
        <AboutStudioFooterLink variant="auth-card" />
      </GlassPanel>
    </main>
  );
}
