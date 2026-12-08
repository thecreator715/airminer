import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, X } from 'lucide-react';
import { NetworkId, displayAddress } from '../chain/config';
import { NETS, Portfolio, loadPortfolio } from '../chain/portfolio';
import { Draft, preparePayment, prepareTrust, submit } from '../chain/transfer';
import './portfolio.css';

export type TransferMode = 'send' | 'receive' | 'add';
export const assetKey = (b: { currency?: string; issuer?: string }) => b.currency ? `${b.currency}.${b.issuer}` : '';

export function TransferDialog({ net, who, seed, mode, asset = '', onClose, onDone }: {
  net: NetworkId; who: string; seed?: string; mode: TransferMode; asset?: string;
  onClose: () => void; onDone?: (message: string, hash: string) => void; key?: string;
}) {
  const [tab, setTab] = useState<TransferMode>(mode);
  const [data, setData] = useState<Portfolio | null>(null);
  const [pick, setPick] = useState(asset);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [tag, setTag] = useState('');
  const [name, setName] = useState('');
  const [issuer, setIssuer] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [copied, setCopied] = useState(false);
  const native = NETS[net].native;
  const shown = (a: string) => displayAddress(a, net === 'LUMA');

  useEffect(() => {
    loadPortfolio(net, who, { limit: 1, pages: 1 }).then(setData, e => setError(`Could not read ${net}: ${e?.message || 'no answer'}`));
  }, [net, who, done]);

  // One entry per thing this wallet can send: the coin, tokens it holds, and tokens it issues.
  const options = [{ key: '', name: native, label: native, currency: undefined as string | undefined, issuer: undefined as string | undefined, have: data ? data.balances[0] ? Math.max(0, data.balances[0].value - data.reserve) : 0 : null }];
  for (const b of data?.balances.slice(1) || []) {
    const mine = b.value < 0;
    const o = { currency: b.currency, issuer: mine ? who : b.issuer, name: b.code || b.asset };
    const key = assetKey(o);
    if (b.value !== 0 && !options.some(x => x.key === key)) options.push({ ...o, key, label: mine ? `${o.name} · issued by you` : `${o.name} · ${shown(o.issuer!).slice(0, 8)}…`, have: mine ? null : b.value });
  }
  const chosen = options.find(o => o.key === pick) || options[0];

  const go = async (work: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await work(); } catch (e: any) { setError(e?.message || 'That did not work.'); }
    setBusy(false);
  };
  const review = () => go(async () => setDraft(tab === 'send'
    ? await preparePayment(net, who, to, chosen, amount, tag)
    : await prepareTrust(net, who, name, issuer)));
  const confirm = () => go(async () => {
    const trust = draft!.tx.TransactionType === 'TrustSet';
    const message = trust ? `Added ${name.trim()}` : `Sent ${amount} ${chosen.name}`;
    try {
      const hash = await submit(net, seed!, draft!);
      setDone(hash); onDone?.(message, hash);
    } finally { setDraft(null); }
  });
  const switchTo = (t: TransferMode) => { setTab(t); setDraft(null); setError(''); setDone(''); };

  return (
    <div className="tf-back" onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="tf" role="dialog" aria-modal="true" aria-label="Send and receive">
        <header>
          <div><small>{net === 'LUMA' ? 'LUMA Network' : 'XRP Ledger'}</small><b title={who}>{shown(who).slice(0, 10)}…{shown(who).slice(-6)}</b></div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close"><X size={18} /></button>
        </header>
        <div className="dk-seg" role="tablist">
          {([['send', 'Send'], ['receive', 'Receive'], ['add', 'Add token']] as const).map(([id, label]) =>
            <button type="button" key={id} role="tab" disabled={busy} aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => switchTo(id)}>{label}</button>)}
        </div>

        {tab === 'receive' ? <div className="tf-receive">
          <div className="tf-qr"><QRCodeSVG value={shown(who)} size={190} /></div>
          <code>{shown(who)}</code>
          <button type="button" className="dk-btn wide" onClick={() => navigator.clipboard.writeText(shown(who)).then(() => setCopied(true), () => setError('Could not copy. Select the address instead.'))}><Copy size={12} />{copied ? 'Copied' : 'Copy address'}</button>
          <p>Send only {net === 'LUMA' ? 'LUMA Network' : 'XRP Ledger'} assets here. {native} arrives as it is; add any other token first.</p>
        </div>
        : !seed ? <p className="dk-note">This device has no key for this wallet, so it can only receive.</p>
        : done ? <div className="tf-receive">
          <p className="tf-ok">Confirmed on the ledger.</p>
          <code>{done}</code>
          <button type="button" className="dk-btn wide" onClick={() => { setDone(''); setAmount(''); }}>Done</button>
        </div>
        : draft ? <div className="tf-form">
          <dl>
            {draft.tx.TransactionType === 'Payment' ? <>
              <dt>Send</dt><dd>{amount} {chosen.name}</dd>
              <dt>To</dt><dd>{shown(draft.tx.Destination)}</dd>
              {draft.tx.DestinationTag !== undefined && <><dt>Tag</dt><dd>{draft.tx.DestinationTag}</dd></>}
              {chosen.issuer && <><dt>Issuer</dt><dd>{shown(chosen.issuer)}</dd></>}
            </> : <>
              <dt>Add token</dt><dd>{name.trim()}</dd>
              <dt>Issuer</dt><dd>{shown(draft.tx.LimitAmount.issuer)}</dd>
            </>}
            <dt>Network fee</dt><dd>{draft.fee}</dd>
          </dl>
          {draft.notes.map(n => <p className="dk-note" key={n}>{n}</p>)}
          <p>Ledger transactions cannot be undone.</p>
          <div className="dk-bar">
            <button type="button" className="dk-btn" disabled={busy} onClick={() => setDraft(null)}>Back</button>
            <button type="button" className="dk-btn go" style={{ flex: 1 }} disabled={busy} onClick={confirm}>{busy ? 'Waiting for the ledger…' : 'Confirm'}</button>
          </div>
        </div>
        : <form className="tf-form" onSubmit={e => { e.preventDefault(); review(); }}>
          {tab === 'send' ? <>
            <label>Asset
              <select value={chosen.key} onChange={e => setPick(e.target.value)}>{options.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
              <small>{!data ? 'Reading balances…' : chosen.have === null ? 'Sending creates new supply' : `${chosen.have.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${chosen.name} available`}</small>
            </label>
            <label>To<input value={to} onChange={e => setTo(e.target.value)} placeholder={net === 'LUMA' ? 'L… or r…' : 'r…'} autoComplete="off" spellCheck={false} required /></label>
            <label>Amount<input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" required /></label>
            <label>Destination tag (optional)<input value={tag} onChange={e => setTag(e.target.value)} inputMode="numeric" placeholder="Exchanges usually need one" /></label>
          </> : <>
            <label>Token code<input value={name} onChange={e => setName(e.target.value)} placeholder="USD, RLUSD, UnionCoin…" required /></label>
            <label>Issuer address<input value={issuer} onChange={e => setIssuer(e.target.value)} placeholder="r…" autoComplete="off" spellCheck={false} required /></label>
            <p>Anyone can issue a token with any name. Check the issuer address with the project.</p>
          </>}
          <button type="submit" className="dk-btn go wide" disabled={busy || !data}>{busy ? 'Checking…' : 'Review'}</button>
        </form>}
        {error && <p className="dk-note" role="alert">{error}</p>}
      </div>
    </div>
  );
}
