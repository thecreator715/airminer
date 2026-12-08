import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Calculator, Check, Coins, Cpu, Gauge, Gift, Globe, LineChart, PieChart, Plus, Radio, Send, Server, ShieldCheck, Wifi, Zap } from 'lucide-react';
import { CHAIN, IS_LUMA } from '../chain/config';
import { GPU_MAX_BONUS, GPU_PRICE, gpuMbps } from '../chain/gpu';
import { internetMbps } from '../chain/netspeed';
import { Page } from '../types';
import './about.css';

interface Product {
  id: string; name: string; kicker: string; text: string; icon: typeof Cpu; 
  specs: [string, string][]; page: Page; cta: string; note?: string; xrplOnly?: boolean;
}

const products = (coin: string): Product[] => [
  { id: 'free', name: 'Free Miner', kicker: 'Entry', icon: Gift, page: 'miners', cta: 'Claim yours',
    text: 'The first platform miner for a wallet costs nothing. Press Start and it works with the speed of your own connection.',
    specs: [['Price', 'Free'], ['Base speed', '10 Mbps'], ['Limit', 'One per wallet']], note: `It is minted as an NFT, so the wallet must already hold a little ${coin} for the ledger reserve.` },
  { id: 'platform', name: 'Platform Miner', kicker: 'Standard', icon: Cpu, page: 'miners', cta: 'See your miners',
    text: 'Each one adds its base speed and your live connection speed. Boost levels, Turbo and Nitro add speed, and there is no limit on how many you run.',
    specs: [['Price', `10 ${coin}`], ['Base speed', '10 Mbps'], ['Boost levels', 'Up to 10']] },
  { id: 'oracle', name: 'Oracle Miner', kicker: 'Premium', icon: Radio, page: 'miners', cta: 'View Oracle Miners',
    text: 'A premium NFT miner with a 100 Mbps base, plus your connection. No upkeep, no boosts to manage.',
    specs: [['Price', `100 ${coin}`], ['Base speed', '100 Mbps'], ['Ownership', 'NFT in your wallet']] },
  { id: 'air', name: 'Air Node', kicker: 'Wallet boost', icon: Server, page: 'air-nodes', cta: 'Open the rack', xrplOnly: true,
    text: 'A miner that also raises your wallet boost, so every platform miner and Air Node you run gets faster.',
    specs: [['Price', '10 XRP'], ['Wallet boost', '+10 Mbps'], ['Starts with', '24 h Turbo']], note: 'New purchases are not open on this site yet. Air Nodes you already own keep working.' },
  { id: 'gpu', name: 'GPU Miner', kicker: 'Compute add-on', icon: Gauge, page: 'gpu', cta: 'Open the rig',
    text: `Real SHA-256 work on this device, measured live. Every 1 MH/s adds 1 hash to your active miners, up to ${GPU_MAX_BONUS}.`,
    specs: [['Price', `${GPU_PRICE} ${coin}`], ['Maximum', `+${GPU_MAX_BONUS} hash`], ['Runs while', 'Page is visible']], note: 'It boosts your miners. It does not earn on its own or secure a ledger.' },
  { id: 'master', name: 'Master Node', kicker: 'AIR reserves', icon: Globe, page: 'master-nodes', cta: 'Explore nodes', xrplOnly: true,
    text: 'A node holds AIR in its own ledger account and sets a yearly yield for connected wallets. Reserves shown in the app are read from the ledger.',
    specs: [['Link', 'Connection NFT'], ['Asset', 'AIR'], ['Yield', 'Set per node']], note: 'Launching nodes, and paying out of nodes whose key is not on your device, are not available here.' },
];

