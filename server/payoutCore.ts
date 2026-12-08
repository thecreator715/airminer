/**
 * Payout rules for XRPL and LUMA, shared by the Node server and the Cloudflare Worker.
 * The signing key lives only in the server's secrets. A browser amount is only ever a ceiling:
 * the most a wallet can have earned is worked out from the ledger.
 */
import { Client, Wallet, xrpToDrops, dropsToXrp, convertStringToHex, isValidClassicAddress } from "xrpl";
import { verify, deriveAddress } from "ripple-keypairs";

export const GENESIS = "rrsJ6WLyS4rUYJPfiT6gEnH8VbBz37VbMC";
export const XRPL_FEE_WALLET = "rKxBBMmY969Ph1y63ddVfYyN7xmxwDfVq6";
/** Used briefly as the fee wallet; it is the AIR issuer, so only tagged purchases to it count. */
export const XRPL_OLD_FEE_WALLET = "rphatRpwXcPAo7CVm46dC78JAQ6kLMqb2M";
const AIR_ISSUER = "rphatRpwXcPAo7CVm46dC78JAQ6kLMqb2M";
const RLUSD_ISSUER = "rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De";
const RLUSD = "524C555344000000000000000000000000000000";
export const MINER_PRICE = 10;
export const ACTIVATION_FEE = 25;
export const PURCHASE_MEMO = "AIRMINER_PURCHASE";
const PAYOUT_MEMO = "AIRMINER_PAYOUT";
const RATE = 0.25625 / 31536000;          // same rate the app displays
const MAX_MBPS = 100;                     // ceiling per miner, boosts included
export const PER_MINER_PER_SEC = MAX_MBPS * 1 * RATE;   // 1 Mbps = 1 hash
const AIR_PER_MINER_PER_SEC = MAX_MBPS * (100 / 86400);
const MAX_WINDOW_S = 7 * 86400;           // unclaimed time counted at most
const SIGNATURE_MS = 4 * 60 * 1000;

export const collectMessage = (network: string, address: string, items: { asset: string; amount: number }[], ts: number) =>
  `airminer-collect|${network}|${address}|${items.map((i) => `${i.asset}=${i.amount}`).join(",")}|${ts}`;

const memo = (name: string) => convertStringToHex(name).toUpperCase();
const hasMemo = (tx: any, name: string) => !!tx.Memos?.some((m: any) => m.Memo?.MemoType?.toUpperCase() === memo(name));
const ok = (row: any) => row.meta?.TransactionResult === "tesSUCCESS";
const txOf = (row: any) => row.tx_json || row.tx;
const delivered = (row: any) => row.meta?.delivered_amount ?? txOf(row)?.Amount ?? txOf(row)?.DeliverMax;
const when = (tx: any) => (tx.date ? (tx.date + 946684800) * 1000 : Infinity);

/** LUMA: one free miner, plus one per MINER_PRICE paid with the purchase memo. */
export function entitlement(txs: any[], address: string) {
  let paid = 0;
  let since = Infinity;
  for (const row of txs) {
    const tx = txOf(row);
    if (!tx || !ok(row)) continue;
    if (tx.TransactionType === "NFTokenMint" && tx.Account === address) since = Math.min(since, when(tx));
    if (tx.TransactionType !== "Payment" || tx.Account !== address || tx.Destination !== GENESIS || !hasMemo(tx, PURCHASE_MEMO)) continue;
    if (typeof delivered(row) === "string") paid += Number(dropsToXrp(delivered(row)));
  }
  return { miners: 1 + Math.floor((paid + 1e-9) / MINER_PRICE), since };
}

