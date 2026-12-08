import { Fragment, ReactNode } from 'react';
import { MasterNodeData } from '../types';
import './pages.css';

type Tab = 'global' | 'my-nodes' | 'my-connections';

export function MasterNodes({ tab, setTab, global, mine, connections, search, setSearch, fetching, refresh, card }: {
  tab: Tab; setTab: (t: Tab) => void; global: MasterNodeData[]; mine: MasterNodeData[]; connections: any[];
  search: string; setSearch: (s: string) => void; fetching: boolean; refresh: () => void; card: (n: MasterNodeData, isGlobal: boolean) => ReactNode;
}) {
  const connected = connections.map(c => global.find(n => n.id === c.nodeId) || mine.find(n => n.id === c.nodeId)).filter(Boolean) as MasterNodeData[];
  const q = search.trim().toLowerCase();
  const source = tab === 'global' ? global : tab === 'my-nodes' ? mine : connected;
  const shown = source.filter(n => !q || [n.name, n.nodeAddress, n.id, n.nftTokenId].some(v => v?.toLowerCase().includes(q)));
  const empty = q ? 'No node matches that search.' : tab === 'global' ? 'No Master Nodes found on the ledger yet.' : tab === 'my-nodes' ? 'This wallet does not run a Master Node.' : 'This wallet is not connected to a Master Node.';
  return (
    <div className="pg">
      <div className="pg-bar">
        <div className="pg-seg" role="tablist">
          {([['global', 'All nodes', global.length], ['my-nodes', 'My nodes', mine.length], ['my-connections', 'Connected', connected.length]] as [Tab, string, number][])
            .map(([id, label, n]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}<i>{n}</i></button>)}
        </div>
        <input placeholder="Search name, wallet or NFT" value={search} onChange={e => setSearch(e.target.value)} />
        <button type="button" className="pg-btn" disabled={fetching} onClick={refresh}>{fetching ? 'Scanning…' : 'Refresh'}</button>
      </div>
      {shown.length ? (
        <div className="pg-nodes">{shown.map(n => <Fragment key={n.id}>{card(n, tab !== 'my-nodes')}</Fragment>)}</div>
      ) : (
        <section className="pg-card pg-empty"><p>{fetching ? 'Scanning the ledger for nodes…' : empty}</p></section>
      )}
      {tab === 'my-nodes' && (
        <section className="pg-card">
          <h3>Launch a node</h3>
          <p>Launching is not available yet: it needs the AIRMINER wallet to fund the node, and this site cannot sign for it. Nothing is charged. Node actions that pay out AIR are off for the same reason.</p>
        </section>
      )}
    </div>
  );
}
