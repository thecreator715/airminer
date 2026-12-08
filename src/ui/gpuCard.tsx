import { useEffect, useState } from 'react';
import { CHAIN } from '../chain/config';
import { GPU_EVENT, GPU_MAX_BONUS, GPU_PRICE, LEVELS, Level, gpu, gpuMbps, gpuSupported, startGpu, stopGpu } from '../chain/gpu';
import { buyGpu, gpuToken } from '../chain/gpuBuy';
import { payoutsReady } from '../chain/payout';
import { Hero } from './deck';

const hr = (h: number) => h >= 1e9 ? `${(h / 1e9).toFixed(2)} GH/s` : h >= 1e6 ? `${(h / 1e6).toFixed(1)} MH/s` : `${(h / 1e3).toFixed(0)} kH/s`;
const big = (n: number) => n >= 1e12 ? `${(n / 1e12).toFixed(2)} T` : n >= 1e9 ? `${(n / 1e9).toFixed(2)} B` : `${(n / 1e6).toFixed(1)} M`;
const up = (ms: number) => [ms / 3600000, (ms % 3600000) / 60000, (ms % 60000) / 1000].map(n => String(Math.floor(n)).padStart(2, '0')).join(':');

export function GpuMiner({ address, seed, activeMiners }: { address?: string; seed?: string; activeMiners: number }) {
  const [, redraw] = useState(0);
  const [owned, setOwned] = useState<string | null | undefined>(undefined);
  const [ready, setReady] = useState(false);
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const f = () => redraw(n => n + 1);
    window.addEventListener(GPU_EVENT, f);
    payoutsReady().then(setReady);
    return () => window.removeEventListener(GPU_EVENT, f);
  }, []);
  useEffect(() => {
    let alive = true;
    setOwned(undefined); setArmed(false); setError('');
    if (address) gpuToken(address).then(t => alive && setOwned(t)).catch(() => alive && setError('Could not read this wallet from the ledger.'));
    // The GPU belongs to one wallet: switching wallets stops it.
    const last = sessionStorage.getItem('airminer_gpu_wallet');
    if (address && last && last !== address) stopGpu();
    if (address) sessionStorage.setItem('airminer_gpu_wallet', address);
    return () => { alive = false; };
  }, [address]);

  const buy = async () => {
    if (!armed) return setArmed(true);
    setBusy(true); setError('');
    try { setOwned(await buyGpu(seed!)); } catch (e: any) { setError(e.message); }
    setBusy(false); setArmed(false);
  };

  const bonus = gpuMbps();
  const arc = 2 * Math.PI * 90 * 0.75;
  const fill = Math.min(1, bonus / GPU_MAX_BONUS);
  const top = Math.max(1, ...gpu.samples);
  const line = gpu.samples.map((v, i) => `${(i / Math.max(1, gpu.samples.length - 1)) * 300},${140 - (v / top) * 128}`).join(' ');
  const zeros = gpu.best === 0xffffffff ? 0 : Math.clz32(gpu.best);
  const lit = Math.round(LEVELS[gpu.level] * 100);
  const [num, unit] = gpu.running ? hr(gpu.rate).split(' ') : ['0', 'MH/s'];

  return (
    <>
      <Hero eyebrow={gpu.running ? 'Hashing now' : gpu.starting ? 'Starting' : 'Rig idle'} title="Your mining rig"
        text={`Real SHA-256 work on this device's graphics chip, metered live. Every 1 MH/s adds 1 hash to your active miners, up to ${GPU_MAX_BONUS}.`}
        big={`+${bonus.toFixed(1)}`} unit="hash added to your miners"
        art={
          // Illustration of the power level: that share of the cells lights while the GPU works.
          <div className="dk-die" data-on={gpu.running} aria-hidden>
            {Array.from({ length: 100 }, (_, i) => <i key={i} className={(i * 37) % 100 < lit ? 'lit' : ''} style={{ animationDelay: `${(i % 11) * 90}ms` }} />)}
          </div>
        }
        metrics={[
          { label: 'Graphics chip', value: gpu.adapter || (gpuSupported() ? 'Found on start' : 'No WebGPU') },
          { label: 'Self-test', value: gpu.verified ? 'Passed' : 'On start' },
          { label: 'Ownership', value: owned ? 'NFT owned' : `${GPU_PRICE} ${CHAIN.native}`, note: owned ? undefined : 'one time' },
          { label: 'Miners boosted', value: String(activeMiners) },
        ]} />

      <section className="dk-surface dk-panel">
        <div className="dk-console">
          <svg className="dk-gauge" viewBox="0 0 220 200" role="img" aria-label={`${num} ${unit}`}>
            <defs><linearGradient id="dkg" x1="0" x2="1"><stop offset="0" stopColor="#a855f7" /><stop offset="1" stopColor="#22d3ee" /></linearGradient></defs>
            <circle cx="110" cy="110" r="74" fill="none" stroke="rgba(148,163,184,.18)" strokeWidth="5" strokeDasharray="1.5 8.2" />
            <g transform="rotate(135 110 110)" fill="none" strokeWidth="13" strokeLinecap="round">
              <circle cx="110" cy="110" r="90" stroke="rgba(148,163,184,.13)" strokeDasharray={`${arc} 999`} />
              {fill > 0 && <circle cx="110" cy="110" r="90" stroke="url(#dkg)" strokeDasharray={`${arc * fill} 999`} style={{ transition: 'stroke-dasharray .8s', filter: 'drop-shadow(0 0 9px #a855f7)' }} />}
            </g>
            <text x="110" y="112" textAnchor="middle" fontSize="42">{num}</text>
            <text x="110" y="136" textAnchor="middle" fontSize="12" style={{ fill: '#94a3b8' }}>{unit}</text>
            <text x="110" y="184" textAnchor="middle" fontSize="11" style={{ fill: '#67e8f9' }}>{Math.round(fill * 100)}% of max boost</text>
          </svg>
          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="dk-scope">
              <div><span>Hash rate, last 60 s</span><span>{gpu.samples.length > 1 ? `top ${hr(top)}` : 'waiting'}</span></div>
              <svg viewBox="0 0 300 140" preserveAspectRatio="none">
                {[35, 70, 105].map(y => <line key={y} x1="0" x2="300" y1={y} y2={y} stroke="rgba(148,163,184,.12)" vectorEffect="non-scaling-stroke" />)}
                {gpu.samples.length > 1 && <>
                  <polygon points={`0,140 ${line} 300,140`} fill="rgba(168,85,247,.2)" />
                  <polyline points={line} fill="none" stroke="#67e8f9" strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
                </>}
              </svg>
            </div>
            <div className="dk-tiles">
              <div className="dk-tile"><small>Peak</small><b>{gpu.peak ? hr(gpu.peak) : '—'}</b></div>
              <div className="dk-tile"><small>Hashes</small><b>{gpu.hashes ? big(gpu.hashes) : '—'}</b></div>
              <div className="dk-tile"><small>Best share</small><b>{zeros ? `${zeros} zero bits` : '—'}</b></div>
              <div className="dk-tile"><small>Uptime</small><b>{gpu.running ? up(Date.now() - gpu.since) : '—'}</b></div>
            </div>
            <div className="dk-seg" aria-label="Power level">
              {(Object.keys(LEVELS) as Level[]).map(l => (
                <button key={l} type="button" aria-pressed={gpu.level === l} className={gpu.level === l ? 'on' : ''} onClick={() => { gpu.level = l; redraw(n => n + 1); }}>{l}<i>{Math.round(LEVELS[l] * 100)}%</i></button>
              ))}
            </div>
            <div className="dk-seg" aria-label="Auto stop">
              {[0, 15, 60, 240].map(m => (
                <button key={m} type="button" aria-pressed={gpu.limit === m} className={gpu.limit === m ? 'on' : ''} onClick={() => { gpu.limit = m; redraw(n => n + 1); }}>{!m ? 'No auto stop' : m < 60 ? `${m} min` : `${m / 60} h`}</button>
              ))}
            </div>
            {owned ? (
              <button type="button" className={`dk-btn wide ${gpu.running ? 'warn' : 'go'}`} disabled={!gpuSupported() || gpu.starting} onClick={() => (gpu.running ? stopGpu() : startGpu())}>
                {gpu.running ? 'Stop GPU' : gpu.starting ? 'Starting…' : 'Start GPU'}
              </button>
            ) : (
              <button type="button" className="dk-btn go wide" disabled={busy || !seed || !ready || owned === undefined || !gpuSupported()} onClick={buy}>
                {busy ? 'Working…' : armed ? `Confirm: send ${GPU_PRICE} ${CHAIN.native}` : `Get GPU Miner · ${GPU_PRICE} ${CHAIN.native}`}
              </button>
            )}
            <p>
              {!owned && !ready && 'Buying is switched off until payouts are running. '}
              {owned && !activeMiners && 'Start at least one miner: the GPU boosts miners, it does not earn on its own. '}
              It works only while this page is open and visible, and uses more power and battery.
            </p>
            {(error || gpu.error) && <p className="dk-note">{error || gpu.error}</p>}
          </div>
        </div>
      </section>
    </>
  );
}
