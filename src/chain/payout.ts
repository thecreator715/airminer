import { API } from './claims';
import { IS_LUMA } from './config';

const BASE = `${API}/api/${IS_LUMA ? 'luma' : 'xrpl'}`;

/** True only when a payout server with a funded key is answering. */
export async function payoutsReady(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/status`, { signal: AbortSignal.timeout(6000) });
    return res.ok && (await res.json()).ready === true;
  } catch { return false; }
}

export async function serverCollect(address: string, asset: string, amount: number): Promise<{ paid: number; hash: string }> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/collect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address, asset, amount }),
    });
  } catch {
    throw new Error('Payout server is not reachable.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.hash) throw new Error(data?.error || 'Payouts are not available on this site yet. Your rewards are kept.');
  return data;
}
