import { useEffect, useState } from 'react';
import { SPEED_EVENT, internetMbps, isLive, measuredAt, samples, setLive } from '../chain/netspeed';

export function SpeedCard() {
  const [live, setOn] = useState(true);
  const [, redraw] = useState(0);
  useEffect(() => {
    const sync = () => redraw(n => n + 1);
    window.addEventListener(SPEED_EVENT, sync);
    const clock = setInterval(sync, 1000);
    if (!isLive()) setLive(true);
    return () => { window.removeEventListener(SPEED_EVENT, sync); clearInterval(clock); };
  }, []);
  const mbps = internetMbps();
  const age = measuredAt ? Math.max(0, Math.round((Date.now() - measuredAt) / 1000)) : null;
  const top = Math.max(1, ...samples);
  const line = samples.map((v, i) => `${(i / Math.max(1, samples.length - 1)) * 200},${38 - (v / top) * 34}`).join(' ');
  const toggle = () => { setLive(!live); setOn(!live); };
  return (
    <div className="glass-card rounded-2xl border border-white/10 p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="text-sm font-bold text-white">
          <span className={`inline-block w-2 h-2 rounded-full mr-2 ${live ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
          Your internet: {!navigator.onLine ? 'offline' : mbps ? `${mbps.toFixed(1)} Mbps` : 'measuring…'}
        </div>
        <div className="text-xs text-slate-400">
          {live ? 'Live' : 'Paused'}{age !== null ? ` · measured ${age}s ago` : ''} · fleet speed = this + miner speed and bonuses
        </div>
      </div>
      {samples.length > 1 && (
        <svg viewBox="0 0 200 40" preserveAspectRatio="none" className="h-10 flex-1 min-w-[120px] max-w-xs">
          <polyline points={line} fill="none" stroke="#34d399" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      <button onClick={toggle} className="px-4 py-2 rounded-xl bg-white/10 text-white text-xs font-black">{live ? 'Pause' : 'Go live'}</button>
    </div>
  );
}
