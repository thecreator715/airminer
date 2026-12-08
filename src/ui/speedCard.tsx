import { useEffect, useState } from 'react';
import { SPEED_EVENT, internetMbps, measureSpeed } from '../chain/netspeed';

export function SpeedCard() {
  const [mbps, setMbps] = useState(internetMbps);
  const [busy, setBusy] = useState(false);
  const test = async () => { setBusy(true); setMbps(await measureSpeed()); setBusy(false); };
  useEffect(() => {
    const sync = () => setMbps(internetMbps());
    window.addEventListener(SPEED_EVENT, sync);
    test();
    const timer = setInterval(() => { if (!document.hidden) measureSpeed(); }, 30 * 60 * 1000);
    return () => { window.removeEventListener(SPEED_EVENT, sync); clearInterval(timer); };
  }, []);
  return (
    <div className="glass-card rounded-2xl border border-white/10 p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="text-sm font-bold text-white">Your internet: {busy ? 'testing…' : mbps ? `${mbps.toFixed(1)} Mbps` : 'not measured'}</div>
        <div className="text-xs text-slate-400">Fleet speed = this connection + each miner's speed and bonuses.</div>
      </div>
      <button onClick={test} disabled={busy} className="px-4 py-2 rounded-xl bg-white/10 text-white text-xs font-black disabled:opacity-40">Test again</button>
    </div>
  );
}
