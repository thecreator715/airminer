/** Reads a wallet's whole story from either ledger, whichever network the app is on. */
import { Client, dropsToXrp, getBalanceChanges, convertHexToString } from 'xrpl';
import { LUMA_GENESIS, LUMA_NODES, NetworkId } from './config';

const AIR_ISSUER = 'rphatRpwXcPAo7CVm46dC78JAQ6kLMqb2M';
const RLUSD_ISSUER = 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De';
const RLUSD = '524C555344000000000000000000000000000000';

export const NETS = {
  XRPL: { id: 'XRPL' as NetworkId, native: 'XRP', stable: 'RLUSD', nodes: ['wss://s1.ripple.com', 'wss://s2.ripple.com', 'wss://xrplcluster.com'],
    app: ['rKxBBMmY969Ph1y63ddVfYyN7xmxwDfVq6', AIR_ISSUER],
    priced: [{ asset: 'RLUSD', currency: RLUSD, issuer: RLUSD_ISSUER }, { asset: 'AIR', currency: 'AIR', issuer: AIR_ISSUER }] },
  LUMA: { id: 'LUMA' as NetworkId, native: 'LUMA', stable: 'USD', nodes: LUMA_NODES, app: [LUMA_GENESIS],
    priced: [{ asset: 'USD', currency: 'USD', issuer: LUMA_GENESIS }] },
};

export type Kind = 'reward' | 'deposit' | 'withdrawal' | 'purchase' | 'activation' | 'fee' | 'trade' | 'liquidity' | 'mint' | 'failed' | 'other';
export interface Move { asset: string; value: number }
export interface Entry { hash: string; at: number; kind: Kind; type: string; moves: Move[]; networkFee: number; counterparty?: string }
export type Totals = Record<string, number>;
export interface Portfolio {
  net: NetworkId; funded: boolean; truncated: boolean; entries: Entry[];
  balances: { asset: string; value: number }[]; reserve: number;
  /** What one unit is worth in the native coin right now. Missing means no market price. */
  prices: Totals; at: number;
}

const code = (currency: string) => {
  if (currency.length !== 40) return currency;
  try { return convertHexToString(currency).replace(/\0/g, '') || currency.slice(0, 6); } catch { return currency.slice(0, 6); }
};
/** Name a token by its real issuer, so a look-alike never counts as AIR or the stable coin. */
function assetName(net: NetworkId, currency: string, issuer?: string) {
  if (!issuer) return NETS[net].native;
  const real = NETS[net].priced.find(p => p.currency === currency);
  if (real && issuer === real.issuer) return real.asset;
  return `${code(currency)}·${issuer.slice(0, 6)}`;
}
const memoText = (tx: any, field: 'MemoType' | 'MemoData') => (tx.Memos || []).map((m: any) => {
  try { return convertHexToString(m.Memo?.[field] || ''); } catch { return ''; }
});

