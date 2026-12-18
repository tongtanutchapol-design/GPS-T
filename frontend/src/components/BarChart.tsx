import { useState } from 'react';

export interface Bar { key: string; label: string; value: number; display: string }

/** Single-series SVG bar chart: one hue, thin bars with 2px gaps, rounded data ends on the
 *  baseline, recessive grid, a hover/focus tooltip per bar and a table view for accessibility. */
export function BarChart({ bars, title, unit, height = 180 }: { bars: Bar[]; title: string; unit: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const W = 640;
  const pad = { top: 12, right: 8, bottom: 22, left: 44 };
  const max = Math.max(1, ...bars.map((b) => b.value));
  const nice = niceMax(max);
  const plotW = W - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const slot = plotW / Math.max(1, bars.length);
  const barW = Math.max(2, slot - 2);
  const y = (v: number) => pad.top + plotH - (v / nice) * plotH;
  const ticks = [0, nice / 2, nice];
  const labelEvery = Math.ceil(bars.length / 8);

  return (
    <figure className="mb-0">
      <div className="d-flex justify-content-between align-items-center mb-1">
        <figcaption className="fw-semibold">{title}</figcaption>
        <button className="btn btn-link btn-sm p-0 no-print" onClick={() => setTable(!table)}>{table ? 'ดูกราฟ' : 'ดูเป็นตาราง'}</button>
      </div>
      {table ? (
        <div className="table-responsive" style={{ maxHeight: height + 40 }}>
          <table className="table table-sm mb-0">
            <thead><tr><th>ช่วง</th><th className="text-end">{unit}</th></tr></thead>
            <tbody>{bars.map((b) => <tr key={b.key}><td>{b.label}</td><td className="text-end num">{b.display}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="position-relative">
          <svg viewBox={`0 0 ${W} ${height}`} width="100%" role="img" aria-label={`${title} (${unit})`} onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line className="chart-grid" x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} />
                <text className="chart-axis" x={pad.left - 6} y={y(t) + 4} textAnchor="end">{compact(t)}</text>
              </g>
            ))}
            {bars.map((b, i) => {
              const x = pad.left + i * slot + 1;
              const h = Math.max(0, y(0) - y(b.value));
              return (
                <g key={b.key}>
                  {/* hit target taller than the mark */}
                  <rect x={pad.left + i * slot} y={pad.top} width={slot} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} />
                  {h > 0 && (
                    <path
                      className="chart-bar"
                      d={roundedTop(x, y(b.value), barW, h, Math.min(4, barW / 2, h))}
                      tabIndex={0}
                      aria-label={`${b.label}: ${b.display}`}
                      onFocus={() => setHover(i)}
                      onBlur={() => setHover(null)}
                      onMouseEnter={() => setHover(i)}
                    />
                  )}
                  {i % labelEvery === 0 && (
                    <text className="chart-axis" x={x + barW / 2} y={height - 6} textAnchor="middle">{b.label}</text>
                  )}
                </g>
              );
            })}
          </svg>
          {hover !== null && bars[hover] && (
            <div
              className="position-absolute bg-body border rounded px-2 py-1 small shadow-sm pe-none"
              style={{ left: `${((pad.left + hover * slot + slot / 2) / W) * 100}%`, top: 0, transform: 'translateX(-50%)', whiteSpace: 'nowrap' }}
            >
              <div className="text-secondary">{bars[hover].label}</div>
              <div className="fw-semibold num">{bars[hover].display}</div>
            </div>
          )}
          {bars.every((b) => b.value === 0) && <div className="position-absolute top-50 start-50 translate-middle small text-secondary">ยังไม่มีข้อมูลในช่วงนี้</div>}
        </div>
      )}
    </figure>
  );
}

function roundedTop(x: number, top: number, w: number, h: number, r: number) {
  return `M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${top + h} Z`;
}

function niceMax(v: number) {
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((n) => n >= v) ?? v;
}

const compact = (v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : `${+v.toFixed(1)}`);
