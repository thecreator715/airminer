import { ReactNode } from 'react';
import { CHAIN } from '../chain/config';
import { Hero, Steps } from './deck';

const n2 = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

export function AirNodes({ nodes, airBalance, boost, issuer, feeAir, balance, hasWallet, canBuy, buy, collectAll, listClass, card }: {
  nodes: any[]; airBalance: number; boost: number; issuer: string; feeAir: number; balance: number;
  hasWallet: boolean; canBuy: boolean; buy: () => void; collectAll: () => void; listClass: string; card: (m: any) => ReactNode;
}) {
  const now = Date.now();
  const on = nodes.filter(m => m.status === 'active');
  const sum = (key: string) => nodes.reduce((a, m) => a + (m[key] || 0), 0);
  const rack = nodes.slice(0, 7);
  return (
    <div className="dk" data-tone="air">
      <Hero eyebrow="Air Node bay · XRPL" title="Your hardware rack"
        text="Air Nodes are NFT miners with their own turbo and nitro, earning alongside your fleet."
        big={`+${boost.toFixed(2)}`} unit="Mbps wallet boost on each active miner"
        art={
          <div className="dk-rack" aria-label={`${nodes.length} Air Nodes, ${on.length} active`}>
            {rack.map(m => (
              <div key={m.id} className="dk-blade" data-on={m.status === 'active'}>
                <i /><span>{m.name}</span><u />
                <em>{(m.nitroUntil || 0) > now ? 'Nitro' : (m.turboUntil || 0) > now ? 'Turbo' : m.status}</em>
              </div>
            ))}
            {Array.from({ length: Math.max(0, 4 - rack.length) }, (_, i) => <div key={i} className="dk-blade empty">Empty bay</div>)}
            {nodes.length > rack.length && <div className="dk-blade empty">+{nodes.length - rack.length} more below</div>}
          </div>
        }
        metrics={[
          { label: 'Your Air Nodes', value: String(nodes.length), note: `${on.length} active` },
          { label: `Pending ${CHAIN.native}`, value: sum('accumulatedXrp').toFixed(6) },
          { label: 'Pending AIR', value: n2(sum('accumulatedAir')) },
          { label: `Pending ${CHAIN.stable}`, value: sum('accumulatedRlusd').toFixed(6) },
          { label: 'Total AIR earned', value: n2(sum('lifetimeAir')) },
          { label: 'AIR balance', value: n2(airBalance), note: '10,000 AIR = +0.10 Mbps' },
        ]} />
      <Steps items={[['Own the NFT', 'Each Air Node is a token in your wallet.'], ['Keep it active', 'It earns while running.'], ['Boost it', 'Turbo and nitro add speed for a limited time.']]} />

      <section className="dk-surface dk-panel">
        <div className="dk-split">
          <div style={{ minWidth: 0 }}>
            <h3>Add an Air Node</h3>
            <p>An NFT is minted to your wallet. The node adds 10 Mbps, starts with 24 hours of Turbo, and is designed to earn back 100,000 AIR over 365 days.</p>
            <div className="dk-rows">
              <div><span>AIR burned per node</span><b>100,000</b></div>
              <div><span>Fee wallet AIR balance</span><b>{n2(feeAir)}</b></div>
              <div><span>AIR issuer</span><code style={{ fontSize: 11, overflowWrap: 'anywhere', textAlign: 'right' }}>{issuer}</code></div>
            </div>
          </div>
          <div className="dk-tile" style={{ padding: 22 }}>
            <small>Node price</small>
            <div className="dk-price"><b>10</b><span>XRP, one time</span></div>
            <button type="button" className="dk-btn go wide" disabled={!canBuy || !hasWallet || balance < 10} onClick={buy}>
              {!canBuy ? 'Purchases not open' : !hasWallet ? 'Add a wallet first' : balance < 10 ? 'Not enough XRP' : 'Buy Air Node'}
            </button>
            {!canBuy && <p className="dk-note" style={{ marginTop: 10 }}>Buying needs the AIRMINER wallet to burn the AIR, and this site cannot sign for it. Nothing is charged.</p>}
          </div>
        </div>
      </section>

      <div className="dk-head">
        <h3>My Air Nodes · {nodes.length}</h3>
        {nodes.length > 0 && <button type="button" className="dk-btn go" onClick={collectAll}>Collect all</button>}
      </div>
      {nodes.length
        ? <div className={listClass}>{nodes.map(card)}</div>
        : <section className="dk-surface dk-empty"><p>No Air Nodes in this wallet yet.</p></section>}
    </div>
  );
}