/** XRPL is real money, so no free-miner payout: one miner per 10 XRP paid to the fee wallet. */
export function xrplEntitlement(txs: any[], address: string) {
  let miners = 0;
  let since = Infinity;
  for (const row of txs) {
    const tx = txOf(row);
    if (!tx || !ok(row) || tx.TransactionType !== "Payment" || tx.Account !== address) continue;
    if (!(tx.Destination === XRPL_FEE_WALLET || (tx.Destination === XRPL_OLD_FEE_WALLET && hasMemo(tx, PURCHASE_MEMO)))) continue;
    if (hasMemo(tx, "AIRMINER_USD_ACTIVATE") || hasMemo(tx, "COLLECTION_FEE")) continue;
    if (typeof delivered(row) !== "string") continue;
    const n = Math.floor(Number(dropsToXrp(delivered(row))) / MINER_PRICE);
    if (n < 1) continue;
    miners += n;
    since = Math.min(since, when(tx));
  }
  return { miners, since };
}

/** USD/RLUSD rewards need a one-time activation payment from the wallet. */
export function usdActivated(txs: any[], address: string, feeWallets: string[] = [GENESIS]) {
  return txs.some((row) => {
    const tx = txOf(row);
    const amount = delivered(row);
    return ok(row) && tx?.TransactionType === "Payment" && tx.Account === address && feeWallets.includes(tx.Destination)
      && hasMemo(tx, "AIRMINER_USD_ACTIVATE") && typeof amount === "string" && Number(dropsToXrp(amount)) >= ACTIVATION_FEE;
  });
}

export function maxPayable(miners: number, fromMs: number, nowMs: number) {
  const seconds = Math.min(MAX_WINDOW_S, Math.max(0, (nowMs - fromMs) / 1000));
  return miners * PER_MINER_PER_SEC * seconds;
}

export interface Chain {
  id: "luma" | "xrpl"; network: "LUMA" | "XRPL"; seedVar: string; nodes: string[]; feeWallets: string[]; blocked: string[];
  native: string; stable: string; stableAmount: { currency: string; issuer: string }; extra?: string;
  entitlement: (txs: any[], address: string) => { miners: number; since: number };
}

export function chains(env: Record<string, any>): Record<"luma" | "xrpl", Chain> {
  return {
    luma: {
      id: "luma", network: "LUMA", seedVar: "LUMA_PAYOUT_SEED", feeWallets: [GENESIS], blocked: [GENESIS],
      nodes: env.LUMA_NODES?.split(",") ?? ["wss://luma-node.aixalpha.workers.dev", "wss://node.starsky-luma.org", "wss://node.lumanetwork.org"],
      native: "LUMA", stable: "USD", stableAmount: { currency: "USD", issuer: GENESIS }, entitlement,
    },
    xrpl: {
      id: "xrpl", network: "XRPL", seedVar: "XRPL_PAYOUT_SEED", feeWallets: [XRPL_FEE_WALLET, XRPL_OLD_FEE_WALLET], blocked: [RLUSD_ISSUER, AIR_ISSUER],
      nodes: env.XRPL_NODES?.split(",") ?? ["wss://xrplcluster.com", "wss://s1.ripple.com", "wss://s2.ripple.com"],
      native: "XRP", stable: "RLUSD", stableAmount: { currency: RLUSD, issuer: RLUSD_ISSUER }, extra: "AIR",
      entitlement: xrplEntitlement,
    },
  };
}

/** What has been paid. `upto` is how far the wallet's earning time has been used up. */
export interface Paid { last: number; upto: number; pending?: { hash: string; lls: number; before: Paid | null } }
export interface Store {
  lock(chain: string): Promise<boolean>;
  unlock(chain: string): Promise<void>;
  get(key: string, asset: string): Promise<Paid | null>;
  set(key: string, asset: string, value: Paid | null): Promise<void>;
  spent(chain: string, asset: string, since: number): Promise<number>;
  log(entry: { chain: string; asset: string; amount: number; address: string; hash: string; at: number }): Promise<void>;
  unlog(hash: string): Promise<void>;
  /** What the admin gave this wallet, or whether payouts to it are stopped. */
  grant?(chain: string, address: string): Promise<{ miners: number; since: number; blocked: boolean } | null>;
}

async function connect(nodes: string[]) {
  let last: unknown;
  for (const url of nodes) {
    const c = new Client(url, { connectionTimeout: 7000 });
    try { await c.connect(); return c; } catch (e) { last = e; }
  }
  throw new Error(`No node reachable: ${(last as Error)?.message}`);
}

