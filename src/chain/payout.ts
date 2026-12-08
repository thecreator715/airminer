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

/** The request is signed by the collecting wallet, so nobody else can collect (or use up) its rewards. */
export async function serverCollect(seed: string, asset: string, amount: number): Promise<{ paid: number; hash: string }> {
  const wallet = Wallet.fromSeed(seed);
  const ts = Date.now();
  const signature = sign(convertStringToHex(`airminer-collect|${CHAIN.id}|${wallet.address}|${asset}|${amount}|${ts}`), wallet.privateKey);
  let res: Response;
  try {
    res = await fetch(`${BASE}/collect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: wallet.address, asset, amount, ts, publicKey: wallet.publicKey, signature }),
    });
  } catch {
    throw new Error('Payout server is not reachable.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.hash) throw new Error(data?.error || 'Payouts are not available on this site yet. Your rewards are kept.');
  return data;
}
