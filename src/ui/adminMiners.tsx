import { useEffect, useState } from 'react';
import { NetworkId, displayAddress } from '../chain/config';
import { NETS } from '../chain/portfolio';
import { HeldMiner, minersOf, operatorWallet, sendMiners, removeMiners } from '../chain/giftNft';

/** All the miners one wallet holds, with minting, sending and taking back. */
export function WalletMiners({ network, address, gifted, onClose }: { network: NetworkId; address: string; gifted: number; onClose: () => void; key?: string }) {
  const [miners, setMiners] = useState<HeldMiner[] | null>(null);
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const operator = operatorWallet(network);
  const load = () => minersOf(network, address).then(setMiners).catch(e => setNote(e.message));
  useEffect(() => { load(); }, [network, address]);

  const run = async (work: () => Promise<string>) => {
    setBusy('Working…');
    setNote('');
    try { setNote(await work()); } catch (e: any) { setNote(e.message); }
    setBusy('');
    load();
  };
  const send = () => {
    if (!window.confirm(`Mint ${count} miner NFT(s) on ${network} and send to ${displayAddress(address)}? This signs real transactions from the operator wallet.`)) return;
    run(async () => {
      const n = await sendMiners(network, address, count, setBusy);
      return operator!.address === address ? `Minted ${n}.` : `Sent ${n}. The owner opens the app and taps Accept Transfers on the Wallet page.`;
    });
  };
  const remove = (list: HeldMiner[]) => {
    if (!window.confirm(`Permanently burn ${list.length} miner NFT(s)? This cannot be undone.`)) return;
    run(async () => { await removeMiners(network, address, list, setBusy); return `Removed ${list.length}.`; });
  };
  const removable = miners?.filter(m => m.removable) || [];

  return (
    <section className="pf-card" id="miners">
      <h4>Miners <em>{network} · {displayAddress(address)}</em></h4>
      <div className="pf-grid">
        {['Platform', 'Oracle', 'Air Node'].map(k => <div className="pf-tile" key={k}><small>{k}</small><b>{miners ? miners.filter(m => m.kind === k && !m.waiting).length : '…'}</b></div>)}
        <div className="pf-tile"><small>Waiting to accept</small><b>{miners ? miners.filter(m => m.waiting).length : '…'}</b></div>
        <div className="pf-tile"><small>App gifts (no NFT)</small><b>{gifted}</b></div>
      </div>
      {operator ? (
        <div className="pf-bar">
          <input type="number" min={1} max={100} value={count} onChange={e => setCount(Math.max(1, Math.min(100, Math.floor(Number(e.target.value)) || 1)))} style={{ width: 80, padding: 10, borderRadius: 12, background: '#10131f', color: '#fff', border: '1px solid #334155' }} />
          <button type="button" disabled={!!busy} onClick={send}>Mint and send</button>
          {removable.length > 0 && <button type="button" disabled={!!busy} onClick={() => remove(removable)}>Remove all {removable.length}</button>}
        </div>
      ) : (
        <p>To mint or remove, first add the {network} operator wallet ({NETS[network].app.map(a => displayAddress(a).slice(0, 8) + '…').join(' or ')}) in the AIRMINER app on this device.</p>
      )}
      {busy && <p>{busy}</p>}
      {note && <p className="pos">{note}</p>}
      {miners?.map((m, i) => (
        <div className="pf-bar" key={m.id}>
          <span style={{ flex: 1, color: '#cbd5e1' }}>{i + 1}. {m.kind} · {m.id.slice(-8)}{m.waiting ? ' · waiting' : ''}</span>
          {m.removable && <button type="button" disabled={!!busy} onClick={() => remove([m])}>Remove</button>}
        </div>
      ))}
      {miners && !miners.length && <p>No miner NFTs.</p>}
      <div className="pf-bar"><button type="button" onClick={onClose}>Close</button></div>
    </section>
  );
}
