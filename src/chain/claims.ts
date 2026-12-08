import { Wallet, convertStringToHex } from 'xrpl';
import { sign } from 'ripple-keypairs';
import { CHAIN } from './config';

/** The static site has no server of its own, so it uses the Cloudflare Worker in cloud/. */
export const API = (import.meta.env.VITE_API as string | undefined) || '';

export const claimMessage = (type: string, network: string, address: string, ts: number) =>
  `airminer-claim|${type}|${network}|${address}|${ts}`;

export async function getClaims(address: string): Promise<{ freeMiner: boolean; airdrop: boolean }> {
  const res = await fetch(`${API}/api/claims/${address}?network=${CHAIN.id}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('Claims service unavailable');
  return res.json();
}

/** Records a claim, signed by the wallet so nobody else can mark an address as claimed. */
export async function recordClaim(type: 'free-miner' | 'airdrop', seed: string) {
  const wallet = Wallet.fromSeed(seed);
  const ts = Date.now();
  const signature = sign(convertStringToHex(claimMessage(type, CHAIN.id, wallet.address, ts)), wallet.privateKey);
  try {
    await fetch(`${API}/api/claims/${type}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ address: wallet.address, network: CHAIN.id, ts, publicKey: wallet.publicKey, signature }),
    });
  } catch (e) { console.warn('Could not record the claim', e); }
}
