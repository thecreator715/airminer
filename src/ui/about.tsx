import { useEffect, useRef } from 'react';
import { Cpu, Gauge, Globe, Gift, Radio, Server, Zap, Rocket, Flame, Coins, PieChart, LineChart, Repeat, ShieldCheck, Users, Calculator, Clock } from 'lucide-react';
import { CHAIN, IS_LUMA } from '../chain/config';
import { GPU_MAX_BONUS, GPU_PRICE } from '../chain/gpu';
import { Page } from '../types';
import './about.css';

interface Product {
  id: string; name: string; kicker: string; title: string; text: string; icon: typeof Cpu; a: string; b: string;
  specs: [string, string][]; page: Page; cta: string; note?: string; xrplOnly?: boolean;
}

const products = (coin: string): Product[] => [
  { id: 'free', name: 'Free Miner', kicker: 'Start here', title: 'Your first miner. On us.', icon: Gift, a: '#22d3ee', b: '#a7f3d0', page: 'miners', cta: 'Claim yours',
    text: 'The first platform miner for a wallet costs nothing. Press Start and it works with the speed of your own connection.',
    specs: [['Price', 'Free'], ['Base speed', '10 Mbps'], ['Limit', 'One per wallet']], note: `It is minted as an NFT, so the wallet must already hold a little ${coin} for the ledger reserve.` },
  { id: 'platform', name: 'Platform Miner', kicker: 'The workhorse', title: 'Built to be boosted.', icon: Cpu, a: '#3b82f6', b: '#a78bfa', page: 'miners', cta: 'See your miners',
    text: 'Each one adds its base speed and your live connection speed. Stack boost levels, Turbo and Nitro on top, then run as many as you like.',
    specs: [['Price', `10 ${coin}`], ['Base speed', '10 Mbps'], ['Boost levels', 'Up to 10']] },
  { id: 'oracle', name: 'Oracle Miner', kicker: 'The flagship', title: 'Ten times the base.', icon: Radio, a: '#c084fc', b: '#22d3ee', page: 'miners', cta: 'View Oracle Miners',
    text: 'A premium NFT miner with a 100 Mbps base, plus your connection. No upkeep, no boosts to manage.',
    specs: [['Price', `100 ${coin}`], ['Base speed', '100 Mbps'], ['Ownership', 'NFT in your wallet']] },
  { id: 'air', name: 'Air Node', kicker: 'Fleet amplifier', title: 'One node lifts them all.', icon: Server, a: '#10b981', b: '#38bdf8', page: 'air-nodes', cta: 'Open the rack', xrplOnly: true,
    text: 'A miner that also raises your wallet boost, so every platform miner and Air Node you run gets faster.',
    specs: [['Price', '10 XRP'], ['Wallet boost', '+10 Mbps'], ['Starts with', '24 h Turbo']], note: 'New purchases are not open on this site yet. Air Nodes you already own keep working.' },
  { id: 'gpu', name: 'GPU Miner', kicker: 'Raw compute', title: 'Your graphics chip, metered.', icon: Gauge, a: '#a855f7', b: '#f472b6', page: 'gpu', cta: 'Open the rig',
    text: `Real SHA-256 work on this device, measured live. Every 1 MH/s adds 1 hash to your active miners, up to ${GPU_MAX_BONUS}.`,
    specs: [['Price', `${GPU_PRICE} ${coin}`], ['Maximum', `+${GPU_MAX_BONUS} hash`], ['Runs while', 'Page is visible']], note: 'It boosts your miners. It does not earn on its own or secure a ledger.' },
  { id: 'master', name: 'Master Node', kicker: 'Liquidity layer', title: 'Reserves that stream.', icon: Globe, a: '#34d399', b: '#22d3ee', page: 'master-nodes', cta: 'Explore nodes', xrplOnly: true,
    text: 'A node holds AIR in its own ledger account and sets a yearly yield for connected wallets. Reserves shown in the app are read from the ledger.',
    specs: [['Link', 'Connection NFT'], ['Asset', 'AIR'], ['Yield', 'Set per node']], note: 'Launching nodes, and paying out of nodes whose key is not on your device, are not available here.' },
];

const features: [typeof Cpu, string, string, string?][] = [
  [Coins, 'Collect everything', 'One tap pays out all your miners in batches, with a receipt for each.', 'wide'],
  [LineChart, 'Live reward charts', 'Gradient charts of what each miner actually earned today.'],
  [PieChart, 'Portfolio', 'Available balance, every token, and your history on both chains.'],
  [Calculator, 'Estimates', 'See what your current speed works out to per day, week and year.'],
  [Clock, 'Auto collect', 'Hourly, every six hours or daily.'],
  [Repeat, 'Two networks', 'Switch between the XRP Ledger and LUMA from the top bar.', 'wide'],
  [ShieldCheck, 'Your keys', 'Wallets stay on your device, with encrypted backup and restore.'],
  [Users, 'Global miners', 'See the wallets mining across the network.'],
];