async function history(c: Client, account: string) {
  const out: any[] = [];
  let marker: unknown;
  for (let page = 0; page < 30; page++) {
    const r: any = await c.request({ command: "account_tx", account, limit: 200, marker } as any);
    out.push(...(r.result.transactions || []));
    marker = r.result.marker;
    if (!marker) break;
  }
  return out;
}

/** Miner NFTs the operator minted (burnable, so taking one back also ends its earnings). */
async function giftNfts(c: Client, account: string, issuers: string[]) {
  const uri = convertStringToHex("AIR MINER PLATFORM MINER");
  let marker: unknown;
  let n = 0;
  do {
    const r: any = await c.request({ command: "account_nfts", account, limit: 400, marker } as any);
    n += (r.result.account_nfts || []).filter((t: any) => issuers.includes(t.Issuer) && t.Flags & 1 && t.URI?.toUpperCase() === uri).length;
    marker = r.result.marker;
  } while (marker);
  return n;
}

/** Settles a payment whose outcome was never seen. Returns the record to carry on from, or "wait". */
async function settle(c: Client, store: Store, key: string, asset: string, record: Paid | null): Promise<Paid | null | "wait"> {
  const p = record?.pending;
  if (!record || !p) return record;
  // Read the ledger height first: a payment absent after this point can no longer be included.
  const server: any = await c.request({ command: "ledger", ledger_index: "validated" } as any);
  const height = Number(server.result.ledger_index ?? server.result.ledger?.ledger_index);
  let found: any = null;
  try {
    found = (await c.request({ command: "tx", transaction: p.hash } as any) as any).result;
  } catch (e: any) {
    if (e?.data?.error !== "txnNotFound") throw e;
  }
  if (found?.validated && found.meta?.TransactionResult === "tesSUCCESS") {
    const settled = { last: record.last, upto: record.upto };
    await store.set(key, asset, settled);
    return settled;
  }
  if (found?.validated || (!found && height > p.lls)) {
    await store.set(key, asset, p.before);
    await store.unlog(p.hash);
    return p.before;
  }
  return "wait";
}

const payerOf = (chain: Chain, seed?: string) => {
  try {
    const w = seed ? Wallet.fromSeed(seed.trim()) : null;
    // An issuer would create new tokens when paying, so issuers may not pay out.
    return w && !chain.blocked.includes(w.address) ? w : null;
  } catch { return null; }
};

/** Ready only when the payout wallet is set and actually funded. */
export async function status(chain: Chain, seed?: string) {
  const payer = payerOf(chain, seed);
  const out = { ready: false, stableReady: false, address: payer?.address ?? null };
  if (!payer) return out;
  let c: Client | null = null;
  try {
    c = await connect(chain.nodes);
    const info: any = await c.request({ command: "account_info", account: payer.address } as any);
    out.ready = Number(dropsToXrp(info.result.account_data.Balance)) > 1.5;
    const lines: any = await c.request({ command: "account_lines", account: payer.address, peer: chain.stableAmount.issuer } as any);
    out.stableReady = out.ready && lines.result.lines.some((l: any) => l.currency === chain.stableAmount.currency && Number(l.balance) > 0);
  } catch (e) {
    console.warn(`${chain.id} status:`, (e as Error).message);
  } finally {
    c?.disconnect().catch(() => {});
  }
  return out;
}

/**
 * Pays every asset a wallet asks for in one go: the ledger history is read once, the payments are signed with
 * consecutive sequence numbers, sent together and confirmed together. The number of miners makes no difference
 * to the number of payments (one per asset).
 */
