import { useRef } from 'react';
import { Cpu, Gauge, Globe, Gift, Radio, Server, Coins, PieChart, LineChart, Repeat, ShieldCheck, Users, Calculator, Clock } from 'lucide-react';
import { CHAIN, IS_LUMA } from '../chain/config';
import { GPU_MAX_BONUS, GPU_PRICE } from '../chain/gpu';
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

const features: [typeof Cpu, string, string][] = [
  [Coins, 'Collect everything', 'One tap pays out all your miners in batches, with a receipt for each.'],
  [LineChart, 'Live reward charts', 'Charts of what each miner actually earned today.'],
  [PieChart, 'Portfolio', 'Available balance, every token, and your history on both chains.'],
  [Calculator, 'Estimates', 'See what your current speed works out to per day, week and year.'],
  [Clock, 'Auto collect', 'Hourly, every six hours or daily.'],
  [Repeat, 'Two networks', 'Switch between the XRP Ledger and LUMA from the top bar.'],
  [ShieldCheck, 'Your keys', 'Wallets stay on your device, with encrypted backup and restore.'],
  [Users, 'Global miners', 'See the wallets mining across the network.'],
];

export function AboutPage({ go }: { go: (p: Page) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const list = products(CHAIN.native).filter(p => !IS_LUMA || !p.xrplOnly);
  const jump = (id: string) => root.current?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const sections = [['how', 'How it works'], ['miners', 'Products'], ['boosts', 'Boosts'], ['app', 'Platform'], ...(IS_LUMA ? [] : [['token', 'AIR']]), ['faq', 'FAQ']];
  const boosts: [string, string, string][] = [
    ['Boost', 'A lasting +1 Mbps on a platform miner, up to 10 levels.', `1 ${CHAIN.native}`],
    ['Turbo', 'Extra speed for a limited time.', `10 ${CHAIN.native}`],
    ['Nitro', 'A timed increase with a bonus drawn when you start it.', `10 ${CHAIN.native}`],
  ];

  return (
    <div className="ab" ref={root}>
      <header className="ab-hero">
        <div>
          <p className="ab-eyebrow">AIRMINER · {CHAIN.name}</p>
          <h1>Mining that runs on your connection.</h1>
          <p className="ab-lead">Operate miners from your browser. Hash power follows your live internet speed, and rewards are paid in {IS_LUMA ? 'LUMA and USD' : 'XRP, AIR and RLUSD'}.</p>
          <div className="ab-cta">
            <button type="button" className="ab-btn" onClick={() => go('miners')}>Open miners</button>
            <button type="button" className="ab-btn ghost" onClick={() => jump('miners')}>Compare products</button>
          </div>
        </div>
        <dl className="ab-facts">
          <div><dt>Hash rate</dt><dd>1 Mbps = 1 hash</dd></div>
          <div><dt>Service and collection fees</dt><dd>None</dd></div>
          <div><dt>Collections</dt><dd>Unlimited</dd></div>
          <div><dt>Wallet keys</dt><dd>Stay on your device</dd></div>
        </dl>
      </header>

      <nav className="ab-nav" aria-label="On this page">
        {sections.map(([id, n]) => <button type="button" key={id} onClick={() => jump(id)}>{n}</button>)}
      </nav>

      <section className="ab-section" data-id="how">
        <h2>How it works</h2>
        <ol className="ab-grid">
          <li><span>01</span><h3>Add a wallet</h3><p>Create or import a wallet. It needs a little {CHAIN.native} for the ledger reserve.</p></li>
          <li><span>02</span><h3>Start a miner</h3><p>Claim the free platform miner or buy more. Each runs at its base speed plus your connection.</p></li>
          <li><span>03</span><h3>Collect rewards</h3><p>Collect all miners together, by hand or on a schedule. Normal network fees apply.</p></li>
        </ol>
      </section>

      <section className="ab-section" data-id="miners">
        <h2>Products</h2>
        <div className="ab-list">
          {list.map(p => (
            <article key={p.id}>
              <div className="ab-name"><p.icon size={20} strokeWidth={1.6} /><div><h3>{p.name}</h3><small>{p.kicker}</small></div></div>
              <div className="ab-copy"><p>{p.text}</p>{p.note && <p className="ab-note">{p.note}</p>}</div>
              <dl>{p.specs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
              <button type="button" className="ab-link" onClick={() => go(p.page)}>{p.cta} →</button>
            </article>
          ))}
        </div>
      </section>

      <section className="ab-section" data-id="boosts">
        <h2>Optional boosts</h2>
        <table>
          <thead><tr><th>Boost</th><th>What it does</th><th>Price</th></tr></thead>
          <tbody>{boosts.map(([n, t, price]) => <tr key={n}><td>{n}</td><td>{t}</td><td>{price}</td></tr>)}</tbody>
        </table>
      </section>

      <section className="ab-section" data-id="app">
        <h2>Platform</h2>
        <div className="ab-grid four">
          {features.map(([Icon, n, t]) => <div key={n}><Icon size={18} strokeWidth={1.6} /><h3>{n}</h3><p>{t}</p></div>)}
        </div>
      </section>

      {!IS_LUMA && (
        <section className="ab-section" data-id="token">
          <h2>The AIR token</h2>
          <p>Earned by miners and held by Master Nodes. Every 10,000 AIR held adds 0.10 Mbps, and held AIR accrues passive rewards at up to 50% a year.</p>
          <dl className="ab-grid">
            <div><dt>Capped supply</dt><dd>100B</dd></div>
            <div><dt>Set aside for airdrop</dt><dd>1B</dd></div>
            <div><dt>Burned per Air Node</dt><dd>100K</dd></div>
          </dl>
        </section>
      )}

      <section className="ab-section" data-id="faq">
        <h2>Frequently asked</h2>
        <div className="ab-faq">
          {[
            ['What does it cost?', 'Miners and optional boosts. There are no service or collection fees, and you can collect as often as you like. Normal network fees apply.'],
            [`How do I get ${CHAIN.stable} rewards?`, `${CHAIN.stable} needs a one-time activation of 25 for the wallet.`],
            ['Are earnings guaranteed?', 'No. Estimates follow your current speed, and every payout depends on the payout wallet being funded and running.'],
            ['Is this securing the ledger?', 'No. Mining here is AIRMINER’s reward system. The ledger has its own validators.'],
          ].map(([q, a_]) => <details key={q}><summary>{q}</summary><p>{a_}</p></details>)}
        </div>
      </section>
    </div>
  );
}
