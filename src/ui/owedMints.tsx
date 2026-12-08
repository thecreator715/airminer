import { useEffect, useState } from 'react';
import { Wallet } from 'xrpl';
import { ChainClient } from '../chain/client';
import { nodeUrl } from '../chain/config';
import { OWED_EVENT, addOwed, getOwed, mintMiner } from '../chain/mint';

/** Shows paid-for miners whose mint failed, with a button that mints them without charging again. */
export function OwedMints({ address, seed, onMinted }: { address?: string; seed?: string; onMinted: (type: 'platform' | 'oracle', tokenId: string) => void }) {
  const [, redraw] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const f = () => redraw(n => n + 1);
    window.addEventListener(OWED_EVENT, f);
    return () => window.removeEventListener(OWED_EVENT, f);
  }, []);
  if (!address || !seed) return null;
  const owed = getOwed(address);
  const total = owed.platform + owed.oracle;
  if (!total) return null;

  const run = async () => {
    setBusy(true); setError('');
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const wallet = Wallet.fromSeed(seed);
      for (const type of ['platform', 'oracle'] as const) {
        while (getOwed(address)[type] > 0) {
          const id = await mintMiner(client, wallet, type === 'oracle' ? 'AIR MINER ORACLE MINER' : 'AIR MINER PLATFORM MINER');
          addOwed(address, type, -1);
          onMinted(type, id);
        }
      }
    } catch (e: any) { setError(e.message); }
    finally { await client.disconnect(); setBusy(false); }
  };

  return (
    <div className="glass-card rounded-2xl border border-amber-500/40 p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="text-sm font-bold text-white">{total} paid miner{total > 1 ? 's' : ''} still to mint</div>
        <div className="text-xs text-slate-400">Already paid for. Minting costs only the network fee.</div>
        {error && <div className="text-xs text-red-400 mt-1">{error}</div>}
      </div>
      <button onClick={run} disabled={busy} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-black disabled:opacity-40">
        {busy ? 'Minting…' : 'Mint now'}
      </button>
    </div>
  );
}
