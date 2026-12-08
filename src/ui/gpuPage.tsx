import { useEffect, useState } from 'react';
import { CHAIN, IS_LUMA } from '../chain/config';
import { GPU_EVENT, GPU_PRICE, gpuTotals } from '../chain/gpu';
import { Entry, loadPortfolio } from '../chain/portfolio';
import { GpuMiner } from './gpuCard';
import './portfolio.css';

/** The GPU miner's own page: buy it, run it, and see what it has done. */
export function GpuPage({ address, seed, activeMiners }: { address?: string; seed?: string; activeMiners: number }) {
  const [, redraw] = useState(0);
  const [buys, setBuys] = useState<Entry[] | null>(null);
  useEffect(() => {
    const f = () => redraw(n => n + 1);
    window.addEventListener(GPU_EVENT, f);
    return () => window.removeEventListener(GPU_EVENT, f);
  }, []);
  useEffect(() => {
    let alive = true;
    setBuys(null);
    if (address) loadPortfolio(CHAIN.id, address)
      .then(p => alive && setBuys(p.entries.filter(e => e.kind === 'mint' || (e.kind === 'purchase' && e.moves.some(m => -m.value >= GPU_PRICE)))))
      .catch(() => {});
    return () => { alive = false; };
  }, [address]);
  const t = gpuTotals();
  const tile = (label: string, value: string) => <div className="pf-tile"><small>{label}</small><b>{value}</b></div>;
  return (
    <div className="pf">
      <GpuMiner address={address} seed={seed} activeMiners={activeMiners} />
      <section className="pf-card">
        <h4>Lifetime on this device</h4>
        <div className="pf-grid">
          {tile('Hashes done', t.hashes >= 1e12 ? `${(t.hashes / 1e12).toFixed(2)} T` : `${(t.hashes / 1e9).toFixed(2)} B`)}
          {tile('Time hashing', `${(t.ms / 3600000).toFixed(2)} h`)}
          {tile('Sessions', String(t.sessions))}
          {tile('Best rate', `${(t.peak / 1e6).toFixed(1)} MH/s`)}
          {tile('Last run', t.last ? new Date(t.last).toLocaleString() : 'Never')}
        </div>
      </section>
      <section className="pf-card">
        <h4>Setup in three steps</h4>
        <p>1. Pick the wallet that will own it. 2. Buy once for {GPU_PRICE} {CHAIN.native}: the payment goes to the fee wallet and the GPU miner NFT is minted to you. 3. Press Start GPU and keep the tab visible.</p>
      </section>
      <section className="pf-card">
        <h4>Purchases and mints on {IS_LUMA ? 'LUMA' : 'XRPL'}</h4>
        <div className="pf-rows">
          {(buys || []).slice(0, 20).map(e => (
            <div key={e.hash} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0' }}>
              <span>{e.kind === 'mint' ? 'NFT mint' : 'Purchase'}<small>{new Date(e.at).toLocaleString()}</small></span>
              <span>{e.moves.map(m => `${m.value} ${m.asset}`).join(', ')}</span>
            </div>
          ))}
          {buys && !buys.length && <p>Nothing yet.</p>}
          {!buys && <p>{address ? 'Reading the ledger…' : 'Add a wallet first.'}</p>}
        </div>
      </section>
    </div>
  );
}
