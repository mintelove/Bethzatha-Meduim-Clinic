import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Award,
  Code2,
  Compass,
  Cpu,
  HeartHandshake,
  Info,
  Layers,
  Lightbulb,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  UserCheck,
  UserCog,
  Zap,
} from 'lucide-react';
import DashboardLayout from '../../layouts/DashboardLayout';
import { useAuth, ROLE_HOME_PATHS } from '../../context/AuthContext';
import '../../styles/about-us.css';

const COMPANY_EMAIL = 'mamappstudio00@gmail.com';
const COMPANY_PHONE = '0916733489';
const MAM_LOGO_SRC = '/assets/logo/mam-app-studio-logo.jpg';

const CORE_VALUES = [
  {
    title: 'Innovation',
    description: 'Turning bold ideas into intelligent, future-ready digital solutions.',
    icon: Lightbulb,
  },
  {
    title: 'Excellence',
    description: 'Crafting high-quality, resilient software down to every interaction.',
    icon: Award,
  },
  {
    title: 'Integrity',
    description: 'Building trust through honest work, security, and dependability.',
    icon: ShieldCheck,
  },
  {
    title: 'Creativity',
    description: 'Blending thoughtful design with strategic engineering to stand apart.',
    icon: Sparkles,
  },
  {
    title: 'Customer Satisfaction',
    description: 'Putting real user needs and measurable impact at the center of every build.',
    icon: HeartHandshake,
  },
  {
    title: 'Continuous Improvement',
    description: 'Evolving constantly with modern technology and sharper engineering.',
    icon: RefreshCw,
  },
];

const FOCUS_PILLARS = [
  { label: 'Business Management Systems', icon: Layers },
  { label: 'Mobile Applications', icon: Zap },
  { label: 'Custom Software', icon: Code2 },
  { label: 'Digital Platforms', icon: Cpu },
];

const CIRCUIT_PARTICLES = [
  { top: '12%', left: '8%', size: 4, delay: '0s', duration: '6.5s' },
  { top: '24%', right: '10%', size: 5, delay: '1.1s', duration: '7.4s' },
  { top: '42%', left: '5%', size: 3, delay: '0.6s', duration: '5.8s' },
  { top: '58%', right: '7%', size: 4, delay: '1.8s', duration: '8.1s' },
  { top: '76%', left: '12%', size: 5, delay: '0.9s', duration: '7.2s' },
  { top: '86%', right: '15%', size: 3, delay: '2.2s', duration: '6.2s' },
  { top: '18%', left: '48%', size: 3, delay: '1.4s', duration: '7.8s' },
  { top: '68%', left: '54%', size: 4, delay: '0.3s', duration: '6.9s' },
];

function MaMAppStudioLogo({ size = 'xl', glow = true, alt = 'MaM App Studio official logo', testId }) {
  const isXs = size === 'xs';
  return (
    <div
      data-testid={testId ? `${testId}-frame` : 'mam-circular-logo-frame'}
      className={`mam-logo-stage ${isXs ? 'mam-logo-stage--xs' : 'mam-logo-stage--xl'}`}
    >
      {glow && (
        <span
          aria-hidden="true"
          className={`mam-logo-ambient ${isXs ? 'mam-logo-ambient--xs' : ''}`}
        />
      )}
      <div className={`mam-logo-inner ${glow ? 'mam-logo-circle-ring' : ''}`}>
        <img
          src={MAM_LOGO_SRC}
          alt={alt}
          data-testid={testId}
          draggable={false}
          className="mam-logo-img"
        />
      </div>
    </div>
  );
}

