/**
 * LUMA payouts. The signing key lives only in this server's environment.
 * The server never trusts an amount from the browser: it works out the most a wallet can
 * have earned from what is on the ledger, and pays min(requested, that).
 */
import fs from "fs";
import path from "path";
import type { Express } from "express";
import { Client, Wallet, xrpToDrops, dropsToXrp, convertStringToHex, isValidClassicAddress } from "xrpl";

export const GENESIS = "rrsJ6WLyS4rUYJPfiT6gEnH8VbBz37VbMC";
const NODES = process.env.LUMA_NODES?.split(",") ?? ["wss://luma-node.aixalpha.workers.dev", "wss://node.starsky-luma.org", "wss://node.lumanetwork.org"];
export const MINER_PRICE = 10;
export const PURCHASE_MEMO = "AIRMINER_PURCHASE";
const PAYOUT_MEMO = "AIRMINER_PAYOUT";
const RATE = 0.25625 / 31536000;          // same rate the app displays
const MAX_MBPS = 100;                     // ceiling per miner, boosts included
export const PER_MINER_PER_SEC = MAX_MBPS * 1 * RATE;   // 1 Mbps = 1 hash
const MAX_WINDOW_S = 7 * 86400;           // unclaimed time counted at most
const COOLDOWN_MS = 5 * 60 * 1000;
const FILE = path.join(process.cwd(), "luma-payouts.json");

type State = Record<string, Record<string, number | undefined>>;

export const XRPL_FEE_WALLET = "rKxBBMmY969Ph1y63ddVfYyN7xmxwDfVq6";
const AIR_ISSUER = "rphatRpwXcPAo7CVm46dC78JAQ6kLMqb2M";
const RLUSD_ISSUER = "rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De";
const RLUSD = "524C555344000000000000000000000000000000";
const XRPL_MINER_PRICE = MINER_PRICE;
const AIR_PER_MINER_PER_SEC = MAX_MBPS * (100 / 86400);

/**
 * XRPL miners are real money, so there is no free-miner payout: only wallets that paid the
 * fee wallet at least the miner price count, one miner per 10 XRP paid.
 */
export function xrplEntitlement(txs: any[], address: string) {
  const skip = ["AIRMINER_USD_ACTIVATE", "COLLECTION_FEE"].map((m) => convertStringToHex(m).toUpperCase());
  let miners = 0;
  let since = Infinity;
  for (const row of txs) {
    const tx = row.tx_json || row.tx;
    const meta = row.meta;
    if (!tx || meta?.TransactionResult !== "tesSUCCESS" || tx.TransactionType !== "Payment"
      || tx.Account !== address || tx.Destination !== XRPL_FEE_WALLET) continue;
    if (tx.Memos?.some((m: any) => skip.includes(m.Memo?.MemoType?.toUpperCase()))) continue;
    const delivered = meta.delivered_amount ?? tx.Amount ?? tx.DeliverMax;
    if (typeof delivered !== "string") continue;
    const n = Math.floor(Number(dropsToXrp(delivered)) / XRPL_MINER_PRICE);
    if (n < 1) continue;
    miners += n;
    if (tx.date) since = Math.min(since, (tx.date + 946684800) * 1000);
  }
  return { miners, since };
}

interface Chain {
  id: "luma" | "xrpl"; seedVar: string; nodes: string[]; feeWallet: string; blocked: string[];
  native: string; stable: string; stableAmount: { currency: string; issuer: string }; extra?: string;
  entitlement: (txs: any[], address: string) => { miners: number; since: number };
}

const loadState = (): State => {
  if (!fs.existsSync(FILE)) return {};
  // A corrupt file must stop payouts, not silently reset everyone's clock.
  return JSON.parse(fs.readFileSync(FILE, "utf8"));
};
const saveState = (s: State) => {
  fs.writeFileSync(FILE + ".tmp", JSON.stringify(s, null, 2));
  fs.renameSync(FILE + ".tmp", FILE);
};

