import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Award,
  Code2,
  Eye,
  HeartHandshake,
  Info,
  Languages,
  Lock,
  Mail,
  Moon,
  Phone,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  TrendingUp,
  UserCog,
} from 'lucide-react';
import DashboardLayout from '../../layouts/DashboardLayout';
import { BetezataLogo } from '../../components/common/BetezataLogo';
import { LivingHeartbeat } from '../../components/common/LivingHeartbeat';
import { GlassButton } from '../../components/glass';
import { useAuth, ROLE_HOME_PATHS } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { persistLanguage } from '../../i18n';
import heroClinicImg from '../../assets/images/slider/slide-6-ultrasound-radiology.jpg';
import '../../styles/about-us.css';

const CORE_VALUES = [
  {
    key: 'patient-centered',
    title: 'Patient-centered care',
    description: 'Every clinical decision places the dignity, comfort, and wellbeing of our patients and families first.',
    icon: HeartHandshake,
    accent: 'emerald',
  },
  {
    key: 'professionalism',
    title: 'Professionalism and integrity',
    description: 'Guided by medical ethics, transparent communication, and accountable clinical excellence.',
    icon: Award,
    accent: 'blue',
  },
  {
    key: 'compassion',
    title: 'Compassion and respect',
    description: 'Delivering empathetic, respectful healthcare to every individual who trusts our clinic.',
    icon: Sparkles,
    accent: 'orange',
  },
  {
    key: 'quality',
    title: 'Quality and safety',
    description: 'Combining qualified expertise with modern diagnostics and strict patient-safety standards.',
    icon: ShieldCheck,
    accent: 'cyan',
  },
  {
    key: 'confidentiality',
    title: 'Confidentiality',
    description: 'Safeguarding every patient record and personal health detail with strict privacy controls.',
    icon: Lock,
    accent: 'violet',
  },
  {
    key: 'improvement',
    title: 'Continuous improvement',
    description: 'Continuously advancing our skills, clinical workflows, and technology to serve our community better.',
    icon: TrendingUp,
    accent: 'teal',
  },
];

const MAM_STUDIO_LOGO_URL = '/assets/logo/mam-app-studio-logo.jpg';