export function classify(net: NetworkId, me: string, row: any): Entry | null {
  const tx = row.tx_json || row.tx;
  const meta = row.meta;
  if (!tx || !meta || typeof meta !== 'object') return null;
  const mine = tx.Account === me;
  const networkFee = mine ? Number(dropsToXrp(tx.Fee || '0')) : 0;
  const at = tx.date ? (tx.date + 946684800) * 1000 : Date.parse(row.close_time_iso || '') || 0;
  const entry: Entry = { hash: row.hash || tx.hash, at, kind: 'other', type: tx.TransactionType, moves: [], networkFee,
    counterparty: mine ? tx.Destination : tx.Account };
  if (meta.TransactionResult !== 'tesSUCCESS') return mine ? { ...entry, kind: 'failed' } : null;

  // For issued tokens the issuer's side mirrors every holder; only this wallet's own change counts.
  const changed = (getBalanceChanges(meta).find(c => c.account === me)?.balances || []) as any[];
  for (const b of changed) {
    const native = !b.issuer && b.currency === 'XRP';
    // Trust lines name the other party as issuer; prefer the real issuer when it is a known token.
    const known = NETS[net].priced.find(p => p.currency === b.currency);
    const asset = native ? NETS[net].native : assetName(net, b.currency, known && me === known.issuer ? known.issuer : b.issuer);
    const value = Number(b.value) + (native ? networkFee : 0);
    if (Math.abs(value) < 1e-9) continue;
    const same = entry.moves.find(m => m.asset === asset);
    if (same) same.value += value; else entry.moves.push({ asset, value });
  }

  const app = NETS[net].app;
  const t = tx.TransactionType;
  if (t === 'Payment' && mine && tx.Destination === me) entry.kind = 'trade';
  else if (t === 'Payment' && tx.Destination === me) {
    entry.kind = app.includes(tx.Account) || memoText(tx, 'MemoType').includes('AIRMINER_PAYOUT') && app.includes(tx.Account) ? 'reward' : 'deposit';
  } else if (t === 'Payment' && mine) {
    if (!app.includes(tx.Destination)) entry.kind = 'withdrawal';
    else {
      const memos = memoText(tx, 'MemoType');
      const sent = -entry.moves.reduce((s, m) => s + (m.asset === NETS[net].native ? Math.min(0, m.value) : 0), 0);
      entry.kind = memos.includes('AIRMINER_USD_ACTIVATE') ? 'activation'
        : memos.includes('COLLECTION_FEE') ? 'fee'
          : memos.includes('AIRMINER_PURCHASE') || sent >= 10 - 1e-6 ? 'purchase' : 'fee';
    }
  } else if (t === 'AMMDeposit' || t === 'AMMWithdraw' || t === 'AMMCreate') entry.kind = 'liquidity';
  else if (t === 'NFTokenMint') entry.kind = 'mint';
  else if (entry.moves.length) entry.kind = 'trade';
  if (!mine && entry.kind === 'other' && !entry.moves.length) return null;
  return entry;
}

const add = (t: Totals, asset: string, v: number) => { t[asset] = (t[asset] || 0) + v; };

export function summarise(p: Portfolio) {
  const native = NETS[p.net].native;
  const rewards: Totals = {}, deposits: Totals = {}, withdrawals: Totals = {}, purchases: Totals = {}, appFees: Totals = {}, networkFees: Totals = {}, trades: Totals = {};
  for (const e of p.entries) {
    if (e.networkFee) add(networkFees, native, e.networkFee);
    for (const m of e.moves) {
      if (e.kind === 'reward') add(rewards, m.asset, m.value);
      else if (e.kind === 'deposit') add(deposits, m.asset, m.value);
      else if (e.kind === 'withdrawal') add(withdrawals, m.asset, -m.value);
      else if (e.kind === 'purchase') add(purchases, m.asset, -m.value);
      else if (e.kind === 'fee' || e.kind === 'activation') add(appFees, m.asset, -m.value);
      else if (e.kind === 'trade' || e.kind === 'liquidity') add(trades, m.asset, m.value);
    }
  }
  const pnl: Totals = {};
  for (const [a, v] of Object.entries(rewards)) add(pnl, a, v);
  for (const set of [purchases, appFees, networkFees]) for (const [a, v] of Object.entries(set)) add(pnl, a, -v);
  return { rewards, deposits, withdrawals, purchases, appFees, networkFees, trades, pnl };
}

/** Value in the native coin at today's price; `skipped` lists assets with no price. */
export function valueOf(totals: Totals, prices: Totals) {
  let value = 0;
  const skipped: string[] = [];
  for (const [asset, v] of Object.entries(totals)) {
    if (prices[asset] === undefined) { if (Math.abs(v) > 1e-9) skipped.push(asset); }
    else value += v * prices[asset];
  }
  return { value, skipped };
}