export async function collect(chain: Chain, env: Record<string, any>, store: Store, body: any): Promise<[number, any]> {
  const { address, items, ts, publicKey, signature } = body || {};
  const assets = [chain.native, chain.stable, ...(chain.extra ? [chain.extra] : [])];
  if (typeof address !== "string" || !isValidClassicAddress(address)) return [400, { error: "Invalid address" }];
  if (!Array.isArray(items) || !items.length || items.length > assets.length) return [400, { error: "Nothing to collect" }];
  const wanted = items.map((i: any) => ({ asset: String(i?.asset), amount: Number(i?.amount) }));
  if (wanted.some((i) => !assets.includes(i.asset)) || new Set(wanted.map((i) => i.asset)).size !== wanted.length) return [400, { error: `Only ${assets.join(", ")} can be collected here` }];
  if (wanted.some((i) => !Number.isFinite(i.amount) || i.amount <= 0)) return [400, { error: "Invalid amount" }];
  if (!(Math.abs(Date.now() - Number(ts)) < SIGNATURE_MS)) return [400, { error: "Request expired. Check this device's clock." }];
  let signed = false;
  try {
    signed = deriveAddress(publicKey) === address
      && verify(convertStringToHex(collectMessage(chain.network, address, wanted, ts)), signature, publicKey);
  } catch { /* malformed key or signature */ }
  if (!signed) return [403, { error: "Signature does not match this wallet" }];
  const payer = payerOf(chain, env[chain.seedVar]);
  if (!payer) return [503, { error: `Payouts are not switched on for ${chain.network} yet.` }];
  // Only one request signs at a time, so two never take the same account sequence. Confirming happens after.
  if (!(await store.lock(chain.id))) return [409, { error: "Another payout is being sent. Try again in a few seconds." }];
  let locked = true;
  const unlock = async () => { if (locked) { locked = false; await store.unlock(chain.id); } };
  let c: Client | null = null;
  const results: { asset: string; paid?: number; hash?: string; error?: string; code?: number }[] = [];
  const sent: { asset: string; pay: number; hash: string; blob: string }[] = [];
  const key = `${chain.id}:${address}`;
  try {
    c = await connect(chain.nodes);
    const now = Date.now();
    const gift = await store.grant?.(chain.id, address);
    if (gift?.blocked) return [403, { error: "Payouts are stopped for this wallet. Contact the operator." }];
    const txs = await history(c, address);
    let { miners, since } = chain.entitlement(txs, address);
    if (gift && gift.miners > 0) { miners += gift.miners; since = Math.min(since, gift.since); }
    const given = await giftNfts(c, address, chain.feeWallets);
    if (given > 0) {
      miners += given;
      since = Math.min(since, ...txs.filter((r) => ["NFTokenAcceptOffer", "NFTokenMint"].includes(txOf(r)?.TransactionType) && txOf(r).Account === address && ok(r)).map((r) => when(txOf(r))));
    }
    if (!Number.isFinite(since)) return [403, { error: "No paid or minted miner was found for this wallet." }];

    const info: any = await c.request({ command: "account_info", account: payer.address, ledger_index: "current" } as any);
    let sequence = Number(info.result.account_data.Sequence);
    const fail = (asset: string, code: number, error: string) => results.push({ asset, code, error });

    for (const { asset, amount: requested } of wanted) {
      const before = await settle(c, store, key, asset, await store.get(key, asset));
      if (before === "wait") { fail(asset, 409, "Your last payout is still confirming. Try again shortly."); continue; }
      // No cooldown, but a request signed before the last payout cannot be replayed.
      if (before && Number(ts) <= before.last) { fail(asset, 409, "This request was already used. Collect again."); continue; }
      const from = Math.max(before?.upto ?? since, now - MAX_WINDOW_S * 1000);
      let max = maxPayable(miners, from, now);
      if (asset === chain.extra) max *= AIR_PER_MINER_PER_SEC / PER_MINER_PER_SEC;
      if (asset === chain.stable) {
        if (!usdActivated(txs, address, chain.feeWallets)) { fail(asset, 403, `Activate ${chain.stable} first (one-time ${ACTIVATION_FEE} ${chain.native}).`); continue; }
        const r: any = await c.request({ command: "amm_info", asset: { currency: "XRP" }, asset2: chain.stableAmount } as any).catch(() => null);
        const price = r?.result?.amm ? Number(r.result.amm.amount2.value) / Number(dropsToXrp(r.result.amm.amount)) : 0;
        if (!(price > 0 && Number.isFinite(price))) { fail(asset, 503, "No price available right now."); continue; }
        max *= price;
      }
      const cap = Number(env[`CAP_${asset}`]);
      const left = cap > 0 ? cap - (await store.spent(chain.id, asset, now - 86400000)) : Infinity;
      const pay = Math.floor(Math.min(requested, max, left) * 1e6) / 1e6;
      if (pay < 0.000001) { fail(asset, 400, left < 0.000001 ? `Today's ${asset} payout limit is reached. Try again tomorrow.` : "Nothing to collect yet."); continue; }

      // Check what the payout wallet really holds before signing.
      const token = asset === chain.stable ? chain.stableAmount : { currency: "AIR", issuer: AIR_ISSUER };
      let holds = 0;
      if (asset === chain.native) {
        holds = Number(dropsToXrp(info.result.account_data.Balance)) - 1 - 0.2 * (info.result.account_data.OwnerCount || 0) - 0.001;
      } else {
        const r: any = await c.request({ command: "account_lines", account: payer.address, peer: token.issuer } as any);
        holds = Number(r.result.lines.find((l: any) => l.currency === token.currency)?.balance || 0);
      }
      if (holds < pay) { fail(asset, 503, `The payout wallet is low on ${asset}. Your rewards are kept.`); continue; }

      const tx = await c.autofill({
        TransactionType: "Payment",
        Account: payer.address,
        Destination: address,
        Sequence: sequence,
        Amount: asset === chain.native ? xrpToDrops(pay.toFixed(6)) : { ...token, value: pay.toFixed(6) },
        Memos: [{ Memo: { MemoType: convertStringToHex(PAYOUT_MEMO), MemoData: convertStringToHex(asset) } }],
      } as any);
      const blob = payer.sign(tx);
      sequence += 1;

      // Record before submitting: if the outcome is unknown we must not pay twice.
      // Only the share of earning time that was paid for is used up.
      const spent = { last: now, upto: Math.round(from + (now - from) * Math.min(1, pay / max)) };
      await store.set(key, asset, { ...spent, pending: { hash: blob.hash, lls: Number(tx.LastLedgerSequence), before } });
      await store.log({ chain: chain.id, asset, amount: pay, address, hash: blob.hash, at: now });
      sent.push({ asset, pay, hash: blob.hash, blob: blob.tx_blob });
    }

    // Send in sequence order. A payment whose fate is unclear stays pending and is settled from the ledger.
    for (const p of sent) await c.request({ command: "submit", tx_blob: p.blob } as any).catch((e: any) => console.warn(`${chain.id} submit:`, e?.message));
    await unlock();

    // Confirm them all together.
    const waiting = new Map(sent.map((p) => [p.asset, p]));
    for (let attempt = 0; attempt < 20 && waiting.size; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 1000));
      for (const p of [...waiting.values()]) {
        const record = await store.get(key, p.asset);
        const outcome = await settle(c, store, key, p.asset, record).catch(() => "wait" as const);
        if (outcome === "wait") continue;
        waiting.delete(p.asset);
        if (record?.pending && outcome === record.pending.before) results.push({ asset: p.asset, code: 502, error: "The ledger rejected this payment. Your rewards are kept." });
        else results.push({ asset: p.asset, paid: p.pay, hash: p.hash });
      }
    }
    for (const p of waiting.values()) results.push({ asset: p.asset, code: 409, error: "Still confirming. It will show in your wallet or be returned to your rewards." });
  } catch (e: any) {
    console.error(`${chain.id} collect failed:`, e);
    if (!results.some((r) => r.paid)) return [502, { error: e?.message || "Payout failed" }];
  } finally {
    await unlock();
    c?.disconnect().catch(() => {});
  }
  if (results.some((r) => r.paid)) return [200, { results }];
  return [results[0]?.code || 502, { error: results.map((r) => `${r.asset}: ${r.error}`).join("; "), results }];
}
