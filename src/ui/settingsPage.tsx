import { ChangeEvent, useState } from 'react';
import { NETWORK, NetworkId, setNetwork } from '../chain/config';
import { makeBackup, restoreBackup } from './backup';
import './pages.css';

type Theme = 'glass' | 'light' | 'blackout';
type Auto = { enabled: boolean; intervalMs: number; nextCollectTime: number | null };
const HOUR = 3600000;

export function SettingsPage({ theme, setTheme, auto, setAuto }: { theme: Theme; setTheme: (t: Theme) => void; auto: Auto; setAuto: (a: any) => void }) {
  const [password, setPassword] = useState('');
  const [note, setNote] = useState('');
  const strong = password.length >= 8;

  const download = async () => {
    const url = URL.createObjectURL(new Blob([await makeBackup(password)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `airminer-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    setNote('Backup saved. Without this password it cannot be opened, so keep both safe.');
  };
  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { await restoreBackup(await file.text(), password); window.location.reload(); }
    catch (err: any) { setNote(err.message); }
  };
  const every = (ms: number) => setAuto({ enabled: ms > 0, intervalMs: ms || auto.intervalMs, nextCollectTime: ms ? Date.now() + ms : null });
  const choice = (on: boolean, title: string, text: string, pick: () => void) => (
    <button type="button" key={title} className={on ? 'pg-choice on' : 'pg-choice'} onClick={pick} aria-pressed={on}><b>{title}</b><span>{text}</span></button>
  );

  return (
    <div className="pg">
      <section className="pg-card">
        <h3>Appearance</h3>
        <div className="pg-row">
          {([['glass', 'Glass', 'Gradients and blur'], ['light', 'Light', 'Bright and plain'], ['blackout', 'Blackout', 'Pure black and silver']] as const)
            .map(([id, title, text]) => choice(theme === id, title, text, () => setTheme(id)))}
        </div>
      </section>
      <section className="pg-card">
        <h3>Network</h3>
        <div className="pg-row">
          {([['XRPL', 'XRP Ledger', 'XRP, AIR and RLUSD'], ['LUMA', 'LUMA Network', 'LUMA and USD']] as [NetworkId, string, string][])
            .map(([id, title, text]) => choice(NETWORK === id, title, text, () => setNetwork(id)))}
        </div>
      </section>
      <section className="pg-card">
        <h3>Auto collect</h3>
        <p>Collects every miner in one batch while the app is open.</p>
        <div className="pg-row">
          {([[0, 'Off'], [HOUR, 'Hourly'], [6 * HOUR, 'Every 6 hours'], [24 * HOUR, 'Daily']] as [number, string][])
            .map(([ms, title]) => choice(ms ? auto.enabled && auto.intervalMs === ms : !auto.enabled, title, '', () => every(ms)))}
        </div>
      </section>
      <section className="pg-card">
        <h3>Backup and restore</h3>
        <p>One file with your wallets, keys and miners, locked with a password you choose (8 characters or more).</p>
        <input type="password" autoComplete="new-password" placeholder="Backup password" value={password} onChange={e => setPassword(e.target.value)} />
        <div className="pg-row">
          <button type="button" className="pg-btn" disabled={!strong} onClick={download}>Download backup</button>
          <label className={strong ? 'pg-btn' : 'pg-btn off'}>Restore from file<input type="file" accept=".json,application/json" hidden disabled={!strong} onChange={upload} /></label>
        </div>
        {note && <p className="pg-note">{note}</p>}
      </section>
    </div>
  );
}
