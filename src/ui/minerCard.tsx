import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Copy, Cpu, Flame, Heart, Pause, Play, Radio, Rocket, Server, Square, Trash2, X, Zap, ArrowUpRight, Maximize2 } from 'lucide-react';
import { CHAIN, IS_LUMA, nodeUrl } from '../chain/config';
import { ChainClient } from '../chain/client';
import { HASH_PER_MBPS } from '../chain/speed';
import './minerCard.css';

export interface CardContext {
  net: number; walletBoost: number; globalTurbo: number; globalNitro: number; turboBonus: number;
  ratePerHash: number; stablePrice: number; stableActive: boolean; fleetMbps: number;
  feeText: string; feePaid: boolean; feeDue: boolean;
}
export interface CardActions {
  status: (s: 'active' | 'paused' | 'stopped') => void;
  collect: (type: 'xrp' | 'air' | 'rlusd' | 'all') => void;
  favorite: () => void; remove: () => void; payFee: () => void; boost: () => void;
  turbo: () => void; nitro: () => void; transfer: () => void; burn: () => void; sellBack: () => void;
}

const KIND: Record<string, { label: string; icon: typeof Cpu; a: string; b: string }> = {
  oracle: { label: 'Oracle Miner', icon: Radio, a: '#a855f7', b: '#22d3ee' },
  'air-node': { label: 'Air Node', icon: Server, a: '#10b981', b: '#38bdf8' },
  platform: { label: 'Platform Miner', icon: Cpu, a: '#3b82f6', b: '#818cf8' },
};
const COOLDOWN = 5 * 60 * 1000;
const clock = (ms: number) => [ms / 3600000, (ms % 3600000) / 60000, (ms % 60000) / 1000].map(n => String(Math.floor(n)).padStart(2, '0')).join(':');
const fmt = (n: number) => n >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : n.toFixed(6);

/** The same speed and reward formula the mining tick uses. */
function stats(m: any, c: CardContext) {
  const now = Date.now();
  const turbo = m.turboUntil > now ? (m.minerType === 'air-node' ? 100 : c.turboBonus) : 0;
  const nitro = m.nitroUntil > now ? (m.nitroBonusMbps || 0) : 0;
  const parts = (m.minerType === 'oracle'
    ? [['Base', 100, '#e2e8f0'], ['Internet', c.net, '#6366f1']]
    : [['Base', 10, '#e2e8f0'], ['Internet', c.net, '#6366f1'], ['Boost', m.boostLevel, '#3b82f6'], ['Wallet', c.walletBoost, '#22d3ee'],
       ['Turbo', turbo + c.globalTurbo, '#f59e0b'], ['Nitro', nitro + c.globalNitro, '#d946ef']]) as [string, number, string][];
  const potential = parts.reduce((a, p) => a + p[1], 0);
  const live = m.status === 'active' ? potential : 0;
  const native = live * HASH_PER_MBPS * c.ratePerHash * (m.minerType === 'oracle' ? 1 : m.multiplier);
  const air = IS_LUMA ? 0 : live * (100 / 86400);
  const stable = c.stableActive ? native * c.stablePrice : 0;
  return { parts, potential, live, native, air, stable, turbo, nitro };
}

