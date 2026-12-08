export interface WalletData {
  address: string;
  seed: string;
  name: string;
  balance: string;
  isMainnet: boolean;
  airdropClaimed?: boolean;
  isActivated?: boolean;
  reserveXrp?: number;
  airBalance?: string;
  rlusdBalance?: string;
  hasAirTrustline?: boolean;
  hasRlusdTrustline?: boolean;
  accumulatedStakingAir?: number;
  accumulatedNodeAir?: number;
  freeMinerClaimed?: boolean;
  totalCollectedXrp?: number;
  totalCollectedAir?: number;
  totalCollectedRlusd?: number;
  airNodes?: number;
  masterNodes?: number;
  connectedNodeId?: string;
  connectedNodes?: { 
    nodeId: string; 
    nftTokenId: string;
    injectedLiquidity?: number;
    withdrawnLiquidity?: number;
    collectedRewards?: number;
    pendingRewards?: number;
    nodeBoosts?: number;
  }[];
}

export interface MinerData {
  id: string;
  name: string;
  purchaseDate: number;
  status: 'active' | 'paused' | 'stopped';
  accumulatedXrp: number;
  accumulatedAir: number;
  accumulatedRlusd: number;
  multiplier: number;
  boostLevel: number;
  turboUntil?: number;
  nitroUntil?: number;
  nitroBonusMbps?: number;
  isFavorite?: boolean;
  lastCollectTime?: number;
  serviceFeePaidUntil?: number;
  lastPaid?: number;
  category?: 'free' | 'paid' | 'local';
  minerType?: 'platform' | 'oracle' | 'air-node';
  nftTokenId?: string;
  walletAddress?: string;
  lifetimeAir?: number;
  historicalYield?: { date: string; amount: number }[];
}

export interface MiningStats {
  currentSpeed: number;
  isMining: boolean;
  startTime: number | null;
}

export interface ActivityLog {
  id: string;
  timestamp: number;
  type: 'purchase' | 'boost' | 'collect' | 'system' | 'swap' | 'air-boost' | 'air-node' | 'master-node';
  message: string;
  amount?: string;
  txHash?: string;
}

export type Page = 'dashboard' | 'miners' | 'oracle-miners' | 'wallets' | 'activity' | 'wallet-activity' | 'swap' | 'purchase-air' | 'xrpx-vault' | 'air-nodes' | 'master-nodes' | 'global-miners' | 'about' | 'estimates' | 'settings' | 'portfolio' | 'gpu';

export interface GlobalParticipant {
  address: string;
  airBalance: string;
  xrpBalance: string;
  platformMiners: number;
  oracleMiners: number;
  masterNodes: number;
  totalNfts: number;
  lastActive?: number;
}

export interface MasterNodeData {
  id: string;
  name: string;
  creatorAddress: string;
  nodeAddress: string;
  seed: string;
  rewardPercentage: number; // Annual Reward Yield %
  connectionFee?: number; // Entry fee in AIR
  depositFee?: number; // % fee for depositing AIR to the node
  withdrawalFee?: number; // % fee for withdrawing AIR from the node
  status: 'active' | 'inactive';
  airBalance: string;
  totalDistributedAir: number;
  ownerAccruedAir: number;
  creatorAccruedAir: number;
  totalConnections?: number;
  activeTerminals?: number;
  userAccruedRewards?: number;
  userInjectedLiquidity?: number;
  userWithdrawnLiquidity?: number;
  userCollectedRewards?: number;
  createdAt: number;
  nftTokenId?: string;
  lastPayoutTime?: number;
  totalInjectedLiquidity: string;
  totalDeposits: number;
  totalWithdrawals: number;
  streamingWallets: string[];
}

export interface AirBoostState {
  active: boolean;
  bonusMbps: number;
  expiresAt: number | null;
}

/** Master Nodes pay a tenth of the yield set on the node. */
export const NODE_YIELD_SCALE = 0.1;
