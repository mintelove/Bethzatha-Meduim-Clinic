import { useMemo, useState } from 'react';
import { TrendingUp, Users, PieChart } from 'lucide-react';
import { GlassPanel, GlassChartPanel } from '../glass';

const PALETTE = ['#22c55e', '#f97316', '#00d9ff', '#8b5cf6', '#ef4444', '#3b82f6'];

/**
 * Interactive SVG Area / Line Revenue Chart supporting Daily / Weekly / Monthly / Yearly periods,
 * data-point hover/click selection, smooth gradients, and transaction count tooltips.
 */
export function InteractiveAreaRevenueChart({
  title = 'Collected Revenue Analytics',
  currency = 'ETB',
  seriesMap = {},
  initialPeriod = 'daily',
}) {
  const [period, setPeriod] = useState(initialPeriod);
  const [selectedIdx, setSelectedIdx] = useState(null);

  const periods = [
    { key: 'daily', label: 'Daily' },
    { key: 'weekly', label: 'Weekly' },
    { key: 'monthly', label: 'Monthly' },
    { key: 'yearly', label: 'Yearly' },
  ];

  const data = useMemo(() => seriesMap[period] || [], [seriesMap, period]);

  const width = 620;
  const height = 210;
  const padX = 28;
  const padY = 24;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const maxVal = Math.max(1, ...data.map((d) => Number(d.value) || 0));
  const points = useMemo(() => {
    if (data.length === 0) return [];
    return data.map((d, i) => {
      const val = Number(d.value) || 0;
      const x =
        data.length === 1 ? padX + plotW / 2 : padX + (i / (data.length - 1)) * plotW;
      const y = padY + plotH - (val / maxVal) * plotH;
      return { x, y, ...d, value: val };
    });
  }, [data, maxVal, plotW, plotH]);

  const linePath = useMemo(() => {
    if (points.length === 0) return '';
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    return points.reduce((acc, p, idx, arr) => {
      if (idx === 0) return `M ${p.x} ${p.y}`;
      const prev = arr[idx - 1];
      const cx = (prev.x + p.x) / 2;
      return `${acc} C ${cx} ${prev.y}, ${cx} ${p.y}, ${p.x} ${p.y}`;
    }, '');
  }, [points]);

  const areaPath = useMemo(() => {
    if (points.length === 0) return '';
    const first = points[0];
    const last = points[points.length - 1];
    return `${linePath} L ${last.x} ${padY + plotH} L ${first.x} ${padY + plotH} Z`;
  }, [linePath, points, plotH]);

  const activePoint =
    selectedIdx !== null && points[selectedIdx]
      ? points[selectedIdx]
      : points[points.length - 1] || null;

  const periodTotal = data.reduce((s, d) => s + (Number(d.value) || 0), 0);
  const periodTx = data.reduce((s, d) => s + (Number(d.txCount) || 0), 0);

  return (
    <GlassPanel>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          flexWrap: 'wrap',
          marginBottom: '0.75rem',
        }}
      >
        <div>
          <h4 style={{ fontSize: '0.98rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <TrendingUp size={16} style={{ color: 'var(--accent-primary)' }} />
            {title}
          </h4>
          <p style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.12rem' }}>
            <strong>Total: {periodTotal.toFixed(2)} {currency}</strong> · {periodTx} completed transactions
          </p>
        </div>

        <div className="cc-chart-tabs" role="tablist" aria-label="Revenue chart period">
          {periods.map((p) => (
            <button
              key={p.key}
              type="button"
              role="tab"
              aria-selected={period === p.key}
              className={`cc-chart-tab ${period === p.key ? 'cc-chart-tab--active' : ''}`}
              onClick={() => {
                setPeriod(p.key);
                setSelectedIdx(null);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {points.length === 0 ? (
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', padding: '1.5rem 0' }}>
          No collected payment history recorded yet.
        </p>
      ) : (
        <>
          <div style={{ width: '100%', maxWidth: '100%', overflowX: 'auto', WebkitOverflowScrolling: 'touch', overscrollBehaviorX: 'contain' }}>
            <svg
              viewBox={`0 0 ${width} ${height}`}
              style={{ width: '100%', minWidth: 'min(340px, 100%)', height: '215px', display: 'block' }}
              role="img"
              aria-label={title}
            >
              <defs>
                <linearGradient id="ccRevAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#00d9ff" stopOpacity="0.48" />
                  <stop offset="60%" stopColor="#3b82f6" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="ccRevLineGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#00d9ff" />
                  <stop offset="55%" stopColor="#3b82f6" />
                  <stop offset="100%" stopColor="#8b5cf6" />
                </linearGradient>
              </defs>

              {[0.25, 0.5, 0.75, 1].map((ratio) => {
                const gy = padY + plotH - ratio * plotH;
                return (
                  <line
                    key={ratio}
                    x1={padX}
                    x2={width - padX}
                    y1={gy}
                    y2={gy}
                    stroke="rgba(148, 163, 184, 0.2)"
                    strokeDasharray="4 4"
                  />
                );
              })}

              <path d={areaPath} fill="url(#ccRevAreaGrad)" />
              <path
                d={linePath}
                fill="none"
                stroke="url(#ccRevLineGrad)"
                strokeWidth="3.2"
                strokeLinecap="round"
              />

              {points.map((pt, idx) => {
                const isSelected = activePoint && pt.label === activePoint.label && pt.x === activePoint.x;
                return (
                  <g
                    key={`${pt.label}-${idx}`}
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={() => setSelectedIdx(idx)}
                  >
                    <circle cx={pt.x} cy={pt.y} r="12" fill="transparent" />
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isSelected ? 5.5 : 3.5}
                      fill={isSelected ? '#06b6d4' : '#14b8a6'}
                      stroke="#ffffff"
                      strokeWidth={isSelected ? 2 : 1.2}
                    />
                    {(points.length <= 14 || idx % 2 === 0 || isSelected) && (
                      <text
                        x={pt.x}
                        y={height - 4}
                        textAnchor="middle"
                        fontSize="10"
                        fill="var(--text-muted)"
                      >
                        {pt.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {activePoint && (
            <div className="cc-chart-tooltip" style={{ marginTop: '0.5rem' }}>
              <span>
                Selected Period: <strong>{activePoint.date || activePoint.startDate || activePoint.label}</strong>
              </span>
              <span>
                <strong className="tabular-nums" style={{ color: 'var(--status-success)' }}>
                  Collected: {activePoint.value.toFixed(2)} {currency}
                </strong>
              </span>
              {activePoint.txCount !== undefined && (
                <span>
                  Transactions: <strong className="tabular-nums">{activePoint.txCount}</strong>
                </span>
              )}
            </div>
          )}
        </>
      )}
    </GlassPanel>
  );
}

/**
 * Grouped bar chart comparing New Patient Registrations vs Returning Patient Visits over 14 days.
 */
export function PatientActivityChart({ title = 'Patient Activity (New vs Returning)', data = [] }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(Number(d.newPatients ?? d.value) || 0, Number(d.returningPatients) || 0, Number(d.totalVisits) || 0))
  );

  const active = hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : data[data.length - 1] || null;

  return (
    <GlassPanel>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
        <div>
          <h4 style={{ fontSize: '0.96rem', fontWeight: 800 }}>{title}</h4>
          <p style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.12rem' }}>
            14-day patient intake and returning visit trends
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.75rem', fontSize: '0.74rem', alignItems: 'center' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, background: '#14b8a6' }} /> New
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, background: '#8b5cf6' }} /> Returning
          </span>
        </div>
      </div>

      {data.length === 0 ? (
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', padding: '1rem 0' }}>
          No patient activity recorded yet.
        </p>
      ) : (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              gap: '0.35rem',
              height: '165px',
              paddingTop: '1rem',
              borderBottom: '1px solid var(--glass-border)',
              overflowX: 'auto',
            }}
          >
            {data.map((d, idx) => {
              const newCount = Number(d.newPatients ?? d.value) || 0;
              const retCount = Number(d.returningPatients) || 0;
              const newH = Math.max(4, Math.round((newCount / maxVal) * 100));
              const retH = Math.max(4, Math.round((retCount / maxVal) * 100));
              return (
                <div
                  key={`${d.label}-${idx}`}
                  onMouseEnter={() => setHoverIdx(idx)}
                  onClick={() => setHoverIdx(idx)}
                  style={{
                    flex: '1 1 26px',
                    minWidth: '26px',
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'flex-end',
                    alignItems: 'center',
                    gap: '0.28rem',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: '2px', height: '82%', width: '100%', justifyContent: 'center' }}>
                    <div
                      className="cc-bar-animated"
                      style={{
                        width: '38%',
                        height: `${newH}%`,
                        borderRadius: '4px 4px 0 0',
                        background: 'linear-gradient(180deg, #00d9ff, #0284c7)',
                        animationDelay: `${idx * 30}ms`,
                      }}
                    />
                    <div
                      className="cc-bar-animated"
                      style={{
                        width: '38%',
                        height: `${retH}%`,
                        borderRadius: '4px 4px 0 0',
                        background: 'linear-gradient(180deg, #fb923c, #7c3aed)',
                        animationDelay: `${idx * 30 + 60}ms`,
                      }}
                    />
                  </div>
                  <span style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>{d.label}</span>
                </div>
              );
            })}
          </div>
          {active && (
            <div className="cc-chart-tooltip" style={{ marginTop: '0.5rem' }}>
              <span>Date: <strong>{active.date || active.label}</strong></span>
              <span>New: <strong style={{ color: 'var(--accent-primary)' }}>{active.newPatients ?? active.value ?? 0}</strong></span>
              <span>Returning: <strong style={{ color: 'var(--accent-violet)' }}>{active.returningPatients ?? 0}</strong></span>
              <span>Total Visits: <strong>{active.totalVisits ?? (active.value ?? 0)}</strong></span>
            </div>
          )}
        </>
      )}
    </GlassPanel>
  );
}

/**
 * Interactive SVG Donut Chart for categorical revenue or department mix.
 */
export function GlassDonutChart({ title, subtitle = '', data = [], valueSuffix = '', onSelectSegment = null }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const nonZero = data.filter((d) => Number(d.value) > 0);
  const total = nonZero.reduce((s, d) => s + Number(d.value), 0);

  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  let cumulativePct = 0;
  const segments = nonZero.map((d, idx) => {
    const val = Number(d.value);
    const pct = total > 0 ? val / total : 0;
    const strokeDasharray = `${pct * circumference} ${circumference}`;
    const strokeDashoffset = -cumulativePct * circumference;
    cumulativePct += pct;
    return {
      ...d,
      val,
      pct: Math.round(pct * 100),
      color: PALETTE[idx % PALETTE.length],
      strokeDasharray,
      strokeDashoffset,
    };
  });

  const focused = hoverIdx !== null && segments[hoverIdx] ? segments[hoverIdx] : null;

  return (
    <GlassChartPanel title={title} subtitle={subtitle} icon={PieChart} accentColor="var(--accent-violet)">

      {total <= 0 ? (
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', padding: '1rem 0' }}>
          No categorical records for this period.
        </p>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.1rem', flexWrap: 'wrap' }}>
          <svg width="146" height="146" viewBox="0 0 146 146" style={{ flexShrink: 0 }}>
            <circle
              cx="73"
              cy="73"
              r={radius}
              fill="none"
              stroke="rgba(148, 163, 184, 0.16)"
              strokeWidth="18"
            />
            <g transform="rotate(-90 73 73)">
              {segments.map((seg, idx) => (
                <circle
                  key={`${seg.label}-${idx}`}
                  cx="73"
                  cy="73"
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={hoverIdx === idx ? 21 : 18}
                  strokeDasharray={seg.strokeDasharray}
                  strokeDashoffset={seg.strokeDashoffset}
                  style={{ cursor: 'pointer', transition: 'stroke-width 180ms ease' }}
                  onMouseEnter={() => setHoverIdx(idx)}
                  onMouseLeave={() => setHoverIdx(null)}
                  onClick={typeof onSelectSegment === 'function' ? () => onSelectSegment(seg) : undefined}
                />
              ))}
            </g>
            <text x="73" y="69" textAnchor="middle" fontSize="11" fill="var(--text-muted)">
              {focused ? focused.label.slice(0, 11) : 'Total'}
            </text>
            <text x="73" y="87" textAnchor="middle" fontSize="14" fontWeight="800" fill="var(--text-primary)">
              {focused ? `${focused.pct}%` : `${Math.round(total)}${valueSuffix ? ` ${valueSuffix}` : ''}`}
            </text>
          </svg>

          <div style={{ flex: 1, minWidth: '170px', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            {segments.map((seg, idx) => (
              <div
                key={`${seg.label}-${idx}`}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                onClick={typeof onSelectSegment === 'function' ? () => onSelectSegment(seg) : undefined}
                role={typeof onSelectSegment === 'function' ? 'button' : undefined}
                tabIndex={typeof onSelectSegment === 'function' ? 0 : undefined}
                onKeyDown={
                  typeof onSelectSegment === 'function'
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectSegment(seg);
                        }
                      }
                    : undefined
                }
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '0.8rem',
                  padding: '0.22rem 0.35rem',
                  borderRadius: '0.4rem',
                  background: hoverIdx === idx ? 'var(--accent-soft)' : 'transparent',
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: seg.color }} />
                  {seg.label.replace(/_/g, ' ')}
                </span>
                <span className="tabular-nums" style={{ fontWeight: 700 }}>
                  {seg.val.toFixed ? seg.val.toFixed(valueSuffix ? 2 : 0) : seg.val} {valueSuffix} ({seg.pct}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </GlassChartPanel>
  );
}

/**
 * Circular SVG progress gauge for department completion, payment collection, or stock readiness.
 */
export function CircularProgressRing({
  title,
  value = 0,
  max = 100,
  subtitle = '',
  accent = 'var(--accent-primary)',
  onClick = null,
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, Math.round((Number(value) / Number(max)) * 100))) : 0;
  const r = 30;
  const c = 2 * Math.PI * r;
  const dash = `${(pct / 100) * c} ${c}`;

  return (
    <div
      className={`glass-surface glass-card ${onClick ? 'glass-card--interactive' : ''}`.trim()}
      style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', padding: '0.78rem 0.9rem' }}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick || undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      <svg width="74" height="74" viewBox="0 0 74 74" style={{ flexShrink: 0 }} aria-label={`${title} ${pct}%`}>
        <circle cx="37" cy="37" r={r} fill="none" stroke="rgba(148, 163, 184, 0.2)" strokeWidth="7" />
        <circle
          cx="37"
          cy="37"
          r={r}
          fill="none"
          stroke={accent}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={dash}
          transform="rotate(-90 37 37)"
          style={{
            transition: 'stroke-dasharray 420ms cubic-bezier(0.22, 1, 0.36, 1)',
            filter: 'drop-shadow(0 0 5px rgba(34, 197, 94, 0.35))',
          }}
        />
        <text x="37" y="42" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--text-primary)">
          {pct}%
        </text>
      </svg>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)' }}>{title}</div>
        <div className="tabular-nums" style={{ fontSize: '1.05rem', fontWeight: 800, color: accent, marginTop: '0.08rem' }}>
          {value} / {max}
        </div>
        {subtitle && (
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.08rem' }}>
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}