/** This device's real speed, sampled once a second while the page is open. */
function LiveConsole({ active, owned }: { active: number; owned: number }) {
  const [samples, setSamples] = useState<number[]>([]);
  useEffect(() => {
    const tick = () => setSamples(v => [...v.slice(-39), internetMbps() + gpuMbps()]);
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  const now = samples[samples.length - 1] || 0;
  const top = Math.max(1, ...samples) * 1.15;
  const points = samples.map((v, i) => `${(i / 39) * 300},${100 - (v / top) * 100}`).join(' ');
  return (
    <div className="ab-console">
      <div className="ab-console-bar"><span><i />Your rig, live</span><em>{CHAIN.name}</em></div>
      <small>Connection speed</small>
      <strong>{now ? now.toFixed(1) : '—'}<u>{now ? 'Mbps' : 'measuring'}</u></strong>
      <svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden>
        <defs><linearGradient id="abfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#38bdf8" stopOpacity=".35" /><stop offset="1" stopColor="#38bdf8" stopOpacity="0" /></linearGradient></defs>
        {samples.length > 1 && <>
          <polygon points={`0,100 ${points} ${((samples.length - 1) / 39) * 300},100`} fill="url(#abfill)" />
          <polyline points={points} fill="none" stroke="#38bdf8" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </>}
      </svg>
      <dl>
        <div><dt>Miners</dt><dd>{owned}</dd></div>
        <div><dt>Running</dt><dd>{active}</dd></div>
        <div><dt>Network</dt><dd>{CHAIN.native}</dd></div>
      </dl>
    </div>
  );
}

const features: [typeof Cpu, string, string][] = [
  [Coins, 'Batch collection', 'Pay out every miner together, by hand or on a schedule, with a receipt for each.'],
  [LineChart, 'Reward analytics', 'Charts of what your miners, GPU and nodes have actually recorded.'],
  [Send, 'Send and receive', `Move ${IS_LUMA ? 'LUMA' : 'XRP'} and tokens, with a review step before anything is signed.`],
  [PieChart, 'Portfolio', 'Balances, every token and your history on the XRP Ledger and LUMA.'],
  [Calculator, 'Estimates', 'What your current speed works out to per day, week and year.'],
  [ShieldCheck, 'Self custody', 'Keys stay on your device, with encrypted backup and restore.'],
];

export function AboutPage({ go, active, owned }: { go: (p: Page) => void; active: number; owned: number }) {
  const root = useRef<HTMLDivElement>(null);
  const list = products(CHAIN.native).filter(p => !IS_LUMA || !p.xrplOnly);
  const jump = (id: string) => root.current?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const faq = [
    ['What does it cost?', 'Miners and optional boosts. There are no service or collection fees, and you can collect as often as you like. Normal network fees apply.'],
    [`How do I get ${CHAIN.stable} rewards?`, `${CHAIN.stable} needs a one-time activation of 25 for the wallet.`],
    ['Are earnings guaranteed?', 'No. Estimates follow your current speed, and every payout depends on the payout wallet being funded and running.'],
    ['Is this securing the ledger?', 'No. Mining here is AIRMINER’s reward system. The ledger has its own validators.'],
  ];

  return (
    <div className="ab" ref={root}>
      <header className="ab-hero">
        <div>
          <span className="ab-pill"><Zap size={12} fill="currentColor" />Browser mining on {CHAIN.name}</span>
          <h1>Turn bandwidth into <em>hash power.</em></h1>
          <p className="ab-lead">AIRMINER runs your miners in the browser, powered by your live internet speed, with rewards in {IS_LUMA ? 'LUMA and USD' : 'XRP, AIR and RLUSD'}.</p>
          <div className="ab-cta">
            <button type="button" className="ab-btn" onClick={() => go('miners')}>Start mining<ArrowRight size={16} /></button>
            <button type="button" className="ab-btn ghost" onClick={() => jump('lineup')}>View miners</button>
          </div>
          <ul className="ab-trust">{['No service fees', 'Unlimited collections', 'Your keys, your wallet'].map(t => <li key={t}><Check size={14} />{t}</li>)}</ul>
        </div>
        <LiveConsole active={active} owned={owned} />
      </header>

      <section>
        <div className="ab-title"><span>How it adds up</span><h2>One simple rule: 1 Mbps is 1 hash.</h2></div>
        <div className="ab-flow">
          {([[Cpu, 'Miner base', '10 or 100 Mbps'], [Wifi, 'Your connection', 'Shared by running miners'], [Zap, 'Boosts and GPU', 'Optional extra speed']] as [typeof Cpu, string, string][]).map(([Icon, n, t], i) => (
            <div className="ab-node" key={n}><Icon size={20} /><b>{n}</b><small>{t}</small>{i < 2 && <Plus className="ab-op" size={16} />}</div>
          ))}
          <div className="ab-node total"><ArrowRight className="ab-eq" size={16} /><Coins size={20} /><b>Hash power</b><small>Sets your reward rate</small></div>
        </div>
      </section>

      <section data-id="lineup">
        <div className="ab-title"><span>Lineup</span><h2>Choose how you mine.</h2></div>
        <div className={`ab-cards ${list.length === 4 ? 'two' : ''}`}>
          {list.map(p => {
            const [, price] = p.specs[0][0] === 'Price' ? p.specs[0] : ['', ''];
            return (
              <article key={p.id} className={p.id === 'oracle' ? 'hot' : ''}>
                <header><i><p.icon size={22} strokeWidth={1.7} /></i><div><h3>{p.name}</h3><small>{p.kicker}</small></div></header>
                <div className="ab-price">{price || 'AIR'}<small>{price ? (price === 'Free' ? 'one per wallet' : 'to buy') : 'powered reserves'}</small></div>
                <p>{p.text}</p>
                <ul>{p.specs.filter(x => x[0] !== 'Price').map(([k, v]) => <li key={k}><Check size={14} /><span>{k}</span><b>{v}</b></li>)}</ul>
                {p.note && <p className="ab-note">{p.note}</p>}
                <button type="button" className={p.id === 'oracle' ? 'ab-btn' : 'ab-btn ghost'} onClick={() => go(p.page)}>{p.cta}<ArrowRight size={15} /></button>
              </article>
            );
          })}
        </div>
        <div className="ab-boosts">
          {([['Boost', '+1 Mbps, lasting, up to 10 levels', `1 ${CHAIN.native}`], ['Turbo', 'Extra speed for a limited time', `10 ${CHAIN.native}`], ['Nitro', 'Timed increase with a drawn bonus', `10 ${CHAIN.native}`]]).map(([n, t, price]) => (
            <div key={n}><div><b>{n}</b><small>{t}</small></div><strong>{price}</strong></div>
          ))}
        </div>
      </section>

      <section>
        <div className="ab-title"><span>Platform</span><h2>Everything to run the operation.</h2></div>
        <div className="ab-features">
          {features.map(([Icon, n, t]) => <div key={n}><i><Icon size={20} strokeWidth={1.7} /></i><h3>{n}</h3><p>{t}</p></div>)}
        </div>
      </section>

      {!IS_LUMA && (
        <section className="ab-token">
          <div className="ab-title"><span>The token</span><h2>$AIR</h2><p>Earned by miners and held by Master Nodes. Every 10,000 AIR held adds 0.10 Mbps, and held AIR accrues passive rewards at up to 50% a year.</p></div>
          <dl>
            <div><dd>100B</dd><dt>Capped supply</dt></div>
            <div><dd>1B</dd><dt>Set aside for airdrop</dt></div>
            <div><dd>100K</dd><dt>Burned per Air Node</dt></div>
          </dl>
        </section>
      )}

      <section className="ab-faq">
        <div className="ab-title"><span>FAQ</span><h2>Straight answers.</h2></div>
        <div>{faq.map(([q, a]) => <details key={q}><summary>{q}<Plus size={16} /></summary><p>{a}</p></details>)}</div>
      </section>

      <footer className="ab-end">
        <Gift size={22} />
        <h2>Your first miner is free.</h2>
        <p>Add a wallet with a little {CHAIN.native} for the ledger reserve, claim it, and press Start.</p>
        <button type="button" className="ab-btn" onClick={() => go('miners')}>Claim your miner<ArrowRight size={16} /></button>
      </footer>
    </div>
  );
}
