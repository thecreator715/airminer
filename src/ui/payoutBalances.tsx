import { useEffect, useState } from 'react';
import { Client, dropsToXrp } from 'xrpl';
import { CHAIN, IS_LUMA, displayAddress, nodeUrl } from '../chain/config';
import { payoutsReady } from '../chain/payout';

const AIR_ISSUER = 'rphatRpwXcPAo7CVm46dC78JAQ6kLMqb2M';
const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n >= 1000 ? 2 : 6 });

async function readBalances(account: string) {
  const c = new Client(nodeUrl(), { connectionTimeout: 7000 });
  await c.connect();
  try {
    const info: any = await c.request({ command: 'account_info', account, ledger_index: 'validated' } as any);
    const line = async (peer: string, currency: string) => {
      const r: any = await c.request({ command: 'account_lines', account, peer, ledger_index: 'validated' } as any);
      const hit = r.result.lines.find((l: any) => l.currency === currency);
      return hit ? Number(hit.balance) : null;
    };
    const total = Number(dropsToXrp(info.result.account_data.Balance));
    // Part of the native balance is locked as the ledger's reserve (1 + 0.2 per object).
    const free = Math.max(0, total - 1 - 0.2 * info.result.account_data.OwnerCount);
    return [
      { unit: CHAIN.native, value: free, note: `spendable of ${fmt(total)}` },
      ...(IS_LUMA ? [] : [{ unit: 'AIR', value: await line(AIR_ISSUER, 'AIR'), note: 'held' }]),
      ...(IS_LUMA ? [] : [{ unit: CHAIN.stable, value: await line(CHAIN.stableIssuer, CHAIN.stableCurrency), note: 'held' }]),
    ];
  } finally {
    await c.disconnect();
  }
}

/** Live balances of the wallet that takes fees and pays rewards, read straight from the ledger. */
export function PayoutBalances() {
  const [rows, setRows] = useState<{ unit: string; value: number | null; note: string }[] | null>(null);
  const [at, setAt] = useState(0);
  const [ready, setReady] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    const load = async () => {
      payoutsReady().then(r => alive && setReady(r));
      try {
        const next = await readBalances(CHAIN.feeWallet);
        if (alive) { setRows(next); setAt(Date.now()); setError(''); }
      } catch { if (alive) setError('Could not read the ledger. Retrying.'); }
    };
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, 20000);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  return (
    <section className="nh" data-tone="air">
      <div className="nh-copy">
        <h3>{IS_LUMA ? 'Fee wallet' : 'Payout and fee wallet'}</h3>
        <p style={{ overflowWrap: 'anywhere' }}>{displayAddress(CHAIN.feeWallet)} · live from the ledger{at ? `, checked ${new Date(at).toLocaleTimeString()}` : ''}</p>
        <p>{ready === null ? 'Checking the payout server…' : ready ? 'Payouts are on.' : 'Payouts are off: the payout server is not answering as ready.'}{error && ` ${error}`}</p>
      </div>
      <div className="nh-stats">
        {(rows || []).map(r => (
          <div key={r.unit}><small>{r.unit}</small><b>{r.value === null ? 'No trust line' : fmt(r.value)}</b><em>{r.note}</em></div>
        ))}
        {!rows && <div><small>Balances</small><b>Loading…</b></div>}
      </div>
    </section>
  );
}
