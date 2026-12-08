import { FormEvent, useEffect, useMemo, useState } from 'react';
import { NetworkId, displayAddress, wireAddress } from '../chain/config';
import { API } from '../chain/claims';
import { NETS, loadPortfolio, Portfolio } from '../chain/portfolio';
import './portfolio.css';
import { WalletMiners } from './adminMiners';
import { faceIdAvailable, faceIdSetUp, createPasskey, usePasskey } from './passkey';

type Wallet_ = { network: NetworkId; address: string; xrpBalance: string; airBalance: string; platformMiners: number; oracleMiners: number; activeMiners: number; mbps: number; gpu: boolean; lastCollect: number; firstSeen: number; lastSeen: number };
type Grant = { network: NetworkId; address: string; miners: number; boost: number; turboUntil: number; blocked: boolean };
type Overview = { now: number; wallets: Wallet_[]; grants: Grant[]; claims: any[]; payouts: any[] };
type Sale = { miners: number; spent: number };

const when = (t?: number) => (t ? new Date(t).toLocaleString() : '—');

/** What each wallet has really paid, read from the fee wallet's own ledger history. */
function sales(p?: Portfolio) {
  const out = new Map<string, Sale>();
  for (const e of p?.entries || []) {
    if (!e.counterparty || (e.kind !== 'deposit' && e.kind !== 'reward')) continue;
    const got = e.moves.find(m => m.asset === NETS[p!.net].native && m.value > 0)?.value || 0;
    if (!got) continue;
    const r = out.get(e.counterparty) || { miners: 0, spent: 0 };
    r.spent += got;
    // 25 activates the stable coin; every other 10 pays for a miner.
    if (Math.abs(got - 25) > 0.001 && got >= 10) r.miners += Math.floor((got + 1e-9) / 10);
    out.set(e.counterparty, r);
  }
  return out;
}