/** Miners a wallet is entitled to: one free miner, plus one per MINER_PRICE paid with the purchase memo. */
export function entitlement(txs: any[], address: string) {
  const memoHex = convertStringToHex(PURCHASE_MEMO).toUpperCase();
  let paid = 0;
  let since = Infinity;
  for (const row of txs) {
    const tx = row.tx_json || row.tx;
    const meta = row.meta;
    if (!tx || meta?.TransactionResult !== "tesSUCCESS") continue;
    const date = tx.date ? (tx.date + 946684800) * 1000 : Infinity;
    if (tx.TransactionType === "NFTokenMint" && tx.Account === address) since = Math.min(since, date);
    if (tx.TransactionType !== "Payment" || tx.Account !== address || tx.Destination !== GENESIS) continue;
    if (!tx.Memos?.some((m: any) => m.Memo?.MemoType?.toUpperCase() === memoHex)) continue;
    const delivered = meta.delivered_amount ?? tx.Amount ?? tx.DeliverMax;
    if (typeof delivered === "string") paid += Number(dropsToXrp(delivered));
  }
  return { miners: 1 + Math.floor((paid + 1e-9) / MINER_PRICE), since };
}

export const ACTIVATION_FEE = 25;

/** USD rewards need a one-time 25 LUMA activation payment from the wallet. */
export function usdActivated(txs: any[], address: string, feeWallet = GENESIS) {
  const memoHex = convertStringToHex("AIRMINER_USD_ACTIVATE").toUpperCase();
  return txs.some((row) => {
    const tx = row.tx_json || row.tx;
    const delivered = row.meta?.delivered_amount ?? tx?.Amount ?? tx?.DeliverMax;
    return row.meta?.TransactionResult === "tesSUCCESS" && tx?.TransactionType === "Payment"
      && tx.Account === address && tx.Destination === feeWallet
      && tx.Memos?.some((m: any) => m.Memo?.MemoType?.toUpperCase() === memoHex)
      && typeof delivered === "string" && Number(dropsToXrp(delivered)) >= ACTIVATION_FEE;
  });
}

export function maxPayable(miners: number, fromMs: number, nowMs: number) {
  const seconds = Math.min(MAX_WINDOW_S, Math.max(0, (nowMs - fromMs) / 1000));
  return miners * PER_MINER_PER_SEC * seconds;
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
  for (let page = 0; page < 10; page++) {
    const r: any = await c.request({ command: "account_tx", account, limit: 200, marker } as any);
    out.push(...(r.result.transactions || []));
    marker = r.result.marker;
    if (!marker) break;
  }
  return out;
}

async function usdPrice(c: Client, stable: { currency: string; issuer: string }): Promise<number | null> {
  try {
    const r: any = await c.request({ command: "amm_info", asset: { currency: "XRP" }, asset2: stable } as any);
    const price = Number(r.result.amm.amount2.value) / Number(dropsToXrp(r.result.amm.amount));
    return Number.isFinite(price) && price > 0 ? price : null;
  } catch { return null; }
}

const busy = new Set<string>();
// Payouts are signed one at a time so they never race for the same account sequence.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
};

