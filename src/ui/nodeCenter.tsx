import { ReactNode, useEffect, useState } from 'react';
import { Activity, BarChart3, Calculator, Download, LayoutDashboard, RefreshCw, Users } from 'lucide-react';
import { MasterNodeData, NODE_YIELD_SCALE } from '../types';
import { cachedNode, days, loadNode, members, NodeHistory } from '../chain/nodeLedger';
import { limited } from '../chain/rate';
import { RewardChart } from './rewardChart';
import './nodeCenter.css';

const n0 = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });
const n2 = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const short = (a: string) => a ? `${a.slice(0, 7)}…${a.slice(-5)}` : '—';
const date = (t: number) => t ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '—';
const TABS = [['overview', 'Overview', LayoutDashboard], ['flows', 'Flows', BarChart3], ['members', 'Members', Users], ['txs', 'Transactions', Activity], ['sim', 'Simulator', Calculator]] as const;
const PAGE = 25;

const Kpi = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <div className="nc-kpi"><small>{label}</small><b title={value}>{value}</b>{note && <em>{note}</em>}</div>
);

function csv(name: string, rows: (string | number)[][]) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([rows.map(r => r.join(',')).join('\n')], { type: 'text/csv' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Simulator({ node, reserve, memberCount }: { node: MasterNodeData; reserve: number; memberCount: number }) {
  const [wallets, setWallets] = useState(Math.max(1, node.activeTerminals || memberCount || 1));
  const [mine, setMine] = useState(10000);
  const [others, setOthers] = useState(Number(node.totalInjectedLiquidity) || 0);
  const [span, setSpan] = useState(30);
  const [boosts, setBoosts] = useState(0);
  const nodeDaily = reserve * (node.rewardPercentage || 0) / 100 * NODE_YIELD_SCALE / 365;
  const pool = mine + others;
  // Same split the live stream uses: half shared evenly, half by liquidity.
  const share = .5 / wallets + (pool > 0 ? (mine / pool) * .5 : .5 / wallets);
  const daily = nodeDaily * share * (1 + boosts);
  const slider = (label: string, value: number, set: (n: number) => void, min: number, max: number, step: number, show: string) => (
    <label className="nc-slider"><span>{label}<b>{show}</b></span><input type="range" min={min} max={max} step={step} value={value} onChange={e => set(Number(e.target.value))} /></label>
  );
  const points = Array.from({ length: 31 }, (_, i) => (span * i) / 30);
  return <>
    <div className="nc-sliders">
      {slider('Connected wallets', wallets, setWallets, 1, 1000, 1, n0(wallets))}
      {slider('Your liquidity', mine, setMine, 0, 5000000, 5000, `${n0(mine)} AIR`)}
      {slider('Everyone else’s liquidity', others, setOthers, 0, 50000000, 50000, `${n0(others)} AIR`)}
      {slider('Stream boosts', boosts, setBoosts, 0, 10, 1, `+${boosts * 100}%`)}
      {slider('Period', span, setSpan, 7, 365, 1, `${span} days`)}
    </div>
    <div className="nc-kpis">
      <Kpi label="Your share" value={`${(share * 100).toFixed(2)}%`} />
      <Kpi label="Per day" value={n2(daily)} note="AIR" />
      <Kpi label={`In ${span} days`} value={n0(daily * span)} note="AIR" />
    </div>
    <RewardChart times={points} series={[{ name: 'Projected AIR', from: '#10b981', to: '#22d3ee', values: points.map(d => d * daily) }]} label={d => `Day ${Math.round(d)}`} foot="At today’s reserve" height={180} />
    <p className="nc-note">A projection, not a promise. It assumes the reserve, yield and wallet count stay the same.</p>
  </>;
}

export function NodeCenter({ node, card, me }: { key?: string; node: MasterNodeData; card: ReactNode; me?: string }) {
  const [tab, setTab] = useState<string>('overview');
  const [data, setData] = useState<NodeHistory | null>(() => cachedNode(node.nodeAddress));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [range, setRange] = useState(30);
  const [page, setPage] = useState(0);

  const load = (force = false) => {
    setBusy(true);
    // A busy server is not shown: the saved copy stays up and the next pass tries again.
    loadNode(node.nodeAddress, force).then(d => { setData(d); setError(''); }, e => setError(limited(e) ? '' : e?.message || 'Could not read the ledger.')).finally(() => setBusy(false));
  };
  useEffect(() => { setData(cachedNode(node.nodeAddress)); load(); const t = setInterval(() => load(), 60000); return () => clearInterval(t); }, [node.nodeAddress]);
  // With nothing saved yet, try again soon.
  useEffect(() => { if (data || busy) return; const t = setTimeout(() => load(), 8000); return () => clearTimeout(t); }, [data, busy]);

  const list = data ? members(data.txs) : [];
  const series = data ? days(data, range) : [];
  const sum = (k: 'in' | 'out') => series.reduce((a, d) => a + d[k], 0);
  const reserve = data ? data.reserve : Number(node.airBalance) || 0;
  const paidPct = +((node.rewardPercentage || 0) * NODE_YIELD_SCALE).toFixed(2);
  const daily = reserve * paidPct / 100 / 365;
  const joined = list.find(m => m.address === me);
  const ranges = <div className="nc-range">{[7, 30, 90].map(r => <button type="button" key={r} className={range === r ? 'on' : ''} onClick={() => setRange(r)}>{r}D</button>)}</div>;
  const reserveChart = <RewardChart times={series.map(d => d.time)} series={[{ name: 'Reserve AIR', from: '#10b981', to: '#a3e635', values: series.map(d => d.reserve) }]} label={date} foot="Reserve at end of day · zoomed to range" height={200} fit />;

  return (
    <div className="nc">
      <div className="nc-side">{card}</div>
      <section className="dk-surface nc-main">
        <header>
          <div><small>Command center</small><h3>{node.name}</h3></div>
          <span className="nc-live"><i />{busy ? 'Reading ledger…' : data ? `Ledger read ${new Date(data.at).toLocaleTimeString()}` : 'Not read yet'}</span>
          <button type="button" className="dk-btn" onClick={() => load(true)} disabled={busy}><RefreshCw size={12} />Refresh</button>
        </header>
        <div className="dk-seg" role="tablist">
          {TABS.map(([id, label, Icon]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}><Icon size={12} />{label}</button>)}
        </div>
        {error && <p className="dk-note">{error}</p>}
        {!data && tab !== 'sim' ? <p className="nc-note">{error ? 'No ledger data yet.' : 'Reading the node’s ledger history…'}</p> : <>
          {tab === 'overview' && <>
            <div className="nc-kpis">
              <Kpi label="Reserve" value={n0(reserve)} note="AIR on ledger" />
              <Kpi label="Daily yield" value={n0(daily)} note={`${paidPct}% a year`} />
              <Kpi label="Members" value={n0(list.length)} note="wallets paid in" />
              <Kpi label="Net flow" value={n0(sum('in') - sum('out'))} note={`last ${range} days`} />
              <Kpi label="Transactions" value={`${n0(data!.txs.length)}${data!.partial ? '+' : ''}`} note="successful" />
              <Kpi label="Your payments in" value={n0(joined?.sent || 0)} note={joined ? `since ${date(joined.first)}` : 'not joined'} />
            </div>
            {ranges}{reserveChart}
          </>}
          {tab === 'flows' && <>
            {ranges}
            <div className="nc-kpis"><Kpi label="AIR in" value={n0(sum('in'))} /><Kpi label="AIR out" value={n0(sum('out'))} /><Kpi label="Busiest day in" value={n0(Math.max(0, ...series.map(d => d.in)))} /></div>
            <RewardChart times={series.map(d => d.time)} series={[{ name: 'AIR in', from: '#10b981', to: '#a3e635', values: series.map(d => d.in) }, { name: 'AIR out', from: '#f472b6', to: '#fb923c', values: series.map(d => d.out) }]} label={date} foot="Per day · own scales" height={220} />
            {reserveChart}
          </>}
          {tab === 'members' && (list.length ? <>
            <div className="nc-table"><table>
              <thead><tr><th>#</th><th>Wallet</th><th>Paid in</th><th>Received</th><th>First</th><th>Last</th></tr></thead>
              <tbody>{list.slice(0, 100).map((m, i) => <tr key={m.address} className={m.address === me ? 'me' : ''}><td>{i + 1}</td><td><a href={`https://xrpscan.com/account/${m.address}`} target="_blank" rel="noopener noreferrer">{short(m.address)}</a>{m.address === me && ' · you'}</td><td>{n2(m.sent)}</td><td>{n2(m.received)}</td><td>{date(m.first)}</td><td>{date(m.last)}</td></tr>)}</tbody>
            </table></div>
            <button type="button" className="dk-btn" onClick={() => csv(`${node.name}-members.csv`, [['wallet', 'paid_in_air', 'received_air', 'first', 'last'], ...list.map(m => [m.address, m.sent, m.received, new Date(m.first).toISOString(), new Date(m.last).toISOString()])])}><Download size={12} />Export CSV</button>
          </> : <p className="nc-note">No wallet has paid AIR into this node yet.</p>)}
          {tab === 'txs' && (data!.txs.length ? <>
            <div className="nc-table"><table>
              <thead><tr><th>Date</th><th>Type</th><th>AIR</th><th>With</th><th /></tr></thead>
              <tbody>{data!.txs.slice(page * PAGE, (page + 1) * PAGE).map(t => <tr key={t.hash}><td>{new Date(t.at).toLocaleString()}</td><td>{t.type}</td><td className={t.air > 0 ? 'in' : t.air < 0 ? 'out' : ''}>{t.air ? `${t.air > 0 ? '+' : ''}${n2(t.air)}` : '—'}</td><td>{short(t.other)}</td><td><a href={`https://xrpscan.com/tx/${t.hash}`} target="_blank" rel="noopener noreferrer">View</a></td></tr>)}</tbody>
            </table></div>
            <div className="nc-pager">
              <button type="button" className="dk-btn" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Newer</button>
              <span>Page {page + 1} of {Math.ceil(data!.txs.length / PAGE)}</span>
              <button type="button" className="dk-btn" disabled={(page + 1) * PAGE >= data!.txs.length} onClick={() => setPage(p => p + 1)}>Older</button>
              <button type="button" className="dk-btn" onClick={() => csv(`${node.name}-transactions.csv`, [['date', 'type', 'air', 'counterparty', 'hash'], ...data!.txs.map(t => [new Date(t.at).toISOString(), t.type, t.air, t.other, t.hash])])}><Download size={12} />CSV</button>
            </div>
          </> : <p className="nc-note">No transactions yet.</p>)}
          {tab === 'sim' && <Simulator node={node} reserve={reserve} memberCount={list.length} />}
          {data?.partial && tab !== 'sim' && <p className="nc-note">Figures cover the newest {n0(data.txs.length)} transactions.</p>}
        </>}
      </section>
    </div>
  );
}
