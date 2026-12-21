import { useState } from 'react';
import { SlidersHorizontal, ChevronDown, ChevronUp } from 'lucide-react';
import GlassPanel from './GlassPanel';
import GlassButton from './GlassButton';

export default function GlassFilterBar({
  title = 'Filters',
  activeBadge = null,
  children,
  className = '',
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <GlassPanel tier="moderate" className={`glass-filter-bar ${className}`.trim()} style={{ padding: '0.9rem 1.05rem' }}>
      <div className="glass-filter-bar__mobile-btn">
        <GlassButton
          type="button"
          size="sm"
          variant="secondary"
          className="glass-btn--full"
          onClick={() => setMobileOpen((v) => !v)}
          leftIcon={<SlidersHorizontal size={14} />}
          rightIcon={mobileOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        >
          <span>
            {title}
            {activeBadge ? ` · ${activeBadge}` : ''}
          </span>
        </GlassButton>
      </div>

      <div
        className={`glass-filter-bar__grid ${
          mobileOpen ? '' : 'glass-filter-bar__grid--collapsed-mobile'
        }`.trim()}
      >
        {children}
      </div>
    </GlassPanel>
  );
}