export default function AboutUsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const homePath = ROLE_HOME_PATHS[user?.role] || '/login';

  const content = (
    <div className="bmc-about-page" data-testid="about-us-page">
      {/* Hero Section */}
      <section className="bmc-about-hero" aria-labelledby="about-clinic-heading">
        <img
          src={heroClinicImg}
          alt=""
          aria-hidden="true"
          className="bmc-about-hero__bg-photo"
        />
        <span className="bmc-about-hero__orb bmc-about-hero__orb--cyan" aria-hidden="true" />
        <span className="bmc-about-hero__orb bmc-about-hero__orb--green" aria-hidden="true" />

        <div className="bmc-about-hero__inner">
          <div className="bmc-about-hero__copy">
            <span className="bmc-about-hero__badge">
              <Info size={13} aria-hidden="true" />
              <span>About Bethzatha Medium Clinic</span>
            </span>

            <div className="bmc-about-hero__logo-wrap">
              <BetezataLogo
                variant="full"
                surface={theme === 'light' ? 'light' : 'dark'}
                size="lg"
                animated
                titleText="BETHZATHA"
                subtitleText="MEDIUM CLINIC"
              />
            </div>

            <h1 id="about-clinic-heading" className="bmc-about-hero__title">
              Compassionate, Reliable Healthcare for Every Family
            </h1>

            <p className="bmc-about-hero__lead">
              Bethzatha Medium Clinic is committed to delivering compassionate, reliable, and high-quality healthcare services to individuals and families. Our clinic combines professional medical expertise, modern healthcare technology, and patient-centered care to promote wellness, improve health outcomes, and build lasting trust with our community.
            </p>

            <div className="bmc-about-hero__motto-pill">
              <Sparkles size={15} aria-hidden="true" />
              <span>&ldquo;Your Health, Our Priority.&rdquo;</span>
            </div>
          </div>

          <div className="bmc-about-hero__visual">
            <div className="bmc-about-hero__photo-frame">
              <img
                src={heroClinicImg}
                alt="Bethzatha Medium Clinic modern diagnostic suite"
                loading="lazy"
              />
            </div>
            <LivingHeartbeat size="compact" />
          </div>
        </div>
      </section>

      {/* Our Mission & Our Vision */}
      <section className="bmc-about-mv-grid" aria-label="Mission and Vision">
        <article className="bmc-about-card bmc-about-card--cyan">
          <div className="bmc-about-card__icon" aria-hidden="true">
            <Target size={22} />
          </div>
          <span className="bmc-about-card__eyebrow">Purpose</span>
          <h2 className="bmc-about-card__title">Our Mission</h2>
          <p className="bmc-about-card__text">
            To provide accessible, compassionate, and high-quality medical services through professional healthcare practices, modern technology, and a dedicated medical team.
          </p>
        </article>

        <article className="bmc-about-card bmc-about-card--emerald">
          <div className="bmc-about-card__icon" aria-hidden="true">
            <Eye size={22} />
          </div>
          <span className="bmc-about-card__eyebrow">Direction</span>
          <h2 className="bmc-about-card__title">Our Vision</h2>
          <p className="bmc-about-card__text">
            To become a trusted and leading healthcare provider recognized for excellence in medical services, patient satisfaction, and community health.
          </p>
        </article>
      </section>

      {/* Our Core Values */}
      <section className="bmc-about-section" aria-labelledby="core-values-heading">
        <div className="bmc-about-section__head">
          <h2 id="core-values-heading" className="bmc-about-section__title">
            Our Core Values
          </h2>
          <p className="bmc-about-section__sub">
            The principles that guide every consultation, diagnostic service, and patient interaction.
          </p>
        </div>

        <div className="bmc-about-values-grid">
          {CORE_VALUES.map((val) => {
            const Icon = val.icon;
            return (
              <article
                key={val.key}
                className={`bmc-about-card bmc-about-value-card bmc-about-card--${val.accent}`}
              >
                <div className="bmc-about-value-card__top">
                  <div className="bmc-about-value-card__icon" aria-hidden="true">
                    <Icon size={19} />
                  </div>
                  <h3 className="bmc-about-value-card__title">{val.title}</h3>
                </div>
                <p className="bmc-about-value-card__desc">{val.description}</p>
              </article>
            );
          })}
        </div>
      </section>

      {/* Motto Spotlight */}
      <section className="bmc-about-motto" aria-label="Our Motto">
        <span className="bmc-about-motto__label">Our Motto</span>
        <p className="bmc-about-motto__quote">&ldquo;Your Health, Our Priority.&rdquo;</p>
      </section>

      {/* Developer Credit — MaM App Studio */}
      <section className="bmc-about-studio" aria-labelledby="studio-credit-heading">
        <div className="bmc-about-studio__logo-box">
          <img src={MAM_STUDIO_LOGO_URL} alt="MaM App Studio" />
        </div>
        <div className="bmc-about-studio__body">
          <span className="bmc-about-studio__badge">
            <Code2 size={12} aria-hidden="true" />
            <span>Developed By</span>
          </span>
          <h2 id="studio-credit-heading" className="bmc-about-studio__title">
            MaM App Studio
          </h2>
          <p className="bmc-about-studio__desc">
            MaM App Studio is a software development studio focused on building modern, reliable, and user-friendly digital solutions for healthcare clinics, businesses, and organizations.
          </p>
          <div className="bmc-about-studio__links">
            <a href="mailto:mintesnotmilkias0@gmail.com" className="bmc-about-studio__link">
              <Mail size={14} aria-hidden="true" />
              <span>mintesnotmilkias0@gmail.com</span>
            </a>
            <a href="tel:+251916733489" className="bmc-about-studio__link">
              <Phone size={14} aria-hidden="true" />
              <span>+251 916 733 489</span>
            </a>
          </div>
        </div>
      </section>

      <footer className="bmc-about-footer">
        © {new Date().getFullYear()} Bethzatha Medium Clinic · Powered by MaM App Studio. All rights reserved.
      </footer>
    </div>
  );

  // Authenticated view: render inside standard role-aware DashboardLayout
  if (isAuthenticated && user) {
    const navItems = [
      { group: 'Navigation', to: homePath, label: 'Back to Dashboard', icon: ArrowLeft, end: true },
      { group: 'Account', to: '/account', label: t('nav.accountSettings', { defaultValue: 'Account Settings' }), icon: UserCog, end: true },
      { group: 'Clinic Information', to: '/about', label: t('nav.aboutUs', { defaultValue: 'About Us' }), icon: Info, end: true },
    ];

    return (
      <DashboardLayout
        title={t('nav.aboutUs', { defaultValue: 'About Us' })}
        subtitle="Bethzatha Medium Clinic"
        departmentLabel={t(`roles.${user.role}`, { defaultValue: user.role })}
        navItems={navItems}
      >
        {content}
      </DashboardLayout>
    );
  }

  // Public direct URL view (/about when signed out or opened from Login footer)
  return (
    <div className="bmc-about-public-shell">
      <header className="bmc-about-public-nav">
        <BetezataLogo
          variant="compact"
          surface={theme === 'light' ? 'light' : 'dark'}
          size="navbar"
          animated
          titleText="BETHZATHA"
        />
        <div className="bmc-about-public-nav__actions">
          <GlassButton
            size="sm"
            variant="ghost"
            leftIcon={<Languages size={14} />}
            onClick={() => persistLanguage(i18n.language === 'en' ? 'am' : 'en')}
          >
            {i18n.language === 'en' ? 'አማርኛ' : 'English'}
          </GlassButton>
          <GlassButton
            size="sm"
            variant="ghost"
            leftIcon={theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            onClick={toggleTheme}
          >
            {theme === 'dark' ? t('common.light') : t('common.dark')}
          </GlassButton>
          <GlassButton
            size="sm"
            variant="primary"
            leftIcon={<ArrowLeft size={14} />}
            onClick={() => navigate('/login')}
          >
            Back to Sign In
          </GlassButton>
        </div>
      </header>
      <main style={{ flex: 1 }}>{content}</main>
    </div>
  );
}
