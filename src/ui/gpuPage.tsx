import { useEffect, useState } from 'react';
import { CHAIN, IS_LUMA } from '../chain/config';
import { GPU_EVENT, GPU_PRICE } from '../chain/gpu';
import { Entry, loadPortfolio } from '../chain/portfolio';
import { GpuMiner } from './gpuCard';
import { Steps } from './deck';
import { GpuAnalytics } from './gpuAnalytics';

/** The GPU miner's own page: buy it, run it, and see what it has done. */
export function GpuPage({ address, seed, activeMiners, rate }: { address?: string; seed?: string; activeMiners: number; rate: number }) {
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
    if (address) loadPortfolio(CHAIN.id, address, { pages: 1 })
      .then(p => alive && setBuys(p.entries.filter(e => e.kind === 'mint' || (e.kind === 'purchase' && e.moves.some(m => -m.value >= GPU_PRICE)))))
      .catch(() => {});
    return () => { alive = false; };
  }, [address]);
  return (
    <div className="dk" data-tone="gpu">
      <GpuMiner address={address} seed={seed} activeMiners={activeMiners} />
      <GpuAnalytics rate={rate} activeMiners={activeMiners} />
      <Steps items={[['Pick a wallet', 'The GPU miner belongs to one wallet.'], ['Buy once', `${GPU_PRICE} ${CHAIN.native} to the fee wallet; the NFT is minted to you.`], ['Press Start', 'Keep the tab visible while it works.']]} />
      <section className="dk-surface dk-panel">
        <h3>Purchases and mints on {IS_LUMA ? 'LUMA' : 'XRPL'}</h3>
        <div className="dk-rows">
          {(buys || []).slice(0, 20).map(e => (
            <div key={e.hash}>
              <span>{e.kind === 'mint' ? 'NFT mint' : 'Purchase'}<small>{new Date(e.at).toLocaleString()}</small></span>
              <b>{e.moves.map(m => `${m.value} ${m.asset}`).join(', ')}</b>
            </div>
          ))}
        </div>
        {buys && !buys.length && <p>Nothing yet.</p>}
        {!buys && <p>{address ? 'Reading the ledger…' : 'Add a wallet first.'}</p>}
      </section>
    </div>
  );
}
