// Small, dependency-free charts for the dashboard.
// Specs: bars <= 24px with a 4px rounded data end (square at the baseline), hairline
// gridlines, value labels only where they matter, hover/focus tooltips on every mark,
// and a table view for every chart so nothing depends on colour or hover alone.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

export const VIZ = {
  accent: '#0b5cad', // app accent: the emphasised mark (today / now)
  accentSoft: '#84b9f3', // lighter step of the same blue for context marks
  grid: '#e7e7e7',
  // Validated (dataviz validator): categorical slots 1-3, and a 4-step ordinal blue ramp.
  categorical: ['#257de0', '#f47230', '#00b894'],
  ordinal: ['#84b9f3', '#519ced', '#2370cd', '#0f4a96'],
};

export const fmtNum = (n) => new Intl.NumberFormat('en-GB').format(n ?? 0);

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    setW(Math.floor(ref.current.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

// Clean axis maximum and ticks (0, step, 2*step, ...).
function niceScale(max, ticks = 4) {
  if (max <= 0) return { top: 4, step: 1 };
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
  return { top: Math.max(step, Math.ceil(max / step) * step), step };
}

// Column with a 4px rounded top and a square base.
function columnPath(x, y, w, h) {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Single-series column chart.
 * data: [{ key, label (axis), title (tooltip), value }]
 * emphasis: index drawn in the accent (others in the lighter step)
 * labelEvery: show every nth x-axis label (counted back from the last bar when labelFromEnd)
 */
export function ColumnChart({ data, emphasis = -1, labelEvery = 1, labelFromEnd = false, height = 220, unit = '', ariaLabel }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { top: 22, right: 8, bottom: 26, left: 34 };
  const innerW = Math.max(0, width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;
  const { top, step } = niceScale(Math.max(...data.map((d) => d.value), 0));
  const band = data.length ? innerW / data.length : 0;
  const barW = Math.max(2, Math.min(24, band * 0.62));
  const y = (v) => pad.top + innerH - (v / top) * innerH;
  const ticks = [];
  for (let t = 0; t <= top; t += step) ticks.push(t);

  return (
    <div className="viz" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={VIZ.grid} strokeWidth="1" shapeRendering="crispEdges" />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="viz-tick">
                {fmtNum(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = pad.left + i * band + (band - barW) / 2;
            const h = innerH - (y(d.value) - pad.top);
            const isEm = i === emphasis;
            const isHover = hover === i;
            return (
              <g key={d.key}>
                <path d={columnPath(x, y(d.value), barW, h)} fill={isEm ? VIZ.accent : VIZ.accentSoft} opacity={hover !== null && !isHover ? 0.55 : 1} />
                {isEm && d.value > 0 && (
                  <text x={x + barW / 2} y={y(d.value) - 6} textAnchor="middle" className="viz-value">
                    {fmtNum(d.value)}
                  </text>
                )}
                {(labelFromEnd ? (data.length - 1 - i) % labelEvery === 0 : i % labelEvery === 0) && (
                  <text x={pad.left + i * band + band / 2} y={height - 8} textAnchor="middle" className="viz-tick">
                    {d.label}
                  </text>
                )}
                {/* Hit target: the whole band, bigger than the mark. */}
                <rect
                  x={pad.left + i * band}
                  y={pad.top}
                  width={band}
                  height={innerH}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${d.title}: ${fmtNum(d.value)}${unit ? ` ${unit}` : ''}`}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  className="viz-hit"
                />
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && data[hover] && (
        <div
          className="viz-tooltip"
          style={{ left: Math.min(Math.max(pad.left + hover * band + band / 2, 70), width - 70), top: Math.max(4, y(data[hover].value) - 54) }}
          role="status"
        >
          <strong>
            {fmtNum(data[hover].value)}
            {unit ? ` ${unit}` : ''}
          </strong>
          <span>{data[hover].title}</span>
        </div>
      )}
    </div>
  );
}

// Tiny 14-point trend line for stat tiles. Decorative: the tile states the numbers.
export function Sparkline({ values, width = 96, height = 28 }) {
  if (!values || values.length < 2) return null;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (width - 6) + 3, height - 4 - (v / max) * (height - 8)]);
  const last = pts[pts.length - 1];
  return (
    <svg width={width} height={height} aria-hidden="true" className="sparkline">
      <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#9aa3ae" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="4" fill={VIZ.accent} stroke="#fff" strokeWidth="2" />
    </svg>
  );
}

// Ranked horizontal bars (one hue), value at the tip.
export function BarList({ rows, max, unit = '' }) {
  const top = Math.max(max ?? 0, ...rows.map((r) => r.value), 1);
  return (
    <ul className="barlist">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${fmtNum(r.value)}${unit ? ` ${unit}` : ''}`}>
          <span className="barlist-label">{r.label}</span>
          <span className="barlist-track">
            {r.value > 0 && <span className="barlist-bar" style={{ width: `${(r.value / top) * 100}%`, background: r.color || VIZ.accent }} />}
          </span>
          <span className="barlist-value">{fmtNum(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

// Thin segmented bar (one whole split into parts) + a list that carries names and figures.
export function SplitBar({ parts, emptyText = 'No data yet.' }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const [hover, setHover] = useState(null);
  return (
    <div className="splitbar">
      {total === 0 ? (
        <div className="splitbar-track empty" aria-hidden="true" />
      ) : (
        <div className="splitbar-track" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
          {parts
            .filter((p) => p.value > 0)
            .map((p) => (
              <span
                key={p.label}
                className={`splitbar-seg${hover && hover !== p.label ? ' dim' : ''}`}
                style={{ flexGrow: p.value, background: p.color }}
                onMouseEnter={() => setHover(p.label)}
                onMouseLeave={() => setHover(null)}
                title={`${p.label}: ${fmtNum(p.value)} (${Math.round((p.value / total) * 100)}%)`}
              />
            ))}
        </div>
      )}
      {total === 0 && <p className="muted small" style={{ margin: 'var(--s2) 0 0' }}>{emptyText}</p>}
      <ul className="split-legend">
        {parts.map((p) => (
          <li key={p.label} className={hover === p.label ? 'hot' : ''}>
            <span className="swatch" style={{ background: p.color }} aria-hidden="true" />
            <span className="split-name">{p.label}</span>
            <span className="split-value">
              {fmtNum(p.value)}
              {total > 0 && <span className="muted"> · {Math.round((p.value / total) * 100)}%</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Card wrapper with a Chart / Table toggle so every chart has a table view.
export function ChartCard({ title, subtitle, table, aside, children, className = '' }) {
  const [asTable, setAsTable] = useState(false);
  useEffect(() => setAsTable(false), [title]);
  return (
    <section className={`card chart-card ${className}`}>
      <div className="chart-head">
        <div>
          <h2 className="card-title">{title}</h2>
          {subtitle && <p className="chart-sub">{subtitle}</p>}
        </div>
        <div className="chart-tools">
          {aside}
          {table && (
            <button type="button" className="link-btn" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>
              {asTable ? 'Chart' : 'Table'}
            </button>
          )}
        </div>
      </div>
      {asTable && table ? (
        <div className="table-wrap flush chart-table">
          <table>
            <thead>
              <tr>
                {table.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </section>
  );
}
