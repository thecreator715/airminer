export async function lumaCollect(address: string, asset: 'LUMA' | 'USD', amount: number): Promise<{ paid: number; hash: string }> {
  let res: Response;
  try {
    res = await fetch('/api/luma/collect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address, asset, amount }),
    });
  } catch {
    throw new Error('Payout server is not reachable.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.hash) throw new Error(data?.error || 'Payout server is not available on this host.');
  return data;
}
