import { useEffect, useId, useRef, useState } from 'react';

function buildSparklinePaths(points, width = 120, height = 34) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const nums = points.map((n) => (Number.isFinite(Number(n)) ? Number(n) : 0));
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const padY = 4;
  const usableH = height - padY * 2;
  const stepX = width / (nums.length - 1);

  const coords = nums.map((val, i) => ({
    x: Number((i * stepX).toFixed(2)),
    y: Number((height - padY - ((val - min) / span) * usableH).toFixed(2)),
  }));

  const linePath = coords.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1].x},${height} L0,${height} Z`;
  const lastPoint = coords[coords.length - 1];
  return { linePath, areaPath, lastPoint };
}

function useAnimatedCounter(value, animate = true) {
  const isPureNumber = typeof value === 'number' && Number.isFinite(value);
  const [displayNum, setDisplayNum] = useState(value);
  const prevRef = useRef(isPureNumber ? value : 0);

  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isTestEnv =
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) ||
    (typeof import.meta !== 'undefined' && Boolean(import.meta.env?.VITEST || import.meta.env?.MODE === 'test'));
  const skipAnimation = !isPureNumber || !animate || reduced || isTestEnv;

  useEffect(() => {
    if (!isPureNumber) return undefined;
    const from = prevRef.current;
    prevRef.current = value;

    if (skipAnimation || from === value) {
      setDisplayNum(value);
      return undefined;
    }

    let rafId = null;
    const duration = 240;
    const start = performance.now();
    const step = (now) => {
      const t = Math.max(0, Math.min(1, (now - start) / duration));
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayNum(Math.round(from + (value - from) * eased));
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        setDisplayNum(value);
      }
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [value, isPureNumber, skipAnimation]);

  if (skipAnimation) return value;
  return displayNum;
}

const COLOR_ALIASES = {
  green: 'emerald',
  orange: 'amber',
  red: 'coral',
};
const VALID_COLORS = new Set(['cyan', 'emerald', 'violet', 'blue', 'amber', 'coral', 'teal', 'indigo', 'lemon']);
const VALID_VARIANTS = new Set(['kpi', 'feature', 'analytical', 'floating']);

export default function GlassStatCard({
  title,
  value,
  subtitle = '',
  icon: IconOrNode = null,
  badge = null,
  color = 'cyan',
  variant = 'kpi',
  trend = null,
  sparkline = null,
  progress = null,
  actionLabel = '',
  isAlert = false,
  animateValue = true,
  className = '',
  style = {},
  onClick = null,
}) {
  const uid = useId().replace(/:/g, '');
  const mappedColor = COLOR_ALIASES[color] || color;
  const resolvedColor = VALID_COLORS.has(mappedColor) ? mappedColor : 'cyan';
  const resolvedVariant = VALID_VARIANTS.has(variant) ? variant : 'kpi';
  const isClickable = typeof onClick === 'function';
  const animatedDisplay = useAnimatedCounter(value, animateValue);

  const sparkPaths = sparkline ? buildSparklinePaths(sparkline) : null;
  const clampedPct =
    progress !== null && progress !== undefined
      ? Math.max(0, Math.min(100, Math.round(Number(progress.percent) || 0)))
      : null;

  const renderIcon = () => {
    if (!IconOrNode) return null;
    if (typeof IconOrNode === 'function') {
      const IconComponent = IconOrNode;
      return <IconComponent size={18} />;
    }
    if (typeof IconOrNode === 'object' && IconOrNode !== null && 'render' in IconOrNode && !('type' in IconOrNode)) {
      const IconComponent = IconOrNode;
      return <IconComponent size={18} />;
    }
    return IconOrNode;
  };

  const handleKeyDown = (e) => {
    if (!isClickable) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onClick(e);
    }
  };

  const renderedIcon = renderIcon();

  return (
    <div
      className={`hw-card hw-card--${resolvedVariant} hw-card--${resolvedColor} ${
        isAlert ? 'hw-card--alert' : ''
      } ${isClickable ? 'hw-card--interactive' : ''} ${className}`.trim()}
      style={style}
      onClick={onClick || undefined}
      onKeyDown={isClickable ? handleKeyDown : undefined}
      role={isClickable ? 'button' : undefined}
      tabIndex={isClickable ? 0 : undefined}
      aria-label={
        isClickable
          ? `${title}: ${value}${actionLabel ? ` — ${actionLabel.replace(/[→↑]/g, '').trim()}` : ''}`
          : undefined
      }
    >
      <span className="hw-card__glow" aria-hidden="true" />
      {resolvedVariant === 'floating' && <span className="hw-card__orb" aria-hidden="true" />}

      <div className="hw-card__header">
        <div className="hw-card__title-group">
          <p className="hw-card__label">{title}</p>
          {badge && <span className="hw-card__badge">{badge}</span>}
        </div>
        {renderedIcon && <span className="hw-card__icon">{renderedIcon}</span>}
      </div>

      <div className="hw-card__metric-row">
        <p className="hw-card__value">{animatedDisplay}</p>
        {trend?.label && (
          <span
            className={`hw-card__trend hw-card__trend--${trend.direction || 'neutral'}`}
            title={trend.title || trend.label}
          >
            {trend.direction === 'up' ? '▲' : trend.direction === 'down' ? '▼' : '•'} {trend.label}
          </span>
        )}
      </div>

      {sparkPaths && (
        <div className="hw-card__sparkline" aria-hidden="true">
          <svg viewBox="0 0 120 34" preserveAspectRatio="none" className="hw-card__spark-svg">
            <defs>
              <linearGradient id={`hw-spark-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="var(--hw-accent-bright)" stopOpacity="0.42" />
                <stop offset="100%" stopColor="var(--hw-accent-bright)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={sparkPaths.areaPath} fill={`url(#hw-spark-${uid})`} />
            <path
              d={sparkPaths.linePath}
              fill="none"
              stroke="var(--hw-accent-bright)"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle
              cx={sparkPaths.lastPoint.x}
              cy={sparkPaths.lastPoint.y}
              r="3"
              fill="var(--hw-accent-bright)"
              stroke="var(--bg-canvas, #030917)"
              strokeWidth="1.2"
            />
          </svg>
        </div>
      )}

      {progress && clampedPct !== null && (
        <div className="hw-card__progress">
          <div className="hw-card__progress-meta">
            <span>{progress.label}</span>
            <strong>{progress.sublabel ?? `${clampedPct}%`}</strong>
          </div>
          <div className="hw-card__progress-track">
            <div className="hw-card__progress-fill" style={{ width: `${clampedPct}%` }} />
          </div>
        </div>
      )}

      {(subtitle || (isClickable && actionLabel)) && (
        <div className="hw-card__footer">
          {subtitle && <p className="hw-card__subtitle">{subtitle}</p>}
          {isClickable && actionLabel && <span className="hw-card__action">{actionLabel}</span>}
        </div>
      )}
    </div>
  );
}
