import { useState } from 'react';
import { CHAIN, IS_LUMA } from '../chain/config';
import { RewardChart } from './rewardChart';
import './deck.css';
import './nodeCenter.css';

type Totals = Record<string, number>;
const num = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n >= 1000 ? 0 : n >= 1 ? 3 : 6 });
const date = (t: number) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
const Kpi = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <div className="nc-kpi"><small>{label}</small><b title={value}>{value}</b>{note && <em>{note}</em>}</div>
);

/** Figures and a per-day chart from the transactions the Activity page has already read. */
export function ActivityStats({ rows, address, events }: { rows: any[]; address: string; events: number }) {
  const txs = rows.map(r => ({ t: r.tx_json || r.tx || r, ok: r.meta?.TransactionResult === 'tesSUCCESS' }))
    .filter(x => x.t?.TransactionType).map(x => ({ ...x, at: x.t.date ? (x.t.date + 946684800) * 1000 : 0 }));
  const pay = txs.filter(x => x.ok && x.t.TransactionType === 'Payment');
  const fees = txs.filter(x => x.t.Account === address).reduce((a, x) => a + Number(x.t.Fee || 0) / 1e6, 0);
  const dayOf = (t: number) => new Date(t).setHours(12, 0, 0, 0);
  const days = Array.from(new Set(txs.filter(x => x.at).map(x => dayOf(x.at)))).sort((a, b) => a - b);
  const count = (d: number, mine: boolean) => txs.filter(x => dayOf(x.at) === d && (x.t.Account === address) === mine).length;
  return (
    <section className="dk-surface nc-main">
      <header><div><small>Analytics</small><h3>Latest {txs.length} transactions</h3></div></header>
      <div className="nc-kpis">
        <Kpi label="Successful" value={String(txs.filter(x => x.ok).length)} />
        <Kpi label="Failed" value={String(txs.filter(x => !x.ok).length)} />
        <Kpi label="Payments in" value={String(pay.filter(x => x.t.Destination === address).length)} />
        <Kpi label="Payments out" value={String(pay.filter(x => x.t.Account === address).length)} />
        <Kpi label="Fees paid" value={num(fees)} note={CHAIN.native} />
        <Kpi label="App events" value={String(events)} note="on this device" />
      </div>
      {days.length > 1 && <RewardChart times={days} label={date} foot="Days with transactions · own scales" height={160} series={[
        { name: 'Sent by you', from: '#38bdf8', to: '#c084fc', values: days.map(d => count(d, true)) },
        { name: 'From others', from: '#10b981', to: '#a3e635', values: days.map(d => count(d, false)) },
      ]} />}
    </section>
  );
}

/** Running total of what the miners running now would add up to. */
export function EstimateChart({ perDay }: { perDay: Totals }) {
  const [range, setRange] = useState(30);
  const start = new Date().setHours(12, 0, 0, 0);
  const times = Array.from({ length: range + 1 }, (_, i) => start + i * 86400000);
  const coins = [
    { name: CHAIN.native, from: '#818cf8', to: '#f8fafc' },
    ...(IS_LUMA ? [] : [{ name: 'AIR', from: '#10b981', to: '#a3e635' }]),
    { name: CHAIN.stable, from: '#38bdf8', to: '#c084fc' },
  ];
  return (
    <section className="dk-surface nc-main">
      <header><div><small>Projection</small><h3>Next {range} days</h3></div></header>
      <div className="nc-range">{[7, 30, 90, 365].map(r => <button type="button" key={r} className={range === r ? 'on' : ''} onClick={() => setRange(r)}>{r}D</button>)}</div>
      <div className="nc-kpis">{coins.map(c => <div key={c.name} className="nc-kpi"><small>{c.name} in {range} days</small><b>{num((perDay[c.name] || 0) * range)}</b><em>{num(perDay[c.name] || 0)} a day</em></div>)}</div>
      <RewardChart times={times} label={date} foot="Running total at the current speed · an estimate" height={180} series={coins.map(c => ({ ...c, values: times.map((_, i) => (perDay[c.name] || 0) * i) }))} />
    </section>
  );
}