function mount(app: Express, chain: Chain) {
  const seed = process.env[chain.seedVar];
  const assets = [chain.native, chain.stable, ...(chain.extra ? [chain.extra] : [])];

  app.get(`/api/${chain.id}/status`, (_req, res) => {
    let address: string | null = null;
    try { if (seed) address = Wallet.fromSeed(seed).address; } catch { /* bad seed */ }
    res.json({ ready: !!address && !chain.blocked.includes(address), address });
  });

  app.post(`/api/${chain.id}/collect`, async (req, res) => {
    const { address, asset, amount } = req.body || {};
    if (typeof address !== "string" || !isValidClassicAddress(address)) return res.status(400).json({ error: "Invalid address" });
    if (!assets.includes(asset)) return res.status(400).json({ error: `Only ${assets.join(", ")} can be collected here` });
    const requested = Number(amount);
    if (!Number.isFinite(requested) || requested <= 0) return res.status(400).json({ error: "Invalid amount" });
    if (!seed) return res.status(503).json({ error: "Payouts are not switched on yet (${chain.seedVar} is not set on the server)." });
    if (busy.has(chain.id + address)) return res.status(409).json({ error: "A collection for this wallet is already running" });
    busy.add(chain.id + address);
    let client: Client | null = null;
    try {
      const payer = Wallet.fromSeed(seed);
      // USD sent by its issuer is newly minted USD; a payout wallet must hold its funds instead.
      if (chain.blocked.includes(payer.address)) return res.status(503).json({ error: "The payout wallet must not be an issuer wallet." });
      client = await connect(chain.nodes);
      const c = client;
      await serial(async () => {
        const state = loadState();
        const now = Date.now();
        const key = chain.id === "luma" ? address : `xrpl:${address}`;
        const last = state[key]?.[asset];
        if (last && now - last < COOLDOWN_MS) return res.status(429).json({ error: "Collected recently. Wait 5 minutes." });

        const txs = await history(c, address);
        const { miners, since } = chain.entitlement(txs, address);
        if (!Number.isFinite(since)) return res.status(403).json({ error: "No paid or minted miner was found for this wallet." });
        let max = maxPayable(miners, last ?? since, now);
        if (asset === chain.extra) max *= AIR_PER_MINER_PER_SEC / PER_MINER_PER_SEC;
        if (asset === chain.stable) {
          if (!usdActivated(txs, address, chain.feeWallet)) return res.status(403).json({ error: `Activate ${chain.stable} first (one-time 25 ${chain.native}).` });
          const price = await usdPrice(c, chain.stableAmount);
          if (!price) return res.status(503).json({ error: "No price available right now." });
          max *= price;
        }
        const pay = Math.floor(Math.min(requested, max) * 1e6) / 1e6;
        if (pay < 0.000001) return res.status(400).json({ error: "Nothing to collect yet." });

        const tx = await c.autofill({
          TransactionType: "Payment",
          Account: payer.address,
          Destination: address,
          Amount: asset === chain.native ? xrpToDrops(pay.toFixed(6))
            : { ...(asset === chain.stable ? chain.stableAmount : { currency: "AIR", issuer: AIR_ISSUER }), value: pay.toFixed(6) },
          Memos: [{ Memo: { MemoType: convertStringToHex(PAYOUT_MEMO), MemoData: convertStringToHex(asset) } }],
        } as any);
        const signed = payer.sign(tx);

        // Start the clock before submitting: if the outcome is unknown we must not pay twice.
        state[key] = { ...state[key], [asset]: now };
        saveState(state);
        const done: any = await c.submitAndWait(signed.tx_blob);
        const result = done.result.meta?.TransactionResult;
        if (result !== "tesSUCCESS") {
          state[key][asset] = last;
          saveState(state);
          return res.status(502).json({ error: `Payout failed: ${result}` });
        }
        res.json({ paid: pay, hash: signed.hash });
      });
    } catch (e: any) {
      console.error(`${chain.id} collect failed:`, e);
      if (!res.headersSent) res.status(502).json({ error: e?.message || "Payout failed" });
    } finally {
      busy.delete(chain.id + address);
      client?.disconnect().catch(() => {});
    }
  });
}

export function mountLuma(app: Express) {
  mount(app, {
    id: "luma", seedVar: "LUMA_PAYOUT_SEED", nodes: NODES, feeWallet: GENESIS, blocked: [GENESIS],
    native: "LUMA", stable: "USD", stableAmount: { currency: "USD", issuer: GENESIS }, entitlement,
  });
  mount(app, {
    id: "xrpl", seedVar: "XRPL_PAYOUT_SEED", feeWallet: XRPL_FEE_WALLET, blocked: [AIR_ISSUER, RLUSD_ISSUER],
    nodes: process.env.XRPL_NODES?.split(",") ?? ["wss://xrplcluster.com", "wss://s1.ripple.com", "wss://s2.ripple.com"],
    native: "XRP", stable: "RLUSD", stableAmount: { currency: RLUSD, issuer: RLUSD_ISSUER }, extra: "AIR",
    entitlement: xrplEntitlement,
  });
}
