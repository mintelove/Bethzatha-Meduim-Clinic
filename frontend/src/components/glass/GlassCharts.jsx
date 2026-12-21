import { BarChart3, Layers } from 'lucide-react';
import GlassChartPanel from './GlassChartPanel';

const BAR_GRADIENTS = [
  'linear-gradient(180deg, #00d9ff 0%, #2563eb 100%)',
  'linear-gradient(180deg, #34d399 0%, #059669 100%)',
  'linear-gradient(180deg, #a78bfa 0%, #7c3aed 100%)',
  'linear-gradient(180deg, #fbbf24 0%, #d97706 100%)',
  'linear-gradient(180deg, #38bdf8 0%, #0d9488 100%)',
];

export function GlassBarChart({
  title,
  subtitle,
  data = [],
  valueSuffix = '',
  accent = null,
  height = 156,
  onSelectBar = null,
}) {
  const maxVal = Math.max(1, ...data.map((d) => Number(d.value) || 0));

  return (
    <GlassChartPanel title={title} subtitle={subtitle} icon={BarChart3} accentColor="var(--accent-primary)">
      {data.length === 0 ? (
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', padding: '1rem 0' }}>
          No data recorded for this period.
        </p>
      ) : (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: '0.45rem',
            height: `${height}px`,
            paddingTop: '1.2rem',
            borderBottom: '1px solid var(--glass-border)',
            overflowX: 'auto',
          }}
        >
          {data.map((item, idx) => {
            const val = Number(item.value) || 0;
            const pct = Math.max(4, Math.round((val / maxVal) * 100));
            const bg = accent
              ? `linear-gradient(180deg, ${accent}, var(--accent-blue, #2563eb))`
              : BAR_GRADIENTS[idx % BAR_GRADIENTS.length];
            const clickable = typeof onSelectBar === 'function';
            return (
              <div
                key={`${item.label}-${idx}`}
                title={`${item.label}: ${val}${valueSuffix ? ` ${valueSuffix}` : ''}`}
                role={clickable ? 'button' : undefined}
                tabIndex={clickable ? 0 : undefined}
                onClick={clickable ? () => onSelectBar(item) : undefined}
                onKeyDown={
                  clickable
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectBar(item);
                        }
                      }
                    : undefined
                }
                style={{
                  flex: '1 1 28px',
                  minWidth: '28px',
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'flex-end',
                  alignItems: 'center',
                  gap: '0.26rem',
                  cursor: clickable ? 'pointer' : 'default',
                }}
              >
                <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', fontWeight: 700 }}>
                  {val > 0 ? val : ''}
                </span>
                <div
                  className="cc-bar-animated"
                  style={{
                    width: '72%',
                    height: `${pct}%`,
                    minHeight: '4px',
                    borderRadius: '0.45rem 0.45rem 0 0',
                    background: bg,
                    animationDelay: `${idx * 40}ms`,
                    boxShadow: '0 4px 12px rgba(0, 217, 255, 0.2)',
                    transition: 'height 0.45s cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
                <span
                  style={{
                    fontSize: '0.68rem',
                    color: 'var(--text-muted)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    maxWidth: '58px',
                  }}
                >
                  {item.label}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </GlassChartPanel>
  );
}

const HORIZONTAL_GRADIENTS = [
  'linear-gradient(90deg, #00d9ff, #3b82f6)',
  'linear-gradient(90deg, #10b981, #14b8a6)',
  'linear-gradient(90deg, #8b5cf6, #6366f1)',
  'linear-gradient(90deg, #f59e0b, #fb7185)',
];

export function GlassHorizontalBreakdown({ title, subtitle, data = [], valueSuffix = '' }) {
  const total = data.reduce((s, d) => s + (Number(d.value) || 0), 0);
  const maxVal = Math.max(1, ...data.map((d) => Number(d.value) || 0));

  return (
    <GlassChartPanel title={title} subtitle={subtitle} icon={Layers} accentColor="var(--accent-emerald)">
      {data.length === 0 ? (
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', padding: '0.8rem 0' }}>
          No records yet.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {data.map((item, idx) => {
            const val = Number(item.value) || 0;
            const barWidth = Math.round((val / maxVal) * 100);
            const share = total > 0 ? Math.round((val / total) * 100) : 0;
            return (
              <div key={`${item.label}-${idx}`} style={{ display: 'flex', flexDirection: 'column', gap: '0.24rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                  <span style={{ fontWeight: 600 }}>{item.label}</span>
                  <span className="tabular-nums" style={{ color: 'var(--accent-primary)', fontWeight: 700 }}>
                    {val} {valueSuffix} ({share}%)
                  </span>
                </div>
                <div style={{ height: '8px', borderRadius: '999px', background: 'rgba(148, 163, 184, 0.16)', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${barWidth}%`,
                      height: '100%',
                      borderRadius: '999px',
                      background: HORIZONTAL_GRADIENTS[idx % HORIZONTAL_GRADIENTS.length],
                      transition: 'width 0.35s ease',
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </GlassChartPanel>
  );
}
