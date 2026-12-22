import { useNavigate } from 'react-router-dom';
import {
  FlaskConical,
  LayoutDashboard,
  ClipboardCheck,
  TestTube2,
  Microscope,
  FileCheck2,
  SlidersHorizontal,
  Pill,
  ArrowRight,
} from 'lucide-react';
import { GlassPanel } from '../glass';

const SHORTCUTS = [
  { to: '/lab', label: 'Lab Dashboard', desc: 'Live lab overview & queues', icon: LayoutDashboard, color: 'var(--accent-primary)' },
  { to: '/lab/requests', label: 'Lab Requests', desc: 'Incoming doctor test orders', icon: ClipboardCheck, color: '#0ea5e9' },
  { to: '/lab/samples', label: 'Sample Collection', desc: 'Specimen intake & verification', icon: TestTube2, color: '#14b8a6' },
  { to: '/lab/results', label: 'Result Entry', desc: 'Drafts & final result submission', icon: Microscope, color: '#8b5cf6' },
  { to: '/lab/reports', label: 'Lab Reports', desc: 'Finalized history & PDFs', icon: FileCheck2, color: '#10b981' },
  { to: '/lab/test-catalog', label: 'Test Types & Ranges', desc: 'Reference ranges & interpretations', icon: SlidersHorizontal, color: '#f59e0b' },
  { to: '/admin/store/catalog', label: 'Medicine Stock', desc: 'Pharmacy catalog & batches', icon: Pill, color: '#ec4899' },
];

export default function LabQuickAccessPanel({ title = 'Direct Laboratory & Stock Access' }) {
  const navigate = useNavigate();

  return (
    <GlassPanel>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <FlaskConical size={18} style={{ color: 'var(--accent-primary)' }} />
          <div>
            <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>{title}</h3>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Jump straight into existing Laboratory & Pharmacy workspaces using your Administrator session.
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
