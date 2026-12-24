import { useId } from 'react';
import { isLowPerfMode } from '../../utils/performanceMode';

/**
 * Official Bethzatha Medium Clinic logo component.
 * Always renders the exact official transparent clinic emblem:
 *   /assets/logo/official-clinic-logo.png (717 x 515)
 *
 * Whenever `animated` is enabled (Login page, Loading screens, Sidebar,
 * and Top Header), renders the exact same pixel-aligned SVG X-ray neon
 * tracing overlay (`viewBox="0 0 717 515"`) whose paths follow the
 * centerline of the official logo's actual artwork lines:
 *   - Left & right stethoscope arms -> bottom junction
 *   - Medical cross vertical & horizontal bars
 *   - Lower curved neck -> real ECG peaks/dips -> tail -> chestpiece dot
 *
 * A green-lemon neon energy beam (#39FF88 -> #C6FF00 -> #FFFFFF)
 * travels smoothly directly ON the logo's actual lines while keeping
 * the logo image itself and all text 100% stationary and unaltered.
 */
export const OFFICIAL_CLINIC_LOGO_URL = '/assets/logo/official-clinic-logo.png';
export const OFFICIAL_CLINIC_NAME = 'Bethzatha Medium Clinic';

const LEFT_ARM_PATH =
  'M97,34 L74,36 L47,48 L26,69 L19,106 L21,134 L46.6,214 L72.4,262 L100.7,294 L117.7,306 L143,318 L151,328';
const RIGHT_ARM_PATH =
  'M207,16 L216,24 L246.5,40 L267.4,68 L276.4,96 L273.7,144 L249.8,224 L224.2,272 L198.2,300 L151,328';
const WAVE_TAIL_PATH =
  'M148,326 L151,368 L161,394 L176,409 L195,420 L209,418 L224,394 L234,415 L245,442 L253,460 L262,442 L274,424 L286,415 L296,396 L306,367 L315,396 L326,442 L338,494 L349,446 L357,412 L366,383 L377,346 L387,381 L394,404 L407,418 L427,429 L649,435 L684,441';
const CROSS_V_PATH = 'M147,68 L149,284';
const CROSS_H_PATH = 'M74,125.5 L206,129';

export const BetezataLogo = ({
  variant = 'full', // "full" | "compact" | "icon"
  surface = 'auto', // "auto" | "light" | "dark"
  size = 'md', // "navbar" | "xs" | "sm" | "md" | "lg" | "loader" | "hero" | "print"
  animated = false,
  titleText = 'BETHZATHA',
  subtitleText = 'MEDIUM CLINIC',
  glowColor,
  showSubtitle = true,
  className = '',
  alt = OFFICIAL_CLINIC_NAME,
  src = OFFICIAL_CLINIC_LOGO_URL,
}) => {
  const uid = useId().replace(/:/g, '');
  const bloomId = `bmc-trace-bloom-${uid}`;
  const isSpotlight = size === 'hero' || size === 'loader' || size === 'lg';
  const lowPerf = isLowPerfMode();
  const isTraceTarget = Boolean(animated);

  const classes = [
    'hana-logo',
    'bmc-official-logo',
    `hana-logo--${variant}`,
    `hana-logo--surface-${surface}`,
    `hana-logo--size-${size}`,
    animated ? 'bmc-official-logo--animated' : '',
    isTraceTarget
      ? isSpotlight
        ? 'bmc-official-logo--trace'
        : 'bmc-official-logo--trace-compact'
      : 'bmc-official-logo--compact-glow',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const style = glowColor ? { '--hana-glow-color': glowColor } : undefined;

  return (
    <div className={classes} style={style} aria-label={alt}>
      <div className="bmc-official-logo__emblem-wrap">
        <img
          src={src || OFFICIAL_CLINIC_LOGO_URL}
          alt={alt}
          className="hana-logo__emblem bmc-official-logo__img"
          decoding="async"
          draggable={false}
        />

        {isTraceTarget && (
          <svg
            className="bmc-logo-trace-svg"
            viewBox="0 0 717 515"
            preserveAspectRatio="xMidYMid meet"
            fill="none"
            aria-hidden="true"
          >
            <defs>
              <filter id={bloomId} x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="8" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Glow halo pass (skipped in low-perf mode to avoid heavy SVG Gaussian blur) */}
            {!lowPerf && (
              <g filter={`url(#${bloomId})`}>
                <path className="bmc-trace bmc-trace--arm bmc-trace--glow" pathLength="100" d={LEFT_ARM_PATH} />
                <path className="bmc-trace bmc-trace--arm bmc-trace--glow" pathLength="100" d={RIGHT_ARM_PATH} />
                <path className="bmc-trace bmc-trace--cross-v bmc-trace--glow" pathLength="100" d={CROSS_V_PATH} />
                <path className="bmc-trace bmc-trace--cross-h bmc-trace--glow" pathLength="100" d={CROSS_H_PATH} />
                <path className="bmc-trace bmc-trace--wave bmc-trace--glow" pathLength="100" d={WAVE_TAIL_PATH} />
              </g>
            )}

            {/* Crisp luminous lemon-green beam core traveling ON the actual lines */}
            <path className="bmc-trace bmc-trace--arm bmc-trace--core" pathLength="100" d={LEFT_ARM_PATH} />
            <path className="bmc-trace bmc-trace--arm bmc-trace--core" pathLength="100" d={RIGHT_ARM_PATH} />
            <path className="bmc-trace bmc-trace--cross-v bmc-trace--core" pathLength="100" d={CROSS_V_PATH} />
            <path className="bmc-trace bmc-trace--cross-h bmc-trace--core" pathLength="100" d={CROSS_H_PATH} />
            <path className="bmc-trace bmc-trace--wave bmc-trace--core" pathLength="100" d={WAVE_TAIL_PATH} />

            {/* White-hot leading energy tip traveling ON the actual ECG/stethoscope lines */}
            <path className="bmc-trace bmc-trace--arm bmc-trace--tip" pathLength="100" d={LEFT_ARM_PATH} />
            <path className="bmc-trace bmc-trace--arm bmc-trace--tip" pathLength="100" d={RIGHT_ARM_PATH} />
            <path className="bmc-trace bmc-trace--cross-v bmc-trace--tip" pathLength="100" d={CROSS_V_PATH} />
            <path className="bmc-trace bmc-trace--cross-h bmc-trace--tip" pathLength="100" d={CROSS_H_PATH} />
            <path className="bmc-trace bmc-trace--wave bmc-trace--tip" pathLength="100" d={WAVE_TAIL_PATH} />

            {/* Chestpiece dot illuminates right as the tracing beam arrives at the tail end */}
            {!lowPerf && (
              <circle className="bmc-trace-dot-halo" cx="684" cy="441" r="24" fill="#39FF88" filter={`url(#${bloomId})`} />
            )}
            <circle className="bmc-trace-dot-core" cx="684" cy="441" r="14" fill="#C6FF00" />
          </svg>
        )}
      </div>

      {variant === 'compact' && (
        <span className="bmc-official-logo__compact-label">{titleText}</span>
      )}

      {variant === 'full' && (
        <div className="hana-logo__wordmark">
          <span className="hana-logo__title">{titleText}</span>
          {showSubtitle && (
            <div className="hana-logo__subtitle-row">
              <span className="hana-logo__subtitle-pill">{subtitleText}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default BetezataLogo;
