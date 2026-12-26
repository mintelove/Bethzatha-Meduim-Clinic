import { useId } from 'react';

/**
 * Living Neon Medical Heartbeat component (synchronized to the top Bethzatha logo ECG effects).
 * Shares the exact 3.8s cycle & 3-layer neon beam from BetezataLogo:
 *   - Glow halo: #39FF88 (Dark) / #10B981 (Light) with SVG Gaussian blur bloom
 *   - Vivid lemon core: #F6FF00 (Dark) / #D9F900 (Light)
 *   - White-hot leading energy tip: #FFFFFF
 * Preserves the exact position, dimensions, heartbeat path, and central heart layout.
 */
const LEFT_ECG_PATH = 'M6 31H86L94 26L101 35L109 15L118 44L126 11L134 37L140 31H151';
const RIGHT_ECG_PATH = 'M189 31H200L206 25L214 43L222 12L231 41L239 19L246 35L253 31H334';

export const LivingHeartbeat = ({
  size = 'prominent', // "prominent" | "compact" | "mini"
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const heartGradId = `hb-heart-${uid}`;
  const glowFilterId = `hb-glow-${uid}`;

  return (
    <div
      className={`hb-live-wrap hb-live-wrap--${size} ${className}`.trim()}
      aria-hidden="true"
    >
      <svg
        className="hb-live-svg"
        viewBox="0 0 340 58"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id={heartGradId} x1="150" y1="12" x2="190" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#00FF00" stopOpacity="0.52" />
            <stop offset="55%" stopColor="#00FF00" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#071C35" stopOpacity="0.65" />
          </linearGradient>

          <filter id={glowFilterId} x="-35%" y="-35%" width="170%" height="170%">
            <feGaussianBlur stdDeviation="2.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Base dim ECG rails */}
        <path
          className="hb-rail"
          d={LEFT_ECG_PATH}
          stroke="#168BFF"
          strokeOpacity="0.38"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className="hb-rail"
          d={RIGHT_ECG_PATH}
          stroke="#168BFF"
          strokeOpacity="0.38"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Glow halo pass (matches top logo .bmc-trace--glow) */}
        <g filter={`url(#${glowFilterId})`}>
          <path
            className="hb-pulse-left hb-pulse-left--glow hb-trace-layer--glow"
            pathLength="100"
            d={LEFT_ECG_PATH}
          />
          <path
            className="hb-pulse-right hb-pulse-right--glow hb-trace-layer--glow"
            pathLength="100"
            d={RIGHT_ECG_PATH}
          />
        </g>

        {/* Vivid lemon beam core (matches top logo .bmc-trace--core) */}
        <path
          className="hb-pulse-left hb-pulse-left--core hb-trace-layer--core"
          pathLength="100"
          d={LEFT_ECG_PATH}
        />
        <path
          className="hb-pulse-right hb-pulse-right--core hb-trace-layer--core"
          pathLength="100"
          d={RIGHT_ECG_PATH}
        />

        {/* White-hot leading energy tip (matches top logo .bmc-trace--tip) */}
        <path
          className="hb-pulse-left hb-pulse-left--tip hb-trace-layer--tip"
          pathLength="100"
          d={LEFT_ECG_PATH}
        />
        <path
          className="hb-pulse-right hb-pulse-right--tip hb-trace-layer--tip"
          pathLength="100"
          d={RIGHT_ECG_PATH}
        />

        {/* Radiating energy particles synchronized with systole */}
        <g className="hb-particles">
          <circle className="hb-particle hb-particle--1 hb-particle--lemon" cx="154" cy="14" r="1.5" />
          <circle className="hb-particle hb-particle--2 hb-particle--green" cx="186" cy="14" r="1.5" />
          <circle className="hb-particle hb-particle--3 hb-particle--tip" cx="170" cy="7" r="1.6" />
          <circle className="hb-particle hb-particle--4 hb-particle--green" cx="152" cy="43" r="1.3" />
          <circle className="hb-particle hb-particle--5 hb-particle--lemon" cx="188" cy="43" r="1.3" />
        </g>

        {/* Central Heart Group */}
        <g className="hb-heart-core">
          <circle className="hb-heart-aura hb-heart-aura--blue" cx="170" cy="29" r="20" fill="#00FF00" />
          <circle className="hb-heart-aura hb-heart-aura--green" cx="170" cy="29" r="14" fill="#00FF00" />

          <path
            className="hb-heart-shape"
            d="M170 46.5C160.2 38.7 153 32.1 153 24.3C153 18.8 157.3 14.5 162.6 14.5C165.8 14.5 168.5 16.1 170 18.4C171.5 16.1 174.2 14.5 177.4 14.5C182.7 14.5 187 18.8 187 24.3C187 32.1 179.8 38.7 170 46.5Z"
            fill={`url(#${heartGradId})`}
            stroke="#00FF00"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />

          <path
            className="hb-heart-cross"
            d="M168 22.8H172V26.8H176V30.8H172V34.8H168V30.8H164V26.8H168V22.8Z"
            fill="#FFFFFF"
          />
        </g>
      </svg>
    </div>
  );
};

export default LivingHeartbeat;
