import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { GlassPanel } from '../glass';

export default function DashboardSection({
  title,
  subtitle = '',
  icon: Icon = null,
  badge = null,
  headerRight = null,
  collapsible = true,
  defaultOpen = true,
  children,
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <GlassPanel>
      <div className="cc-section__header" style={{ marginBottom: open ? '0.9rem' : 0 }}>
        <div className="cc-section__title-wrap">
          {Icon && (
            <span className="cc-section__icon" aria-hidden="true">
              <Icon size={18} />
            </span>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h3 style={{ fontSize: '1.02rem', fontWeight: 800, lineHeight: 1.2 }}>{title}</h3>
              {badge !== null && badge !== undefined && (
                <span className="glass-sidebar__badge">{badge}</span>
              )}
            </div>
            {subtitle && (
              <p style={{ fontSize: '0.79rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {headerRight}
          {collapsible && (
            <button
              type="button"
              className="sidebar-collapse-btn"
              onClick={() => setOpen((p) => !p)}
              aria-label={open ? `Collapse ${title}` : `Expand ${title}`}
              title={open ? 'Collapse section' : 'Expand section'}
            >
              {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
          )}
        </div>
      </div>

      {open && <div>{children}</div>}
    </GlassPanel>
  );
}
