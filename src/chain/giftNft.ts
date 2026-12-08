// Gift miner NFTs. Signed on this device by an operator wallet already saved in the app; the key is never sent anywhere.
// Minted burnable, so the operator can take them back from whoever holds them.
import { Client, Wallet, convertStringToHex } from 'xrpl';
import type { NetworkId } from './config';
import { NETS } from './portfolio';

const URIS = { Platform: 'AIR MINER PLATFORM MINER', Oracle: 'AIR MINER ORACLE MINER', 'Air Node': 'AIR MINER AIR NODE' };
const PLATFORM = convertStringToHex(URIS.Platform).toUpperCase();
const kindOf = (uri?: string) => Object.entries(URIS).find(([, v]) => convertStringToHex(v).toUpperCase() === uri?.toUpperCase())?.[0];
const BURNABLE = 1, TRANSFERABLE = 8, SELL = 1;

export interface HeldMiner { id: string; kind: string; issuer: string; removable: boolean; waiting: boolean }

/** The operator wallet saved on this device, if there is one. */
export function operatorWallet(net: NetworkId): Wallet | null {
  try {
    const saved: any[] = JSON.parse(localStorage.getItem(net === 'LUMA' ? 'airminer_wallets__luma' : 'airminer_wallets') || '[]');
    for (const address of NETS[net].app) {
      const w = saved.find(x => x?.address === address && x.seed);
      if (w) return Wallet.fromSeed(w.seed);
    }
  } catch { /* unreadable storage */ }
  return null;
}

async function open(net: NetworkId): Promise<Client> {
  let last: unknown;
  for (const url of NETS[net].nodes) {
    const c = new Client(url, { connectionTimeout: 8000 });
    try { await c.connect(); return c; } catch (e) { last = e; }
  }
  throw last;
}

async function nfts(c: Client, account: string) {
  const out: any[] = [];
  let marker: unknown;
  do {
    const r: any = await c.request({ command: 'account_nfts', account, limit: 400, marker } as any).catch((e: any) => {
      if (e?.data?.error === 'actNotFound') return { result: { account_nfts: [] } };
      throw e;
    });
    out.push(...r.result.account_nfts);
    marker = r.result.marker;
  } while (marker);
  return out;
}

const offers = async (c: Client, id: string): Promise<any[]> =>
  c.request({ command: 'nft_sell_offers', nft_id: id } as any).then((r: any) => r.result.offers || [], (e: any) => {
    if (e?.data?.error === 'objectNotFound') return [];
    throw e;
  });

/** Every miner NFT the wallet holds, plus ones sent to it that it has not accepted yet. */
export async function minersOf(net: NetworkId, address: string): Promise<HeldMiner[]> {
  const c = await open(net);
  try {
    const mine = operatorWallet(net)?.address;
    const row = (n: any, waiting: boolean): HeldMiner => ({ id: n.NFTokenID, kind: kindOf(n.URI)!, issuer: n.Issuer, waiting, removable: n.Issuer === mine && !!(n.Flags & BURNABLE) });
    const out = (await nfts(c, address)).filter(n => kindOf(n.URI)).map(n => row(n, false));
    if (mine && mine !== address) {
      for (const n of (await nfts(c, mine)).filter(n => kindOf(n.URI) && n.Flags & BURNABLE)) {
        if ((await offers(c, n.NFTokenID)).some(o => o.destination === address)) out.push(row(n, true));
      }
    }
    return out;
  } finally { c.disconnect().catch(() => {}); }
}

/** Sends transactions ten at a time with consecutive sequence numbers and returns the validated results. */
async function batch(c: Client, wallet: Wallet, txs: any[], progress: (done: number) => void) {
  const results: any[] = [];
  for (let i = 0; i < txs.length; i += 10) {
    const info: any = await c.request({ command: 'account_info', account: wallet.address, ledger_index: 'current' } as any);
    let sequence = Number(info.result.account_data.Sequence);
    const signed = [];
    for (const tx of txs.slice(i, i + 10)) signed.push(wallet.sign(await c.autofill({ ...tx, Account: wallet.address, Sequence: sequence++ })));
    for (const s of signed) await c.request({ command: 'submit', tx_blob: s.tx_blob } as any);
    for (const s of signed) {
      let result: any;
      for (let attempt = 0; attempt < 30 && !result?.validated; attempt++) {
        await new Promise(r => setTimeout(r, 1000));
        result = await c.request({ command: 'tx', transaction: s.hash } as any).then((r: any) => r.result, () => null);
      }
      if (!result?.validated) throw new Error('The ledger has not confirmed yet. Wait a minute, then check Miners before sending more.');
      if (result.meta.TransactionResult !== 'tesSUCCESS') throw new Error(`Ledger refused: ${result.meta.TransactionResult}`);
      results.push(result);
      progress(results.length);
    }
  }
  return results;
}

/** Mints (or reuses unsent stock) and offers `count` platform miners to the wallet, free. */
export async function sendMiners(net: NetworkId, to: string, count: number, say: (text: string) => void) {
  const wallet = operatorWallet(net);
  if (!wallet) throw new Error('The operator wallet is not saved in the app on this device.');
  const c = await open(net);
  try {
    await c.request({ command: 'account_info', account: to } as any).catch(() => { throw new Error('That wallet is not activated on this network.'); });
    const stock: string[] = [];
    for (const n of (await nfts(c, wallet.address)).filter(n => n.URI?.toUpperCase() === PLATFORM && n.Flags & BURNABLE)) {
      if (stock.length < count && to !== wallet.address && !(await offers(c, n.NFTokenID)).length) stock.push(n.NFTokenID);
    }
    const minted = await batch(c, wallet, Array.from({ length: count - stock.length }, () => ({ TransactionType: 'NFTokenMint', URI: PLATFORM, NFTokenTaxon: 1000, Flags: BURNABLE | TRANSFERABLE })), n => say(`Minted ${n} of ${count - stock.length}`));
    const ids = [...stock, ...minted.map(r => r.meta.nftoken_id as string)];
    if (to !== wallet.address) {
      await batch(c, wallet, ids.map(id => ({ TransactionType: 'NFTokenCreateOffer', NFTokenID: id, Destination: to, Amount: '0', Flags: SELL })), n => say(`Sent ${n} of ${ids.length}`));
    }
    return ids.length;
  } finally { c.disconnect().catch(() => {}); }
}

/** Burns miners this operator issued, wherever they are. */
export async function removeMiners(net: NetworkId, holder: string, miners: HeldMiner[], say: (text: string) => void) {
  const wallet = operatorWallet(net);
  if (!wallet) throw new Error('The operator wallet is not saved in the app on this device.');
  const c = await open(net);
  try {
    await batch(c, wallet, miners.filter(m => m.removable).map(m => ({ TransactionType: 'NFTokenBurn', NFTokenID: m.id, ...(m.waiting || holder === wallet.address ? {} : { Owner: holder }) })), n => say(`Removed ${n}`));
  } finally { c.disconnect().catch(() => {}); }
}
