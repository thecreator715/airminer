import { API } from './claims';
import { CHAIN } from './config';

export interface Grant { miners: number; boost: number; turboUntil: number; blocked: boolean }
const NONE: Grant = { miners: 0, boost: 0, turboUntil: 0, blocked: false };
const cache = new Map<string, Grant>();

export async function fetchGrant(address: string): Promise<Grant | null> {
  if (!API) return null;
  try {
    const r = await fetch(`${API}/api/grants/${address}?network=${CHAIN.id}`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const g = { ...NONE, ...(await r.json()) };
    cache.set(address, g);
    return g;
  } catch { return null; }
}
/** Extra Mbps per miner the admin gave this wallet; turbo is +50. */
export function grantBonus(address?: string, now = Date.now()) {
  const g = address ? cache.get(address) : undefined;
  return g ? g.boost + (g.turboUntil > now ? 50 : 0) : 0;
}
export const grantOf = (address?: string) => (address && cache.get(address)) || NONE;

/** Adds or removes gift miners so the wallet has exactly what was granted. */
export function reconcileGifts<T extends { id: string; walletAddress?: string }>(miners: T[], address: string, count: number, make: (id: string, n: number) => T): T[] {
  const prefix = `gift_${address}_`;
  const wanted = Array.from({ length: count }, (_, i) => prefix + i);
  const have = miners.filter(m => m.id.startsWith(prefix));
  if (have.length === count && wanted.every(id => have.some(m => m.id === id))) return miners;
  const kept = miners.filter(m => !m.id.startsWith(prefix) || wanted.includes(m.id));
  return [...kept, ...wanted.filter(id => !kept.some(m => m.id === id)).map((id, i) => make(id, i))];
}
