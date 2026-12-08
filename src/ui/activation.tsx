import { useEffect, useState } from 'react';
import { ACTIVATION_EVENT, ACTIVATION_FEE, activateUsd, checkActivation, isUsdActive } from '../chain/activation';
import { CHAIN } from '../chain/config';
import { payoutsReady } from '../chain/payout';

export function UsdActivation({ address, seed }: { address?: string; seed?: string }) {
  const [active, setActive] = useState(() => isUsdActive(address));
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => { payoutsReady(true).then(setReady); }, []);
  const UNAVAILABLE = !ready;

  useEffect(() => {
    setActive(isUsdActive(address)); setArmed(false); setError('');
    const sync = () => setActive(isUsdActive(address));
    window.addEventListener(ACTIVATION_EVENT, sync);
    if (address) checkActivation(address).catch(() => {});
    return () => window.removeEventListener(ACTIVATION_EVENT, sync);
  }, [address]);

  if (!address) return null;
  const run = async () => {
    if (!armed) return setArmed(true);
    setBusy(true); setError('');
    try { await activateUsd(seed!); } catch (e: any) { setError(e.message); }
    setBusy(false); setArmed(false);
  };

  return (
    <div data-keep-chain="" className="glass-card rounded-2xl border border-white/10 p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="text-sm font-bold text-white">{CHAIN.stable} rewards {active ? 'are active' : 'are not active'}</div>
        <div className="text-xs text-slate-400">
          {active ? 'This wallet has paid the one-time activation.'
            : UNAVAILABLE ? `Activation costs ${ACTIVATION_FEE} ${CHAIN.native}. It is switched off here because rewards could not be paid out.`
            : `One-time activation: ${ACTIVATION_FEE} ${CHAIN.native} from this wallet.`}
        </div>
        {error && <div className="text-xs text-red-400 mt-1">{error}</div>}
      </div>
      {!active && (
        <button onClick={run} disabled={busy || !seed || UNAVAILABLE}
          className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-black disabled:opacity-40">
          {busy ? 'Activating…' : armed ? `Confirm: send ${ACTIVATION_FEE} ${CHAIN.native}` : `Activate for ${ACTIVATION_FEE} ${CHAIN.native}`}
        </button>
      )}
    </div>
  );
}