export default function AboutUsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();

  const standalone = !(isAuthenticated && user);
  const homePath = ROLE_HOME_PATHS[user?.role] || '/login';
  const currentYear = new Date().getFullYear();

  const content = (
    <div
      data-testid="about-us-page"
      className={`mam-about-root ${standalone ? 'mam-about-root--standalone' : 'mam-about-root--embedded'}`}
    >
      {/* Subtle Digital Circuit & Ambient Green Lighting Background */}
      <div className="mam-circuit-bg" aria-hidden="true">
        <div className="mam-ambient-orb mam-ambient-orb-top" />
        <div className="mam-ambient-orb mam-ambient-orb-mid" />
        <div className="mam-ambient-orb mam-ambient-orb-bottom" />

        <svg
          className="mam-circuit-svg"
          xmlns="http://www.w3.org/2000/svg"
          preserveAspectRatio="none"
          viewBox="0 0 1200 1000"
        >
          <defs>
            <linearGradient id="mamCircuitLine" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#00ff55" stopOpacity="0" />
              <stop offset="50%" stopColor="#22ff66" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#00ff55" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d="M0 160 H260 L300 200 H520" stroke="url(#mamCircuitLine)" strokeWidth="1.2" fill="none" />
          <path d="M1200 220 H940 L900 180 H680" stroke="url(#mamCircuitLine)" strokeWidth="1.2" fill="none" />
          <path d="M0 520 H180 L220 480 H420" stroke="url(#mamCircuitLine)" strokeWidth="1" fill="none" />
          <path d="M1200 620 H980 L940 660 H740" stroke="url(#mamCircuitLine)" strokeWidth="1" fill="none" />
          <path d="M100 840 H380 L420 800 H640" stroke="url(#mamCircuitLine)" strokeWidth="1" fill="none" />
          <circle cx="520" cy="200" r="3.5" fill="#22ff66" />
          <circle cx="680" cy="180" r="3.5" fill="#22ff66" />
          <circle cx="420" cy="480" r="3" fill="#22ff66" />
          <circle cx="740" cy="660" r="3" fill="#22ff66" />
          <circle cx="640" cy="800" r="3" fill="#22ff66" />
        </svg>

        {CIRCUIT_PARTICLES.map((p, idx) => (
          <span
            key={idx}
            className="mam-particle"
            style={{
              top: p.top,
              left: p.left,
              right: p.right,
              width: `${p.size}px`,
              height: `${p.size}px`,
              animationDelay: p.delay,
              animationDuration: p.duration,
            }}
          />
        ))}
      </div>

      {/* Page Content Container */}
      <div className={`mam-content ${standalone ? 'mam-content--standalone' : ''}`}>
        {/* 1. HERO SECTION */}
        <section className="mam-hero">
          <div className="mam-hero__logo-wrap">
            <MaMAppStudioLogo size="xl" glow testId="mam-official-logo" />
          </div>

          <div className="mam-hero__copy">
            <div className="mam-eyebrow-pill">
              <Code2 size={14} aria-hidden="true" />
              <span>Software &amp; Digital Innovation</span>
            </div>

            <h1 className="mam-hero__title">
              MaM <span className="mam-hero__title-accent">App Studio</span>
            </h1>

            <p className="mam-hero__motto">
              Your Vision. Our Innovation. Limitless Possibilities.
            </p>

            <div className="mam-hero__actions">
              <a href={`tel:${COMPANY_PHONE}`} className="mam-cta-green">
                <Phone size={16} aria-hidden="true" />
                <span>Call Us</span>
              </a>
              <a href={`mailto:${COMPANY_EMAIL}`} className="mam-cta-outline">
                <Mail size={16} aria-hidden="true" />
                <span>Email Us</span>
              </a>
            </div>
          </div>

          <div className="mam-pillars">
            {FOCUS_PILLARS.map(({ label, icon: Icon }) => (
              <span key={label} className="mam-pillar-pill">
                <Icon size={14} className="mam-pillar-pill__icon" aria-hidden="true" />
                <span>{label}</span>
              </span>
            ))}
          </div>
        </section>

        {/* 2. COMPANY INTRODUCTION & ABSTRACT */}
        <section aria-labelledby="mam-about-heading">
          <div className="mam-neon-card mam-card-lg mam-abstract">
            <div className="mam-abstract__head">
              <span className="mam-abstract__icon" aria-hidden="true">
                <Cpu size={16} />
              </span>
              <div>
                <h2 id="mam-about-heading" className="mam-abstract__title">
                  About MaM App Studio
                </h2>
                <p className="mam-abstract__kicker">Company Abstract</p>
              </div>
            </div>

            <div className="mam-abstract__body">
              <p className="mam-abstract__lead">
                MaM App Studio — Your Vision. Our Innovation. Limitless Possibilities.
              </p>
              <p>
                MaM App Studio is a forward-thinking software development and digital innovation
                company dedicated to transforming ideas into powerful, intelligent, and
                user-centered digital solutions.
              </p>
              <p>
                Founded by Mintesnot Milkias, MaM App Studio combines creativity, technology, and
                strategic thinking to develop modern applications that solve real-world problems,
                simplify complex processes, and empower businesses and individuals to achieve more.
              </p>
              <p>
                We specialize in designing and developing innovative software solutions, including
                business management systems, mobile applications, custom software, and digital
                platforms. We are committed to delivering technology that is practical, reliable,
                secure, scalable, and built for the future.
              </p>
              <p>
                At MaM App Studio, we believe every great idea deserves the right technology to
                bring it to life. Our mission is to bridge the gap between imagination and reality
                through smart, creative, and impactful software solutions.
              </p>
            </div>
          </div>
        </section>

        {/* 3. MISSION & VISION CARDS */}
        <section className="mam-mv-grid" aria-label="Mission and Vision">
          <article className="mam-neon-card mam-mv-card">
            <div className="mam-mv-card__head">
              <div className="mam-mv-card__icon" aria-hidden="true">
                <Target size={20} />
              </div>
              <h2 className="mam-mv-card__title">Our Mission</h2>
            </div>
            <p className="mam-mv-card__text">
              To empower businesses and individuals through accessible, innovative, and
              high-quality digital solutions that make everyday operations smarter, easier, and
              more efficient.
            </p>
          </article>

          <article className="mam-neon-card mam-mv-card">
            <div className="mam-mv-card__head">
              <div className="mam-mv-card__icon" aria-hidden="true">
                <Compass size={20} />
              </div>
              <h2 className="mam-mv-card__title">Our Vision</h2>
            </div>
            <p className="mam-mv-card__text">
              To become a trusted leader in digital innovation, recognized for creating
              transformative technology that inspires progress and connects people with new
              possibilities.
            </p>
          </article>
        </section>

        {/* 4. CORE VALUES SECTION */}
        <section className="mam-values-section" aria-labelledby="mam-values-heading">
          <div className="mam-section-head">
            <span className="mam-section-kicker">What Drives Us</span>
            <h2 id="mam-values-heading" className="mam-section-title">
              Our Core Values
            </h2>
          </div>

          <div className="mam-values-grid">
            {CORE_VALUES.map(({ title, description, icon: Icon }) => (
              <article key={title} className="mam-neon-card mam-value-card">
                <div className="mam-value-card__icon" aria-hidden="true">
                  <Icon size={20} />
                </div>
                <h3 className="mam-value-card__title">{title}</h3>
                <p className="mam-value-card__desc">{description}</p>
              </article>
            ))}
          </div>
        </section>

        {/* 5. FOUNDER & CEO PROFILE */}
        <section aria-labelledby="mam-founder-heading">
          <div className="mam-neon-card mam-card-lg">
            <div className="mam-founder">
              <div className="mam-founder__avatar-wrap">
                <div className="mam-founder__glow" aria-hidden="true" />
                <div className="mam-founder__avatar" aria-hidden="true">
                  <UserCheck size={44} />
                </div>
              </div>

              <div className="mam-founder__body">
                <span className="mam-leader-badge">Leadership</span>
                <h2 id="mam-founder-heading" className="mam-founder__name">
                  Mintesnot Milkias
                </h2>
                <p className="mam-founder__role">
                  Founder &amp; CEO — MaM App Studio
                </p>
                <p className="mam-founder__bio">
                  Leading MaM App Studio with a blend of creativity, technology, and strategic
                  thinking to craft practical, reliable, secure, and scalable digital solutions
                  that solve real-world problems and empower businesses and individuals.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 6. CONTACT INFORMATION SECTION */}
        <section aria-labelledby="mam-contact-heading">
          <div className="mam-neon-card mam-card-lg mam-contact-wrap">
            <div className="mam-section-head">
              <span className="mam-section-kicker">Get In Touch</span>
              <h2 id="mam-contact-heading" className="mam-section-title">
                Contact MaM App Studio
              </h2>
              <p className="mam-section-sub">
                Have an idea or project in mind? Reach out directly to turn your vision into
                reality.
              </p>
            </div>

            <div className="mam-contact-grid">
              <div className="mam-contact-card">
                <div className="mam-contact-card__info">
                  <div className="mam-contact-card__icon" aria-hidden="true">
                    <Phone size={20} />
                  </div>
                  <div className="mam-contact-card__text">
                    <div className="mam-contact-card__label">Phone</div>
                    <a
                      href={`tel:${COMPANY_PHONE}`}
                      className="mam-contact-card__value mam-contact-card__value--phone"
                    >
                      {COMPANY_PHONE}
                    </a>
                  </div>
                </div>
                <a href={`tel:${COMPANY_PHONE}`} className="mam-cta-green mam-cta-full">
                  <Phone size={16} aria-hidden="true" />
                  <span>Call Us</span>
                </a>
              </div>

              <div className="mam-contact-card">
                <div className="mam-contact-card__info">
                  <div className="mam-contact-card__icon" aria-hidden="true">
                    <Mail size={20} />
                  </div>
                  <div className="mam-contact-card__text">
                    <div className="mam-contact-card__label">Email</div>
                    <a
                      href={`mailto:${COMPANY_EMAIL}`}
                      className="mam-contact-card__value mam-contact-card__value--email"
                      title={COMPANY_EMAIL}
                    >
                      {COMPANY_EMAIL}
                    </a>
                  </div>
                </div>
                <a href={`mailto:${COMPANY_EMAIL}`} className="mam-cta-outline mam-cta-full">
                  <Mail size={16} aria-hidden="true" />
                  <span>Email Us</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* 7. CLOSING SECTION */}
        <footer className="mam-closing">
          <div className="mam-closing__rule" aria-hidden="true" />
          <p className="mam-closing__motto">
            Your Vision. <span className="mam-closing__accent">Our Innovation.</span> Limitless Possibilities.
          </p>
          <p className="mam-closing__copy">
            © {currentYear} MaM App Studio. All rights reserved.
          </p>
        </footer>
      </div>
    </div>
  );

  // Authenticated view: render inside standard role-aware DashboardLayout
  if (!standalone) {
    const navItems = [
      { group: 'Navigation', to: homePath, label: 'Back to Dashboard', icon: ArrowLeft, end: true },
      { group: 'Account', to: '/account', label: t('nav.accountSettings', { defaultValue: 'Account Settings' }), icon: UserCog, end: true },
      { group: 'Company', to: '/about', label: t('nav.aboutUs', { defaultValue: 'About Us' }), icon: Info, end: true },
    ];

    return (
      <DashboardLayout
        title={t('nav.aboutUs', { defaultValue: 'About Us' })}
        subtitle="MaM App Studio"
        departmentLabel={t(`roles.${user.role}`, { defaultValue: user.role })}
        navItems={navItems}
      >
        {content}
      </DashboardLayout>
    );
  }

  // Public direct URL view (/about when signed out or opened from Login footer)
  return (
    <div className="mam-standalone-shell">
      <header className="mam-standalone-header">
        <div className="mam-standalone-header__inner">
          <button
            type="button"
            className="mam-back-btn"
            onClick={() => navigate('/login')}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Back to Sign In</span>
          </button>
          <div className="mam-standalone-brand">
            <MaMAppStudioLogo size="xs" glow alt="MaM App Studio" />
            <span>
              MaM <span className="mam-standalone-brand__accent">App Studio</span>
            </span>
          </div>
        </div>
      </header>
      <main className="mam-standalone-main">{content}</main>
    </div>
  );
}
