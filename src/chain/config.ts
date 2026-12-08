import { Client } from 'xrpl';
import { codec, decodeAccountID } from 'ripple-address-codec';

/**
 * One active network per page load. Switching reloads the app so nothing from one chain
 * (balances, miners, open sockets) can leak into the other.
 * LUMA nodes use classic r… addresses on the wire; L… is the display form of the same account.
 */
export type NetworkId = 'XRPL' | 'LUMA';

const NET_KEY = 'airminer_network';
const read = (): NetworkId => {
  try { return localStorage.getItem(NET_KEY) === 'LUMA' ? 'LUMA' : 'XRPL'; } catch { return 'XRPL'; }
};

export const NETWORK: NetworkId = read();
export const IS_LUMA = NETWORK === 'LUMA';

export const LUMA_NODES = ['wss://luma-node.aixalpha.workers.dev', 'wss://node.starsky-luma.org', 'wss://node.lumanetwork.org'];
const XRPL_NODES = ['wss://xrplcluster.com', 'wss://s1.ripple.com', 'wss://s2.ripple.com'];
/** LUMA genesis wallet (LKGEx5…): receives app fees and issues LUMA USD. */
export const LUMA_GENESIS = 'rrsJ6WLyS4rUYJPfiT6gEnH8VbBz37VbMC';

export const CHAIN = {
  id: NETWORK,
  name: IS_LUMA ? 'LUMA Network' : 'XRP Ledger',
  native: IS_LUMA ? 'LUMA' : 'XRP',
  stable: IS_LUMA ? 'USD' : 'RLUSD',
  nodes: IS_LUMA ? LUMA_NODES : XRPL_NODES,
  feeWallet: IS_LUMA ? LUMA_GENESIS : 'rKxBBMmY969Ph1y63ddVfYyN7xmxwDfVq6',
  /** Fee wallets that earlier payments went to; they still count. */
  oldFeeWallets: (IS_LUMA ? [] : ['rphatRpwXcPAo7CVm46dC78JAQ6kLMqb2M']) as string[],
  stableIssuer: IS_LUMA ? LUMA_GENESIS : 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De',
  stableCurrency: IS_LUMA ? 'USD' : '524C555344000000000000000000000000000000',
};

let current = IS_LUMA ? 0 : Math.floor(Math.random() * XRPL_NODES.length);
export const nodeUrl = () => CHAIN.nodes[current % CHAIN.nodes.length];
export const rotateNode = () => { current += 1; };

/** Pick the first node that answers, so one dead endpoint does not stall every action. */
export async function pickNode(): Promise<boolean> {
  for (let i = 0; i < CHAIN.nodes.length; i++) {
    const c = new Client(nodeUrl(), { connectionTimeout: 6000 });
    try { await c.connect(); await c.disconnect(); return true; } catch { rotateNode(); }
  }
  return false;
}

export function setNetwork(n: NetworkId) {
  if (n === NETWORK) return;
  try { localStorage.setItem(NET_KEY, n); } catch { return; }
  window.location.reload();
}

/** XRPL keeps its original storage keys untouched; LUMA gets its own set. */
export const storageKey = (k: string) => (IS_LUMA ? `${k}__luma` : k);

export function displayAddress(addr?: string | null, luma = IS_LUMA): string {
  if (!addr) return '';
  if (!luma || addr[0] !== 'r') return addr;
  try { return codec.encodeChecked(new Uint8Array([0x30, ...decodeAccountID(addr)])); } catch { return addr; }
}
/** Accept an L… or r… address typed by a user and return the wire (r…) form. */
export function wireAddress(addr: string): string {
  const a = addr.trim();
  if (a[0] !== 'L') return a;
  try {
    const body = codec.decodeChecked(a);
    return codec.encodeChecked(new Uint8Array([0, ...body.slice(1)]));
  } catch { return a; }
}

export const explorerTx = (h: string) => (IS_LUMA ? `https://lumanetwork.org/tx/${h}` : `https://livenet.xrpl.org/transactions/${h}`);
