import { useState } from 'react';
import { CHAIN, IS_LUMA, displayAddress } from '../chain/config';

/** Reserve for the account, plus one NFT page and the network fee. */
const NEEDED = IS_LUMA ? '0.15' : '1.3';

/** The free miner is an NFT, so an account that does not exist on this ledger yet cannot hold it. Say so before the click. */
export function FreeMinerBanner({ address, inactive, onClaim, onRecheck }: { address: string; inactive: boolean; onClaim: () => void; onRecheck: () => unknown; key?: string }) {
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const shown = displayAddress(address);
  return (
    <div className="glass-card rounded-2xl border border-emerald-500/40 p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1 basis-64">
        <div className="text-sm font-bold text-white">{inactive ? `One step before your free ${CHAIN.name} miner` : `Your free ${CHAIN.name} miner is ready`}</div>
        <div className="text-xs text-slate-400">
          {inactive
            ? <>This wallet is not active on {CHAIN.name} yet. Send it at least <b className="text-white">{NEEDED} {CHAIN.native}</b>, which stays yours as the ledger reserve. The miner itself is free.</>
            : <>One per wallet. It is minted as an NFT, so the wallet needs a little {CHAIN.native} for the reserve and network fee.</>}
        </div>
        {inactive && <div className="mt-2 font-mono text-[11px] text-emerald-300 break-all" data-keep-chain>{shown}</div>}
      </div>
      {inactive ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { navigator.clipboard?.writeText(shown).then(() => setCopied(true), () => {}); }} className="px-4 py-2 rounded-xl bg-white/10 text-white text-xs font-black">{copied ? 'Copied' : 'Copy address'}</button>
          <button type="button" disabled={checking} onClick={async () => { setChecking(true); try { await onRecheck(); } finally { setChecking(false); } }} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black disabled:opacity-60">{checking ? 'Checking…' : 'I sent it, check again'}</button>
        </div>
      ) : (
        <button type="button" onClick={onClaim} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black">Claim free miner</button>
      )}
    </div>
  );
}
