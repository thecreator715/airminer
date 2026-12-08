import React, { useEffect, useState } from 'react';
import { Activity, ArrowLeftRight, Calculator, Coins, Cpu, Download, Globe, Info, LayoutDashboard, Lock, PieChart, Radio, Server, Settings, Users, Wallet as WalletIcon } from 'lucide-react';

const ICONS: Record<string, React.ElementType> = {
  dashboard: LayoutDashboard, miners: Cpu, estimates: Calculator, portfolio: PieChart, gpu: Cpu, wallets: WalletIcon, swap: ArrowLeftRight, 'purchase-air': Coins,
  'xrpx-vault': Lock, 'air-nodes': Server, 'master-nodes': Globe, 'global-miners': Users, activity: Activity, about: Info, settings: Settings,
};
import { ChainClient } from '../chain/client';
import { CHAIN, IS_LUMA, NETWORK, NetworkId, displayAddress, nodeUrl, pickNode, rotateNode, setNetwork } from '../chain/config';

export const NetworkSwitch: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`net-switch ${className}`} role="group" aria-label="Network" data-keep-chain>
    {(['XRPL', 'LUMA'] as NetworkId[]).map(n => (
      <button key={n} onClick={() => setNetwork(n)} aria-pressed={NETWORK === n} className={NETWORK === n ? 'on' : ''}>{n}</button>
    ))}
  </div>
);

function useLedger() {
  const [state, setState] = useState<{ online: boolean | null; ledger: number | null }>({ online: null, ledger: null });
  useEffect(() => {
    let stop = false;
    let client: ChainClient | null = null;
    let timer: ReturnType<typeof setTimeout>;
    const retry = () => { if (!stop) { rotateNode(); timer = setTimeout(start, 4000); } };
    const start = async () => {
      client = new ChainClient(nodeUrl(), { connectionTimeout: 7000 });
      try {
        await client.connect();
        if (stop) return void client.disconnect();
        client.on('ledgerClosed', (l: any) => setState({ online: true, ledger: l.ledger_index }));
        client.on('disconnected', () => { if (!stop) { setState(s => ({ ...s, online: false })); client?.removeAllListeners(); retry(); } });
        const r: any = await client.request({ command: 'subscribe', streams: ['ledger'] });
        setState({ online: true, ledger: r.result.ledger_index ?? null });
      } catch {
        setState({ online: false, ledger: null });
        client?.removeAllListeners();
        client?.disconnect().catch(() => {});
        retry();
      }
    };
    pickNode().finally(() => { if (!stop) start(); });
    return () => { stop = true; clearTimeout(timer); client?.removeAllListeners(); client?.disconnect().catch(() => {}); };
  }, []);
  return state;
}

const TITLES: Record<string, [string, string]> = {
  dashboard: ['System Overview', 'Live mining performance and network status'],
  miners: ['Mining Fleet', 'Run, boost and collect from every miner'],
  estimates: ['Estimates', 'Projected output at your current speed'],
  gpu: ['GPU Miner', 'Buy, run and track the GPU miner'],
  portfolio: ['Portfolio', 'Everything this wallet earned, spent and holds, on both chains'],
  wallets: ['Wallets', 'Create, import and manage accounts'],
  swap: ['Swap & Liquidity', 'Trade on the on-ledger AMM'],
  'purchase-air': ['Purchase Tokens', 'Buy straight from your wallet'],
  'xrpx-vault': ['XRPX Vault', 'Manage your XRPX assets'],
  'air-nodes': ['Air Nodes', 'Add permanent hash power to your fleet'],
  'master-nodes': ['Master Nodes', 'Liquidity-backed reward nodes'],
  'global-miners': ['Global Miners', 'Who is mining across the network'],
  activity: ['Activity', 'Every action and on-ledger transaction'],
  about: ['About AIRMINER', 'How the platform works'],
  settings: ['Settings', 'Appearance, backups and data'],
};

export type Stat = { label: string; value: string; unit?: string };

