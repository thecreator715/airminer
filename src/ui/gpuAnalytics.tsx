import { useState } from 'react';
import { BarChart3, Calculator, Download, History, SlidersHorizontal } from 'lucide-react';
import { CHAIN, IS_LUMA } from '../chain/config';
import { dayKey, gpu, gpuLog, gpuMbps, gpuTotals, GPU_MAX_BONUS, LEVELS, Level } from '../chain/gpu';
import { HASH_PER_MBPS } from '../chain/speed';
import { RewardChart } from './rewardChart';
import './nodeCenter.css';

const TABS = [['history', 'History', BarChart3], ['sessions', 'Sessions', History], ['levels', 'Power levels', SlidersHorizontal], ['estimate', 'Estimator', Calculator]] as const;
const big = (n: number) => n >= 1e12 ? `${(n / 1e12).toFixed(2)} T` : n >= 1e9 ? `${(n / 1e9).toFixed(2)} B` : `${(n / 1e6).toFixed(1)} M`;
const mhs = (h: number, ms: number) => ms > 0 ? h / (ms / 1000) / 1e6 : 0;
const mins = (ms: number) => ms >= 3600000 ? `${(ms / 3600000).toFixed(2)} h` : `${(ms / 60000).toFixed(1)} min`;
const num = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n >= 100 ? 0 : n >= 1 ? 2 : 6 });
const date = (t: number) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
const Kpi = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <div className="nc-kpi"><small>{label}</small><b title={value}>{value}</b>{note && <em>{note}</em>}</div>
);