export function MinerCard({ miner: m, ctx, act }: { key?: string; miner: any; ctx: CardContext; act: CardActions }) {
  const [open, setOpen] = useState(false);
  const kind = KIND[m.minerType] || KIND.platform;
  const Icon = kind.icon;
  const s = stats(m, ctx);
  const wait = Math.max(0, COOLDOWN - (Date.now() - (m.lastCollectTime || 0)));
  const rewards = [
    { type: 'xrp' as const, unit: CHAIN.native, value: m.accumulatedXrp, perDay: s.native * 86400, color: '#fff' },
    ...(IS_LUMA ? [] : [{ type: 'air' as const, unit: 'AIR', value: m.accumulatedAir || 0, perDay: s.air * 86400, color: '#34d399' }]),
    { type: 'rlusd' as const, unit: CHAIN.stable, value: m.accumulatedRlusd || 0, perDay: s.stable * 86400, color: '#60a5fa' },
  ];
  const cap = Math.max(s.potential, m.minerType === 'oracle' ? 150 : 50);

  return (
    <div className="glass-card mc" style={{ '--a': kind.a, '--b': kind.b } as any} data-status={m.status}
      onClick={e => { if (!(e.target as HTMLElement).closest('button,a')) setOpen(true); }}>
      <div className="mc-head">
        <div className="mc-core" style={{ '--p': `${(s.live / cap) * 100}%` } as any}><Icon size={22} /></div>
        <div className="mc-title">
          <h4>{m.name}{m.isFavorite && <Heart size={12} fill="currentColor" />}</h4>
          <div className="mc-tags">
            <span>{kind.label}</span><span>{m.category === 'free' ? 'Free' : 'Paid'}</span>
            <span className={ctx.feePaid ? 'ok' : 'bad'}>Fee {ctx.feeText}</span>
          </div>
        </div>
        <div className="mc-ctl">
          <div>
            <button title="Start" data-on={m.status === 'active'} onClick={() => act.status('active')}><Play size={12} fill="currentColor" /></button>
            <button title="Pause" data-on={m.status === 'paused'} onClick={() => act.status('paused')}><Pause size={12} fill="currentColor" /></button>
            <button title="Stop" data-on={m.status === 'stopped'} onClick={() => act.status('stopped')}><Square size={12} fill="currentColor" /></button>
          </div>
          <em>{m.status} · x{m.multiplier.toFixed(1)}</em>
        </div>
      </div>

      <div className="mc-rewards">
        {rewards.map(r => (
          <div key={r.unit}>
            <small>Accumulated {r.unit}</small>
            <b style={{ color: r.color }}>{fmt(r.value)}</b>
            <i>+{fmt(r.perDay)} / day</i>
          </div>
        ))}
      </div>

      <div>
        <div className="mc-perf"><span>Performance</span><b>{s.live.toFixed(1)} Mbps · {(s.live * HASH_PER_MBPS).toFixed(1)} H/s</b></div>
        <div className="mc-bar">{s.parts.map(([n, v, col]) => v > 0 && <span key={n} style={{ width: `${(v / cap) * 100}%`, background: col, opacity: s.live ? 1 : .25 }} />)}</div>
        <div className="mc-legend">{s.parts.map(([n, v, col]) => <span key={n}><i style={{ background: col }} />{n} +{v.toFixed(1)}</span>)}</div>
      </div>

      <div className="mc-nft">
        <code title={m.nftTokenId}>{m.nftTokenId ? `${m.nftTokenId.slice(0, 10)}…${m.nftTokenId.slice(-8)}` : 'No NFT recorded'}</code>
        <span>{new Date(m.purchaseDate).toLocaleDateString()}</span>
        <button onClick={() => setOpen(true)}><Maximize2 size={12} /> Full data</button>
      </div>

      <div className="mc-actions">
        <div className="mc-row">
          {rewards.map(r => <button key={r.unit} className="mc-btn" disabled={r.value <= 0 || wait > 0} onClick={() => act.collect(r.type)}>{r.unit}</button>)}
          <button className="mc-btn solid" disabled={rewards.every(r => r.value <= 0) || wait > 0} onClick={() => act.collect('all')}>{wait > 0 ? clock(wait) : 'Collect all'}</button>
        </div>
        {m.minerType !== 'oracle' && (
          <div className="mc-row">
            {m.minerType !== 'air-node' && <button className="mc-btn boost" disabled={m.boostLevel >= 10} onClick={act.boost}><Rocket size={12} />{m.boostLevel >= 10 ? 'Max boost' : 'Boost +1'}</button>}
            <button className="mc-btn turbo" disabled={s.turbo > 0} onClick={act.turbo}><Zap size={12} />{s.turbo ? clock(m.turboUntil - Date.now()) : 'Turbo'}</button>
            <button className="mc-btn nitro" disabled={s.nitro > 0} onClick={act.nitro}><Flame size={12} />{s.nitro ? clock(m.nitroUntil - Date.now()) : 'Nitro'}</button>
          </div>
        )}
        {ctx.feeDue && <button className="mc-btn due" onClick={act.payFee}><AlertTriangle size={12} />Pay service fee</button>}
      </div>

      {open && createPortal(<Detail m={m} ctx={ctx} act={act} s={s} kind={kind} onClose={() => setOpen(false)} />, document.body)}
    </div>
  );
}

