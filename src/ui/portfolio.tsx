import { useEffect, useMemo, useState } from 'react';
import { NETWORK, NetworkId, displayAddress, setNetwork } from '../chain/config';
import { Entry, Kind, NETS, Portfolio, Totals, dailyRewards, loadHistory, loadPortfolio, summarise, toCsv, valueOf } from '../chain/portfolio';
import { Metrics } from './deck';
import { COLORS, RewardChart } from './rewardChart';
import { TransferDialog, TransferMode, assetKey } from './transfer';
import { keep, limited, remember } from '../chain/rate';
import './portfolio.css';

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: Math.abs(n) >= 1000 ? 2 : 6 });
const list = (t: Totals) => Object.entries(t).filter(([, v]) => Math.abs(v) > 1e-9);
const KINDS: Record<Kind, string> = { reward: 'Reward', deposit: 'Deposit', withdrawal: 'Withdrawal', purchase: 'Miner purchase', activation: 'Activation', fee: 'App fee', trade: 'Trade', liquidity: 'Liquidity', mint: 'NFT mint', failed: 'Failed', other: 'Other' };
const link = (net: NetworkId, hash: string) => (net === 'LUMA' ? `https://lumanetwork.org/tx/${hash}` : `https://livenet.xrpl.org/transactions/${hash}`);
const PAGE = 25;
/** Newest first, one row per transaction. */
const merge = (a: Entry[], b: Entry[]) => Array.from(new Map([...a, ...b].map(e => [e.hash, e])).values()).sort((x, y) => y.at - x.at);
const stored = (key: string, net: NetworkId): any[] => {
  try { const v = JSON.parse(localStorage.getItem(net === 'LUMA' ? `${key}__luma` : key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
};

const pfKey = (n: NetworkId, who: string) => `airminer_pf_${n}_${who}`;
const saved = (who: string): Partial<Record<NetworkId, Portfolio>> => {
  const out: Partial<Record<NetworkId, Portfolio>> = {};
  for (const n of ['XRPL', 'LUMA'] as NetworkId[]) { const v = who && remember<Portfolio>(pfKey(n, who)); if (v) out[n] = v; }
  return out;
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
  const [data, setData] = useState<Partial<Record<NetworkId, Portfolio>>>(() => saved(address || ''));
  const [errors, setErrors] = useState<Partial<Record<NetworkId, string>>>({});
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [sheet, setSheet] = useState(0);
  const [loading, setLoading] = useState(false);
  const [span, setSpan] = useState(30);
  const [cumulative, setCumulative] = useState(false);
  const [view, setView] = useState<'list' | 'grid'>(() => localStorage.getItem('airminer_token_view') === 'grid' ? 'grid' : 'list');
  const [round, setRound] = useState(0);
  const [transfer, setTransfer] = useState<{ mode: TransferMode; asset?: string } | null>(null);
  useEffect(() => { if (address) setWho(address); }, [address]);
  useEffect(() => { setData(saved(who)); setErrors({}); setSheet(0); }, [who]);
  useEffect(() => {
    if (!who) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      if (!document.hidden) {
        await Promise.all((['XRPL', 'LUMA'] as NetworkId[]).map(async n => {
          try {
            const p = await loadPortfolio(n, who, { limit: PAGE, pages: 1 });
            if (!p.historyError) keep(pfKey(n, who), p);
            if (alive) {
              // A refresh adds what is new and keeps the older pages already read.
              setData(d => {
                const old = d[n];
                const keep = old && old.entries.length > p.entries.length;
                return { ...d, [n]: old ? { ...p, entries: merge(old.entries, p.entries), marker: keep ? old.marker : p.marker, truncated: keep ? old.truncated : p.truncated } : p };
              });
              setErrors(e => ({ ...e, [n]: undefined }));
            }
          } catch (e: any) {
            if (alive && !limited(e)) setErrors(x => ({ ...x, [n]: `Could not read ${n}: ${e?.message || 'no answer'}. Retrying.` }));
          }
        }));
      }
      // Nothing to show at all yet: try again sooner.
      if (alive) timer = setTimeout(load, saved(who)[net] ? 60000 : 8000);
    };
    load();
    return () => { alive = false; clearTimeout(timer); };
  }, [who, round]);

  if (!who) return <div className="pf-card">Add a wallet to see its portfolio.</div>;
  const p = data[net];
  const s = p && summarise(p);
  const native = NETS[net].native;
  const days = p ? dailyRewards(p) : [];
  const today = days[days.length - 1];
  const avg = (n: number) => days.slice(-n).reduce((a, d) => a + d.value, 0) / n;
  const profit = p && s && valueOf(s.pnl, p.prices);
  const here = net === NETWORK && who === address;
  const miners = stored('airminer_miners', net).filter(m => m.walletAddress === who);
  const pending: Totals = here ? live.pending : {};
  if (!here) for (const m of miners) {
    for (const [a, v] of [[native, m.accumulatedXrp], ['AIR', m.accumulatedAir], [NETS[net].stable, m.accumulatedRlusd]] as [string, number][]) if (v > 0) pending[a] = (pending[a] || 0) + v;
  }
  const per = (days_: number): Totals => Object.fromEntries(list(live.perDay).map(([a, v]) => [a, v * days_]));
  const rows: Entry[] = p ? p.entries.filter(e => kind === 'all' || e.kind === kind) : [];
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(sheet, pages - 1);
  /** Reads `rounds` more batches of older history. */
  const older = async (rounds: number, limit: number) => {
    if (!p?.marker || loading) return;
    const [n, account] = [net, who];
    setLoading(true);
    try {
      let marker: unknown = p.marker;
      for (let i = 0; i < rounds && marker; i++) {
        const r = await loadHistory(n, account, marker, limit);
        marker = r.marker;
        setData(d => d[n] ? { ...d, [n]: { ...d[n]!, entries: merge(d[n]!.entries, r.entries), marker, truncated: !!marker } } : d);
      }
    } catch (e: any) {
      setErrors(x => ({ ...x, [n]: `Could not read older transactions: ${e?.message || 'no answer'}.` }));
    }
    setLoading(false);
  };
  const next = async () => {
    if (at + 1 >= pages) await older(1, PAGE);
    setSheet(at + 1);
  };
  const show = (v: 'list' | 'grid') => { setView(v); localStorage.setItem('airminer_token_view', v); };
  const tokens = p ? [...p.balances].sort((a, b) => Number(b.asset === native) - Number(a.asset === native)
    || (b.value * (p.prices[b.asset] || 0)) - (a.value * (p.prices[a.asset] || 0)) || Math.abs(b.value) - Math.abs(a.value)) : [];
  const seed: string | undefined = stored('airminer_wallets', net).concat(stored('airminer_wallets', net === 'LUMA' ? 'XRPL' : 'LUMA')).find(w => w.address === who && w.seed)?.seed;
  const total = p?.balances.find(b => b.asset === native)?.value || 0;
  const free = p ? Math.max(0, total - p.reserve) : 0;
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(p!)], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = `airminer-${net}-${who.slice(0, 8)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const worthOf = (asset: string, value: number) => p!.prices[asset] === undefined ? null : value * p!.prices[asset];
  const scope = p?.truncated ? `From the latest ${p.entries.length.toLocaleString()} transactions` : 'All time';

  return (
    <div className="dk" data-tone="air">
      <div className="dk-bar">
        <select className="dk-search" style={{ minWidth: 0, width: 220 }} value={who} onChange={e => setWho(e.target.value)} aria-label="Wallet">
          {addresses.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <button type="button" className="dk-btn go" onClick={() => setTransfer({ mode: 'send' })} disabled={!seed}>Send</button>
        <button type="button" className="dk-btn" onClick={() => setTransfer({ mode: 'receive' })}>Receive</button>
        <button type="button" className="dk-btn" onClick={() => setTransfer({ mode: 'add' })} disabled={!seed}>Add token</button>
        <button type="button" className="dk-btn" onClick={() => setRound(r => r + 1)}>Refresh</button>
        <button type="button" className="dk-btn" onClick={download} disabled={!p}>Export CSV</button>
      </div>

      <div className="pf-chains">
        {(['XRPL', 'LUMA'] as NetworkId[]).map(n => {
          const d = data[n];
          const coin = NETS[n].native;
          const bal = d?.balances.find(b => b.asset === coin)?.value || 0;
          const v = d && valueOf(Object.fromEntries(d.balances.map(b => [b.asset, b.value])), d.prices);
          return (
            <button type="button" key={n} aria-pressed={net === n} className={`pf-chain ${net === n ? 'on' : ''}`} data-net={n} onClick={() => { setNet(n); setKind('all'); setSheet(0); }}>
              <small>{n === 'LUMA' ? 'LUMA Network' : 'XRP Ledger'} · available {coin}</small>
              <strong>{d ? fmt(d.funded ? Math.max(0, bal - d.reserve) : 0) : errors[n] ? 'Unreachable' : 'Reading…'}{d && <i>{coin}</i>}</strong>
              <span>{!d ? ' ' : !d.funded ? 'Wallet not funded on this chain' : <>Balance {fmt(bal)} · reserve {fmt(d.reserve)} · all assets ≈ {fmt(v!.value)} {coin}</>}</span>
              {d?.funded && <span className="pf-split" aria-hidden><i style={{ width: `${bal ? Math.max(0, bal - d.reserve) / bal * 100 : 0}%` }} /></span>}
            </button>
          );
        })}
      </div>
      {errors[net] && <p className="dk-note">{errors[net]}</p>}
      {p && !p.funded && <section className="dk-surface dk-empty"><p>{net === 'LUMA' ? displayAddress(who) : who} has no account on {net} yet.</p></section>}

      {p && p.funded && s && (<>
        <section className="dk-surface dk-panel">
          <div className="dk-head">
            <h3>Tokens · {tokens.length}</h3>
            <div className="dk-seg" aria-label="Token view">
              {(['list', 'grid'] as const).map(v => <button type="button" key={v} aria-pressed={view === v} className={view === v ? 'on' : ''} onClick={() => show(v)}>{v}</button>)}
            </div>
          </div>
          <div className={view === 'list' ? 'pf-tokens' : 'pf-tokens grid'}>
            {tokens.map(b => {
              const native_ = b.asset === native;
              const value = worthOf(b.asset, b.value);
              const name = native_ ? native : b.code && b.code !== 'LP token' ? b.code : b.code || b.asset;
              const hue = (b.issuer || native).split('').reduce((a: number, c: string) => (a * 31 + c.charCodeAt(0)) % 360, 7);
              return (
                <div className="pf-token" key={b.asset + (b.issuer || '')}>
                  <i style={{ background: `linear-gradient(135deg,hsl(${hue} 80% 62%),hsl(${(hue + 60) % 360} 80% 45%))` }}>{name.slice(0, 2).toUpperCase()}</i>
                  <span><b>{name}</b><small title={b.issuer}>{native_ ? 'Native coin' : `${b.issuer!.slice(0, 8)}…${b.issuer!.slice(-4)}`}</small></span>
                  <span className="amount"><b>{fmt(b.value)}</b><small>{native_ ? `${fmt(free)} available` : value === null ? 'No market price' : `≈ ${fmt(value)} ${native}`}</small></span>
                  {seed && b.value !== 0 && <button type="button" className="pf-send" onClick={() => setTransfer({ mode: 'send', asset: native_ ? '' : assetKey(b.value < 0 ? { currency: b.currency, issuer: who } : b) })}>{b.value < 0 ? 'Issue' : 'Send'}</button>}
                </div>
              );
            })}
          </div>
        </section>

        {p.truncated && (
          <div className="dk-bar">
            <p style={{ flex: 1, minWidth: 220 }}>Earnings figures below cover the latest {p.entries.length.toLocaleString()} transactions, so this page opens fast.</p>
            <button type="button" className="dk-btn" disabled={loading} onClick={() => older(10, 200)}>{loading ? 'Reading…' : 'Load more history'}</button>
          </div>
        )}
        <section className="dk-surface dk-panel pf">
          <div className="pf-grid">
            <Tile label="Profit and loss" totals={s.pnl} note={`${scope}. About ${fmt(profit!.value)} ${native}${profit!.skipped.length ? `, not counting ${profit!.skipped.join(', ')} (no price)` : ''}`} />
            <Tile label="Earned and paid to you" totals={s.rewards} note={scope} />
            <Tile label="Waiting to collect" totals={pending} note={here ? 'Live from your miners' : 'As last saved on this device'} />
            <Tile label="Today" totals={today?.moves || {}} note={`7 day average ${fmt(avg(7))} ${native} · 30 day ${fmt(avg(30))}`} />
          </div>
          <Metrics items={([['Deposits', s.deposits], ['Withdrawals', s.withdrawals], ['Miner purchases', s.purchases], ['App fees', s.appFees], ['Network fees', s.networkFees], ['Trades, net', s.trades]] as [string, Totals][])
            .map(([label, t]) => ({ label, value: list(t).map(([a, v]) => `${fmt(v)} ${a}`).join(', ') || '0' }))} />
        </section>

        <section className="dk-surface dk-panel pf">
          <h3>Estimated earnings</h3>
          {net === NETWORK ? (
            <div className="pf-grid">
              <Tile label="Per day" totals={per(1)} empty="Nothing mining" note={`${live.active} of ${live.miners} miners running at the current speed`} />
              <Tile label="Per week" totals={per(7)} empty="Nothing mining" />
              <Tile label="Per 30 days" totals={per(30)} empty="Nothing mining" />
              <Tile label="Per year" totals={per(365)} empty="Nothing mining" />
            </div>
          ) : <p>Estimates follow the miners running now, on {NETWORK}. <button type="button" className="dk-btn" onClick={() => setNetwork(net)}>Switch to {net}</button></p>}
          <p>An estimate, not a promise: it assumes the same speed, miners and prices all day. {miners.length} miners on this device for this wallet.</p>
        </section>

        <section className="dk-surface dk-panel pf">
          <h3>Rewards received</h3>
          <div className="rc-bar">
            <div>{[['Per day', false], ['Running total', true]].map(([n, v]) => <button type="button" key={String(n)} className={cumulative === v ? 'on' : ''} onClick={() => setCumulative(v as boolean)}>{n}</button>)}</div>
            <div>{[7, 14, 30].map(n => <button type="button" key={n} className={span === n ? 'on' : ''} onClick={() => setSpan(n)}>{n}D</button>)}</div>
          </div>
          <RewardChart height={220} times={days.slice(-span).map(d => d.time)} label={t => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })}
            foot={p.truncated ? `From the latest ${p.entries.length} transactions` : 'Each coin on its own scale'}
            series={[
              { name: native, ...COLORS.native },
              ...(net === 'LUMA' ? [] : [{ name: 'AIR', ...COLORS.air }]),
              { name: NETS[net].stable, ...COLORS.stable },
            ].map(x => {
              let sum = 0;
              return { ...x, values: days.slice(-span).map(d => cumulative ? (sum += d.moves[x.name] || 0) : (d.moves[x.name] || 0)) };
            })} />
        </section>

        <section className="dk-surface dk-panel pf">
          <h3>Activity <em>25 per page · checked {new Date(p.at).toLocaleTimeString()}</em></h3>
          <div className="pf-filters">
            {(['all', ...Object.keys(KINDS)] as (Kind | 'all')[]).filter(k => k === 'all' || p.entries.some(e => e.kind === k)).map(k => (
              <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => { setKind(k); setSheet(0); }}>{k === 'all' ? 'All' : KINDS[k]}</button>
            ))}
          </div>
          {p.historyError && !rows.length && <p className="dk-note">{limited({ message: p.historyError }) ? 'Loading history…' : `History is not available right now: ${p.historyError}`}</p>}
          <div className="pf-rows">
            {rows.slice(at * PAGE, (at + 1) * PAGE).map(e => (
              <a key={e.hash} href={link(net, e.hash)} target="_blank" rel="noopener noreferrer">
                <span data-kind={e.kind}>{KINDS[e.kind]}<small>{new Date(e.at).toLocaleString()} · {e.type}</small></span>
                <span>{e.moves.map(m => <b key={m.asset} className={m.value < 0 ? 'neg' : 'pos'}>{m.value > 0 ? '+' : ''}{fmt(m.value)} {m.asset}</b>)}
                  {e.networkFee > 0 && <small>fee {fmt(e.networkFee)} {native}</small>}</span>
              </a>
            ))}
            {!rows.length && !p.historyError && <p>No transactions yet.</p>}
          </div>
          <div className="dk-bar" style={{ justifyContent: 'space-between' }}>
            <button type="button" className="dk-btn" disabled={at === 0} onClick={() => setSheet(at - 1)}>Newer</button>
            <p>Page {at + 1}{!p.truncated && ` of ${pages}`}</p>
            <button type="button" className="dk-btn" disabled={loading || (at + 1 >= pages && !p.marker)} onClick={next}>{loading ? 'Reading…' : 'Older'}</button>
          </div>
        </section>
      </>)}
      {transfer && <TransferDialog key={net + who} net={net} who={who} seed={seed} mode={transfer.mode} asset={transfer.asset}
        onClose={() => setTransfer(null)} onDone={() => setRound(r => r + 1)} />}
    </div>
  );
}