export function AdminPage() {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [session, setSession] = useState('');
  const [faceId, setFaceId] = useState(false);
  const [saved, setSaved] = useState(faceIdSetUp);
  useEffect(() => { faceIdAvailable().then(setFaceId); }, []);
  const [data, setData] = useState<Overview | null>(null);
  const [books, setBooks] = useState<Partial<Record<NetworkId, Portfolio>>>({});
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<{ network: NetworkId; address: string } | null>(null);
  const [form, setForm] = useState({ network: 'XRPL' as NetworkId, address: '', miners: 0, boost: 0, turboHours: 0, blocked: false });

  const call = async (path: string, body: object = {}, token = session) => {
    const r = await fetch(`${API}/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(token ? { ...body, session: token } : { ...body, password }), signal: AbortSignal.timeout(15000) });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(out.error || `Server answered ${r.status}`);
    return out;
  };
  const refresh = (token = session) => call('overview', {}, token).then(d => { setData(d); setError(''); }).catch(e => setError(e.message));
  const unlock = async () => {
    setError('');
    try {
      const token = await usePasskey(call);
      setSession(token);
      await refresh(token);
    } catch (e: any) { setError(e.name === 'NotAllowedError' ? 'Face ID was cancelled.' : e.message); }
  };
  const setUp = async () => {
    try {
      await createPasskey(call);
      setSaved(true);
      setNote('Face ID is set up on this device.');
      setError('');
    } catch (e: any) { setError(e.name === 'NotAllowedError' ? 'Face ID setup was cancelled.' : e.message); }
  };

  const signedIn = !!data;
  useEffect(() => {
    if (!signedIn) return;
    for (const n of ['XRPL', 'LUMA'] as NetworkId[]) loadPortfolio(n, NETS[n].app[0]).then(p => setBooks(b => ({ ...b, [n]: p }))).catch(() => {});
    const timer = setInterval(() => { if (!document.hidden) refresh(session); }, 30000);
    return () => clearInterval(timer);
  }, [signedIn, session]);

  const bought = useMemo(() => ({ XRPL: sales(books.XRPL), LUMA: sales(books.LUMA) }), [books]);
  const everyone = useMemo(() => {
    const map = new Map<string, Partial<Wallet_> & { network: NetworkId; address: string }>();
    data?.wallets.forEach(w => map.set(w.network + w.address, w));
    // Wallets that paid but never reported in still belong on the list.
    for (const n of ['XRPL', 'LUMA'] as NetworkId[]) for (const a of bought[n].keys()) if (!map.has(n + a)) map.set(n + a, { network: n, address: a });
    return [...map.values()];
  }, [data, bought]);

  const shell = (children: any) => <div style={{ maxWidth: 1200, margin: '0 auto', padding: 16 }}><div className="pf">{children}</div></div>;
  const input = { flex: 1, padding: 10, borderRadius: 12, background: '#10131f', color: '#fff', border: '1px solid #334155' };
  if (!data) {
    return shell(
      <form className="pf-card" onSubmit={(e: FormEvent) => { e.preventDefault(); refresh(); }} style={{ maxWidth: 380, margin: '15vh auto', width: '100%' }}>
        <h4>AIRMINER admin</h4>
        <div className="pf-bar"><input type={show ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" autoComplete="current-password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} style={input} /><button type="button" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button></div>
        <div className="pf-bar"><button type="submit" disabled={!password}>Sign in</button>{faceId && saved && <button type="button" onClick={unlock}>Unlock with Face ID</button>}</div>
        <p>The password is case-sensitive.{faceId && !saved ? ' Sign in once, then set up Face ID.' : ''}</p>
        {error && <p className="neg">{error}</p>}
      </form>,
    );
  }

  const grantFor = (n: NetworkId, a: string) => data.grants.find(g => g.network === n && g.address === a);
  const edit = (n: NetworkId, a: string) => {
    const g = grantFor(n, a);
    setForm({ network: n, address: a, miners: g?.miners || 0, boost: g?.boost || 0, turboHours: g && g.turboUntil > Date.now() ? Math.ceil((g.turboUntil - Date.now()) / 3600000) : 0, blocked: !!g?.blocked });
    setNote('');
    document.getElementById('grant')?.scrollIntoView({ behavior: 'smooth' });
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await call('grant', { ...form, address: form.address === '*' ? '*' : wireAddress(form.address) });
      setNote('Saved. The wallet picks it up within a minute of having the app open.');
      refresh();
    } catch (err: any) { setNote(err.message); }
  };
  const num = (key: 'miners' | 'boost' | 'turboHours', label: string, max: number) => (
    <label><small>{label}</small><input type="number" min={0} max={max} value={form[key]} onChange={e => setForm({ ...form, [key]: Number(e.target.value) })} /></label>
  );
  const online = data.wallets.filter(w => data.now - w.lastSeen < 180000);
  const total = (n: NetworkId, k: keyof Sale) => [...bought[n].values()].reduce((s, r) => s + r[k], 0);
  const tile = (label: string, value: string | number) => <div className="pf-tile"><small>{label}</small><b>{value}</b></div>;
  const rows = everyone.filter(w => !query || `${w.address} ${displayAddress(w.address)} ${w.network}`.toLowerCase().includes(query.toLowerCase()));

  return shell(<>
    <div className="pf-bar"><h4 style={{ flex: 1, color: '#fff', fontWeight: 900, fontSize: 22 }}>AIRMINER admin</h4><button onClick={() => refresh()}>Refresh</button>{faceId && <button onClick={setUp}>{saved ? 'Redo Face ID' : 'Set up Face ID'}</button>}<button onClick={() => { setData(null); setPassword(''); setSession(''); }}>Sign out</button></div>
    {note.startsWith('Face ID') && <p className="pos">{note}</p>}
    {error && <div className="pf-warn">{error}</div>}
    <div className="pf-grid">
      {tile('Wallets', everyone.length)}
      {tile('Online now', online.length)}
      {tile('Miners reported', data.wallets.reduce((n, w) => n + w.platformMiners + w.oracleMiners, 0))}
      {tile('Miners paid for', total('XRPL', 'miners') + total('LUMA', 'miners'))}
      {tile('XRP received', total('XRPL', 'spent').toFixed(2))}
      {tile('LUMA received', total('LUMA', 'spent').toFixed(2))}
      {tile('Payouts sent', data.payouts.length)}
    </div>

    <form className="pf-card pf-form" id="grant" onSubmit={save}>
      <h4>Give miners and boosts</h4>
      <div className="pf-grid">
        <label><small>Chain</small><select value={form.network} onChange={e => setForm({ ...form, network: e.target.value as NetworkId })}><option>XRPL</option><option>LUMA</option></select></label>
        <label><small>Wallet, or * for everyone</small><input value={form.address} onChange={e => setForm({ ...form, address: e.target.value.trim() })} placeholder="r… / L… / *" /></label>
        {num('miners', 'Gift miners (total)', 100)}
        {num('boost', 'Boost, Mbps per miner', 1000)}
        {num('turboHours', 'Turbo hours from now', 720)}
        <label><small>Stop payouts</small><input type="checkbox" checked={form.blocked} onChange={e => setForm({ ...form, blocked: e.target.checked })} /></label>
      </div>
      <div className="pf-bar"><button type="submit" disabled={!form.address}>Save</button></div>
      <p>The numbers replace what the wallet had; set them to 0 to take a gift back. Everyone (*) gets boost and turbo only. Gift miners count toward real payouts, within the daily limits.</p>
      {note && <p className="pos">{note}</p>}
    </form>

    {open && <WalletMiners key={open.network + open.address} network={open.network} address={open.address} gifted={grantFor(open.network, open.address)?.miners || 0} onClose={() => setOpen(null)} />}

    <section className="pf-card">
      <h4>Wallets <em>app data is what each device reported; purchases are read from the ledger</em></h4>
      <div className="pf-bar"><input placeholder="Search address or chain" value={query} onChange={e => setQuery(e.target.value)} style={input} /></div>
      <div className="pf-table pf-cards">
        <table>
          <thead><tr>{['Wallet', 'Chain', 'Status', 'Running', 'Bought', 'Paid in', 'Gift / boost', 'GPU', 'Balance', 'AIR', 'Mbps', 'Last claim', 'Last payout', 'First seen', ''].map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.slice(0, 500).map(w => {
              const b = bought[w.network].get(w.address);
              const g = grantFor(w.network, w.address);
              const p = data.payouts.find(x => x.address === w.address && x.chain.toUpperCase() === w.network);
              const up = !!w.lastSeen && data.now - w.lastSeen < 180000;
              const shown = w.network === 'LUMA' ? displayAddress(w.address) : w.address;
              return (
                <tr key={w.network + w.address}>
                  <td data-label="Wallet" title={shown}>{shown.slice(0, 8)}…{shown.slice(-5)}</td>
                  <td data-label="Chain">{w.network}</td>
                  <td data-label="Status" className={up ? 'pos' : ''}>{up ? 'Online' : w.lastSeen ? when(w.lastSeen) : 'Never opened'}</td>
                  <td data-label="Running">{w.lastSeen ? `${w.activeMiners}/${(w.platformMiners || 0) + (w.oracleMiners || 0)}` : '—'}</td>
                  <td data-label="Bought">{b?.miners ?? 0}</td>
                  <td data-label="Paid in">{b ? b.spent.toFixed(2) : '0'}</td>
                  <td data-label="Gift / boost">{g ? `${g.miners} / +${g.boost}${g.turboUntil > Date.now() ? ' turbo' : ''}${g.blocked ? ' STOPPED' : ''}` : '—'}</td>
                  <td data-label="GPU">{w.gpu ? 'On' : '—'}</td>
                  <td data-label="Balance">{w.xrpBalance ?? '—'}</td>
                  <td data-label="AIR">{w.airBalance ?? '—'}</td>
                  <td data-label="Mbps">{w.mbps ?? '—'}</td>
                  <td data-label="Last claim">{when(w.lastCollect)}</td>
                  <td data-label="Last payout">{p ? `${p.amount} ${p.asset}` : '—'}</td>
                  <td data-label="First seen">{when(w.firstSeen)}</td>
                  <td data-label=""><button type="button" onClick={() => { setOpen({ network: w.network, address: w.address }); setTimeout(() => document.getElementById('miners')?.scrollIntoView({ behavior: 'smooth' }), 50); }}>Miners / NFTs</button><button type="button" onClick={() => edit(w.network, w.address)}>Gift / boost</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>No wallets yet. They appear after opening the updated app.</p>}
    </section>

    <section className="pf-card">
      <h4>Latest payouts and claims</h4>
      <div className="pf-table"><table><tbody>
        {data.payouts.slice(0, 50).map(p => <tr key={p.hash}><td>{when(p.at)}</td><td>Payout</td><td>{p.chain.toUpperCase()}</td><td title={p.address}>{p.address.slice(0, 10)}…</td><td>{p.amount} {p.asset}</td></tr>)}
        {data.claims.slice(0, 50).map(c => <tr key={c.network + c.address + c.type}><td>{when(c.at)}</td><td>Claim: {c.type}</td><td>{c.network}</td><td title={c.address}>{c.address.slice(0, 10)}…</td><td /></tr>)}
      </tbody></table></div>
      {!data.payouts.length && !data.claims.length && <p>None yet.</p>}
    </section>
  </>);
}
