import type { MinerData } from '../types';

export const AIR_NODE_BOOST_MBPS = 10;
export const HASH_PER_MBPS = 1;

/** Boost a wallet earns: +10 Mbps per running Air Node, +0.10 Mbps per 10,000 AIR held. */
export function walletBoostTotal(miners: MinerData[], address: string | undefined, airHeld: number) {
  if (!address) return 0;
  const nodes = miners.filter(m => m.walletAddress === address && m.minerType === 'air-node' && m.status === 'active').length;
  return nodes * AIR_NODE_BOOST_MBPS + Math.floor((airHeld || 0) / 10000) * 0.10;
}

/** Oracle miners run at a fixed 100 Mbps, so the wallet boost is shared by the other active miners only. */
export function walletBoostPerMiner(miners: MinerData[], address: string | undefined, airHeld: number) {
  const sharing = miners.filter(m => m.walletAddress === address && m.status === 'active' && m.minerType !== 'oracle').length;
  return sharing ? walletBoostTotal(miners, address, airHeld) / sharing : 0;
}
