import { useState } from 'react';
import { Activity, ArrowDownRight, ArrowUpRight, Calculator, Copy, Droplets, ExternalLink, Eye, EyeOff, Flame, Gauge, Globe, Send, Settings, Users, Zap } from 'lucide-react';
import { MasterNodeData } from '../types';
import { NODE_YIELD_SCALE } from '../types';
import './deck.css';

export type NodeTab = 'overview' | 'settings' | 'estimates' | 'liquidity' | 'connections' | 'activity';
export interface NodeCardApi {
  address?: string; participation?: any; connected: boolean; connecting: boolean; tab: NodeTab; setTab: (t: NodeTab) => void;
  /** True when this device holds the node's key, which paying AIR out of the node requires. */
  payable: boolean;
  history?: { isLoading: boolean; transactions: any[] }; logs: any[];
  copy: (text: string) => void; connect: () => void; disconnect: () => void; boost: () => void;
  claim: (type: 'user' | 'owner' | 'creator' | 'withdrawal', amount?: string) => void; fund: (amount: string) => void;
  toggle: () => void; save: (yieldPct: number, deposit: number, withdrawal: number, connection: number) => void;
  transfer: (to: string) => void; burn: () => void; seedShown: boolean; toggleSeed: () => void;
}

const n0 = (n: number) => (n || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
const n2 = (n: number) => (n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
const TABS: [NodeTab, string, typeof Gauge][] = [
  ['overview', 'Core', Gauge], ['liquidity', 'Pool', Droplets], ['estimates', 'Yield', Calculator],
  ['connections', 'Peers', Users], ['activity', 'Log', Activity], ['settings', 'Admin', Settings],
];
const Tile = ({ label, value, note }: { label: string; value: string; note?: string }) =>
  <div className="dk-tile"><small>{label}</small><b title={value}>{value}</b>{note && <em>{note}</em>}</div>;

function Admin({ node, api }: { node: MasterNodeData; api: NodeCardApi }) {
  const saved = { yieldPct: node.rewardPercentage, deposit: node.depositFee || 0, withdrawal: node.withdrawalFee || 0, connection: node.connectionFee || 0 };
  const [edit, setEdit] = useState<Partial<typeof saved>>({});
  const v = { ...saved, ...edit };
  const dirty = (Object.keys(saved) as (keyof typeof saved)[]).some(k => v[k] !== saved[k]);
  const slider = (key: keyof typeof saved, label: string, min: number, max: number) => (
    <div className="dk-field">
      <div><small>{label}</small><b className="num">{v[key]}%</b></div>
      <input type="range" min={min} max={max} value={v[key]} aria-label={label} onChange={e => setEdit(s => ({ ...s, [key]: Number(e.target.value) }))} />
    </div>
  );
  return (
    <>
      <div className="dk-field">
        <div><small>Node secret key</small>
          <button type="button" aria-label={api.seedShown ? 'Hide key' : 'Show key'} onClick={api.toggleSeed}>{api.seedShown ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>
        <code style={{ fontSize: 12, wordBreak: 'break-all' }}>{api.seedShown ? node.seed || 'Not stored on this device' : '•'.repeat(24)}</code>
      </div>
      <button type="button" className={`dk-btn wide ${node.status === 'active' ? 'warn' : 'go'}`} onClick={api.toggle}>{node.status === 'active' ? 'Shut node down' : 'Activate node'}</button>
      {slider('yieldPct', 'Yield setting (pays a tenth)', 1, 10000)}
      {slider('deposit', 'Deposit fee', 0, 100)}
      {slider('withdrawal', 'Withdrawal fee', 0, 100)}
      <div className="dk-field">
        <div><small>Connection fee (AIR)</small></div>
        <input type="number" min="0" value={v.connection} aria-label="Connection fee in AIR" onChange={e => setEdit(s => ({ ...s, connection: Number(e.target.value) }))} />
      </div>
      {dirty && <button type="button" className="dk-btn go wide" onClick={() => api.save(v.yieldPct, v.deposit, v.withdrawal, v.connection)}>Save settings (mints config NFT)</button>}
      <div className="dk-btns">
        <button type="button" className="dk-btn" onClick={() => { const to = prompt('Destination wallet address (XRP Ledger):'); if (to?.startsWith('r')) api.transfer(to.trim()); }}><Send size={13} />Transfer</button>
        <button type="button" className="dk-btn warn" onClick={api.burn}><Flame size={13} />Burn NFT</button>
      </div>
    </>
  );
}

export function MasterNodeCard({ node, isGlobal, api }: { key?: string; node: MasterNodeData; isGlobal: boolean; api: NodeCardApi }) {
  const active = node.status === 'active';
  const reserve = Number(node.airBalance) || 0;
  const injectedAll = Number(node.totalInjectedLiquidity) || 0;
  const peers = node.streamingWallets || [];
  const terminals = Math.max(node.activeTerminals || peers.length, api.connected ? 1 : 0);
  const p = api.participation;
  const injected = p?.injectedLiquidity ?? node.userInjectedLiquidity ?? 0;
  const withdrawn = p?.withdrawnLiquidity ?? node.userWithdrawnLiquidity ?? 0;
  const collected = p?.collectedRewards ?? node.userCollectedRewards ?? 0;
  const pending = p?.pendingRewards || 0;
  const share = injectedAll > 0 ? 50 / (node.activeTerminals || 1) + (injected / injectedAll) * 50 : 100 / (node.activeTerminals || 1);
  const wait = node.lastPayoutTime ? Math.max(0, Math.ceil((300000 - (Date.now() - node.lastPayoutTime)) / 1000)) : 0;
  const used = injectedAll > 0 ? ((node.totalDistributedAir || 0) / injectedAll) * 100 : 0;
  const paidPct = +((node.rewardPercentage || 0) * NODE_YIELD_SCALE).toFixed(2);
  const daily = (reserve * (paidPct / 100)) / 365;
  const isCreator = api.address === node.creatorAddress;
  const logs = api.logs.filter(l => l.type === 'master-node' && (l.message.includes(node.name) || l.message.includes(node.id))).slice(0, 10);

  return (
    <article className="dk-surface dk-node" data-off={!active}>
      <div className="dk-node-top">
        <div className="dk-orb" style={{ '--p': `${Math.min(100, (reserve / 10000000) * 100)}%` } as any} title="Reserve against 10,000,000 AIR"><Globe size={28} /></div>
        <div className="dk-id">
          <h4>{node.name}</h4>
          <button type="button" onClick={() => api.copy(node.nodeAddress)} title="Copy node address"><code>{node.nodeAddress}</code><Copy size={11} /></button>
          <div className="dk-chips">
            <span className={active ? 'on' : ''}>{active ? 'Online' : 'Offline'}</span>
            {api.connected && <span className="on">Connected</span>}
            {isCreator && <span className="on">Yours</span>}
            {node.nftTokenId && <span title={node.nftTokenId}>NFT …{node.nftTokenId.slice(-6)}</span>}
          </div>
        </div>
      </div>

      <div className="dk-reserve">
        <div><small>Node reserve</small><b>{n0(reserve)}</b><small>AIR</small></div>
        <div className="apy"><small>Annual yield</small><b>{paidPct}%</b><small>≈ {n2(daily)} AIR a day</small></div>
      </div>

      <div className="dk-seg" role="tablist">
        {TABS.map(([id, label, Icon]) => <button key={id} type="button" role="tab" aria-selected={api.tab === id} className={api.tab === id ? 'on' : ''} onClick={() => api.setTab(id)}><Icon size={12} />{label}</button>)}
      </div>

      <div className="dk-body">
        {api.tab === 'overview' && <>
          {api.connected && (
            <div className="dk-field">
              <div><small>Your pending earnings</small><b className="num">{n2(pending)} AIR</b></div>
              <button type="button" className="dk-btn go wide" disabled={!api.payable || pending <= 0 || wait > 0} onClick={() => api.claim('user')}>{wait ? `Wait ${wait}s` : 'Collect earnings'}</button>
            </div>
          )}
          <div className="dk-tiles">
            <Tile label="Paid out" value={n0(node.totalDistributedAir)} note="AIR to date" />
            <Tile label="Deposits" value={n0(node.totalDeposits)} note="AIR" />
            <Tile label="Withdrawals" value={n0(node.totalWithdrawals)} note="AIR" />
            <Tile label="Connections" value={String(Math.max(node.totalConnections || peers.length, api.connected ? 1 : 0))} note="identity NFTs" />
            <Tile label="Active wallets" value={String(terminals)} />
            <Tile label="Creator earnings" value={n2(node.creatorAccruedAir)} note="AIR" />
            <Tile label="Fees in / out" value={`${node.depositFee || 0}% / ${node.withdrawalFee || 0}%`} />
            <Tile label="Connect fee" value={node.connectionFee ? `${n0(node.connectionFee)} AIR` : 'None'} />
          </div>
        </>}

        {api.tab === 'liquidity' && <>
          <div className="dk-field">
            <div><small>Pool utilisation</small><b className="num">{used.toFixed(2)}%</b></div>
            <div className="dk-meter"><i style={{ width: `${Math.min(100, used)}%` }} /></div>
            <small style={{ marginTop: 8 }}>Total injected {n0(injectedAll)} AIR</small>
          </div>
          <div className="dk-tiles">
            <Tile label="You injected" value={n0(injected)} />
            <Tile label="You removed" value={n0(withdrawn)} />
            <Tile label="You collected" value={n2(collected)} />
            <Tile label="Your equity" value={n0(injected - withdrawn)} />
            <Tile label="Yield share" value={`${share.toFixed(2)}%`} />
          </div>
          <div className="dk-btns">
            <button type="button" className="dk-btn go" disabled={!api.payable} onClick={() => { const a = prompt('AIR amount to inject:', '10000'); if (a && Number(a) > 0) api.fund(a); }}>Inject liquidity</button>
            <button type="button" className="dk-btn" disabled={!api.payable || injected <= 0 || wait > 0}
              onClick={() => { const max = Math.max(0, injected - withdrawn); const a = prompt(`AIR amount to withdraw (max ${max}):`, String(max)); if (a && Number(a) > 0) api.claim('withdrawal', a); }}>{wait ? `Wait ${wait}s` : 'Exit pool'}</button>
          </div>
        </>}

        {api.tab === 'estimates' && <>
          <div className="dk-field">
            <div><small>Node yield per day</small><b className="num">{n2(daily)} AIR</b></div>
            <div className="dk-split-bar" aria-hidden><i style={{ width: '50%', background: '#34d399' }} /><i style={{ width: '5%', background: '#c084fc' }} /></div>
          </div>
          <div className="dk-rows">
            <div><span>Owner share (50%)</span><b>{n2(daily * .5)} AIR/day</b></div>
            <div><span>Each connected wallet, base</span><b>{n2((daily * .5) / Math.max(1, terminals))} AIR/day</b></div>
            <div><span>Creator share (5%)</span><b>{n2(daily * .05)} AIR/day</b></div>
            <div><span>Node total per month</span><b>{n0(daily * 30)} AIR</b></div>
          </div>
          <p>Estimates from the current reserve, yield and {Math.max(1, terminals)} connected wallet(s). They are not a promise of payment.</p>
        </>}

        {api.tab === 'connections' && (peers.length
          ? <div className="dk-rows dk-scroll">{peers.map((a, i) => (
            <div key={a}><span><b>{i + 1}</b> <code>{a.slice(0, 8)}…{a.slice(-6)}</code></span>
              <button type="button" aria-label="Copy wallet address" onClick={() => api.copy(a)}><Copy size={13} /></button></div>
          ))}</div>
          : <p>No wallets are connected to this node yet.</p>)}

        {api.tab === 'activity' && <>
          {logs.length > 0 && <div className="dk-rows">{logs.map((l, i) => <div key={i}><span>{l.message}<small>{new Date(l.timestamp).toLocaleString()}</small></span>{l.amount && <b>{l.amount}</b>}</div>)}</div>}
          <small>Ledger history</small>
          {api.history?.isLoading ? <p>Reading the ledger…</p> : api.history?.transactions.length ? (
            <div className="dk-rows dk-scroll">{api.history.transactions.map((row: any, i: number) => {
              const tx = row.tx || row.tx_json || row;
              const amount = tx.Amount ?? tx.amount ?? row.meta?.delivered_amount;
              const shown = typeof amount === 'object' && amount?.value ? `${n2(Number(amount.value))} ${amount.currency || ''}` : amount ? `${(Number(amount) / 1e6).toFixed(2)} XRP` : '—';
              const incoming = (tx.Destination || tx.destination) === node.nodeAddress;
              const date = !tx.date ? '' : new Date(typeof tx.date === 'string' ? tx.date : (tx.date + 946684800) * 1000).toLocaleDateString();
              const hash = tx.hash || row.hash;
              return (
                <div key={i}>
                  <span>{incoming ? <ArrowDownRight size={13} style={{ display: 'inline' }} /> : <ArrowUpRight size={13} style={{ display: 'inline' }} />} {tx.TransactionType || tx.type}<small>{date}</small></span>
                  <span style={{ textAlign: 'right' }}><b>{shown}</b>{hash && <a href={`https://xrpscan.com/tx/${hash}`} target="_blank" rel="noopener noreferrer"><small>View</small></a>}</span>
                </div>
              );
            })}</div>
          ) : <p>No recent transactions.</p>}
        </>}

        {api.tab === 'settings' && (!isGlobal && isCreator ? <Admin node={node} api={api} /> : <p>Only the node's creator can change it, from “My nodes”.</p>)}
      </div>

      <div className="dk-foot">
        {!api.payable && <p className="dk-note">This device does not hold the node's key, so paying AIR out of it is off here: injecting, collecting and boosting are disabled to protect your funds.</p>}
        <button type="button" className={`dk-btn wide ${api.connected ? 'warn' : 'go'}`} disabled={(!active && !api.connected) || api.connecting} onClick={api.connected ? api.disconnect : api.connect}>
          {api.connected ? 'Disconnect' : !active ? 'Offline' : <><Zap size={13} />Connect{node.connectionFee ? ` · ${n0(node.connectionFee)} AIR` : ''}</>}
        </button>
        {api.connected && <button type="button" className="dk-btn wide" disabled={!api.payable} onClick={api.boost}><Zap size={13} />Boost stream +100% · 10 XRP{p?.nodeBoosts ? ` (x${p.nodeBoosts + 1})` : ''}</button>}
        {!isGlobal && isCreator && (
          <div className="dk-btns">
            <button type="button" className="dk-btn" disabled={!api.payable || (node.ownerAccruedAir || 0) <= 0 || wait > 0} onClick={() => api.claim('owner')}>Owner · {(node.ownerAccruedAir || 0).toFixed(4)}</button>
            <button type="button" className="dk-btn" disabled={!api.payable || (node.creatorAccruedAir || 0) <= 0 || wait > 0} onClick={() => api.claim('creator')}>Creator · {(node.creatorAccruedAir || 0).toFixed(4)}</button>
          </div>
        )}
        {node.nftTokenId && <a href={`https://xrpscan.com/nft/${node.nftTokenId}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={11} />View identity on XRPSCAN</a>}
      </div>
    </article>
  );
}