export function AboutPage({ go }: { go: (p: Page) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const list = products(CHAIN.native).filter(p => !IS_LUMA || !p.xrplOnly);
  const jump = (id: string) => root.current?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // Sections rise into view as you scroll. Without the observer they are simply visible.
  useEffect(() => {
    if (!window.IntersectionObserver || !root.current) return;
    const seen = new IntersectionObserver(entries => entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.remove('wait'); seen.unobserve(e.target); }
    }), { rootMargin: '0px 0px -8% 0px' });
    root.current.querySelectorAll('.ab-rise').forEach(el => {
      if (el.getBoundingClientRect().top > window.innerHeight) { el.classList.add('wait'); seen.observe(el); }
    });
    return () => seen.disconnect();
  }, []);

  return (
    <div className="ab" ref={root}>
      <header className="ab-hero">
        <div className="ab-halo" aria-hidden><i /><i /><i /><span><Zap size={46} fill="currentColor" /></span></div>
        <p className="ab-kicker">AIRMINER</p>
        <h1>Your connection.<br /><em>Now it mines.</em></h1>
        <p className="ab-lead">Run miners from your browser, powered by your live internet speed, with rewards in {IS_LUMA ? 'LUMA and USD' : 'XRP, AIR and RLUSD'}.</p>
        <div className="ab-cta">
          <button type="button" className="ab-btn" onClick={() => go('miners')}>Start mining</button>
          <button type="button" className="ab-link" onClick={() => jump(list[0].id)}>Meet the miners ›</button>
        </div>
      </header>

      <nav className="ab-nav" aria-label="On this page">
        {list.map(p => <button type="button" key={p.id} onClick={() => jump(p.id)}>{p.name}</button>)}
        <button type="button" onClick={() => jump('app')}>The app</button>
      </nav>

      <section className="ab-equation ab-rise">
        <div><b>1</b><span>Mbps</span></div><i>=</i><div><b>1</b><span>hash</span></div>
        <p>Faster connection, more hash power. {IS_LUMA ? 'Your rewards follow the speed your miners are really running at.' : 'On the XRP Ledger, each Mbps a miner runs at also earns 100 AIR a day.'}</p>
      </section>

      {list.map((p, i) => (
        <section key={p.id} data-id={p.id} className={`ab-product ab-rise ${i % 2 ? 'flip' : ''}`} style={{ '--a': p.a, '--b': p.b } as any}>
          <div className="ab-device" aria-hidden>
            <div className="ab-slab"><p.icon size={64} strokeWidth={1.4} /><small>{p.name}</small></div>
          </div>
          <div className="ab-copy">
            <p className="ab-kicker">{p.kicker} · {p.name}</p>
            <h2>{p.title}</h2>
            <p>{p.text}</p>
            <dl>{p.specs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            {p.note && <p className="ab-note">{p.note}</p>}
            <button type="button" className="ab-link" onClick={() => go(p.page)}>{p.cta} ›</button>
          </div>
        </section>
      ))}

      <section className="ab-section ab-rise">
        <h2 className="ab-center">Need more speed?</h2>
        <div className="ab-boosts">
          {([[Rocket, 'Boost', 'A lasting +1 Mbps on a platform miner.', `1 ${CHAIN.native}`], [Zap, 'Turbo', 'A burst of extra speed for a limited time.', `10 ${CHAIN.native}`], [Flame, 'Nitro', 'A timed surge with a bonus drawn when you light it.', `10 ${CHAIN.native}`]] as [typeof Cpu, string, string, string][])
            .map(([Icon, n, t, price]) => <div key={n}><Icon size={30} /><h3>{n}</h3><p>{t}</p><b>{price}</b></div>)}
        </div>
      </section>

      <section className="ab-section ab-rise" data-id="app">
        <h2 className="ab-center">One app. <em>The whole operation.</em></h2>
        <div className="ab-bento">
          {features.map(([Icon, n, t, size]) => <div key={n} className={size || ''}><Icon size={28} /><h3>{n}</h3><p>{t}</p></div>)}
        </div>
      </section>

      {!IS_LUMA && (
        <section className="ab-section ab-rise ab-token">
          <p className="ab-kicker">The token</p>
          <h2><em>$AIR</em></h2>
          <p>Earned by your miners and held by Master Nodes. Holding it speeds up your fleet: every 10,000 AIR adds 0.10 Mbps, and held AIR accrues passive rewards at up to 50% a year.</p>
          <div className="ab-figures">
            <div><b>100B</b><span>capped supply</span></div>
            <div><b>1B</b><span>set aside for airdrop</span></div>
            <div><b>100K</b><span>burned per Air Node</span></div>
          </div>
        </section>
      )}

      <section className="ab-section ab-rise ab-plain">
        <h2 className="ab-center">The straight answers.</h2>
        <dl>
          <div><dt>What does it cost?</dt><dd>Miners and optional boosts. There are no service or collection fees, and you can collect as often as you like. Normal network fees apply.</dd></div>
          <div><dt>How do I get {CHAIN.stable} rewards?</dt><dd>{CHAIN.stable} needs a one-time activation of 25 for the wallet.</dd></div>
          <div><dt>Are earnings guaranteed?</dt><dd>No. Estimates follow your current speed, and every payout depends on the payout wallet being funded and running.</dd></div>
          <div><dt>Is this securing the ledger?</dt><dd>No. Mining here is AIRMINER's reward system. The ledger has its own validators.</dd></div>
        </dl>
        <div className="ab-cta"><button type="button" className="ab-btn" onClick={() => go('miners')}>Start mining</button></div>
      </section>
    </div>
  );
}
