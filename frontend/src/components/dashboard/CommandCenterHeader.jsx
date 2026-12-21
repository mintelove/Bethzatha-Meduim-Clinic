import { useEffect, useState } from 'react';
import {
  Calendar,
  Minimize2,
  Maximize2,
  ShieldCheck,
  ConciergeBell,
  Stethoscope,
  Microscope,
  ArrowUpRight,
} from 'lucide-react';
import { GlassButton } from '../glass';
import { LivingHeartbeat } from '../common/LivingHeartbeat';

/*
 * Role-specific hero banner. Each workspace (admin / reception / opd / lab)
 * gets its own emblem, colour identity and highlight layout:
 *  - admin:     executive metric ribbon
 *  - reception: front-desk action tiles
 *  - opd:       clinical focus list
 *  - lab:       connected diagnostics pipeline
 */
const ROLE_META = {
  admin: { Icon: ShieldCheck, tag: 'Executive Command' },
  reception: { Icon: ConciergeBell, tag: 'Front Desk & Cashier' },
  opd: { Icon: Stethoscope, tag: 'Clinical Consultation' },
  lab: { Icon: Microscope, tag: 'Diagnostics & Imaging' },
};

const TONES = new Set(['green', 'orange', 'red', 'cyan', 'blue', 'violet', 'lemon', 'teal']);

export default function CommandCenterHeader({
  workspaceTitle = '',
  displayName,
  roleLabel,
  subtitle,
  quickActions = [],
  compact = false,
  onToggleDensity = null,
  role = 'admin',
  highlights = [],
}) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const meta = ROLE_META[role] || ROLE_META.admin;
  const RoleIcon = meta.Icon;

  const dateText = now.toLocaleDateString(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const timeText = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <section className={`role-hero role-hero--${role}`} aria-label={`${roleLabel || 'Clinic'} overview`}>
      <span className="role-hero__aurora" aria-hidden="true" />
      <span className="role-hero__grid" aria-hidden="true" />

      <div className="role-hero__main">
        <div className="role-hero__identity">
          <span className="role-hero__emblem" aria-hidden="true">
            <RoleIcon size={26} />
          </span>
          <div className="role-hero__text">
            <div className="role-hero__eyebrow">
              <span className="role-hero__tag">{meta.tag}</span>
              <span className="role-hero__live">
                <span className="cc-status-dot" /> Online
              </span>
              <span className="role-hero__date">
                <Calendar size={11} /> {dateText} · {timeText}
              </span>
            </div>
            <h1 className="role-hero__title">{`Welcome, ${displayName || 'Clinic Staff'}`}</h1>
            <p className="role-hero__subtitle">
              {workspaceTitle ? <strong className="role-hero__workspace">{workspaceTitle}</strong> : null}
              {subtitle}
            </p>
          </div>
          <div className="role-hero__pulse" aria-hidden="true">
            <LivingHeartbeat size="mini" />
          </div>
        </div>

        {(quickActions.length > 0 || onToggleDensity) && (
          <div className="role-hero__actions">
            {quickActions.map((act) => {
              const Icon = act.icon;
              return (
                <GlassButton
                  key={act.label}
                  size="sm"
                  variant={act.variant || 'secondary'}
                  leftIcon={Icon ? <Icon size={15} /> : undefined}
                  onClick={act.onClick}
                  className="role-hero__action-btn"
                >
                  {act.label}
                </GlassButton>
              );
            })}

            {onToggleDensity && (
              <GlassButton
                size="sm"
                variant="ghost"
                leftIcon={compact ? <Maximize2 size={14} /> : <Minimize2 size={14} />}
                onClick={onToggleDensity}
                title={compact ? 'Switch to comfortable spacing' : 'Switch to compact spacing'}
              >
                {compact ? 'Comfortable' : 'Compact'}
              </GlassButton>
            )}
          </div>
        )}
      </div>

      {highlights.length > 0 && (
        <div className="role-hero__highlights" role="list">
          {highlights.map((h, idx) => {
            const tone = TONES.has(h.tone) ? h.tone : 'cyan';
            const HIcon = h.icon;
            const clickable = typeof h.onClick === 'function';
            return (
              <div
                key={h.label}
                role="listitem"
                className={`role-hero__chip role-hero__chip--${tone} ${clickable ? 'role-hero__chip--interactive' : ''}`}
                style={{ '--chip-index': idx }}
              >
                <button
                  type="button"
                  className="role-hero__chip-btn"
                  onClick={clickable ? h.onClick : undefined}
                  disabled={!clickable}
                  aria-label={`${h.label}: ${h.value}`}
                >
                  {HIcon && (
                    <span className="role-hero__chip-icon" aria-hidden="true">
                      <HIcon size={15} />
                    </span>
                  )}
                  <span className="role-hero__chip-body">
                    <span className="role-hero__chip-value tabular-nums">{h.value}</span>
                    <span className="role-hero__chip-label">{h.label}</span>
                  </span>
                  {clickable && <ArrowUpRight size={14} className="role-hero__chip-arrow" aria-hidden="true" />}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
