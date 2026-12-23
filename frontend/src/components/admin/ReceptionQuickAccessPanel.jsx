import { useNavigate } from 'react-router-dom';
import {
  Users,
  LayoutDashboard,
  UserPlus,
  Search,
  ListOrdered,
  CalendarClock,
  Receipt,
  Pill,
  ShoppingBag,
  BarChart3,
  ArrowRight,
} from 'lucide-react';
import { GlassPanel } from '../glass';

const SHORTCUTS = [
  { to: '/reception', label: 'Reception Dashboard', desc: 'Front desk overview & live queues', icon: LayoutDashboard, color: '#0ea5e9' },
  { to: '/reception/register', label: 'Patient Registration', desc: 'Register new patients & collect fee', icon: UserPlus, color: '#10b981' },
  { to: '/reception/patients', label: 'Returning Patients', desc: 'Search records & reactivate cards', icon: Search, color: '#14b8a6' },
  { to: '/reception/queue', label: 'Patient Queue', desc: 'Active daily transfers & tokens', icon: ListOrdered, color: '#6366f1' },
  { to: '/reception/appointments', label: 'Appointments', desc: 'Check-ins & scheduled follow-ups', icon: CalendarClock, color: '#8b5cf6' },
  { to: '/reception/cashier', label: 'Cashier & Payments', desc: 'Invoices, collections & receipts', icon: Receipt, color: '#f59e0b' },
  { to: '/reception/dispensing', label: 'Prescription Dispensing', desc: 'Clinic & manual Rx fulfillment', icon: Pill, color: '#ec4899' },
  { to: '/reception/pharmacy-pos', label: 'Pharmacy POS / Walk-In', desc: 'Direct counter sales & receipts', icon: ShoppingBag, color: '#06b6d4' },
  { to: '/admin/reports?tab=FINANCE', label: 'Financial Reports', desc: 'Cashier & revenue breakdown', icon: BarChart3, color: '#22c55e' },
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
              Open the existing Reception, Cashier, Dispensing, and POS workflows directly from your Administrator account.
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
