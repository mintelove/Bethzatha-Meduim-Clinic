import { ChevronRight } from 'lucide-react';
import GlassPanel from './GlassPanel';
import { LivingHeartbeat } from '../common/LivingHeartbeat';

export default function GlassPageHeader({
  title,
  description = '',
  subtitle = '',
  breadcrumb = [],
  badges = null,
  actions = null,
  showHeartbeat = true,
  className = '',
}) {
  const finalDesc = description || subtitle;

  return (
    <GlassPanel tier="high" className={`page-header ${className}`.trim()}>
      <span className="page-header__orb" aria-hidden="true" />
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.36rem',
          minWidth: 0,
          flex: '1 1 320px',
          position: 'relative',
          zIndex: 1,
        }}
      >
        {breadcrumb.length > 0 && (
          <nav aria-label="Breadcrumb" className="page-header__breadcrumb">
            {breadcrumb.map((crumb, idx) => (
              <span key={`${crumb}-${idx}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                {idx > 0 && <ChevronRight size={13} style={{ opacity: 0.6 }} />}
                <span>{crumb}</span>
              </span>
            ))}
          </nav>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', flexWrap: 'wrap' }}>
          <h1 className="page-header__title">{title}</h1>
          {showHeartbeat && <LivingHeartbeat size="mini" />}
          {badges}
        </div>

        {finalDesc && <p className="page-header__desc">{finalDesc}</p>}
      </div>

      {actions && (
        <div
          style={{
            display: 'flex',
            gap: '0.55rem',
            flexWrap: 'wrap',
            alignItems: 'center',
            position: 'relative',
            zIndex: 1,
          }}
        >
          {actions}
        </div>
      )}
    </GlassPanel>
  );
}
