import { useId, useState } from 'react';
import './rewardChart.css';

export interface Series { name: string; from: string; to: string; values: number[] }

const fmt = (n: number) => n >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 1 }) : n.toFixed(n >= 1 ? 3 : 6);
export const COLORS = {
  native: { from: '#818cf8', to: '#f8fafc' },
  air: { from: '#10b981', to: '#a3e635' },
  stable: { from: '#38bdf8', to: '#c084fc' },
};

/** Smooth line that never overshoots the data (monotone cubic), so a rise is never drawn as a dip. */
function curve(p: [number, number][]) {
  if (p.length < 2) return '';
  const slope = p.slice(1).map((q, i) => (q[1] - p[i][1]) / Math.max(1e-6, q[0] - p[i][0]));
  const tan = p.map((_, i) => {
    const a = slope[i - 1] ?? slope[i], b = slope[i] ?? slope[i - 1];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return p.slice(1).reduce((d, q, i) => {
    const h = (q[0] - p[i][0]) / 3;
    return `${d}C${p[i][0] + h},${p[i][1] + tan[i] * h} ${q[0] - h},${q[1] - tan[i + 1] * h} ${q[0]},${q[1]}`;
  }, `M${p[0][0]},${p[0][1]}`);
}

/** Gradient line chart of rewards. Coins differ hugely in size, so each line has its own scale. */
export function RewardChart({ times, series, label, foot, height = 150, compact, fit }: {
  times: number[]; series: Series[]; label: (t: number) => string; foot: string; height?: number; compact?: boolean; /** Zoom to the data's own range instead of starting at zero. */ fit?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [hover, setHover] = useState<number | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const start = times[0] ?? 0;
  const end = times[times.length - 1] ?? start;
  const span = Math.max(1, end - start);
  const x = (t: number) => ((t - start) / span) * 300;
  const at = hover !== null && hover < times.length ? hover : times.length - 1;
  const lines = series.map((s, k) => {
    const max = Math.max(0, ...s.values);
    const min = Math.min(max, ...s.values);
    // A small offset keeps lines that rise together from hiding each other.
    const pts = times.map((t, i) => [x(t), 112 - (max <= 0 ? 0 : fit && max > min ? .08 + .92 * (s.values[i] - min) / (max - min) : s.values[i] / max) * (104 - k * 13)] as [number, number]);
    return { ...s, k, max, pts, path: curve(pts), show: !off.includes(s.name) && max > 0 && times.length > 1 };
  });

  const move = (e: any) => {
    const box = e.currentTarget.getBoundingClientRect();
    const t = start + ((e.clientX - box.left) / box.width) * span;
    let best = 0;
    times.forEach((v, i) => { if (Math.abs(v - t) < Math.abs(times[best] - t)) best = i; });
    setHover(best);
  };

  return (
    <div className={compact ? 'rc compact' : 'rc'}>
      <div className="rc-keys">
        {lines.map(s => (
          <button type="button" key={s.name} aria-pressed={!off.includes(s.name)} title={`Show or hide ${s.name}`}
            onClick={() => setOff(o => o.includes(s.name) ? o.filter(n => n !== s.name) : [...o, s.name])}
            style={{ '--from': s.from, '--to': s.to } as any}>
            <small><i />{s.name}</small>
            <b>{times.length ? fmt(s.values[at]) : '—'}</b>
            <em>peak {fmt(s.max)}</em>
          </button>
        ))}
      </div>
      <div className="rc-plot" style={{ height }} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
        <svg viewBox="0 0 300 120" preserveAspectRatio="none" role="img" aria-label={foot}>
          <defs>
            {lines.map(s => (
              <g key={s.name}>
                <linearGradient id={`${uid}l${s.k}`} gradientUnits="userSpaceOnUse" x1="0" x2="300" y1="0" y2="0"><stop offset="0" stopColor={s.from} /><stop offset="1" stopColor={s.to} /></linearGradient>
                <linearGradient id={`${uid}a${s.k}`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="112"><stop offset="0" stopColor={s.from} stopOpacity=".34" /><stop offset="1" stopColor={s.from} stopOpacity="0" /></linearGradient>
              </g>
            ))}
          </defs>
          {[8, 34, 60, 86, 112].map(y => <line key={y} x1="0" x2="300" y1={y} y2={y} className="grid" />)}
          {[75, 150, 225].map(v => <line key={v} y1="0" y2="120" x1={v} x2={v} className="grid" />)}
          {lines.filter(s => s.show).map(s => (
            <g key={s.name}>
              <path d={`${s.path}L300,112L0,112Z`} fill={`url(#${uid}a${s.k})`} />
              <path d={s.path} className="glow" stroke={`url(#${uid}l${s.k})`} />
              <path d={s.path} className="line" stroke={`url(#${uid}l${s.k})`} />
            </g>
          ))}
          {hover !== null && times.length > 1 && <line className="cross" x1={x(times[at])} x2={x(times[at])} y1="0" y2="120" />}
        </svg>
        {lines.filter(s => s.show).map(s => (
          <i key={s.name} className={hover === null ? 'rc-dot live' : 'rc-dot'} style={{ left: `${s.pts[at][0] / 3}%`, top: `${s.pts[at][1] / 1.2}%`, background: s.to, color: s.from }} />
        ))}
        {!lines.some(s => s.max > 0) && <p>No rewards recorded in this period yet.</p>}
      </div>
      <div className="rc-axis">
        <span>{times.length ? label(start) : ''}</span>
        <span>{hover !== null && times.length ? label(times[at]) : foot}</span>
        <span>{times.length ? label(end) : ''}</span>
      </div>
    </div>
  );
}