const dayKey = (t: number) => new Date(t).toDateString();
/** Rewards received per calendar day (local time), oldest first, in native value. */
export function dailyRewards(p: Portfolio, days = 30, now = Date.now()) {
  const out: { day: string; time: number; value: number; moves: Totals }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - i);
    out.push({ day: d.toDateString(), time: d.getTime(), value: 0, moves: {} });
  }
  const byDay = new Map(out.map(o => [o.day, o]));
  for (const e of p.entries) {
    const o = e.kind === 'reward' ? byDay.get(dayKey(e.at)) : undefined;
    if (o) for (const m of e.moves) add(o.moves, m.asset, m.value);
  }
  for (const o of out) o.value = valueOf(o.moves, p.prices).value;
  return out;
}

export function toCsv(p: Portfolio) {
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['date', 'kind', 'type', 'asset', 'amount', 'network_fee', 'counterparty', 'hash']];
  for (const e of p.entries) {
    const moves = e.moves.length ? e.moves : [{ asset: '', value: 0 }];
    moves.forEach((m, i) => rows.push([new Date(e.at).toISOString(), e.kind, e.type, m.asset, String(m.value), String(i ? 0 : e.networkFee), e.counterparty || '', e.hash]));
  }
  return rows.map(r => r.map(cell).join(',')).join('\n');
}

async function connect(nodes: string[]) {
  let last: any;
  for (const url of nodes) {
    const c = new Client(url, { connectionTimeout: 7000 });
    try { await c.connect(); return c; } catch (e) { last = e; }
  }
  throw last;
}

export async function loadPortfolio(net: NetworkId, address: string): Promise<Portfolio> {
  const cfg = NETS[net];
  // Public servers ration reads; start somewhere different each time and move on when one says no.
  let nodes = [...cfg.nodes];
  let c = await connect(nodes);
  const ask = async (req: any): Promise<any> => {
    for (let attempt = 0; ; attempt++) {
      try { return (await c.request(req) as any).result; } catch (e: any) {
        const limited = ['tooBusy', 'slowDown'].includes(e?.data?.error) || /rate.?limit|quota/i.test(`${e?.message} ${e?.data?.error_message}`);
        if (attempt >= 3 || !limited) throw e;
        if (nodes.length > 1) {
          nodes = [...nodes.slice(1), nodes[0]];
          c.disconnect().catch(() => {});
          c = await connect(nodes);
        }
        await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  };
  const out: Portfolio = { net, funded: true, truncated: false, entries: [], balances: [], reserve: 0, prices: { [cfg.native]: 1 }, at: Date.now() };
  try {
    let info: any;
    try { info = await ask({ command: 'account_info', account: address, ledger_index: 'validated' }); }
    catch (e: any) { if (e?.data?.error === 'actNotFound') return { ...out, funded: false }; throw e; }
    out.reserve = 1 + 0.2 * (info.account_data.OwnerCount || 0);
    out.balances.push({ asset: cfg.native, value: Number(dropsToXrp(info.account_data.Balance)) });
    let marker: unknown;
    do {
      const r = await ask({ command: 'account_lines', account: address, ledger_index: 'validated', limit: 400, marker });
      for (const l of r.lines) out.balances.push({ asset: assetName(net, l.currency, l.account), value: Number(l.balance) });
      marker = r.marker;
    } while (marker);
    for (let page = 0; page < 10; page++) {
      // A very busy wallet shows its newest history rather than nothing.
      const r = await ask({ command: 'account_tx', account: address, limit: 200, marker }).catch((e: any) => { if (page) return null; throw e; });
      if (!r) break;
      for (const row of r.transactions || []) {
        const e = classify(net, address, row);
        if (e) out.entries.push(e);
      }
      marker = r.marker;
      if (!marker) break;
    }
    out.truncated = !!marker;
    out.entries.sort((a, b) => b.at - a.at);
    for (const t of cfg.priced) {
      const r = await ask({ command: 'amm_info', asset: { currency: 'XRP' }, asset2: { currency: t.currency, issuer: t.issuer } }).catch(() => null);
      const price = r?.amm ? Number(dropsToXrp(r.amm.amount)) / Number(r.amm.amount2?.value) : NaN;
      if (price > 0 && Number.isFinite(price)) out.prices[t.asset] = price;
    }
    return out;
  } finally {
    c.disconnect().catch(() => {});
  }
}