export const TopBar: React.FC<{ address?: string; name?: string; onWallet: () => void }> = ({ address, name, onWallet }) => {
  const { online, ledger } = useLedger();
  return (
    <div className="topbar">
      <div className="node-pill" data-keep-chain title={nodeUrl()}>
        <span className={`dot ${online ? 'ok' : online === false ? 'bad' : 'wait'}`} />
        <span>{online ? `${CHAIN.name} live` : online === false ? 'Node unreachable, retrying' : 'Connecting'}</span>
        {ledger && <b>#{ledger.toLocaleString()}</b>}
      </div>
      <div className="flex items-center gap-2 ml-auto">
        <NetworkSwitch />
        <button className="wallet-chip" onClick={onWallet} data-keep-chain>
          <WalletIcon size={14} />
          <span>{address ? `${name} · ${displayAddress(address).slice(0, 6)}…${displayAddress(address).slice(-4)}` : 'Add wallet'}</span>
        </button>
      </div>
    </div>
  );
};

export const Hero: React.FC<{ page: string; stats: Stat[] }> = ({ page, stats }) => {
  const [title, sub] = TITLES[page] ?? [page, ''];
  const Icon = ICONS[page] ?? LayoutDashboard;
  return (
    <section className="hero-panel" key={page}>
      <div className="hero-orb" aria-hidden />
      <div className="hero-title">
        <div className="hero-icon" aria-hidden><Icon size={30} /></div>
        <div className="min-w-0">
          <div className="hero-eyebrow" data-keep-chain><Radio size={11} /> {CHAIN.name} · {IS_LUMA ? 'collect LUMA + USD' : 'collect XRP, AIR + RLUSD'}</div>
          <h1>{title}</h1>
          <p>{sub}</p>
        </div>
      </div>
      <div className="hero-stats">
        {stats.map(s => (
          <div key={s.label} className="hero-stat">
            <span>{s.label}</span>
            <b>{s.value}{s.unit && <i> {s.unit}</i>}</b>
          </div>
        ))}
      </div>
    </section>
  );
};

export const XrplOnly: React.FC<{ feature: string }> = ({ feature }) => (
  <div className="glass-card p-10 text-center space-y-4" data-keep-chain>
    <Lock className="mx-auto text-blue-400" size={32} />
    <h3 className="text-xl font-black text-white">{feature} runs on XRPL only</h3>
    <p className="text-slate-400 text-sm">On LUMA, AIRMINER collects LUMA and USD. Switch networks to use {feature}.</p>
    <NetworkSwitch />
  </div>
);

/** First visit to LUMA: the same seed controls the matching L… account, so offer to bring XRPL wallets over. */
export const LumaImport: React.FC<{ hasWallets: boolean; onImport: (w: any[]) => void }> = ({ hasWallets, onImport }) => {
  if (!IS_LUMA || hasWallets) return null;
  let saved: any[] = [];
  try { saved = JSON.parse(localStorage.getItem('airminer_wallets') || '[]'); } catch { /* none */ }
  if (!saved.length) return null;
  return (
    <div className="glass-card p-5 flex flex-wrap items-center justify-between gap-4" data-keep-chain>
      <p className="text-sm text-slate-300">Use your {saved.length} XRPL wallet{saved.length > 1 ? 's' : ''} on LUMA too. Same seeds, shown as L… addresses.</p>
      <button className="btn-gradient" onClick={() => onImport(saved.map(w => ({ name: w.name, address: w.address, seed: w.seed, balance: '0', isMainnet: true })))}>
        <Download size={14} /> Bring wallets to LUMA
      </button>
    </div>
  );
};

/** On LUMA, relabel XRP/XRPL/RLUSD, show L… addresses and point explorer links at LUMA SCAN. */
export function useChainLabels() {
  useEffect(() => {
    if (!IS_LUMA) return;
    const root = document.getElementById('root')!;
    const ADDR = /\br[1-9A-HJ-NP-Za-km-z]{24,34}\b/g;
    const fix = (s: string) => s
      .replace(/XRP Ledger/g, 'LUMA Network').replace(/\bXRPL\b/g, 'LUMA').replace(/\bXRPSCAN\b/gi, 'LUMA SCAN')
      .replace(/\bRLUSD\b/g, 'USD').replace(/\bXRP\b/g, 'LUMA').replace(ADDR, a => displayAddress(a));
    const kept = (el: Element | null) => !!el?.closest('[data-keep-chain],script,style,textarea,input');
    const walk = (n: Node) => {
      if (n.nodeType === Node.TEXT_NODE) {
        const v = n.nodeValue || '';
        const next = fix(v);
        if (next !== v && !kept(n.parentElement)) n.nodeValue = next;
        return;
      }
      if (!(n instanceof Element) || n.closest('[data-keep-chain]')) return;
      for (const a of ['placeholder', 'title']) {
        const v = n.getAttribute(a);
        if (v && fix(v) !== v) n.setAttribute(a, fix(v));
      }
      const href = n.getAttribute('href');
      const m = href && /^https:\/\/(?:xrpscan\.com|livenet\.xrpl\.org)\/(account|tx|transactions|nft)\/(.*)$/.exec(href);
      if (m) n.setAttribute('href', `https://lumanetwork.org/${m[1] === 'transactions' ? 'tx' : m[1]}/${displayAddress(m[2])}`);
      n.childNodes.forEach(walk);
    };
    walk(root);
    const mo = new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach(walk);
        else walk(m.target);
      }
    });
    mo.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['href', 'title', 'placeholder'] });
    return () => mo.disconnect();
  }, []);
}

/** The glow on a card follows the pointer. */
export function useCardSpotlight() {
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const card = (e.target as Element | null)?.closest?.('.glass-card') as HTMLElement | null;
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => window.removeEventListener('pointermove', move);
  }, []);
}
