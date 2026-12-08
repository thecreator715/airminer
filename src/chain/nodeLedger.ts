/** A Master Node's public history, read straight from its account on the ledger. */
import { getBalanceChanges } from 'xrpl';
import { ChainClient } from './client';
import { nodeUrl, storageKey } from './config';
import { keep, remember } from './rate';

export const AIR_ISSUER = 'rphatRpwXcPAo7CVm46dC78JAQ6kLMqb2M';
export interface NodeTx { hash: string; at: number; type: string; air: number; other: string }
export interface NodeHistory { reserve: number; txs: NodeTx[]; partial: boolean; at: number; ledger?: number }
export interface Member { address: string; sent: number; received: number; payments: number; first: number; last: number }

const key = (address: string) => storageKey(`airminer_node_hist_${address}`);
export const cachedNode = (address: string) => remember<NodeHistory>(key(address));
const running = new Map<string, Promise<NodeHistory>>();

/** One read at a time per node, and none at all while the saved copy is under 45 seconds old. */
export function loadNode(address: string, force = false): Promise<NodeHistory> {
  const saved = cachedNode(address);
  if (!force && saved && Date.now() - saved.at < 45000) return Promise.resolve(saved);
  let job = running.get(address);
  if (!job) {
    job = read(address, saved).then(h => { keep(key(address), h); return h; }).finally(() => running.delete(address));
    running.set(address, job);
  }
  return job;
}

/** After the first full read only transactions newer than the saved ones are asked for. */
async function read(address: string, saved: NodeHistory | null): Promise<NodeHistory> {
  const client = new ChainClient(nodeUrl());
  await client.connect();
  try {
    const lines: any = await client.request({ command: 'account_lines', account: address, peer: AIR_ISSUER });
    const reserve = Number(lines.result.lines.find((l: any) => l.currency === 'AIR')?.balance || 0);
    const txs: NodeTx[] = [];
    let marker: unknown;
    let ledger = saved?.ledger || 0;
    const since = ledger ? { ledger_index_min: ledger + 1 } : {};
    for (let page = 0; page < 5; page++) {
      const r: any = await client.request({ command: 'account_tx', account: address, limit: 200, marker, ...since } as any);
      for (const row of r.result.transactions) {
        const tx = row.tx_json || row.tx;
        ledger = Math.max(ledger, Number(row.ledger_index || tx?.ledger_index) || 0);
        if (!tx || row.meta?.TransactionResult !== 'tesSUCCESS') continue;
        const mine = (getBalanceChanges(row.meta).find(c => c.account === address)?.balances || []) as any[];
        const air = mine.filter(b => b.currency === 'AIR' && b.issuer === AIR_ISSUER).reduce((a, b) => a + Number(b.value), 0);
        txs.push({ hash: row.hash || tx.hash, at: tx.date ? (tx.date + 946684800) * 1000 : 0, type: tx.TransactionType, air, other: tx.Account === address ? tx.Destination || '' : tx.Account });
      }
      marker = r.result.marker;
      if (!marker) break;
    }
    // Too much happened since the saved copy to bridge the gap, so the new pages stand alone.
    const old = marker ? [] : saved?.txs || [];
    const seen = new Set(txs.map(t => t.hash));
    const all = [...txs, ...old.filter(t => !seen.has(t.hash))].sort((a, b) => b.at - a.at);
    return { reserve, txs: all.slice(0, 1000), partial: !!marker || all.length > 1000 || (!!old.length && !!saved?.partial), at: Date.now(), ledger };
  } finally {
    await client.disconnect();
  }
}

/** Wallets that have paid AIR into the node. The issuer is the token's source, not a member. */
export function members(txs: NodeTx[]): Member[] {
  const map = new Map<string, Member>();
  const rows = txs.filter(t => t.type === 'Payment' && t.air && t.other && t.other !== AIR_ISSUER);
  for (const t of [...rows].reverse()) {
    const m = map.get(t.other) || { address: t.other, sent: 0, received: 0, payments: 0, first: t.at, last: t.at };
    if (t.air > 0) { m.sent += t.air; m.payments++; } else m.received -= t.air;
    m.last = t.at;
    map.set(t.other, m);
  }
  return [...map.values()].filter(m => m.payments > 0).sort((a, b) => b.sent - a.sent);
}

/** Per local day: AIR in, AIR out, and the reserve at the end of that day (worked back from today's). */
export function days(h: NodeHistory, count: number, now = Date.now()) {
  const out = Array.from({ length: count }, (_, i) => {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (count - 1 - i));
    return { time: d.getTime(), in: 0, out: 0, reserve: 0 };
  });
  let balance = h.reserve, next = 0;
  for (let i = count - 1; i >= 0; i--) {
    const end = i === count - 1 ? Infinity : out[i + 1].time;
    // Undo everything that happened after this day ended.
    while (next < h.txs.length && h.txs[next].at >= end) balance -= h.txs[next++].air;
    out[i].reserve = balance;
    for (const t of h.txs) if (t.at >= out[i].time && t.at < end) { if (t.air > 0) out[i].in += t.air; else out[i].out -= t.air; }
  }
  return out;
}
