import { useNavigate } from 'react-router-dom';
import {
  Users,
  LayoutDashboard,
  UserPlus,
  Search,
  ListOrdered,
  Receipt,
  Pill,
  ShoppingBag,
  CalendarClock,
  ArrowRight,
} from 'lucide-react';
import { GlassPanel } from '../glass';

const SHORTCUTS = [
  { to: '/reception', label: 'Reception Dashboard', desc: 'Front desk overview & live queue', icon: LayoutDashboard, color: 'var(--accent-primary)' },
  { to: '/reception/register', label: 'Patient Registration', desc: 'Register new patients & start visits', icon: UserPlus, color: '#0ea5e9' },
  { to: '/reception/patients', label: 'Patient Search', desc: 'Find returning patients & records', icon: Search, color: '#14b8a6' },
  { to: '/reception/queue', label: 'Patient Queue', desc: 'Manage transfers & waiting flow', icon: ListOrdered, color: '#8b5cf6' },
  { to: '/reception/cashier', label: 'Cashier & Receipts', desc: 'Payments, lab charges & printing', icon: Receipt, color: '#10b981' },
  { to: '/reception/dispensing', label: 'Dispensing Queue', desc: 'Verify & dispense prescriptions', icon: Pill, color: '#f59e0b' },
  { to: '/reception/pharmacy-pos', label: 'Pharmacy POS', desc: 'Walk-in medicine sales & receipts', icon: ShoppingBag, color: '#ec4899' },
  { to: '/reception/appointments', label: 'Appointments', desc: 'Schedule & check in appointments', icon: CalendarClock, color: '#6366f1' },
];

export default function ReceptionQuickAccessPanel({ title = 'Direct Reception & Cashier Access' }) {
  const navigate = useNavigate();

  return (
    <GlassPanel>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Users size={18} style={{ color: 'var(--accent-primary)' }} />
          <div>
            <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>{title}</h3>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Open patient registration, search, cashier, receipts, and pharmacy dispensing directly from your Administrator session.
            </p>
          </div>
        </div>
        <span className="glass-sidebar__badge">Zero account switching</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 195px), 1fr))', gap: '0.65rem' }}>
        {SHORTCUTS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.to}
              type="button"
              className="glass-surface"
              onClick={() => navigate(item.to)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.65rem',
                padding: '0.75rem 0.85rem',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--glass-border)',
                cursor: 'pointer',
                textAlign: 'left',
                color: 'inherit',
                transition: 'transform 0.18s ease, border-color 0.18s ease',
              }}
            >
              <span
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '10px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: `${item.color}1f`,
                  color: item.color,
                  flexShrink: 0,
                }}
              >
                <Icon size={17} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ display: 'block', fontSize: '0.86rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {item.label}
                </strong>
                <span style={{ display: 'block', fontSize: '0.73rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {item.desc}
                </span>
              </span>
              <ArrowRight size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            </button>
          );
        })}
      </div>
    </GlassPanel>
  );
}
