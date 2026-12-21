import { useId } from 'react';

/**
 * Living Neon Medical Heartbeat component (adapted directly from Hana Drug Shop).
 * Synchronized 3.2s continuous cycle:
 * 1) Neon green/lemon pulse travels along left ECG peaks (0% -> 38%)
 * 2) Pulse hits central heart -> bright outer glow + lub-dub beat + white cross flash (38% -> 68%)
 * 3) Outgoing luminous energy wave exits heart along right ECG peaks (44% -> 92%)
 */
export const LivingHeartbeat = ({
  size = 'prominent', // "prominent" | "compact" | "mini"
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const leftGradId = `hb-left-${uid}`;
  const rightGradId = `hb-right-${uid}`;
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
          <linearGradient id={leftGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#168BFF" stopOpacity="0.2" />
            <stop offset="45%" stopColor="#39FF88" stopOpacity="1" />
            <stop offset="85%" stopColor="#C6FF00" stopOpacity="1" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="1" />
          </linearGradient>

          <linearGradient id={rightGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#168BFF" stopOpacity="0.25" />
            <stop offset="45%" stopColor="#39FF88" stopOpacity="1" />
            <stop offset="85%" stopColor="#C6FF00" stopOpacity="1" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.95" />
          </linearGradient>

          <linearGradient id={heartGradId} x1="150" y1="12" x2="190" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#39FF88" stopOpacity="0.45" />
            <stop offset="55%" stopColor="#168BFF" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#071C35" stopOpacity="0.65" />
          </linearGradient>

          <filter id={glowFilterId} x="-35%" y="-35%" width="170%" height="170%">
            <feGaussianBlur stdDeviation="2.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Base dim ECG rails */}
        <path
          className="hb-rail"
          d="M6 31H86L94 26L101 35L109 15L118 44L126 11L134 37L140 31H151"
          stroke="#168BFF"
          strokeOpacity="0.38"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className="hb-rail"
          d="M189 31H200L206 25L214 43L222 12L231 41L239 19L246 35L253 31H334"
          stroke="#168BFF"
          strokeOpacity="0.38"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Left traveling pulse */}
        <path
          className="hb-pulse-left hb-pulse-left--glow"
          pathLength="100"
          d="M6 31H86L94 26L101 35L109 15L118 44L126 11L134 37L140 31H151"
          stroke="#39FF88"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter={`url(#${glowFilterId})`}
        />
        <path
          className="hb-pulse-left"
          pathLength="100"
          d="M6 31H86L94 26L101 35L109 15L118 44L126 11L134 37L140 31H151"
          stroke={`url(#${leftGradId})`}
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Right outgoing energy wave */}
        <path
          className="hb-pulse-right hb-pulse-right--glow"
          pathLength="100"
          d="M189 31H200L206 25L214 43L222 12L231 41L239 19L246 35L253 31H334"
          stroke="#168BFF"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter={`url(#${glowFilterId})`}
        />
        <path
          className="hb-pulse-right"
          pathLength="100"
          d="M189 31H200L206 25L214 43L222 12L231 41L239 19L246 35L253 31H334"
          stroke={`url(#${rightGradId})`}
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Radiating energy particles synchronized with systole */}
        <g className="hb-particles">
          <circle className="hb-particle hb-particle--1" cx="154" cy="14" r="1.5" fill="#C6FF00" />
          <circle className="hb-particle hb-particle--2" cx="186" cy="14" r="1.5" fill="#39FF88" />
          <circle className="hb-particle hb-particle--3" cx="170" cy="7" r="1.6" fill="#168BFF" />
          <circle className="hb-particle hb-particle--4" cx="152" cy="43" r="1.3" fill="#39FF88" />
          <circle className="hb-particle hb-particle--5" cx="188" cy="43" r="1.3" fill="#C6FF00" />
        </g>

        {/* Central Heart Group */}
        <g className="hb-heart-core">
          <circle className="hb-heart-aura hb-heart-aura--blue" cx="170" cy="29" r="20" fill="#168BFF" />
          <circle className="hb-heart-aura hb-heart-aura--green" cx="170" cy="29" r="14" fill="#39FF88" />

          <path
            className="hb-heart-shape"
            d="M170 46.5C160.2 38.7 153 32.1 153 24.3C153 18.8 157.3 14.5 162.6 14.5C165.8 14.5 168.5 16.1 170 18.4C171.5 16.1 174.2 14.5 177.4 14.5C182.7 14.5 187 18.8 187 24.3C187 32.1 179.8 38.7 170 46.5Z"
            fill={`url(#${heartGradId})`}
            stroke="#39FF88"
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
