import { useEffect, useState } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { BetezataLogo } from './BetezataLogo';
import GlassButton from '../glass/GlassButton';

const LOGO_SIZE_BY_VARIANT = {
  full: 'loader',
  page: 'lg',
  modal: 'md',
  inline: 'sm',
  sm: 'xs',
};

let activeFullLoaders = 0;

/**
 * Unified, premium Bethzatha Medium Clinic loading animation.
 * Centers the official stationary clinic emblem with the Login page's
 * green-lemon X-ray neon tracing animation inside a rotating circular
 * orbital progress ring system.
 *
 * Variants:
 * - "full"   : Full-viewport loading screen (session init, page transitions)
 * - "page"   : Spacious centered section/workspace loader
 * - "modal"  : Balanced dialog/table/panel loader (default for GlassTable)
 * - "inline" : Compact card/list loader
 * - "sm"     : Tiny search/dropdown loader
 */
export function ClinicLoadingAnimation({
  variant = 'page',
  label = 'Loading clinic workspace',
  subtitle = '',
  overlay = false,
  delayMs = 0,
  error = null,
  onRetry = null,
  className = '',
  showBrandSubtitle = false,
  testId = 'clinic-loading-animation',
}) {
  const [visible, setVisible] = useState(delayMs <= 0);

  useEffect(() => {
    if (delayMs <= 0) {
      setVisible(true);
      return undefined;
    }
    const timer = setTimeout(() => setVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [delayMs]);

  const safeVariant = ['full', 'page', 'modal', 'inline', 'sm'].includes(variant)
    ? variant
    : 'page';

  // Lock body scrolling ONLY for full-page loaders on smaller mobile screens (<= 767px)
  // via CSS media query class; always restores scrolling cleanly on unmount.
  useEffect(() => {
    if (safeVariant !== 'full' || error || !visible || typeof document === 'undefined') {
      return undefined;
    }
    activeFullLoaders += 1;
    document.documentElement.classList.add('cl-mobile-scroll-lock');
    document.body.classList.add('cl-mobile-scroll-lock');
    return () => {
      activeFullLoaders = Math.max(0, activeFullLoaders - 1);
      if (activeFullLoaders === 0) {
        document.documentElement.classList.remove('cl-mobile-scroll-lock');
        document.body.classList.remove('cl-mobile-scroll-lock');
      }
    };
  }, [safeVariant, error, visible]);

  if (error) {
    return (
      <div
        className={`clinic-loader clinic-loader--error ${className}`.trim()}
        role="alert"
        data-testid={`${testId}-error`}
      >
        <AlertTriangle size={26} style={{ color: 'var(--status-danger, #f87171)' }} />
        <div className="clinic-loader__error-title">Unable to load data</div>
        <div className="clinic-loader__error-msg">
          {typeof error === 'string' ? error : error?.message || 'An unexpected error occurred.'}
        </div>
        {onRetry && (
          <GlassButton
            size="sm"
            variant="secondary"
            leftIcon={<RotateCw size={14} />}
            onClick={onRetry}
          >
            Retry
          </GlassButton>
        )}
      </div>
    );
  }

  if (!visible) return null;

  const logoSize = LOGO_SIZE_BY_VARIANT[safeVariant] || 'lg';
  const cleanLabel = String(label || '').replace(/\.{2,}$/, '').trim();
  const effectiveSubtitle =
    subtitle || (showBrandSubtitle || safeVariant === 'full' ? 'Bethzatha Medium Clinic' : '');

  const classes = [
    'clinic-loader',
    `clinic-loader--${safeVariant}`,
    overlay && safeVariant === 'full' ? 'clinic-loader--overlay' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid={testId}
      data-variant={safeVariant}
    >
      <div className="clinic-loader__stage" aria-hidden="true">
        <span className="clinic-loader__halo" />
        <span className="clinic-loader__outer-ring" />
        <span className="clinic-loader__track" />
        <span className="clinic-loader__arc-wrap">
          <span className="clinic-loader__arc" />
          <span className="clinic-loader__orb-dot" />
        </span>
        <span className="clinic-loader__inner-ring" />

        <div className="clinic-loader__core">
          <BetezataLogo
            variant="icon"
            surface="auto"
            size={logoSize}
            animated
            className="clinic-loader__logo"
          />
        </div>
      </div>

      {(cleanLabel || effectiveSubtitle) && (
        <div className="clinic-loader__text">
          {cleanLabel && (
            <span className="clinic-loader__label">
              {cleanLabel}
              <span className="clinic-loader__dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            </span>
          )}
          {effectiveSubtitle && (
            <span className="clinic-loader__sublabel">{effectiveSubtitle}</span>
          )}
        </div>
      )}
    </div>
  );
}

export default ClinicLoadingAnimation;
