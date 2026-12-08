import { NODE_YIELD_SCALE } from '../types';
import { Fragment, ReactNode, useState } from 'react';
import { NodeCenter } from './nodeCenter';
import { MasterNodeData } from '../types';
import { Hero, Steps } from './deck';

type Tab = 'global' | 'my-nodes' | 'my-connections';
const n0 = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });

/** Constellation of the nodes actually found: size follows reserve, links follow status. */
function Constellation({ nodes, joined }: { nodes: MasterNodeData[]; joined: Set<string> }) {
  const top = Math.max(1, ...nodes.map(n => Number(n.airBalance) || 0));
  const points = nodes.slice(0, 16).map((n, i) => {
    const angle = i * 2.39996 - 1.2;
    const radius = 62 + (i % 3) * 30;
    return { n, x: 200 + Math.cos(angle) * radius * 1.35, y: 140 + Math.sin(angle) * radius * .92, r: 5 + 9 * Math.sqrt((Number(n.airBalance) || 0) / top) };
  });
  return (
    <svg className="dk-art" viewBox="0 0 400 280" role="img" aria-label={`Map of ${nodes.length} Master Nodes`}>
      <g fill="none" stroke="rgba(148,163,184,.2)">
        <ellipse className="spin" cx="200" cy="140" rx="84" ry="84" strokeDasharray="2 8" />
        <ellipse className="spin back" cx="200" cy="140" rx="122" ry="122" strokeDasharray="40 14" />
      </g>
      {points.map(p => <line key={`l${p.n.id}`} className={p.n.status === 'active' ? 'flow' : ''} x1="200" y1="140" x2={p.x} y2={p.y}
        stroke={joined.has(p.n.id) ? '#22d3ee' : p.n.status === 'active' ? 'rgba(52,211,153,.55)' : 'rgba(100,116,139,.3)'} strokeWidth={joined.has(p.n.id) ? 2 : 1} />)}
      {points.map(p => (
        <g key={p.n.id}>
          <title>{`${p.n.name}: ${n0(Number(p.n.airBalance) || 0)} AIR, ${p.n.status}`}</title>
          <circle cx={p.x} cy={p.y} r={p.r + 5} fill={p.n.status === 'active' ? 'rgba(52,211,153,.16)' : 'rgba(100,116,139,.12)'} />
          <circle cx={p.x} cy={p.y} r={p.r} fill={joined.has(p.n.id) ? '#22d3ee' : p.n.status === 'active' ? '#34d399' : '#475569'} />
        </g>
      ))}
      <circle cx="200" cy="140" r="30" fill="#080b14" stroke="#34d399" strokeWidth="2" style={{ filter: 'drop-shadow(0 0 14px #34d399)' }} />
      <text x="200" y="146" textAnchor="middle" fontSize="18" fontWeight="900" fill="#fff">{nodes.length}</text>
    </svg>
  );
}

