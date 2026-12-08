import { API } from './claims';
import { CHAIN, IS_LUMA } from './config';
import { Wallet, convertStringToHex } from 'xrpl';
import { sign } from 'ripple-keypairs';

const BASE = `${(import.meta.env.VITE_PAYOUTS as string | undefined) || API}/api/${IS_LUMA ? 'luma' : 'xrpl'}`;

/** True only when a payout server with a funded wallet is answering. */
export async function payoutsReady(stable = false): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/status`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return false;
    const data = await res.json();
    return (stable ? data.stableReady : data.ready) === true;
  } catch { return false; }
}

export type Paid = { asset: string; paid?: number; hash?: string; error?: string };

/**
 * One signed request for every asset at once. Signed by the collecting wallet, so nobody else can collect
 * (or use up) its rewards.
 */
export async function serverCollect(seed: string, items: { asset: string; amount: number }[]): Promise<Paid[]> {
  const wallet = Wallet.fromSeed(seed);
  for (let attempt = 0; ; attempt++) {
    const ts = Date.now();
    const message = `airminer-collect|${CHAIN.id}|${wallet.address}|${items.map(i => `${i.asset}=${i.amount}`).join(',')}|${ts}`;
    const signature = sign(convertStringToHex(message), wallet.privateKey);
    let res: Response;
    try {
      res = await fetch(`${BASE}/collect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: wallet.address, items, ts, publicKey: wallet.publicKey, signature }),
        signal: AbortSignal.timeout(60000),
      });
    } catch {
      throw new Error('Payout server did not answer. Check your wallet before collecting again.');
    }
    const data = await res.json().catch(() => null);
    // Someone else's payout is being signed: nothing was sent, so wait a moment and try again.
    if (res.status === 409 && String(data?.error).startsWith('Another payout') && attempt < 5) {
      await new Promise(r => setTimeout(r, 2000 + Math.random() * 1000));
      continue;
    }
    if (!res.ok || !data?.results) throw new Error(data?.error || 'Payouts are not available on this site yet. Your rewards are kept.');
    return data.results;
  }
}
