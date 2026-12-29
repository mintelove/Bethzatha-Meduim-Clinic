import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Sun, Moon, Languages, Database, AlertCircle, ShieldCheck } from 'lucide-react';
import BetezataLogo from '../../components/common/BetezataLogo';
import LivingHeartbeat from '../../components/common/LivingHeartbeat';
import {
  ClinicSlideshow,
  ClinicSlideshowBackground,
} from '../../components/common/MedicalImageSlider';
import { CLINIC_SLIDES } from '../../data/clinicSlides';
import { useAuth, ROLE_HOME_PATHS } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { persistLanguage } from '../../i18n';
import { authService } from '../../services/auth.service';

const REMEMBERED_USERNAME_KEY = 'bmc_remembered_username';

const InputIcon = ({ path }) => (
  <svg className="lp-input-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d={path}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const EyeIcon = ({ open }) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    style={{ display: 'block' }}
  >
    {open ? (
      <>
        <path
          d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.8" />
      </>
    ) : (
      <>
        <path
          d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M1 1l22 22" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </>
    )}
  </svg>
);

const LockIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="4" y="11" width="16" height="10" rx="2.5" stroke="currentColor" strokeWidth="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export default function LoginPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { login } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const initialRemembered = window.localStorage.getItem(REMEMBERED_USERNAME_KEY) || '';
  const [username, setUsername] = useState(initialRemembered);
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(Boolean(initialRemembered));
  const [showPassword, setShowPassword] = useState(false);
  const [forgotNotice, setForgotNotice] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [activeSlide, setActiveSlide] = useState(0);
  const [failedSlides, setFailedSlides] = useState({});
  const [healthStatus, setHealthStatus] = useState({ checked: false, connected: false });

  const handleSlideError = useCallback((slideId) => {
    setFailedSlides((prev) => (prev[slideId] ? prev : { ...prev, [slideId]: true }));
  }, []);

  useEffect(() => {
    let mounted = true;
    authService
      .getHealth()
      .then((data) => {
        if (mounted) {
          setHealthStatus({ checked: true, connected: Boolean(data?.database?.connected) });
        }
      })
      .catch(() => {
        if (mounted) {
          setHealthStatus({ checked: true, connected: false });
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const currentSlide = CLINIC_SLIDES[activeSlide] || CLINIC_SLIDES[0];
  const activeTheme = currentSlide.theme;

  const themeVars = useMemo(
    () => ({
      '--slide-primary': activeTheme.primary,
      '--slide-secondary': activeTheme.secondary,
      '--slide-fresh': activeTheme.fresh,
      '--slide-highlight': activeTheme.highlight,
      '--slide-glow': activeTheme.glow,
      '--slide-border-glow': activeTheme.borderGlow,
      '--slide-title-gradient': activeTheme.titleGradient,
      '--slide-overlay': activeTheme.overlay,
      '--slide-rim-light': activeTheme.rimLight,
      '--slide-btn-gradient': activeTheme.buttonGradient,
      '--slide-glass-bg': activeTheme.glassBg,
    }),
    [activeTheme]
  );

  const validateForm = () => {
    const errors = {};
    if (!username.trim()) {
      errors.username = t('auth.validation.usernameRequired');
    }
    if (!password) {
      errors.password = t('auth.validation.passwordRequired');
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    if (!validateForm() || submitting) {
      setShakeKey((prev) => prev + 1);
      return;
    }

    setSubmitting(true);
    try {
      const trimmedUsername = username.trim();
      const data = await login({ username: trimmedUsername, password });
      if (rememberMe) {
        window.localStorage.setItem(REMEMBERED_USERNAME_KEY, trimmedUsername);
      } else {
        window.localStorage.removeItem(REMEMBERED_USERNAME_KEY);
      }
      if (data.mustChangePassword) {
        navigate('/change-password', { replace: true });
      } else {
        navigate(ROLE_HOME_PATHS[data.user.role] || '/', { replace: true });
      }
    } catch (err) {
      const msg = err.response?.data?.message || t('auth.validation.loginFailed');
      setServerError(msg);
      setShakeKey((prev) => prev + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const isAm = i18n.language === 'am';

  return (
    <main className="lp-screen" style={themeVars}>
      {/* Floating Bilingual & Theme Controls matching Hana Top-Right Switcher */}
      <div className="lp-top-controls">
        <button
          type="button"
          className="lp-top-btn"
          onClick={() => persistLanguage(i18n.language === 'en' ? 'am' : 'en')}
        >
          <Languages size={14} />
          <span>{i18n.language === 'en' ? 'አማርኛ' : 'English'}</span>
        </button>

        <button
          type="button"
          className="lp-top-btn"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? t('common.light') : t('common.dark')}
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          <span>{theme === 'dark' ? t('common.light') : t('common.dark')}</span>
        </button>
      </div>

      {/* Crystal-clear unblurred 7-image background slideshow */}
      <ClinicSlideshowBackground
        slides={CLINIC_SLIDES}
        activeIndex={activeSlide}
        onSelectSlide={setActiveSlide}
        intervalMs={5000}
        failedSlides={failedSlides}
        onSlideError={handleSlideError}
      />

      <div className="lp-split-shell">
        {/* Left Section (~60%): Hero Branding, 4 Feature Cards, 7 Bottom Thumbnails */}
        <ClinicSlideshow
          slides={CLINIC_SLIDES}
          activeIndex={activeSlide}
          onSelectSlide={setActiveSlide}
          failedSlides={failedSlides}
          onSlideError={handleSlideError}
        />

        {/* Right Section (~40%): Floating Translucent Frosted Glass Login Panel */}
        <section className="lp-auth-pane" aria-label="Clinic staff login">
          <div
            key={shakeKey}
            className={`lp-pod ${shakeKey > 0 ? 'lp-pod--shake' : ''}`}
          >
            <form onSubmit={handleSubmit} className="lp-form" noValidate>
              {/* Official Bethzatha Medium Clinic Logo with Green-Lemon ECG Glow */}
              <div className="lp-logo-row">
                <BetezataLogo
                  variant="full"
                  surface={theme === 'light' ? 'light' : 'dark'}
                  size="hero"
                  animated={true}
                  titleText={isAm ? 'ቤተዛታ' : 'BETHZATHA'}
                  subtitleText={isAm ? 'መካከለኛ ክሊኒክ' : 'MEDIUM CLINIC'}
                  glowColor={activeTheme.glow}
                />
              </div>

              <div className="lp-welcome-block">
                <span className="lp-portal-badge">
                  <ShieldCheck size={13} />
                  <span>{isAm ? 'ደህንነቱ የተጠበቀ የሰራተኞች መግቢያ' : 'Secure Clinical Portal'}</span>
                </span>
                <h1 className="lp-title">{t('auth.welcomeTitle')}</h1>
                <p className="lp-subtitle">
                  {isAm ? t('auth.welcomeSubtitle') : 'Sign in to access Bethzatha Medium Clinic'}
                </p>
              </div>

              {/* Username */}
              <div className="lp-field">
                <label className="lp-label" htmlFor="login-username-input">
                  {t('auth.username')}
                </label>
                <div
                  className={`lp-input-wrap ${fieldErrors.username ? 'lp-input-wrap--error' : ''}`}
                >
                  <InputIcon path="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-4.42 0-8 2.24-8 5v1h16v-1c0-2.76-3.58-5-8-5Z" />
                  <input
                    id="login-username-input"
                    type="text"
                    placeholder={t('auth.usernamePlaceholder')}
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (fieldErrors.username) {
                        setFieldErrors((prev) => ({ ...prev, username: '' }));
                      }
                    }}
                    autoComplete="username"
                  />
                </div>
                {fieldErrors.username && (
                  <p className="lp-field-error">
                    <AlertCircle size={13} aria-hidden="true" />
                    <span>{fieldErrors.username}</span>
                  </p>
                )}
              </div>

              {/* Password */}
              <div className="lp-field">
                <label className="lp-label" htmlFor="login-password-input">
                  {t('auth.password')}
                </label>
                <div
                  className={`lp-input-wrap ${fieldErrors.password ? 'lp-input-wrap--error' : ''}`}
                >
                  <InputIcon path="M7 11V8a5 5 0 0110 0v3M6 11h12a1 1 0 011 1v7a1 1 0 01-1 1H6a1 1 0 01-1-1v-7a1 1 0 011-1z" />
                  <input
                    id="login-password-input"
                    type={showPassword ? 'text' : 'password'}
                    placeholder={t('auth.passwordPlaceholder')}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: '' }));
                      }
                    }}
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="lp-eye-btn"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword ? t('auth.hidePassword') : t('auth.showPassword')
                    }
                    title={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                  >
                    <EyeIcon open={showPassword} />
                  </button>
                </div>
                {fieldErrors.password && (
                  <p className="lp-field-error">
                    <AlertCircle size={13} aria-hidden="true" />
                    <span>{fieldErrors.password}</span>
                  </p>
                )}
              </div>

              {/* Remember Me + Forgot Password Notice */}
              <div className="lp-options">
                <label className="lp-check-label">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  <span>{isAm ? 'ስሜን አስታውስ' : 'Remember Me'}</span>
                </label>
                <button
                  type="button"
                  className="lp-forgot-btn"
                  onClick={() => setForgotNotice((prev) => !prev)}
                >
                  {isAm ? 'የይለፍ ቃል ረሱ?' : 'Forgot Password?'}
                </button>
              </div>

              {forgotNotice && (
                <p className="lp-info-note">
                  {isAm
                    ? 'የይለፍ ቃልዎን ዳግም ለማስጀመር እባክዎ የሥርዓት አስተዳዳሪውን ያነጋግሩ።'
                    : 'Please contact your clinic system administrator to reset your password.'}
                </p>
              )}

              {/* Server Error Banner */}
              {serverError && (
                <p className="lp-error" role="alert">
                  <AlertCircle size={15} aria-hidden="true" />
                  <span>{serverError}</span>
                </p>
              )}

              {/* Professional Medical Submit Button */}
              <button className="lp-submit" type="submit" disabled={submitting}>
                {submitting ? (
                  <span className="lp-loading">
                    <span className="lp-spinner" />
                    {t('auth.signingIn')}
                  </span>
                ) : (
                  <span className="lp-submit-inner">
                    <span className="lp-submit-sweep" aria-hidden="true" />
                    <LockIcon />
                    <span>
                      {isAm ? t('auth.signIn') : 'Sign In to Bethzatha Clinic'}
                    </span>
                    <span className="lp-submit-arrows" aria-hidden="true">
                      &#187;
                    </span>
                  </span>
                )}
              </button>

              {/* Bottom Living Neon Medical Heartbeat & Clinic Status Footer */}
              <div className="lp-panel-footer">
                <LivingHeartbeat />
                <div className="lp-footer-meta">
                  {healthStatus.checked && (
                    <div
                      className={`lp-health-pill ${
                        healthStatus.connected
                          ? 'lp-health-pill--ok'
                          : 'lp-health-pill--warn'
                      }`}
                    >
                      <Database size={12} />
                      <span>
                        {t('common.liveConnection')}:{' '}
                        {healthStatus.connected
                          ? t('common.connected')
                          : t('common.disconnected')}
                      </span>
                    </div>
                  )}
                  <span className="lp-copyright">
                    © {new Date().getFullYear()} Bethzatha Medium Clinic ·{' '}
                    <Link
                      to="/about"
                      style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: '2px' }}
                    >
                      {t('nav.aboutUs', { defaultValue: 'About Us' })}
                    </Link>
                  </span>
                </div>
              </div>
            </form>
          </div>
        </section>
      </div>
    </main>
  );
}