export function MasterNodes({ tab, setTab, global, mine, connections, search, setSearch, fetching, refresh, card, me }: {
  me?: string;
  tab: Tab; setTab: (t: Tab) => void; global: MasterNodeData[]; mine: MasterNodeData[]; connections: any[];
  search: string; setSearch: (s: string) => void; fetching: boolean; refresh: () => void; card: (n: MasterNodeData, isGlobal: boolean) => ReactNode;
}) {
  const all = Array.from(new Map([...global, ...mine].map(n => [n.id, n])).values());
  const on = all.filter(n => n.status === 'active');
  const connected = connections.map(c => all.find(n => n.id === c.nodeId)).filter(Boolean) as MasterNodeData[];
  const q = search.trim().toLowerCase();
  const source = tab === 'global' ? global : tab === 'my-nodes' ? mine : connected;
  const shown = source.filter(n => !q || [n.name, n.nodeAddress, n.id, n.nftTokenId].some(v => v?.toLowerCase().includes(q)));
  const [view, setView] = useState<'center' | 'cards'>('center');
  const [pick, setPick] = useState('');
  const [sort, setSort] = useState<'reserve' | 'yield' | 'name'>('reserve');
  shown.sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'yield' ? (b.rewardPercentage || 0) - (a.rewardPercentage || 0) : Number(b.airBalance) - Number(a.airBalance));
  const chosen = shown.find(n => n.id === pick) || shown[0];
  const empty = q ? 'No node matches that search.' : tab === 'global' ? 'No Master Nodes found on the ledger yet.' : tab === 'my-nodes' ? 'This wallet does not run a Master Node.' : 'This wallet is not connected to a Master Node.';
  return (
    <div className="dk">
      <Hero eyebrow="Master Node network · XRPL" title="Liquidity backbone"
        text="Master Nodes hold AIR liquidity on the XRP Ledger and stream a yield to the wallets connected to them."
        big={n0(all.reduce((a, n) => a + (Number(n.airBalance) || 0), 0))} unit="AIR in node reserves"
        art={<Constellation nodes={all} joined={new Set(connections.map(c => c.nodeId))} />}
        metrics={[
          { label: 'Nodes found', value: String(all.length), note: `${on.length} active` },
          { label: 'Average yield', value: on.length ? `${(on.reduce((a, n) => a + (n.rewardPercentage || 0), 0) * NODE_YIELD_SCALE / on.length).toFixed(1)}%` : '—', note: 'per year' },
          { label: 'Your connections', value: String(connections.length) },
          { label: 'Your AIR in nodes', value: n0(connections.reduce((a, c) => a + (c.injectedLiquidity || 0) - (c.withdrawnLiquidity || 0), 0)) },
          { label: 'Pending rewards', value: connections.reduce((a, c) => a + (c.pendingRewards || 0), 0).toFixed(4), note: 'AIR' },
        ]} />
      <Steps items={[['Pick a node', 'Compare yield, reserve and fees.'], ['Connect', 'A connection NFT records your link on the ledger.'], ['Earn AIR', 'Your share grows with the liquidity you add.']]} />
      <div className="dk-bar">
        <div className="dk-seg" role="tablist">
          {([['global', 'All nodes', global.length], ['my-nodes', 'My nodes', mine.length], ['my-connections', 'Connected', connected.length]] as [Tab, string, number][])
            .map(([id, label, n]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}<i>{n}</i></button>)}
        </div>
        <input className="dk-search" placeholder="Search name, wallet or NFT" value={search} onChange={e => setSearch(e.target.value)} />
        <button type="button" className="dk-btn go" disabled={fetching} onClick={refresh}>{fetching ? 'Scanning…' : 'Scan ledger'}</button>
      </div>
      <div className="dk-bar">
        <div className="dk-seg" aria-label="View">
          {([['center', 'Command center'], ['cards', 'Cards']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} className={view === id ? 'on' : ''} onClick={() => setView(id)}>{label}</button>)}
        </div>
        <div className="dk-seg" aria-label="Sort">
          {([['reserve', 'Reserve'], ['yield', 'Yield'], ['name', 'Name']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={sort === id} className={sort === id ? 'on' : ''} onClick={() => setSort(id)}>{label}</button>)}
        </div>
        {view === 'center' && shown.length > 1 && <div className="dk-seg" aria-label="Node">{shown.map(n => <button key={n.id} type="button" className={n.id === chosen?.id ? 'on' : ''} onClick={() => setPick(n.id)}>{n.name}</button>)}</div>}
      </div>
      {!shown.length ? <section className="dk-surface dk-empty"><p>{fetching ? 'Scanning the ledger for nodes…' : empty}</p></section>
        : view === 'center' ? <NodeCenter key={chosen.id} node={chosen} me={me} card={card(chosen, tab !== 'my-nodes')} />
          : <div className="dk-grid">{shown.map(n => <Fragment key={n.id}>{card(n, tab !== 'my-nodes')}</Fragment>)}</div>}
      {tab === 'my-nodes' && <p className="dk-note">Launching a new node is not available yet: it needs the AIRMINER wallet to fund the node, and this site cannot sign for it. Nothing is charged.</p>}
    </div>
  );
}
