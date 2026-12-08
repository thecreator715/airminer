import { useEffect, useState } from 'react';
import { CHAIN } from '../chain/config';
import { GPU_EVENT, GPU_MAX_BONUS, GPU_PRICE, LEVELS, Level, gpu, gpuMbps, gpuSupported, startGpu, stopGpu } from '../chain/gpu';
import { buyGpu, gpuToken } from '../chain/gpuBuy';
import { payoutsReady } from '../chain/payout';
import './gpu.css';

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
  const line = gpu.samples.map((v, i) => `${(i / Math.max(1, gpu.samples.length - 1)) * 300},${86 - (v / top) * 78}`).join(' ');
  const zeros = gpu.best === 0xffffffff ? 0 : Math.clz32(gpu.best);

  return (
    <section className="gx">
      <header>
        <div>
          <h3>GPU Miner</h3>
          <p>Real SHA-256 work on this device's graphics chip, metered live. Every 1 MH/s adds 1 hash to your active miners, up to {GPU_MAX_BONUS}.</p>
        </div>
        <div className="gx-chips">
          <span className={gpu.running ? 'on' : ''}>{gpu.running ? 'Hashing' : gpu.starting ? 'Starting' : 'Idle'}</span>
          <span className={gpu.verified ? 'on' : ''}>{gpu.verified ? 'Self-test passed' : 'Self-test on start'}</span>
          <span className={owned ? 'on' : ''}>{owned ? 'NFT owned' : `${GPU_PRICE} ${CHAIN.native} one time`}</span>
        </div>
      </header>

      <div className="gx-main">
        <div className="gx-gauge">
          <svg viewBox="0 0 220 200" role="img" aria-label={`GPU bonus ${bonus} hashes per second`}>
            <defs><linearGradient id="gxg" x1="0" x2="1"><stop offset="0" stopColor="#a855f7" /><stop offset="1" stopColor="#22d3ee" /></linearGradient></defs>
            <g transform="rotate(135 110 110)" fill="none" strokeWidth="14" strokeLinecap="round">
              <circle cx="110" cy="110" r="90" stroke="rgba(148,163,184,.14)" strokeDasharray={`${arc} 999`} />
              {fill > 0 && <circle cx="110" cy="110" r="90" stroke="url(#gxg)" strokeDasharray={`${arc * fill} 999`} style={{ transition: 'stroke-dasharray .8s', filter: 'drop-shadow(0 0 8px #a855f7)' }} />}
            </g>
            <text x="110" y="108" textAnchor="middle" fontSize="38">{gpu.running ? hr(gpu.rate).split(' ')[0] : '0'}</text>
            <text x="110" y="130" textAnchor="middle" fontSize="12" style={{ fill: '#94a3b8' }}>{gpu.running ? hr(gpu.rate).split(' ')[1] : 'MH/s'}</text>
            <text x="110" y="170" textAnchor="middle" fontSize="16" style={{ fill: '#67e8f9' }}>+{bonus.toFixed(1)} hash</text>
          </svg>
        </div>

        <div className="gx-side">
          <div className="gx-kpis">
            <div><small>Graphics chip</small><b title={gpu.adapter}>{gpu.adapter || (gpuSupported() ? 'Detected on start' : 'No WebGPU')}</b></div>
            <div><small>Peak</small><b>{gpu.peak ? hr(gpu.peak) : '—'}</b></div>
            <div><small>Hashes done</small><b>{gpu.hashes ? big(gpu.hashes) : '—'}</b></div>
            <div><small>Best share</small><b>{zeros ? `${zeros} zero bits` : '—'}</b></div>
            <div><small>Uptime</small><b>{gpu.running ? up(Date.now() - gpu.since) : '—'}</b></div>
            <div><small>Miners boosted</small><b>{activeMiners}</b></div>
          </div>
          <svg className="gx-graph" viewBox="0 0 300 90" preserveAspectRatio="none">
            {gpu.samples.length > 1 && <>
              <polygon points={`0,90 ${line} 300,90`} fill="rgba(168,85,247,.18)" />
              <polyline points={line} fill="none" stroke="#67e8f9" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
            </>}
          </svg>
          <div className="gx-row">
            {owned ? (
              <button className="go" disabled={!gpuSupported() || gpu.starting} onClick={() => (gpu.running ? stopGpu() : startGpu())}>
                {gpu.running ? 'Stop GPU' : gpu.starting ? 'Starting…' : 'Start GPU'}
              </button>
            ) : (
              <button className="go" disabled={busy || !seed || !ready || owned === undefined || !gpuSupported()} onClick={buy}>
                {busy ? 'Working…' : armed ? `Confirm: send ${GPU_PRICE} ${CHAIN.native}` : `Get GPU Miner · ${GPU_PRICE} ${CHAIN.native}`}
              </button>
            )}
            {(Object.keys(LEVELS) as Level[]).map(l => (
              <button key={l} data-on={gpu.level === l} onClick={() => { gpu.level = l; redraw(n => n + 1); }}>{l}</button>
            ))}
          </div>
          <p>
            {!owned && !ready && `Buying is switched off until payouts are running. `}
            {owned && !activeMiners && 'Start at least one miner: the GPU boosts miners, it does not earn on its own. '}
            It works only while this page is open and visible, and uses more power and battery.
          </p>
          {(error || gpu.error) && <p className="err">{error || gpu.error}</p>}
        </div>
      </div>
    </section>
  );
}