/** Everything here is measured on this device. The parent redraws it as the GPU reports. */
export function GpuAnalytics({ rate, activeMiners }: { rate: number; activeMiners: number }) {
  const [tab, setTab] = useState('history');
  const [range, setRange] = useState(14);
  const [speed, setSpeed] = useState<number | null>(null);
  const [hours, setHours] = useState(8);
  const log = gpuLog(), total = gpuTotals();
  const series = Array.from({ length: range }, (_, i) => {
    const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (range - 1 - i));
    return { time: d.getTime(), ...(log.days[dayKey(d.getTime())] || { hashes: 0, ms: 0, peak: 0 }) };
  });
  const sum = (k: 'hashes' | 'ms') => series.reduce((a, d) => a + d[k], 0);
  const measured = Math.min(GPU_MAX_BONUS, gpuMbps() || mhs(total.hashes, total.ms));
  const bonus = speed ?? Math.round(measured);
  const perHour = bonus * HASH_PER_MBPS * rate * 3600;
  const top = Math.max(1, ...(Object.keys(LEVELS) as Level[]).map(l => mhs(log.levels[l]?.hashes || 0, log.levels[l]?.ms || 0)));

  const exportCsv = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([[['started', 'seconds', 'hashes', 'average_mhs', 'peak_mhs', 'level', 'best_zero_bits'],
      ...log.sessions.map(s => [new Date(s.start).toISOString(), Math.round(s.ms / 1000), s.hashes, mhs(s.hashes, s.ms).toFixed(2), (s.peak / 1e6).toFixed(2), s.level, s.bits])].map(r => r.join(',')).join('\n')], { type: 'text/csv' }));
    a.download = 'airminer-gpu-sessions.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section className="dk-surface nc-main">
      <header><div><small>GPU Miner 2.0</small><h3>Rig analytics</h3></div><span className="nc-live"><i />{gpu.running ? 'Recording' : 'Saved on this device'}</span></header>
      <div className="nc-kpis six">
        <Kpi label="Lifetime hashes" value={big(total.hashes)} />
        <Kpi label="Time hashing" value={mins(total.ms)} />
        <Kpi label="Average rate" value={`${mhs(total.hashes, total.ms).toFixed(1)} MH/s`} />
        <Kpi label="Best rate" value={`${(total.peak / 1e6).toFixed(1)} MH/s`} />
        <Kpi label="Sessions" value={String(total.sessions)} note={total.last ? `last ${date(total.last)}` : 'never run'} />
        <Kpi label="Best share" value={`${Math.max(0, ...log.sessions.map(s => s.bits))} bits`} note="leading zeros" />
      </div>
      <div className="dk-seg" role="tablist">
        {TABS.map(([id, label, Icon]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}><Icon size={12} />{label}</button>)}
      </div>

      {tab === 'history' && <>
        <div className="nc-range">{[7, 14, 30, 90].map(r => <button type="button" key={r} className={range === r ? 'on' : ''} onClick={() => setRange(r)}>{r}D</button>)}</div>
        <div className="nc-kpis">
          <Kpi label={`Hashes, ${range} days`} value={big(sum('hashes'))} />
          <Kpi label="Time" value={mins(sum('ms'))} />
          <Kpi label="Days used" value={String(series.filter(d => d.ms > 0).length)} />
        </div>
        <RewardChart times={series.map(d => d.time)} label={date} foot="Per day · own scales" height={220} series={[
          { name: 'Avg MH/s', from: '#a855f7', to: '#22d3ee', values: series.map(d => mhs(d.hashes, d.ms)) },
          { name: 'Peak MH/s', from: '#f472b6', to: '#fbbf24', values: series.map(d => d.peak / 1e6) },
          { name: 'Hours', from: '#34d399', to: '#a3e635', values: series.map(d => d.ms / 3600000) },
        ]} />
      </>}

      {tab === 'sessions' && (log.sessions.length ? <>
        <div className="nc-table"><table>
          <thead><tr><th>Started</th><th>Length</th><th>Hashes</th><th>Average</th><th>Peak</th><th>Level</th><th>Best share</th></tr></thead>
          <tbody>{log.sessions.slice(0, 25).map(s => <tr key={s.start}><td>{new Date(s.start).toLocaleString()}</td><td>{mins(s.ms)}</td><td>{big(s.hashes)}</td><td>{mhs(s.hashes, s.ms).toFixed(1)} MH/s</td><td>{(s.peak / 1e6).toFixed(1)}</td><td>{s.level}</td><td>{s.bits} bits</td></tr>)}</tbody>
        </table></div>
        <button type="button" className="dk-btn" onClick={exportCsv}><Download size={12} />Export CSV</button>
      </> : <p className="nc-note">No sessions recorded yet. Start the GPU and each run appears here.</p>)}

      {tab === 'levels' && <>
        <div className="nc-sliders">
          {(Object.keys(LEVELS) as Level[]).map(l => {
            const v = log.levels[l], avg = mhs(v?.hashes || 0, v?.ms || 0);
            return (
              <div key={l} className="nc-kpi">
                <small>{l} · {Math.round(LEVELS[l] * 100)}% duty</small>
                <b>{v ? `${avg.toFixed(1)} MH/s` : 'Not measured'}</b>
                <div className="dk-meter"><i style={{ width: `${(avg / top) * 100}%` }} /></div>
                <em>{v ? `${mins(v.ms)} · ${big(v.hashes)} hashes` : 'Run at this level to measure it'}</em>
              </div>
            );
          })}
        </div>
        <p className="nc-note">Higher levels hash faster and draw more power. Phones and laptops may slow down when warm.</p>
      </>}

      {tab === 'estimate' && <>
        <div className="nc-sliders">
          <label className="nc-slider"><span>GPU rate<b>{bonus} MH/s</b></span><input type="range" min={0} max={GPU_MAX_BONUS} value={bonus} onChange={e => setSpeed(Number(e.target.value))} /></label>
          <label className="nc-slider"><span>Hours a day<b>{hours}</b></span><input type="range" min={1} max={24} value={hours} onChange={e => setHours(Number(e.target.value))} /></label>
        </div>
        <div className="nc-table"><table>
          <thead><tr><th>Added by the GPU</th><th>{CHAIN.native}</th>{!IS_LUMA && <th>AIR</th>}</tr></thead>
          <tbody>{([['Per day', 1], ['Per week', 7], ['Per 30 days', 30], ['Per year', 365]] as const).map(([n, d]) => <tr key={n}><td>{n}</td><td>{num(perHour * hours * d)}</td>{!IS_LUMA && <td>{num(bonus * 100 / 24 * hours * d)}</td>}</tr>)}</tbody>
        </table></div>
        <p className="nc-note">{activeMiners ? '' : 'You have no active miner, so the GPU would add nothing right now. '}Estimates only, at a 1× miner multiplier (higher multipliers raise the {CHAIN.native} figure). The page must stay open and visible, and payouts have their own limits.</p>
      </>}
    </section>
  );
}
