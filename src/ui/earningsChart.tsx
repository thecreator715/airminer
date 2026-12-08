import { useState } from 'react';
import { CHAIN, IS_LUMA } from '../chain/config';
import { todaySeries } from '../chain/earnings';

const fmt = (n: number) => n >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 1 }) : n.toFixed(6);
const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Stock-style chart of today's earnings. The coins differ hugely in size, so each line has its own scale. */
export function EarningsChart({ id, height = 96 }: { id: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const pts = todaySeries(id);
  const series = [
    { i: 1, name: CHAIN.native, color: '#e2e8f0' },
    ...(IS_LUMA ? [] : [{ i: 2, name: 'AIR', color: '#34d399' }]),
    { i: 3, name: CHAIN.stable, color: '#60a5fa' },
  ];
  const start = pts[0]?.[0] ?? Date.now();
  const end = pts[pts.length - 1]?.[0] ?? start;
  const span = Math.max(1, end - start);
  const x = (t: number) => ((t - start) / span) * 300;
  const shown = pts.length ? pts[hover ?? pts.length - 1] : null;
  const hours = span / 3600000;

  const move = (e: any) => {
    const box = e.currentTarget.getBoundingClientRect();
    const t = start + ((e.clientX - box.left) / box.width) * span;
    let best = 0;
    pts.forEach((p, n) => { if (Math.abs(p[0] - t) < Math.abs(pts[best][0] - t)) best = n; });
    setHover(best);
  };

  return (
    <div className="mc-chart">
      <div className="mc-quotes">
        {series.map(s => (
          <div key={s.name}>
            <small><i style={{ background: s.color }} />{s.name}</small>
            <b style={{ color: s.color }}>{shown ? fmt(shown[s.i]) : '—'}</b>
            <em>{shown && hours > 0.02 ? `▲ ${fmt(pts[pts.length - 1][s.i] / hours)}/h` : '—'}</em>
          </div>
        ))}
      </div>
      <svg viewBox="0 0 300 100" preserveAspectRatio="none" style={{ height }} onPointerMove={move} onPointerLeave={() => setHover(null)}>
        {[8, 36, 64, 92].map(y => <line key={y} x1="0" x2="300" y1={y} y2={y} className="grid" />)}
        {pts.length > 1 && series.map((s, k) => {
          const max = Math.max(...pts.map(p => p[s.i]));
          if (max <= 0) return null;
          // A small offset keeps lines that rise together from hiding each other.
          const line = pts.map(p => `${x(p[0])},${92 - (p[s.i] / max) * (84 - k * 12)}`).join(' ');
          return <g key={s.name}>
            <polygon points={`0,92 ${line} 300,92`} fill={s.color} opacity=".07" />
            <polyline points={line} fill="none" stroke={s.color} strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
          </g>;
        })}
        {hover !== null && pts[hover] && <line x1={x(pts[hover][0])} x2={x(pts[hover][0])} y1="0" y2="100" className="cross" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="mc-axis">
        <span>{hm(start)}</span>
        <span>{hover !== null && shown ? `At ${hm(shown[0])}` : 'Earned today · each coin on its own scale'}</span>
        <span>{hm(end)}</span>
      </div>
    </div>
  );
}