function Spark({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(...values, 1e-9);
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * 300},${58 - (v / max) * 52}`).join(' ');
  return <svg viewBox="0 0 300 60" preserveAspectRatio="none" className="mc-spark"><polyline points={pts} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>;
}

/** Reads this token and every ledger transaction of the wallet that mentions it. */
async function loadLedger(address: string, id: string) {
  const client = new ChainClient(nodeUrl(), { connectionTimeout: 7000 });
  await client.connect();
  try {
    const nfts: any = await client.request({ command: 'account_nfts', account: address });
    const token = nfts.result.account_nfts.find((n: any) => n.NFTokenID === id) || null;
    const hexId = Array.from(new TextEncoder().encode(id), b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    const events: any[] = [];
    let marker: unknown;
    for (let page = 0; page < 5; page++) {
      const r: any = await client.request({ command: 'account_tx', account: address, limit: 200, marker } as any);
      for (const row of r.result.transactions) {
        const tx = row.tx_json || row.tx;
        const meta = row.meta || {};
        if (!(tx.NFTokenID === id || meta.nftoken_id === id || tx.Memos?.some((x: any) => x.Memo?.MemoData?.toUpperCase().includes(hexId)))) continue;
        events.push({ type: tx.TransactionType, hash: tx.hash || row.hash, date: tx.date ? new Date((tx.date + 946684800) * 1000) : null, result: meta.TransactionResult });
      }
      marker = r.result.marker;
      if (!marker) break;
    }
    return { token, events, partial: !!marker };
  } finally {
    await client.disconnect();
  }
}

function Detail({ m, ctx, act, s, kind, onClose }: any) {
  const history = useRef<{ speed: number[]; earned: number[] }>({ speed: [], earned: [] });
  const [ledger, setLedger] = useState<any>(null);
  const [error, setError] = useState('');
  const push = (list: number[], v: number) => { list.push(v); if (list.length > 90) list.shift(); };
  useEffect(() => { push(history.current.speed, s.live); push(history.current.earned, m.accumulatedXrp); });
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const load = () => {
    if (!m.walletAddress || !m.nftTokenId) return setError('This miner has no on-chain token recorded.');
    setError(''); setLedger(null);
    loadLedger(m.walletAddress, m.nftTokenId).then(setLedger, (e: any) => setError(e.message || 'Could not read the ledger.'));
  };
  useEffect(load, [m.nftTokenId]);

  const periods: [string, number][] = [['Hour', 3600], ['Day', 86400], ['Week', 604800], ['30 days', 2592000], ['Year', 31536000]];
  const age = Date.now() - m.purchaseDate;
  const rows = (list: [string, any][]) => <dl>{list.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;

  return (
    // React events bubble through portals, so stop them reaching the card underneath.
    <div className="mc-veil" onClick={e => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      <div className="mc-detail" style={{ '--a': kind.a, '--b': kind.b } as any}>
        <header>
          <div><small>{kind.label}</small><h3>{m.name}</h3></div>
          <button onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>

        <div className="mc-kpis">
          {[['Speed', `${s.live.toFixed(1)} Mbps`], ['Hash power', `${(s.live * HASH_PER_MBPS).toFixed(1)} H/s`],
            ['Fleet share', ctx.fleetMbps > 0 ? `${((s.live / ctx.fleetMbps) * 100).toFixed(1)}%` : '0%'],
            ['Age', `${Math.floor(age / 86400000)}d ${Math.floor((age % 86400000) / 3600000)}h`]]
            .map(([k, v]) => <div key={k}><small>{k}</small><b>{v}</b></div>)}
        </div>

        <div className="mc-two">
          <section><h5>Live speed (while open)</h5><Spark values={history.current.speed} color={kind.a} /></section>
          <section><h5>Accumulated {CHAIN.native} (while open)</h5><Spark values={history.current.earned} color={kind.b} /></section>
        </div>

        <section>
          <h5>Speed breakdown</h5>
          {rows([...s.parts.map(([n, v]: any) => [n, `+${v.toFixed(2)} Mbps`] as [string, any]), ['Total', `${s.potential.toFixed(2)} Mbps${m.status === 'active' ? '' : ' (not running)'}`]])}
        </section>

        <section>
          <h5>Estimated earnings at the current speed</h5>
          <table>
            <thead><tr><th /><th>{CHAIN.native}</th>{!IS_LUMA && <th>AIR</th>}<th>{CHAIN.stable}</th></tr></thead>
            <tbody>{periods.map(([n, t]) => <tr key={n}><th>{n}</th><td>{fmt(s.native * t)}</td>{!IS_LUMA && <td>{fmt(s.air * t)}</td>}<td>{fmt(s.stable * t)}</td></tr>)}</tbody>
          </table>
          {!ctx.stableActive && <p>{CHAIN.stable} stays at zero until this wallet is activated.</p>}
          <p>Estimates, not a promise of payment. Payouts have their own limits.</p>
        </section>

        <section>
          <h5>Status</h5>
          {rows([['State', m.status], ['Multiplier', `x${m.multiplier.toFixed(2)}`], ['Boost level', `${m.boostLevel} / 10`], ['Service fee', ctx.feeText],
            ['Last collected', m.lastCollectTime ? new Date(m.lastCollectTime).toLocaleString() : 'Never'], ['Minted', new Date(m.purchaseDate).toLocaleString()],
            ['Turbo', s.turbo ? clock(m.turboUntil - Date.now()) : 'Off'], ['Nitro', s.nitro ? clock(m.nitroUntil - Date.now()) : 'Off']])}
        </section>

        <section>
          <h5>On-chain token</h5>
          <code className="mc-id">{m.nftTokenId || 'None'}</code>
          {ledger && rows([['Held by this wallet', ledger.token ? 'Yes' : 'No'], ['Taxon', ledger.token?.NFTokenTaxon ?? '—'], ['Serial', ledger.token?.nft_serial ?? '—'],
            ['Issuer', ledger.token?.Issuer || '—'], ['Flags', ledger.token?.Flags ?? '—'], ['Owner', m.walletAddress]])}
          <div className="mc-row">
            {m.nftTokenId && <button className="mc-btn" onClick={() => navigator.clipboard?.writeText(m.nftTokenId)}><Copy size={12} />Copy ID</button>}
            {m.nftTokenId && !IS_LUMA && <a className="mc-btn" href={`https://livenet.xrpl.org/nft/${m.nftTokenId}`} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={12} />Explorer</a>}
            <button className="mc-btn" onClick={load}>Reload</button>
          </div>
        </section>

        <section>
          <h5>Ledger history for this miner</h5>
          {error ? <p className="bad">{error}</p> : !ledger ? <p>Reading the ledger…</p> : ledger.events.length === 0 ? <p>No transactions naming this token were found{ledger.partial ? ' in the most recent 1,000' : ''}.</p>
            : <table><tbody>{ledger.events.map((e: any) => <tr key={e.hash}><th>{e.date?.toLocaleString() || '—'}</th><td>{e.type}</td><td>{e.result}</td><td><code>{e.hash?.slice(0, 10)}…</code></td></tr>)}</tbody></table>}
        </section>

        <div className="mc-row">
          <button className="mc-btn" onClick={() => { onClose(); act.favorite(); }}><Heart size={12} />{m.isFavorite ? 'Unfavorite' : 'Favorite'}</button>
          {m.nftTokenId && <button className="mc-btn" onClick={() => { onClose(); act.transfer(); }}>Transfer / sell</button>}
          {m.minerType === 'air-node' && <button className="mc-btn" onClick={() => { onClose(); act.sellBack(); }}>Sell back</button>}
          {m.nftTokenId && <button className="mc-btn due" onClick={() => { onClose(); act.burn(); }}><Trash2 size={12} />Burn NFT</button>}
          <button className="mc-btn" onClick={() => { if (window.confirm('Remove this miner from this device? The NFT is not touched.')) { onClose(); act.remove(); } }}>Remove from list</button>
        </div>
      </div>
    </div>
  );
}
