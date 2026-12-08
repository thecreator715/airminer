import { useEffect, useMemo, useState } from 'react';
import { NETWORK, NetworkId, displayAddress, setNetwork } from '../chain/config';
import { Entry, Kind, NETS, Portfolio, Totals, dailyRewards, loadPortfolio, summarise, toCsv, valueOf } from '../chain/portfolio';
import './portfolio.css';

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: Math.abs(n) >= 1000 ? 2 : 6 });
const list = (t: Totals) => Object.entries(t).filter(([, v]) => Math.abs(v) > 1e-9);
const KINDS: Record<Kind, string> = { reward: 'Reward', deposit: 'Deposit', withdrawal: 'Withdrawal', purchase: 'Miner purchase', activation: 'Activation', fee: 'App fee', trade: 'Trade', liquidity: 'Liquidity', mint: 'NFT mint', failed: 'Failed', other: 'Other' };
const link = (net: NetworkId, hash: string) => (net === 'LUMA' ? `https://lumanetwork.org/tx/${hash}` : `https://livenet.xrpl.org/transactions/${hash}`);
const stored = (key: string, net: NetworkId): any[] => {
  try { const v = JSON.parse(localStorage.getItem(net === 'LUMA' ? `${key}__luma` : key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
};

export type Live = { perDay: Totals; pending: Totals; miners: number; active: number };

function Amounts({ totals, empty = '0' }: { totals: Totals; empty?: string }) {
  const rows = list(totals);
  return rows.length ? <>{rows.map(([a, v]) => <b key={a}>{fmt(v)} <i>{a}</i></b>)}</> : <b>{empty}</b>;
}
const Tile = ({ label, totals, note, empty }: { label: string; totals: Totals; note?: string; empty?: string; key?: string }) => (
  <div className="pf-tile"><small>{label}</small><Amounts totals={totals} empty={empty} />{note && <em>{note}</em>}</div>
);

export function PortfolioPage({ address, live }: { address?: string; live: Live }) {
  // The same account can exist on both chains, so offer every address saved on either one.
  const addresses = useMemo(() => Array.from(new Set([address, ...stored('airminer_wallets', 'XRPL').map(w => w.address), ...stored('airminer_wallets', 'LUMA').map(w => w.address)].filter(Boolean))) as string[], [address]);
  const [who, setWho] = useState(address || '');
  const [net, setNet] = useState<NetworkId>(NETWORK);
  const [data, setData] = useState<Partial<Record<NetworkId, Portfolio>>>({});
  const [errors, setErrors] = useState<Partial<Record<NetworkId, string>>>({});
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [shown, setShown] = useState(50);
  const [round, setRound] = useState(0);
  useEffect(() => { if (address) setWho(address); }, [address]);
  useEffect(() => { setData({}); setErrors({}); }, [who]);
  useEffect(() => {
    if (!who) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      if (!document.hidden) {
        await Promise.all((['XRPL', 'LUMA'] as NetworkId[]).map(async n => {
          try {
            const p = await loadPortfolio(n, who);
            if (alive) { setData(d => ({ ...d, [n]: p })); setErrors(e => ({ ...e, [n]: undefined })); }
          } catch (e: any) {
            if (alive) setErrors(x => ({ ...x, [n]: `Could not read ${n}: ${e?.message || 'no answer'}. Retrying.` }));
          }
        }));
      }
      if (alive) timer = setTimeout(load, 60000);
    };
    load();
    return () => { alive = false; clearTimeout(timer); };
  }, [who, round]);

  if (!who) return <div className="pf-card">Add a wallet to see its portfolio.</div>;
  const p = data[net];
  const s = p && summarise(p);
  const native = NETS[net].native;
  const days = p ? dailyRewards(p) : [];
  const peak = Math.max(1e-9, ...days.map(d => d.value));
  const today = days[days.length - 1];
  const avg = (n: number) => days.slice(-n).reduce((a, d) => a + d.value, 0) / n;
  const worth = p && valueOf(Object.fromEntries(p.balances.map(b => [b.asset, b.value])), p.prices);
  const profit = p && s && valueOf(s.pnl, p.prices);
  const here = net === NETWORK && who === address;
  const miners = stored('airminer_miners', net).filter(m => m.walletAddress === who);
  const pending: Totals = here ? live.pending : {};
  if (!here) for (const m of miners) {
    for (const [a, v] of [[native, m.accumulatedXrp], ['AIR', m.accumulatedAir], [NETS[net].stable, m.accumulatedRlusd]] as [string, number][]) if (v > 0) pending[a] = (pending[a] || 0) + v;
  }
  const per = (days_: number): Totals => Object.fromEntries(list(live.perDay).map(([a, v]) => [a, v * days_]));
  const rows: Entry[] = p ? p.entries.filter(e => kind === 'all' || e.kind === kind) : [];
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(p!)], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = `airminer-${net}-${who.slice(0, 8)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="pf">
      <div className="pf-bar">
        <select value={who} onChange={e => { setWho(e.target.value); setShown(50); }} aria-label="Wallet">
          {addresses.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <button onClick={() => setRound(r => r + 1)}>Refresh</button>
        <button onClick={download} disabled={!p}>Export CSV</button>
      </div>

      <div className="pf-chains">
        {(['XRPL', 'LUMA'] as NetworkId[]).map(n => {
          const d = data[n];
          const v = d && valueOf(Object.fromEntries(d.balances.map(b => [b.asset, b.value])), d.prices);
          const g = d && valueOf(summarise(d).pnl, d.prices);
          return (
            <button key={n} className={`pf-chain ${net === n ? 'on' : ''}`} data-net={n} onClick={() => { setNet(n); setKind('all'); setShown(50); }}>
              <small>{n === 'LUMA' ? 'LUMA Network' : 'XRP Ledger'}</small>
              <strong>{v ? `${fmt(v.value)} ${NETS[n].native}` : errors[n] ? 'Unreachable' : 'Reading ledger…'}</strong>
              <span>{d && !d.funded ? 'Wallet not funded on this chain' : g ? <>Mining P&amp;L <b className={g.value < 0 ? 'neg' : 'pos'}>{g.value >= 0 ? '+' : ''}{fmt(g.value)} {NETS[n].native}</b></> : ' '}</span>
            </button>
          );
        })}
      </div>
      {errors[net] && <div className="pf-warn">{errors[net]}</div>}
      {p && !p.funded && <div className="pf-card">{net === 'LUMA' ? displayAddress(who) : who} has no account on {net} yet.</div>}

      {p && p.funded && s && (<>
        {p.truncated && <div className="pf-warn">This wallet has more history than can be read at once. Totals cover the most recent {p.entries.length.toLocaleString()} transactions.</div>}
        <div className="pf-grid">
          <Tile label="Profit and loss" totals={s.pnl} note={`Rewards minus purchases and fees. About ${fmt(profit!.value)} ${native}${profit!.skipped.length ? `, not counting ${profit!.skipped.join(', ')} (no price)` : ''}`} />
          <Tile label="Earned and paid to you" totals={s.rewards} note="All time" />
          <Tile label="Waiting to collect" totals={pending} note={here ? 'Live from your miners' : 'As last saved on this device'} />
          <Tile label="Today" totals={today?.moves || {}} note={`7 day average ${fmt(avg(7))} ${native} · 30 day ${fmt(avg(30))}`} />
        </div>

        <section className="pf-card">
          <h4>Estimated earnings</h4>
          {net === NETWORK ? (
            <div className="pf-grid">
              <Tile label="Per day" totals={per(1)} empty="Nothing mining" note={`${live.active} of ${live.miners} miners running at the current speed`} />
              <Tile label="Per week" totals={per(7)} empty="Nothing mining" />
              <Tile label="Per 30 days" totals={per(30)} empty="Nothing mining" />
              <Tile label="Per year" totals={per(365)} empty="Nothing mining" />
            </div>
          ) : <p>Estimates follow the miners running now, on {NETWORK}. <button onClick={() => setNetwork(net)}>Switch to {net}</button></p>}
          <p>An estimate, not a promise: it assumes the same speed, miners and prices all day, and payouts depend on the payout wallet.</p>
        </section>

        <section className="pf-card">
          <h4>Rewards received, last 30 days <em>in {native} at today's price</em></h4>
          <div className="pf-bars">
            {days.map(d => <i key={d.day} style={{ height: `${Math.max(2, (d.value / peak) * 100)}%` }} className={d.value > 0 ? 'on' : ''} title={`${new Date(d.time).toLocaleDateString()}: ${fmt(d.value)} ${native}`} />)}
          </div>
        </section>

        <div className="pf-grid">
          <Tile label="Deposits" totals={s.deposits} />
          <Tile label="Withdrawals" totals={s.withdrawals} />
          <Tile label="Miner purchases" totals={s.purchases} />
          <Tile label="App fees and activation" totals={s.appFees} />
          <Tile label="Network fees" totals={s.networkFees} />
          <Tile label="Trades and liquidity, net" totals={s.trades} />
        </div>

        <section className="pf-card">
          <h4>Holdings <em>total about {fmt(worth!.value)} {native}</em></h4>
          <div className="pf-grid">
            {p.balances.map(b => (
              <div className="pf-tile" key={b.asset}><small>{b.asset}</small><b>{fmt(b.value)}</b>
                <em>{b.asset === native ? `${fmt(p.reserve)} held as reserve` : p.prices[b.asset] !== undefined ? `≈ ${fmt(b.value * p.prices[b.asset])} ${native}` : 'No market price'}</em></div>
            ))}
            <div className="pf-tile"><small>Miners on this device</small><b>{miners.length}</b><em>{miners.filter(m => m.status === 'active').length} active</em></div>
            <div className="pf-tile"><small>Transactions</small><b>{p.entries.length.toLocaleString()}</b><em>{p.entries.length ? `Since ${new Date(p.entries[p.entries.length - 1].at).toLocaleDateString()}` : 'None yet'}</em></div>
          </div>
        </section>

        <section className="pf-card">
          <h4>All activity <em>{rows.length.toLocaleString()} entries · checked {new Date(p.at).toLocaleTimeString()}</em></h4>
          <div className="pf-filters">
            {(['all', ...Object.keys(KINDS)] as (Kind | 'all')[]).filter(k => k === 'all' || p.entries.some(e => e.kind === k)).map(k => (
              <button key={k} className={kind === k ? 'on' : ''} onClick={() => { setKind(k); setShown(50); }}>{k === 'all' ? 'All' : KINDS[k]}</button>
            ))}
          </div>
          <div className="pf-rows">
            {rows.slice(0, shown).map(e => (
              <a key={e.hash} href={link(net, e.hash)} target="_blank" rel="noopener noreferrer">
                <span data-kind={e.kind}>{KINDS[e.kind]}<small>{new Date(e.at).toLocaleString()} · {e.type}</small></span>
                <span>{e.moves.map(m => <b key={m.asset} className={m.value < 0 ? 'neg' : 'pos'}>{m.value > 0 ? '+' : ''}{fmt(m.value)} {m.asset}</b>)}
                  {e.networkFee > 0 && <small>fee {fmt(e.networkFee)} {native}</small>}</span>
              </a>
            ))}
            {!rows.length && <p>No transactions yet.</p>}
          </div>
          {rows.length > shown && <button className="pf-more" onClick={() => setShown(n => n + 100)}>Show more</button>}
        </section>
      </>)}
    </div>
  );
}
