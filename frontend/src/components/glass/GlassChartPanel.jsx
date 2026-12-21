import GlassPanel from './GlassPanel';

export default function GlassChartPanel({
  title,
  subtitle = null,
  icon: Icon = null,
  accentColor = 'var(--accent-primary)',
  actions = null,
  children,
  className = '',
}) {
  return (
    <GlassPanel tier="moderate" className={className}>
      <div className="glass-chart-panel__header">
        <div>
          <h4 className="glass-chart-panel__title-wrap" style={{ fontSize: '0.98rem', fontWeight: 800 }}>
            {Icon && (
              <span
                className="glass-chart-panel__icon"
                style={{ color: accentColor }}
              >
                <Icon size={16} />
              </span>
            )}
            <span>{title}</span>
          </h4>
          {subtitle && (
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.22rem' }}>
              {subtitle}
            </p>
          )}
        </div>

        {actions && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            {actions}
          </div>
        )}
      </div>

      {children}
    </GlassPanel>
  );
}
