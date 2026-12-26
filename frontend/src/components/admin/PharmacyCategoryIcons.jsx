import React from 'react';

export const CATEGORY_ICON_OPTIONS = [
  { key: 'pill', label: 'Tablets / Pain Relief' },
  { key: 'capsule', label: 'Antibiotics / Capsules' },
  { key: 'shield', label: 'Antimalarial / Protection' },
  { key: 'activity', label: 'Antihypertensive / Vitals' },
  { key: 'heart', label: 'Cardiovascular / Maternal' },
  { key: 'droplet', label: 'Liquid / Dermatological' },
  { key: 'lungs', label: 'Respiratory' },
  { key: 'leaf', label: 'Vitamins / Supplements' },
  { key: 'eye', label: 'Ophthalmic & ENT' },
  { key: 'first-aid', label: 'First Aid & Supplies' },
];

export const CATEGORY_COLOR_OPTIONS = [
  { hex: '#168BFF', label: 'Electric Blue' },
  { hex: '#00D9FF', label: 'Sky Cyan' },
  { hex: '#16A36A', label: 'Medical Green' },
  { hex: '#39FF88', label: 'Neon Green' },
  { hex: '#FF6A00', label: 'Vibrant Orange' },
  { hex: '#FF8C24', label: 'Warm Amber' },
  { hex: '#FF3030', label: 'Electric Red' },
];

export function CategoryIcon({ name = 'pill', size = 18 }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '2',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  };

  switch (name) {
    case 'capsule':
      return (
        <svg {...common}>
          <path d="M10.5 20.5 19 12a4.95 4.95 0 1 0-7-7L3.5 13.5a4.95 4.95 0 1 0 7 7Z" />
          <path d="m8.5 8.5 7 7" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...common}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="M12 8v8" />
          <path d="M8 12h8" />
        </svg>
      );
    case 'activity':
      return (
        <svg {...common}>
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      );
    case 'heart':
      return (
        <svg {...common}>
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
        </svg>
      );
    case 'droplet':
      return (
        <svg {...common}>
          <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
        </svg>
      );
    case 'lungs':
      return (
        <svg {...common}>
          <path d="M12 3v9" />
          <path d="M12 12c-2-1-5-1-7 1-2 2-3 5-2 7 1 1 3 1 5 0 2-1 3-3 4-5" />
          <path d="M12 12c2-1 5-1 7 1 2 2 3 5 2 7-1 1-3 1-5 0-2-1-3-3-4-5" />
        </svg>
      );
    case 'leaf':
      return (
        <svg {...common}>
          <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
          <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
        </svg>
      );
    case 'eye':
      return (
        <svg {...common}>
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case 'first-aid':
      return (
        <svg {...common}>
          <rect x="3" y="7" width="18" height="14" rx="2" />
          <path d="M8 7V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v3" />
          <path d="M12 11v6" />
          <path d="M9 14h6" />
        </svg>
      );
    case 'pill':
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <line x1="8" y1="8" x2="16" y2="16" />
        </svg>
      );
  }
}
