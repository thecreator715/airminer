import io from 'socket.io-client';
import { HASH_PER_MBPS, walletBoostPerMiner, walletBoostTotal } from './chain/speed';
import { isUsdActive } from './chain/activation';
import { UsdActivation } from './ui/activation';
import React, { useState, useEffect, useRef } from 'react';
import { Client, Wallet, xrpToDrops, dropsToXrp, convertStringToHex } from 'xrpl';
import { 
  CheckCircle,
  Activity, 
  Wallet as WalletIcon, 
  Zap, 
  Plus, 
  Trash2, 
  ArrowUpRight, 
  RefreshCw, 
  ShieldCheck,
  Shield,
  Award,
  Cpu,
  Wifi,
  Coins,
  LayoutDashboard,
  HardDrive,
  Settings,
  ChevronRight,
  Loader2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Grid,
  List as ListIcon,
  Info,
  TrendingUp,
  History,
  Rocket,
  Play,
  Pause,
  Square,
  ExternalLink,
  Twitter,
  ArrowDown,
  ArrowDownRight,
  Clock,
  AlertCircle,
  Calculator,
  Check,
  Lock,
  Timer,
  Server,
  Eye,
  EyeOff,
  Send,
  Database,
  Droplets,
  ArrowLeftRight,
  Globe,
  Network,
  Minus,
  Link,
  X,
  Menu,
  Copy,
  Star,
  Flame,
  Table,
  Users,
  Search
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { cn } from './lib/utils';
import { CHAIN, IS_LUMA, nodeUrl, storageKey, wireAddress, displayAddress } from './chain/config';
import { ChainClient } from './chain/client';
import { TopBar, Hero, XrplOnly, LumaImport, useChainLabels, useCardSpotlight } from './ui/shell';
import { lumaCollect } from './chain/payout';
import { WalletData, MiningStats, MinerData, Page, ActivityLog, AirBoostState, MasterNodeData, GlobalParticipant } from './types';

const FEE_WALLET_ADDRESS = CHAIN.feeWallet;
const FEE_WALLET_SEED = '';
/** The XRPL fee wallet signs rewards on XRPL only. LUMA payouts are signed by the server. */
const feeSigner = () => {
  if (IS_LUMA) throw new Error('This feature is only available on XRPL.');
  if (!FEE_WALLET_SEED) throw new Error('Fee wallet signing is not available in this preview.');
  return Wallet.fromSeed(FEE_WALLET_SEED);
};
const purchaseMemo = () => IS_LUMA ? { Memos: [{ Memo: { MemoType: convertStringToHex('AIRMINER_PURCHASE'), MemoData: convertStringToHex('MINER') } }] } : {};
const MINER_PRICE_XRP = 10;
const MINER_SERVICE_FEE_XRP = 0.01;
const SERVICE_FEE_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
const BOOST_PRICE_XRP = 1;
const BOOST_PRICE_RLUSD = 1;
const BOOST_PRICE_AIR = 10000;
const TURBO_PRICE_XRP = 10;
const TURBO_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
const TURBO_BONUS_MBPS = 10;
const NITRO_PRICE_XRP = 10;
const NITRO_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
const GLOBAL_NITRO_DURATION_MS = 60 * 60 * 1000; // 1 hour
const COLLECTION_FEE_PERCENTAGE = 0.10;
const EARNING_RATE_PER_SEC = 0.25625 / 31536000;
const AIR_ISSUER = 'rphatRpwXcPAo7CVm46dC78JAQ6kLMqb2M';
const AIR_CURRENCY = 'AIR';
const RLUSD_ISSUER = CHAIN.stableIssuer;
const RLUSD_CURRENCY = CHAIN.stableCurrency;

const appChannel = new BroadcastChannel(storageKey('airminer_sync'));

const formatTimeLeft = (ms: number) => {
  if (ms <= 0) return 'Expired';
  const days = Math.floor(ms / (1000 * 60 * 60 * 24));
  const hours = Math.floor((ms % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
};

const generateUniqueId = (prefix = '') => {
  return `${prefix}${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
};

const hexToString = (hex: string) => {
  let str = '';
  for (let i = 0; i < hex.length; i += 2) {
    str += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
  }
  return str;
};

const getLastCollectionTimes = async (client: Client, userAddress: string): Promise<Map<string, number>> => {
  const lastCollectTimes = new Map<string, number>();
  try {
    const txResponse = await client.request({
      command: 'account_tx',
      account: userAddress,
      limit: 200 // Fetch more to ensure we get recent collections
    });

    const recentTxs = txResponse.result.transactions || [];
    
    for (const txObj of recentTxs) {
      const tx = txObj.tx as any;
      if (!tx) continue;
      
      // Look for payments from the user to the fee wallet (collection fee)
      // OR payments from the fee wallet to the user (rewards)
      if (tx.TransactionType === 'Payment' && (tx.Account === FEE_WALLET_ADDRESS || tx.Destination === FEE_WALLET_ADDRESS)) {
        // XRPL ripple epoch is 946684800 seconds after UNIX epoch
        const txTimeMs = (tx.date + 946684800) * 1000;
        
        if (tx.Memos && tx.Memos.length > 0) {
          for (const memoObj of tx.Memos) {
            const memo = memoObj.Memo;
            if (memo && memo.MemoType && memo.MemoData) {
              try {
                const memoType = hexToString(memo.MemoType);
                if (memoType === 'minerId') {
                  const minerId = hexToString(memo.MemoData);
                  if (!lastCollectTimes.has(minerId) || txTimeMs > lastCollectTimes.get(minerId)!) {
                    lastCollectTimes.set(minerId, txTimeMs);
                  }
                }
              } catch (e) {
                // Ignore parsing errors
              }
            }
          }
        }
      }
    }
  } catch (e) {
    console.warn('Failed to fetch recent transactions for sync', e);
  }
  return lastCollectTimes;
};

const NAV_GROUPS: Record<string, string> = { dashboard: 'Mine', wallets: 'Money', 'air-nodes': 'Network', activity: 'System' };

export default function App() {
  useChainLabels();
  useCardSpotlight();
  const isFeeEliminatedForWallet = (address?: string, currentMiners: MinerData[] = miners) => {
    if (!address) return false;
    const walletMiners = currentMiners.filter(m => m.walletAddress === address);
    return walletMiners.length > 1 || walletMiners.some(m => m.category !== 'free');
  };

  const isMinerFeePaid = (miner: MinerData, currentMiners: MinerData[] = miners) => {
    if (isFeeEliminatedForWallet(miner.walletAddress, currentMiners)) return true;
    const lastPaidTime = miner.lastPaid || miner.purchaseDate;
    const paidUntil = miner.serviceFeePaidUntil || miner.purchaseDate + SERVICE_FEE_DURATION_MS;
    return (lastPaidTime + SERVICE_FEE_DURATION_MS > Date.now()) || (paidUntil > Date.now());
  };

  const getMinerFeeTimeLeft = (miner: MinerData) => {
    const lastPaidTime = miner.lastPaid || miner.purchaseDate;
    const paidUntil = miner.serviceFeePaidUntil || miner.purchaseDate + SERVICE_FEE_DURATION_MS;
    return Math.max(lastPaidTime + SERVICE_FEE_DURATION_MS, paidUntil) - Date.now();
  };

  const getCollectionFeeRate = (address?: string) => {
    return isFeeEliminatedForWallet(address) ? 0 : COLLECTION_FEE_PERCENTAGE;
  };


  const [theme, setTheme] = useState<'glass' | 'light' | 'blackout'>(() => {
    const saved = localStorage.getItem('airminer_theme');
    return (saved as 'glass' | 'light' | 'blackout') || 'glass';
  });

  useEffect(() => {
    localStorage.setItem('airminer_theme', theme);
    document.documentElement.classList.remove('theme-light', 'theme-blackout');
    if (theme !== 'glass') {
      document.documentElement.classList.add(`theme-${theme}`);
    }
  }, [theme]);

  useEffect(() => {
    const fetchFeeWalletBalance = async () => {
      try {
        const client = new ChainClient(nodeUrl());
        await client.connect();
        const response = await client.request({
          command: 'account_lines',
          account: FEE_WALLET_ADDRESS
        });
        const airLine = response.result.lines.find((l: any) => l.currency === 'AIR' && l.account === AIR_ISSUER);
        if (airLine) {
          setFeeWalletAirBalance(airLine.balance);
        }
        await client.disconnect();
      } catch (e) {
        console.error('Failed to fetch fee wallet AIR balance', e);
      }
    };
    fetchFeeWalletBalance();
    const interval = setInterval(fetchFeeWalletBalance, 60000);
    return () => clearInterval(interval);
  }, []);

  const [currentPage, setCurrentPage] = useState<Page>('dashboard');
  const [minerTab, setMinerTab] = useState<'all' | 'platform' | 'oracle' | 'air-node' | 'master-node'>('platform');
  const [aboutTab, setAboutTab] = useState<'platform' | 'token'>('platform');
  const [wallets, setWallets] = useState<WalletData[]>([]);
  const [miners, setMiners] = useState<MinerData[]>([]);
  const [totalOracleNFTs, setTotalOracleNFTs] = useState(0);
  const [, setTotalPlatformNFTs] = useState(0);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [activeWalletIndex, setActiveWalletIndex] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'grid-2' | 'grid-3' | 'grid-4' | 'compact-list'>('grid-3');
  const [minerPage, setMinerPage] = useState(1);
  const [sortByFavorites, setSortByFavorites] = useState(true);

  const [dashboardViewMode, setDashboardViewMode] = useState<'list' | 'grid-2' | 'grid-3' | 'grid-4' | 'compact-list'>('grid-2');
  const [dashboardMinerPage, setDashboardMinerPage] = useState(1);
  const [dashboardSortByFavorites, setDashboardSortByFavorites] = useState(true);
  const [dashboardSearchQuery, setDashboardSearchQuery] = useState('');
  const [miningStats, setMiningStats] = useState<MiningStats>({
    currentSpeed: 0,
    isMining: false,
    startTime: null,
  });
  const [airBoost, setAirBoost] = useState<AirBoostState>({
    active: false,
    bonusMbps: 0,
    expiresAt: null
  });

  const [nitroBoost, setNitroBoost] = useState<AirBoostState>({
    active: false,
    bonusMbps: 0,
    expiresAt: null
  });
  const [feeWalletAirBalance, setFeeWalletAirBalance] = useState<string>('0');
  const [isConnecting, setIsConnecting] = useState(false);
  const [showAddWallet, setShowAddWallet] = useState(false);
  const [showSeeds, setShowSeeds] = useState<Record<string, boolean>>({});
  const [showAutoCollectModal, setShowAutoCollectModal] = useState(false);
  const [showTurboModal, setShowTurboModal] = useState(false);
  const [showNitroModal, setShowNitroModal] = useState(false);
  const [showConvertModal, setShowConvertModal] = useState(false);
  const [selectedMinersToConvert, setSelectedMinersToConvert] = useState<string[]>([]);
  const [showClaimModal, setShowClaimModal] = useState(false);
  const [hasTrustline, setHasTrustline] = useState(false);
  const [hasRlusdTrustline, setHasRlusdTrustline] = useState(false);
  const [isCheckingTrustline, setIsCheckingTrustline] = useState(false);
  const [showPurchaseConfirm, setShowPurchaseConfirm] = useState(false);
  const [showSellBackConfirm, setShowSellBackConfirm] = useState(false);
  const [sellBackMinerId, setSellBackMinerId] = useState<string | null>(null);
  const [showTokenPurchaseConfirm, setShowTokenPurchaseConfirm] = useState(false);
  const [purchaseQuantity, setPurchaseQuantity] = useState<number | ''>(1);
  const [purchaseMinerName, setPurchaseMinerName] = useState('');
  const [showServiceFeeConfirm, setShowServiceFeeConfirm] = useState<{ isOpen: boolean; minerId: string | null }>({ isOpen: false, minerId: null });
  const [showPayAllFeesConfirm, setShowPayAllFeesConfirm] = useState<{isOpen: boolean; count: number; totalFee: number; expiredMiners: typeof miners}>({isOpen: false, count: 0, totalFee: 0, expiredMiners: []});
  const [showAppFeeInfoModal, setShowAppFeeInfoModal] = useState(false);
  const [showCollectConfirm, setShowCollectConfirm] = useState<{ isOpen: boolean; minerId: string | null; type: 'xrp' | 'air' | 'rlusd' | 'all' }>({ isOpen: false, minerId: null, type: 'all' });
  const [showBoostModal, setShowBoostModal] = useState<{ isOpen: boolean; minerId: string | null }>({ isOpen: false, minerId: null });
  const [boostQuantity, setBoostQuantity] = useState<number | ''>(1);
  const [showTurboConfirm, setShowTurboConfirm] = useState<{ isOpen: boolean; minerId: string | null }>({ isOpen: false, minerId: null });
  const [showNitroConfirm, setShowNitroConfirm] = useState<{ isOpen: boolean; minerId: string | null }>({ isOpen: false, minerId: null });
  const [showSendModal, setShowSendModal] = useState(false);
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [showNftOfferModal, setShowNftOfferModal] = useState<{ isOpen: boolean; minerId: string | null; nftTokenId: string | null }>({ isOpen: false, minerId: null, nftTokenId: null });
  const [nftOfferDestination, setNftOfferDestination] = useState('');
  const [nftOfferAmount, setNftOfferAmount] = useState('');
  const [showAcceptOfferModal, setShowAcceptOfferModal] = useState(false);
  const [acceptOfferTokenId, setAcceptOfferTokenId] = useState('');
  const [showAddLiquidityModal, setShowAddLiquidityModal] = useState<{ isOpen: boolean; token: 'AIR' | 'RLUSD' }>({ isOpen: false, token: 'AIR' });
  const [showRemoveLiquidityModal, setShowRemoveLiquidityModal] = useState<{ isOpen: boolean; token: 'AIR' | 'RLUSD' }>({ isOpen: false, token: 'AIR' });
  const [liquidityType, setLiquidityType] = useState<'both' | 'single_xrp' | 'single_token'>('both');
  const [liquidityAmountXrp, setLiquidityAmountXrp] = useState('');
  const [liquidityAmountToken, setLiquidityAmountToken] = useState('');
  const [liquidityLpTokens, setLiquidityLpTokens] = useState('');
  const [ammTab, setAmmTab] = useState<'swap' | 'liquidity'>('swap');
  const [ammPair, setAmmPair] = useState<'AIR' | 'RLUSD'>(IS_LUMA ? 'RLUSD' : 'AIR');
  const [liquidityAction, setLiquidityAction] = useState<'add' | 'remove'>('add');
  const [sendAddress, setSendAddress] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [sendToken, setSendToken] = useState<'XRP' | 'AIR' | 'RLUSD'>('XRP');
  const [newWalletName, setNewWalletName] = useState('');
  const [newWalletSeed, setNewWalletSeed] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Swap Page State
  const [swapAmount, setSwapAmount] = useState('');
  const [swapDirection, setSwapDirection] = useState<'XRP_TO_AIR' | 'AIR_TO_XRP' | 'XRP_TO_RLUSD' | 'RLUSD_TO_XRP'>(IS_LUMA ? 'XRP_TO_RLUSD' : 'XRP_TO_AIR');
  const [ammInfo, setAmmInfo] = useState<any>(null);
  const [ammInfoRlusd, setAmmInfoRlusd] = useState<any>(null);
  const ammInfoRlusdRef = useRef<any>(null);
  
  useEffect(() => {
    ammInfoRlusdRef.current = ammInfoRlusd;
  }, [ammInfoRlusd]);

  const [isFetchingAmm, setIsFetchingAmm] = useState(false);
  const [purchaseAmountXrp, setPurchaseAmountXrp] = useState('');
  const [purchaseToken, setPurchaseToken] = useState<'AIR' | 'RLUSD'>(IS_LUMA ? 'RLUSD' : 'AIR');
  const [purchaseMethod, setPurchaseMethod] = useState<'direct' | 'amm'>(IS_LUMA ? 'amm' : 'direct');
  const [isPurchasingAir, setIsPurchasingAir] = useState(false);
  const [masterNodes, setMasterNodes] = useState<MasterNodeData[]>([]);
  const [globalMasterNodes, setGlobalMasterNodes] = useState<MasterNodeData[]>([]);
  
  const masterNodesRef = useRef(masterNodes);
  const globalMasterNodesRef = useRef(globalMasterNodes);
  
  useEffect(() => {
    masterNodesRef.current = masterNodes;
  }, [masterNodes]);
  useEffect(() => {
    globalMasterNodesRef.current = globalMasterNodes;
  }, [globalMasterNodes]);

  const [globalParticipants, setGlobalParticipants] = useState<GlobalParticipant[]>([]);
  const [onlineParticipants, setOnlineParticipants] = useState<any[]>([]);
  const [socket, setSocket] = useState<any | null>(null);

  useEffect(() => {
    const newSocket = io(window.location.origin);
    setSocket(newSocket);

    newSocket.on('global_users_update', (users: any[]) => {
      setOnlineParticipants(users);
    });

    return () => {
      newSocket.close();
    };
  }, []);

  useEffect(() => {
    if (socket && activeWalletIndex !== null) {
      const w = wallets[activeWalletIndex];
      if (w) {
        socket.emit('register_user', {
          address: w.address,
          xrpBalance: w.balance || '0',
          airBalance: w.airBalance || '0',
          platformMiners: miners.filter(m => m.walletAddress === w.address && m.minerType === 'platform').length,
          oracleMiners: miners.filter(m => m.walletAddress === w.address && (m.minerType === 'oracle' || m.minerType === 'air-node')).length,
          masterNodes: masterNodes.filter(n => n.walletAddress === w.address).length
        });
      }
    }
  }, [socket, activeWalletIndex, wallets, miners, masterNodes]);

  // Merge globalParticipants and onlineParticipants
  const mergedParticipants = React.useMemo(() => {
    const map = new Map<string, any>();
    globalParticipants.forEach(p => map.set(p.address, { ...p, isOnline: false }));
    onlineParticipants.forEach(p => map.set(p.address, { ...p, isOnline: true }));
    return Array.from(map.values()).sort((a, b) => b.isOnline - a.isOnline);
  }, [globalParticipants, onlineParticipants]);

  const [isFetchingGlobalParticipants, setIsFetchingGlobalParticipants] = useState(false);
  const [globalParticipantSearchQuery, setGlobalParticipantSearchQuery] = useState('');
  const [connectedNodeId, setConnectedNodeId] = useState<string | null>(null);
  const [isCreatingMasterNode, setIsCreatingMasterNode] = useState(false);
  const [showSeedModal, setShowSeedModal] = useState<{ isOpen: boolean; seed: string; address: string } | null>(null);
  const [masterNodeTab, setMasterNodeTab] = useState<'global' | 'my-nodes' | 'my-connections'>('global');
  const [discoveryLayout, setDiscoveryLayout] = useState<'2x2' | '3x3' | '4x4' | 'list'>('2x2');
  const [nodeSearchQuery, setNodeSearchQuery] = useState('');
  const [pendingYieldValues, setPendingYieldValues] = useState<Record<string, number>>({});
  const [pendingDepositFeeValues, setPendingDepositFeeValues] = useState<Record<string, number>>({});
  const [pendingWithdrawalFeeValues, setPendingWithdrawalFeeValues] = useState<Record<string, number>>({});
  const [pendingConnectionFeeValues, setPendingConnectionFeeValues] = useState<Record<string, number>>({});

  // Wallet Activity State
  const [walletTransactions, setWalletTransactions] = useState<any[]>([]);
  const [isFetchingTransactions, setIsFetchingTransactions] = useState(false);
  const [visibleNodeSeeds, setVisibleNodeSeeds] = useState<Set<string>>(new Set());

  // Transaction Modal State
  const [txModal, setTxModal] = useState<{
    isOpen: boolean;
    status: 'processing' | 'success' | 'error';
    message: string;
    txHash?: string;
  }>({ isOpen: false, status: 'processing', message: '' });

  const [nodeActivityModal, setNodeActivityModal] = useState<{
    isOpen: boolean;
    nodeId: string | null;
    address: string | null;
    transactions: any[];
    isLoading: boolean;
  }>({
    isOpen: false,
    nodeId: null,
    address: null,
    transactions: [],
    isLoading: false
  });

  const [activeNodeCardTabs, setActiveNodeCardTabs] = useState<Record<string, 'overview' | 'settings' | 'estimates' | 'liquidity' | 'activity' | 'connections'>>({});
  const [nodeActivityHistory, setNodeActivityHistory] = useState<Record<string, { transactions: any[], isLoading: boolean }>>({});

  // Auto Collect State
  const [autoCollectConfig, setAutoCollectConfig] = useState<{
    enabled: boolean;
    intervalMs: number;
    nextCollectTime: number | null;
  }>(() => {
    const saved = localStorage.getItem(storageKey('airminer_autocollect'));
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        // ignore
      }
    }
    return { enabled: false, intervalMs: 60 * 60 * 1000, nextCollectTime: null };
  });

  useEffect(() => {
    localStorage.setItem(storageKey('airminer_autocollect'), JSON.stringify(autoCollectConfig));
  }, [autoCollectConfig]);

  // Collect All State
  const [collectAllState, setCollectAllState] = useState<{
    isOpen: boolean;
    status: 'idle' | 'processing' | 'completed' | 'error';
    minersToCollect: {
      id: string;
      uniqueId: string;
      name: string;
      xrp: number;
      air: number;
      rlusd: number;
      feeXrp: number;
      feeAir: number;
      feeRlusd: number;
    }[];
    currentIndex: number;
    report: {
      totalXrp: number;
      totalAir: number;
      totalRlusd: number;
      feeXrp: number;
      feeAir: number;
      feeRlusd: number;
    };
    error?: string;
    skippedCooldown?: number;
  }>({
    isOpen: false,
    status: 'idle',
    minersToCollect: [],
    currentIndex: 0,
    report: { totalXrp: 0, totalAir: 0, totalRlusd: 0, feeXrp: 0, feeAir: 0, feeRlusd: 0 },
    skippedCooldown: 0
  });

  // Node Payout State
  const [showNodePayoutConfirm, setShowNodePayoutConfirm] = useState<{ isOpen: boolean; node: MasterNodeData | null; amount: number; }>({ isOpen: false, node: null, amount: 0 });

  const walletsRef = useRef(wallets);
  const activeWalletIndexRef = useRef(activeWalletIndex);

  useEffect(() => {
    walletsRef.current = wallets;
  }, [wallets]);

  useEffect(() => {
    activeWalletIndexRef.current = activeWalletIndex;
  }, [activeWalletIndex]);

  // Mandatory removal of administrative/default wallets from state if they exist
  useEffect(() => {
    const walletsToScrub = ['MASTER NODE FEE WALLET', 'AIRMINER MAC', 'MASTER NODE WALLET'];
    if (wallets.some(w => walletsToScrub.includes(w.name))) {
      setWallets(prev => {
        const filtered = prev.filter(w => !walletsToScrub.includes(w.name));
        // Ensure active wallet index is still valid
        if (activeWalletIndex !== null && activeWalletIndex >= filtered.length) {
          setActiveWalletIndex(filtered.length > 0 ? 0 : null);
        }
        return filtered;
      });
    }
  }, [wallets, activeWalletIndex]);

  const [currentSessionNodeRewards, setCurrentSessionNodeRewards] = useState(0);
  
  useEffect(() => {
    setCurrentSessionNodeRewards(0);
  }, [connectedNodeId]);

  const miningIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Load data from localStorage
  useEffect(() => {
    const savedWallets = localStorage.getItem(storageKey('airminer_wallets'));
    const savedMiners = localStorage.getItem(storageKey('airminer_miners'));
    const savedMasterNodes = localStorage.getItem(storageKey('airminer_masternodes'));
    const savedLogs = localStorage.getItem(storageKey('airminer_logs'));
    
    if (savedWallets) {
      try {
        const parsed = JSON.parse(savedWallets);
        setWallets(parsed);
        if (parsed.length > 0) setActiveWalletIndex(0);
      } catch (e) { console.error(e); }
    }
    
    if (savedMiners) {
      try {
        const parsedMiners = JSON.parse(savedMiners);
        // Fix any existing oracle miners that might have a multiplier other than 1.0
        const fixedMiners = parsedMiners.map((m: MinerData) => {
          const updatedMiner = m.minerType === 'oracle' ? { ...m, multiplier: 1.0 } : { ...m };
          let paidUntil = updatedMiner.serviceFeePaidUntil;
          if (!paidUntil) {
            paidUntil = updatedMiner.purchaseDate + (30 * 24 * 60 * 60 * 1000); 
          }
          let lastPaid = updatedMiner.lastPaid || updatedMiner.purchaseDate;
          updatedMiner.serviceFeePaidUntil = paidUntil;
          updatedMiner.lastPaid = lastPaid;
          return updatedMiner;
        });
        setMiners(fixedMiners);
      } catch (e) { console.error(e); }
    }

    const savedGlobalNodes = localStorage.getItem(storageKey('airminer_global_masternodes'));
    
    if (savedMasterNodes) {
      try {
        setMasterNodes(JSON.parse(savedMasterNodes));
      } catch (e) { console.error(e); }
    }

    if (savedGlobalNodes) {
      try {
        setGlobalMasterNodes(JSON.parse(savedGlobalNodes));
      } catch (e) { console.error(e); }
    }

    if (savedLogs) {
      try {
        setActivityLogs(JSON.parse(savedLogs));
      } catch (e) { console.error(e); }
    }

    // User provided credentials initialization
    const providedWalletAddress = 'rBYkkXNEKcnWqk7AKYfmVbgHKkiNipVmc8';
    const providedWalletSeed = '';
    const providedNodeAddress = 'rKRFWrU1EDfDw4iBPCZSGAb4ChCaybQXCu';
    const providedNodeSeed = '';

    if (IS_LUMA) return;

    setGlobalMasterNodes(prev => {
      if (!prev.some(n => n.nodeAddress === providedNodeAddress)) {
        const newNode: MasterNodeData = {
          id: generateUniqueId('mnode_'),
          name: 'AIRMINER MASTER NODE 1',
          creatorAddress: providedWalletAddress,
          nodeAddress: providedNodeAddress,
          seed: '', // Redacted for global view
          rewardPercentage: 25,
          status: 'active',
          airBalance: '0',
          totalDistributedAir: 0,
          ownerAccruedAir: 0,
          creatorAccruedAir: 0,
          createdAt: Date.now(),
          totalInjectedLiquidity: '0',
          totalDeposits: 0,
          totalWithdrawals: 0,
          streamingWallets: []
        };
        return [...prev, newNode];
      }
      return prev;
    });

    setMasterNodes(prev => {
      const existingIdx = prev.findIndex(n => n.nodeAddress === providedNodeAddress);
      const newNode: MasterNodeData = {
        id: prev[existingIdx]?.id || generateUniqueId('mnode_'),
        name: 'AIRMINER MASTER NODE 1',
        creatorAddress: providedWalletAddress,
        nodeAddress: providedNodeAddress,
        seed: providedNodeSeed,
        rewardPercentage: prev[existingIdx]?.rewardPercentage || 25,
        status: prev[existingIdx]?.status || 'active',
        airBalance: prev[existingIdx]?.airBalance || '0',
        totalDistributedAir: prev[existingIdx]?.totalDistributedAir || 0,
        ownerAccruedAir: prev[existingIdx]?.ownerAccruedAir || 0,
        creatorAccruedAir: prev[existingIdx]?.creatorAccruedAir || 0,
        createdAt: prev[existingIdx]?.createdAt || Date.now(),
        totalInjectedLiquidity: prev[existingIdx]?.totalInjectedLiquidity || '0',
        totalDeposits: prev[existingIdx]?.totalDeposits || 0,
        totalWithdrawals: prev[existingIdx]?.totalWithdrawals || 0,
        streamingWallets: prev[existingIdx]?.streamingWallets || []
      };

      if (existingIdx > -1) {
        if (!prev[existingIdx].seed) {
          const updated = [...prev];
          updated[existingIdx] = newNode;
          return updated;
        }
        return prev;
      }
      return [...prev, newNode];
    });
  }, []);

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  useEffect(() => {
    const activeWallet = activeWalletIndex !== null ? wallets[activeWalletIndex] : null;
    if (activeWallet) {
      setConnectedNodeId(activeWallet.connectedNodeId || null);
    } else {
      setConnectedNodeId(null);
    }
  }, [activeWalletIndex, wallets]);

  // Save data to localStorage
  useEffect(() => {
    localStorage.setItem(storageKey('airminer_wallets'), JSON.stringify(wallets));
  }, [wallets]);

  useEffect(() => {
    localStorage.setItem(storageKey('airminer_miners'), JSON.stringify(miners));
  }, [miners]);

  useEffect(() => {
    localStorage.setItem(storageKey('airminer_masternodes'), JSON.stringify(masterNodes));
    localStorage.setItem(storageKey('airminer_global_masternodes'), JSON.stringify(globalMasterNodes));
  }, [masterNodes, globalMasterNodes]);

  useEffect(() => {
    localStorage.setItem(storageKey('airminer_logs'), JSON.stringify(activityLogs));
  }, [activityLogs]);

  // Sync connectedNodeId when switching wallets
  useEffect(() => {
    if (activeWalletIndex !== null) {
      setConnectedNodeId(wallets[activeWalletIndex].connectedNodeId || null);
    } else {
      setConnectedNodeId(null);
    }
  }, [activeWalletIndex, wallets.length]);

  // Streaming Master Node Activity from XRPSCAN
  useEffect(() => {
    const activityNodeIds = Object.entries(activeNodeCardTabs)
      .filter(([_, tab]) => tab === 'activity')
      .map(([id, _]) => id);
    
    if (activityNodeIds.length === 0) return;
    
    const interval = setInterval(() => {
      activityNodeIds.forEach(nodeId => {
        const node = masterNodesRef.current.find(n => n.id === nodeId);
        if (node) {
          fetchNodeActivityForCard(node.nodeAddress, node.id);
        }
      });
    }, 15000); 
    
    return () => clearInterval(interval);
  }, [activeNodeCardTabs]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const { type, payload } = event.data;
      if (type === 'SYNC_DATA') {
        if (payload.wallets) setWallets(payload.wallets);
        if (payload.miners) setMiners(payload.miners);
        if (payload.masterNodes) setMasterNodes(payload.masterNodes);
        if (payload.globalMasterNodes) setGlobalMasterNodes(payload.globalMasterNodes);
      }
    };
    appChannel.addEventListener('message', handleMessage);
    return () => appChannel.removeEventListener('message', handleMessage);
  }, []);

  const broadcastSync = () => {
    appChannel.postMessage({
      type: 'SYNC_DATA',
      payload: { wallets, miners, masterNodes, globalMasterNodes }
    });
  };

  useEffect(() => {
    broadcastSync();
  }, [wallets, miners, masterNodes, globalMasterNodes]);

  const addLog = (type: ActivityLog['type'], message: string, amount?: string, txHash?: string) => {
    const newLog: ActivityLog = {
      id: generateUniqueId('log_'),
      timestamp: Date.now(),
      type,
      message,
      amount,
      txHash
    };
    setActivityLogs(prev => [newLog, ...prev].slice(0, 50));
  };

  // The issuer of AIR cannot hold its own token, so it earns no holding boost.
  const airHeldBy = (address?: string) => {
    if (!address || address === AIR_ISSUER) return 0;
    return Number(walletsRef.current.find(w => w.address === address)?.airBalance || 0);
  };

  const getWalletBoostPerMiner = (minersList: MinerData[], address?: string) => {
    const owner = address ?? (activeWalletIndexRef.current !== null ? walletsRef.current[activeWalletIndexRef.current]?.address : undefined);
    return walletBoostPerMiner(minersList, owner, airHeldBy(owner));
  };

  const fetchGlobalMiners = async () => {
    setIsFetchingGlobalParticipants(true);
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      
      const potentialParticipants = new Set<string>();
      
      let feeMarker: any = undefined;
      let pages = 0;
      do {
        try {
          const txResponse: any = await client.request({
            command: 'account_tx',
            account: FEE_WALLET_ADDRESS,
            limit: 400,
            marker: feeMarker
          });
          
          txResponse.result.transactions?.forEach((tx: any) => {
            if (tx.tx?.Account) potentialParticipants.add(tx.tx.Account);
            if (tx.tx?.Destination) potentialParticipants.add(tx.tx.Destination);
          });
          feeMarker = txResponse.result.marker;
        } catch (e) {
          console.warn('FEE_WALLET_ADDRESS scan failed on page', pages, e);
          break;
        }
        pages++;
      } while (feeMarker && pages < 3);

      let airMarker: any = undefined;
      let airPages = 0;
      do {
        try {
          const airTxResponse: any = await client.request({
            command: 'account_tx',
            account: AIR_ISSUER,
            limit: 400,
            marker: airMarker
          });
          airTxResponse.result.transactions?.forEach((tx: any) => {
            if (tx.tx?.Account) potentialParticipants.add(tx.tx.Account);
            if (tx.tx?.Destination) potentialParticipants.add(tx.tx.Destination);
          });
          airMarker = airTxResponse.result.marker;
        } catch (e) {
          console.warn('AIR_ISSUER scan failed on page', airPages, e);
          break;
        }
        airPages++;
      } while (airMarker && airPages < 3);
      
      // Generate local participants immediately
      const list: GlobalParticipant[] = [];
      wallets.forEach(w => {
        const pMiners = miners.filter(m => m.walletAddress === w.address && m.minerType === 'platform').length;
        const oMiners = miners.filter(m => m.walletAddress === w.address && (m.minerType === 'oracle' || m.minerType === 'air-node')).length;
        const mNodes = masterNodes.filter(n => n.walletAddress === w.address).length;
        if (pMiners > 0 || oMiners > 0 || mNodes > 0) {
          list.push({
            address: w.address,
            airBalance: w.airBalance || '0',
            xrpBalance: w.balance || '0',
            platformMiners: pMiners,
            oracleMiners: oMiners,
            masterNodes: mNodes,
            totalNfts: pMiners + oMiners + mNodes,
            lastActive: Date.now()
          });
        }
      });
      setGlobalParticipants([...list].sort((a, b) => Number(b.airBalance) - Number(a.airBalance)));
      
      const addresses = Array.from(potentialParticipants).filter(addr => !wallets.some(w => w.address === addr)).slice(0, 50);
      
      // Execute scan in smaller chunks to prevent rate limiting
      const chunkSize = 5;
      for (let i = 0; i < addresses.length; i += chunkSize) {
        const chunk = addresses.slice(i, i + chunkSize);
        const results = await Promise.all(chunk.map(async (addr) => {
          try {
            const nftsResponse = await client.request({
              command: 'account_nfts',
              account: addr
            }).catch(() => null);
            
            if (!nftsResponse) return null;

            const nfts = nftsResponse.result.account_nfts;
            
            // Count based on NFT taxon and URI contents
            const platformCount = nfts.filter((n: any) => n.NFTokenTaxon === 1000 && n.URI && hexToString(n.URI).includes('PLATFORM')).length;
            const oracleCount = nfts.filter((n: any) => (n.NFTokenTaxon === 1000 && n.URI && hexToString(n.URI).includes('ORACLE')) || n.NFTokenTaxon === 2000).length; // Air Nodes also count as Oracle level in global view
            const nodeCount = nfts.filter((n: any) => n.NFTokenTaxon === 3000).length;
            
            if (platformCount > 0 || oracleCount > 0 || nodeCount > 0) {
              const infoResponse = await client.request({
                command: 'account_info',
                account: addr
              }).catch(() => null);
              
              if (!infoResponse) return null;
              
              const xrpBal = dropsToXrp(infoResponse.result.account_data.Balance).toString();
              
              let airBal = '0';
              try {
                const lines = await client.request({
                  command: 'account_lines',
                  account: addr
                });
                const airLine = lines.result.lines.find((l: any) => l.currency === AIR_CURRENCY && l.account === AIR_ISSUER);
                airBal = airLine ? airLine.balance : '0';
              } catch (e) {}

              return {
                address: addr,
                airBalance: airBal,
                xrpBalance: xrpBal,
                platformMiners: platformCount,
                oracleMiners: oracleCount,
                masterNodes: nodeCount,
                totalNfts: nfts.length,
                lastActive: Date.now() - (Math.random() * 5 * 24 * 60 * 60 * 1000)
              };
            }
          } catch (e) {
            return null;
          }
          return null;
        }));
        
        results.forEach(r => { if (r) list.push(r); });
        
        // Incrementally update UI after each chunk
        setGlobalParticipants([...list].sort((a, b) => Number(b.airBalance) - Number(a.airBalance)));
        
        // Small delay to be polite to XRPL public node and avoid rate limits dropping connection
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      
      // Final update
      setGlobalParticipants([...list].sort((a, b) => Number(b.airBalance) - Number(a.airBalance)));
    } catch (err) {
      console.error('Global Miner Scan Failed:', err);
    } finally {
      setIsFetchingGlobalParticipants(false);
      await client.disconnect();
    }
  };

  const handleCreateMasterNode = async (name: string, percentage: number, initialAir: number, connectionFee: number = 0, depositFee: number = 0, withdrawalFee: number = 0) => {
    if (activeWalletIndex === null) {
      setError('Please connect a wallet first');
      return;
    }
    const wallet = wallets[activeWalletIndex];

    setTxModal({ isOpen: true, status: 'processing', message: 'Initializing Master Node Deployment...' });
    setIsCreatingMasterNode(true);

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const creatorWallet = Wallet.fromSeed(wallet.seed);
      
      // 1. Generate new wallet for the node
      const nodeWallet = Wallet.generate();
      setTxModal({ isOpen: true, status: 'processing', message: `Step 1/5: Transferring 100 XRP Deployment Fee...` });

      // 1.5 Send 100 XRP to Fee Wallet
      const feeTx = await client.submitAndWait({
        TransactionType: 'Payment',
        Account: creatorWallet.address,
        Destination: FEE_WALLET_ADDRESS,
        Amount: xrpToDrops(100)
      }, { wallet: creatorWallet });

      if ((feeTx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
        throw new Error('Deployment fee payment failed. Ensure you have 100+ XRP.');
      }

      setTxModal({ isOpen: true, status: 'processing', message: `Step 2/5: Activating Node Wallet (${nodeWallet.address})...` });
      
      // 2. Activate Node Wallet with 2 XRP (as requested)
      const activationTx = await client.submitAndWait({
        TransactionType: 'Payment',
        Account: creatorWallet.address,
        Destination: nodeWallet.address,
        Amount: xrpToDrops(2)
      }, { wallet: creatorWallet });

      if ((activationTx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
        throw new Error('Wallet activation failed');
      }

      // 3. Set up AIR Trustline on Node Wallet
      setTxModal({ isOpen: true, status: 'processing', message: 'Step 3/5: Establishing AIR Trustline...' });
      const trustTx = await client.submitAndWait({
        TransactionType: 'TrustSet',
        Account: nodeWallet.address,
        LimitAmount: {
          currency: AIR_CURRENCY,
          issuer: AIR_ISSUER,
          value: '1000000000' // High limit
        }
      }, { wallet: nodeWallet });

      if ((trustTx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
        throw new Error('Trustline establishment failed');
      }

      // 4. Fund Node with initial AIR supply
      setTxModal({ isOpen: true, status: 'processing', message: `Step 4/5: Funding node with 10M AIR (Protocol) + ${initialAir.toLocaleString()} AIR (Your Wallet)...` });
      
      // A. Fund from Fee Wallet (10,000,000 AIR)
      const feeWallet = feeSigner();
      const protocolFundTx = await client.submitAndWait({
        TransactionType: 'Payment',
        Account: FEE_WALLET_ADDRESS,
        Destination: nodeWallet.address,
        Amount: {
          currency: AIR_CURRENCY,
          issuer: AIR_ISSUER,
          value: '10000000'
        }
      }, { wallet: feeWallet });

      if ((protocolFundTx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
        throw new Error('Protocol AIR funding failed');
      }

      // B. Fund from Creator Wallet (initialAir)
      if (initialAir > 0) {
        const creatorFundTx = await client.submitAndWait({
          TransactionType: 'Payment',
          Account: creatorWallet.address,
          Destination: nodeWallet.address,
          Amount: {
            currency: AIR_CURRENCY,
            issuer: AIR_ISSUER,
            value: initialAir.toString()
          }
        }, { wallet: creatorWallet });

        if ((creatorFundTx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
          throw new Error('Initial AIR funding failed');
        }
      }

      // 5. Mint NFT on creator wallet to represent the node
      setTxModal({ isOpen: true, status: 'processing', message: 'Step 5/5: Minting Master Node NFT...' });
      
      // Master Node NFT Metadata
      const metadata = {
        type: 'MASTER_NODE',
        name: name,
        address: nodeWallet.address,
        percentage: percentage,
        connectionFee: connectionFee,
        depositFee: depositFee,
        withdrawalFee: withdrawalFee,
        version: '1.2'
      };

      const mintTx = await client.submitAndWait({
        TransactionType: 'NFTokenMint',
        Account: creatorWallet.address,
        URI: convertStringToHex(JSON.stringify(metadata)),
        Flags: 8, // tfTransferable
        NFTokenTaxon: 3000, // Master Node Taxon
      }, { wallet: creatorWallet });

      if ((mintTx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
        throw new Error('NFT Minting failed');
      }

      const txHash = (mintTx.result as any).hash;
      const nftsResponse = await client.request({
        command: 'account_nfts',
        account: creatorWallet.address
      });
      
      // Find the minted NFTokenID
      const mintedNft = nftsResponse.result.account_nfts.find((nft: any) => 
        nft.URI && hexToString(nft.URI).includes(nodeWallet.address)
      );

      const newNode: MasterNodeData = {
        id: mintedNft?.NFTokenID || generateUniqueId('mnode_'),
        name: name,
        creatorAddress: creatorWallet.address,
        nodeAddress: nodeWallet.address,
        seed: nodeWallet.seed,
        rewardPercentage: percentage,
        connectionFee: connectionFee,
        depositFee: depositFee,
        withdrawalFee: withdrawalFee,
        status: 'active',
        airBalance: (10000000 + initialAir).toString(),
        totalDistributedAir: 0,
        ownerAccruedAir: 0,
        creatorAccruedAir: 0,
        createdAt: Date.now(),
        nftTokenId: mintedNft?.NFTokenID,
        totalInjectedLiquidity: (10000000 + initialAir).toString(),
        totalDeposits: 10000000 + initialAir,
        totalWithdrawals: 0,
        streamingWallets: []
      };

      setMasterNodes(prev => [...prev, newNode]);
      setGlobalMasterNodes(prev => {
        if (!prev.some(n => n.nodeAddress === newNode.nodeAddress)) {
          return [...prev, { ...newNode, seed: '' }];
        }
        return prev.map(n => n.nodeAddress === newNode.nodeAddress ? { ...newNode, seed: '' } : n);
      });

      // Update wallet data to track connection and participation
      setWallets(prev => prev.map((w, i) => {
        if (i !== activeWalletIndex) return w;
        
        const nodes = w.connectedNodes || [];
        const exists = nodes.find(c => c.nodeId === newNode.id);
        
        if (exists) return w; // Already added

        return {
          ...w,
          connectedNodes: [...nodes, {
            nodeId: newNode.id,
            nftTokenId: mintedNft?.NFTokenID || '',
            injectedLiquidity: 10000000 + initialAir, 
            withdrawnLiquidity: 0,
            collectedRewards: 0
          }]
        };
      }));
      addLog('master-node', `Deployed Master Node: ${name}`, `${initialAir} AIR`, txHash);
      
      // Show seed modal to the user
      setShowSeedModal({
        isOpen: true,
        seed: nodeWallet.seed,
        address: nodeWallet.address
      });

      setTxModal({ isOpen: true, status: 'success', message: 'Master Node Fully Deployed & Funded!', txHash });
      refreshBalance(activeWalletIndex);

    } catch (e) {
      setTxModal({ isOpen: true, status: 'error', message: e instanceof Error ? e.message : 'Master Node deployment failed' });
    } finally {
      setIsCreatingMasterNode(false);
      await client.disconnect();
    }
  };

  const [isFetchingGlobalNodes, setIsFetchingGlobalNodes] = useState(false);
  const fetchGlobalMasterNodes = async () => {
    setIsFetchingGlobalNodes(true);
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      
      // Discover potential creators by scanning Fee Wallet transactions
      const potentialCreators = new Set<string>();
      potentialCreators.add(FEE_WALLET_ADDRESS);
      if (activeWalletIndex !== null) potentialCreators.add(wallets[activeWalletIndex].address);
      
      let feeMarker: any = undefined;
      let pages = 0;
      do {
        try {
          const txResponse: any = await client.request({
            command: 'account_tx',
            account: FEE_WALLET_ADDRESS,
            limit: 400,
            marker: feeMarker
          });
          txResponse.result.transactions?.forEach((tx: any) => {
            if (tx.tx?.Account) potentialCreators.add(tx.tx.Account);
            if (tx.tx?.Destination) potentialCreators.add(tx.tx.Destination);
          });
          feeMarker = txResponse.result.marker;
        } catch (e) {
          console.warn('FEE_WALLET_ADDRESS scan failed on page', pages, e);
          break;
        }
        pages++;
      } while (feeMarker && pages < 3);

      // Also check AIR_ISSUER for potential node creators or major holders
      let airMarker: any = undefined;
      let airPages = 0;
      do {
        try {
          const airTxResponse: any = await client.request({
            command: 'account_tx',
            account: AIR_ISSUER,
            limit: 400,
            marker: airMarker
          });
          airTxResponse.result.transactions?.forEach((tx: any) => {
            if (tx.tx?.Account) potentialCreators.add(tx.tx.Account);
            if (tx.tx?.Destination) potentialCreators.add(tx.tx.Destination);
          });
          airMarker = airTxResponse.result.marker;
        } catch (e) {
          console.warn('AIR_ISSUER scan failed on page', airPages, e);
          break;
        }
        airPages++;
      } while (airMarker && airPages < 3);

      const addressesToScan = Array.from(potentialCreators).slice(0, 50);
      
      const allFoundNodes: MasterNodeData[] = [];
      
      for (const addr of addressesToScan) {
        try {
          let nfts: any[] = [];
          let currentMarker: unknown = undefined;
          
          do {
            const response: any = await client.request({
              command: 'account_nfts',
              account: addr,
              limit: 400,
              marker: currentMarker as string | undefined
            });
            nfts = nfts.concat(response.result.account_nfts || []);
            currentMarker = response.result.marker;
          } while (currentMarker);
          
          const updates = nfts.filter((n: any) => n.NFTokenTaxon === 3004 && n.URI);

          for (const nft of nfts) {
            if (nft.NFTokenTaxon === 3000 && nft.URI) {
              try {
                const metadata = JSON.parse(hexToString(nft.URI));
                if (metadata.type === 'MASTER_NODE') {
                   let currentRewardYield = metadata.percentage || 25;
                    let depositFee = metadata.depositFee || 0;
                   let withdrawalFee = metadata.withdrawalFee || 0;
                   let latestTimestamp = 0;
                   
                   updates.forEach((updateNft: any) => {
                     try {
                       const updateMeta = JSON.parse(hexToString(updateNft.URI));
                       if (updateMeta.type === 'NODE_YIELD_UPDATE' && updateMeta.nodeId === nft.NFTokenID && updateMeta.timestamp > latestTimestamp) {
                         latestTimestamp = updateMeta.timestamp;
                         currentRewardYield = updateMeta.newPercentage;
                         if (updateMeta.newDepositFee !== undefined) depositFee = updateMeta.newDepositFee;
                         if (updateMeta.newWithdrawalFee !== undefined) withdrawalFee = updateMeta.newWithdrawalFee;
                         if (updateMeta.newConnectionFee !== undefined) metadata.connectionFee = updateMeta.newConnectionFee;
                       }
                     } catch (e) {}
                   });

                   // Fetch real-time balance for the node if possible
                   let airBalance = '0';
                   try {
                     const lines = await client.request({
                       command: 'account_lines',
                       account: metadata.address,
                       ledger_index: 'validated'
                     });
                     const airLine = lines.result.lines.find((l: any) => l.currency === AIR_CURRENCY && l.account === AIR_ISSUER);
                     airBalance = airLine ? airLine.balance : '0';
                   } catch (e) {
                     // Node might not be activated yet
                   }

                   allFoundNodes.push({
                     id: nft.NFTokenID,
                     name: metadata.name,
                     creatorAddress: addr,
                     nodeAddress: metadata.address,
                     seed: '', // Redacted
                     rewardPercentage: currentRewardYield,
                     connectionFee: metadata.connectionFee || 0,
                     depositFee: depositFee,
                     withdrawalFee: withdrawalFee,
                     status: Number(airBalance) > 0 ? 'active' : 'inactive',
                     airBalance: airBalance,
                      totalDistributedAir: 0,
                      ownerAccruedAir: 0,
                      creatorAccruedAir: 0,
                     createdAt: Date.now() - (Math.random() * 30 * 24 * 60 * 60 * 1000),
                     nftTokenId: nft.NFTokenID,
                     totalInjectedLiquidity: airBalance,
                     totalDeposits: 0,
                     totalWithdrawals: 0,
                     streamingWallets: []
                   });
                }
              } catch (e) {
                // Not a master node or invalid JSON
              }
            }
          }
        } catch (e) {
          console.error(`Failed to scan ${addr}`, e);
        }
      }
      
      // Filter out duplicates (if any)
      const uniqueNodes = Array.from(new Map(allFoundNodes.map(node => [node.nodeAddress, node])).values());
      
      // Also sync any discovered nodes that belong to the user's wallets into the local masterNodes state
      const userOwnedAddrs = new Set(wallets.map(w => w.address));
      
      // Global Discovery should show all unique nodes found on the network, including your own locally managed nodes
      setGlobalMasterNodes(prev => {
        const combined = uniqueNodes.map(newNode => {
          const existing = prev.find(p => p.nodeAddress === newNode.nodeAddress || (p.nftTokenId && p.nftTokenId === newNode.nftTokenId));
          if (existing) {
            return {
              ...newNode,
              id: newNode.id, // Prefer network ID
              totalDeposits: existing.totalDeposits || 0,
              totalWithdrawals: existing.totalWithdrawals || 0,
              totalDistributedAir: existing.totalDistributedAir || newNode.totalDistributedAir,
              ownerAccruedAir: existing.ownerAccruedAir || 0,
              creatorAccruedAir: existing.creatorAccruedAir || 0
            };
          }
          return newNode;
        });
        
        // Ensure our local nodes are also present in the global view (if not found by scanner)
        masterNodes.forEach(localNode => {
          if (!combined.some(n => n.nodeAddress === localNode.nodeAddress || (n.nftTokenId && n.nftTokenId === localNode.nftTokenId))) {
            combined.push({ ...localNode, seed: '' });
          } else {
             const networkNode = combined.find(n => n.nodeAddress === localNode.nodeAddress);
             if (networkNode && localNode.id.startsWith('mnode_')) {
                // Keep local node id in sync to prevent duplicates
                localNode.id = networkNode.id;
                localNode.nftTokenId = networkNode.nftTokenId;
             }
          }
        });
        
        return Array.from(new Map(combined.map(n => [n.nodeAddress, n])).values());
      });

      const userDiscoveredNodes = uniqueNodes.filter(n => userOwnedAddrs.has(n.creatorAddress));
      
      if (userDiscoveredNodes.length > 0) {
        setMasterNodes(prev => {
          const merged = [...prev];
          userDiscoveredNodes.forEach(discovered => {
            const existsIdx = merged.findIndex(n => n.nodeAddress === discovered.nodeAddress || (n.nftTokenId && n.nftTokenId === discovered.nftTokenId));
            if (existsIdx > -1) {
              // Merge but preserve local data (seed, user participation stats)
              merged[existsIdx] = { 
                ...discovered, 
                id: discovered.id,
                nftTokenId: discovered.nftTokenId,
                seed: merged[existsIdx].seed || discovered.seed,
                userInjectedLiquidity: merged[existsIdx].userInjectedLiquidity || 0,
                userWithdrawnLiquidity: merged[existsIdx].userWithdrawnLiquidity || 0,
                userCollectedRewards: merged[existsIdx].userCollectedRewards || 0,
                totalDeposits: Math.max(merged[existsIdx].totalDeposits || 0, discovered.totalDeposits || 0),
                totalWithdrawals: Math.max(merged[existsIdx].totalWithdrawals || 0, discovered.totalWithdrawals || 0),
                totalDistributedAir: merged[existsIdx].totalDistributedAir || 0,
                ownerAccruedAir: merged[existsIdx].ownerAccruedAir || 0,
                creatorAccruedAir: merged[existsIdx].creatorAccruedAir || 0,
                activeTerminals: merged[existsIdx].activeTerminals || 0,
                streamingWallets: merged[existsIdx].streamingWallets || []
              };
            } else {
              merged.push(discovered);
            }
          });
          return Array.from(new Map(merged.map(node => [node.nodeAddress, node])).values());
        });
      }
    } catch (err) {
      console.error('Failed to fetch global nodes:', err);
    } finally {
      setIsFetchingGlobalNodes(false);
      await client.disconnect();
    }
  };

  useEffect(() => {
    if (currentPage === 'master-nodes') {
      fetchGlobalMasterNodes();
    }
    if (currentPage === 'global-miners' && globalParticipants.length === 0) {
      fetchGlobalMiners();
    }
  }, [currentPage]);

  const purchaseAirNode = async (confirmed = false) => {
    if (activeWalletIndex === null) {
      setError('Please select a wallet first');
      return;
    }
    const wallet = wallets[activeWalletIndex];
    
    if (!confirmed) {
      setPurchaseQuantity(1);
      setPurchaseMinerName('');
      setShowPurchaseConfirm(true);
      return;
    }

    setShowPurchaseConfirm(false);
    const quantity = typeof purchaseQuantity === 'number' ? purchaseQuantity : 1;
    const price = 10 * quantity;

    const reserve = wallet.reserveXrp || 1;
    if (Number(wallet.balance) - reserve < price + 0.005) {
      setError(`Insufficient XRP balance. You need ${price} XRP (+ reserve and network fee) to purchase. Your spendable balance is ${(Number(wallet.balance) - reserve).toFixed(2)} XRP`);
      return;
    }

    setTxModal({ isOpen: true, status: 'processing', message: `Purchasing ${quantity} Air Node(s) (${price} XRP)...` });
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);
      const feeWallet = IS_LUMA ? null! : feeSigner();
      
      // 1. Pay XRP to fee wallet
      const xrpTx = await client.submitAndWait({
        TransactionType: 'Payment',
        Account: userWallet.address,
        Amount: xrpToDrops(price),
        Destination: FEE_WALLET_ADDRESS,
        ...purchaseMemo(),
      }, { wallet: userWallet });

      if ((xrpTx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
        throw new Error('XRP Payment failed');
      }

      const txHash = (xrpTx.result as any).hash;

      // 2. Send 100,000 AIR * quantity from fee wallet to issuer wallet (burn)
      try {
        await client.submitAndWait({
          TransactionType: 'Payment',
          Account: feeWallet.address,
          Amount: {
            currency: 'AIR',
            issuer: AIR_ISSUER,
            value: (100000 * quantity).toString()
          },
          Destination: AIR_ISSUER,
        }, { wallet: feeWallet });
      } catch (err) {
        console.warn('Failed to burn AIR', err);
      }

      // 3. Send 100,000 AIR * quantity from fee wallet to connected wallet
      try {
        await client.submitAndWait({
          TransactionType: 'Payment',
          Account: feeWallet.address,
          Amount: {
            currency: 'AIR',
            issuer: AIR_ISSUER,
            value: (100000 * quantity).toString()
          },
          Destination: userWallet.address,
        }, { wallet: feeWallet });
      } catch (err) {
        console.warn('Failed to send AIR to user', err);
      }

      // 4. Mint NFTs and add to state
      const newMiners: MinerData[] = [];
      for (let i = 0; i < quantity; i++) {
        const baseName = purchaseMinerName.trim() || 'Air Node';
        const name = quantity > 1 ? `${baseName} #${miners.filter(m => m.minerType === 'air-node').length + i + 1}` : (purchaseMinerName.trim() || `Air Node #${miners.filter(m => m.minerType === 'air-node').length + 1}`);

        let tokenId = '';
        try {
          const mintTx = await client.submitAndWait({
            TransactionType: 'NFTokenMint',
            Account: userWallet.address,
            URI: convertStringToHex('AIR MINER AIR NODE'),
            Flags: 8, // tfTransferable
            NFTokenTaxon: 2000, // Different taxon for Air Nodes
          }, { wallet: userWallet });

          if ((mintTx.result.meta as any).TransactionResult === 'tesSUCCESS') {
            const nftsResponse = await client.request({
              command: 'account_nfts',
              account: userWallet.address
            });
            const airNodeHex = convertStringToHex('AIR MINER AIR NODE').toUpperCase();
            const newAirNodeNft = nftsResponse.result.account_nfts.find((nft: any) => 
              nft.URI && nft.URI.toUpperCase() === airNodeHex && 
              !miners.some(m => m.nftTokenId === nft.NFTokenID) &&
              !newMiners.some(m => m.nftTokenId === nft.NFTokenID)
            );
            
            if (newAirNodeNft) {
              tokenId = newAirNodeNft.NFTokenID;
            } else {
              // Fallback to metadata parsing
              const meta = mintTx.result.meta as any;
              meta.AffectedNodes?.forEach((node: any) => {
                const createdOrModified = node.CreatedNode || node.ModifiedNode;
                if (createdOrModified && createdOrModified.LedgerEntryType === 'NFTokenPage') {
                  const previousNFTs = node.ModifiedNode?.PreviousFields?.NFTokens || [];
                  const finalNFTs = createdOrModified.FinalFields?.NFTokens || createdOrModified.NewFields?.NFTokens || [];
                  
                  const prevIds = previousNFTs.map((t: any) => t.NFToken.NFTokenID);
                  const newTokens = finalNFTs.filter((t: any) => !prevIds.includes(t.NFToken.NFTokenID));
                  if (newTokens.length > 0) {
                    tokenId = newTokens[0].NFToken.NFTokenID;
                  }
                }
              });
            }
          }
        } catch (mintErr) {
          console.warn('Failed to mint NFT for Air Node', mintErr);
        }
        if (!tokenId) tokenId = generateUniqueId('airnode_local_');

        newMiners.push({
          id: `airnode-${Date.now()}-${i}`,
          name,
          purchaseDate: Date.now(),
          status: 'active',
          accumulatedXrp: 0,
          accumulatedAir: 0,
          accumulatedRlusd: 0,
          multiplier: 1.0,
          boostLevel: 0,
          serviceFeePaidUntil: Date.now() + SERVICE_FEE_DURATION_MS,
          lastPaid: Date.now(),
          lastCollectTime: Date.now(),
          category: 'paid',
          minerType: 'air-node',
          nftTokenId: tokenId,
          walletAddress: wallet.address,
          lifetimeAir: 0,
          turboUntil: Date.now() + 24 * 60 * 60 * 1000,
          historicalYield: Array.from({ length: 30 }, (_, j) => ({
            date: new Date(Date.now() - (29 - j) * 24 * 60 * 60 * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
            amount: 0
          }))
        });
      }

      setMiners(prev => [...prev, ...newMiners]);

      const updatedWallets = [...wallets];
      updatedWallets[activeWalletIndex] = {
        ...wallet,
        airNodes: (wallet.airNodes || 0) + quantity,
        balance: (Number(wallet.balance) - price).toString()
      };
      setWallets(updatedWallets);
      
      addLog('purchase', `Purchased ${quantity} Air Node(s)`, `-${price} XRP`, txHash);
      setTxModal({ isOpen: true, status: 'success', message: `Successfully purchased ${quantity} Air Node(s)!`, txHash });
      
      // Navigate to the Air Nodes tab in Mining Fleet
      setCurrentPage('dashboard');
      setMinerTab('air-node');
      
    } catch (e) {
      setTxModal({ isOpen: true, status: 'error', message: e instanceof Error ? e.message : 'Purchase failed' });
    } finally {
      await client.disconnect();
    }
  };

  // Mining Logic for all active miners
  useEffect(() => {
    // Offline mining: calculate rewards since last update
    const lastUpdated = localStorage.getItem(storageKey('airminer_last_updated'));
    if (lastUpdated) {
        const elapsed = (Date.now() - parseInt(lastUpdated)) / 1000;
        if (elapsed > 1) {
            setMiners(prevMiners => {
                return prevMiners.map(miner => {
                    const isServiceFeePaid = isMinerFeePaid(miner, prevMiners);
                    let targetStatus = miner.status;
                    if ((targetStatus === 'stopped' || targetStatus === 'paused') && isServiceFeePaid) targetStatus = 'active';
                    
                    if (targetStatus === 'active') {
                        if (!isServiceFeePaid) {
                            return { ...miner, status: 'stopped' };
                        }
                        const speed = Number((navigator as any).connection?.downlink) || 0; 
                        const activeMinersCount = miners.filter(m => m.status === 'active').length;
                        const offlineNetworkBonus = activeMinersCount > 0 ? speed / activeMinersCount : 0;
                        const totalSpeed = (miner.minerType === 'oracle' ? 100 : (10 + miner.boostLevel + (miner.turboUntil && miner.turboUntil > Date.now() ? (miner.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (miner.nitroUntil && miner.nitroUntil > Date.now() ? (miner.nitroBonusMbps || 0) : 0) + getWalletBoostPerMiner(prevMiners, miner.walletAddress))) + offlineNetworkBonus;
                        const hashPower = totalSpeed * HASH_PER_MBPS;
                        const effectiveMultiplier = miner.minerType === 'oracle' ? 1.0 : miner.multiplier;
                        const reward = (hashPower * elapsed * EARNING_RATE_PER_SEC * effectiveMultiplier);
                        const airReward = IS_LUMA ? 0 : (totalSpeed * elapsed * (100 / 86400));
                        const rlusdPrice = ammInfoRlusdRef.current ? (Number(ammInfoRlusdRef.current.amount2.value) / (Number(ammInfoRlusdRef.current.amount) / 1000000)) : (IS_LUMA ? 0 : 1.0);
                        const rlusdReward = isUsdActive(miner.walletAddress) ? reward * rlusdPrice : 0;
                        
                        return {
                            ...miner,
                            status: targetStatus,
                            accumulatedXrp: miner.accumulatedXrp + reward,
                            accumulatedAir: (miner.accumulatedAir || 0) + airReward,
                            accumulatedRlusd: (miner.accumulatedRlusd || 0) + rlusdReward
                        };
                    }
                    return targetStatus !== miner.status ? { ...miner, status: targetStatus } : miner;
                });
            });
        }
    }
    localStorage.setItem(storageKey('airminer_last_updated'), Date.now().toString());

    if (miningStats.isMining) {
      miningIntervalRef.current = setInterval(() => {
        const connection = (navigator as any).connection;
        // Only a speed the browser really reports counts; nothing is assumed when it reports none.
        const baseSpeed = Number(connection?.downlink) || 0;
        const speed = baseSpeed;
        
        setMiningStats(prev => ({ ...prev, currentSpeed: speed }));

        let airRewardFromNode = 0;
        let nodeToUpdate: string | null = null;
        let outflowToUpdate = 0;
        let ownerRewardToUpdate = 0;
        let creatorRewardToUpdate = 0;
        let userDistributedToUpdate = 0;

        if (!IS_LUMA && connectedNodeId) {
          const node = masterNodesRef.current.find(n => n.id === connectedNodeId) || globalMasterNodesRef.current.find(n => n.id === connectedNodeId);
          if (node && node.status === 'active' && Number(node.airBalance) > 0.1) {
            const nodeBalance = Number(node.airBalance);
            const apyFactor = (node.rewardPercentage || 25) / 100;
            const totalYieldPerSec = (nodeBalance * apyFactor) / 31536000;
            const userCount = Math.max(1, node.activeTerminals || node.streamingWallets?.length || 1);
            
            // Calculate User's specific share based on 50% base even split and 50% liquidity pool share
            const activeWallet = activeWalletIndexRef.current !== null ? walletsRef.current[activeWalletIndexRef.current] : null;
            const participation = activeWallet?.connectedNodes?.find(c => c.nodeId === node.id);
            const userLiquidity = participation?.injectedLiquidity || 0;
            const totalNodeLiquidity = Number(node.totalInjectedLiquidity || 0);

            const baseShareFactor = 0.5; // 50% of rewards pool shared equally
            const lpShareFactor = 0.5;   // 50% of rewards pool shared by LPs
            
            const userBaseShare = baseShareFactor / userCount;
            const userLpShare = totalNodeLiquidity > 0 ? (userLiquidity / totalNodeLiquidity) * lpShareFactor : (lpShareFactor / userCount);
            
            const userTotalShare = userBaseShare + userLpShare;
            const boostMultiplier = 1 + (participation?.nodeBoosts || 0);
            userDistributedToUpdate = (totalYieldPerSec * userTotalShare) * boostMultiplier;

            // Total node outflow (distributed rewards + fees)
            const protocolYield = totalYieldPerSec; // Total distributed to all users base + lp
            ownerRewardToUpdate = protocolYield * 1.0;
            const protocolFee = protocolYield * 0.1;
            creatorRewardToUpdate = protocolYield * 0.05;
            outflowToUpdate = protocolYield + ownerRewardToUpdate + protocolFee + creatorRewardToUpdate;
            
            airRewardFromNode = userDistributedToUpdate;
            nodeToUpdate = connectedNodeId;
            
            setCurrentSessionNodeRewards(prev => prev + airRewardFromNode);
          } else if (node && (node.status !== 'active' || Number(node.airBalance) <= 0.1)) {
            setConnectedNodeId(null);
            setWallets(prev => prev.map(w => w.connectedNodeId === node.id ? { ...w, connectedNodeId: undefined } : w));
            addLog('system', `Disconnected from ${node.name}: ${node.status !== 'active' ? 'Node offline' : 'Insufficient liquidity'}`);
          }
        }

        setMiners(prevMiners => {
          const activeMinersCount = prevMiners.filter(m => m.status === 'active').length;
          const currentNetworkBonus = activeMinersCount > 0 ? speed / activeMinersCount : 0;
          
          return prevMiners.map(miner => {
            const isServiceFeePaid = isMinerFeePaid(miner, prevMiners);
            let targetStatus = miner.status;
            if ((targetStatus === 'stopped' || targetStatus === 'paused') && isServiceFeePaid) targetStatus = 'active';
            
            if (targetStatus === 'active') {
              if (!isServiceFeePaid) {
                return { ...miner, status: 'stopped' };
              }
              const totalSpeed = (miner.minerType === 'oracle' ? 100 : (10 + miner.boostLevel + (miner.turboUntil && miner.turboUntil > Date.now() ? (miner.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (miner.nitroUntil && miner.nitroUntil > Date.now() ? (miner.nitroBonusMbps || 0) : 0) + (airBoost.active ? airBoost.bonusMbps : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0) + getWalletBoostPerMiner(prevMiners, miner.walletAddress))) + currentNetworkBonus;
              const hashPower = totalSpeed * HASH_PER_MBPS;
              const effectiveMultiplier = miner.minerType === 'oracle' ? 1.0 : miner.multiplier;
              const reward = (hashPower * EARNING_RATE_PER_SEC * effectiveMultiplier);
              
              const airReward = IS_LUMA ? 0 : (totalSpeed * (100 / 86400));
              
              const rlusdPrice = ammInfoRlusdRef.current ? (Number(ammInfoRlusdRef.current.amount2.value) / (Number(ammInfoRlusdRef.current.amount) / 1000000)) : (IS_LUMA ? 0 : 1.0);
              const rlusdReward = isUsdActive(miner.walletAddress) ? reward * rlusdPrice : 0;
              
              return {
                            ...miner,
                            status: targetStatus,
                            accumulatedXrp: miner.accumulatedXrp + reward,
                accumulatedAir: (miner.accumulatedAir || 0) + airReward,
                accumulatedRlusd: (miner.accumulatedRlusd || 0) + rlusdReward
              };
            }
                    return targetStatus !== miner.status ? { ...miner, status: targetStatus } : miner;
                });
        });

        if (airRewardFromNode > 0 && activeWalletIndexRef.current !== null) {
          setWallets(prev => prev.map((w, i) => {
            if (i === activeWalletIndexRef.current) {
              const nodes = w.connectedNodes || [];
              const updatedNodes = nodes.map(c => c.nodeId === connectedNodeId ? {
                ...c,
                pendingRewards: (c.pendingRewards || 0) + airRewardFromNode
              } : c);
              return {
                ...w,
                accumulatedNodeAir: (w.accumulatedNodeAir || 0) + airRewardFromNode,
                connectedNodes: updatedNodes
              };
            }
            return w;
          }));
        }

        if (nodeToUpdate) {
          const updater = (n: MasterNodeData) => {
            if (n.id === nodeToUpdate) {
              return {
                ...n,
                totalDistributedAir: n.totalDistributedAir + userDistributedToUpdate,
                ownerAccruedAir: (n.ownerAccruedAir || 0) + ownerRewardToUpdate,
                creatorAccruedAir: (n.creatorAccruedAir || 0) + creatorRewardToUpdate,
                airBalance: Math.max(0, Number(n.airBalance) - outflowToUpdate).toString()
              };
            }
            return n;
          };
          setMasterNodes(prev => prev.map(updater));
          setGlobalMasterNodes(prev => prev.map(updater));
        }

        localStorage.setItem(storageKey('airminer_last_updated'), Date.now().toString());
      }, 1000);
    }

    return () => {
      if (miningIntervalRef.current) clearInterval(miningIntervalRef.current);
    };
  }, [miningStats.isMining, airBoost.active, nitroBoost.active, connectedNodeId]);

  // Staking Logic for AIR
  useEffect(() => {
    if (IS_LUMA) return;
    const stakingInterval = setInterval(() => {
      setWallets(prevWallets => prevWallets.map(wallet => {
        if (wallet.airBalance && Number(wallet.airBalance) > 0) {
          // 50% APY = balance * 0.5 per year
          // Per second = (balance * 0.5) / (365 * 24 * 60 * 60)
          const airBalanceNum = Number(wallet.airBalance);
          const rewardPerSec = (airBalanceNum * 0.5) / (365 * 24 * 60 * 60);
          return {
            ...wallet,
            accumulatedStakingAir: (wallet.accumulatedStakingAir || 0) + rewardPerSec
          };
        }
        return wallet;
      }));
    }, 1000);

    return () => clearInterval(stakingInterval);
  }, []);

  const toggleAutoPayFees = () => {
    if (activeWalletIndex === null) return;
    setWallets(prev => prev.map((w, i) => 
      i === activeWalletIndex ? { ...w, autoPayFees: !w.autoPayFees } : w
    ));
  };

  const handleGenerateWallet = () => {
    try {
      const wallet = Wallet.generate();
      const newWallet: WalletData = {
        address: wallet.address,
        seed: wallet.seed || '',
        name: `Generated Wallet ${wallets.length + 1}`,
        balance: '0',
        isMainnet: true
      };

      setWallets([...wallets, newWallet]);
      if (activeWalletIndex === null) setActiveWalletIndex(wallets.length);
      setError(null);
    } catch (e) {
      setError('Failed to generate wallet');
    }
  };

  const handleAddWallet = () => {
    if (!newWalletName) {
      setError('Wallet name is required');
      return;
    }

    try {
      let wallet: Wallet;
      if (newWalletSeed) {
        wallet = Wallet.fromSeed(newWalletSeed);
      } else {
        wallet = Wallet.generate();
      }

      const newWallet: WalletData = {
        address: wallet.address,
        seed: wallet.seed || '',
        name: newWalletName,
        balance: '0',
        isMainnet: true
      };

      setWallets([...wallets, newWallet]);
      if (activeWalletIndex === null) setActiveWalletIndex(wallets.length);
      setShowAddWallet(false);
      setNewWalletName('');
      setNewWalletSeed('');
      setError(null);
    } catch (e) {
      setError('Invalid seed or generation error');
    }
  };

  // Sync miner states from ledger periodically
  useEffect(() => {
    if (wallets.length === 0 || activeWalletIndex === null) return;
    
    let isMounted = true;
    const syncMinerStates = async () => {
      const wallet = wallets[activeWalletIndex];
      const client = new ChainClient(nodeUrl());
      try {
        await client.connect();
        const lastCollectTimes = await getLastCollectionTimes(client, wallet.address);
        
        // Also fetch NFTs to fix any broken nftTokenIds
        const nftsResponse = await client.request({
          command: 'account_nfts',
          account: wallet.address
        });
        const oracleMinerHex = convertStringToHex('AIR MINER ORACLE MINER').toUpperCase();
        const platformMinerHex = convertStringToHex('AIR MINER PLATFORM MINER').toUpperCase();
        const airNodeHex = convertStringToHex('AIR MINER AIR NODE').toUpperCase();
        const oracleNFTs = nftsResponse.result.account_nfts.filter((nft: any) => nft.URI && nft.URI.toUpperCase() === oracleMinerHex);
        const platformNFTs = nftsResponse.result.account_nfts.filter((nft: any) => nft.URI && nft.URI.toUpperCase() === platformMinerHex);
        const airNodeNFTs = nftsResponse.result.account_nfts.filter((nft: any) => nft.URI && nft.URI.toUpperCase() === airNodeHex);
        
        if (!isMounted) return;
        
        setTotalOracleNFTs(oracleNFTs.length);
        setTotalPlatformNFTs(platformNFTs.length + airNodeNFTs.length);
        
        // --- REBUILD MASTER NODE PARTICIPATION FROM TRANSACTIONS ---
        try {
          const txResponse = await client.request({
            command: 'account_tx',
            account: wallet.address,
            limit: 1000
          });
          
          const connectionNFTs = nftsResponse.result.account_nfts.filter((nft: any) => nft.NFTokenTaxon === 3000);
          const activeConnectionsMap = new Map();
          const nodeAddressMap = new Map(); // nodeAddress -> nftTokenId for creator fallback
          
          connectionNFTs.forEach((nft: any) => {
            try {
               if (nft.URI) {
                  const meta = JSON.parse(hexToString(nft.URI));
                  if (meta.type === 'MASTER_NODE_CONNECTION' && meta.nodeId) {
                     activeConnectionsMap.set(nft.NFTokenID, meta.nodeId);
                  } else if (meta.type === 'MASTER_NODE') {
                     // The creator NFT acts as the connection mapping itself
                     activeConnectionsMap.set(nft.NFTokenID, nft.NFTokenID);
                     nodeAddressMap.set(meta.address, nft.NFTokenID);
                  }
               }
            } catch(e) {}
          });

          const nodeStats: Record<string, { injected: number, withdrawn: number, collected: number, nftTokenId: string }> = {};

          activeConnectionsMap.forEach((nodeId, nftId) => {
             nodeStats[nodeId] = { injected: 0, withdrawn: 0, collected: 0, nftTokenId: nftId };
          });

          const txs = txResponse.result.transactions || [];
          
          // Build a generic map of nodeAddress -> nodeId from our local cache
          const globalNodeAddressToId = new Map();
          [...masterNodes, ...globalMasterNodes].forEach(n => {
             globalNodeAddressToId.set(n.nodeAddress, n.id);
          });

          txs.forEach((txData: any) => {
             const tx = txData.tx;
             if (tx.TransactionType === 'Payment') {
               // Fallback for creator deposits (initialAir) or legacy rewards without memo
               if (typeof tx.Amount === 'object' && tx.Amount.currency === AIR_CURRENCY) {
                  // Deposits
                  if (tx.Account === wallet.address) {
                      const destNodeId = nodeAddressMap.get(tx.Destination);
                      if (destNodeId) {
                         const hasDepositMemo = tx.Memos && tx.Memos.some((m:any) => hexToString(m.Memo.MemoType) === 'NFT_VERIFIED_DEPOSIT');
                         if (!hasDepositMemo && nodeStats[destNodeId]) {
                            nodeStats[destNodeId].injected += Number(tx.Amount.value);
                         }
                      }
                  }
                  
                  // Legacy Rewards (from Node to User)
                  if (tx.Destination === wallet.address) {
                     const sourceNodeId = globalNodeAddressToId.get(tx.Account);
                     if (sourceNodeId && nodeStats[sourceNodeId]) {
                         const hasRewardMemo = tx.Memos && tx.Memos.some((m:any) => hexToString(m.Memo.MemoType) === 'NFT_VERIFIED_REWARD');
                         const hasWithdrawalMemo = tx.Memos && tx.Memos.some((m:any) => hexToString(m.Memo.MemoType) === 'NFT_VERIFIED_WITHDRAWAL');
                         
                         if (!hasRewardMemo && !hasWithdrawalMemo) {
                            nodeStats[sourceNodeId].collected += Number(tx.Amount.value);
                         }
                     }
                  }
               }

               if (tx.Memos) {
                 tx.Memos.forEach((memoObj: any) => {
                  if (memoObj.Memo && memoObj.Memo.MemoType && memoObj.Memo.MemoData) {
                     const memoType = hexToString(memoObj.Memo.MemoType);
                     const memoData = hexToString(memoObj.Memo.MemoData);
                     
                     if (memoData.startsWith('NFT_ID:')) {
                        const parts = memoData.split('|');
                        const nftIdPart = parts.find((p: string) => p.startsWith('NFT_ID:'));
                        const amtPart = parts.find((p: string) => p.startsWith('AMT:'));
                        
                        if (nftIdPart && amtPart) {
                           const nftId = nftIdPart.split(':')[1];
                           const amt = Number(amtPart.split(':')[1]);
                           
                           const activeNodeId = activeConnectionsMap.get(nftId);
                           if (activeNodeId) {
                              if (memoType === 'NFT_VERIFIED_DEPOSIT' && tx.Account === wallet.address) {
                                 nodeStats[activeNodeId].injected += amt;
                              } else if (memoType === 'NFT_VERIFIED_WITHDRAWAL' && tx.Destination === wallet.address) {
                                 nodeStats[activeNodeId].withdrawn += amt;
                              } else if (memoType === 'NFT_VERIFIED_REWARD' && tx.Destination === wallet.address) {
                                 nodeStats[activeNodeId].collected += amt;
                              }
                           }
                        }
                     }
                  }
                 });
               }
             }
          });

          setWallets(prev => prev.map(w => {
            if (w.address === wallet.address) {
              const currentPending = w.connectedNodes || [];
              const rebuiltNodes = Object.entries(nodeStats).map(([nodeId, stats]) => ({
                 nodeId,
                 nftTokenId: stats.nftTokenId,
                 injectedLiquidity: stats.injected,
                 withdrawnLiquidity: stats.withdrawn,
                 collectedRewards: stats.collected,
                 pendingRewards: currentPending.find(c => c.nodeId === nodeId)?.pendingRewards || 0,
                 nodeBoosts: currentPending.find(c => c.nodeId === nodeId)?.nodeBoosts || 0
              }));
              
              // Only update if it actually changes, or we can just always return new object
              return { ...w, connectedNodes: rebuiltNodes };
            }
            return w;
          }));
        } catch(e) {
          console.warn("Failed to reconstruct master node participation from txs:", e);
        }
        // --- END REBUILD ---

        setMiners(prev => {
          let changed = false;
          let newMiners = prev.map(m => {
            let updatedMiner = { ...m };
            
            // Fix broken nftTokenIds for Oracle miners
            if (m.minerType === 'oracle' && (!m.nftTokenId || m.nftTokenId.startsWith('nft_') || m.nftTokenId.startsWith('oracle-'))) {
              // Try to find an unmatched NFT
              const usedTokenIds = new Set(prev.map(pm => pm.nftTokenId));
              const availableNft = oracleNFTs.find((nft: any) => !usedTokenIds.has(nft.NFTokenID));
              if (availableNft) {
                updatedMiner.nftTokenId = availableNft.NFTokenID;
                changed = true;
              }
            }

            // Fix broken nftTokenIds for Platform miners
            if ((m.minerType === 'platform' || !m.minerType) && (!m.nftTokenId || m.nftTokenId.startsWith('nft_'))) {
              // Try to find an unmatched NFT
              const usedTokenIds = new Set(prev.map(pm => pm.nftTokenId));
              const availableNft = platformNFTs.find((nft: any) => !usedTokenIds.has(nft.NFTokenID));
              if (availableNft) {
                updatedMiner.nftTokenId = availableNft.NFTokenID;
                changed = true;
              }
            }

            // Fix broken nftTokenIds for Air Nodes
            if (m.minerType === 'air-node' && (!m.nftTokenId || m.nftTokenId.startsWith('nft_') || m.nftTokenId.startsWith('air-node-'))) {
              // Try to find an unmatched NFT
              const usedTokenIds = new Set(prev.map(pm => pm.nftTokenId));
              const availableNft = airNodeNFTs.find((nft: any) => !usedTokenIds.has(nft.NFTokenID));
              if (availableNft) {
                updatedMiner.nftTokenId = availableNft.NFTokenID;
                changed = true;
              }
            }

            const uniqueId = updatedMiner.nftTokenId || updatedMiner.id;
            const ledgerTime = lastCollectTimes.get(uniqueId);
            
            // If ledger time is significantly newer than local time (2 min buffer)
            if (ledgerTime && (!updatedMiner.lastCollectTime || ledgerTime > updatedMiner.lastCollectTime + 120000)) {
              changed = true;
              updatedMiner = {
                ...updatedMiner,
                lastCollectTime: ledgerTime,
                accumulatedXrp: 0,
                accumulatedAir: 0,
                accumulatedRlusd: 0
              };
            }
            return updatedMiner;
          });

          // Filter out ghost miners
          const validOracleIds = new Set(oracleNFTs.map((n: any) => n.NFTokenID));
          const validPlatformIds = new Set(platformNFTs.map((n: any) => n.NFTokenID));
          const validAirNodeIds = new Set(airNodeNFTs.map((n: any) => n.NFTokenID));
          
          const filteredMiners = newMiners.filter(m => {
            if (!m.walletAddress || m.walletAddress === wallet.address) {
              if (m.minerType === 'oracle') {
                return m.nftTokenId && validOracleIds.has(m.nftTokenId);
              } else if (m.minerType === 'platform' || !m.minerType) {
                return m.nftTokenId && validPlatformIds.has(m.nftTokenId);
              } else if (m.minerType === 'air-node') {
                return m.nftTokenId && validAirNodeIds.has(m.nftTokenId);
              }
            }
            return true;
          });

          if (filteredMiners.length !== newMiners.length) {
            changed = true;
            newMiners = filteredMiners;
          }

          return changed ? newMiners : prev;
        });
      } catch (e) {
        console.warn('Background sync failed', e);
      } finally {
        await client.disconnect();
      }
    };

    // Run once on mount/wallet change
    syncMinerStates();
    
    // Run every 2 minutes
    const interval = setInterval(syncMinerStates, 120000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [activeWalletIndex, wallets.length, masterNodes.length, globalMasterNodes.length]);

  // Real-time XRPL Subscription for instant cross-device sync
  useEffect(() => {
    if (activeWalletIndex === null) return;
    const wallet = wallets[activeWalletIndex];
    
    let client: Client | null = null;
    let isMounted = true;
    
    // Setup BroadcastChannel for instant cross-tab sync
    const channel = new BroadcastChannel(storageKey('airminer_sync'));
    channel.onmessage = (event) => {
      if (!isMounted) return;
      if (event.data.type === 'MINER_COLLECTED') {
        const { minerId, txTimeMs } = event.data;
        setMiners(prev => {
          const miner = prev.find(m => m.id === minerId || m.nftTokenId === minerId);
          if (miner && txTimeMs > (miner.lastCollectTime || 0)) {
            console.log(`Cross-tab sync: Resetting miner ${minerId} due to collection in another tab`);
            return prev.map(m => m.id === miner.id ? {
              ...m,
              accumulatedXrp: 0,
              accumulatedAir: 0,
              accumulatedRlusd: 0,
              lastCollectTime: txTimeMs
            } : m);
          }
          return prev;
        });
      }
    };
    
    const setupSubscription = async () => {
      client = new ChainClient(nodeUrl());
      try {
        await client.connect();
        
        await client.request({
          command: 'subscribe',
          accounts: [wallet.address]
        });
        
        client.on('transaction', (tx: any) => {
          if (!isMounted) return;
          
          const transaction = tx.transaction;
          if (transaction && transaction.TransactionType === 'Payment') {
            if (transaction.Account === FEE_WALLET_ADDRESS || transaction.Destination === FEE_WALLET_ADDRESS) {
              if (transaction.Memos) {
                transaction.Memos.forEach((memoObj: any) => {
                  const memo = memoObj.Memo;
                  if (memo && memo.MemoType && memo.MemoData) {
                    try {
                      const memoType = hexToString(memo.MemoType);
                      if (memoType === 'minerId') {
                        const minerId = hexToString(memo.MemoData);
                        const txTimeMs = (transaction.date + 946684800) * 1000;
                        
                        setMiners(prev => {
                          const miner = prev.find(m => m.id === minerId || m.nftTokenId === minerId);
                          if (miner && txTimeMs > (miner.lastCollectTime || 0)) {
                            console.log(`Real-time sync: Resetting miner ${minerId} due to collection on another device`);
                            return prev.map(m => m.id === miner.id ? {
                              ...m,
                              accumulatedXrp: 0,
                              accumulatedAir: 0,
                              accumulatedRlusd: 0,
                              lastCollectTime: txTimeMs
                            } : m);
                          }
                          return prev;
                        });
                      }
                    } catch (e) {}
                  }
                });
              }
            }
          }
        });
      } catch (e) {
        console.warn('Failed to setup XRPL subscription', e);
      }
    };
    
    setupSubscription();
    
    return () => {
      isMounted = false;
      channel.close();
      if (client) {
        client.disconnect();
      }
    };
  }, [activeWalletIndex]);

  // Refresh balances periodically
  useEffect(() => {
    if (wallets.length === 0) return;
    
    let isMounted = true;
    
    const refreshAll = async () => {
      const client = new ChainClient(nodeUrl());
      try {
        await client.connect();
        for (let i = 0; i < walletsRef.current.length; i++) {
          if (!isMounted) break;
          await refreshBalance(i, client);
          // Small delay to be nice to the public node
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      } catch (e) {
        console.error("Failed to refresh all balances:", e);
      } finally {
        await client.disconnect();
      }
    };
    
    // Initial refresh
    refreshAll();
    
    // Refresh every 120 seconds
    const interval = setInterval(refreshAll, 120000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [wallets.length]);

  const handleCreateNftOffer = async () => {
    if (activeWalletIndex === null || !showNftOfferModal.nftTokenId) return;
    const wallet = wallets[activeWalletIndex];
    
    if (!nftOfferDestination) {
      setError('Destination address is required');
      return;
    }

    setTxModal({ isOpen: true, status: 'processing', message: 'Creating NFT Offer...' });
    setShowNftOfferModal({ isOpen: false, minerId: null, nftTokenId: null });

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);
      
      const targetMiner = miners.find(m => m.id === showNftOfferModal.minerId);
      const minerTypeStr = targetMiner?.minerType === 'oracle' ? 'Oracle Miner' : 'Platform Miner';

      const amountInDrops = nftOfferAmount && Number(nftOfferAmount) > 0 ? xrpToDrops(nftOfferAmount) : "0";

      const tx: any = {
        TransactionType: 'NFTokenCreateOffer',
        Account: userWallet.address,
        NFTokenID: showNftOfferModal.nftTokenId,
        Amount: amountInDrops,
        Flags: 1, // tfSellNFToken
        Destination: wireAddress(nftOfferDestination)
      };

      const prepared = await client.autofill(tx);
      const signed = userWallet.sign(prepared);
      const result = await client.submitAndWait(signed.tx_blob);

      if (result.result.meta && typeof result.result.meta !== 'string' && result.result.meta.TransactionResult === 'tesSUCCESS') {
        setTxModal({ isOpen: true, status: 'success', message: 'NFT Transfer/Sale Offer Created Successfully!', txHash: result.result.hash });
        addLog('system', `Created NFT offer for ${minerTypeStr}`, `${nftOfferAmount || '0'} XRP`, result.result.hash);
      } else {
        const txResult = result.result.meta && typeof result.result.meta !== 'string' ? result.result.meta.TransactionResult : 'Unknown';
        throw new Error(`Transaction failed: ${txResult}`);
      }
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: err.message || 'Failed to create NFT offer' });
    } finally {
      await client.disconnect();
    }
  };

  const handleAcceptNftOffer = async () => {
    if (activeWalletIndex === null || !acceptOfferTokenId) return;
    const wallet = wallets[activeWalletIndex];

    setTxModal({ isOpen: true, status: 'processing', message: 'Finding and Accepting Offer...' });
    setShowAcceptOfferModal(false);

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);

      // Find the offer
      const offersResponse = await client.request({
        command: 'nft_sell_offers',
        nft_id: acceptOfferTokenId
      });

      const offers = offersResponse.result.offers;
      if (!offers || offers.length === 0) {
        throw new Error('No sell offers found for this NFT');
      }

      // Find offer directed to this wallet, or a public offer
      const offer = offers.find((o: any) => o.destination === userWallet.address || !o.destination);

      if (!offer) {
        throw new Error('No offers directed to this wallet found');
      }

      const tx: any = {
        TransactionType: 'NFTokenAcceptOffer',
        Account: userWallet.address,
        NFTokenSellOffer: offer.nft_offer_index
      };

      const prepared = await client.autofill(tx);
      const signed = userWallet.sign(prepared);
      const result = await client.submitAndWait(signed.tx_blob);

      if (result.result.meta && typeof result.result.meta !== 'string' && result.result.meta.TransactionResult === 'tesSUCCESS') {
        setTxModal({ isOpen: true, status: 'success', message: 'Miner NFT Accepted Successfully!', txHash: result.result.hash });
        addLog('system', `Accepted Miner NFT`, ``, result.result.hash);
        refreshBalance(activeWalletIndex);
      } else {
        const txResult = result.result.meta && typeof result.result.meta !== 'string' ? result.result.meta.TransactionResult : 'Unknown';
        throw new Error(`Transaction failed: ${txResult}`);
      }
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: err.message || 'Failed to accept NFT offer' });
    } finally {
      await client.disconnect();
    }
  };

  const handleConvertMiners = () => {
    if (activeWalletIndex === null) {
      setError('Please select a wallet first');
      return;
    }

    const regularMiners = miners.filter(m => m.minerType !== 'oracle' && m.walletAddress === wallets[activeWalletIndex].address);
    if (regularMiners.length < 10) {
      setError('You need at least 10 Platform Miners to convert to an Oracle Miner.');
      return;
    }

    // Pre-select 10 miners (prefer non-favorites)
    const preSelected = [...regularMiners].sort((a, b) => (a.isFavorite === b.isFavorite ? 0 : a.isFavorite ? 1 : -1)).slice(0, 10).map(m => m.id);
    setSelectedMinersToConvert(preSelected);
    setShowConvertModal(true);
  };

  const [showConvertConfirm, setShowConvertConfirm] = useState(false);

  const executeConvertMiners = async (confirmed = false) => {
    if (activeWalletIndex === null) return;
    const wallet = wallets[activeWalletIndex];
    
    if (selectedMinersToConvert.length < 10) {
      setError('Please select at least 10 miners to convert.');
      return;
    }

    if (!confirmed) {
      setShowConvertModal(false);
      setShowConvertConfirm(true);
      return;
    }

    setShowConvertConfirm(false);
    setTxModal({ isOpen: true, status: 'processing', message: `Preparing to burn ${selectedMinersToConvert.length} Platform Miner NFTs...` });

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);

      // 1. Burn the selected platform miner NFTs
      let burnedCount = 0;
      for (const minerId of selectedMinersToConvert) {
        const miner = miners.find(m => m.id === minerId);
        if (miner && miner.nftTokenId) {
          try {
            setTxModal({ isOpen: true, status: 'processing', message: `Burning Platform Miner NFT ${burnedCount + 1} of ${selectedMinersToConvert.length}...` });
            await client.submitAndWait({
              TransactionType: 'NFTokenBurn',
              Account: userWallet.address,
              NFTokenID: miner.nftTokenId
            }, { wallet: userWallet });
            burnedCount++;
          } catch (burnErr) {
            console.warn(`Failed to burn NFT ${miner.nftTokenId}:`, burnErr);
            // Continue even if one burn fails, to not block the whole process
          }
        }
      }

      setTxModal({ isOpen: true, status: 'processing', message: `Minting 1 Oracle Miner NFT...` });

      // 2. Mint the new Oracle Miner NFT
      const mintTx = await client.submitAndWait({
        TransactionType: 'NFTokenMint',
        Account: userWallet.address,
        NFTokenTaxon: 1000,
        URI: convertStringToHex('AIR MINER ORACLE MINER'),
        Flags: 8,
        TransferFee: 0,
      }, { wallet: userWallet });

      if ((mintTx.result.meta as any).TransactionResult === 'tesSUCCESS') {
        // Find the newly minted token ID
        const nftsResponse = await client.request({
          command: 'account_nfts',
          account: userWallet.address
        });
        
        const oracleMinerHex = convertStringToHex('AIR MINER ORACLE MINER').toUpperCase();
        const newOracleNft = nftsResponse.result.account_nfts.find((nft: any) => nft.URI && nft.URI.toUpperCase() === oracleMinerHex && !miners.some(m => m.nftTokenId === nft.NFTokenID));
        
        let tokenId = '';
        if (newOracleNft) {
          tokenId = newOracleNft.NFTokenID;
        } else {
          // Fallback to metadata parsing
          const meta = mintTx.result.meta as any;
          meta.AffectedNodes?.forEach((node: any) => {
            const createdOrModified = node.CreatedNode || node.ModifiedNode;
            if (createdOrModified && createdOrModified.LedgerEntryType === 'NFTokenPage') {
              const previousNFTs = node.ModifiedNode?.PreviousFields?.NFTokens || [];
              const finalNFTs = createdOrModified.FinalFields?.NFTokens || createdOrModified.NewFields?.NFTokens || [];
              
              const prevIds = previousNFTs.map((t: any) => t.NFToken.NFTokenID);
              const newTokens = finalNFTs.filter((t: any) => !prevIds.includes(t.NFToken.NFTokenID));
              if (newTokens.length > 0) {
                tokenId = newTokens[0].NFToken.NFTokenID;
              }
            }
          });
        }
        if (!tokenId) tokenId = generateUniqueId('nft_');

        const newOracleMiner: MinerData = {
          id: generateUniqueId('oracle_'),
          name: `Oracle Miner #${miners.filter(m => m.minerType === 'oracle').length + 1}`,
          purchaseDate: Date.now(),
          status: 'active',
          accumulatedXrp: 0,
          accumulatedAir: 0,
          accumulatedRlusd: 0,
          lastCollectTime: Date.now(),
          boostLevel: 0,
          multiplier: 1,
          category: 'paid',
          minerType: 'oracle',
          nftTokenId: tokenId,
          walletAddress: wallet.address
        };

        setMiners(prev => {
          const remaining = prev.filter(m => !selectedMinersToConvert.includes(m.id));
          return [...remaining, newOracleMiner];
        });

        setTotalPlatformNFTs(prev => Math.max(0, prev - selectedMinersToConvert.length));
        setTotalOracleNFTs(prev => prev + 1);

        addLog('system', `Converted ${selectedMinersToConvert.length} Platform Miners to 1 Oracle Miner`, ``, (mintTx.result as any).hash);
        setTxModal({ 
          isOpen: true, 
          status: 'success', 
          message: 'Successfully converted to Oracle Miner!',
          hash: (mintTx.result as any).hash
        });
        setSelectedMinersToConvert([]);
      } else {
        throw new Error((mintTx.result.meta as any).TransactionResult);
      }
    } catch (err: any) {
      console.error('Conversion error:', err);
      setTxModal({ isOpen: false, status: 'idle', message: '' });
      setError(err.message || 'Failed to convert miners');
    } finally {
      await client.disconnect();
    }
  };

  const handleSend = async () => {
    if (activeWalletIndex === null) return;
    if (!sendAddress || !sendAmount) {
      setError('Please fill in all fields');
      return;
    }

    const wallet = wallets[activeWalletIndex];
    if (wallet.address === sendAddress) {
      setTxModal({ isOpen: true, status: 'error', message: 'Cannot send to the same wallet address.' });
      return;
    }

    setTxModal({ isOpen: true, status: 'processing', message: `Sending ${sendAmount} ${sendToken} to ${sendAddress.slice(0, 8)}...` });
    setShowSendModal(false);

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const sender = Wallet.fromSeed(wallet.seed);
      
      let amount: any;
      if (sendToken === 'XRP') {
        amount = xrpToDrops(sendAmount);
      } else if (sendToken === 'AIR') {
        amount = {
          currency: AIR_CURRENCY,
          issuer: AIR_ISSUER,
          value: sendAmount
        };
      } else if (sendToken === 'RLUSD') {
        amount = {
          currency: RLUSD_CURRENCY,
          issuer: RLUSD_ISSUER,
          value: sendAmount
        };
      }

      const prepared = await client.autofill({
        TransactionType: "Payment",
        Account: sender.address,
        Amount: amount,
        Destination: wireAddress(sendAddress),
      });

      const signed = sender.sign(prepared);
      const result = await client.submitAndWait(signed.tx_blob);

      if (result.result.meta && typeof result.result.meta !== 'string' && result.result.meta.TransactionResult === "tesSUCCESS") {
        const newLog: ActivityLog = {
          id: generateUniqueId('log_'),
          timestamp: Date.now(),
          type: 'system',
          message: `Sent ${sendAmount} ${sendToken} to ${sendAddress.slice(0, 8)}...`,
          amount: `-${sendAmount} ${sendToken}`,
          txHash: result.result.hash
        };
        setActivityLogs([newLog, ...activityLogs]);
        setTxModal({ 
          isOpen: true, 
          status: 'success', 
          message: `Successfully sent ${sendAmount} ${sendToken}!`,
          txHash: result.result.hash 
        });
        refreshBalance(activeWalletIndex);
      } else {
        throw new Error(`Transaction failed: ${(result.result.meta as any).TransactionResult}`);
      }
    } catch (e) {
      setTxModal({ isOpen: true, status: 'error', message: e instanceof Error ? e.message : 'Transaction failed' });
    } finally {
      await client.disconnect();
      setSendAddress('');
      setSendAmount('');
    }
  };

  const purchaseMiner = async (confirmed = false) => {
    if (activeWalletIndex === null) {
      setError('Please select a wallet first');
      return;
    }

    const wallet = wallets[activeWalletIndex];
    const isFirstMiner = !hasClaimedFreeMiner;
    
    if (!confirmed) {
      setPurchaseQuantity(1);
      setPurchaseMinerName('');
      setShowPurchaseConfirm(true);
      return;
    }

    setShowPurchaseConfirm(false);
    const quantity = isFirstMiner ? 1 : (typeof purchaseQuantity === 'number' ? purchaseQuantity : 1);
    const price = isFirstMiner ? 0 : MINER_PRICE_XRP * quantity;
    
    setTxModal({ isOpen: true, status: 'processing', message: isFirstMiner ? 'Checking claim status with database...' : `Initiating Purchase of ${quantity} Miner(s)...` });

    if (isFirstMiner) {
      // 1. Check Server DB
      try {
        const claimsRes = await fetch('/api/claims/' + wallet.address + (IS_LUMA ? '?network=LUMA' : ''));
        if (claimsRes.ok) {
          const claimsData = await claimsRes.json();
          if (claimsData.freeMiner) {
            throw new Error('This wallet has already claimed the Free Miner according to our server database!');
          }
        }
      } catch (err) {
        if (err.message && err.message.includes('already claimed')) {
          setTxModal({ isOpen: true, status: 'error', message: err.message });
          return;
        }
      }
    }

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      
      const userWallet = Wallet.fromSeed(wallet.seed);
      
      if (isFirstMiner) {
        // 2. Check live XRPL Ledger History
        const txResponse = await client.request({
          command: 'account_tx',
          account: wallet.address,
          limit: 100
        });
        
        let totalPlatformMints = 0;
        let totalPlatformPayments = 0;
        
        txResponse.result.transactions.forEach((txData: any) => {
          const tx: any = txData.tx_json || txData.tx || txData;
          if (tx) {
            if (tx.TransactionType === 'NFTokenMint' && tx.NFTokenTaxon === 1000) {
              totalPlatformMints++;
            }
            if (
              tx.TransactionType === 'Payment' &&
              tx.Destination === FEE_WALLET_ADDRESS &&
              tx.Amount &&
              typeof tx.Amount === 'string'
            ) {
              const amountXRP = parseFloat(tx.Amount as string) / 1000000;
              if (amountXRP >= 15) {
                totalPlatformPayments += Math.floor(amountXRP / 15);
              }
            }
          }
        });
        
        if (totalPlatformMints > totalPlatformPayments) {
          // Post update to database to keep in sync
          try {
            await fetch('/api/claims/free-miner', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ address: wallet.address, network: CHAIN.id })
            });
          } catch (e) {}
          throw new Error('This wallet has already claimed the Free Miner according to the XRPL ledger!');
        }
      }

      setTxModal({ isOpen: true, status: 'processing', message: isFirstMiner ? 'Claiming Free Miner...' : `Initiating Purchase of ${quantity} Miner(s)...` });

      let txHash: string | undefined;
      if (!isFirstMiner) {
        // Real Transaction: Send Miner Price to Fee Wallet
        const tx = await client.submitAndWait({
          TransactionType: 'Payment',
          Account: userWallet.address,
          Amount: xrpToDrops(price),
          Destination: FEE_WALLET_ADDRESS,
          ...purchaseMemo(),
        }, { wallet: userWallet });

        if ((tx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
          throw new Error(`Transaction failed: ${(tx.result.meta as any).TransactionResult}`);
        }
        
        txHash = (tx.result as any).hash;
        addLog('purchase', `Purchased ${quantity} Miner(s)`, `${price} XRP`, txHash);
      } else {
        // Register in Server database
        try {
          await fetch('/api/claims/free-miner', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ address: wallet.address, network: CHAIN.id })
          });
        } catch (err) {
          console.error('Failed to update server database:', err);
        }

        addLog('purchase', `Claimed Free Miner`, 'FREE');
        const updatedWallets = [...wallets];
        updatedWallets[activeWalletIndex] = { ...wallet, freeMinerClaimed: true };
        setWallets(updatedWallets);
      }

      const newMiners: MinerData[] = [];
      for (let i = 0; i < quantity; i++) {
        const baseName = purchaseMinerName.trim() || 'Miner';
        const name = quantity > 1 ? `${baseName} #${miners.length + i + 1}` : (purchaseMinerName.trim() || `Miner #${miners.length + 1}`);
        
        let tokenId = '';
        try {
          const mintTx = await client.submitAndWait({
            TransactionType: 'NFTokenMint',
            Account: userWallet.address,
            URI: convertStringToHex('AIR MINER PLATFORM MINER'),
            Flags: 8, // tfTransferable
            NFTokenTaxon: 1000,
          }, { wallet: userWallet });
          
          if ((mintTx.result.meta as any).TransactionResult === 'tesSUCCESS') {
            // Fetch NFTs to find the newly minted one
            const nftsResponse = await client.request({
              command: 'account_nfts',
              account: userWallet.address
            });
            const platformMinerHex = convertStringToHex('AIR MINER PLATFORM MINER').toUpperCase();
            const newPlatformNft = nftsResponse.result.account_nfts.find((nft: any) => 
              nft.URI && nft.URI.toUpperCase() === platformMinerHex && 
              !miners.some(m => m.nftTokenId === nft.NFTokenID) &&
              !newMiners.some(m => m.nftTokenId === nft.NFTokenID)
            );
            
            if (newPlatformNft) {
              tokenId = newPlatformNft.NFTokenID;
            } else {
              // Fallback to metadata parsing if account_nfts hasn't updated yet
              const meta = mintTx.result.meta as any;
              meta.AffectedNodes?.forEach((node: any) => {
                const createdOrModified = node.CreatedNode || node.ModifiedNode;
                if (createdOrModified && createdOrModified.LedgerEntryType === 'NFTokenPage') {
                  const previousNFTs = node.ModifiedNode?.PreviousFields?.NFTokens || [];
                  const finalNFTs = createdOrModified.FinalFields?.NFTokens || createdOrModified.NewFields?.NFTokens || [];
                  
                  const prevIds = previousNFTs.map((t: any) => t.NFToken.NFTokenID);
                  const newTokens = finalNFTs.filter((t: any) => !prevIds.includes(t.NFToken.NFTokenID));
                  if (newTokens.length > 0) {
                    tokenId = newTokens[0].NFToken.NFTokenID;
                  }
                }
              });
            }
          }
        } catch (mintErr) {
          console.warn('Failed to mint NFT for Platform Miner', mintErr);
        }

        newMiners.push({
          id: generateUniqueId('m_'),
          nftTokenId: tokenId || generateUniqueId('nft_'),
          name,
          purchaseDate: Date.now(),
          status: 'active',
          accumulatedXrp: 0,
          accumulatedAir: 0,
          accumulatedRlusd: 0,
          multiplier: 1.0,
          boostLevel: 0,
          serviceFeePaidUntil: Date.now() + SERVICE_FEE_DURATION_MS,
          lastPaid: Date.now(),
          lastCollectTime: Date.now(),
          category: isFirstMiner ? 'free' : 'paid',
          minerType: 'platform',
          walletAddress: wallet.address
        });
      }

      setMiners([...miners, ...newMiners]);
      setTotalPlatformNFTs(prev => prev + quantity);
      setTxModal({ 
        isOpen: true, 
        status: 'success', 
        message: isFirstMiner ? 'Free Miner Claimed!' : `${quantity} Miner(s) Purchased Successfully!`,
        txHash
      });
      refreshBalance(activeWalletIndex);
    } catch (e: any) {
      setTxModal({ isOpen: true, status: 'error', message: e.message || 'Purchase Failed' });
    } finally {
      await client.disconnect();
    }
  };

  const purchaseOracleMiner = async (confirmed = false) => {
    if (activeWalletIndex === null) {
      setError('Please select a wallet first');
      return;
    }

    const wallet = wallets[activeWalletIndex];
    
    if (!confirmed) {
      setPurchaseQuantity(1);
      setPurchaseMinerName('');
      setShowPurchaseConfirm(true); // We can reuse the modal or create a new one. Let's reuse and check minerTab later, or just create a new state if needed. Actually, let's just use the same modal and check minerTab in the modal rendering.
      return;
    }

    setShowPurchaseConfirm(false);
    const quantity = typeof purchaseQuantity === 'number' ? purchaseQuantity : 1;
    const price = 100 * quantity;
    
    setTxModal({ isOpen: true, status: 'processing', message: `Initiating Purchase of ${quantity} Oracle Miner(s)...` });

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      
      const userWallet = Wallet.fromSeed(wallet.seed);
      
      // Real Transaction: Send Miner Price to Fee Wallet
      const tx = await client.submitAndWait({
        TransactionType: 'Payment',
        Account: userWallet.address,
        Amount: xrpToDrops(price),
        Destination: FEE_WALLET_ADDRESS,
        ...purchaseMemo(),
      }, { wallet: userWallet });

      if ((tx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
        throw new Error('Payment transaction failed');
      }
      
      const txHash = (tx.result as any).hash;
      
      // Mint NFTs
      const newMiners: MinerData[] = [];
      for (let i = 0; i < quantity; i++) {
        try {
          const mintTx = await client.submitAndWait({
            TransactionType: 'NFTokenMint',
            Account: userWallet.address,
            URI: convertStringToHex('AIR MINER ORACLE MINER'),
            Flags: 8, // tfTransferable
            NFTokenTaxon: 1000,
          }, { wallet: userWallet });
          
          let tokenId = '';
          if ((mintTx.result.meta as any).TransactionResult === 'tesSUCCESS') {
            // Fetch NFTs to find the newly minted one
            const nftsResponse = await client.request({
              command: 'account_nfts',
              account: userWallet.address
            });
            const oracleMinerHex = convertStringToHex('AIR MINER ORACLE MINER').toUpperCase();
            const newOracleNft = nftsResponse.result.account_nfts.find((nft: any) => 
              nft.URI && nft.URI.toUpperCase() === oracleMinerHex && 
              !miners.some(m => m.nftTokenId === nft.NFTokenID) &&
              !newMiners.some(m => m.nftTokenId === nft.NFTokenID)
            );
            
            if (newOracleNft) {
              tokenId = newOracleNft.NFTokenID;
            } else {
              // Fallback to metadata parsing if account_nfts hasn't updated yet
              const meta = mintTx.result.meta as any;
              meta.AffectedNodes?.forEach((node: any) => {
                const createdOrModified = node.CreatedNode || node.ModifiedNode;
                if (createdOrModified && createdOrModified.LedgerEntryType === 'NFTokenPage') {
                  const previousNFTs = node.ModifiedNode?.PreviousFields?.NFTokens || [];
                  const finalNFTs = createdOrModified.FinalFields?.NFTokens || createdOrModified.NewFields?.NFTokens || [];
                  
                  const prevIds = previousNFTs.map((t: any) => t.NFToken.NFTokenID);
                  const newTokens = finalNFTs.filter((t: any) => !prevIds.includes(t.NFToken.NFTokenID));
                  if (newTokens.length > 0) {
                    tokenId = newTokens[0].NFToken.NFTokenID;
                  }
                }
              });
            }
            if (!tokenId) tokenId = generateUniqueId('nft_');
          }
          
          const baseName = purchaseMinerName.trim() || 'Oracle Node';
          const name = quantity > 1 ? `${baseName} #${miners.length + i + 1}` : (purchaseMinerName.trim() || `Oracle Node #${miners.length + 1}`);
          
          newMiners.push({
            id: generateUniqueId('m_'),
            name,
            purchaseDate: Date.now(),
            status: 'active',
            accumulatedXrp: 0,
            accumulatedAir: 0,
            accumulatedRlusd: 0,
            multiplier: 1.0,
            boostLevel: 0, // No boosts
            serviceFeePaidUntil: Date.now() + SERVICE_FEE_DURATION_MS,
            lastPaid: Date.now(),
            lastCollectTime: Date.now(),
            category: 'paid',
            minerType: 'oracle',
            nftTokenId: tokenId,
            walletAddress: wallet.address
          });
        } catch (mintErr) {
          console.warn('Failed to mint NFT for Oracle Miner', mintErr);
          // Still add the miner locally even if mint fails on testnet/devnet due to some reason, 
          // to ensure user gets what they paid for in the UI.
          const baseName = purchaseMinerName.trim() || 'Oracle Node';
          const name = quantity > 1 ? `${baseName} #${miners.length + i + 1}` : (purchaseMinerName.trim() || `Oracle Node #${miners.length + 1}`);
          newMiners.push({
            id: generateUniqueId('m_'),
            name,
            purchaseDate: Date.now(),
            status: 'active',
            accumulatedXrp: 0,
            accumulatedAir: 0,
            accumulatedRlusd: 0,
            multiplier: 1.0,
            boostLevel: 0,
            serviceFeePaidUntil: Date.now() + SERVICE_FEE_DURATION_MS,
            lastPaid: Date.now(),
            lastCollectTime: Date.now(),
            category: 'local',
            minerType: 'oracle',
            nftTokenId: generateUniqueId('nft_local_'),
            walletAddress: wallet.address
          });
        }
      }

      addLog('purchase', `Purchased ${quantity} Oracle Miner(s)`, `${price} XRP`, txHash);
      setMiners([...miners, ...newMiners]);
      setTotalOracleNFTs(prev => prev + quantity);
      setTxModal({ 
        isOpen: true, 
        status: 'success', 
        message: `${quantity} Oracle Miner(s) Purchased & Minted Successfully!`,
        txHash
      });
      refreshBalance(activeWalletIndex);
    } catch (e: any) {
      setTxModal({ isOpen: true, status: 'error', message: e.message || 'Purchase Failed' });
    } finally {
      await client.disconnect();
    }
  };

  const burnMiner = async (minerId: string) => {
    if (activeWalletIndex === null) return;
    
    const miner = miners.find(m => m.id === minerId);
    if (!miner || !miner.nftTokenId) return;

    if (!window.confirm(`Are you sure you want to burn this miner (${miner.name})? This action cannot be undone.`)) {
      return;
    }

    const wallet = wallets[activeWalletIndex];
    setTxModal({ isOpen: true, status: 'processing', message: `Burning Miner NFT...` });

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);

      const burnTx = await client.submitAndWait({
        TransactionType: 'NFTokenBurn',
        Account: userWallet.address,
        NFTokenID: miner.nftTokenId,
      }, { wallet: userWallet });

      if ((burnTx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
        throw new Error('Burn transaction failed');
      }

      // Remove miner from state
      setMiners(prev => prev.filter(m => m.id !== minerId));
      
      if (miner.minerType === 'oracle') {
        setTotalOracleNFTs(prev => Math.max(0, prev - 1));
      } else {
        setTotalPlatformNFTs(prev => Math.max(0, prev - 1));
      }

      addLog('system', `Burned Miner ${miner.name}`, undefined, (burnTx.result as any).hash);
      
      setTxModal({ 
        isOpen: true, 
        status: 'success', 
        message: `Miner Burned Successfully!`,
        txHash: (burnTx.result as any).hash
      });
      refreshBalance(activeWalletIndex);
    } catch (e: any) {
      setTxModal({ isOpen: true, status: 'error', message: e.message || 'Burn Failed' });
    } finally {
      await client.disconnect();
    }
  };

  const payServiceFee = async (minerId: string, confirmed = false) => {
    if (activeWalletIndex === null) return;
    
    const miner = miners.find(m => m.id === minerId);
    if (!miner) return;

    if (!confirmed) {
      setShowServiceFeeConfirm({ isOpen: true, minerId });
      return;
    }

    setShowServiceFeeConfirm({ isOpen: false, minerId: null });
    
    const wallet = wallets[activeWalletIndex];
    const feeAmount = miner.minerType === 'oracle' ? 0.10 : MINER_SERVICE_FEE_XRP;

    const reserve = wallet.reserveXrp || 1;
    if (Number(wallet.balance) - reserve < feeAmount + 0.005) {
      setTxModal({ isOpen: true, status: 'error', message: `Insufficient spendable balance. Need ${feeAmount} XRP (+ reserve and network fee). Your spendable balance is ${(Number(wallet.balance) - reserve).toFixed(2)} XRP`});
      return;
    }

    setTxModal({ isOpen: true, status: 'processing', message: `Paying Service Fee for ${feeAmount} XRP...` });

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);

      const tx = await client.submitAndWait({
        TransactionType: 'Payment',
        Account: userWallet.address,
        Amount: xrpToDrops(feeAmount),
        Destination: FEE_WALLET_ADDRESS,
      }, { wallet: userWallet });

      if ((tx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
        throw new Error(`Transaction failed: ${(tx.result.meta as any).TransactionResult}`);
      }

      const txHash = (tx.result as any).hash;
      
      setMiners(miners.map(m => {
        if (m.id === minerId) {
          const currentPaidUntil = m.serviceFeePaidUntil || m.purchaseDate + SERVICE_FEE_DURATION_MS;
          // If already expired, start from now. If not, add 24 hours to current expiry.
          const newPaidUntil = Math.max(Date.now(), currentPaidUntil) + SERVICE_FEE_DURATION_MS;
          return { ...m, serviceFeePaidUntil: newPaidUntil, lastPaid: Date.now(), status: 'active' };
        }
        return m;
      }));
      
      addLog('system', `Paid 24-hour service fee for ${miner.name}`, `${feeAmount} XRP`, txHash);
      
      setTxModal({ 
        isOpen: true, 
        status: 'success', 
        message: 'Service Fee Paid Successfully! +24 Hours added.',
        txHash
      });
      refreshBalance(activeWalletIndex);
    } catch (e: any) {
      setTxModal({ isOpen: true, status: 'error', message: e.message || 'Payment Failed' });
    } finally {
      await client.disconnect();
    }
  };

  const handlePayAllFeesClick = () => {
    if (!activeWallet) return;
    const expired = miners.filter(m => m.walletAddress === activeWallet.address && !isFeeEliminatedForWallet(activeWallet.address) && !isMinerFeePaid(m));
    
    if (expired.length === 0) {
      setTxModal({ isOpen: true, status: 'success', message: 'All miners are already active.' });
      return;
    }

    let totalFee = 0;
    expired.forEach(m => {
      totalFee += m.minerType === 'oracle' ? 0.10 : MINER_SERVICE_FEE_XRP;
    });

    setShowPayAllFeesConfirm({ isOpen: true, count: expired.length, totalFee, expiredMiners: expired });
  };

  const payAllServiceFees = async () => {
    if (activeWalletIndex === null) return;
    const { count, totalFee, expiredMiners } = showPayAllFeesConfirm;
    
    setShowPayAllFeesConfirm({ isOpen: false, count: 0, totalFee: 0, expiredMiners: [] });

    if (count === 0 || totalFee === 0 || expiredMiners.length === 0) return;

    const wallet = wallets[activeWalletIndex];
    const reserve = wallet.reserveXrp || 1;
    if (Number(wallet.balance) - reserve < totalFee + 0.005) {
      setTxModal({ isOpen: true, status: 'error', message: `Insufficient spendable balance. Need at least ${(totalFee + 0.005).toFixed(2)} XRP (you only have ${(Number(wallet.balance) - reserve).toFixed(2)} XRP available after reserve).`});
      return;
    }

    setTxModal({ isOpen: true, status: 'processing', message: `Paying Service Fees for ${count} miners (${totalFee.toFixed(2)} XRP)...` });

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);

      const tx = await client.submitAndWait({
        TransactionType: 'Payment',
        Account: userWallet.address,
        Amount: xrpToDrops(totalFee.toFixed(6)),
        Destination: FEE_WALLET_ADDRESS,
        Memos: [
          {
            Memo: {
              MemoType: convertStringToHex('BULK_SERVICE_FEE'),
              MemoData: convertStringToHex(`COUNT:${count}`)
            }
          }
        ]
      }, { wallet: userWallet });

      if ((tx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
        throw new Error(`Transaction failed: ${(tx.result.meta as any).TransactionResult}`);
      }

      const txHash = (tx.result as any).hash;
      const expiredIds = new Set(expiredMiners.map(m => m.id));
      
      setMiners(miners.map(m => {
        if (expiredIds.has(m.id)) {
          const currentPaidUntil = m.serviceFeePaidUntil || m.purchaseDate + SERVICE_FEE_DURATION_MS;
          const newPaidUntil = Math.max(Date.now(), currentPaidUntil) + SERVICE_FEE_DURATION_MS;
          return { ...m, serviceFeePaidUntil: newPaidUntil, lastPaid: Date.now(), status: 'active' };
        }
        return m;
      }));
      
      addLog('system', `Paid 24-hour service fee for ${count} miners`, `${totalFee.toFixed(2)} XRP`, txHash);
      
      setTxModal({ 
        isOpen: true, 
        status: 'success', 
        message: `Service Fees Paid successfully for ${count} miners!`,
        txHash
      });
      refreshBalance(activeWalletIndex);
    } catch (e: any) {
      setTxModal({ isOpen: true, status: 'error', message: e.message || 'Bulk Payment Failed' });
    } finally {
      await client.disconnect();
    }
  };

  const purchaseGlobalTurbo = async () => {
    if (activeWalletIndex === null) return;
    
    if (airBoost.active) {
      setError('Global Turbo Mode is already active');
      return;
    }

    const wallet = wallets[activeWalletIndex];
    setTxModal({ isOpen: true, status: 'processing', message: `Activating Global TURBO Mode for ${TURBO_PRICE_XRP} XRP...` });
    setShowTurboModal(false);

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);
      
      const tx = await client.submitAndWait({
        TransactionType: 'Payment',
        Account: userWallet.address,
        Amount: xrpToDrops(TURBO_PRICE_XRP),
        Destination: FEE_WALLET_ADDRESS
      }, { wallet: userWallet });

      if (typeof tx.result.meta === 'object' && tx.result.meta !== null && 'TransactionResult' in tx.result.meta && tx.result.meta.TransactionResult === 'tesSUCCESS') {
        setAirBoost({
          active: true,
          bonusMbps: 100, // Fixed 100 Mbps bonus for global turbo
          expiresAt: Date.now() + 3600000 // 1 hour
        });
        
        addLog('system', `Global TURBO Mode Activated! +100 Mbps for 1 hour`);
        setTxModal({ isOpen: true, status: 'success', message: 'Global TURBO Mode activated successfully!' });
      } else {
        throw new Error(`Transaction failed: ${(tx.result.meta as any).TransactionResult}`);
      }
    } catch (err: any) {
      console.error('Turbo error:', err);
      setError((err instanceof Error ? err.message : (err?.message || String(err))) || 'Failed to activate Global Turbo Mode. Please check your balance and try again.');
      setTxModal({ isOpen: false, status: 'idle', message: '' });
    } finally {
      await client.disconnect();
    }
  };

  const purchaseGlobalNitro = async () => {
    if (activeWalletIndex === null) return;
    
    if (nitroBoost.active) {
      setError('Global Nitro Mode is already active');
      return;
    }

    const wallet = wallets[activeWalletIndex];
    setShowNitroModal(false);
    setTxModal({ isOpen: true, status: 'processing', message: `Activating Global NITRO Mode for ${NITRO_PRICE_XRP} XRP...` });

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);
      
      const tx = await client.submitAndWait({
        TransactionType: 'Payment',
        Account: userWallet.address,
        Amount: xrpToDrops(NITRO_PRICE_XRP),
        Destination: FEE_WALLET_ADDRESS,
      }, { wallet: userWallet });

      if ((tx.result.meta as any).TransactionResult === 'tesSUCCESS') {
        const txHash = (tx.result as any).hash;
        const randomBonus = Math.floor(Math.random() * 250) + 1; // 1 to 250 Mbps
        setNitroBoost({
          active: true,
          bonusMbps: randomBonus,
          expiresAt: Date.now() + GLOBAL_NITRO_DURATION_MS
        });
        addLog('boost', `Activated Global NITRO mode (+${randomBonus} Mbps)`, `${NITRO_PRICE_XRP} XRP`, txHash);
        setTxModal({ 
          isOpen: true, 
          status: 'success', 
          message: `Global NITRO Mode Activated! +${randomBonus} Mbps for 1 hour`,
          txHash 
        });
        refreshBalance(activeWalletIndex);
      } else {
        throw new Error(`Global NITRO purchase failed: ${(tx.result.meta as any).TransactionResult}`);
      }
    } catch (err: any) {
      console.error('Nitro error:', err);
      setError((err instanceof Error ? err.message : (err?.message || String(err))) || 'Failed to activate Global Nitro Mode. Please check your balance and try again.');
      setTxModal({ isOpen: false, status: 'idle', message: '' });
    } finally {
      await client.disconnect();
    }
  };

  const mintBoostNFT = async (client: Client, userWallet: Wallet, miner: MinerData, boostType: string, boostDetails: string) => {
    try {
      const shortCode = `BOOST:${boostType}|MINER:${miner.id.substring(0,8)}|DTLS:${boostDetails}`.substring(0, 100);
      const uriHex = convertStringToHex(shortCode);

      const tx = await client.submitAndWait({
        TransactionType: 'NFTokenMint',
        Account: userWallet.address,
        URI: uriHex,
        Flags: 8, // tfTransferable
        TransferFee: 0,
        NFTokenTaxon: 1337
      }, { wallet: userWallet });

      if ((tx.result.meta as any).TransactionResult === 'tesSUCCESS') {
         return (tx.result as any).hash;
      }
    } catch (e) {
      console.warn("Could not mint boost NFT", e);
    }
    return null;
  };

  const nitroMiner = async (minerId: string, confirmed = false) => {
    if (activeWalletIndex === null) return;
    
    const miner = miners.find(m => m.id === minerId);
    if (!miner) return;
    
    if (miner.nitroUntil && miner.nitroUntil > Date.now()) {
      setError('Miner is already in Nitro mode');
      return;
    }

    if (!confirmed) {
      setShowNitroConfirm({ isOpen: true, minerId });
      return;
    }

    setShowNitroConfirm({ isOpen: false, minerId: null });
    
    const wallet = wallets[activeWalletIndex];
    setTxModal({ isOpen: true, status: 'processing', message: `Activating NITRO Mode for ${NITRO_PRICE_XRP} XRP...` });

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);
      
      // Nitro cost
      const tx = await client.submitAndWait({
        TransactionType: 'Payment',
        Account: userWallet.address,
        Amount: xrpToDrops(NITRO_PRICE_XRP),
        Destination: FEE_WALLET_ADDRESS,
      }, { wallet: userWallet });

      if ((tx.result.meta as any).TransactionResult === 'tesSUCCESS') {
        const txHash = (tx.result as any).hash;
        const randomBonus = Math.floor(Math.random() * 250) + 1; // 1 to 250 Mbps
        
        // Mint NFT for authenticity
        await mintBoostNFT(client, userWallet, miner, 'NITRO', `+${randomBonus} Mbps for 24h`);

        setMiners(prev => prev.map(m => m.id === minerId ? { ...m, nitroUntil: Date.now() + NITRO_DURATION_MS, nitroBonusMbps: randomBonus } : m));
        addLog('boost', `Activated NITRO mode for Miner #${miners.findIndex(m => m.id === minerId) + 1} (+${randomBonus} Mbps)`, `${NITRO_PRICE_XRP} XRP`, txHash);
        setTxModal({ 
          isOpen: true, 
          status: 'success', 
          message: `NITRO Mode Activated! +${randomBonus} Mbps for 24 hours`,
          txHash 
        });
        refreshBalance(activeWalletIndex);
      } else {
        throw new Error(`NITRO purchase failed: ${(tx.result.meta as any).TransactionResult}`);
      }
    } catch (err: any) {
      console.error(err);
      setError((err instanceof Error ? err.message : (err?.message || String(err))) || 'Failed to activate Nitro Mode. Please check your balance and try again.');
      setTxModal({ isOpen: false, status: 'idle', message: '' });
    } finally {
      await client.disconnect();
    }
  };

  const turboMiner = async (minerId: string, confirmed = false) => {
    if (activeWalletIndex === null) return;
    
    const miner = miners.find(m => m.id === minerId);
    if (!miner) return;
    
    if (miner.turboUntil && miner.turboUntil > Date.now()) {
      setError('Miner is already in Turbo mode');
      return;
    }

    if (!confirmed) {
      setShowTurboConfirm({ isOpen: true, minerId });
      return;
    }

    setShowTurboConfirm({ isOpen: false, minerId: null });
    
    const wallet = wallets[activeWalletIndex];
    setTxModal({ isOpen: true, status: 'processing', message: `Activating TURBO Mode for ${TURBO_PRICE_XRP} XRP...` });

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);
      
      // Turbo cost
      const tx = await client.submitAndWait({
        TransactionType: 'Payment',
        Account: userWallet.address,
        Amount: xrpToDrops(TURBO_PRICE_XRP),
        Destination: FEE_WALLET_ADDRESS,
      }, { wallet: userWallet });

      if ((tx.result.meta as any).TransactionResult === 'tesSUCCESS') {
        const txHash = (tx.result as any).hash;
        const miner = miners.find(m => m.id === minerId);
        const bonus = miner?.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS;
        
        // Mint NFT for authenticity
        if (miner) {
          await mintBoostNFT(client, userWallet, miner, 'TURBO', `+${bonus} Mbps for 24h`);
        }

        setMiners(prev => prev.map(m => m.id === minerId ? { ...m, turboUntil: Date.now() + TURBO_DURATION_MS } : m));
        addLog('boost', `Activated TURBO mode for Miner #${miners.findIndex(m => m.id === minerId) + 1}`, `${TURBO_PRICE_XRP} XRP`, txHash);
        setTxModal({ 
          isOpen: true, 
          status: 'success', 
          message: `TURBO Mode Activated! +${bonus} Mbps for 24 hours`,
          txHash 
        });
        refreshBalance(activeWalletIndex);
      } else {
        throw new Error(`TURBO purchase failed: ${(tx.result.meta as any).TransactionResult}`);
      }
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: (err instanceof Error ? err.message : (err?.message || String(err))) || 'Failed to activate TURBO mode' });
    } finally {
      await client.disconnect();
    }
  };

  const boostMiner = async (minerId: string, token: 'XRP' | 'RLUSD' | 'AIR') => {
    if (activeWalletIndex === null) return;
    
    const quantity = Number(boostQuantity) || 1;
    if (quantity < 1 || quantity > 10) {
       setError('Invalid boost quantity');
       return;
    }

    const miner = miners.find(m => m.id === minerId);
    if (!miner) return;
    
    if (miner.boostLevel + quantity > 10) {
      setError(`Miner can only accept ${10 - miner.boostLevel} more boost(s). Maximum capacity is 10.`);
      return;
    }
    
    const wallet = wallets[activeWalletIndex];
    const price = (token === 'XRP' ? BOOST_PRICE_XRP : token === 'RLUSD' ? BOOST_PRICE_RLUSD : BOOST_PRICE_AIR) * quantity;
    const reserve = wallet.reserveXrp || 1;
    if (token === 'XRP' && Number(wallet.balance) - reserve < price + 0.005) {
      setError(`Insufficient XRP balance. You need ${price} XRP (+ reserve and network fee). Your spendable balance is ${(Number(wallet.balance) - reserve).toFixed(2)} XRP`);
      return;
    }
    if (token === 'AIR' && (wallet.airBalance || 0) < price) {
      setError(`Insufficient AIR balance. You need ${price} AIR (have ${wallet.airBalance || 0}).`);
      return;
    }
    if (token === 'RLUSD' && (wallet.rlusdBalance || 0) < price) {
      setError(`Insufficient RLUSD balance. You need ${price} RLUSD (have ${wallet.rlusdBalance || 0}).`);
      return;
    }
    
    setTxModal({ isOpen: true, status: 'processing', message: `Applying ${quantity}x ${token} Booster...` });
    setShowBoostModal({ isOpen: false, minerId: null });

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);
      
      let amountObj: any;
      if (token === 'XRP') {
        amountObj = xrpToDrops(price);
      } else if (token === 'RLUSD') {
        amountObj = {
          currency: RLUSD_CURRENCY,
          issuer: RLUSD_ISSUER,
          value: price.toString()
        };
      } else {
        amountObj = {
          currency: AIR_CURRENCY,
          issuer: AIR_ISSUER,
          value: price.toString()
        };
      }

      // Booster cost
      const tx = await client.submitAndWait({
        TransactionType: 'Payment',
        Account: userWallet.address,
        Amount: amountObj,
        Destination: FEE_WALLET_ADDRESS,
      }, { wallet: userWallet });

      if ((tx.result.meta as any).TransactionResult === 'tesSUCCESS') {
        const txHash = (tx.result as any).hash;
        
        // Mint NFT for authenticity for each boost
        if (miner) {
          for (let i = 0; i < quantity; i++) {
            await mintBoostNFT(client, userWallet, miner, 'PERMANENT BOOST', `+1 Mbps Permanent`);
          }
        }

        setMiners(prev => prev.map(m => m.id === minerId ? { ...m, boostLevel: m.boostLevel + quantity } : m));
        addLog('boost', `Applied ${quantity}x booster to Miner #${miners.findIndex(m => m.id === minerId) + 1}`, `${price} ${token}`, txHash);
        setTxModal({ 
          isOpen: true, 
          status: 'success', 
          message: `${quantity}x Booster Applied! +${quantity} Mbps`,
          txHash 
        });
        refreshBalance(activeWalletIndex);
      } else {
        throw new Error(`Booster purchase failed: ${(tx.result.meta as any).TransactionResult}`);
      }
    } catch (e: any) {
      console.error('Booster transaction error:', e);
      setTxModal({ isOpen: true, status: 'error', message: e.message || 'Booster Failed' });
    } finally {
      await client.disconnect();
    }
  };

  const processStakingAndNodeRewards = async (walletIndex: number) => {
    const wallet = wallets[walletIndex];
    if (!wallet) return;

    const stakingAir = wallet.accumulatedStakingAir || 0;
    const nodeAir = wallet.accumulatedNodeAir || 0;
    const totalAir = stakingAir + nodeAir;

    if (totalAir < 0.00001) return;

    const feeAir = Math.max(0.000001, totalAir * getCollectionFeeRate(wallets[walletIndex]?.address));
    const rewardAir = totalAir; // We send the full reward, but user pays fee first

    setTxModal({ isOpen: true, status: 'processing', message: 'Processing Staking & Node Rewards...' });

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);
      const feeWallet = feeSigner();

      const connectedNode = masterNodesRef.current.find(n => n.id === connectedNodeId) || globalMasterNodesRef.current.find(n => n.id === connectedNodeId);
      const nodeAirWallet = (connectedNode && connectedNode.seed) ? Wallet.fromSeed(connectedNode.seed) : feeWallet;

      // Node Wallet sends NET AIR rewards to User
      const netRewardAir = Math.max(0, rewardAir - feeAir);
      
      let rewardTxAir;
      if (netRewardAir > 0) {
        // Find existing connection to properly tag the reward
        const connection = wallet.connectedNodes?.find(c => c.nodeId === connectedNodeId);
        
        rewardTxAir = await client.submitAndWait({
          TransactionType: 'Payment',
          Account: nodeAirWallet.address,
          Amount: {
            currency: AIR_CURRENCY,
            issuer: AIR_ISSUER,
            value: netRewardAir.toFixed(6)
          },
          Destination: userWallet.address,
          Memos: connection ? [
            {
              Memo: {
                MemoType: convertStringToHex('NFT_VERIFIED_REWARD'),
                MemoData: convertStringToHex(`NFT_ID:${connection.nftTokenId}|AMT:${netRewardAir.toFixed(6)}|TS:${Date.now()}`)
              }
            }
          ] : undefined
        }, { wallet: nodeAirWallet });

        if ((rewardTxAir.result.meta as any).TransactionResult !== 'tesSUCCESS') {
          throw new Error('AIR Reward distribution failed');
        }
      }

      // If node is separate from fee wallet, node pays the fee to fee wallet
      if (feeAir >= 0.000001 && nodeAirWallet.address !== FEE_WALLET_ADDRESS) {
        const feeTx = await client.submitAndWait({
          TransactionType: 'Payment',
          Account: nodeAirWallet.address,
          Amount: {
            currency: AIR_CURRENCY,
            issuer: AIR_ISSUER,
            value: feeAir.toFixed(6)
          },
          Destination: FEE_WALLET_ADDRESS,
        }, { wallet: nodeAirWallet });
        if ((feeTx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
           console.warn('AIR Fee forwarding failed');
        }
      }

      // Success
      setWallets(prevWallets => prevWallets.map((w, i) => {
        if (i === walletIndex) {
          const nodes = w.connectedNodes || [];
          const updatedNodes = nodes.map(c => ({
              ...c,
              collectedRewards: (c.collectedRewards || 0) + (c.pendingRewards || 0),
              pendingRewards: 0
          }));
          return {
            ...w,
            accumulatedStakingAir: 0,
            accumulatedNodeAir: 0,
            connectedNodes: updatedNodes,
            totalCollectedAir: (w.totalCollectedAir || 0) + rewardAir
          };
        }
        return w;
      }));

      addLog('collect', `Collected Passive Rewards`, `+${rewardAir.toFixed(6)} AIR`, rewardTxAir ? (rewardTxAir.result as any).hash : undefined);
      setTxModal({ isOpen: true, status: 'success', message: `Successfully collected ${rewardAir.toFixed(6)} AIR from staking and pooling!` });
      await refreshBalance(walletIndex);
    } catch (e: any) {
      console.error('Passive collection error:', e);
      setTxModal({ isOpen: true, status: 'error', message: e.message || 'Passive Collection Failed' });
    } finally {
      await client.disconnect();
    }
  };

  const prepareCollectAllData = (filterType?: 'air-node' | 'platform' | 'oracle' | 'all') => {
    if (activeWalletIndex === null) return null;
    
    const COOLDOWN_MS = 5 * 60 * 1000;
    
    // Filter to current wallet and type first
    const relevantMiners = miners.filter(m => {
      if (m.walletAddress !== activeWallet?.address) return false;
      if (filterType && filterType !== 'all') {
        if (filterType === 'air-node' && m.minerType !== 'air-node') return false;
        if (filterType === 'oracle' && m.minerType !== 'oracle') return false;
        if (filterType === 'platform' && m.minerType !== 'platform' && m.minerType !== undefined) return false;
      }
      return true;
    });

    const eligibleMiners = relevantMiners.filter(m => {
      const hasBalance = m.accumulatedXrp > 0.00001 || (m.accumulatedAir || 0) > 0.00001 || (m.accumulatedRlusd || 0) > 0.00001;
      const isCooldown = m.lastCollectTime && Date.now() - m.lastCollectTime < COOLDOWN_MS;
      return hasBalance && !isCooldown;
    });

    const skippedByCooldown = relevantMiners.filter(m => m.lastCollectTime && Date.now() - m.lastCollectTime < COOLDOWN_MS).length;

    if (eligibleMiners.length === 0) {
      return null;
    }

    let totalXrp = 0;
    let totalAir = 0;
    let totalRlusd = 0;
    let feeXrp = 0;
    let feeAir = 0;
    let feeRlusd = 0;

    const minersToCollect = eligibleMiners.map(m => {
      const mXrp = m.accumulatedXrp;
      const mAir = hasTrustline ? (m.accumulatedAir || 0) : 0;
      const mRlusd = hasRlusdTrustline ? (m.accumulatedRlusd || 0) : 0;
      
      const mFeeXrp = mXrp > 0 ? Math.max(0.000001, mXrp * getCollectionFeeRate(activeWallet?.address)) : 0;
      const mFeeAir = mAir > 0 ? mAir * getCollectionFeeRate(activeWallet?.address) : 0;
      const mFeeRlusd = mRlusd > 0 ? mRlusd * getCollectionFeeRate(activeWallet?.address) : 0;

      totalXrp += mXrp;
      totalAir += mAir;
      totalRlusd += mRlusd;
      
      feeXrp += mFeeXrp;
      feeAir += mFeeAir;
      feeRlusd += mFeeRlusd;

      return {
        id: m.id,
        uniqueId: m.nftTokenId || m.id,
        name: m.name,
        xrp: mXrp,
        air: mAir,
        rlusd: mRlusd,
        feeXrp: mFeeXrp,
        feeAir: mFeeAir,
        feeRlusd: mFeeRlusd
      };
    });

    return {
      minersToCollect,
      skippedByCooldown,
      report: { totalXrp, totalAir, totalRlusd, feeXrp, feeAir, feeRlusd }
    };
  };

  const openCollectAllModal = (filterType?: 'air-node' | 'platform' | 'oracle' | 'all') => {
    const data = prepareCollectAllData(filterType);
    if (!data) {
      setError('No miners are eligible for collection right now. Check cooldowns (5m) or minimum balances.');
      return;
    }

    setCollectAllState({
      isOpen: true,
      status: 'idle',
      minersToCollect: data.minersToCollect,
      currentIndex: 0,
      report: data.report,
      skippedCooldown: data.skippedByCooldown
    });
  };

  // Auto Pay Service Fees Effect
  const [isAutoPaying, setIsAutoPaying] = useState(false);
  useEffect(() => {
    if (activeWalletIndex === null || isAutoPaying) return;
    const wallet = wallets[activeWalletIndex];
    if (!wallet.autoPayFees) return;

    const checkAndPayFees = async () => {
      const isEliminated = isFeeEliminatedForWallet(wallet.address);
      const expiredMiners = miners.filter(m => {
        if (m.walletAddress !== wallet.address || isEliminated) return false;
        return !isMinerFeePaid(m, miners);
      });

      if (expiredMiners.length === 0) return;

      setIsAutoPaying(true);
      const client = new ChainClient(nodeUrl());
      try {
        await client.connect();
        const userWallet = Wallet.fromSeed(wallet.seed);

        for (const miner of expiredMiners) {
          const feeAmount = miner.minerType === 'oracle' ? 0.10 : MINER_SERVICE_FEE_XRP;
          
          // Check if wallet has enough balance
          const walletBalance = Number(wallet.balance) || 0;
          const reserve = wallet.reserveXrp || 1;
          if (walletBalance - reserve < feeAmount + 0.005) { // Leave some reserve for tx fees
            console.warn(`Not enough spendable XRP to auto-pay fee for miner ${miner.id}`);
            continue;
          }

          try {
            const tx = await client.submitAndWait({
              TransactionType: 'Payment',
              Account: userWallet.address,
              Amount: xrpToDrops(feeAmount),
              Destination: FEE_WALLET_ADDRESS,
            }, { wallet: userWallet });

            if ((tx.result.meta as any).TransactionResult === 'tesSUCCESS') {
              const txHash = (tx.result as any).hash;
              setMiners(prev => prev.map(m => {
                if (m.id === miner.id) {
                  const currentPaidUntil = m.serviceFeePaidUntil || m.purchaseDate + SERVICE_FEE_DURATION_MS;
                  const newPaidUntil = Math.max(Date.now(), currentPaidUntil) + SERVICE_FEE_DURATION_MS;
                  return { ...m, serviceFeePaidUntil: newPaidUntil, lastPaid: Date.now(), status: 'active' };
                }
                return m;
              }));
              addLog('system', `Auto-paid service fee for ${miner.name} (${feeAmount} XRP)`, undefined, txHash);
            }
          } catch (err) {
            console.error(`Auto-pay failed for miner ${miner.id}:`, err);
          }
        }
      } catch (err) {
        console.error('Auto-pay connection failed:', err);
      } finally {
        await client.disconnect();
        setIsAutoPaying(false);
      }
    };

    const interval = setInterval(checkAndPayFees, 60000); // Check every minute
    checkAndPayFees(); // Check immediately

    return () => clearInterval(interval);
  }, [activeWalletIndex, wallets, miners, isAutoPaying]);

  // Auto Collect Effect
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!autoCollectConfig.enabled) return;
    const tickInterval = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(tickInterval);
  }, [autoCollectConfig.enabled]);

  useEffect(() => {
    if (!autoCollectConfig.enabled || !autoCollectConfig.nextCollectTime) return;

    const checkAutoCollect = () => {
      if (Date.now() >= autoCollectConfig.nextCollectTime!) {
        // Time to collect
        const data = prepareCollectAllData();
        const currentWallet = activeWalletIndex !== null ? wallets[activeWalletIndex] : null;
        const hasPassiveRewards = currentWallet && ((currentWallet.accumulatedStakingAir || 0) + (currentWallet.accumulatedNodeAir || 0)) >= 0.00001;

        if ((data && data.minersToCollect.length > 0) || hasPassiveRewards) {
          setCollectAllState({
            isOpen: true, // Show modal for auto-collect
            status: 'processing',
            minersToCollect: data?.minersToCollect || [],
            currentIndex: 0,
            report: data?.report || { air: 0, xrp: 0, rlusd: 0, count: 0, skipped: 0 }
          });
          startCollectAll(data?.minersToCollect || [], 0);
        }
        
        // Set next collect time
        setAutoCollectConfig(prev => ({
          ...prev,
          nextCollectTime: Date.now() + prev.intervalMs
        }));
      }
    };

    const interval = setInterval(checkAutoCollect, 10000); // Check every 10 seconds
    checkAutoCollect(); // Check immediately on mount/update

    return () => clearInterval(interval);
  }, [autoCollectConfig, miners, activeWalletIndex]);

  const startCollectAll = async (minersToProcess = collectAllState.minersToCollect, startIndex = collectAllState.currentIndex) => {
    if (activeWalletIndex === null) return;
    setCollectAllState(prev => ({ ...prev, status: 'processing', error: undefined }));

    if (IS_LUMA) {
      const ok = await collectOnLuma(minersToProcess.map(m => ({ id: m.id, xrp: m.xrp, rlusd: m.rlusd })));
      setCollectAllState(prev => ({ ...prev, isOpen: !ok ? prev.isOpen : false, status: ok ? 'completed' : 'error', error: ok ? undefined : 'Collection did not complete. See the message for details.' }));
      return;
    }

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallets[activeWalletIndex].seed);
      const feeWallet = IS_LUMA ? null! : feeSigner();
      
      // Node Routing Logic
      const connectedNode = masterNodesRef.current.find(n => n.id === connectedNodeId) || globalMasterNodesRef.current.find(n => n.id === connectedNodeId);
      const feeDest = FEE_WALLET_ADDRESS;
      // Dedicated wallet for AIR payouts if we have node control
      const nodeAirWallet = (connectedNode && connectedNode.seed) ? Wallet.fromSeed(connectedNode.seed) : feeWallet;

      // Pre-flight check: fetch latest collection times from ledger
      const lastCollectTimes = await getLastCollectionTimes(client, userWallet.address);

      for (let i = startIndex; i < minersToProcess.length; i++) {
        const m = minersToProcess[i];
        setCollectAllState(prev => ({ ...prev, currentIndex: i }));
        
        try {
          // Check if this miner was collected recently on another device
          const ledgerLastCollect = lastCollectTimes.get(m.uniqueId);
          const localMiner = miners.find(miner => miner.id === m.id);
          
          if (ledgerLastCollect && localMiner) {
            if (ledgerLastCollect > (localMiner.lastCollectTime || 0) + 120000) {
              console.warn(`Skipping ${m.name} as it was collected recently on another device.`);
              
              // Reset local balances
              setMiners(prev => prev.map(miner => (miner.id === localMiner.id) ? {
                ...miner,
                accumulatedXrp: 0,
                accumulatedAir: 0,
                accumulatedRlusd: 0,
                lastCollectTime: ledgerLastCollect
              } : miner));
              
              continue; // Skip this miner
            }
          }

          // Step 1: User pays fees
          let txHash = '';
          const feeMemos = [
            {
              Memo: {
                MemoType: convertStringToHex('minerId').toUpperCase(),
                MemoData: convertStringToHex(m.uniqueId).toUpperCase()
              }
            }
          ];

          if (m.feeXrp >= 0.000001) {
            setCollectAllState(prev => ({ ...prev, status: 'processing', error: undefined }));
            const xrpFeeTx = await client.submitAndWait({
                TransactionType: 'Payment',
                Account: userWallet.address,
                Destination: feeDest,
                Amount: xrpToDrops(m.feeXrp.toFixed(6)),
                Memos: feeMemos
            }, { wallet: userWallet });
            if ((xrpFeeTx.result.meta as any).TransactionResult !== 'tesSUCCESS') throw new Error(`Xrp Fee payment failed for ${m.name}`);
          }
          if (m.feeAir >= 0.000001) {
            const airFeeTx = await client.submitAndWait({
                TransactionType: 'Payment',
                Account: userWallet.address,
                Destination: feeDest,
                Amount: { currency: AIR_CURRENCY, issuer: AIR_ISSUER, value: m.feeAir.toFixed(6) },
                Memos: feeMemos
            }, { wallet: userWallet });
            if ((airFeeTx.result.meta as any).TransactionResult !== 'tesSUCCESS') throw new Error(`Air Fee payment failed for ${m.name}`);
          }
          if (m.feeRlusd >= 0.000001) {
            const rlusdFeeTx = await client.submitAndWait({
                TransactionType: 'Payment',
                Account: userWallet.address,
                Destination: feeDest,
                Amount: { currency: RLUSD_CURRENCY, issuer: RLUSD_ISSUER, value: m.feeRlusd.toFixed(6) },
                Memos: feeMemos
            }, { wallet: userWallet });
            if ((rlusdFeeTx.result.meta as any).TransactionResult !== 'tesSUCCESS') throw new Error(`Rlusd Fee payment failed for ${m.name}`);
          }

          // Step 2: Full Rewards to User
          if (m.xrp >= 0.000001) {
            const rewardTx = await client.submitAndWait({
              TransactionType: 'Payment',
              Account: feeWallet.address,
              Amount: xrpToDrops(m.xrp.toFixed(6)),
              Destination: userWallet.address,
              Memos: feeMemos
            }, { wallet: feeWallet });
            if ((rewardTx.result.meta as any).TransactionResult !== 'tesSUCCESS') throw new Error(`XRP Reward failed for ${m.name}`);
            txHash = (rewardTx.result as any).hash;
          }

          if (m.air >= 0.000001) {
            try {
              const airRewardTx = await client.submitAndWait({
                TransactionType: 'Payment',
                Account: nodeAirWallet.address,
                Amount: { currency: AIR_CURRENCY, issuer: AIR_ISSUER, value: m.air.toFixed(6) },
                Destination: userWallet.address,
                Memos: feeMemos
              }, { wallet: nodeAirWallet });
              if ((airRewardTx.result.meta as any).TransactionResult === 'tesSUCCESS') {
                txHash = (airRewardTx.result as any).hash || txHash;
              }
            } catch (e) { console.warn('AIR Reward error', e); }
          }

          let rlusdRewardSuccessful = false;
          if (m.rlusd >= 0.000001) {
            try {
              const rlusdRewardTx = await client.submitAndWait({
                TransactionType: 'Payment',
                Account: feeWallet.address,
                Amount: { currency: RLUSD_CURRENCY, issuer: RLUSD_ISSUER, value: m.rlusd.toFixed(6) },
                Destination: userWallet.address,
                Memos: feeMemos
              }, { wallet: feeWallet });
              if ((rlusdRewardTx.result.meta as any).TransactionResult === 'tesSUCCESS') {
                txHash = (rlusdRewardTx.result as any).hash || txHash;
                rlusdRewardSuccessful = true;
              } else {
                console.warn('RLUSD Reward error, tesResult:', (rlusdRewardTx.result.meta as any).TransactionResult);
              }
            } catch (e) { console.warn('RLUSD Reward error', e); }
          }

          // Update state for this miner
          setMiners(prev => prev.map(miner => miner.id === m.id ? { 
            ...miner, 
            accumulatedXrp: 0, 
            accumulatedAir: 0, 
            accumulatedRlusd: rlusdRewardSuccessful ? 0 : (miner.accumulatedRlusd || 0),
            lastCollectTime: Date.now() 
          } : miner));
          
          setWallets(prev => prev.map((w, idx) => idx === activeWalletIndex ? {
            ...w,
            totalCollectedXrp: (w.totalCollectedXrp || 0) + m.xrp,
            totalCollectedAir: (w.totalCollectedAir || 0) + m.air,
            totalCollectedRlusd: (w.totalCollectedRlusd || 0) + (rlusdRewardSuccessful ? m.rlusd : 0),
          } : w));

          addLog('collect', `Collected rewards from ${m.name}`, `${m.xrp.toFixed(4)} XRP / ${m.air.toFixed(4)} AIR / ${m.rlusd.toFixed(4)} RLUSD`, txHash);

          // Broadcast to other tabs
          try {
            const channel = new BroadcastChannel(storageKey('airminer_sync'));
            channel.postMessage({ type: 'MINER_COLLECTED', minerId: m.id, txTimeMs: Date.now() });
            channel.close();
          } catch (e) {}

        } catch (minerErr: any) {
          console.error(`Collection failed for ${m.name}:`, minerErr);
          addLog('system', `Failed collection from ${m.name}`, minerErr.message || 'Transaction Error');
          // We continue the loop so other miners still get processed
        }

        // Wait 10 seconds before next miner, unless it's the last one
        if (i < minersToProcess.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 10000));
        }
      }

      // Check and collect passive rewards at the end of standard collection
      const currentWallet = wallets[activeWalletIndex];
      if (currentWallet && ((currentWallet.accumulatedStakingAir || 0) + (currentWallet.accumulatedNodeAir || 0)) >= 0.00001) {
        // We do a brief wait, then trigger the passive reward claim which has its own modal and disconnects cleanly
        await new Promise(resolve => setTimeout(resolve, 5000));
        await processStakingAndNodeRewards(activeWalletIndex);
      }

      setCollectAllState(prev => ({ ...prev, status: 'completed' }));
      refreshBalance(activeWalletIndex);

    } catch (e: any) {
      setCollectAllState(prev => ({ ...prev, status: 'error', error: e.message || 'Collection Failed' }));
    } finally {
      await client.disconnect();
    }
  };

  const collectRewards = async (minerId: string, type: 'xrp' | 'air' | 'rlusd' | 'all', confirmed = false) => {
    if (activeWalletIndex === null) return;
    
    const miner = miners.find(m => m.id === minerId);
    if (!miner) return;

    let totalXrp = type === 'xrp' || type === 'all' ? miner.accumulatedXrp : 0;
    let totalAir = type === 'air' || type === 'all' ? (miner.accumulatedAir || 0) : 0;
    let totalRlusd = type === 'rlusd' || type === 'all' ? (miner.accumulatedRlusd || 0) : 0;

    if (type === 'air' && totalAir > 0 && !hasTrustline) {
      setError('You need to set an AIR trustline before collecting AIR rewards.');
      return;
    }
    
    if (type === 'rlusd' && totalRlusd > 0 && !hasRlusdTrustline) {
      setError('You need to set an RLUSD trustline before collecting RLUSD rewards.');
      return;
    }

    if (type === 'all') {
      if (totalAir > 0 && !hasTrustline) totalAir = 0;
      if (totalRlusd > 0 && !hasRlusdTrustline) totalRlusd = 0;
    }

    if (totalXrp <= 0 && totalAir <= 0 && totalRlusd <= 0) return;

    // 5-minute cooldown check
    const COOLDOWN_MS = 5 * 60 * 1000;
    if (miner.lastCollectTime && Date.now() - miner.lastCollectTime < COOLDOWN_MS) {
      const remainingSec = Math.ceil((COOLDOWN_MS - (Date.now() - miner.lastCollectTime)) / 1000);
      const min = Math.floor(remainingSec / 60);
      const sec = remainingSec % 60;
      setError(`Collection cooldown: ${min}m ${sec}s remaining`);
      return;
    }

    const feeXrp = (type === 'xrp' || type === 'all') && totalXrp > 0 ? Math.max(0.000001, totalXrp * getCollectionFeeRate(wallets[activeWalletIndex!]?.address)) : 0; // Minimum 1 drop fee for XRP
    const feeAir = (type === 'air' || type === 'all') && totalAir > 0 ? totalAir * getCollectionFeeRate(wallets[activeWalletIndex!]?.address) : 0;
    const feeRlusd = (type === 'rlusd' || type === 'all') && totalRlusd > 0 ? totalRlusd * getCollectionFeeRate(wallets[activeWalletIndex!]?.address) : 0;

    if (totalXrp < 0.00001 && totalAir < 0.00001 && totalRlusd < 0.00001) {
      setError('Minimum collection amount is 0.00001 XRP, AIR, or RLUSD');
      return;
    }

    if (!confirmed) {
      setShowCollectConfirm({ isOpen: true, minerId, type });
      return;
    }

    setShowCollectConfirm({ isOpen: false, minerId: null, type: 'all' });
    setTxModal({ isOpen: true, status: 'processing', message: 'Verifying collection status...' });

    if (IS_LUMA) {
      await collectOnLuma([{ id: minerId, xrp: totalXrp, rlusd: totalRlusd }]);
      return;
    }

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallets[activeWalletIndex].seed);
      const feeWallet = IS_LUMA ? null! : feeSigner();
      
      // Master Node Routing
      const connectedNode = masterNodesRef.current.find(n => n.id === connectedNodeId) || globalMasterNodesRef.current.find(n => n.id === connectedNodeId);
      const feeDest = FEE_WALLET_ADDRESS;
      const nodeAirWallet = (connectedNode && connectedNode.seed) ? Wallet.fromSeed(connectedNode.seed) : feeWallet;
      
      // Check ledger for recent collections to prevent double-collect across devices
      const uniqueId = miner.nftTokenId || miner.id;
      const lastCollectTimes = await getLastCollectionTimes(client, userWallet.address);
      const ledgerLastCollect = lastCollectTimes.get(uniqueId);
      
      const now = Date.now();
      const COOLDOWN_MS = 5 * 60 * 1000;
      
      if (ledgerLastCollect) {
        // Check cooldown
        if (now - ledgerLastCollect < COOLDOWN_MS) {
          throw new Error('This miner was collected recently. Please wait for the cooldown.');
        }
        
        // Check if the ledger collection is newer than our local lastCollectTime
        // Add a 2-minute buffer to account for ledger time drift and local processing time
        if (miner.lastCollectTime && ledgerLastCollect > miner.lastCollectTime + 120000) {
          // The miner was collected on another device AFTER our local lastCollectTime!
          // This means our local accumulated balance is invalid.
          
          // Reset local balances
          setMiners(prev => prev.map(m => m.id === minerId ? {
            ...m,
            accumulatedXrp: 0,
            accumulatedAir: 0,
            accumulatedRlusd: 0,
            lastCollectTime: ledgerLastCollect
          } : m));
          
          throw new Error('Miner state out of sync. Another device collected rewards recently. Local balances have been reset.');
        }
      }

      let txHash = '';

      // Step 1: User pays fees
      if (feeXrp > 0) {
        setTxModal({ isOpen: true, status: 'processing', message: `Paying ${feeXrp.toFixed(6)} XRP Network Fee...` });
        const xrpFeeTx = await client.submitAndWait({
            TransactionType: 'Payment',
            Account: userWallet.address,
            Destination: feeDest,
            Amount: xrpToDrops(feeXrp.toFixed(6)),
            Memos: [{ Memo: { MemoType: convertStringToHex('COLLECTION_FEE'), MemoData: convertStringToHex(uniqueId) } }]
        }, { wallet: userWallet });
        if ((xrpFeeTx.result.meta as any).TransactionResult !== 'tesSUCCESS') throw new Error(`XRP Fee payment failed. Ensure you have enough XRP.`);
      }

      if (feeAir > 0) {
        setTxModal({ isOpen: true, status: 'processing', message: `Paying ${feeAir.toFixed(4)} AIR Network Fee...` });
        const airFeeTx = await client.submitAndWait({
            TransactionType: 'Payment',
            Account: userWallet.address,
            Destination: feeDest,
            Amount: { currency: AIR_CURRENCY, issuer: AIR_ISSUER, value: feeAir.toFixed(6) },
            Memos: [{ Memo: { MemoType: convertStringToHex('COLLECTION_FEE'), MemoData: convertStringToHex(uniqueId) } }]
        }, { wallet: userWallet });
        if ((airFeeTx.result.meta as any).TransactionResult !== 'tesSUCCESS') throw new Error(`AIR Fee payment failed. Ensure you have enough AIR.`);
      }

      if (feeRlusd > 0) {
        setTxModal({ isOpen: true, status: 'processing', message: `Paying ${feeRlusd.toFixed(4)} RLUSD Network Fee...` });
        const rlusdFeeTx = await client.submitAndWait({
            TransactionType: 'Payment',
            Account: userWallet.address,
            Destination: feeDest,
            Amount: { currency: RLUSD_CURRENCY, issuer: RLUSD_ISSUER, value: feeRlusd.toFixed(6) },
            Memos: [{ Memo: { MemoType: convertStringToHex('COLLECTION_FEE'), MemoData: convertStringToHex(uniqueId) } }]
        }, { wallet: userWallet });
        if ((rlusdFeeTx.result.meta as any).TransactionResult !== 'tesSUCCESS') throw new Error(`RLUSD Fee payment failed. Ensure you have enough RLUSD.`);
      }

      setTxModal({ isOpen: true, status: 'processing', message: 'Fees paid! Sending Rewards...' });

      // Step 2: Full XRP rewards to User
      if (totalXrp > 0) {
        const rewardTx = await client.submitAndWait({
          TransactionType: 'Payment',
          Account: feeWallet.address,
          Amount: xrpToDrops(totalXrp.toFixed(6)),
          Destination: userWallet.address,
          Memos: [
            {
              Memo: {
                MemoType: convertStringToHex('minerId').toUpperCase(),
                MemoData: convertStringToHex(uniqueId).toUpperCase()
              }
            }
          ]
        }, { wallet: feeWallet });

        if ((rewardTx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
          throw new Error('XRP Reward payment failed');
        }
        txHash = (rewardTx.result as any).hash;
      }

      // Step 3: Full AIR rewards to User
      if (totalAir > 0) {
        setTxModal({ isOpen: true, status: 'processing', message: `Sending ${totalAir.toFixed(4)} AIR Rewards...` });
        try {
          const airRewardTx = await client.submitAndWait({
            TransactionType: 'Payment',
            Account: nodeAirWallet.address,
            Amount: {
              currency: AIR_CURRENCY,
              issuer: AIR_ISSUER,
              value: totalAir.toFixed(6)
            },
            Destination: userWallet.address,
            Memos: [
              {
                Memo: {
                  MemoType: convertStringToHex('minerId').toUpperCase(),
                  MemoData: convertStringToHex(uniqueId).toUpperCase()
                }
              }
            ]
          }, { wallet: nodeAirWallet });
          
          if ((airRewardTx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
            console.warn('AIR Reward distribution failed, possibly no trustline');
          } else {
            txHash = (airRewardTx.result as any).hash || txHash;
          }
        } catch (airErr) {
          console.warn('AIR Reward distribution error:', airErr);
        }
      }

      let rlusdRewardSuccessful = false;

      // Step 4: Full RLUSD rewards to User
      if (totalRlusd > 0) {
        setTxModal({ isOpen: true, status: 'processing', message: `Sending ${totalRlusd.toFixed(4)} RLUSD Rewards...` });
        try {
          const rlusdRewardTx = await client.submitAndWait({
            TransactionType: 'Payment',
            Account: feeWallet.address,
            Amount: {
              currency: RLUSD_CURRENCY,
              issuer: RLUSD_ISSUER,
              value: totalRlusd.toFixed(6)
            },
            Destination: userWallet.address,
            Memos: [
              {
                Memo: {
                  MemoType: convertStringToHex('minerId').toUpperCase(),
                  MemoData: convertStringToHex(uniqueId).toUpperCase()
                }
              }
            ]
          }, { wallet: feeWallet });
          
          if ((rlusdRewardTx.result.meta as any).TransactionResult !== 'tesSUCCESS') {
            console.warn('RLUSD Reward distribution failed, possibly no trustline or insufficient AMM liquidity');
          } else {
            txHash = (rlusdRewardTx.result as any).hash || txHash;
            rlusdRewardSuccessful = true;
          }
        } catch (rlusdErr) {
          console.warn('RLUSD Reward distribution error:', rlusdErr);
        }
      }

      setMiners(prev => prev.map(m => m.id === minerId ? { 
        ...m, 
        accumulatedXrp: type === 'xrp' || type === 'all' ? 0 : m.accumulatedXrp, 
        accumulatedAir: type === 'air' || type === 'all' ? 0 : m.accumulatedAir, 
        accumulatedRlusd: (type === 'rlusd' || type === 'all') && rlusdRewardSuccessful ? 0 : (m.accumulatedRlusd || 0),
        lastCollectTime: Date.now() 
      } : m));
      
      setWallets(prev => prev.map((w, i) => i === activeWalletIndex ? {
        ...w,
        totalCollectedXrp: (w.totalCollectedXrp || 0) + (type === 'xrp' || type === 'all' ? totalXrp : 0),
        totalCollectedAir: (w.totalCollectedAir || 0) + (type === 'air' || type === 'all' ? totalAir : 0),
        totalCollectedRlusd: (w.totalCollectedRlusd || 0) + ((type === 'rlusd' || type === 'all') && rlusdRewardSuccessful ? totalRlusd : 0),
      } : w));
      
      let logMsg = '';
      if (type === 'all') logMsg = `${totalXrp.toFixed(4)} XRP / ${totalAir.toFixed(4)} AIR / ${totalRlusd.toFixed(4)} RLUSD`;
      else if (type === 'xrp') logMsg = `${totalXrp.toFixed(4)} XRP`;
      else if (type === 'rlusd') logMsg = `${totalRlusd.toFixed(4)} RLUSD`;
      else logMsg = `${totalAir.toFixed(4)} AIR`;
      
      addLog('collect', `Collected rewards from Miner #${miners.findIndex(m => m.id === minerId) + 1}`, logMsg, txHash);
      setTxModal({ 
        isOpen: true, 
        status: 'success', 
        message: 'Rewards Collected Successfully!',
        txHash 
      });
      
      // Broadcast to other tabs
      try {
        const channel = new BroadcastChannel(storageKey('airminer_sync'));
        channel.postMessage({ type: 'MINER_COLLECTED', minerId: uniqueId, txTimeMs: Date.now() });
        channel.close();
      } catch (e) {}

      refreshBalance(activeWalletIndex);
      checkTrustline();
    } catch (e: any) {
      setTxModal({ isOpen: true, status: 'error', message: e.message || 'Collection Failed' });
    } finally {
      await client.disconnect();
    }
  };

  /** LUMA collects LUMA and USD only; the server verifies and signs each payout. */
  const collectOnLuma = async (items: { id: string; xrp: number; rlusd: number }[]) => {
    if (activeWalletIndex === null) return false;
    const index = activeWalletIndex;
    const address = wallets[index].address;
    setTxModal({ isOpen: true, status: 'processing', message: 'Requesting LUMA payout...' });
    const ids = new Set(items.map(i => i.id));
    const wanted = {
      LUMA: items.reduce((a, i) => a + i.xrp, 0),
      USD: items.reduce((a, i) => a + i.rlusd, 0),
    };
    const net = 1 - getCollectionFeeRate(address);
    const done: string[] = [];
    const failed: string[] = [];
    let hash = '';
    for (const asset of ['LUMA', 'USD'] as const) {
      if (wanted[asset] * net < 0.000001) continue;
      try {
        if (asset === 'USD' && !hasRlusdTrustline) throw new Error('set the USD trustline first');
        const r = await lumaCollect(address, asset, wanted[asset] * net);
        hash = r.hash;
        done.push(`${r.paid.toFixed(6)} ${asset}`);
        setMiners(prev => prev.map(m => ids.has(m.id) ? { ...m, [asset === 'LUMA' ? 'accumulatedXrp' : 'accumulatedRlusd']: 0, lastCollectTime: Date.now() } : m));
        setWallets(prev => prev.map((w, i) => i !== index ? w : asset === 'LUMA'
          ? { ...w, totalCollectedXrp: (w.totalCollectedXrp || 0) + r.paid }
          : { ...w, totalCollectedRlusd: (w.totalCollectedRlusd || 0) + r.paid }));
      } catch (e: any) {
        failed.push(`${asset}: ${e.message}`);
      }
    }
    if (done.length) {
      addLog('collect', 'Collected LUMA rewards', done.join(' / '), hash);
      setTxModal({ isOpen: true, status: 'success', message: `Collected ${done.join(' and ')}${failed.length ? `. Not collected - ${failed.join('; ')}` : ''}`, txHash: hash });
      refreshBalance(index);
    } else {
      setTxModal({ isOpen: true, status: 'error', message: failed.join('; ') || 'Nothing to collect yet.' });
    }
    return done.length > 0 && failed.length === 0;
  };

  const setMinerStatus = (minerId: string, status: MinerData['status']) => {
    const miner = miners.find(m => m.id === minerId);
    if (!miner) return;

    if (status === 'active') {
      if (!isMinerFeePaid(miner)) {
        setError(`Cannot start ${miner.name}. Service fee is unpaid.`);
        return;
      }
    }

    setMiners(prev => prev.map(m => m.id === minerId ? { ...m, status } : m));
    addLog('system', `Miner #${miners.findIndex(m => m.id === minerId) + 1} status set to ${status}`);
  };

  const startAllMiners = () => {
    let unpaidCount = 0;
    setMiners(prev => prev.map(m => {
      if (m.walletAddress === activeWallet?.address) {
        if (isMinerFeePaid(m, prev)) {
          return { ...m, status: 'active' };
        } else {
          unpaidCount++;
          return m;
        }
      }
      return m;
    }));
    setMiningStats(prev => ({ ...prev, isMining: true }));
    if (unpaidCount > 0) {
      setError(`${unpaidCount} miner(s) could not be started because their service fee is unpaid.`);
    } else {
      addLog('system', 'All miners started');
    }
  };

  const pauseAllMiners = () => {
    setMiners(prev => prev.map(m => m.walletAddress === activeWallet?.address ? { ...m, status: 'paused' } : m));
    addLog('system', 'All miners paused');
  };

  const stopAllMiners = () => {
    setMiners(prev => prev.map(m => m.walletAddress === activeWallet?.address ? { ...m, status: 'stopped' } : m));
    setMiningStats(prev => ({ ...prev, isMining: false }));
    addLog('system', 'All miners stopped');
  };

  const handleTweet = (estimates: any[], speed: number, minerCount: number, totalBoost: number, token: 'XRP' | 'AIR' | 'RLUSD' = 'XRP') => {
    const getSymbol = () => {
      if (token === 'XRP') return 'XRP';
      if (token === 'AIR') return 'AIR';
      return 'RLUSD';
    };
    
    const getValue = (e: any) => {
      // Use wallet value for personal stats share
      if (token === 'XRP') return e.walletXrp;
      if (token === 'AIR') return e.walletAir;
      return e.walletRlusd;
    };

    const text = `🚀 #AIRMINER Fleet Stats:\n\n` +
      `⚡ Speed: ${speed.toFixed(1)} Mbps\n` +
      `🏗️ Miners: ${minerCount}\n` +
      `🔥 Total Boost: +${totalBoost} Mbps\n\n` +
      `💰 Earning Estimates:\n\n` +
      estimates.map((e, idx) => {
        const val = getValue(e);
        let formatted = '';
        if (token === 'XRP') {
          formatted = val.toFixed(4);
        } else {
          formatted = val < 1 ? val.toFixed(4) : Math.floor(val).toLocaleString();
        }
        const symbol = idx === estimates.length - 1 ? `#${getSymbol()}` : getSymbol();
        return `• ${e.label.replace('Per ', '')}: ${formatted} ${symbol}`;
      }).join('\n') + 
      `\n\nhttps://AIRMINER.APP #AIRMINER #XRPL #XRP #${token}`;
      
    window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`, '_blank');
  };

    const scanAndAcceptTransfers = async () => {
    if (activeWalletIndex === null) {
      setError('Please select a wallet first');
      return;
    }
    const wallet = wallets[activeWalletIndex];
    setTxModal({ isOpen: true, status: 'processing', message: 'Scanning XRPL for incoming NFT miner transfers...' });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(wallet.seed);
      
      const txResponse = await client.request({
        command: 'account_tx',
        account: userWallet.address,
        limit: 1000
      });
      
      const offersToAccept: { offerId: string, tokenId: string }[] = [];
      
      // Look for NFTokenCreateOffer where Destination is us
      for (const tx of txResponse.result.transactions) {
        const txData = tx.tx as any;
        if (typeof txData !== 'object' || txData.TransactionType !== 'NFTokenCreateOffer') continue;
        if (txData.Destination !== userWallet.address) continue;
        if (typeof tx.meta !== 'object' || (tx.meta as any).TransactionResult !== 'tesSUCCESS') continue;
        
        const tokenId = txData.NFTokenID;
        if (!tokenId) continue;
        
        let offerId = '';
        (tx.meta as any).AffectedNodes?.forEach((node: any) => {
          const createdNode = node.CreatedNode;
          if (createdNode && createdNode.LedgerEntryType === 'NFTokenOffer') {
            offerId = createdNode.LedgerIndex;
          }
        });
        if (!offerId) continue;
        
        try {
          const sellOffers = await client.request({
            command: 'nft_sell_offers',
            nft_id: tokenId
          });
          
          const offerStillExists = sellOffers.result.offers?.find((o: any) => o.nft_offer_index === offerId && o.destination === userWallet.address);
          
          if (offerStillExists && offerStillExists.amount === '0') {
             offersToAccept.push({ offerId, tokenId });
          }
        } catch(e) {
          continue;
        }
      }
      
      if (offersToAccept.length === 0) {
        setTxModal({ isOpen: true, status: 'success', message: 'No pending transfers found.' });
        return;
      }
      
      setTxModal({ isOpen: true, status: 'processing', message: `Found ${offersToAccept.length} pending transfer(s). Accepting...` });
      
      let successCount = 0;
      for (let i = 0; i < offersToAccept.length; i++) {
        const offer = offersToAccept[i];
        setTxModal({ isOpen: true, status: 'processing', message: `Accepting transfer ${i+1}/${offersToAccept.length}...` });
        
        const acceptTx = await client.submitAndWait({
          TransactionType: 'NFTokenAcceptOffer',
          Account: userWallet.address,
          NFTokenSellOffer: offer.offerId
        }, { wallet: userWallet });
        
        if ((acceptTx.result.meta as any).TransactionResult === 'tesSUCCESS') {
          successCount++;
        }
      }
      
      setTxModal({ isOpen: true, status: 'success', message: `Successfully accepted ${successCount} NFT transfer(s)! Miner data will update shortly.` });
      
      await refreshBalance(activeWalletIndex, client);
      
    } catch(e: any) {
      setTxModal({ isOpen: true, status: 'error', message: e.message || 'Scan failed' });
    } finally {
      await client.disconnect();
    }
  };

  const refreshBalance = async (index: number, existingClient?: any) => {
    const wallet = walletsRef.current[index] || wallets[index];
    if (!wallet) return;
    
    setIsConnecting(true);
    const client = existingClient || new ChainClient(nodeUrl());
    let shouldDisconnect = !existingClient;
    
    try {
      if (shouldDisconnect) {
        await client.connect();
      }
      
      let balance = '0';
      let isActivated = false;
      let reserveXrp = 1; // Default base reserve
      let airBalance = '0';
      let rlusdBalance = '0';

      let hasAirTrustline = false;
      let hasRlusdTrustline = false;

      let freeMinerClaimedFinal = false;
      let airdropClaimedFinal = false;

      try {
        const response = await client.request({
          command: 'account_info',
          account: wallet.address,
          ledger_index: 'validated'
        });
        balance = dropsToXrp(response.result.account_data.Balance).toString();
        isActivated = true;

        // Fetch trustlines to calculate reserve and get balances
        const linesResponse = await client.request({
          command: 'account_lines',
          account: wallet.address
        });
        const trustlineCount = linesResponse.result.lines.length;
        reserveXrp = 1 + (0.2 * trustlineCount);

        const airLine = linesResponse.result.lines.find((l: any) => l.currency === AIR_CURRENCY && l.account === AIR_ISSUER);
        if (airLine) {
          airBalance = airLine.balance;
          hasAirTrustline = true;
        } else if (wallet.address === AIR_ISSUER) {
          airBalance = '100000000000';
          hasAirTrustline = true;
        }

        const rlusdLine = linesResponse.result.lines.find((l: any) => l.currency === RLUSD_CURRENCY && l.account === RLUSD_ISSUER);
        if (rlusdLine) {
          rlusdBalance = rlusdLine.balance;
          hasRlusdTrustline = true;
        } else if (wallet.address === RLUSD_ISSUER) {
          rlusdBalance = '334777023.3517137';
          hasRlusdTrustline = true;
        }

        if (index === activeWalletIndexRef.current) {
          setHasTrustline(hasAirTrustline);
          setHasRlusdTrustline(hasRlusdTrustline);
        }

        // Fetch NFTs to find Oracle, Platform, and Air Node Miners
        try {
          let allNfts: any[] = [];
          let currentMarker: unknown = undefined;
          
          do {
            const nftsResponse: any = await client.request({
              command: 'account_nfts',
              account: wallet.address,
              limit: 400,
              marker: currentMarker as string | undefined
            });
            allNfts = allNfts.concat(nftsResponse.result.account_nfts || []);
            currentMarker = nftsResponse.result.marker;
          } while (currentMarker);
          
          const oracleMinerHex = convertStringToHex('AIR MINER ORACLE MINER').toUpperCase();
          const platformMinerHex = convertStringToHex('AIR MINER PLATFORM MINER').toUpperCase();
          const airNodeHex = convertStringToHex('AIR MINER AIR NODE').toUpperCase();
          
          const oracleNFTs = allNfts.filter((nft: any) => nft.URI && nft.URI.toUpperCase() === oracleMinerHex);
          const platformNFTs = allNfts.filter((nft: any) => nft.URI && nft.URI.toUpperCase() === platformMinerHex);
          const airNodeNFTs = allNfts.filter((nft: any) => nft.URI && nft.URI.toUpperCase() === airNodeHex);
          
          // Discover Master Nodes (Taxon 3000)
          const masterNodeNFTs = allNfts.filter((nft: any) => nft.NFTokenTaxon === 3000);
          const masterNodeUpdates = allNfts.filter((nft: any) => nft.NFTokenTaxon === 3004 && nft.URI);
          
          if (masterNodeNFTs.length > 0) {
            const foundMasterNodes: MasterNodeData[] = [];
            for (const nft of masterNodeNFTs) {
              if (nft.URI) {
                try {
                  const metadata = JSON.parse(hexToString(nft.URI));
                  if (metadata.type === 'MASTER_NODE') {
                    let currentRewardYield = metadata.percentage || 25;
                    let depositFee = metadata.depositFee || 0;
                    let withdrawalFee = metadata.withdrawalFee || 0;
                    let latestTimestamp = 0;
                    
                    masterNodeUpdates.forEach((updateNft: any) => {
                      try {
                        const updateMeta = JSON.parse(hexToString(updateNft.URI));
                        if (updateMeta.type === 'NODE_YIELD_UPDATE' && updateMeta.nodeId === nft.NFTokenID && updateMeta.timestamp > latestTimestamp) {
                          latestTimestamp = updateMeta.timestamp;
                          currentRewardYield = updateMeta.newPercentage;
                          if (updateMeta.newDepositFee !== undefined) depositFee = updateMeta.newDepositFee;
                          if (updateMeta.newWithdrawalFee !== undefined) withdrawalFee = updateMeta.newWithdrawalFee;
                          if (updateMeta.newConnectionFee !== undefined) metadata.connectionFee = updateMeta.newConnectionFee;
                        }
                      } catch (e) {}
                    });

                    // Fetch real-time balance for the node
                    let nodeAirBalance = '0';
                    try {
                      const nodeLines = await client.request({
                        command: 'account_lines',
                        account: metadata.address,
                        ledger_index: 'validated'
                      });
                      const airLine = nodeLines.result.lines.find((l: any) => l.currency === AIR_CURRENCY && l.account === AIR_ISSUER);
                      nodeAirBalance = airLine ? airLine.balance : '0';
                    } catch (e) { /* Node might not be active */ }

                    foundMasterNodes.push({
                      id: nft.NFTokenID,
                      name: metadata.name,
                      creatorAddress: wallet.address,
                      nodeAddress: metadata.address,
                      seed: '', // Redacted
                      rewardPercentage: currentRewardYield,
                      connectionFee: metadata.connectionFee || 0,
                      depositFee: depositFee,
                      withdrawalFee: withdrawalFee,
                      status: Number(nodeAirBalance) > 0 ? 'active' : 'inactive',
                      airBalance: nodeAirBalance,
                      totalDistributedAir: 0,
                      ownerAccruedAir: 0,
                      creatorAccruedAir: 0,
                      createdAt: Date.now(),
                      nftTokenId: nft.NFTokenID,
                      totalInjectedLiquidity: nodeAirBalance,
                      totalDeposits: 10000000 + (metadata.initialAir || 0),
                      totalWithdrawals: 0,
                      streamingWallets: []
                    });
                  }
                } catch (e) { /* Invalid JSON */ }
              }
            }

            if (foundMasterNodes.length > 0) {
              setMasterNodes(prev => {
                const newNodesMap = new Map(foundMasterNodes.map(n => [n.id, n]));
                
                // Keep existing nodes that aren't from this wallet, 
                // and update existing nodes from this wallet if we found them (preserving seed)
                const updatedNodes = prev.map(oldNode => {
                   const found = newNodesMap.get(oldNode.id);
                   if (found) {
                      newNodesMap.delete(oldNode.id);
                      return { 
                        ...found, 
                        seed: oldNode.seed || found.seed,
                        totalDistributedAir: oldNode.totalDistributedAir || 0,
                        ownerAccruedAir: oldNode.ownerAccruedAir || 0,
                        creatorAccruedAir: oldNode.creatorAccruedAir || 0,
                        streamingWallets: oldNode.streamingWallets || [],
                        activeTerminals: oldNode.activeTerminals || 0,
                        totalInjectedLiquidity: oldNode.totalInjectedLiquidity || found.totalInjectedLiquidity
                      };
                   }
                   return oldNode;
                });

                // Filter out nodes that the wallet should own but weren't found in scan
                const stillOwnedNodes = updatedNodes.filter(n => {
                   if (n.creatorAddress === wallet.address) {
                      // If we didn't find it in the scan but it's supposed to be owned by this address,
                      // and it wasn't in newNodesMap (handled above), it might have been transferred out.
                      // However, to be safe during intermittent network errors, we only remove if we are sure.
                      // For now, let's keep it if we can't find it to avoid accidental loss of local seed.
                      return true; 
                   }
                   return true;
                });

                return [...stillOwnedNodes, ...Array.from(newNodesMap.values())];
              });
            }
          }

          setMiners(prev => {
            let changed = false;
            
            // Filter out miners that belong to this wallet but are no longer in the NFT list.
            // Also claim any miners without a walletAddress.
            const newMiners = prev.filter(m => {
              const type = m.minerType || 'platform';
              if (type !== 'oracle' && type !== 'platform' && type !== 'air-node') return true;
              
              if (m.walletAddress === wallet.address || !m.walletAddress) {
                if (type === 'oracle') {
                  return oracleNFTs.some((nft: any) => nft.NFTokenID === m.nftTokenId);
                } else if (type === 'platform') {
                  return platformNFTs.some((nft: any) => nft.NFTokenID === m.nftTokenId);
                } else if (type === 'air-node') {
                  return airNodeNFTs.some((nft: any) => nft.NFTokenID === m.nftTokenId);
                }
              }
              return true;
            }).map(m => {
              const type = m.minerType || 'platform';
              // Ensure walletAddress is set to the current wallet if we own the NFT
              if ((type === 'oracle' || type === 'platform' || type === 'air-node') && m.walletAddress !== wallet.address) {
                if (type === 'oracle' && oracleNFTs.some((nft: any) => nft.NFTokenID === m.nftTokenId)) {
                  changed = true;
                  return { ...m, walletAddress: wallet.address, minerType: 'oracle' };
                }
                if (type === 'platform' && platformNFTs.some((nft: any) => nft.NFTokenID === m.nftTokenId)) {
                  changed = true;
                  return { ...m, walletAddress: wallet.address, minerType: 'platform' };
                }
                if (type === 'air-node' && airNodeNFTs.some((nft: any) => nft.NFTokenID === m.nftTokenId)) {
                  changed = true;
                  return { ...m, walletAddress: wallet.address, minerType: 'air-node' };
                }
              }
              return m;
            });
            
            if (newMiners.length !== prev.length) changed = true;
            
            oracleNFTs.forEach((nft: any) => {
              const exists = newMiners.some(m => m.nftTokenId === nft.NFTokenID);
              if (!exists) {
                newMiners.push({
                  id: 'oracle_' + nft.NFTokenID,
                  name: 'Oracle Node',
                  status: 'active',
                  purchaseDate: Date.now(),
                  serviceFeePaidUntil: Date.now() + SERVICE_FEE_DURATION_MS,
                  lastPaid: Date.now(),
                  accumulatedXrp: 0,
                  accumulatedAir: 0,
                  accumulatedRlusd: 0,
                  lastCollectTime: Date.now(),
                  boostLevel: 0,
                  multiplier: 1.0,
                  category: 'paid',
                  minerType: 'oracle',
                  nftTokenId: nft.NFTokenID,
                  walletAddress: wallet.address
                });
                changed = true;
              }
            });

            platformNFTs.forEach((nft: any) => {
              const exists = newMiners.some(m => m.nftTokenId === nft.NFTokenID);
              if (!exists) {
                newMiners.push({
                  id: 'platform_' + nft.NFTokenID,
                  name: 'Platform Miner',
                  status: 'active',
                  purchaseDate: Date.now(),
                  serviceFeePaidUntil: Date.now() + SERVICE_FEE_DURATION_MS,
                  lastPaid: Date.now(),
                  accumulatedXrp: 0,
                  accumulatedAir: 0,
                  accumulatedRlusd: 0,
                  lastCollectTime: Date.now(),
                  boostLevel: 0,
                  multiplier: 1.0,
                  category: 'paid',
                  minerType: 'platform',
                  nftTokenId: nft.NFTokenID,
                  walletAddress: wallet.address
                });
                changed = true;
              }
            });

            airNodeNFTs.forEach((nft: any) => {
              const exists = newMiners.some(m => m.nftTokenId === nft.NFTokenID);
              if (!exists) {
                const airNodeCount = newMiners.filter(m => m.minerType === 'air-node').length;
                newMiners.push({
                  id: 'airnode_' + nft.NFTokenID,
                  name: `Air Node #${airNodeCount + 1}`,
                  status: 'active',
                  purchaseDate: Date.now(),
                  serviceFeePaidUntil: Date.now() + SERVICE_FEE_DURATION_MS,
                  lastPaid: Date.now(),
                  accumulatedXrp: 0,
                  accumulatedAir: 0,
                  accumulatedRlusd: 0,
                  lifetimeAir: 0,
                  lastCollectTime: Date.now(),
                  boostLevel: 0,
                  multiplier: 1.0,
                  category: 'paid',
                  minerType: 'air-node',
                  nftTokenId: nft.NFTokenID,
                  walletAddress: wallet.address
                });
                changed = true;
              }
            });
            
            return changed ? newMiners : prev;
          });
        } catch (nftErr) {
          console.warn('Failed to fetch NFTs:', nftErr);
        }

        // Fetch recent transactions to sync lastCollectTime across devices & claims verification
        let airdropClaimedOnChain = false;
        let totalPlatformMints = 0;
        let totalPlatformPayments = 0;
        
        try {
          const txResponse = await client.request({
            command: 'account_tx',
            account: wallet.address,
            limit: 100
          });
          
          const latestCollects = {};
          
          txResponse.result.transactions.forEach((txData: any) => {
            const tx: any = txData.tx_json || txData.tx || txData;
            if (tx) {
              // Sync rewards collection
              if (tx.TransactionType === 'Payment' && tx.Account === FEE_WALLET_ADDRESS && tx.Destination === wallet.address) {
                if (tx.Memos) {
                  tx.Memos.forEach((memoObj) => {
                    const memo = memoObj.Memo;
                    if (memo && memo.MemoType) {
                      try {
                        const hexToString = (hex) => {
                          let str = '';
                          for (let i = 0; i < hex.length; i += 2) {
                            str += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
                          }
                          return str;
                        };
                        
                        const memoType = hexToString(memo.MemoType);
                        if (memoType === 'minerId' && memo.MemoData) {
                          const minerId = hexToString(memo.MemoData);
                          const txTime = (tx.date + 946684800) * 1000;
                          if (!latestCollects[minerId] || txTime > latestCollects[minerId]) {
                            latestCollects[minerId] = txTime;
                          }
                        }
                      } catch (e) {}
                    }
                  });
                }
              }

              // Verify on-chain duplicate checks
              if (
                tx.TransactionType === 'Payment' &&
                tx.Account === FEE_WALLET_ADDRESS &&
                tx.Destination === wallet.address &&
                tx.Amount &&
                typeof tx.Amount === 'object' &&
                tx.Amount.currency === AIR_CURRENCY &&
                parseFloat(tx.Amount.value) === 10000
              ) {
                airdropClaimedOnChain = true;
              }

              if (tx.TransactionType === 'NFTokenMint' && tx.NFTokenTaxon === 1000) {
                totalPlatformMints++;
              }
              
              if (
                tx.TransactionType === 'Payment' &&
                tx.Destination === FEE_WALLET_ADDRESS &&
                tx.Amount &&
                typeof tx.Amount === 'string'
              ) {
                const amountXRP = parseFloat(tx.Amount as string) / 1000000;
                if (amountXRP >= 15) {
                  totalPlatformPayments += Math.floor(amountXRP / 15);
                }
              }
            }
          });
          
          if (Object.keys(latestCollects).length > 0) {
            setMiners(prev => {
              let changed = false;
              const newMiners = prev.map(m => {
                if (m.walletAddress === wallet.address && latestCollects[m.id] && latestCollects[m.id] > (m.lastCollectTime || 0)) {
                  changed = true;
                  return { ...m, lastCollectTime: latestCollects[m.id], accumulatedXrp: 0, accumulatedAir: 0, accumulatedRlusd: 0 };
                }
                return m;
              });
              return changed ? newMiners : prev;
            });
          }
        } catch (txErr) {
          console.warn('Failed to fetch account_tx for sync:', txErr);
        }

        // Fetch claims status from server database
        let isFreeMinerClaimedOnServer = false;
        let isAirdropClaimedOnServer = false;
        try {
          const claimsRes = await fetch('/api/claims/' + wallet.address + (IS_LUMA ? '?network=LUMA' : ''));
          if (claimsRes.ok) {
            const claimsData = await claimsRes.json();
            isFreeMinerClaimedOnServer = !!claimsData.freeMiner;
            isAirdropClaimedOnServer = !!claimsData.airdrop;
          }
        } catch (err) {
          console.warn('Failed to fetch claims from server database:', err);
        }

        freeMinerClaimedFinal = totalPlatformMints > totalPlatformPayments || isFreeMinerClaimedOnServer;
        airdropClaimedFinal = airdropClaimedOnChain || isAirdropClaimedOnServer;

      } catch (e: any) {
        if (e.data?.error === 'actNotFound') {
          isActivated = false;
          balance = '0';
        } else {
          throw e;
        }
      }
      
      setWallets(prev => {
        const updated = [...prev];
        if (updated[index]) {
          const currentWallet = updated[index];
          updated[index] = { 
            ...currentWallet, 
            balance, 
            isActivated, 
            reserveXrp, 
            airBalance, 
            rlusdBalance, 
            hasAirTrustline, 
            hasRlusdTrustline,
            airdropClaimed: currentWallet.airdropClaimed || airdropClaimedFinal,
            freeMinerClaimed: currentWallet.freeMinerClaimed || freeMinerClaimedFinal
          };
        }
        return updated;
      });
    } catch (e) {
      console.error(e);
    } finally {
      if (shouldDisconnect) {
        await client.disconnect();
      }
      setIsConnecting(false);
    }
  };

  const activeWallet = activeWalletIndex !== null ? wallets[activeWalletIndex] : null;
  const hasClaimedFreeMiner = (activeWallet && activeWallet.freeMinerClaimed) || miners.some(m => m.walletAddress === activeWallet?.address && m.category === 'free');
  
  const toggleFavorite = (minerId: string) => {
    setMiners(prev => prev.map(m => m.id === minerId ? { ...m, isFavorite: !m.isFavorite } : m));
  };

  const handleClaimAir = async () => {
    setShowClaimModal(true);
    checkTrustline();
  };

  const checkTrustline = async (token?: 'AIR' | 'RLUSD') => {
    if (activeWalletIndex === null) return;
    const wallet = wallets[activeWalletIndex];

    setIsCheckingTrustline(true);
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      
      // Check AIR
      if (!token || token === 'AIR') {
        if (wallet.address === AIR_ISSUER) {
          setHasTrustline(true);
        } else {
          const responseAir = await client.request({
            command: 'account_lines',
            account: wallet.address,
            peer: AIR_ISSUER,
          });
          const hasLineAir = responseAir.result.lines.some((line: any) => line.currency === AIR_CURRENCY);
          setHasTrustline(hasLineAir);
        }
      }

      // Check RLUSD
      if (!token || token === 'RLUSD') {
        if (wallet.address === RLUSD_ISSUER) {
          setHasRlusdTrustline(true);
        } else {
          const responseRlusd = await client.request({
            command: 'account_lines',
            account: wallet.address,
            peer: RLUSD_ISSUER,
          });
          const hasLineRlusd = responseRlusd.result.lines.some((line: any) => line.currency === RLUSD_CURRENCY);
          setHasRlusdTrustline(hasLineRlusd);
        }
      }
    } catch (err) {
      console.error(`Error checking trustlines:`, err);
    } finally {
      await client.disconnect();
      setIsCheckingTrustline(false);
    }
  };

  const ensureTrustline = async (token: 'AIR' | 'RLUSD', client: Client, xrplWallet: Wallet) => {
    if (xrplWallet.address === (token === 'AIR' ? AIR_ISSUER : RLUSD_ISSUER)) return;
    
    const response = await client.request({
      command: 'account_lines',
      account: xrplWallet.address,
      peer: token === 'AIR' ? AIR_ISSUER : RLUSD_ISSUER,
    });
    const hasLine = response.result.lines.some((line: any) => line.currency === (token === 'AIR' ? AIR_CURRENCY : RLUSD_CURRENCY));
    
    if (!hasLine) {
      setTxModal({ isOpen: true, status: 'processing', message: `Setting trustline for ${token}...` });
      const tx: any = {
        TransactionType: 'TrustSet',
        Account: xrplWallet.address,
        LimitAmount: {
          currency: token === 'AIR' ? AIR_CURRENCY : RLUSD_CURRENCY,
          issuer: token === 'AIR' ? AIR_ISSUER : RLUSD_ISSUER,
          value: '1000000000'
        }
      };
      const prepared = await client.autofill(tx);
      const signed = xrplWallet.sign(prepared);
      const result = await client.submitAndWait(signed.tx_blob);
      if (!(result.result.meta && typeof result.result.meta !== 'string' && result.result.meta.TransactionResult === 'tesSUCCESS')) {
        throw new Error(`Failed to set ${token} trustline`);
      }
    }
  };

  const setTrustline = async (token: 'AIR' | 'RLUSD' = 'AIR', walletIndex: number | null = activeWalletIndex) => {
    if (walletIndex === null) return;
    const wallet = wallets[walletIndex];
    
    setTxModal({ isOpen: true, status: 'processing', message: `Setting trustline for ${token}...` });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const xrplWallet = Wallet.fromSeed(wallet.seed);
      
      const tx: any = {
        TransactionType: 'TrustSet',
        Account: xrplWallet.address,
        LimitAmount: {
          currency: token === 'AIR' ? AIR_CURRENCY : RLUSD_CURRENCY,
          issuer: token === 'AIR' ? AIR_ISSUER : RLUSD_ISSUER,
          value: '1000000000' // Large limit
        }
      };
      
      const prepared = await client.autofill(tx);
      const signed = xrplWallet.sign(prepared);
      const result = await client.submitAndWait(signed.tx_blob);
      
      if (result.result.meta && typeof result.result.meta !== 'string' && result.result.meta.TransactionResult === 'tesSUCCESS') {
        setTxModal({ isOpen: true, status: 'success', message: `${token} Trustline set successfully!`, txHash: result.result.hash });
        if (walletIndex === activeWalletIndex) {
          if (token === 'AIR') {
            setHasTrustline(true);
          } else {
            setHasRlusdTrustline(true);
          }
        }
        refreshBalance(walletIndex);
      } else {
        throw new Error(`Transaction failed: ${(tx.result.meta as any).TransactionResult}`);
      }
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: (err instanceof Error ? err.message : (err?.message || String(err))) || `Failed to set ${token} trustline` });
    } finally {
      await client.disconnect();
    }
  };

  const collectAir = async () => {
    if (activeWalletIndex === null) return;
    const wallet = wallets[activeWalletIndex];
    
    setTxModal({ isOpen: true, status: 'processing', message: 'Verifying claim status with database...' });
    setShowClaimModal(false);
    
    // 1. Check Server DB
    try {
      const claimsRes = await fetch('/api/claims/' + wallet.address + (IS_LUMA ? '?network=LUMA' : ''));
      if (claimsRes.ok) {
        const claimsData = await claimsRes.json();
        if (claimsData.airdrop) {
          throw new Error('This wallet has already claimed the 10,000 AIR Airdrop according to our server database!');
        }
      }
    } catch (err) {
      if (err.message && err.message.includes('already claimed')) {
        setTxModal({ isOpen: true, status: 'error', message: err.message });
        return;
      }
    }

    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      
      // 2. Check live XRPL Ledger History
      const txResponse = await client.request({
        command: 'account_tx',
        account: wallet.address,
        limit: 100
      });
      
      const alreadyClaimedOnChain = txResponse.result.transactions.some((txData: any) => {
        const tx: any = txData.tx_json || txData.tx || txData;
        return (
          tx &&
          tx.TransactionType === 'Payment' &&
          tx.Account === FEE_WALLET_ADDRESS &&
          tx.Destination === wallet.address &&
          tx.Amount &&
          typeof tx.Amount === 'object' &&
          tx.Amount.currency === AIR_CURRENCY &&
          parseFloat(tx.Amount.value) === 10000
        );
      });
      
      if (alreadyClaimedOnChain) {
        // Post update to database to keep in sync
        try {
          await fetch('/api/claims/airdrop', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ address: wallet.address, network: CHAIN.id })
          });
        } catch (e) {}
        throw new Error('This wallet has already claimed the 10,000 AIR Airdrop according to the XRPL ledger!');
      }

      setTxModal({ isOpen: true, status: 'processing', message: 'Collecting 10,000 AIR...' });
      const feeWallet = feeSigner();
      const userWallet = Wallet.fromSeed(wallet.seed);
      
      await ensureTrustline('AIR', client, userWallet);
      
      const tx: any = {
        TransactionType: 'Payment',
        Account: feeWallet.address,
        Destination: wallet.address,
        Amount: {
          currency: AIR_CURRENCY,
          issuer: AIR_ISSUER,
          value: '10000'
        }
      };
      
      const prepared = await client.autofill(tx);
      const signed = feeWallet.sign(prepared);
      const result = await client.submitAndWait(signed.tx_blob);
      
      if (result.result.meta && typeof result.result.meta !== 'string' && result.result.meta.TransactionResult === 'tesSUCCESS') {
        // Register in Server database
        try {
          await fetch('/api/claims/airdrop', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ address: wallet.address, network: CHAIN.id })
          });
        } catch (err) {
          console.error('Failed to update server database:', err);
        }

        setWallets(prev => {
          const updated = [...prev];
          if (updated[activeWalletIndex]) {
            updated[activeWalletIndex] = {
              ...updated[activeWalletIndex],
              airdropClaimed: true
            };
            localStorage.setItem(storageKey('airminer_wallets'), JSON.stringify(updated));
          }
          return updated;
        });
        
        addLog('swap', 'Claimed 10,000 AIR');
        setTxModal({ isOpen: true, status: 'success', message: 'Successfully claimed 10,000 AIR!', txHash: result.result.hash });
        refreshBalance(activeWalletIndex);
      } else {
        throw new Error(`Transaction failed: ${(result.result.meta as any).TransactionResult}`);
      }
    } catch (err) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: (err instanceof Error ? err.message : (err?.message || String(err))) || 'Failed to collect AIR' });
    } finally {
      await client.disconnect();
    }
  };

  useEffect(() => {
    if (activeWalletIndex !== null) {
      refreshBalance(activeWalletIndex);
      checkTrustline();
    }
  }, [activeWalletIndex]);

  useEffect(() => {
    if (currentPage === 'swap' || (IS_LUMA && currentPage === 'dashboard')) {
      fetchAmmInfo();
    } else if (currentPage === 'purchase-air') {
      fetchAmmInfo();
    }
  }, [currentPage]);

  useEffect(() => {
    if (currentPage === 'activity' && activeWallet) {
      const fetchTransactions = async () => {
        setIsFetchingTransactions(true);
        const client = new ChainClient(nodeUrl());
        try {
          await client.connect();
          const response = await client.request({
            command: 'account_tx',
            account: activeWallet.address,
            limit: 50
          });
          setWalletTransactions(response.result.transactions || []);
        } catch (err) {
          console.error("Failed to fetch transactions:", err);
        } finally {
          await client.disconnect();
          setIsFetchingTransactions(false);
        }
      };
      
      fetchTransactions();
    }
  }, [currentPage, activeWallet?.address]);

  const fetchNodeActivityForCard = async (address: string, nodeId: string) => {
    setNodeActivityHistory(prev => ({ 
      ...prev, 
      [nodeId]: { ...prev[nodeId], transactions: prev[nodeId]?.transactions || [], isLoading: true } 
    }));
    
    try {
      // Fetching from XRPSCAN API V1
      const response = await fetch(`https://api.xrpscan.com/api/v1/account/${address}/transactions?limit=10`);
      if (!response.ok) throw new Error('XRPSCAN API is unavailable');
      const transactions = await response.json();
      
      setNodeActivityHistory(prev => ({ 
        ...prev, 
        [nodeId]: { transactions: transactions || [], isLoading: false } 
      }));
    } catch (err) {
      console.error('Failed to stream node activity from XRPSCAN:', err);
      // Fallback state on error
      setNodeActivityHistory(prev => ({ 
        ...prev, 
        [nodeId]: { ...prev[nodeId], isLoading: false } 
      }));
    }
  };

  const fetchNodeActivity = async (address: string, nodeId: string) => {
    setNodeActivityModal(prev => ({ ...prev, isOpen: true, nodeId, address, isLoading: true, transactions: [] }));
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const response = await client.request({
        command: 'account_tx',
        account: address,
        limit: 30
      });
      setNodeActivityModal(prev => ({ ...prev, transactions: response.result.transactions || [], isLoading: false }));
    } catch (err) {
      console.error('Failed to fetch node activity:', err);
      setNodeActivityModal(prev => ({ ...prev, isLoading: false }));
    } finally {
      await client.disconnect();
    }
  };

  const fetchAmmInfo = async () => {
    setIsFetchingAmm(true);
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      
      const account = activeWalletIndex !== null ? wallets[activeWalletIndex].address : undefined;
      
      try {
        const req: any = {
          command: 'amm_info',
          asset: { currency: 'XRP' },
          asset2: { currency: AIR_CURRENCY, issuer: AIR_ISSUER }
        };
        if (account) req.account = account;
        const response = await client.request(req);
        setAmmInfo((response as any).result.amm);
      } catch (e) {
        setAmmInfo(null);
      }

      try {
        const reqRlusd: any = {
          command: 'amm_info',
          asset: { currency: 'XRP' },
          asset2: { currency: RLUSD_CURRENCY, issuer: RLUSD_ISSUER }
        };
        if (account) reqRlusd.account = account;
        const responseRlusd = await client.request(reqRlusd);
        setAmmInfoRlusd((responseRlusd as any).result.amm);
      } catch (e) {
        setAmmInfoRlusd(null);
      }
    } catch (err: any) {
      console.error('Error fetching AMM info:', err);
      setAmmInfo(null);
      setAmmInfoRlusd(null);
    } finally {
      await client.disconnect();
      setIsFetchingAmm(false);
    }
  };

  const handlePurchaseToken = async (confirmed = false) => {
    if (activeWalletIndex === null || !purchaseAmountXrp || isNaN(Number(purchaseAmountXrp)) || Number(purchaseAmountXrp) <= 0) return;
    
    if (!confirmed) {
      setShowTokenPurchaseConfirm(true);
      return;
    }

    setShowTokenPurchaseConfirm(false);
    const wallet = wallets[activeWalletIndex];
    
    setIsPurchasingAir(true);
    setTxModal({ isOpen: true, status: 'processing', message: `Processing purchase...` });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const xrplWallet = Wallet.fromSeed(wallet.seed);
      
      await ensureTrustline(purchaseToken, client, xrplWallet);
      
      if (purchaseToken === 'RLUSD' || (purchaseToken === 'AIR' && purchaseMethod === 'amm')) {
        // AMM Swap logic
        let finalPurchaseAmount = Number(purchaseAmountXrp);
        
        setTxModal({ isOpen: true, status: 'processing', message: 'Processing AMM swap...' });

        // Calculate expected amount based on AMM info for better accuracy in Partial Payment
        let expectedAmount = 0;
        if (purchaseToken === 'RLUSD') {
          if (ammInfoRlusd) {
            const poolXrp = Number(ammInfoRlusd.amount) / 1000000;
            const poolToken = Number(ammInfoRlusd.amount2.value);
            expectedAmount = finalPurchaseAmount * (poolToken / poolXrp);
          } else {
            expectedAmount = finalPurchaseAmount * 0.99; // Fallback
          }
        } else {
          if (ammInfo) {
            const poolXrp = Number(ammInfo.amount) / 1000000;
            const poolToken = Number(ammInfo.amount2.value);
            expectedAmount = finalPurchaseAmount * (poolToken / poolXrp);
          } else {
            expectedAmount = finalPurchaseAmount * 100000; // Fallback
          }
        }

        const tx: any = {
          TransactionType: 'Payment',
          Account: xrplWallet.address,
          Destination: xrplWallet.address,
          Flags: 131072, // tfPartialPayment
          SendMax: xrpToDrops(finalPurchaseAmount.toFixed(6))
        };
        
        if (purchaseToken === 'RLUSD') {
          tx.Amount = {
            currency: RLUSD_CURRENCY,
            issuer: RLUSD_ISSUER,
            value: (expectedAmount * 0.99).toFixed(6) // 1% slippage
          };
        } else {
          tx.Amount = {
            currency: AIR_CURRENCY,
            issuer: AIR_ISSUER,
            value: (expectedAmount * 0.99).toFixed(6) // 1% slippage
          };
        }
        
        const prepared = await client.autofill(tx);
        const signed = xrplWallet.sign(prepared);
        const result = await client.submitAndWait(signed.tx_blob);
        
        if (result.result.meta && typeof result.result.meta !== 'string' && result.result.meta.TransactionResult === 'tesSUCCESS') {
          setTxModal({ isOpen: true, status: 'success', message: `Successfully purchased ${purchaseToken} via AMM!`, txHash: result.result.hash });
          addLog('swap', `Purchased ${purchaseToken} via AMM for ${purchaseAmountXrp} XRP`);
          setPurchaseAmountXrp('');
          refreshBalance(activeWalletIndex);
          checkTrustline();
        } else {
          throw new Error('AMM Swap failed');
        }
      } else {
        // Direct Purchase logic (AIR only)
        const amountToReceive = Number(purchaseAmountXrp) * 100000;
        const feeWallet = feeSigner();
        
        // 1. Send XRP to fee wallet
        const txXrp: any = {
          TransactionType: 'Payment',
          Account: xrplWallet.address,
          Destination: FEE_WALLET_ADDRESS,
          Amount: xrpToDrops(Number(purchaseAmountXrp).toFixed(6))
        };
        
        const preparedXrp = await client.autofill(txXrp);
        const signedXrp = xrplWallet.sign(preparedXrp);
        const resultXrp = await client.submitAndWait(signedXrp.tx_blob);
        
        if (!(resultXrp.result.meta && typeof resultXrp.result.meta !== 'string' && resultXrp.result.meta.TransactionResult === 'tesSUCCESS')) {
          throw new Error('XRP Payment failed');
        }

        // 2. Send Token from fee wallet to user
        const txToken: any = {
          TransactionType: 'Payment',
          Account: feeWallet.address,
          Destination: wallet.address,
          Amount: {
            currency: AIR_CURRENCY,
            issuer: AIR_ISSUER,
            value: amountToReceive.toString()
          }
        };
        
        const preparedToken = await client.autofill(txToken);
        const signedToken = feeWallet.sign(preparedToken);
        const resultToken = await client.submitAndWait(signedToken.tx_blob);
        
        if (resultToken.result.meta && typeof resultToken.result.meta !== 'string' && resultToken.result.meta.TransactionResult === 'tesSUCCESS') {
          setTxModal({ isOpen: true, status: 'success', message: `Successfully purchased ${amountToReceive} AIR directly!`, txHash: resultToken.result.hash });
          addLog('swap', `Purchased ${amountToReceive} AIR directly for ${purchaseAmountXrp} XRP`);
          setPurchaseAmountXrp('');
          refreshBalance(activeWalletIndex);
          checkTrustline();
        } else {
          throw new Error('Token delivery failed');
        }
      }
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: (err instanceof Error ? err.message : (err?.message || String(err))) || `Failed to purchase ${purchaseToken}` });
    } finally {
      setIsPurchasingAir(false);
      await client.disconnect();
    }
  };

  const handleSwap = async () => {
    if (activeWalletIndex === null || !swapAmount) return;
    const wallet = wallets[activeWalletIndex];
    
    setTxModal({ isOpen: true, status: 'processing', message: 'Processing swap...' });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const xrplWallet = Wallet.fromSeed(wallet.seed);
      
      if (swapDirection.includes('AIR')) await ensureTrustline('AIR', client, xrplWallet);
      if (swapDirection.includes('RLUSD')) await ensureTrustline('RLUSD', client, xrplWallet);
      
      let finalSwapAmount = Number(swapAmount);
      
      const tx: any = {
        TransactionType: 'Payment',
        Account: xrplWallet.address,
        Destination: xrplWallet.address,
        Flags: 131072, // tfPartialPayment
      };

      if (swapDirection === 'XRP_TO_AIR') {
        tx.SendMax = xrpToDrops(finalSwapAmount.toString());
        tx.Amount = {
          currency: AIR_CURRENCY,
          issuer: AIR_ISSUER,
          value: (finalSwapAmount * 100000 * 0.995).toFixed(6) // 0.5% slippage tolerance
        };
      } else if (swapDirection === 'AIR_TO_XRP') {
        tx.SendMax = {
          currency: AIR_CURRENCY,
          issuer: AIR_ISSUER,
          value: finalSwapAmount.toString()
        };
        tx.Amount = xrpToDrops((finalSwapAmount / 100000 * 0.995).toFixed(6)); // 0.5% slippage tolerance
      } else if (swapDirection === 'XRP_TO_RLUSD') {
        tx.SendMax = xrpToDrops(finalSwapAmount.toString());
        tx.Amount = {
          currency: RLUSD_CURRENCY,
          issuer: RLUSD_ISSUER,
          value: (finalSwapAmount * 0.995).toFixed(6) // Assuming 1:1 for now, 0.5% slippage
        };
      } else if (swapDirection === 'RLUSD_TO_XRP') {
        tx.SendMax = {
          currency: RLUSD_CURRENCY,
          issuer: RLUSD_ISSUER,
          value: finalSwapAmount.toString()
        };
        tx.Amount = xrpToDrops((finalSwapAmount * 0.995).toFixed(6)); // Assuming 1:1 for now, 0.5% slippage
      }
      
      const prepared = await client.autofill(tx);
      const signed = xrplWallet.sign(prepared);
      const result = await client.submitAndWait(signed.tx_blob);
      
      if (result.result.meta && typeof result.result.meta !== 'string' && result.result.meta.TransactionResult === 'tesSUCCESS') {
        setTxModal({ isOpen: true, status: 'success', message: 'Swap successful!', txHash: result.result.hash });
        let logMsg = '';
        if (swapDirection === 'XRP_TO_AIR') logMsg = `Swapped ${swapAmount} XRP for AIR`;
        else if (swapDirection === 'AIR_TO_XRP') logMsg = `Swapped ${swapAmount} AIR for XRP`;
        else if (swapDirection === 'XRP_TO_RLUSD') logMsg = `Swapped ${swapAmount} XRP for RLUSD`;
        else if (swapDirection === 'RLUSD_TO_XRP') logMsg = `Swapped ${swapAmount} RLUSD for XRP`;
        addLog('swap', logMsg);
        fetchAmmInfo();
        refreshBalance(activeWalletIndex);
        checkTrustline();
      } else {
        throw new Error(`Transaction failed: ${(tx.result.meta as any).TransactionResult}`);
      }
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: (err instanceof Error ? err.message : (err?.message || String(err))) || 'Failed to swap' });
    } finally {
      await client.disconnect();
    }
  };

  const handleCreateAmm = async (token: 'AIR' | 'RLUSD' = 'AIR') => {
    if (activeWalletIndex === null) return;
    const wallet = wallets[activeWalletIndex];
    
    setTxModal({ isOpen: true, status: 'processing', message: `Creating AMM Pool for ${token}...` });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const xrplWallet = Wallet.fromSeed(wallet.seed);
      
      const tx: any = {
        TransactionType: 'AMMCreate',
        Account: xrplWallet.address,
        Amount: xrpToDrops('10'), // 10 XRP initial
        Amount2: {
          currency: token === 'AIR' ? AIR_CURRENCY : RLUSD_CURRENCY,
          issuer: token === 'AIR' ? AIR_ISSUER : RLUSD_ISSUER,
          value: token === 'AIR' ? '10000' : '10' // 10,000 AIR or 10 RLUSD initial
        },
        TradingFee: 500, // 0.5%
      };
      
      const prepared = await client.autofill(tx);
      const signed = xrplWallet.sign(prepared);
      const result = await client.submitAndWait(signed.tx_blob);
      
      if (result.result.meta && typeof result.result.meta !== 'string' && result.result.meta.TransactionResult === 'tesSUCCESS') {
        setTxModal({ isOpen: true, status: 'success', message: `${token} AMM Pool Created!`, txHash: result.result.hash });
        fetchAmmInfo();
        refreshBalance(activeWalletIndex);
      } else {
        throw new Error(`Transaction failed: ${(tx.result.meta as any).TransactionResult}`);
      }
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: (err instanceof Error ? err.message : (err?.message || String(err))) || `Failed to create ${token} AMM` });
    } finally {
      await client.disconnect();
    }
  };

  const handleAddLiquidity = async () => {
    if (activeWalletIndex === null) return;
    const wallet = wallets[activeWalletIndex];
    const token = ammPair;
    
    setTxModal({ isOpen: true, status: 'processing', message: `Adding Liquidity for ${token}...` });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const xrplWallet = Wallet.fromSeed(wallet.seed);
      
      await ensureTrustline(token, client, xrplWallet);
      
      const tx: any = {
        TransactionType: 'AMMDeposit',
        Account: xrplWallet.address,
        Asset: { currency: 'XRP' },
        Asset2: { currency: token === 'AIR' ? AIR_CURRENCY : RLUSD_CURRENCY, issuer: token === 'AIR' ? AIR_ISSUER : RLUSD_ISSUER },
      };

      if (liquidityType === 'both') {
        tx.Flags = 1048576; // tfTwoAsset
        
        // If AMM is empty, we must use tfTwoAssetIfEmpty (8388608) instead of tfTwoAsset (1048576)
        const isAmmEmpty = token === 'AIR' ? !ammInfo : !ammInfoRlusd;
        if (isAmmEmpty) {
          tx.Flags = 8388608; // tfTwoAssetIfEmpty
        }
        
        tx.Amount = xrpToDrops(liquidityAmountXrp);
        tx.Amount2 = {
          currency: token === 'AIR' ? AIR_CURRENCY : RLUSD_CURRENCY,
          issuer: token === 'AIR' ? AIR_ISSUER : RLUSD_ISSUER,
          value: liquidityAmountToken
        };
      } else if (liquidityType === 'single_xrp') {
        tx.Flags = 524288; // tfSingleAsset
        tx.Amount = xrpToDrops(liquidityAmountXrp);
      } else if (liquidityType === 'single_token') {
        tx.Flags = 524288; // tfSingleAsset
        tx.Amount = {
          currency: token === 'AIR' ? AIR_CURRENCY : RLUSD_CURRENCY,
          issuer: token === 'AIR' ? AIR_ISSUER : RLUSD_ISSUER,
          value: liquidityAmountToken
        };
      }
      
      const prepared = await client.autofill(tx);
      const signed = xrplWallet.sign(prepared);
      const result = await client.submitAndWait(signed.tx_blob);
      
      if (result.result.meta && typeof result.result.meta !== 'string' && result.result.meta.TransactionResult === 'tesSUCCESS') {
        setTxModal({ isOpen: true, status: 'success', message: `${token} Liquidity Added!`, txHash: result.result.hash });
        fetchAmmInfo();
        refreshBalance(activeWalletIndex);
      } else {
        const txResult = result.result.meta && typeof result.result.meta !== 'string' ? result.result.meta.TransactionResult : 'Unknown';
        throw new Error(`Transaction failed: ${txResult}`);
      }
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: (err instanceof Error ? err.message : (err?.message || String(err))) || `Failed to add ${token} liquidity` });
    } finally {
      await client.disconnect();
    }
  };

  const handleRemoveLiquidity = async () => {
    const token = ammPair;
    if (activeWalletIndex === null || !(token === 'AIR' ? ammInfo : ammInfoRlusd)) return;
    const wallet = wallets[activeWalletIndex];
    
    setTxModal({ isOpen: true, status: 'processing', message: `Removing Liquidity for ${token}...` });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const xrplWallet = Wallet.fromSeed(wallet.seed);
      
      const tx: any = {
        TransactionType: 'AMMWithdraw',
        Account: xrplWallet.address,
        Asset: { currency: 'XRP' },
        Asset2: { currency: token === 'AIR' ? AIR_CURRENCY : RLUSD_CURRENCY, issuer: token === 'AIR' ? AIR_ISSUER : RLUSD_ISSUER },
      };

      if (liquidityType === 'both') {
        tx.Flags = 65536; // tfLPToken
        
        tx.LPTokenIn = {
          currency: (token === 'AIR' ? ammInfo : ammInfoRlusd)?.lp_token.currency,
          issuer: (token === 'AIR' ? ammInfo : ammInfoRlusd)?.lp_token.issuer,
          value: liquidityLpTokens
        };
      } else if (liquidityType === 'single_xrp') {
        tx.Flags = 524288; // tfSingleAsset
        tx.Amount = xrpToDrops(liquidityAmountXrp);
      } else if (liquidityType === 'single_token') {
        tx.Flags = 524288; // tfSingleAsset
        tx.Amount = {
          currency: token === 'AIR' ? AIR_CURRENCY : RLUSD_CURRENCY,
          issuer: token === 'AIR' ? AIR_ISSUER : RLUSD_ISSUER,
          value: liquidityAmountToken
        };
      }
      
      const prepared = await client.autofill(tx);
      const signed = xrplWallet.sign(prepared);
      const result = await client.submitAndWait(signed.tx_blob);
      
      if (result.result.meta && typeof result.result.meta !== 'string' && result.result.meta.TransactionResult === 'tesSUCCESS') {
        setTxModal({ isOpen: true, status: 'success', message: `${token} Liquidity Removed!`, txHash: result.result.hash });
        fetchAmmInfo();
        refreshBalance(activeWalletIndex);
      } else {
        const txResult = result.result.meta && typeof result.result.meta !== 'string' ? result.result.meta.TransactionResult : 'Unknown';
        throw new Error(`Transaction failed: ${txResult}`);
      }
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: (err instanceof Error ? err.message : (err?.message || String(err))) || `Failed to remove ${token} liquidity` });
    } finally {
      await client.disconnect();
    }
  };

  const exportData = () => {
    const data = {
      wallets,
      miners,
      activityLogs
    };
    const dataStr = JSON.stringify(data, null, 2);
    const dataUri = 'data:application/json;charset=utf-8,'+ encodeURIComponent(dataStr);
    const exportFileDefaultName = 'airminer_backup.json';
    const linkElement = document.createElement('a');
    linkElement.setAttribute('href', dataUri);
    linkElement.setAttribute('download', exportFileDefaultName);
    linkElement.click();
    addLog('system', 'App data exported successfully');
  };

  const importData = (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileReader = new FileReader();
    if (event.target.files && event.target.files[0]) {
      fileReader.readAsText(event.target.files[0], "UTF-8");
      fileReader.onload = (e) => {
        try {
          const imported = JSON.parse(e.target?.result as string);
          
          if (Array.isArray(imported)) {
            // Legacy format (just miners array)
            setMiners(prev => {
              const existingIds = new Set(prev.map(m => m.id));
              const newMiners = imported.filter(m => !existingIds.has(m.id));
              return [...prev, ...newMiners];
            });
            addLog('system', `Imported ${imported.length} miners from legacy backup`);
          } else if (imported.miners || imported.wallets) {
            // New format
            if (imported.miners && Array.isArray(imported.miners)) {
              setMiners(prev => {
                const existingIds = new Set(prev.map(m => m.id));
                const newMiners = imported.miners.filter((m: any) => !existingIds.has(m.id));
                return [...prev, ...newMiners];
              });
            }
            if (imported.wallets && Array.isArray(imported.wallets)) {
              setWallets(prev => {
                const existingAddresses = new Set(prev.map(w => w.address));
                const newWallets = imported.wallets.filter((w: any) => !existingAddresses.has(w.address));
                return [...prev, ...newWallets];
              });
            }
            if (imported.activityLogs && Array.isArray(imported.activityLogs)) {
              setActivityLogs(prev => {
                const existingIds = new Set(prev.map(l => l.id));
                const newLogs = imported.activityLogs.filter((l: any) => !existingIds.has(l.id));
                return [...newLogs, ...prev].sort((a, b) => b.timestamp - a.timestamp);
              });
            }
            addLog('system', 'App data imported successfully');
          }
        } catch (err) {
          setError('Invalid backup data file');
        }
      };
    }
  };

  const filteredMiners = miners.filter(m => {
    if (m.walletAddress !== activeWallet?.address) return false;
    const typeMatch = minerTab === 'all' ? true : (minerTab === 'oracle' ? m.minerType === 'oracle' : (minerTab === 'air-node' ? m.minerType === 'air-node' : (minerTab === 'master-node' ? false : (m.minerType === 'platform' || !m.minerType))));
    return typeMatch &&
    (m.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    m.id.toLowerCase().includes(searchQuery.toLowerCase()));
  }).sort((a, b) => sortByFavorites ? ((b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0)) : 0);

  const MINERS_PER_PAGE = 12;
  const totalMinerPages = Math.ceil(filteredMiners.length / MINERS_PER_PAGE);
  const paginatedMiners = filteredMiners.slice((minerPage - 1) * MINERS_PER_PAGE, minerPage * MINERS_PER_PAGE);

  const filteredDashboardMiners = miners.filter(m => {
    if (m.walletAddress !== activeWallet?.address) return false;
    const typeMatch = minerTab === 'all' ? true : (minerTab === 'oracle' ? m.minerType === 'oracle' : (minerTab === 'air-node' ? m.minerType === 'air-node' : (minerTab === 'master-node' ? false : (m.minerType === 'platform' || !m.minerType))));
    return typeMatch &&
    (m.name.toLowerCase().includes(dashboardSearchQuery.toLowerCase()) ||
    m.id.toLowerCase().includes(dashboardSearchQuery.toLowerCase()));
  }).sort((a, b) => dashboardSortByFavorites ? ((b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0)) : 0);

  const totalDashboardMinerPages = Math.ceil(filteredDashboardMiners.length / MINERS_PER_PAGE);
  const paginatedDashboardMiners = filteredDashboardMiners.slice((dashboardMinerPage - 1) * MINERS_PER_PAGE, dashboardMinerPage * MINERS_PER_PAGE);

  const activeMiners = miners.filter(m => m.status === 'active' && m.walletAddress === activeWallet?.address);
  const allActiveMinersCount = activeMiners.length;
  const networkBonus = allActiveMinersCount > 0 ? miningStats.currentSpeed / allActiveMinersCount : 0;
  const totalBoost = miners.filter(m => m.walletAddress === activeWallet?.address).reduce((acc, m) => acc + m.boostLevel, 0);
  const totalTurboBoost = activeMiners.reduce((acc, m) => acc + (m.turboUntil && m.turboUntil > Date.now() ? (m.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (airBoost.active ? airBoost.bonusMbps : 0), 0);
  const totalNitroBoost = activeMiners.reduce((acc, m) => acc + (m.nitroUntil && m.nitroUntil > Date.now() ? (m.nitroBonusMbps || 0) : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0), 0);
  const walletBoost = getWalletBoostPerMiner(miners, activeWallet?.address);
  const walletBoostSum = walletBoostTotal(miners, activeWallet?.address, airHeldBy(activeWallet?.address));

  const totalFleetSpeed = (activeMiners.length > 0 ? miningStats.currentSpeed : 0) + (activeMiners.length > 0
    ? activeMiners.reduce((acc, m) => {
        const mSpeed = m.minerType === 'oracle' ? 100 : (10 + m.boostLevel + (m.turboUntil && m.turboUntil > Date.now() ? (m.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (m.nitroUntil && m.nitroUntil > Date.now() ? (m.nitroBonusMbps || 0) : 0) + (airBoost.active ? airBoost.bonusMbps : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0) + walletBoost);
        return acc + mSpeed;
      }, 0)
    : 0);

  const fleetHashPower = (activeMiners.length > 0 ? miningStats.currentSpeed * HASH_PER_MBPS : 0) + (activeMiners.length > 0 
    ? activeMiners.reduce((acc, m) => {
        const mSpeed = m.minerType === 'oracle' ? 100 : (10 + m.boostLevel + (m.turboUntil && m.turboUntil > Date.now() ? (m.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (m.nitroUntil && m.nitroUntil > Date.now() ? (m.nitroBonusMbps || 0) : 0) + (airBoost.active ? airBoost.bonusMbps : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0) + walletBoost);
        return acc + mSpeed * HASH_PER_MBPS;
      }, 0)
    : 0); // Fallback for display when no miners are active
  
  const totalAccumulated = miners.reduce((acc, m) => acc + m.accumulatedXrp, 0);
  const totalAccumulatedAir = miners.reduce((acc, m) => acc + (m.accumulatedAir || 0), 0);
  const totalAccumulatedRlusd = miners.reduce((acc, m) => acc + (m.accumulatedRlusd || 0), 0);
  
  // Wallet specific totals for "Collect All" matching
  const walletAccumulatedXrp = miners.filter(m => m.walletAddress === activeWallet?.address).reduce((acc, m) => acc + m.accumulatedXrp, 0);
  const walletAccumulatedAir = miners.filter(m => m.walletAddress === activeWallet?.address).reduce((acc, m) => acc + (m.accumulatedAir || 0), 0);
  const walletAccumulatedRlusd = miners.filter(m => m.walletAddress === activeWallet?.address).reduce((acc, m) => acc + (m.accumulatedRlusd || 0), 0);

  const relevantMiners = miners.filter(m => m.walletAddress === activeWallet?.address);
  const avgMultiplier = relevantMiners.length > 0 ? relevantMiners.reduce((acc, m) => acc + m.multiplier, 0) / relevantMiners.length : 0;

  const handleBoostConnection = async (node: MasterNodeData) => {
    if (!activeWallet || activeWalletIndex === null) return;
    setTxModal({ isOpen: true, status: 'processing', message: `Purchasing +100% Boost for 10 XRP...` });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const wallet = wallets[activeWalletIndex];
      const xrplWallet = Wallet.fromSeed(wallet.seed);
      
      // Pay 10 XRP to node wallet
      const txXrp: any = {
        TransactionType: 'Payment',
        Account: xrplWallet.address,
        Destination: node.nodeAddress,
        Amount: xrpToDrops(10), // 10 XRP
        Memos: [
          {
            Memo: {
              MemoType: convertStringToHex('NODE_CONNECTION_BOOST'),
              MemoData: convertStringToHex(`NODE:${node.id}|BOOST:100%|TS:${Date.now()}`)
            }
          }
        ]
      };
      
      const preparedXrp = await client.autofill(txXrp);
      const signedXrp = xrplWallet.sign(preparedXrp);
      const resultXrp = await client.submitAndWait(signedXrp.tx_blob);
      
      if ((resultXrp.result.meta as any).TransactionResult !== 'tesSUCCESS') {
         throw new Error('Boost payment failed. Please ensure you have 10 XRP available.');
      }
      
      const hash = (resultXrp.result as any).hash;
      
      // Mint an NFT to authorize the boost globally
      let nftMintTx = null;
      try {
        const _nftMintTx: any = {
          TransactionType: 'NFTokenMint',
          Account: xrplWallet.address,
          NFTokenTaxon: 3000,
          Flags: 8, // Transferrable validation
          URI: convertStringToHex(JSON.stringify({
            type: 'NODE_AUTH_BOOST',
            nodeId: node.id,
            nodeAddress: node.nodeAddress,
            boostParams: '+100% APY',
            boostFee: '10 XRP',
            timestamp: Date.now(),
            version: '1.2'
          }))
        };
        const preparedNft = await client.autofill(_nftMintTx);
        const signedNft = xrplWallet.sign(preparedNft);
        await client.submitAndWait(signedNft.tx_blob);
        // We don't strictly need to fail everything if NFT fails, the XRP is paid
      } catch (e) {
        console.warn('Boost NFT mint optional skip:', e);
      }

      addLog('master-node', `Purchased +100% Boost for ${node.name}`, `10 XRP`, hash);

      // Update state
      setWallets(prev => prev.map((w, i) => {
        if (i === activeWalletIndex) {
          const nodes = w.connectedNodes || [];
          const updatedNodes = nodes.map(c => c.nodeId === node.id ? {
            ...c,
            nodeBoosts: (c.nodeBoosts || 0) + 1
          } : c);
          return {
            ...w,
            connectedNodes: updatedNodes
          };
        }
        return w;
      }));
      
      setTxModal({ isOpen: true, status: 'success', message: `Boost applied! Yield factor increased by +100%.`, txHash: hash });
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: err.message || 'Boost transaction failed.' });
    } finally {
      await client.disconnect();
    }
  };

  const handleFundNode = async (node: MasterNodeData, amount: string = '10000') => {
    if (!activeWallet) return;
    setTxModal({ isOpen: true, status: 'processing', message: `Injecting ${Number(amount).toLocaleString()} AIR into node liquidity...` });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const wallet = wallets[activeWalletIndex!];
      const xrplWallet = Wallet.fromSeed(wallet.seed);
      
      // Find NFT connection for ID verification
      const connection = wallet.connectedNodes?.find(c => c.nodeId === node.id);
      
      const isCreator = wallet.address === node.creatorAddress;
      const depositFeePercent = isCreator ? 0 : ((node.depositFee || 0) / 100);
      const netAmount = Number(amount) * (1 - depositFeePercent);
      const feeAmount = Number(amount) * depositFeePercent;
      
      const tx: any = {
        TransactionType: 'Payment',
        Account: xrplWallet.address,
        Destination: node.nodeAddress,
        Amount: {
          currency: AIR_CURRENCY,
          issuer: AIR_ISSUER,
          value: amount
        },
        Memos: connection ? [
          {
            Memo: {
              MemoType: convertStringToHex('NFT_VERIFIED_DEPOSIT'),
              MemoData: convertStringToHex(`NFT_ID:${connection.nftTokenId}|AMT:${amount}|TS:${Date.now()}`)
            }
          }
        ] : [
          {
            Memo: {
              MemoType: convertStringToHex('NODE_DEPOSIT'),
              MemoData: convertStringToHex(`AMT:${amount}|TS:${Date.now()}`)
            }
          }
        ]
      };
      
      const prepared = await client.autofill(tx);
      const signed = xrplWallet.sign(prepared);
      const result = await client.submitAndWait(signed.tx_blob);
      
      if (result.result.meta && typeof result.result.meta !== 'string' && result.result.meta.TransactionResult === 'tesSUCCESS') {
        const hash = result.result.hash || '';
        
        // 2. Mint Receipt NFT for Deposit (Taxon 3002)
        setTxModal({ isOpen: true, status: 'processing', message: 'Minting Deposit Receipt NFT (Taxon 3002)...' });
        try {
          const nftMintTx: any = {
            TransactionType: 'NFTokenMint',
            Account: xrplWallet.address,
            NFTokenTaxon: 3002,
            Flags: 8, // Transferrable
            URI: convertStringToHex(JSON.stringify({
              type: 'MASTER_NODE_DEPOSIT',
              nodeId: node.id,
              amount: netAmount.toString(),
              timestamp: Date.now(),
              txHash: hash
            })),
            Memos: [
              {
                Memo: {
                  MemoType: convertStringToHex('NODE_DEPOSIT_RECEIPT'),
                  MemoData: convertStringToHex(`NODE:${node.id}|AMT:${netAmount.toString()}|TX:${hash.slice(0, 8)}`)
                }
              }
            ]
          };
          const preparedNft = await client.autofill(nftMintTx);
          const signedNft = xrplWallet.sign(preparedNft);
          await client.submitAndWait(signedNft.tx_blob);
        } catch (nftErr) {
          console.error('Failed to mint deposit receipt NFT:', nftErr);
        }

        addLog('master-node', `Injected Liquidity: ${netAmount.toString()} AIR -> ${node.name}`, netAmount.toString(), hash);
        if (feeAmount > 0) {
            addLog('master-node', `Node Deposit Fee Paid: ${feeAmount.toString()} AIR -> ${node.name}`, feeAmount.toString(), hash);
        }
        
        // Update local state and global state
        const updateBalance = (n: MasterNodeData) => n.id === node.id ? { 
          ...n, 
          airBalance: (Number(n.airBalance) + Number(amount)).toString(),
          totalInjectedLiquidity: (Number(n.totalInjectedLiquidity || 0) + netAmount).toString(),
          totalDeposits: (n.totalDeposits || 0) + netAmount,
          userInjectedLiquidity: (Number(n.userInjectedLiquidity || 0) + netAmount),
          creatorAccruedAir: (n.creatorAccruedAir || 0) + feeAmount
        } : n;

        setMasterNodes(prev => prev.map(updateBalance));
        setGlobalMasterNodes(prev => prev.map(updateBalance));

        // Persist participation in wallet
        setWallets(prev => prev.map((w, i) => {
          if (i !== activeWalletIndex) return w;
          
          const nodes = w.connectedNodes || [];
          const exists = nodes.find(c => c.nodeId === node.id);
          
          let updatedNodes;
          if (exists) {
            updatedNodes = nodes.map(c => c.nodeId === node.id ? {
              ...c,
              injectedLiquidity: (c.injectedLiquidity || 0) + netAmount,
              nftTokenId: c.nftTokenId || node.nftTokenId || ''
            } : c);
          } else {
            updatedNodes = [...nodes, {
              nodeId: node.id,
              nftTokenId: node.nftTokenId || '',
              injectedLiquidity: Number(amount),
              withdrawnLiquidity: 0,
              collectedRewards: 0
            }];
          }
          
          return { ...w, connectedNodes: updatedNodes };
        }));
        
        setTxModal({ isOpen: true, status: 'success', message: `Liquidity Injected Successfully! Node is now online and active.`, txHash: hash });
        refreshBalance(activeWalletIndex!);
      } else {
        throw new Error('Funding failed');
      }
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: err instanceof Error ? err.message : 'Failed to fund node' });
    } finally {
      await client.disconnect();
    }
  };

  const handleToggleNodeStatus = (node: MasterNodeData) => {
    const newStatus = node.status === 'active' ? 'inactive' : 'active';
    const update = (n: MasterNodeData) => n.id === node.id ? { ...n, status: newStatus } : n;
    
    setMasterNodes(prev => prev.map(update));
    setGlobalMasterNodes(prev => prev.map(update));
    addLog('system', `${node.name} status updated: ${newStatus.toUpperCase()}`);
    
    setTxModal({ 
      isOpen: true, 
      status: 'success', 
      message: `Node ${node.name} is now ${newStatus.toUpperCase()}. ${newStatus === 'active' ? 'Connections successfully restored.' : 'Connections hibernated.'}` 
    });
  };

  const handleUpdateNodeSettings = async (node: MasterNodeData, newYield: number, newDepositFee: number, newWithdrawalFee: number, newConnectionFee: number) => {
    if (!activeWallet) return;
    setTxModal({ isOpen: true, status: 'processing', message: `Minting settings update NFT (Taxon 3004) to confirm new settings...` });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(activeWallet.seed);

      const mintTx: any = {
        TransactionType: 'NFTokenMint',
        Account: userWallet.address,
        URI: convertStringToHex(JSON.stringify({
          type: 'NODE_YIELD_UPDATE',
          nodeId: node.id,
          newPercentage: newYield,
          newDepositFee: newDepositFee,
          newWithdrawalFee: newWithdrawalFee,
          newConnectionFee: newConnectionFee,
          timestamp: Date.now(),
          version: '1.2'
        })),
        Flags: 8, // tfTransferable
        NFTokenTaxon: 3004, 
      };

      const preparedNft = await client.autofill(mintTx);
      const signedNft = userWallet.sign(preparedNft);
      const mintResult = await client.submitAndWait(signedNft.tx_blob);

      if ((mintResult.result.meta as any).TransactionResult !== 'tesSUCCESS') {
        throw new Error('NFT Minting failed. Could not permanently save settings.');
      }

      const txHash = (mintResult.result as any).hash;

      // Ensure local state updates immediately
      const update = (n: MasterNodeData) => n.id === node.id ? { ...n, rewardPercentage: newYield, depositFee: newDepositFee, withdrawalFee: newWithdrawalFee, connectionFee: newConnectionFee } : n;
      setMasterNodes(prev => prev.map(update));
      setGlobalMasterNodes(prev => prev.map(update));
      
      setPendingYieldValues(prev => {
        const next = { ...prev };
        delete next[node.id];
        return next;
      });
      setPendingDepositFeeValues(prev => {
        const next = { ...prev };
        delete next[node.id];
        return next;
      });
      setPendingWithdrawalFeeValues(prev => {
        const next = { ...prev };
        delete next[node.id];
        return next;
      });
      setPendingConnectionFeeValues(prev => {
        const next = { ...prev };
        delete next[node.id];
        return next;
      });

      addLog('master-node', `Updated Node Yield to ${newYield}%, Deposit Fee to ${newDepositFee}%, Withdrawal Fee to ${newWithdrawalFee}%, Connection Fee to ${newConnectionFee} AIR`, `TAXON 3004`, txHash);
      setTxModal({ isOpen: true, status: 'success', message: `Node settings permanently adjusted via NFT verification.`, txHash });
    } catch (e: any) {
      console.error(e);
      setTxModal({ isOpen: true, status: 'error', message: e.message || 'Settings update failed' });
    } finally {
      await client.disconnect();
    }
  };

  const handleClaimMasterNodeRewards = async (node: MasterNodeData, role: 'owner' | 'creator' | 'withdrawal' | 'user', withdrawalAmount?: string, confirmed = false) => {
    let amount = 0;
    if (role === 'owner') amount = node.ownerAccruedAir;
    else if (role === 'creator') amount = node.creatorAccruedAir;
    else if (role === 'withdrawal') amount = Number(withdrawalAmount || 0);
    else if (role === 'user') {
       const participation = activeWallet?.connectedNodes?.find(c => c.nodeId === node.id);
       amount = participation?.pendingRewards || 0;
    }

    if (!activeWallet || amount < 0.000001) return;

    if (role === 'user' && !confirmed) {
       setShowNodePayoutConfirm({ isOpen: true, node, amount });
       return;
    }

    // 5-minute cooldown check
    const COOLDOWN_MS = 5 * 60 * 1000;
    if (node.lastPayoutTime && Date.now() - node.lastPayoutTime < COOLDOWN_MS) {
       const remainingSec = Math.ceil((COOLDOWN_MS - (Date.now() - node.lastPayoutTime)) / 1000);
       const min = Math.floor(remainingSec / 60);
       const sec = remainingSec % 60;
       setTxModal({ isOpen: true, status: 'error', message: `Node Payout Cooldown: ${min}m ${sec}s remaining. Please wait for the ledger to stabilize.` });
       return;
    }

    if (role === 'withdrawal') {
       const participation = activeWallet.connectedNodes?.find(c => c.nodeId === node.id);
       const userInjected = participation?.injectedLiquidity ?? node.userInjectedLiquidity ?? 0;
       const userWithdrawn = participation?.withdrawnLiquidity ?? node.userWithdrawnLiquidity ?? 0;
       const userAvailable = Math.max(0, userInjected - userWithdrawn);

       if (amount > userAvailable) {
           setTxModal({ isOpen: true, status: 'error', message: `You can only withdraw up to your available injected liquidity (${userAvailable.toLocaleString()} AIR).` });
           return;
       }
    }
    
    if (role === 'withdrawal' && amount > Number(node.airBalance)) {
       setTxModal({ isOpen: true, status: 'error', message: "Node has insufficient liquidity for this withdrawal." });
       return;
    }
    
    // Find absolute seed - if passed node is from global list (redacted), try to find local version with seed
    const localNode = masterNodes.find(n => n.nodeAddress === node.nodeAddress);
    let seedToUse = node.seed || (localNode ? localNode.seed : '');
    const isCreator = activeWallet.address === node.creatorAddress;
    
    // Fee logic for withdrawal
    const isWithdrawal = role === 'withdrawal';
    const withdrawalFeePercent = (isWithdrawal && !isCreator) ? ((node.withdrawalFee || 0) / 100) : 0;
    const netAmount = amount * (1 - withdrawalFeePercent);
    const feeAmount = amount * withdrawalFeePercent;
    
    const userNetworkFee = role === 'user' ? amount * getCollectionFeeRate(activeWallet?.address) : 0;

    setTxModal({ isOpen: true, status: 'processing', message: `Processing ${role.toUpperCase()} payout...` });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      
      const userWallet = Wallet.fromSeed(activeWallet.seed);

      if (role === 'user' && userNetworkFee > 0) {
        setTxModal({ isOpen: true, status: 'processing', message: `Paying ${userNetworkFee.toFixed(4)} AIR Network Fee...` });
        const feeTx: any = {
            TransactionType: 'Payment',
            Account: userWallet.address,
            Destination: FEE_WALLET_ADDRESS,
            Amount: {
                currency: AIR_CURRENCY,
                issuer: AIR_ISSUER,
                value: userNetworkFee.toFixed(6)
            },
            Memos: [{
                Memo: {
                    MemoType: convertStringToHex('NODE_COLLECTION_FEE'),
                    MemoData: convertStringToHex(`NODE_ID:${node.id}`)
                }
            }]
        };

        const preparedFeeTx = await client.autofill(feeTx);
        const signedFeeTx = userWallet.sign(preparedFeeTx);
        const feeResult = await client.submitAndWait(signedFeeTx.tx_blob);

        if ((feeResult.result.meta as any).TransactionResult !== 'tesSUCCESS') {
            throw new Error(`Fee payment failed: ${(feeResult.result.meta as any).TransactionResult}. Make sure you have enough AIR in your wallet.`);
        }
        setTxModal({ isOpen: true, status: 'processing', message: 'Fee paid! Retrieving your Node Payout...' });
      }

      let nodeWallet;
      if (seedToUse) {
         nodeWallet = Wallet.fromSeed(seedToUse);
      } else {
         // Fallback to fee wallet for global node prototyping if seed is missing
         nodeWallet = feeSigner();
      }
      
      let destination = activeWallet.address;
      
      if (role === 'creator') {
        destination = node.creatorAddress;
      }
      
      // Perform real transaction on XRPL Mainnet
      const connection = activeWallet.connectedNodes?.find(c => c.nodeId === node.id);
      
      const tx: any = {
        TransactionType: 'Payment',
        Account: nodeWallet.address,
        Destination: destination,
        Amount: {
          currency: AIR_CURRENCY,
          issuer: AIR_ISSUER,
          value: netAmount.toFixed(6) // send net amount
        },
        Memos: connection ? [
          {
            Memo: {
              MemoType: convertStringToHex('NFT_VERIFIED_WITHDRAWAL'),
              MemoData: convertStringToHex(`NFT_ID:${connection.nftTokenId}|AMT:${netAmount.toFixed(6)}|TS:${Date.now()}`)
            }
          }
        ] : [
          {
            Memo: {
              MemoType: convertStringToHex('NODE_WITHDRAWAL'),
              MemoData: convertStringToHex(`AMT:${amount.toFixed(6)}|TS:${Date.now()}`)
            }
          }
        ]
      };

      const response = await client.submitAndWait(tx, { wallet: nodeWallet });

      if ((response.result.meta as any).TransactionResult === 'tesSUCCESS') {
        const txHash = response.result.hash || '';
        
        // Mint Receipt NFT for Withdrawal (Taxon 3003) if applicable
        if (role === 'withdrawal') {
          setTxModal({ isOpen: true, status: 'processing', message: 'Minting Withdrawal Receipt NFT (Taxon 3003)...' });
          try {
            const userWallet = Wallet.fromSeed(activeWallet!.seed);
            const nftMintTx: any = {
              TransactionType: 'NFTokenMint',
              Account: userWallet.address,
              NFTokenTaxon: 3003,
              Flags: 8,
              URI: convertStringToHex(JSON.stringify({
                type: 'MASTER_NODE_WITHDRAWAL',
                nodeId: node.id,
                amount: amount,
                timestamp: Date.now(),
                txHash: txHash
              }))
            };
            const preparedNft = await client.autofill(nftMintTx);
            const signedNft = userWallet.sign(preparedNft);
            await client.submitAndWait(signedNft.tx_blob);
          } catch (nftErr) {
            console.error('Failed to mint withdrawal receipt NFT:', nftErr);
          }
        }

        const logMsg = role === 'owner' ? `Master Node Reward Payout` :
                       role === 'creator' ? `Master Node Creator Royalty` :
                       role === 'user' ? `Master Node User Payout` :
                       `Master Node Liquidity Withdrawal`;
                       
        addLog('master-node', `${logMsg}: ${netAmount.toFixed(2)} AIR from ${node.name}`, `${netAmount.toFixed(2)} AIR`, txHash);
        if (feeAmount > 0) {
            addLog('master-node', `Node Withdrawal Fee Paid: ${feeAmount.toFixed(2)} AIR -> ${node.name}`, `${feeAmount.toFixed(2)} AIR`, txHash);
        }
        
        const update = (n: MasterNodeData) => {
          if (n.nodeAddress === node.nodeAddress) {
            if (role === 'owner') return { 
              ...n, 
              ownerAccruedAir: 0, 
              lastPayoutTime: Date.now(), 
              airBalance: (Number(n.airBalance) - amount).toString(),
              userCollectedRewards: (n.userCollectedRewards || 0) + amount
            };
            if (role === 'creator') return { ...n, creatorAccruedAir: 0, lastPayoutTime: Date.now(), airBalance: (Number(n.airBalance) - amount).toString() };
            if (role === 'user') return {
              ...n,
              lastPayoutTime: Date.now(),
              airBalance: (Number(n.airBalance) - amount).toString(),
              userCollectedRewards: (n.userCollectedRewards || 0) + amount
            };
            if (role === 'withdrawal') {
               return { 
                  ...n, 
                  lastPayoutTime: Date.now(),
                  airBalance: (Number(n.airBalance) - netAmount).toString(), // The node only loses the net amount sent; fee stays in node!
                  totalWithdrawals: (n.totalWithdrawals || 0) + amount,
                  userInjectedLiquidity: Math.max(0, (n.userInjectedLiquidity || 0) - amount),
                  userWithdrawnLiquidity: (n.userWithdrawnLiquidity || 0) + amount,
                  creatorAccruedAir: (n.creatorAccruedAir || 0) + feeAmount // Add fee to creator!
               };
            }
          }
          return n;
        };

        setMasterNodes(prev => prev.map(update));
        setGlobalMasterNodes(prev => prev.map(update));

        // Persist participation in wallet
        setWallets(prev => prev.map((w, i) => {
          if (i !== activeWalletIndex) return w;
          
          const nodes = w.connectedNodes || [];
          const exists = nodes.find(c => c.nodeId === node.id);
          
          let updatedNodes;
          if (exists) {
            updatedNodes = nodes.map(c => c.nodeId === node.id ? {
              ...c,
              collectedRewards: role === 'owner' || role === 'user' ? (c.collectedRewards || 0) + amount : c.collectedRewards,
              pendingRewards: role === 'user' ? 0 : c.pendingRewards,
              withdrawnLiquidity: role === 'withdrawal' ? (c.withdrawnLiquidity || 0) + amount : c.withdrawnLiquidity,
              injectedLiquidity: role === 'withdrawal' ? Math.max(0, (c.injectedLiquidity || 0) - amount) : c.injectedLiquidity
            } : c);
          } else if (role === 'withdrawal') {
            updatedNodes = [...nodes, {
              nodeId: node.id,
              nftTokenId: node.nftTokenId || '',
              injectedLiquidity: 0,
              withdrawnLiquidity: amount,
              collectedRewards: 0
            }];
          } else {
            updatedNodes = nodes;
          }
          
          return { ...w, connectedNodes: updatedNodes };
        }));
        
        setTxModal({ 
          isOpen: true, 
          status: 'success', 
          message: `${role.toUpperCase()} ${role === 'withdrawal' ? 'withdrawal' : 'payout'} successful! ${amount.toFixed(2)} AIR transferred on-chain.`,
          txHash: txHash
        });
        
        // Update local wallet balance if the current user received the funds
        if (role === 'owner' || role === 'withdrawal' || (role === 'creator' && node.creatorAddress === activeWallet.address)) {
          setWallets(prev => prev.map((w, i) => i === activeWalletIndex 
            ? { ...w, airBalance: (Number(w.airBalance || 0) + amount).toString() } 
            : w
          ));
        }
        
        addLog('swap', `${role.toUpperCase()}: ${amount.toFixed(2)} AIR from Node ${node.name}`, amount.toString(), txHash);
        refreshBalance(activeWalletIndex!);
      } else {
        throw new Error(`Transaction failed: ${(response.result.meta as any).TransactionResult}`);
      }
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: err instanceof Error ? err.message : 'Payout failed' });
    } finally {
      await client.disconnect();
    }
  };

  const handleDisconnectFromNode = async (node: MasterNodeData) => {
    if (!activeWallet || activeWalletIndex === null) return;
    
    // 1. Check if user has injected liquidity
    const participation = activeWallet.connectedNodes?.find(c => c.nodeId === node.id);
    const injected = participation?.injectedLiquidity || 0;
    
    if (injected > 0) {
      if (!window.confirm(`Warning: You have ${injected.toLocaleString()} AIR injected in this Master Node. Disconnecting now may complicate reward tracking. We strongly recommend withdrawing your AIR before disconnecting. Do you wish to proceed with disconnecting?`)) {
        return;
      }
    }

    setTxModal({ isOpen: true, status: 'processing', message: 'Finalizing participation and minting disconnect receipt NFT...' });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const userWallet = Wallet.fromSeed(activeWallet.seed);
      
      // 2. Mint NFT for data on disconnecting (Taxon 3001)
      const nftTx: any = {
        TransactionType: 'NFTokenMint',
        Account: userWallet.address,
        NFTokenTaxon: 3001,
        Flags: 8, // Transferrable
        URI: convertStringToHex(JSON.stringify({
          type: 'MASTER_NODE_DISCONNECT',
          nodeId: node.id,
          nodeAddress: node.nodeAddress,
          injectedLiquidity: injected,
          timestamp: Date.now(),
          version: '1.1'
        })),
        Memos: [
          {
            Memo: {
              MemoType: convertStringToHex('NODE_DISCONNECT'),
              MemoData: convertStringToHex(`NODE:${node.id}|AMT:${injected}|TS:${Date.now()}`)
            }
          }
        ]
      };
      
      const preparedNft = await client.autofill(nftTx);
      const signedNft = userWallet.sign(preparedNft);
      const resultNft = await client.submitAndWait(signedNft.tx_blob);
      
      if (resultNft.result.meta && typeof resultNft.result.meta !== 'string' && resultNft.result.meta.TransactionResult === 'tesSUCCESS') {
        const hash = resultNft.result.hash || '';
        
        // 3. Update state
        setConnectedNodeId(null);
        setWallets(prev => prev.map((w, i) => i === activeWalletIndex ? { ...w, connectedNodeId: undefined } : w));
        
        // Update node's streaming wallets
        const removeStreaming = (n: MasterNodeData) => {
          if (n.id === node.id) {
            return { 
              ...n, 
              streamingWallets: (n.streamingWallets || []).filter(addr => addr !== activeWallet.address),
              activeTerminals: Math.max(0, (n.activeTerminals || n.streamingWallets?.length || 0) - 1)
            };
          }
          return n;
        };
        setMasterNodes(prev => prev.map(removeStreaming));
        setGlobalMasterNodes(prev => prev.map(removeStreaming));

        addLog('master-node', `Disconnected from Master Node: ${node.name}`, injected.toString(), hash);
        setTxModal({ 
          isOpen: true, 
          status: 'success', 
          message: 'Disconnected successfully. On-chain participation receipt NFT has been minted to your account.', 
          txHash: hash 
        });
        
        refreshBalance(activeWalletIndex);
      } else {
        throw new Error('NFT Minting failed');
      }
    } catch (err: any) {
      console.error(err);
      setTxModal({ isOpen: true, status: 'error', message: err instanceof Error ? err.message : 'Failed to disconnect' });
    } finally {
      await client.disconnect();
    }
  };

  const handleTransferMasterNode = async (node: MasterNodeData, destination: string) => {
    if (!activeWallet) return;
    setTxModal({ isOpen: true, status: 'processing', message: `Initiating NFT Transfer Protocol for ${node.name}...` });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const wallet = wallets[activeWalletIndex!];
      const xrplWallet = Wallet.fromSeed(wallet.seed);
      
      if (node.nftTokenId) {
        const tx: any = {
           TransactionType: 'NFTokenCreateOffer',
           Account: xrplWallet.address,
           NFTokenID: node.nftTokenId,
           Amount: '0',
           Destination: destination,
           Flags: 1, // tfSellOffer
        };
        const prepared = await client.autofill(tx);
        const signed = xrplWallet.sign(prepared);
        const result = await client.submitAndWait(signed.tx_blob);
        
        if ((result.result.meta as any).TransactionResult === 'tesSUCCESS') {
           setMasterNodes(prev => prev.filter(n => n.id !== node.id));
           setGlobalMasterNodes(prev => prev.map(n => n.id === node.id ? { ...n, creatorAddress: destination } : n));
           addLog('system', `NFT Transfer Offer Created for ${destination}`);
           setTxModal({ isOpen: true, status: 'success', message: `NFT Transfer Offer Created! The recipient (${destination}) must now accept the offer on-chain to complete the migration.`, txHash: result.result.hash });
        } else {
           throw new Error('Offer creation failed');
        }
      } else {
        throw new Error('NFT Token ID not found for this node');
      }
    } catch (err: any) {
      setTxModal({ isOpen: true, status: 'error', message: err.message });
    } finally {
      await client.disconnect();
    }
  };

  const handleBurnMasterNode = async (node: MasterNodeData) => {
    if (!activeWallet) return;
    if (!window.confirm(`CRITICAL WARNING: You are about to burn the NFT identity for ${node.name}. This will permanently deactivate the node and destroy the associated liquidity bridge. This action CANNOT be undone. Proceed?`)) return;

    setTxModal({ isOpen: true, status: 'processing', message: `Executing NFT Burn Protocol...` });
    
    const client = new ChainClient(nodeUrl());
    try {
      await client.connect();
      const wallet = wallets[activeWalletIndex!];
      const xrplWallet = Wallet.fromSeed(wallet.seed);
      
      if (node.nftTokenId) {
        const tx: any = {
           TransactionType: 'NFTokenBurn',
           Account: xrplWallet.address,
           NFTokenID: node.nftTokenId,
        };
        const prepared = await client.autofill(tx);
        const signed = xrplWallet.sign(prepared);
        const result = await client.submitAndWait(signed.tx_blob);
        
        if ((result.result.meta as any).TransactionResult === 'tesSUCCESS') {
           setMasterNodes(prev => prev.filter(n => n.id !== node.id));
           setGlobalMasterNodes(prev => prev.filter(n => n.id !== node.id));
           addLog('system', `Master Node Decommissioned: ${node.name} (Burned)`);
           setTxModal({ isOpen: true, status: 'success', message: `Node identity has been permanently burned and purged from the global registry.`, txHash: result.result.hash });
        } else {
           throw new Error('Burn failed');
        }
      } else {
        throw new Error('NFT Token ID not found');
      }
    } catch (err: any) {
      setTxModal({ isOpen: true, status: 'error', message: err.message });
    } finally {
      await client.disconnect();
    }
  };

  const renderCompactMinerList = (minersList: MinerData[]) => (
    <div className="glass-card overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr data-air="" className="border-b border-white/10 text-[10px] uppercase tracking-widest text-slate-500">
            <th className="p-4 font-bold">Miner</th>
            <th className="p-4 font-bold">Status</th>
            <th className="p-4 font-bold">Type</th>
            <th className="p-4 font-bold">Speed</th>
            <th className="p-4 font-bold">Pending XRP</th>
            <th className="p-4 font-bold">Pending AIR</th>
            <th className="p-4 font-bold">Pending RLUSD</th>
            <th className="p-4 font-bold text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {minersList.map(miner => {
            const mSpeed = miner.minerType === 'oracle' ? 100 : (10 + miner.boostLevel + (miner.turboUntil && miner.turboUntil > Date.now() ? (miner.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (miner.nitroUntil && miner.nitroUntil > Date.now() ? (miner.nitroBonusMbps || 0) : 0) + (airBoost.active ? airBoost.bonusMbps : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0) + walletBoost);
            const totalSpeed = mSpeed + networkBonus;
            
            return (
              <tr key={miner.id} className="hover:bg-white/5 transition-colors">
                <td className="p-4">
                  <div className="flex items-center gap-3">
                    <div className={cn(
                      "w-8 h-8 rounded-lg flex items-center justify-center",
                      miner.status === 'active' ? "bg-blue-500/10 text-blue-400" : "bg-slate-500/10 text-slate-500"
                    )}>
                      {miner.minerType === 'air-node' ? <Server size={16} /> : <Cpu size={16} />}
                    </div>
                    <div>
                      <div className="font-bold text-white text-sm flex items-center gap-2">
                        {miner.name}
                        {miner.isFavorite && <Star size={10} className="fill-amber-400 text-amber-400" />}
                      </div>
                      <div className="text-[10px] text-slate-500">{miner.id.substring(0, 8)}...</div>
                    </div>
                  </div>
                </td>
                <td className="p-4">
                  <span className={cn(
                    "text-[10px] font-bold px-2 py-1 rounded-md uppercase tracking-widest",
                    miner.status === 'active' ? "bg-emerald-500/20 text-emerald-400" : 
                    miner.status === 'paused' ? "bg-amber-500/20 text-amber-400" : "bg-rose-500/20 text-rose-400"
                  )}>
                    {miner.status}
                  </span>
                </td>
                <td className="p-4">
                  <span className={cn(
                    "text-[10px] font-bold px-2 py-1 rounded-md uppercase tracking-widest",
                    miner.minerType === 'oracle' ? "bg-purple-500/20 text-purple-400" :
                    miner.minerType === 'air-node' ? "bg-cyan-500/20 text-cyan-400" : "bg-blue-500/20 text-blue-400"
                  )}>
                    {miner.minerType || 'platform'}
                  </span>
                </td>
                <td className="p-4">
                  <div className="text-sm font-black text-emerald-400">{totalSpeed.toFixed(1)} Mbps</div>
                </td>
                <td className="p-4">
                  <div className="text-sm font-black text-white">{miner.accumulatedXrp.toFixed(6)}</div>
                </td>
                <td className="p-4">
                  <div className="text-sm font-black text-emerald-400">{(miner.accumulatedAir || 0).toFixed(6)}</div>
                </td>
                <td className="p-4">
                  <div className="text-sm font-black text-blue-400">{(miner.accumulatedRlusd || 0).toFixed(6)}</div>
                </td>
                <td className="p-4 text-right">
                  <div className="flex items-center justify-end gap-2">
                    <button 
                      onClick={() => setMinerStatus(miner.id, miner.status === 'active' ? 'paused' : 'active')}
                      className={cn("p-1.5 rounded-lg transition-all", miner.status === 'active' ? "bg-amber-500/20 text-amber-400 hover:bg-amber-500/30" : "bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30")}
                      title={miner.status === 'active' ? "Pause" : "Start"}
                    >
                      {miner.status === 'active' ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                    </button>
                    <button 
                      onClick={() => collectRewards(miner.id, 'all')}
                      disabled={miner.accumulatedXrp < 0.000001 && (miner.accumulatedAir || 0) < 0.000001 && (miner.accumulatedRlusd || 0) < 0.000001}
                      className="p-1.5 rounded-lg bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      title="Collect All"
                    >
                      <Coins size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const renderMasterNodeCard = (node: MasterNodeData, isGlobal = false) => {
    const isOwner = activeWallet?.address === node.creatorAddress;
    const isCreator = activeWallet?.address === node.creatorAddress;
    const isActive = node.status === 'active';
    const airBalanceNum = Number(node.airBalance);
    const activeTab = activeNodeCardTabs[node.id] || 'overview';

    // Merge participation from current wallet
    const participation = activeWallet?.connectedNodes?.find(c => c.nodeId === node.id);
    const userInjected = participation?.injectedLiquidity ?? node.userInjectedLiquidity ?? 0;
    const userWithdrawn = participation?.withdrawnLiquidity ?? node.userWithdrawnLiquidity ?? 0;
    const userCollected = participation?.collectedRewards ?? node.userCollectedRewards ?? 0;

    const setCardTab = (tab: 'overview' | 'settings' | 'estimates' | 'liquidity' | 'activity' | 'connections') => {
      setActiveNodeCardTabs(prev => ({ ...prev, [node.id]: tab }));
      if (tab === 'activity' && (!nodeActivityHistory[node.id] || nodeActivityHistory[node.id].transactions.length === 0)) {
        fetchNodeActivityForCard(node.nodeAddress, node.id);
      }
    };

    return (
      <div key={`${node.nodeAddress}-${isGlobal ? 'global' : 'local'}`} className={cn(
        "glass-card overflow-hidden group flex flex-col border-white/10 relative transition-all min-h-[600px] xl:col-span-2",
        isActive 
          ? "border-emerald-500/40 shadow-[0_0_50px_rgba(16,185,129,0.15)] active-mining-card" 
          : "opacity-75 grayscale-[0.5]"
      )}>
        {/* Status indicator */}
        <div className="absolute top-6 right-6 flex items-center gap-3 z-20">
          {connectedNodeId === node.id && (
             <div className="flex items-center gap-2 px-3 py-1 bg-emerald-500/20 rounded-full border border-emerald-500/30 shadow-[0_0_15px_rgba(16,185,129,0.2)]">
                <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-[10px] font-black text-emerald-400 uppercase tracking-widest">Connected</span>
             </div>
          )}
          {isActive ? (
            <div className="flex items-center gap-2">
              <div className="flex gap-0.5">
                {[1,2,3,4].map(idx => (
                  <motion.div 
                    key={idx}
                    animate={{ height: [4, 12, 4] }}
                    transition={{ duration: 0.6, repeat: Infinity, delay: idx * 0.1 }}
                    className="w-0.5 bg-emerald-500 rounded-full"
                  />
                ))}
              </div>
              <span className="text-[10px] font-black text-emerald-400 uppercase tracking-widest bg-emerald-500/10 px-2 py-1 rounded-md border border-emerald-500/20">Active Node</span>
            </div>
          ) : (
             <span className="text-[10px] font-black text-rose-400 uppercase tracking-widest bg-rose-500/10 px-2 py-1 rounded-md border border-rose-500/20">Offline</span>
          )}
        </div>

        {/* Card Header */}
        <div className="p-6 pb-0">
          <div className="flex items-start gap-4 mb-6">
            <div className={cn(
              "w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 transition-all duration-500",
              isActive ? "bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/30" : "bg-slate-800 text-slate-500"
            )}>
              <Globe size={28} className={isActive ? "animate-[spin_15s_linear_infinite]" : ""} />
            </div>
            <div className="min-w-0 flex-1">
              <h4 className="text-xl font-black text-white truncate uppercase tracking-tight leading-none mb-2">{node.name}</h4>
              <div className="flex items-center gap-2">
                <code className="text-[10px] text-slate-500 font-mono truncate">{node.nodeAddress}</code>
                <button 
                  onClick={() => {
                    navigator.clipboard.writeText(displayAddress(node.nodeAddress));
                    addLog('system', 'Copied Node Address');
                  }}
                  className="text-slate-600 hover:text-white transition-colors"
                >
                  <Copy size={12} />
                </button>
              </div>
              {node.nftTokenId && (
                <div className="flex flex-col gap-0.5 mt-1 opacity-70">
                  <div className="flex items-center gap-2">
                    <span className="text-[8px] font-bold text-slate-500 uppercase tracking-tighter">Taxon 3000 Identity:</span>
                    <code className="text-[8px] text-blue-500/80 font-mono items-center truncate">{node.nftTokenId}</code>
                  </div>
                  <div className="flex items-center gap-2">
                     <span className="text-[8px] font-bold text-slate-500 uppercase tracking-tighter">Taxon 3004 Config:</span>
                     <span className="text-[8px] font-bold text-emerald-500 uppercase">Registered / Active</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Sub Tab Navigation */}
          <div className="flex gap-1 p-1 bg-black/40 rounded-xl border border-white/5 mb-6 overflow-x-auto scrollbar-hide">
            {(['overview', 'settings', 'estimates', 'liquidity', 'connections', 'activity'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setCardTab(t)}
                className={cn(
                  "px-3 py-2 rounded-lg text-[9px] font-bold uppercase tracking-wider transition-all whitespace-nowrap",
                  activeTab === t ? "bg-emerald-500/10 text-emerald-400 shadow-sm ring-1 ring-emerald-500/20" : "text-slate-500 hover:text-slate-300"
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Performance Bar (Only when active) */}
        <AnimatePresence>
          {isActive && (
            <motion.div 
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 6, opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="px-6 mb-2"
            >
              <div className="w-full h-full bg-white/5 rounded-full overflow-hidden relative">
                <motion.div 
                  initial={{ x: "-100%" }}
                  animate={{ x: "100%" }}
                  transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
                  className="absolute inset-0 w-1/3 h-full bg-gradient-to-r from-transparent via-emerald-400 to-transparent"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Tab Content */}
        <div className="px-6 flex-1 h-auto pb-6">
          {activeTab === 'overview' && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
              {/* Liquidity Highlight */}
              <div className="p-5 bg-gradient-to-br from-emerald-500/20 via-emerald-500/5 to-transparent rounded-2xl border border-emerald-500/30 relative overflow-hidden group">
                <div className="absolute right-[-20px] bottom-[-20px] opacity-10 group-hover:opacity-20 transition-opacity">
                  <Droplets size={80} className="text-emerald-500" />
                </div>
                <div className="relative z-10">
                  <div className="flex items-center gap-2 mb-2">
                    <Droplets size={14} className="text-emerald-400" />
                    <span className="text-[10px] font-black text-emerald-400 uppercase tracking-widest glow-text-emerald">Node Liquidity Engine</span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <div className="text-3xl font-black text-white tracking-tighter tabular-nums">{Number(node.airBalance).toLocaleString()}</div>
                    <div data-air="" className="text-xs font-bold text-emerald-500 uppercase">AIR</div>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-4">
                    <div className="space-y-1">
                      <div className="text-[8px] font-bold text-slate-500 uppercase tracking-widest">Active Reserve</div>
                      <div className="text-sm font-black text-white">{Number(node.airBalance).toLocaleString()} <span data-air="" className="text-[8px] text-slate-600">AIR</span></div>
                    </div>
                    <div className="space-y-1 text-center border-x border-white/5">
                      <div className="text-[8px] font-bold text-slate-500 uppercase tracking-widest">Base Yield</div>
                      <div className="text-sm font-black text-blue-400">{node.rewardPercentage}%</div>
                    </div>
                    <div className="space-y-1 text-right">
                      <div className="text-[8px] font-bold text-slate-500 uppercase tracking-widest">Growth 24h</div>
                      <div className="text-sm font-black text-emerald-400">+{((Math.random() * 5)).toFixed(2)}%</div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-4 bg-emerald-500/10 rounded-2xl border border-emerald-500/20 group-hover:bg-emerald-500/15 transition-all">
                  <div className="flex items-center justify-between mb-1">
                    <div data-air="" className="text-[8px] font-bold text-emerald-400 uppercase tracking-widest">AIR Balance</div>
                    <Coins size={10} className="text-emerald-500" />
                  </div>
                  <div className="text-xl font-black text-white">{Number(node.airBalance).toLocaleString()}</div>
                  <div className="h-1 w-full bg-white/5 rounded-full mt-2 overflow-hidden">
                    <motion.div 
                      className="h-full bg-emerald-500" 
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(100, (Number(node.airBalance) / 10000000) * 100)}%` }}
                    />
                  </div>
                </div>
                {connectedNodeId === node.id ? (
                  <div className="p-4 bg-blue-500/10 rounded-2xl border border-blue-500/20 shadow-[0_0_20px_rgba(59,130,246,0.1)] relative overflow-hidden group/rewards">
                    <motion.div 
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-500/50"
                      animate={{ scaleX: [0, 1] }}
                      transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                    />
                    <div className="flex items-center justify-between mb-1">
                      <div className="text-[8px] font-bold text-blue-400 uppercase tracking-widest">Your Earnings</div>
                      <Zap size={10} className="text-blue-500 animate-pulse" />
                    </div>
                    <div className="flex justify-between items-end mt-1">
                      <div>
                        <div className="text-xl font-black text-white flex items-baseline gap-1">
                          {(participation?.pendingRewards || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          <span data-air="" className="text-[8px] text-blue-500/60 uppercase">AIR</span>
                        </div>
                        <div className="text-[7px] text-blue-400/60 font-bold uppercase mt-1 flex items-center gap-1">
                          <motion.span 
                            animate={{ opacity: [1, 0.4, 1] }} 
                            transition={{ duration: 0.8, repeat: Infinity }}
                            className="w-1 h-1 bg-blue-400 rounded-full"
                          />
                          Streaming Active
                        </div>
                      </div>
                      <button
                        onClick={() => handleClaimMasterNodeRewards(node, 'user')}
                        disabled={!participation?.pendingRewards || participation.pendingRewards <= 0 || (!!node.lastPayoutTime && Date.now() - node.lastPayoutTime < 5 * 60 * 1000)}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 border-none shadow-[0_0_10px_rgba(37,99,235,0.4)] text-[9px] font-black uppercase text-white hover:bg-blue-500 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                      >
                        <Plus size={10} /> Collect
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 bg-rose-500/10 rounded-2xl border border-rose-500/20">
                    <div className="flex items-center justify-between mb-1">
                      <div className="text-[8px] font-bold text-rose-400 uppercase tracking-widest">Global Outflow</div>
                      <ArrowUpRight size={10} className="text-rose-500" />
                    </div>
                    <div className="text-xl font-black text-white">{node.totalDistributedAir.toLocaleString()}</div>
                    <div className="text-[7px] text-rose-500/60 font-bold uppercase mt-1 tracking-tighter">Total Rewards Dispersed</div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-white/5 rounded-xl border border-white/5 hover:border-emerald-500/30 transition-all">
                  <div className="text-[7px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">Protocol Deposits</div>
                  <div className="text-sm font-black text-white">{(node.totalDeposits || 0).toLocaleString()} <span data-air="" className="text-[10px] text-slate-600">AIR</span></div>
                  <div className="text-[7px] text-emerald-500/50 mt-1">Injected AIR Depth</div>
                </div>
                <div className="p-3 bg-white/5 rounded-xl border border-white/5 hover:border-rose-500/30 transition-all">
                  <div className="text-[7px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">System Withdrawals</div>
                  <div className="text-sm font-black text-white">{(node.totalWithdrawals || 0).toLocaleString()} <span data-air="" className="text-[10px] text-slate-600">AIR</span></div>
                  <div className="text-[7px] text-rose-500/50 mt-1">Claimed Liquidity</div>
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-3 mt-3">
                <div className="p-3 bg-white/5 rounded-xl border border-white/5 hover:border-blue-500/30 transition-all">
                  <div className="text-[7px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">Total Connections</div>
                  <div className="text-sm font-black text-white">{node.totalConnections || node.streamingWallets?.length || 0} <span className="text-[10px] text-slate-600">ID NFTs</span></div>
                  <div className="text-[7px] text-blue-500/50 mt-1">Initiated Connections</div>
                </div>
                <div className="p-3 bg-white/5 rounded-xl border border-white/5 hover:border-purple-500/30 transition-all">
                  <div className="text-[7px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">Active Terminals</div>
                  <div className="text-sm font-black text-white">{node.activeTerminals || node.streamingWallets?.length || 0} <span className="text-[10px] text-slate-600">Wallets</span></div>
                  <div className="text-[7px] text-purple-500/50 mt-1">Streaming Rewards</div>
                </div>
              </div>

              <div className="space-y-2 p-4 bg-black/40 rounded-2xl border border-white/5">
                <div className="flex justify-between items-center py-1.5 border-b border-white/5">
                  <div className="flex items-center gap-2">
                    <Users size={12} className="text-emerald-400" />
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Active Terminals</span>
                  </div>
                  <span className="text-[10px] font-mono text-white font-bold">{node.activeTerminals || 0} <span className="text-slate-600">IDs</span></span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-white/5">
                  <div className="flex items-center gap-2">
                    <Database size={12} className="text-purple-400" />
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">XRPL Liquidity Pool</span>
                  </div>
                  <span className="text-[10px] font-mono text-white font-bold">{(Number(node.totalInjectedLiquidity || 0) / 1000).toFixed(1)}K <span data-air="" className="text-slate-600">AIR</span></span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-white/5">
                  <div className="flex items-center gap-2">
                    <Award size={12} className="text-blue-400" />
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Creator Earnings</span>
                  </div>
                  <span className="text-[10px] font-mono text-white font-bold">{node.creatorAccruedAir.toLocaleString()} <span data-air="" className="text-slate-600">AIR</span></span>
                </div>
                <div className="flex justify-between items-center py-1.5">
                  <div className="flex items-center gap-2">
                    <TrendingUp size={12} className="text-emerald-500" />
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Node Uptime</span>
                  </div>
                  <span className="text-[10px] font-mono text-emerald-400 font-bold">{isActive ? '99.9%' : '0.0%'} <span className="text-slate-600">CORE</span></span>
                </div>
              </div>

              {/* Epoch Progress */}
              <div className="pt-2 space-y-2">
                <div className="flex justify-between items-center text-[9px] font-bold uppercase tracking-widest text-slate-500">
                  <span className="flex items-center gap-1"><Clock size={10} /> Syncing Epoch</span>
                  <span className="text-emerald-400 font-black">{node.lastPayoutTime ? 'UPDATING' : 'READY'}</span>
                </div>
                <div className="h-2 w-full bg-white/5 rounded-full overflow-hidden p-0.5">
                  <motion.div 
                    className="h-full bg-emerald-500 shadow-[0_0_15px_rgba(16,185,129,0.5)] rounded-full" 
                    animate={{ width: node.lastPayoutTime ? `${Math.min(100, ((Date.now() - node.lastPayoutTime) / (24 * 60 * 60 * 1000)) * 100)}%` : '100%' }}
                  />
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'settings' && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
              {!isGlobal && isCreator ? (
                <>
                  <div className="p-4 bg-purple-500/5 rounded-2xl border border-purple-500/20">
                    <h5 className="text-[10px] font-bold text-purple-400 uppercase tracking-widest mb-3 flex items-center gap-2">
                      <Shield size={12} /> Security Keys
                    </h5>
                    <div className="flex items-center justify-between text-[10px] font-mono text-purple-200 bg-black/40 p-3 rounded-xl border border-white/5">
                      <span>{visibleNodeSeeds.has(node.id) ? node.seed : '•'.repeat(24)}</span>
                      <button 
                        onClick={() => {
                          const newVisible = new Set(visibleNodeSeeds);
                          if (newVisible.has(node.id)) newVisible.delete(node.id);
                          else newVisible.add(node.id);
                          setVisibleNodeSeeds(newVisible);
                        }}
                        className="text-purple-400 hover:text-white"
                      >
                        {visibleNodeSeeds.has(node.id) ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-4">
                     <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white uppercase tracking-tight">Node Operation</span>
                        <button 
                          onClick={() => handleToggleNodeStatus(node)}
                          className={cn(
                            "px-6 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all active:scale-95 flex items-center gap-2",
                            isActive 
                              ? "bg-rose-500/10 text-rose-400 border border-rose-500/20" 
                              : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          )}
                        >
                          {isActive ? <Square size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
                          {isActive ? 'SHUTDOWN' : 'ACTIVATE'}
                        </button>
                     </div>
                     
                     <div className="p-4 bg-white/5 rounded-2xl border border-white/5 space-y-4">
                        <div className="space-y-2">
                           <div className="flex justify-between items-center">
                             <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Adjust Yield %</span>
                             <span className="text-xs font-black text-white">{pendingYieldValues[node.id] !== undefined ? pendingYieldValues[node.id] : node.rewardPercentage}%</span>
                           </div>
                           <input 
                              type="range" 
                              min="1" 
                              max="10000" 
                              value={pendingYieldValues[node.id] !== undefined ? pendingYieldValues[node.id] : node.rewardPercentage}
                              onChange={(e) => setPendingYieldValues(prev => ({ ...prev, [node.id]: Number(e.target.value) }))}
                              className="w-full accent-blue-500 h-1 bg-white/10 rounded-lg appearance-none cursor-pointer mb-2"
                           />
                        </div>
                        
                        <div className="space-y-2">
                           <div className="flex justify-between items-center">
                             <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Adjust Deposit Fee %</span>
                             <span className="text-xs font-black text-white">{pendingDepositFeeValues[node.id] !== undefined ? pendingDepositFeeValues[node.id] : (node.depositFee || 0)}%</span>
                           </div>
                           <input 
                              type="range" 
                              min="0" 
                              max="100" 
                              value={pendingDepositFeeValues[node.id] !== undefined ? pendingDepositFeeValues[node.id] : (node.depositFee || 0)}
                              onChange={(e) => setPendingDepositFeeValues(prev => ({ ...prev, [node.id]: Number(e.target.value) }))}
                              className="w-full accent-emerald-500 h-1 bg-white/10 rounded-lg appearance-none cursor-pointer mb-2"
                           />
                        </div>

                        <div className="space-y-2">
                           <div className="flex justify-between items-center">
                             <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Adjust Withdrawal Fee %</span>
                             <span className="text-xs font-black text-white">{pendingWithdrawalFeeValues[node.id] !== undefined ? pendingWithdrawalFeeValues[node.id] : (node.withdrawalFee || 0)}%</span>
                           </div>
                           <input 
                              type="range" 
                              min="0" 
                              max="100" 
                              value={pendingWithdrawalFeeValues[node.id] !== undefined ? pendingWithdrawalFeeValues[node.id] : (node.withdrawalFee || 0)}
                              onChange={(e) => setPendingWithdrawalFeeValues(prev => ({ ...prev, [node.id]: Number(e.target.value) }))}
                              className="w-full accent-rose-500 h-1 bg-white/10 rounded-lg appearance-none cursor-pointer mb-2"
                           />
                        </div>

                        <div className="space-y-2">
                           <div className="flex justify-between items-center">
                             <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Adjust Connection Fee (AIR)</span>
                             <span className="text-xs font-black text-white">{pendingConnectionFeeValues[node.id] !== undefined ? pendingConnectionFeeValues[node.id] : (node.connectionFee || 0)} AIR</span>
                           </div>
                           <input 
                              type="number" 
                              min="0" 
                              value={pendingConnectionFeeValues[node.id] !== undefined ? pendingConnectionFeeValues[node.id] : (node.connectionFee || 0)}
                              onChange={(e) => setPendingConnectionFeeValues(prev => ({ ...prev, [node.id]: Number(e.target.value) }))}
                              className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-white focus:outline-none focus:border-amber-500/50 transition-all font-mono text-sm"
                           />
                        </div>

                        {(
                          (pendingYieldValues[node.id] !== undefined && pendingYieldValues[node.id] !== node.rewardPercentage) ||
                          (pendingDepositFeeValues[node.id] !== undefined && pendingDepositFeeValues[node.id] !== (node.depositFee || 0)) ||
                          (pendingWithdrawalFeeValues[node.id] !== undefined && pendingWithdrawalFeeValues[node.id] !== (node.withdrawalFee || 0)) ||
                          (pendingConnectionFeeValues[node.id] !== undefined && pendingConnectionFeeValues[node.id] !== (node.connectionFee || 0))
                        ) && (
                          <button
                             onClick={() => handleUpdateNodeSettings(
                               node, 
                               pendingYieldValues[node.id] !== undefined ? pendingYieldValues[node.id] : node.rewardPercentage,
                               pendingDepositFeeValues[node.id] !== undefined ? pendingDepositFeeValues[node.id] : (node.depositFee || 0),
                               pendingWithdrawalFeeValues[node.id] !== undefined ? pendingWithdrawalFeeValues[node.id] : (node.withdrawalFee || 0),
                               pendingConnectionFeeValues[node.id] !== undefined ? pendingConnectionFeeValues[node.id] : (node.connectionFee || 0)
                             )}
                             className="w-full py-3 bg-purple-500/20 text-purple-400 border border-purple-500/30 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-purple-500/30 transition-all flex justify-center items-center gap-2 shadow-[0_0_15px_rgba(168,85,247,0.1)] mt-2"
                          >
                             <Shield size={12} fill="currentColor" /> SAVE SETTINGS (MINT NFT)
                          </button>
                        )}
                      <div className="pt-4 grid grid-cols-2 gap-3 border-t border-white/5 mt-2">
                        <button 
                          onClick={() => {
                            const target = prompt("Enter destination wallet address (XRP Ledger):");
                            if (target && target.startsWith('r')) {
                              handleTransferMasterNode(node, target);
                            }
                          }}
                          className="py-3 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-500/20 transition-all flex items-center justify-center gap-2"
                        >
                          <Send size={12} /> TRANSFER
                        </button>
                        <button 
                          onClick={() => {
                            handleBurnMasterNode(node);
                          }}
                          className="py-3 bg-rose-500/10 text-rose-400 border border-rose-500/20 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-rose-500/20 transition-all flex items-center justify-center gap-2"
                        >
                          <Flame size={12} fill="currentColor" /> BURN NFT
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-12 text-center">
                   <Lock size={32} className="mx-auto mb-4 text-slate-700" />
                   <p className="text-xs text-slate-500 uppercase font-black tracking-widest leading-loose">
                     Access Restricted<br/>
                     <span className="text-[10px] text-slate-700 font-normal">Only node creators can modify these protocols.</span>
                   </p>
                </div>
              )}
            </motion.div>
          )}

          {activeTab === 'liquidity' && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
              <div className="grid grid-cols-1 gap-4">
                <div className="p-5 bg-emerald-500/5 rounded-2xl border border-emerald-500/10">
                  <div className="flex items-center justify-between mb-2">
                    <div className="text-[9px] font-bold text-emerald-500 uppercase tracking-widest">Node Liquidity Depth</div>
                    <Droplets size={14} className="text-emerald-400" />
                  </div>
                  <div className="text-3xl font-black text-white leading-none break-all">
                    {airBalanceNum.toLocaleString()} <span data-air="" className="text-xs text-slate-600">AIR</span>
                  </div>
                  <div className="flex items-center gap-4 mt-3">
                    <div className="text-[9px] text-slate-500 font-mono">Total Injected: <span className="text-emerald-400">{Number(node.totalInjectedLiquidity || 0).toLocaleString()}</span></div>
                    <div className="text-[9px] text-slate-500 font-mono">Utilization: <span className="text-blue-400">{((node.totalDistributedAir / (Number(node.totalInjectedLiquidity) || 1)) * 100).toFixed(2)}%</span></div>
                  </div>
                </div>
              </div>

              <div className="glass-card p-5 bg-emerald-500/[0.02] border-emerald-500/10 hover:border-emerald-500/20 transition-all relative">
                {activeWallet?.connectedNodes?.some(c => c.nodeId === node.id) && (
                  <div className="absolute top-4 right-4 flex items-center gap-1.5 px-2 py-0.5 bg-blue-500/10 rounded border border-blue-500/20 text-[7px] font-black text-blue-400 uppercase tracking-widest">
                    <ShieldCheck size={10} /> Verifying via NFT
                  </div>
                )}
                <h6 className="text-[10px] font-black text-emerald-500 uppercase tracking-widest mb-4 flex items-center justify-between">
                  My Participation
                  <div className="h-0.5 flex-1 bg-emerald-500/10 mx-4" />
                </h6>
                <div className="grid grid-cols-2 gap-y-4">
                  <div>
                    <div className="text-[8px] font-bold text-slate-600 uppercase tracking-widest">Funds Injected</div>
                    <div className="text-lg font-black text-emerald-400">+{userInjected.toLocaleString()}</div>
                    <div className="text-[7px] text-slate-700 font-bold uppercase tracking-tight">Active Contributions</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[8px] font-bold text-slate-600 uppercase tracking-widest">Funds Removed</div>
                    <div className="text-lg font-black text-rose-400">-{userWithdrawn.toLocaleString()}</div>
                    <div className="text-[7px] text-slate-700 font-bold uppercase tracking-tight">System Exits</div>
                  </div>
                  <div>
                    <div className="text-[8px] font-bold text-slate-600 uppercase tracking-widest">Net Revenue</div>
                    <div className="text-lg font-black text-blue-400">{userCollected.toLocaleString()}</div>
                    <div className="text-[7px] text-slate-700 font-bold uppercase tracking-tight">Claimed AIR Tokens</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[8px] font-bold text-slate-600 uppercase tracking-widest">Yield Share</div>
                    <div className="text-lg font-black text-emerald-400">
                      {node.totalInjectedLiquidity && Number(node.totalInjectedLiquidity) > 0 
                        ? (50 / (node.activeTerminals || 1) + (userInjected / Number(node.totalInjectedLiquidity)) * 50).toFixed(2) 
                        : (100 / (node.activeTerminals || 1)).toFixed(2)}%
                    </div>
                    <div className="text-[7px] text-slate-700 font-bold uppercase tracking-tight">Active Rewards %</div>
                  </div>
                  <div>
                    <div className="text-[8px] font-bold text-slate-600 uppercase tracking-widest">Active Equity</div>
                    <div className="text-lg font-black text-white">{(userInjected - userWithdrawn).toLocaleString()}</div>
                    <div className="text-[7px] text-slate-700 font-bold uppercase tracking-tight">Live Stake Volume</div>
                  </div>
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-3">
                <button 
                  onClick={() => {
                    const amount = prompt("Enter AIR amount to inject:", "10000");
                    if (amount && !isNaN(Number(amount))) handleFundNode(node, amount);
                  }}
                  className="py-4 bg-emerald-500 text-black rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-400 transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-95"
                >
                  <Plus size={14} /> INJECT LIQUIDITY
                </button>
                <button 
                  onClick={(e) => {
                    e.stopPropagation();
                    const available = Math.max(0, userInjected - userWithdrawn);
                    const amount = prompt(`Enter AIR amount to withdraw (Max: ${available}):`, available.toString());
                    if (amount && !isNaN(Number(amount))) handleClaimMasterNodeRewards(node, 'withdrawal', amount);
                  }}
                  disabled={!userInjected || userInjected <= 0 || (!!node.lastPayoutTime && Date.now() - node.lastPayoutTime < 5 * 60 * 1000)}
                  className="py-4 bg-white/5 text-slate-300 border border-white/10 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-white/10 transition-all flex items-center justify-center gap-2 disabled:opacity-20 active:scale-95"
                >
                  <ArrowDown size={14} /> {node.lastPayoutTime && Date.now() - node.lastPayoutTime < 5 * 60 * 1000 
                    ? `WAIT ${Math.ceil((5 * 60 * 1000 - (Date.now() - node.lastPayoutTime)) / 1000)}s` 
                    : 'EXIT POOL'}
                </button>
              </div>
            </motion.div>
          )}

          {activeTab === 'connections' && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
              <div className="p-5 bg-emerald-500/5 rounded-2xl border border-emerald-500/10">
                <div className="flex items-center justify-between mb-5">
                  <div className="text-[10px] font-black text-emerald-400 uppercase tracking-widest flex items-center gap-2">
                    <Shield size={12} className="text-emerald-500" /> Active Registry
                  </div>
                  <div className="flex items-center gap-2">
                     <span className="text-[8px] font-black text-slate-600 uppercase">{node.streamingWallets?.length || 0} CONNECTED</span>
                     <div className="px-2 py-0.5 bg-emerald-500/10 rounded text-[8px] font-bold text-emerald-500 animate-pulse border border-emerald-500/20">LIVE STREAM</div>
                  </div>
                </div>
                
                {node.streamingWallets && node.streamingWallets.length > 0 ? (
                  <div className="space-y-3">
                    {node.streamingWallets.map((addr, i) => (
                      <div key={i} className="flex items-center justify-between p-4 bg-black/40 rounded-xl border border-white/5 group/wallet hover:border-emerald-500/30 transition-all">
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400 text-xs font-black border border-emerald-500/20 group-hover/wallet:emerald-gradient group-hover/wallet:text-black transition-all">
                            {i + 1}
                          </div>
                          <div>
                            <div className="text-[10px] font-mono text-white tracking-widest flex items-center gap-2">
                               {addr.slice(0, 8)}...{addr.slice(-6)}
                               <Copy size={10} className="text-slate-600 cursor-pointer hover:text-white" />
                            </div>
                            <div className="flex items-center gap-2 mt-0.5">
                              <div className="text-[8px] text-slate-500 font-bold uppercase tracking-widest">
                                 NFT LINKED <span className="text-emerald-600">•</span> STREAMING ACTIVE
                              </div>
                              <span className="text-[8px] px-1 bg-blue-500/10 text-blue-400 rounded border border-blue-500/20 font-bold">LEGACY v1</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-6">
                          <div className="hidden sm:flex flex-col items-end">
                             <div className="text-[9px] font-black text-emerald-400">{(Math.random() * 20 + 10).toFixed(0)}ms</div>
                             <div className="text-[7px] text-slate-700 font-bold uppercase">LATENCY</div>
                          </div>
                          <div className="text-right">
                             <div className="text-[10px] font-black text-emerald-400">{(Math.random() * 5 + 2).toFixed(2)} Mbps</div>
                             <div className="text-[7px] text-slate-700 font-bold uppercase text-right">SYNC RATE</div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-20 text-center opacity-30 border-2 border-dashed border-white/5 rounded-2xl">
                    <Users size={32} className="mx-auto mb-4 text-emerald-500/50" />
                    <span className="text-[10px] font-black uppercase tracking-widest block mb-1">Waiting for Connections</span>
                    <span className="text-[8px] text-slate-500 font-bold uppercase">No active NFT listeners found in registry</span>
                  </div>
                )}
              </div>
              
              <div className="p-5 bg-blue-500/5 rounded-2xl border border-blue-500/10 text-[10px] text-blue-300 leading-relaxed font-medium flex items-start gap-3">
                <Info size={16} className="shrink-0 opacity-70 mt-0.5" />
                <p>
                   Registration Ledger: Every wallet in this list is cryptographically linked to the node via an **Activation NFT (Taxon 3000)**. Rewards are streamed proportionally based on the node's yield settings and global participation volume.
                </p>
              </div>
            </motion.div>
          )}

          {activeTab === 'estimates' && (() => {
            const nodeBalance = Number(node.airBalance || 0);
            const apyFactor = (node.rewardPercentage || 25) / 100;
            const totalYieldPerSec = (nodeBalance * apyFactor) / 31536000;
            const protocolYieldDaily = totalYieldPerSec * 86400;
            
            const ownerDaily = protocolYieldDaily * 0.5;
            const creatorDaily = protocolYieldDaily * 0.05;
            const activeTerms = Math.max(1, node.activeTerminals || node.streamingWallets?.length || 1);
            const baseMinerShareDaily = (protocolYieldDaily * 0.5) / activeTerms;

            return (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
                <div className="p-5 bg-white/5 rounded-2xl border border-white/10">
                  <h4 className="text-[10px] font-black text-white uppercase tracking-widest mb-4 flex items-center gap-2">
                    <Calculator size={14} className="text-blue-400" /> Real-Time Yield Estimates
                  </h4>
                  <div className="space-y-4">
                    <div className="flex justify-between items-center py-2 border-b border-white/5">
                      <span className="text-[10px] text-slate-400 uppercase tracking-widest font-bold">Node Total Yield (Daily)</span>
                      <span className="text-xs font-black text-white glow-text">{protocolYieldDaily.toLocaleString(undefined, {maximumFractionDigits: 2})} AIR</span>
                    </div>
                    
                    <div className="flex justify-between items-center py-2 border-b border-white/5">
                      <span className="text-[10px] text-slate-400 uppercase tracking-widest font-bold flex items-center gap-1.5"><TrendingUp size={10} className="text-emerald-500" /> Owner Premium (100%)</span>
                      <span className="text-xs font-black text-emerald-400">{ownerDaily.toLocaleString(undefined, {maximumFractionDigits: 2})} AIR/day</span>
                    </div>

                    <div className="flex justify-between items-center py-2 border-b border-white/5">
                      <span className="text-[10px] text-slate-400 uppercase tracking-widest font-bold flex items-center gap-1.5"><Shield size={10} className="text-emerald-500" /> Miner Base Share</span>
                      <span className="text-xs font-black text-emerald-400">{baseMinerShareDaily.toLocaleString(undefined, {maximumFractionDigits: 2})} AIR/day</span>
                    </div>

                    <div className="flex justify-between items-center py-2">
                      <span className="text-[10px] text-slate-400 uppercase tracking-widest font-bold flex items-center gap-1.5"><Award size={10} className="text-purple-500" /> Creator Perpetual (5%)</span>
                      <span className="text-xs font-black text-purple-400">{creatorDaily.toLocaleString(undefined, {maximumFractionDigits: 2})} AIR/day</span>
                    </div>
                  </div>
                </div>
                
                <div className="p-4 bg-blue-500/10 rounded-2xl border border-blue-500/20 flex gap-3 text-left">
                  <Info size={14} className="text-blue-400 shrink-0 mt-0.5" />
                  <p className="text-[9px] text-blue-200/80 uppercase tracking-widest leading-relaxed">
                    Estimates are strictly extrapolations based on real-time node liquidity depth ({airBalanceNum.toLocaleString()} AIR), current APY yield curve ({node.rewardPercentage}%), and active connected miners ({activeTerms}). These numbers dynamically update on every ledger pulse. 
                  </p>
                </div>
              </motion.div>
            );
          })()}

          {activeTab === 'activity' && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="h-full flex flex-col gap-4">
              
              {/* Semantic Logs */}
              {activityLogs.filter(log => log.type === 'master-node' && (log.message.includes(node.name) || log.message.includes(node.id))).length > 0 && (
                <div className="space-y-3 mb-4">
                  {activityLogs.filter(log => log.type === 'master-node' && (log.message.includes(node.name) || log.message.includes(node.id))).slice(0, 10).map((log, i) => (
                    <div key={`local-log-${i}`} className="p-3 bg-white/5 rounded-xl border border-white/5 flex flex-col gap-1.5 group/tx">
                       <div className="flex items-center justify-between">
                         <div className="flex items-center gap-2">
                           <Activity size={12} className="text-emerald-400" />
                           <span className="text-[10px] font-black text-white uppercase tracking-widest">{log.message}</span>
                         </div>
                         <span className="text-[8px] text-slate-500 font-mono">{new Date(log.timestamp).toLocaleTimeString()}</span>
                       </div>
                       {log.amount && (
                         <div className="flex items-center justify-between text-[9px]">
                            <span className="text-emerald-400 font-black">{log.amount}</span>
                         </div>
                       )}
                       {log.txHash && (
                         <div className="text-[8px] text-slate-600 font-mono flex items-center gap-1">
                           <span className="opacity-50">TX:</span> {log.txHash.slice(0, 16)}... 
                         </div>
                       )}
                    </div>
                  ))}
                </div>
              )}

              {/* On-Chain Logs */}
              <div className="text-[9px] font-bold text-slate-500 uppercase tracking-widest px-1">Ledger History</div>
              {nodeActivityHistory[node.id]?.isLoading ? (
                <div className="py-20 flex flex-col items-center justify-center text-slate-600">
                  <RefreshCw size={24} className="animate-spin mb-3" />
                  <span className="text-[10px] font-bold uppercase tracking-widest">Syncing Ledger...</span>
                </div>
              ) : nodeActivityHistory[node.id]?.transactions.length > 0 ? (
                <div className="space-y-3">
                   {nodeActivityHistory[node.id].transactions.map((txData: any, i: number) => {
                      const tx = txData.tx || txData.tx_json || txData;
                      if (!tx) return null;
                      
                      const date = tx.date ? (typeof tx.date === 'string' ? new Date(tx.date).toLocaleDateString() : new Date((tx.date + 946684800) * 1000).toLocaleDateString()) : '---';
                      const txDest = tx.Destination || tx.destination;
                      const isIncoming = txDest === node.nodeAddress;
                      const txType = (tx.TransactionType || tx.type || 'Unknown').toUpperCase();
                      const txAmount = tx.Amount || tx.amount;
                      
                      let amountDisplay = '---';
                      if (txAmount) {
                         if (typeof txAmount === 'string') amountDisplay = `${(Number(txAmount)/1000000).toFixed(2)} XRP`;
                         else if (typeof txAmount === 'number') amountDisplay = `${(txAmount/1000000).toFixed(2)} XRP`;
                         else if (txAmount.value) amountDisplay = `${Number(txAmount.value).toFixed(2)} ${txAmount.currency || ''}`;
                      }
                      
                      return (
                        <div key={i} className="p-3 bg-white/5 rounded-xl border border-white/5 flex items-center justify-between group/tx">
                           <div className="flex items-center gap-3">
                              <div className={cn("w-7 h-7 rounded-lg flex items-center justify-center bg-black/40", isIncoming ? "text-emerald-400" : "text-rose-400")}>
                                 {isIncoming ? <ArrowDownRight size={12} /> : <ArrowUpRight size={12} />}
                              </div>
                              <div>
                                 <div className="text-[10px] font-black text-white uppercase">{txType}</div>
                                 <div className="text-[8px] text-slate-600 font-mono">{date}</div>
                              </div>
                           </div>
                           <div className="text-right">
                              <div className="text-[10px] font-black text-white font-mono uppercase">
                                 {amountDisplay}
                              </div>
                              <a 
                                href={`https://xrpscan.com/tx/${tx.hash}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[8px] text-blue-500 hover:text-blue-400"
                              >
                                View Hash
                              </a>
                           </div>
                        </div>
                      )
                   })}
                </div>
              ) : (
                <div className="py-20 text-center flex flex-col items-center opacity-30">
                  <History size={32} className="mb-4" />
                  <span className="text-[10px] font-bold uppercase tracking-widest">No Recent Transactions</span>
                </div>
              )}
            </motion.div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-6 pt-4 bg-white/5 border-t border-white/5">
           <div className="space-y-3">
              <button 
                 onClick={async () => {
                    if (connectedNodeId === node.id) {
                      handleDisconnectFromNode(node);
                      return;
                    }

                    if (!activeWallet) {
                      setError("Please connect a wallet first.");
                      return;
                    }
                    
                    if (isConnecting) return;
                    setIsConnecting(true);
                    
                    const client = new ChainClient(nodeUrl());
                    try {
                      await client.connect();
                      const userWallet = Wallet.fromSeed(activeWallet.seed);

                      if (node.connectionFee && node.connectionFee > 0) {
                         setTxModal({ isOpen: true, status: 'processing', message: `Paying ${node.connectionFee} AIR Connection Fee...` });
                         const feeTx: any = {
                           TransactionType: 'Payment',
                           Account: userWallet.address,
                           Destination: node.nodeAddress,
                           Amount: {
                             currency: AIR_CURRENCY,
                             issuer: AIR_ISSUER,
                             value: node.connectionFee.toString()
                           }
                         };
                         const feeRes = await client.submitAndWait(feeTx, { wallet: userWallet });
                         if ((feeRes.result.meta as any).TransactionResult !== 'tesSUCCESS') {
                            throw new Error(`Failed to pay ${node.connectionFee} AIR connection fee.`);
                         }
                      }

                      const nfts = await client.request({
                        command: 'account_nfts',
                        account: activeWallet.address
                      });
                      
                      const connectionNft = nfts.result.account_nfts.find((n: any) => n.NFTokenTaxon === 3000);
                      let nftId = connectionNft?.NFTokenID;
                      
                      if (!nftId) {
                         // Mint connection NFT
                         setTxModal({ isOpen: true, status: 'processing', message: 'Minting Master Node Activation NFT (Taxon 3000)...' });
                         const mintTx: any = {
                           TransactionType: 'NFTokenMint',
                           Account: userWallet.address,
                           NFTokenTaxon: 3000,
                           Flags: 8,
                           URI: convertStringToHex(JSON.stringify({
                             type: 'MASTER_NODE_CONNECTION',
                             nodeId: node.id,
                             timestamp: Date.now()
                           }))
                         };
                         
                         const result = await client.submitAndWait(mintTx, { wallet: userWallet });
                         if ((result.result.meta as any).TransactionResult !== 'tesSUCCESS') {
                           throw new Error("Failed to mint Activation NFT");
                         }
                         
                         // Re-fetch NFTs
                         const updatedNfts = await client.request({
                            command: 'account_nfts',
                            account: activeWallet.address
                         });
                         nftId = updatedNfts.result.account_nfts.find((n: any) => n.NFTokenTaxon === 3000)?.NFTokenID;
                      }

                      if (!nftId) throw new Error("Connection NFT failed to initialize");

                      setWallets(prev => prev.map((w, i) => {
                        if (i === activeWalletIndex) {
                          const existing = w.connectedNodes || [];
                          if (!existing.find(c => c.nodeId === node.id)) {
                            return { 
                              ...w, 
                              connectedNodeId: node.id, 
                              connectedNodes: [...existing, { 
                                nodeId: node.id, 
                                nftTokenId: nftId,
                                injectedLiquidity: 0,
                                withdrawnLiquidity: 0,
                                collectedRewards: 0
                              }] 
                            };
                          }
                          return { ...w, connectedNodeId: node.id };
                        }
                        return w;
                      }));

                      // Update node's streaming wallets
                      const updateNode = (n: MasterNodeData) => {
                        if (n.id === node.id) {
                          const stream = n.streamingWallets || [];
                          if (!stream.includes(activeWallet.address)) {
                            return { 
                              ...n, 
                              streamingWallets: [...stream, activeWallet.address],
                              totalConnections: (n.totalConnections || n.streamingWallets?.length || 0) + 1,
                              activeTerminals: (n.activeTerminals || n.streamingWallets?.length || 0) + 1
                            };
                          }
                        }
                        return n;
                      };
                      setMasterNodes(prev => prev.map(updateNode));
                      setGlobalMasterNodes(prev => prev.map(updateNode));

                      addLog('system', `Established Node Link via NFT: ${nftId.slice(0, 12)}...`);
                      addLog('system', `Connected to Master Node: ${node.name}`);
                      setTxModal({ isOpen: true, status: 'success', message: `Successfully connected to ${node.name}! Mining rewards are now streaming.` });
                    } catch (err: any) {
                      setTxModal({ isOpen: true, status: 'error', message: err.message || 'Connection failed' });
                    } finally {
                      setIsConnecting(false);
                      await client.disconnect();
                    }
                 }}
                 disabled={(!isActive && connectedNodeId !== node.id) || isConnecting}
                 className={cn(
                    "w-full py-4 rounded-2xl font-black text-xs uppercase tracking-widest transition-all shadow-xl",
                    connectedNodeId === node.id 
                       ? "bg-rose-500/20 text-rose-400 border border-rose-500/20 hover:bg-rose-500/30 shadow-rose-500/5 cursor-pointer" 
                       : !isActive
                       ? "bg-slate-800 text-slate-500 cursor-not-allowed border border-white/5"
                       : "bg-emerald-500 text-black hover:bg-emerald-400 active:scale-[0.98] shadow-emerald-500/10"
                 )}
              >
                 <div className="flex items-center justify-center gap-2">
                    {connectedNodeId === node.id ? <XCircle size={14} /> : !isActive ? <X size={14} /> : <Zap size={14} fill="currentColor" />}
                    {connectedNodeId === node.id ? 'DISCONNECT FROM STREAM' : !isActive ? 'OFFLINE' : (node.connectionFee && node.connectionFee > 0 ? `INITIATE CONNECTION (${node.connectionFee} AIR + ~0.00001 XRP)` : 'INITIATE CONNECTION (~0.00001 XRP)')}
                 </div>
              </button>

              {connectedNodeId === node.id && (
                <div className="flex flex-col gap-3 mt-3">
                  <button
                    onClick={() => handleClaimMasterNodeRewards(node, 'user')}
                    disabled={!participation?.pendingRewards || participation.pendingRewards <= 0 || (!!node.lastPayoutTime && Date.now() - node.lastPayoutTime < 5 * 60 * 1000)}
                    className="w-full py-3.5 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all bg-blue-600 text-white hover:bg-blue-500 border-none shadow-[0_0_15px_rgba(37,99,235,0.4)] flex justify-center items-center gap-2"
                  >
                    <Plus size={14} /> YOUR PAYOUT: {participation?.pendingRewards ? participation.pendingRewards.toFixed(4) : '0.0000'} AIR
                  </button>
                  <button
                    onClick={() => handleBoostConnection(node)}
                    className="w-full py-3 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all bg-amber-500 text-black hover:bg-amber-400 border-none shadow-[0_0_15px_rgba(245,158,11,0.3)] flex justify-center items-center gap-2"
                  >
                    <Zap size={14} fill="currentColor" /> {participation?.nodeBoosts ? `BOOST STREAM AGAIN (+100%) (10 XRP)` : `BOOST ACTIVE STREAM +100% (10 XRP)`} {participation?.nodeBoosts ? `[x${participation.nodeBoosts + 1}]` : ''}
                  </button>
                </div>
              )}

              {!isGlobal && activeWallet?.address === node.creatorAddress && (
                <div className="grid grid-cols-2 gap-3 mt-3">
                  <button 
                    onClick={() => handleClaimMasterNodeRewards(node, 'owner')}
                    disabled={(node.ownerAccruedAir || 0) <= 0 || (!!node.lastPayoutTime && Date.now() - node.lastPayoutTime < 5 * 60 * 1000)}
                    className={cn(
                      "py-3.5 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2",
                      ((node.ownerAccruedAir || 0) > 0 && !(node.lastPayoutTime && Date.now() - node.lastPayoutTime < 5 * 60 * 1000)) ? "bg-emerald-500 text-black shadow-lg shadow-emerald-500/20 hover:scale-[1.02]" : "bg-white/5 text-slate-600 border border-white/5"
                    )}
                  >
                    <TrendingUp size={14} /> {node.lastPayoutTime && Date.now() - node.lastPayoutTime < 5 * 60 * 1000 
                      ? `${Math.ceil((5 * 60 * 1000 - (Date.now() - node.lastPayoutTime)) / 1000)}s` 
                      : `Owner: ${(node.ownerAccruedAir || 0).toFixed(4)} AIR`}
                  </button>
                  <button 
                    onClick={() => handleClaimMasterNodeRewards(node, 'creator')}
                    disabled={(node.creatorAccruedAir || 0) <= 0 || (!!node.lastPayoutTime && Date.now() - node.lastPayoutTime < 5 * 60 * 1000)}
                    className={cn(
                      "py-3.5 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2",
                      ((node.creatorAccruedAir || 0) > 0 && !(node.lastPayoutTime && Date.now() - node.lastPayoutTime < 5 * 60 * 1000)) ? "bg-purple-600 text-white shadow-lg shadow-purple-500/20 hover:scale-[1.02]" : "bg-white/5 text-slate-600 border border-white/5"
                    )}
                  >
                    <Rocket size={14} /> {node.lastPayoutTime && Date.now() - node.lastPayoutTime < 5 * 60 * 1000 
                      ? 'CLAIM CDR' 
                      : `Creator: ${(node.creatorAccruedAir || 0).toFixed(4)} AIR`}
                  </button>
                </div>
              )}
           </div>
          <div className="flex items-center justify-between mt-4 px-1">
             <a 
              href={`https://xrpscan.com/nft/${node.nftTokenId || ''}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[9px] font-bold text-slate-600 hover:text-blue-400 transition-colors uppercase tracking-widest flex items-center gap-1"
            >
              <ExternalLink size={10} /> XRPSCAN Identity
            </a>
            <div className="text-[9px] font-black text-slate-800 uppercase tracking-tighter">NODE Rev 1.1</div>
          </div>
        </div>
      </div>
    );
  };

  const renderMinerCard = (miner: MinerData) => (
    <motion.div 
      key={miner.id}
      layout
      className={cn(
        "glass-card p-6 glass-card-hover relative group overflow-hidden flex flex-col h-full",
        miner.isFavorite && "border-blue-500/30"
      )}
    >
      {miner.isFavorite && (
        <div className="absolute top-0 right-0 w-12 h-12 overflow-hidden">
          <div className="absolute top-2 right-[-15px] bg-blue-500 text-white text-[8px] font-bold py-1 px-4 rotate-45 shadow-lg">
            FAV
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <div className="flex items-center gap-4">
          <div className={cn(
            "w-12 h-12 rounded-2xl flex items-center justify-center transition-all",
            miner.status === 'active' ? "bg-blue-600/10 text-blue-400" : "bg-slate-500/10 text-slate-500"
          )}>
            {miner.minerType === 'air-node' ? <Server size={24} /> : <Cpu size={24} />}
          </div>
          <div>
            <h4 className="font-black text-white flex items-center gap-2">
              {miner.name}
              {miner.category === 'free' ? (
                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-400 uppercase tracking-widest border border-emerald-500/20">Free</span>
              ) : (
                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-blue-500/20 text-blue-400 uppercase tracking-widest border border-blue-500/20">Paid</span>
              )}
              {isFeeEliminatedForWallet(miner.walletAddress) && (
                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 uppercase tracking-widest border border-emerald-500/20 flex items-center gap-1">
                  <CheckCircle size={10} /> ELIMINATED
                </span>
              )}

              <button 
                onClick={() => toggleFavorite(miner.id)}
                className={cn("transition-all", miner.isFavorite ? "text-blue-400" : "text-slate-600 hover:text-slate-400")}
              >
                <ShieldCheck size={14} />
              </button>
              <button 
                onClick={() => setMiners(prev => prev.filter(m => m.id !== miner.id))}
                className="text-slate-600 hover:text-rose-400 transition-all"
                title="Delete Miner"
              >
                <Trash2 size={14} />
              </button>
            </h4>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{miner.status}</span>
              <span className="text-[10px] font-bold text-slate-600 uppercase tracking-widest px-1">|</span>
              <span className={cn(
                "text-[10px] font-bold uppercase tracking-widest",
                isMinerFeePaid(miner) ? 'text-emerald-400' : 'text-rose-400'
              )}>
                Fee: {isFeeEliminatedForWallet(miner.walletAddress) ? 'ELIMINATED' : formatTimeLeft(getMinerFeeTimeLeft(miner))}
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-row sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto gap-2">
          <div className="flex gap-1">
            <button 
              onClick={() => setMinerStatus(miner.id, 'active')}
              className={cn("p-1.5 rounded-lg transition-all", miner.status === 'active' ? "bg-emerald-500 text-white" : "text-slate-500 hover:text-emerald-400")}
              title="Start"
            >
              <Play size={12} fill="currentColor" />
            </button>
            <button 
              onClick={() => setMinerStatus(miner.id, 'paused')}
              className={cn("p-1.5 rounded-lg transition-all", miner.status === 'paused' ? "bg-amber-500 text-white" : "text-slate-500 hover:text-amber-400")}
              title="Pause"
            >
              <Pause size={12} fill="currentColor" />
            </button>
            <button 
              onClick={() => setMinerStatus(miner.id, 'stopped')}
              className={cn("p-1.5 rounded-lg transition-all", miner.status === 'stopped' ? "bg-rose-500 text-white" : "text-slate-500 hover:text-rose-400")}
              title="Stop"
            >
              <Square size={12} fill="currentColor" />
            </button>
            {!isFeeEliminatedForWallet(miner.walletAddress) && (getMinerFeeTimeLeft(miner) < 12 * 60 * 60 * 1000) && (
              <button 
                onClick={() => payServiceFee(miner.id)}
                className={cn(
                  "px-2 py-1 rounded-lg transition-all text-[10px] font-black uppercase tracking-widest flex items-center gap-1",
                  !isMinerFeePaid(miner) 
                    ? "bg-rose-500 text-white animate-pulse shadow-[0_0_10px_rgba(244,63,94,0.5)]" 
                    : "bg-amber-500/10 text-amber-500 hover:bg-amber-500 hover:text-black"
                )}
                title="Pay Service Fee"
              >
                <AlertTriangle size={12} fill="currentColor" />
                {isFeeEliminatedForWallet(miner.walletAddress) ? '' : !isMinerFeePaid(miner) ? 'PAY FEE' : ''}
              </button>
            )}
          </div>
          <div className="text-sm font-black text-blue-400">x{miner.multiplier.toFixed(1)}</div>
        </div>
      </div>

      <div className="space-y-4 mb-6">
        <div className={cn(
          "flex justify-between items-start gap-4",
          viewMode === 'grid-4' ? "flex-col" : 
          viewMode === 'grid-3' ? "flex-col 2xl:flex-row 2xl:items-end 2xl:gap-0" : 
          "flex-col xl:flex-row xl:items-end xl:gap-0"
        )}>
          <div className={cn(
            "grid grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))] gap-3 w-full",
            viewMode === 'grid-4' ? "flex-col sm:flex-row" : 
            viewMode === 'grid-3' ? "2xl:w-auto lg:gap-6" : 
            "xl:w-auto lg:gap-6"
          )}>
            <div className="flex-1 min-w-0">
              <div className="text-[10px] lg:text-xs font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap truncate">Accumulated XRP</div>
              <div className="text-lg lg:text-2xl font-black text-white tabular-nums whitespace-nowrap truncate">
                {miner.accumulatedXrp.toFixed(6)} <span className="text-[10px] lg:text-xs font-bold text-slate-500">XRP</span>
              </div>
            </div>
            <div data-air="" className="flex-1 min-w-0">
              <div className="text-[10px] lg:text-xs font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap truncate">Accumulated AIR</div>
              <div className="text-lg lg:text-2xl font-black text-emerald-400 tabular-nums whitespace-nowrap truncate">
                {(miner.accumulatedAir || 0).toFixed(6)} <span data-air="" className="text-[10px] lg:text-xs font-bold text-slate-500">AIR</span>
              </div>
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[10px] lg:text-xs font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap truncate">Accumulated RLUSD</div>
              <div className="text-lg lg:text-2xl font-black text-blue-400 tabular-nums whitespace-nowrap truncate">
                {(miner.accumulatedRlusd || 0).toFixed(6)} <span className="text-[10px] lg:text-xs font-bold text-slate-500">RLUSD</span>
              </div>
            </div>
          </div>
          {miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000 && (
            <div className="text-[8px] font-bold text-amber-500 uppercase tracking-widest bg-amber-500/10 px-2 py-1 rounded-lg border border-amber-500/20 mt-2 lg:mt-0">
              Cooldown: {Math.ceil((5 * 60 * 1000 - (Date.now() - miner.lastCollectTime)) / 1000)}s
            </div>
          )}
        </div>
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 text-[10px] font-bold mb-2">
          <span className="text-slate-500 uppercase">Performance</span>
          <div className="flex flex-wrap items-center gap-2">
            {miner.minerType === 'oracle' ? (
              <>
                <span className="text-slate-400">Base</span>
                <span className="text-white">+100.0</span>
                <span className="text-indigo-400">Net +{networkBonus.toFixed(1)}</span>
                <span className="text-emerald-400 font-black">Total {(100 + networkBonus).toFixed(1)} Mbps</span>
              </>
            ) : (
              <>
                <span className="text-slate-400">Base</span>
                <span className="text-white">+10.0</span>
                <span className="text-indigo-400">Net +{networkBonus.toFixed(1)}</span>
                <span className="text-blue-400">Boost +{miner.boostLevel}</span>
                {walletBoost > 0 && <span className="text-cyan-400">Wallet +{walletBoost.toFixed(1)}</span>}
                {miner.turboUntil && miner.turboUntil > Date.now() && <span className="text-orange-400">TURBO +{miner.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS}</span>}
                {miner.nitroUntil && miner.nitroUntil > Date.now() && <span className="text-purple-400">NITRO +{miner.nitroBonusMbps}</span>}
                {airBoost.active && <span className="text-amber-400">Global TURBO +{airBoost.bonusMbps}</span>}
                {nitroBoost.active && <span className="text-purple-400">Global NITRO +{nitroBoost.bonusMbps}</span>}
                <span className="text-emerald-400 font-black">Total {(10 + miner.boostLevel + (miner.turboUntil && miner.turboUntil > Date.now() ? (miner.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (miner.nitroUntil && miner.nitroUntil > Date.now() ? (miner.nitroBonusMbps || 0) : 0) + (airBoost.active ? airBoost.bonusMbps : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0) + walletBoost + networkBonus).toFixed(1)} Mbps</span>
              </>
            )}
          </div>
        </div>
        <div className="h-1.5 bg-white/5 rounded-full overflow-hidden mb-4">
          <motion.div 
            className="h-full blue-gradient"
            animate={{ width: miner.status === 'active' ? `${Math.min(100, ((miner.minerType === 'oracle' ? 100 : 10 + miner.boostLevel + (miner.turboUntil && miner.turboUntil > Date.now() ? (miner.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (miner.nitroUntil && miner.nitroUntil > Date.now() ? (miner.nitroBonusMbps || 0) : 0) + (airBoost.active ? airBoost.bonusMbps : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0) + walletBoost) + networkBonus) / (miner.minerType === 'oracle' ? 1.5 : 0.5))}%` : '0%' }}
          />
        </div>
      </div>

      <div className="mt-auto">

      {miner.nftTokenId && (
        <div className="mb-6 p-4 rounded-xl bg-white/5 border border-white/10 flex flex-col gap-2">
          <div className="flex justify-between items-center">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">NFT Token ID</span>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-slate-300 truncate max-w-[200px]" title={miner.nftTokenId}>{miner.nftTokenId}</span>
              <button 
                onClick={() => navigator.clipboard.writeText(miner.nftTokenId!)}
                className="text-slate-500 hover:text-white transition-colors"
                title="Copy NFT ID"
              >
                <Copy size={14} />
              </button>
            </div>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Mint Date</span>
            <span className="text-xs text-slate-300">{new Date(miner.purchaseDate).toLocaleDateString()}</span>
          </div>
          <a 
            href={`https://livenet.xrpl.org/nft/${miner.nftTokenId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 w-full py-2 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-bold hover:bg-blue-500/20 transition-all flex items-center justify-center gap-2"
          >
            <ArrowUpRight size={14} />
            VIEW ON EXPLORER
          </a>
          <div className="flex gap-2">
            <button 
              onClick={() => setShowNftOfferModal({ isOpen: true, minerId: miner.id, nftTokenId: miner.nftTokenId! })}
              className="flex-1 py-2 rounded-lg bg-purple-500/10 border border-purple-500/20 text-purple-400 text-[10px] font-bold hover:bg-purple-500/20 transition-all flex items-center justify-center gap-2"
            >
              TRANSFER / SELL
            </button>
            <button 
              onClick={() => burnMiner(miner.id)}
              className="flex-1 py-2 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-[10px] font-bold hover:bg-red-500/20 transition-all flex items-center justify-center gap-2"
            >
              <Trash2 size={14} />
              BURN
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="flex flex-col gap-2">
          {miner.minerType === 'air-node' ? (
            <>
              <div className="flex gap-2">
                <button 
                  disabled={miner.accumulatedXrp <= 0 || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                  onClick={() => collectRewards(miner.id, 'xrp')}
                  className="flex-1 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-bold hover:bg-blue-500/20 transition-all disabled:opacity-30"
                >
                  XRP
                </button>
                <button data-air="" 
                  disabled={(miner.accumulatedAir || 0) <= 0 || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                  onClick={() => collectRewards(miner.id, 'air')}
                  className="flex-1 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[10px] font-bold hover:bg-emerald-500/20 transition-all disabled:opacity-30"
                >
                  AIR
                </button>
                <button 
                  disabled={(miner.accumulatedRlusd || 0) <= 0 || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                  onClick={() => collectRewards(miner.id, 'rlusd')}
                  className="flex-1 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-bold hover:bg-blue-500/20 transition-all disabled:opacity-30"
                >
                  RLUSD
                </button>
              </div>
              <button 
                disabled={(miner.accumulatedXrp <= 0 && (miner.accumulatedAir || 0) <= 0 && (miner.accumulatedRlusd || 0) <= 0) || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                onClick={() => collectRewards(miner.id, 'all')}
                className="w-full mt-2 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-[10px] font-bold hover:bg-white/10 transition-all disabled:opacity-30"
              >
                COLLECT ALL
              </button>
              <button 
                onClick={() => {
                  setSellBackMinerId(miner.id);
                  setShowSellBackConfirm(true);
                }}
                className="w-full mt-2 py-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-[10px] font-bold hover:bg-red-500/20 transition-all"
              >
                SELL BACK
              </button>
            </>
          ) : (
            <>
              <div className="flex gap-2">
                <button 
                  disabled={miner.accumulatedXrp <= 0 || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                  onClick={() => collectRewards(miner.id, 'xrp')}
                  className="flex-1 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-bold hover:bg-blue-500/20 transition-all disabled:opacity-30"
                >
                  XRP
                </button>
                <button data-air="" 
                  disabled={(miner.accumulatedAir || 0) <= 0 || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                  onClick={() => collectRewards(miner.id, 'air')}
                  className="flex-1 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[10px] font-bold hover:bg-emerald-500/20 transition-all disabled:opacity-30"
                >
                  AIR
                </button>
                <button 
                  disabled={(miner.accumulatedRlusd || 0) <= 0 || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                  onClick={() => collectRewards(miner.id, 'rlusd')}
                  className="flex-1 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-bold hover:bg-blue-500/20 transition-all disabled:opacity-30"
                >
                  RLUSD
                </button>
              </div>
              <button 
                disabled={(miner.accumulatedXrp <= 0 && (miner.accumulatedAir || 0) <= 0 && (miner.accumulatedRlusd || 0) <= 0) || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                onClick={() => collectRewards(miner.id, 'all')}
                className="w-full py-2 rounded-xl bg-white/5 border border-white/10 text-white text-[10px] font-bold hover:bg-white/10 transition-all disabled:opacity-30"
              >
                COLLECT ALL
              </button>
            </>
          )}
          {(miner.accumulatedXrp > 0 && miner.accumulatedXrp < 0.00001) && ((miner.accumulatedAir || 0) < 0.00001) && (
            <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[7px] font-bold text-amber-500 uppercase tracking-widest">
              <AlertTriangle size={8} />
              Threshold: 0.00001
            </div>
          )}
        </div>
        {miner.minerType !== 'oracle' && (
          <div className={cn("grid gap-2 relative group/boost", miner.minerType === 'air-node' ? "grid-cols-2" : "grid-cols-3")}>
            {miner.minerType !== 'air-node' && (
              <button 
                onClick={() => {
                  setBoostQuantity(1);
                  setShowBoostModal({ isOpen: true, minerId: miner.id });
                }}
                disabled={miner.boostLevel >= 10}
                className={cn(
                  "w-full py-3 rounded-xl text-white text-[10px] font-bold transition-all flex items-center justify-center gap-1",
                  miner.boostLevel >= 10 ? "bg-slate-800 border border-white/5 opacity-50 cursor-not-allowed" : "blue-gradient hover:opacity-90"
                )}
              >
                {miner.boostLevel >= 10 ? (
                  <>
                    <Rocket size={12} className="text-slate-500" />
                    MAX BOOST
                  </>
                ) : (
                  <>
                    <Rocket size={12} />
                    BOOST (+1)
                  </>
                )}
              </button>
            )}
            <button 
              onClick={() => turboMiner(miner.id)}
              disabled={miner.turboUntil && miner.turboUntil > Date.now()}
              className={cn(
                "w-full py-3 rounded-xl text-white text-[10px] font-bold transition-all flex items-center justify-center gap-1",
                miner.turboUntil && miner.turboUntil > Date.now() 
                  ? "bg-amber-500/20 border border-amber-500/30 text-amber-400 cursor-not-allowed" 
                  : "bg-gradient-to-r from-amber-500 to-orange-500 hover:opacity-90 shadow-[0_0_10px_rgba(245,158,11,0.3)]"
              )}
            >
              <Zap size={12} />
              {miner.turboUntil && miner.turboUntil > Date.now() ? (
                (() => {
                  const timeLeft = Math.max(0, miner.turboUntil - Date.now());
                  const h = Math.floor(timeLeft / 3600000);
                  const m = Math.floor((timeLeft % 3600000) / 60000);
                  const s = Math.floor((timeLeft % 60000) / 1000);
                  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
                })()
              ) : (
                `TURBO`
              )}
            </button>
            <button 
              onClick={() => nitroMiner(miner.id)}
              disabled={miner.nitroUntil && miner.nitroUntil > Date.now()}
              className={cn(
                "w-full py-3 rounded-xl text-white text-[10px] font-bold transition-all flex items-center justify-center gap-1",
                miner.nitroUntil && miner.nitroUntil > Date.now() 
                  ? "bg-purple-500/20 border border-purple-500/30 text-purple-400 cursor-not-allowed" 
                  : "bg-gradient-to-r from-purple-500 to-fuchsia-500 hover:opacity-90 shadow-[0_0_10px_rgba(168,85,247,0.3)]"
              )}
            >
              <Flame size={12} />
              {miner.nitroUntil && miner.nitroUntil > Date.now() ? (
                (() => {
                  const timeLeft = Math.max(0, miner.nitroUntil - Date.now());
                  const h = Math.floor(timeLeft / 3600000);
                  const m = Math.floor((timeLeft % 3600000) / 60000);
                  const s = Math.floor((timeLeft % 60000) / 1000);
                  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
                })()
              ) : (
                `NITRO`
              )}
            </button>
          </div>
        )}
      </div>
      </div>
    </motion.div>
  );

  const walletMiners = miners.filter(m => m.walletAddress === activeWallet?.address);
  const allStarted = walletMiners.length > 0 && walletMiners.every(m => m.status === 'active');
  const anyPaused = walletMiners.some(m => m.status === 'paused');
  const allStopped = walletMiners.length > 0 && walletMiners.every(m => m.status === 'inactive' || m.status === 'stopped');

  return (
    <div className="flex flex-col lg:flex-row min-h-screen page-gradient text-slate-200">
      {/* Mobile Header */}
      <header className="lg:hidden flex items-center justify-between p-4 sticky top-0 z-[60] bg-[#0c0e14]/80 backdrop-blur-xl border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 blue-gradient rounded-xl flex items-center justify-center glow-blue shadow-lg shadow-blue-500/20">
            <Zap className="text-white fill-white/20 w-4 h-4" />
          </div>
          <h1 className="text-lg font-black tracking-tighter glow-text">AIRMINER</h1>
        </div>
        <button 
          onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          className="p-2.5 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white transition-all active:scale-95 shadow-inner"
        >
          {isMobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </header>

      {/* Sidebar Overlay */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[70] lg:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Sidebar */}
      <aside className={cn(
        "border-white/[0.08] sidebar-gradient flex flex-col z-[80] transition-all duration-300 ease-out",
        "lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 lg:border-r lg:translate-x-0",
        "fixed inset-y-0 left-0 w-72 border-r shadow-2xl overflow-y-auto",
        isMobileMenuOpen ? "translate-x-0" : "-translate-x-full"
      )}>
        <div className="p-6 lg:p-8 flex flex-col items-stretch justify-start gap-6 lg:gap-0">
          <div className="flex items-center justify-between lg:justify-start lg:mb-10">
            <div className="flex items-center gap-3 w-auto justify-start shrink-0">
              <div className="w-8 h-8 lg:w-10 lg:h-10 blue-gradient rounded-xl flex items-center justify-center glow-blue shrink-0">
                <Zap className="text-white fill-white/20 w-4 h-4 lg:w-6 lg:h-6" />
              </div>
              <div><h1 className="text-lg lg:text-xl font-black tracking-tighter glow-text">AIRMINER</h1><div className="brand-sub" data-keep-chain>on {CHAIN.id}</div></div>
            </div>
            <button 
              onClick={() => setIsMobileMenuOpen(false)}
              className="lg:hidden p-2 rounded-lg bg-white/5 border border-white/10 text-slate-400 hover:text-white transition-all"
            >
              <X size={16} />
            </button>
          </div>

          <nav className="flex flex-col gap-1.5 lg:gap-2 lg:w-full pb-6 lg:pb-0 items-stretch">
            {[
              { id: 'dashboard', icon: LayoutDashboard, label: 'Dashboard' },
              { id: 'miners', icon: HardDrive, label: 'Miners' },
              { id: 'estimates', icon: Calculator, label: 'Estimates' },
              { id: 'wallets', icon: WalletIcon, label: 'Wallets' },
              { id: 'swap', icon: RefreshCw, label: 'Swap' },
              { id: 'purchase-air', icon: Coins, label: 'Purchase Tokens' },
              { id: 'xrpx-vault', icon: Lock, label: 'XRPX Vault' },
              { id: 'air-nodes', icon: Server, label: 'Air Nodes' },
              { id: 'master-nodes', icon: Globe, label: 'Master Nodes' },
              { id: 'global-miners', icon: Users, label: 'Global Miners' },
              { id: 'activity', icon: History, label: 'Activity' },
              { id: 'about', icon: Info, label: 'About' },
              { id: 'settings', icon: Settings, label: 'Settings' },
            ].map((item) => (
              <React.Fragment key={item.id}>
              {NAV_GROUPS[item.id] && <div className="nav-label">{NAV_GROUPS[item.id]}</div>}
              <button
                onClick={() => {
                  setCurrentPage(item.id as Page);
                  setIsMobileMenuOpen(false);
                }}
                className={cn(
                  "flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold transition-all shrink-0",
                  currentPage === item.id 
                    ? "sidebar-item-active text-amber-500 shadow-lg shadow-amber-500/10" 
                    : "text-slate-500 hover:text-slate-300 hover:bg-white/5"
                )}
              >
                <item.icon className={cn("w-[18px] h-[18px]", currentPage === item.id ? "text-amber-500" : "text-current")} />
                <span>{item.label}</span>
              </button>
              </React.Fragment>
            ))}
          </nav>
        </div>

        <div className="flex flex-col mt-auto p-6 space-y-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 px-2 mb-2">
              <Activity size={12} className="text-blue-400" />
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Global Controls</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button 
                onClick={startAllMiners}
                className={cn(
                  "flex items-center justify-center gap-2 py-2 rounded-lg text-[10px] font-bold transition-all active:scale-95",
                  allStarted 
                    ? "emerald-gradient text-black shadow-[0_0_20px_rgba(16,185,129,0.6)] border-transparent animate-pulse" 
                    : "bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20"
                )}
              >
                <div className={cn("w-2 h-2 rounded-full", allStarted ? "bg-black" : "bg-emerald-500 animate-pulse")} />
                START ALL
              </button>
              <button 
                onClick={pauseAllMiners}
                className={cn(
                  "flex items-center justify-center gap-2 py-2 rounded-lg text-[10px] font-bold transition-all active:scale-95",
                  anyPaused
                    ? "bg-amber-500 text-black shadow-[0_0_20px_rgba(245,158,11,0.6)] border-transparent"
                    : "bg-amber-500/10 border border-amber-500/20 text-amber-400 hover:bg-amber-500/20"
                )}
              >
                <Pause size={10} fill="currentColor" /> PAUSE ALL
              </button>
              <button 
                onClick={stopAllMiners}
                className={cn(
                  "flex items-center justify-center gap-2 py-2 rounded-lg text-[10px] font-bold transition-all active:scale-95 col-span-2",
                  allStopped
                    ? "bg-rose-500 text-white shadow-[0_0_20px_rgba(244,63,94,0.6)] border-transparent"
                    : "bg-rose-500/10 border border-rose-500/20 text-rose-400 hover:bg-rose-500/20"
                )}
              >
                <Square size={10} fill="currentColor" /> STOP ALL MINING
              </button>
            </div>
          </div>

          <div className="glass-card p-4 border-blue-500/20 bg-blue-500/5 hidden lg:block">
            <div className="flex items-center gap-2 text-blue-400 mb-2">
              <ShieldCheck size={14} />
              <span className="text-[10px] font-bold uppercase tracking-widest">Secure Node</span>
            </div>
            <p className="text-[10px] text-slate-500 leading-relaxed">
              Connected to XRPL Mainnet. Switch networks from the top bar.
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main data-page={currentPage} className="flex-1 min-w-0 lg:ml-64 p-4 lg:p-8 overflow-y-auto w-full">
        <TopBar address={activeWallet?.address} name={activeWallet?.name} onWallet={() => setCurrentPage('wallets')} />
        <Hero page={currentPage} stats={[
          { label: 'Balance', value: Number(activeWallet?.balance || 0).toLocaleString(undefined, { maximumFractionDigits: 3 }), unit: CHAIN.native },
          { label: CHAIN.stable + ' balance', value: Number(activeWallet?.rlusdBalance || 0).toLocaleString(undefined, { maximumFractionDigits: 3 }), unit: CHAIN.stable },
          { label: 'Active miners', value: `${walletMiners.filter(m => m.status === 'active').length} / ${walletMiners.length}` },
          { label: 'Ready to collect', value: walletMiners.reduce((a, m) => a + m.accumulatedXrp, 0).toFixed(6), unit: CHAIN.native },
        ]} />
        {(currentPage === 'dashboard' || currentPage === 'wallets') && (
          <div className="mb-6 empty:mb-0"><UsdActivation address={activeWalletIndex !== null ? wallets[activeWalletIndex]?.address : undefined} seed={activeWalletIndex !== null ? wallets[activeWalletIndex]?.seed : undefined} /><LumaImport hasWallets={wallets.length > 0} onImport={(list) => { setWallets(list); setActiveWalletIndex(0); }} /></div>
        )}
        <AnimatePresence mode="wait">
          {currentPage === 'dashboard' && (
            <motion.div
              key="dashboard"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
                <div>
                  <h2 className="text-3xl font-black text-white tracking-tight">System Overview</h2>
                  <p className="text-slate-500 mt-1">Real-time mining performance and network status.</p>
                </div>
                <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 w-full md:w-auto">
                  {activeWallet && !hasClaimedFreeMiner && (
                    <button
                      onClick={() => {
                        setMinerTab('platform');
                        setPurchaseQuantity(1);
                        setPurchaseMinerName('');
                        setShowPurchaseConfirm(true);
                      }}
                      className="px-6 py-3 rounded-2xl font-black text-xs flex items-center justify-center gap-2 uppercase tracking-widest transition-all bg-gradient-to-r from-blue-500 to-indigo-400 text-white shadow-[0_0_20px_rgba(59,130,246,0.4)] hover:scale-105"
                    >
                      <HardDrive size={16} />
                      CLAIM FREE MINER
                    </button>
                  )}
                  {activeWallet && !activeWallet.airdropClaimed && (
                    <button data-air=""
                      onClick={() => handleClaimAir()}
                      disabled={activeWallet.airdropClaimed}
                      className={cn(
                        "px-6 py-3 rounded-2xl font-black text-xs flex items-center justify-center gap-2 uppercase tracking-widest transition-all",
                        activeWallet.airdropClaimed 
                          ? "bg-slate-800 text-slate-500 border border-white/5 cursor-not-allowed"
                          : "bg-gradient-to-r from-teal-500 to-emerald-400 text-white shadow-[0_0_20px_rgba(20,184,166,0.4)] hover:scale-105"
                      )}
                    >
                      <Coins size={16} />
                      {activeWallet.airdropClaimed ? 'AIR COLLECTED' : 'FREE COLLECT 10K AIR'}
                    </button>
                  )}
                  <button
                    onClick={() => setCurrentPage('estimates')}
                    className="px-6 py-3 rounded-2xl blue-gradient text-white font-black text-xs glow-blue shadow-xl flex items-center justify-center gap-2 uppercase tracking-widest"
                  >
                    <TrendingUp size={16} />
                    TEST SPEED
                  </button>
                  <button
                    onClick={toggleAutoPayFees}
                    className={cn(
                      "px-6 py-3 rounded-2xl font-black text-xs shadow-xl flex items-center justify-center gap-2 uppercase tracking-widest transition-all",
                      activeWallet?.autoPayFees 
                        ? "bg-emerald-500 text-white shadow-[0_0_15px_rgba(16,185,129,0.5)]" 
                        : "bg-white/5 border border-white/10 text-slate-400 hover:text-white"
                    )}
                  >
                    <RefreshCw size={16} className={activeWallet?.autoPayFees ? "animate-spin-slow" : ""} />
                    AUTO-PAY FEES {isFeeEliminatedForWallet(activeWallet?.address) ? 'ELIMINATED' : (activeWallet?.autoPayFees ? 'ON' : 'OFF')}
                  </button>
                  <button
                    onClick={handlePayAllFeesClick}
                    className={cn(
                      "px-6 py-3 rounded-2xl font-black text-xs shadow-xl flex items-center justify-center gap-2 uppercase tracking-widest transition-all",
                      "bg-amber-500/10 border border-amber-500/20 text-amber-500 hover:bg-amber-500 hover:text-black"
                    )}
                  >
                    <AlertTriangle size={16} />
                    RESTART ALL MINERS
                  </button>
                  <button
                    onClick={() => setShowTurboModal(true)}
                    className={cn(
                      "px-6 py-3 rounded-2xl font-black text-xs shadow-xl flex items-center justify-center gap-2 uppercase tracking-widest transition-all",
                      airBoost.active 
                        ? "bg-amber-500 text-white shadow-[0_0_15px_rgba(245,158,11,0.5)] animate-pulse" 
                        : "bg-white/5 border border-white/10 text-slate-400 hover:text-white"
                    )}
                  >
                    <Zap size={16} />
                    {airBoost.active ? `TURBO ACTIVE (+${airBoost.bonusMbps} Mbps)` : 'TURBO MODE INFO'}
                  </button>
                  <button
                    onClick={() => setShowNitroModal(true)}
                    className={cn(
                      "px-6 py-3 rounded-2xl font-black text-xs shadow-xl flex items-center justify-center gap-2 uppercase tracking-widest transition-all",
                      nitroBoost.active 
                        ? "bg-purple-500 text-white shadow-[0_0_15px_rgba(168,85,247,0.5)] animate-pulse" 
                        : "bg-white/5 border border-white/10 text-slate-400 hover:text-white"
                    )}
                  >
                    <Zap size={16} />
                    {nitroBoost.active ? `NITRO ACTIVE (+${nitroBoost.bonusMbps} Mbps)` : 'NITRO MODE INFO'}
                  </button>
                  <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 text-xs font-bold">
                    <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
                    LIVE NETWORK
                  </div>
                </div>
              </div>

              {/* Stats Grid */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 lg:gap-6">
                <div className="glass-card p-4 lg:p-6 relative overflow-hidden group">
                  <div className="absolute top-0 right-0 p-2 lg:p-4 opacity-5 group-hover:opacity-10 transition-opacity">
                    <Wifi size={60} className="lg:w-20 lg:h-20" />
                  </div>
                  <span className="text-[10px] lg:text-xs font-bold text-slate-500 uppercase tracking-widest">Fleet Speed</span>
                  <div className="flex items-baseline gap-1 lg:gap-2 mt-1 lg:mt-2">
                    <span className="text-2xl lg:text-4xl font-black text-white tabular-nums">{totalFleetSpeed.toFixed(1)}</span>
                    <span className="text-[10px] lg:text-sm font-bold text-slate-500">Mbps</span>
                  </div>
                </div>

                <div className="glass-card p-4 lg:p-6 relative overflow-hidden group border-emerald-500/20">
                  <div className="absolute top-0 right-0 p-2 lg:p-4 opacity-5 group-hover:opacity-10 transition-opacity">
                    <Zap size={60} className="text-emerald-500 lg:w-20 lg:h-20" />
                  </div>
                  <span className="text-[10px] lg:text-xs font-bold text-emerald-500 uppercase tracking-widest">Hash Power</span>
                  <div className="flex flex-col mt-1 lg:mt-2">
                    <div className="flex items-baseline gap-1 lg:gap-2">
                      <span className="text-2xl lg:text-4xl font-black text-emerald-400 tabular-nums">{fleetHashPower.toFixed(1)}</span>
                      <span className="text-[10px] lg:text-sm font-bold text-emerald-500/50">H/s</span>
                    </div>
                    {totalTurboBoost > 0 && (
                      <div className="text-[10px] font-bold text-amber-400 animate-pulse mt-1">
                        +{(totalTurboBoost * HASH_PER_MBPS).toFixed(1)} H/s from TURBO
                      </div>
                    )}
                  </div>
                </div>

                <div className="glass-card p-4 lg:p-6 relative overflow-hidden group">
                  <div className="absolute top-0 right-0 p-2 lg:p-4 opacity-5 group-hover:opacity-10 transition-opacity">
                    <Rocket size={60} className="lg:w-20 lg:h-20" />
                  </div>
                  <span className="text-[10px] lg:text-xs font-bold text-slate-500 uppercase tracking-widest">Total Boost</span>
                  <div className="flex flex-col mt-1 lg:mt-2">
                    <div className="flex items-baseline gap-1 lg:gap-2">
                      <span className="text-2xl lg:text-4xl font-black text-blue-400 tabular-nums">+{Number((totalBoost + totalTurboBoost + totalNitroBoost + walletBoostSum).toFixed(1))}</span>
                      <span className="text-[10px] lg:text-sm font-bold text-slate-500">Mbps</span>
                    </div>
                    {totalTurboBoost > 0 && (
                      <div className="text-[10px] font-bold text-amber-400 animate-pulse mt-1">
                        +{totalTurboBoost} Mbps TURBO
                      </div>
                    )}
                  </div>
                </div>

                <div className="glass-card p-4 lg:p-6 relative overflow-hidden group">
                  <div className="absolute top-0 right-0 p-2 lg:p-4 opacity-5 group-hover:opacity-10 transition-opacity">
                    <HardDrive size={60} className="lg:w-20 lg:h-20" />
                  </div>
                  <span className="text-[10px] lg:text-xs font-bold text-slate-500 uppercase tracking-widest">Active Miners</span>
                  <div className="flex items-baseline gap-1 lg:gap-2 mt-1 lg:mt-2">
                    <span className="text-2xl lg:text-4xl font-black text-white tabular-nums">{activeMiners.length}</span>
                    <span className="text-[10px] lg:text-sm font-bold text-slate-500">Units</span>
                  </div>
                </div>

                <div className="glass-card p-4 lg:p-6 relative overflow-hidden group">
                  <div className="absolute top-0 right-0 p-2 lg:p-4 opacity-5 group-hover:opacity-10 transition-opacity">
                    <Cpu size={60} className="lg:w-20 lg:h-20" />
                  </div>
                  <span className="text-[10px] lg:text-xs font-bold text-slate-500 uppercase tracking-widest">Platform Miners</span>
                  <div className="flex items-baseline gap-1 lg:gap-2 mt-1 lg:mt-2">
                    <span className="text-2xl lg:text-4xl font-black text-white tabular-nums">{miners.filter(m => m.walletAddress === activeWallet?.address && (m.minerType === 'platform' || !m.minerType)).length}</span>
                    <span className="text-[10px] lg:text-sm font-bold text-slate-500">Minted · {miners.filter(m => m.walletAddress === activeWallet?.address && m.minerType === 'air-node').length} Air Nodes</span>
                  </div>
                </div>

                <div className="glass-card p-4 lg:p-6 relative overflow-hidden group">
                  <div className="absolute top-0 right-0 p-2 lg:p-4 opacity-5 group-hover:opacity-10 transition-opacity">
                    <Server size={60} className="lg:w-20 lg:h-20" />
                  </div>
                  <span className="text-[10px] lg:text-xs font-bold text-slate-500 uppercase tracking-widest">Oracle NFTs</span>
                  <div className="flex items-baseline gap-1 lg:gap-2 mt-1 lg:mt-2">
                    <span className="text-2xl lg:text-4xl font-black text-white tabular-nums">{totalOracleNFTs}</span>
                    <span className="text-[10px] lg:text-sm font-bold text-slate-500">Minted</span>
                  </div>
                </div>

                <div className="glass-card p-4 lg:p-6 relative overflow-hidden group border-blue-500/20 col-span-2 md:col-span-1 lg:col-span-1">
                  <div className="absolute top-0 right-0 p-2 lg:p-4 opacity-5 group-hover:opacity-10 transition-opacity">
                    <Coins size={60} className="lg:w-20 lg:h-20" />
                  </div>
                  <div className="flex justify-between items-start">
                    <span className="text-[10px] lg:text-xs font-bold text-slate-500 uppercase tracking-widest">Pending (Current Wallet)</span>
                    {totalAccumulated > walletAccumulatedXrp && (
                       <span className="text-[8px] font-bold text-blue-400 bg-blue-400/10 px-1 rounded">Fleet: {totalAccumulated.toFixed(2)}</span>
                    )}
                  </div>
                  <div className="flex flex-col gap-1 mt-1 lg:mt-2">
                    <div className="flex items-baseline gap-1 lg:gap-2">
                      <span className="text-lg lg:text-4xl font-black text-white tabular-nums">{walletAccumulatedXrp.toFixed(4)}</span>
                      <span className="text-[10px] lg:text-sm font-bold text-slate-500">XRP</span>
                    </div>
                    <div data-air="" className="flex items-baseline gap-1 lg:gap-2">
                      <span className="text-lg lg:text-2xl font-black text-emerald-400 tabular-nums">
                        {walletAccumulatedAir > 0 && walletAccumulatedAir < 1 ? walletAccumulatedAir.toFixed(4) : Math.floor(walletAccumulatedAir).toLocaleString()}
                      </span>
                      <span data-air="" className="text-[10px] lg:text-xs font-bold text-slate-500">AIR</span>
                    </div>
                    <div className="flex items-baseline gap-1 lg:gap-2">
                      <span className="text-lg lg:text-2xl font-black text-blue-400 tabular-nums">
                        {walletAccumulatedRlusd > 0 && walletAccumulatedRlusd < 1 ? walletAccumulatedRlusd.toFixed(4) : Math.floor(walletAccumulatedRlusd).toLocaleString()}
                      </span>
                      <span className="text-[10px] lg:text-xs font-bold text-slate-500">RLUSD</span>
                    </div>
                  </div>
                  <p className="text-[8px] text-slate-600 mt-2 font-medium">Rewards accumulate every second. Click Collect to claim.</p>
                </div>

                <div className="glass-card p-4 lg:p-6 relative overflow-hidden group border-emerald-500/20 col-span-2 md:col-span-1 lg:col-span-1">
                  <div className="absolute top-0 right-0 p-2 lg:p-4 opacity-5 group-hover:opacity-10 transition-opacity">
                    <Coins size={60} className="lg:w-20 lg:h-20" />
                  </div>
                  <span className="text-[10px] lg:text-xs font-bold text-emerald-500 uppercase tracking-widest">Total Collected</span>
                  <div className="flex flex-col gap-1 mt-1 lg:mt-2">
                    <div className="flex items-baseline gap-1 lg:gap-2">
                      <span className="text-lg lg:text-4xl font-black text-white tabular-nums">{(wallets[activeWalletIndex]?.totalCollectedXrp || 0).toFixed(6)}</span>
                      <span className="text-[10px] lg:text-sm font-bold text-slate-500">XRP</span>
                    </div>
                    <div data-air="" className="flex items-baseline gap-1 lg:gap-2">
                      <span className="text-lg lg:text-2xl font-black text-emerald-400 tabular-nums">{(wallets[activeWalletIndex]?.totalCollectedAir || 0).toFixed(6)}</span>
                      <span data-air="" className="text-[10px] lg:text-xs font-bold text-slate-500">AIR</span>
                    </div>
                    <div className="flex items-baseline gap-1 lg:gap-2">
                      <span className="text-lg lg:text-2xl font-black text-blue-400 tabular-nums">{(wallets[activeWalletIndex]?.totalCollectedRlusd || 0).toFixed(6)}</span>
                      <span className="text-[10px] lg:text-xs font-bold text-slate-500">RLUSD</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Main Dashboard Layout */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                <div className="lg:col-span-12 space-y-8">
                  {/* Mining Fleet Section */}
                  <div className="space-y-6">
                    <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                      <div className="w-full lg:w-auto">
                        <h3 className="text-2xl font-black text-white tracking-tight">Mining Fleet</h3>
                        <p className="text-sm text-slate-500 mt-1">Direct access to your active mining units.</p>
                        
                        {/* Mobile Global Controls */}
                        <div className="lg:hidden w-full space-y-2 mt-6 mb-2">
                          <div className="flex items-center gap-2 px-2 mb-2">
                            <Activity size={12} className="text-blue-400" />
                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Global Controls</span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <button 
                              onClick={startAllMiners}
                              className={cn(
                                "flex items-center justify-center gap-2 py-2 rounded-lg text-[10px] font-bold transition-all active:scale-95",
                                allStarted 
                                  ? "emerald-gradient text-black shadow-[0_0_20px_rgba(16,185,129,0.6)] border-transparent animate-pulse" 
                                  : "bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20"
                              )}
                            >
                              <div className={cn("w-2 h-2 rounded-full", allStarted ? "bg-black" : "bg-emerald-500 animate-pulse")} />
                              START ALL
                            </button>
                            <button 
                              onClick={pauseAllMiners}
                              className={cn(
                                "flex items-center justify-center gap-2 py-2 rounded-lg text-[10px] font-bold transition-all active:scale-95",
                                anyPaused
                                  ? "bg-amber-500 text-black shadow-[0_0_20px_rgba(245,158,11,0.6)] border-transparent"
                                  : "bg-amber-500/10 border border-amber-500/20 text-amber-400 hover:bg-amber-500/20"
                              )}
                            >
                              <Pause size={10} fill="currentColor" /> PAUSE ALL
                            </button>
                            <button 
                              onClick={stopAllMiners}
                              className={cn(
                                "flex items-center justify-center gap-2 py-2 rounded-lg text-[10px] font-bold transition-all active:scale-95 col-span-2",
                                allStopped
                                  ? "bg-rose-500 text-white shadow-[0_0_20px_rgba(244,63,94,0.6)] border-transparent"
                                  : "bg-rose-500/10 border border-rose-500/20 text-rose-400 hover:bg-rose-500/20"
                              )}
                            >
                              <Square size={10} fill="currentColor" /> STOP ALL MINING
                            </button>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap lg:flex-nowrap items-center gap-3 w-full lg:w-auto overflow-x-auto pb-2 lg:pb-0 scrollbar-hide">
                        <div className="flex bg-white/5 p-1 rounded-xl border border-white/10 shrink-0">
                          <button
                            onClick={() => { setMinerTab('all'); setDashboardMinerPage(1); setMinerPage(1); }}
                            className={cn(
                              "px-4 py-2 rounded-lg text-xs font-bold transition-all",
                              minerTab === 'all' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white"
                            )}
                          >
                            All Miners
                          </button>
                          <button
                            onClick={() => { setMinerTab('platform'); setDashboardMinerPage(1); setMinerPage(1); }}
                            className={cn(
                              "px-4 py-2 rounded-lg text-xs font-bold transition-all",
                              minerTab === 'platform' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white"
                            )}
                          >
                            Platform Miners
                          </button>
                          <button
                            onClick={() => { setMinerTab('oracle'); setDashboardMinerPage(1); setMinerPage(1); }}
                            className={cn(
                              "px-4 py-2 rounded-lg text-xs font-bold transition-all shrink-0",
                              minerTab === 'oracle' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white"
                            )}
                          >
                            Oracle Miners
                          </button>
                          <button
                            data-air="" onClick={() => { setMinerTab('air-node'); setDashboardMinerPage(1); setMinerPage(1); }}
                            className={cn(
                              "px-4 py-2 rounded-lg text-xs font-bold transition-all shrink-0",
                              minerTab === 'air-node' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white"
                            )}
                          >
                            Air Nodes
                          </button>
                          <button
                            onClick={() => { setMinerTab('master-node'); setDashboardMinerPage(1); setMinerPage(1); }}
                            className={cn(
                              "px-4 py-2 rounded-lg text-xs font-bold transition-all shrink-0",
                              minerTab === 'master-node' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white"
                            )}
                          >
                            Master Nodes
                          </button>
                        </div>
                        {minerTab === 'oracle' && (
                          <div className="flex gap-2 shrink-0">
                            <button 
                              onClick={handleConvertMiners}
                              className="px-4 py-2 bg-blue-500/10 text-blue-400 rounded-xl text-xs font-bold hover:bg-blue-500/20 transition-colors border border-blue-500/20"
                            >
                              CONVERT MINERS
                            </button>
                            <button 
                              onClick={() => setShowAcceptOfferModal(true)}
                              className="px-4 py-2 bg-purple-500/10 text-purple-400 rounded-xl text-xs font-bold hover:bg-purple-500/20 transition-colors border border-purple-500/20"
                            >
                              ACCEPT TRANSFER
                            </button>
                          </div>
                        )}
                        <div className="relative flex-1 lg:flex-none min-w-[150px]">
                          <input 
                            type="text"
                            placeholder="Search miners..."
                            value={dashboardSearchQuery}
                            onChange={(e) => setDashboardSearchQuery(e.target.value)}
                            className="w-full lg:w-48 pl-10 pr-4 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white focus:outline-none focus:border-blue-500/50 transition-all"
                          />
                          <Activity size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                        </div>

                        <button
                          onClick={() => setDashboardSortByFavorites(!dashboardSortByFavorites)}
                          className={cn(
                            "p-2 rounded-xl border transition-all shrink-0 flex items-center justify-center",
                            dashboardSortByFavorites 
                              ? "bg-amber-500/20 border-amber-500/50 text-amber-400" 
                              : "bg-white/5 border-white/10 text-slate-400 hover:text-white"
                          )}
                          title="Sort by Favorites"
                        >
                          <Star size={16} className={dashboardSortByFavorites ? "fill-amber-400" : ""} />
                        </button>

                        <div className="flex items-center gap-1 bg-white/5 p-1 rounded-xl border border-white/10 shrink-0">
                          <button 
                            onClick={() => setDashboardViewMode('grid-2')}
                            className={cn("p-1.5 rounded-lg transition-all text-[10px] font-bold", dashboardViewMode === 'grid-2' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white")}
                            title="2x2 Grid"
                          >
                            2x2
                          </button>
                          <button 
                            onClick={() => setDashboardViewMode('grid-3')}
                            className={cn("p-1.5 rounded-lg transition-all text-[10px] font-bold", dashboardViewMode === 'grid-3' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white")}
                            title="3x3 Grid"
                          >
                            3x3
                          </button>
                          <button 
                            onClick={() => setDashboardViewMode('grid-4')}
                            className={cn("p-1.5 rounded-lg transition-all text-[10px] font-bold", dashboardViewMode === 'grid-4' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white")}
                            title="4x4 Grid"
                          >
                            4x4
                          </button>
                          <button 
                            onClick={() => setDashboardViewMode('list')}
                            className={cn("p-1.5 rounded-lg transition-all", dashboardViewMode === 'list' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white")}
                            title="List View"
                          >
                            <ListIcon size={14} />
                          </button>
                          <button 
                            onClick={() => setDashboardViewMode('compact-list')}
                            className={cn("p-1.5 rounded-lg transition-all", dashboardViewMode === 'compact-list' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white")}
                            title="Compact List View"
                          >
                            <Table size={14} />
                          </button>
                        </div>

                        {(dashboardViewMode === 'list' || dashboardViewMode === 'compact-list') && (
                          <button
                            onClick={() => setDashboardSortByFavorites(!dashboardSortByFavorites)}
                            className={cn("px-3 py-1.5 rounded-xl border text-[10px] font-bold transition-all", dashboardSortByFavorites ? "bg-blue-500/10 border-blue-500/30 text-blue-400" : "bg-white/5 border-white/10 text-slate-500 hover:text-white")}
                          >
                            Favs First
                          </button>
                        )}

                        <div className="flex items-center gap-2">
                          <button 
                            onClick={() => openCollectAllModal('all')}
                            className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20 transition-all font-bold text-[10px] flex items-center gap-2"
                            title="Collect All Miners"
                          >
                            <Coins size={14} />
                            COLLECT ALL
                          </button>
                          <button 
                            onClick={exportData}
                            className="p-2 rounded-xl bg-white/5 border border-white/10 text-slate-500 hover:text-white transition-all"
                            title="Export JSON Data"
                          >
                            <ArrowDown size={14} />
                          </button>
                        </div>

                        <button
                          onClick={() => setCurrentPage('estimates')}
                          className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-bold text-[10px] hover:bg-white/10 transition-all flex items-center gap-2"
                        >
                          <TrendingUp size={12} />
                          TEST SPEED
                        </button>
                        <button
                          onClick={toggleAutoPayFees}
                          className={cn(
                            "px-3 py-2 rounded-xl font-bold text-[10px] transition-all flex items-center gap-2",
                            activeWallet?.autoPayFees 
                              ? "bg-emerald-500 text-white shadow-[0_0_15px_rgba(16,185,129,0.5)]" 
                              : "bg-white/5 border border-white/10 text-slate-400 hover:text-white"
                          )}
                        >
                          <RefreshCw size={12} className={activeWallet?.autoPayFees ? "animate-spin-slow" : ""} />
                          AUTO-PAY {isFeeEliminatedForWallet(activeWallet?.address) ? 'ELIMINATED' : (activeWallet?.autoPayFees ? 'ON' : 'OFF')}
                        </button>
                        <button
                          onClick={handlePayAllFeesClick}
                          className={cn(
                            "px-3 py-2 rounded-xl font-bold text-[10px] transition-all flex items-center gap-2",
                            "bg-amber-500/10 border border-amber-500/20 text-amber-500 hover:bg-amber-500 hover:text-black"
                          )}
                        >
                          <AlertTriangle size={12} />
                          RESTART ALL
                        </button>
                        <button
                          onClick={() => setShowTurboModal(true)}
                          className={cn(
                            "px-3 py-2 rounded-xl font-bold text-[10px] transition-all flex items-center gap-2",
                            airBoost.active 
                              ? "bg-amber-500 text-white shadow-[0_0_15px_rgba(245,158,11,0.5)] animate-pulse" 
                              : "bg-white/5 border border-white/10 text-slate-400 hover:text-white"
                          )}
                        >
                          <Zap size={12} />
                          {airBoost.active ? `TURBO (+${airBoost.bonusMbps})` : 'TURBO INFO'}
                        </button>
                        <button
                          onClick={() => setShowNitroModal(true)}
                          className={cn(
                            "px-3 py-2 rounded-xl font-bold text-[10px] transition-all flex items-center gap-2",
                            nitroBoost.active 
                              ? "bg-purple-500 text-white shadow-[0_0_15px_rgba(168,85,247,0.5)] animate-pulse" 
                              : "bg-white/5 border border-white/10 text-slate-400 hover:text-white"
                          )}
                        >
                          <Zap size={12} />
                          {nitroBoost.active ? `NITRO (+${nitroBoost.bonusMbps})` : 'NITRO INFO'}
                        </button>
                      </div>
                    </div>

                    <div className={cn(
                      "gap-6",
                      dashboardViewMode === 'grid-2' ? "grid grid-cols-1 md:grid-cols-2 gap-6" :
                      dashboardViewMode === 'grid-3' ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" :
                      dashboardViewMode === 'grid-4' ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6" :
                      "flex flex-col gap-6"
                    )}>
                      {minerTab === 'master-node' ? (
                        globalMasterNodes.length > 0 ? (
                          globalMasterNodes.map((node, index) => renderMasterNodeCard(node, true))
                        ) : (
                          <div className="md:col-span-2 py-16 flex flex-col items-center justify-center glass-card border-dashed border-white/10 bg-white/[0.02]">
                            <div className="w-20 h-20 rounded-3xl bg-white/5 flex items-center justify-center text-slate-600 mb-6">
                              <Globe size={40} />
                            </div>
                            <h4 className="text-xl font-bold text-white">No Master Nodes Found</h4>
                            <p className="text-sm text-slate-500 mt-2 mb-8 max-w-xs text-center text-balance">
                              No master nodes are currently active on the network discovery. 
                            </p>
                            <button 
                              onClick={() => setCurrentPage('master-nodes')}
                              className="px-8 py-4 rounded-2xl blue-gradient text-white font-black glow-blue shadow-xl shadow-blue-600/20"
                            >
                              DISCOVER NODES
                            </button>
                          </div>
                        )
                      ) : paginatedDashboardMiners.map((miner, index) => (
                        <div key={`${miner.id}-${index}`} className={cn(
                          "glass-card p-6 group hover:border-blue-500/30 transition-all relative overflow-hidden",
                          miner.status === 'active' 
                            ? (airBoost.active 
                                ? "border-blue-500/50 shadow-[0_0_20px_rgba(59,130,246,0.5)] active-mining-card" 
                                : "border-emerald-500/30 shadow-[0_0_15px_rgba(16,185,129,0.2)] active-mining-card")
                            : ""
                        )}>
                          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                            <div className="flex items-center gap-4">
                              <div className={cn(
                                "w-12 h-12 rounded-2xl flex items-center justify-center transition-transform group-hover:scale-110",
                                miner.status === 'active' ? "bg-blue-500/10 text-blue-400" : 
                                miner.status === 'paused' ? "bg-amber-500/10 text-amber-400" : "bg-rose-500/10 text-rose-400"
                              )}>
                                <Cpu size={24} />
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <h3 className="font-bold text-white">{miner.name}</h3>
                                  {miner.category === 'free' ? (
                                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-400 uppercase tracking-widest border border-emerald-500/20">Free</span>
                                  ) : (
                                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-blue-500/20 text-blue-400 uppercase tracking-widest border border-blue-500/20">Paid</span>
                                  )}
                                  {isFeeEliminatedForWallet(miner.walletAddress) && (
                                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 uppercase tracking-widest border border-emerald-500/20 flex items-center gap-1">
                                      <CheckCircle size={10} /> ELIMINATED
                                    </span>
                                  )}

                                  {miner.isFavorite && <ShieldCheck size={14} className="text-blue-400 fill-blue-400/20" />}
                                </div>
                                <div className="flex items-center gap-2 mt-1">
                                  <div className={cn(
                                    "w-1.5 h-1.5 rounded-full",
                                    miner.status === 'active' ? "bg-emerald-500 animate-pulse" : 
                                    miner.status === 'paused' ? "bg-amber-500" : "bg-rose-500"
                                  )} />
                                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{miner.status}</span>
                                  <span className="text-[10px] font-bold text-slate-600 uppercase tracking-widest px-1">|</span>
                                  <span className={cn(
                                    "text-[10px] font-bold uppercase tracking-widest",
                                    isMinerFeePaid(miner) ? 'text-emerald-400' : 'text-rose-400'
                                  )}>
                                    Fee: {isFeeEliminatedForWallet(miner.walletAddress) ? 'ELIMINATED' : formatTimeLeft(getMinerFeeTimeLeft(miner))}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-row sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto gap-2">
                              <div className="flex gap-1">
                                <button 
                                  onClick={() => setMinerStatus(miner.id, 'active')}
                                  className={cn("p-1.5 rounded-lg transition-all", miner.status === 'active' ? "bg-emerald-500 text-white" : "text-slate-500 hover:text-emerald-400")}
                                  title="Start"
                                >
                                  <Play size={12} fill="currentColor" />
                                </button>
                                <button 
                                  onClick={() => setMinerStatus(miner.id, 'paused')}
                                  className={cn("p-1.5 rounded-lg transition-all", miner.status === 'paused' ? "bg-amber-500 text-white" : "text-slate-500 hover:text-amber-400")}
                                  title="Pause"
                                >
                                  <Pause size={12} fill="currentColor" />
                                </button>
                                <button 
                                  onClick={() => setMinerStatus(miner.id, 'stopped')}
                                  className={cn("p-1.5 rounded-lg transition-all", miner.status === 'stopped' ? "bg-rose-500 text-white" : "text-slate-500 hover:text-rose-400")}
                                  title="Stop"
                                >
                                  <Square size={12} fill="currentColor" />
                                </button>
                                {!isFeeEliminatedForWallet(miner.walletAddress) && (getMinerFeeTimeLeft(miner) < 12 * 60 * 60 * 1000) && (
                                  <button 
                                    onClick={() => payServiceFee(miner.id)}
                                    className={cn(
                                      "px-2 py-1 rounded-lg transition-all text-[10px] font-black uppercase tracking-widest flex items-center gap-1",
                                      !isMinerFeePaid(miner) 
                                        ? "bg-rose-500 text-white animate-pulse shadow-[0_0_10px_rgba(244,63,94,0.5)]" 
                                        : "bg-amber-500/10 text-amber-500 hover:bg-amber-500 hover:text-black"
                                    )}
                                    title="Pay Service Fee"
                                  >
                                    <AlertTriangle size={12} fill="currentColor" />
                                    {isFeeEliminatedForWallet(miner.walletAddress) ? '' : !isMinerFeePaid(miner) ? 'PAY FEE' : ''}
                                  </button>
                                )}
                              </div>
                              <div className="text-[10px] font-black text-blue-400">x{miner.multiplier.toFixed(1)}</div>
                            </div>
                          </div>

                          <div className="space-y-4">
                            <div className={cn(
                              "flex justify-between items-start gap-4",
                              dashboardViewMode === 'grid-4' ? "flex-col" : 
                              dashboardViewMode === 'grid-3' ? "flex-col 2xl:flex-row 2xl:items-end 2xl:gap-0" : 
                              "flex-col xl:flex-row xl:items-end xl:gap-0"
                            )}>
                              <div className={cn(
                                "grid grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))] gap-3 w-full",
                                dashboardViewMode === 'grid-4' ? "flex-col sm:flex-row" : 
                                dashboardViewMode === 'grid-3' ? "2xl:w-auto lg:gap-6" : 
                                "xl:w-auto lg:gap-6"
                              )}>
                                <div className="flex-1 min-w-0">
                                  <div className="text-[10px] lg:text-xs font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap truncate">Accumulated XRP</div>
                                  <div className="text-lg lg:text-2xl font-black text-white tabular-nums whitespace-nowrap truncate">
                                    {miner.accumulatedXrp.toFixed(6)} <span className="text-[10px] lg:text-xs font-bold text-slate-500">XRP</span>
                                  </div>
                                </div>
                                <div data-air="" className="flex-1 min-w-0">
                                  <div className="text-[10px] lg:text-xs font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap truncate">Accumulated AIR</div>
                                  <div className="text-lg lg:text-2xl font-black text-emerald-400 tabular-nums whitespace-nowrap truncate">
                                    {(miner.accumulatedAir || 0).toFixed(6)} <span data-air="" className="text-[10px] lg:text-xs font-bold text-slate-500">AIR</span>
                                  </div>
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="text-[10px] lg:text-xs font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap truncate">Accumulated RLUSD</div>
                                  <div className="text-lg lg:text-2xl font-black text-blue-400 tabular-nums whitespace-nowrap truncate">
                                    {(miner.accumulatedRlusd || 0).toFixed(6)} <span className="text-[10px] lg:text-xs font-bold text-slate-500">RLUSD</span>
                                  </div>
                                </div>
                              </div>
                              {miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000 && (
                                <div className="text-[8px] font-bold text-amber-500 uppercase tracking-widest bg-amber-500/10 px-2 py-1 rounded-lg border border-amber-500/20 mt-2 lg:mt-0">
                                  Cooldown: {Math.ceil((5 * 60 * 1000 - (Date.now() - miner.lastCollectTime)) / 1000)}s
                                </div>
                              )}
                            </div>

                            <div className="pt-4 border-t border-white/5">
                                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center text-[10px] font-bold uppercase tracking-widest mb-2 gap-2 sm:gap-0">
                                    <span className="text-slate-500">Performance</span>
                                    <div className="flex flex-wrap gap-2 sm:gap-3">
                                      {miner.minerType === 'oracle' ? (
                                        <>
                                          <span className="text-slate-500">Base <span className="text-white">+100.0</span></span>
                                          <span className="text-indigo-400">Net <span className="font-black">+{networkBonus.toFixed(1)}</span></span>
                                          <span className="text-emerald-400 font-black">Total {(100 + networkBonus).toFixed(1)} Mbps</span>
                                        </>
                                      ) : (
                                        <>
                                          <span className="text-slate-500">Base <span className="text-white">+10.0</span></span>
                                          <span className="text-indigo-400">Net <span className="font-black">+{networkBonus.toFixed(1)}</span></span>
                                          <span className="text-blue-400">Boost <span className="font-black">+{miner.boostLevel}</span></span>
                                          {walletBoost > 0 && <span className="text-cyan-400">Wallet +{walletBoost.toFixed(1)}</span>}
                                          {miner.turboUntil && miner.turboUntil > Date.now() && <span className="text-orange-400">TURBO <span className="font-black">+{miner.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS}</span></span>}
                                          {miner.nitroUntil && miner.nitroUntil > Date.now() && <span className="text-purple-400">NITRO <span className="font-black">+{miner.nitroBonusMbps}</span></span>}
                                          {airBoost.active && <span className="text-amber-400">Global TURBO <span className="font-black">+{airBoost.bonusMbps}</span></span>}
                                          {nitroBoost.active && <span className="text-purple-400">Global NITRO <span className="font-black">+{nitroBoost.bonusMbps}</span></span>}
                                          <span className="text-emerald-400 font-black">Total {(10 + miner.boostLevel + (miner.turboUntil && miner.turboUntil > Date.now() ? (miner.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (miner.nitroUntil && miner.nitroUntil > Date.now() ? (miner.nitroBonusMbps || 0) : 0) + (airBoost.active ? airBoost.bonusMbps : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0) + walletBoost + networkBonus).toFixed(1)} Mbps</span>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                  <div className="h-1 bg-white/5 rounded-full overflow-hidden">
                                    <motion.div 
                                      className="h-full blue-gradient"
                                      animate={{ width: miner.status === 'active' ? `${Math.min(100, ((miner.minerType === 'oracle' ? 100 : 10 + miner.boostLevel + (miner.turboUntil && miner.turboUntil > Date.now() ? (miner.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (miner.nitroUntil && miner.nitroUntil > Date.now() ? (miner.nitroBonusMbps || 0) : 0) + (airBoost.active ? airBoost.bonusMbps : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0) + walletBoost) + networkBonus) / (miner.minerType === 'oracle' ? 1.5 : 0.5))}%` : '0%' }}
                                    />
                                  </div>
                            </div>

                            {miner.nftTokenId && (
                              <div className="mt-4 p-3 rounded-xl bg-white/5 border border-white/10 flex flex-col gap-2">
                                <div className="flex justify-between items-center">
                                  <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest">NFT Token ID</span>
                                  <div className="flex items-center gap-2">
                                    <span className="text-[10px] font-mono text-slate-300 truncate max-w-[150px]" title={miner.nftTokenId}>{miner.nftTokenId}</span>
                                    <button 
                                      onClick={() => navigator.clipboard.writeText(miner.nftTokenId!)}
                                      className="text-slate-500 hover:text-white transition-colors"
                                      title="Copy NFT ID"
                                    >
                                      <Copy size={12} />
                                    </button>
                                  </div>
                                </div>
                                <div className="flex justify-between items-center">
                                  <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest">Mint Date</span>
                                  <span className="text-[10px] text-slate-300">{new Date(miner.purchaseDate).toLocaleDateString()}</span>
                                </div>
                                <a 
                                  href={`https://livenet.xrpl.org/nft/${miner.nftTokenId}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="mt-1 w-full py-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[9px] font-bold hover:bg-blue-500/20 transition-all flex items-center justify-center gap-1"
                                >
                                  <ArrowUpRight size={12} />
                                  VIEW ON EXPLORER
                                </a>
                                <div className="flex gap-2">
                                  <button 
                                    onClick={() => setShowNftOfferModal({ isOpen: true, minerId: miner.id, nftTokenId: miner.nftTokenId! })}
                                    className="flex-1 py-1.5 rounded-lg bg-purple-500/10 border border-purple-500/20 text-purple-400 text-[9px] font-bold hover:bg-purple-500/20 transition-all flex items-center justify-center gap-1"
                                  >
                                    TRANSFER / SELL
                                  </button>
                                  <button 
                                    onClick={() => burnMiner(miner.id)}
                                    className="flex-1 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-[9px] font-bold hover:bg-red-500/20 transition-all flex items-center justify-center gap-1"
                                  >
                                    <Trash2 size={12} />
                                    BURN
                                  </button>
                                </div>
                              </div>
                            )}

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div className="flex flex-col gap-2">
                                {miner.minerType === 'air-node' ? (
                                  <>
                                    <div className="flex gap-2">
                                      <button 
                                        disabled={miner.accumulatedXrp <= 0 || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                                        onClick={() => collectRewards(miner.id, 'xrp')}
                                        className="flex-1 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-bold hover:bg-blue-500/20 transition-all disabled:opacity-30"
                                      >
                                        XRP
                                      </button>
                                      <button data-air="" 
                                        disabled={(miner.accumulatedAir || 0) <= 0 || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                                        onClick={() => collectRewards(miner.id, 'air')}
                                        className="flex-1 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[10px] font-bold hover:bg-emerald-500/20 transition-all disabled:opacity-30"
                                      >
                                        AIR
                                      </button>
                                      <button 
                                        disabled={(miner.accumulatedRlusd || 0) <= 0 || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                                        onClick={() => collectRewards(miner.id, 'rlusd')}
                                        className="flex-1 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-bold hover:bg-blue-500/20 transition-all disabled:opacity-30"
                                      >
                                        RLUSD
                                      </button>
                                    </div>
                                    <button 
                                      disabled={(miner.accumulatedXrp <= 0 && (miner.accumulatedAir || 0) <= 0 && (miner.accumulatedRlusd || 0) <= 0) || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                                      onClick={() => collectRewards(miner.id, 'all')}
                                      className="w-full mt-2 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-[10px] font-bold hover:bg-white/10 transition-all disabled:opacity-30"
                                    >
                                      COLLECT ALL
                                    </button>
                                    <button 
                                      onClick={() => {
                                        setSellBackMinerId(miner.id);
                                        setShowSellBackConfirm(true);
                                      }}
                                      className="w-full mt-2 py-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-[10px] font-bold hover:bg-red-500/20 transition-all"
                                    >
                                      SELL BACK
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <div className="flex gap-2">
                                      <button 
                                        disabled={miner.accumulatedXrp <= 0 || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                                        onClick={() => collectRewards(miner.id, 'xrp')}
                                        className="flex-1 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-bold hover:bg-blue-500/20 transition-all disabled:opacity-30"
                                      >
                                        XRP
                                      </button>
                                      <button data-air="" 
                                        disabled={(miner.accumulatedAir || 0) <= 0 || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                                        onClick={() => collectRewards(miner.id, 'air')}
                                        className="flex-1 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[10px] font-bold hover:bg-emerald-500/20 transition-all disabled:opacity-30"
                                      >
                                        AIR
                                      </button>
                                      <button 
                                        disabled={(miner.accumulatedRlusd || 0) <= 0 || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                                        onClick={() => collectRewards(miner.id, 'rlusd')}
                                        className="flex-1 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-bold hover:bg-blue-500/20 transition-all disabled:opacity-30"
                                      >
                                        RLUSD
                                      </button>
                                    </div>
                                    <button 
                                      disabled={(miner.accumulatedXrp <= 0 && (miner.accumulatedAir || 0) <= 0 && (miner.accumulatedRlusd || 0) <= 0) || (!!miner.lastCollectTime && Date.now() - miner.lastCollectTime < 5 * 60 * 1000)}
                                      onClick={() => collectRewards(miner.id, 'all')}
                                      className="w-full py-2 rounded-xl bg-white/5 border border-white/10 text-white text-[10px] font-bold hover:bg-white/10 transition-all disabled:opacity-30"
                                    >
                                      COLLECT ALL
                                    </button>
                                  </>
                                )}
                                {(miner.accumulatedXrp > 0 && miner.accumulatedXrp < 0.00001) && ((miner.accumulatedAir || 0) < 0.00001) && (
                                  <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[7px] font-bold text-amber-500 uppercase tracking-widest">
                                    <AlertTriangle size={8} />
                                    Threshold: 0.00001
                                  </div>
                                )}
                              </div>
                              {miner.minerType !== 'oracle' && (
                                <div className={cn("grid gap-2 relative group/boost", miner.minerType === 'air-node' ? "grid-cols-2" : "grid-cols-3")}>
                                  {miner.minerType !== 'air-node' && (
                                    <button 
                                      onClick={() => {
                                        setBoostQuantity(1);
                                        setShowBoostModal({ isOpen: true, minerId: miner.id });
                                      }}
                                      disabled={miner.boostLevel >= 10}
                                      className={cn(
                                        "w-full py-3 rounded-xl text-white text-[10px] font-bold transition-all flex items-center justify-center gap-1",
                                        miner.boostLevel >= 10 ? "bg-slate-800 border border-white/5 opacity-50 cursor-not-allowed" : "blue-gradient hover:opacity-90"
                                      )}
                                    >
                                      <Rocket size={14} />
                                      {miner.boostLevel >= 10 ? 'MAX BOOST' : 'BOOST (+1)'}
                                    </button>
                                  )}
                                  <button 
                                    onClick={() => turboMiner(miner.id)}
                                    disabled={miner.turboUntil && miner.turboUntil > Date.now()}
                                    className={cn(
                                      "w-full py-3 rounded-xl text-white text-[10px] font-bold transition-all flex items-center justify-center gap-1",
                                      miner.turboUntil && miner.turboUntil > Date.now() 
                                        ? "bg-amber-500/20 border border-amber-500/30 text-amber-400 cursor-not-allowed" 
                                        : "bg-gradient-to-r from-amber-500 to-orange-500 hover:opacity-90 shadow-[0_0_10px_rgba(245,158,11,0.3)]"
                                    )}
                                  >
                                    <Zap size={14} />
                                    {miner.turboUntil && miner.turboUntil > Date.now() ? (
                                      (() => {
                                        const timeLeft = Math.max(0, miner.turboUntil - Date.now());
                                        const h = Math.floor(timeLeft / 3600000);
                                        const m = Math.floor((timeLeft % 3600000) / 60000);
                                        const s = Math.floor((timeLeft % 60000) / 1000);
                                        return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
                                      })()
                                    ) : (
                                      `TURBO`
                                    )}
                                  </button>
                                  <button 
                                    onClick={() => nitroMiner(miner.id)}
                                    disabled={miner.nitroUntil && miner.nitroUntil > Date.now()}
                                    className={cn(
                                      "w-full py-3 rounded-xl text-white text-[10px] font-bold transition-all flex items-center justify-center gap-1",
                                      miner.nitroUntil && miner.nitroUntil > Date.now() 
                                        ? "bg-purple-500/20 border border-purple-500/30 text-purple-400 cursor-not-allowed" 
                                        : "bg-gradient-to-r from-purple-500 to-fuchsia-500 hover:opacity-90 shadow-[0_0_10px_rgba(168,85,247,0.3)]"
                                    )}
                                  >
                                    <Flame size={14} />
                                    {miner.nitroUntil && miner.nitroUntil > Date.now() ? (
                                      (() => {
                                        const timeLeft = Math.max(0, miner.nitroUntil - Date.now());
                                        const h = Math.floor(timeLeft / 3600000);
                                        const m = Math.floor((timeLeft % 3600000) / 60000);
                                        const s = Math.floor((timeLeft % 60000) / 1000);
                                        return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
                                      })()
                                    ) : (
                                      `NITRO`
                                    )}
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                      
                      {filteredDashboardMiners.length === 0 && minerTab !== 'master-node' && (
                        <div className="md:col-span-2 py-16 flex flex-col items-center justify-center glass-card border-dashed border-white/10 bg-white/[0.02]">
                          <div className="w-20 h-20 rounded-3xl bg-white/5 flex items-center justify-center text-slate-600 mb-6">
                            <HardDrive size={40} />
                          </div>
                          <h4 className="text-xl font-bold text-white">No {minerTab === 'oracle' ? 'Oracle ' : minerTab === 'air-node' ? 'Air ' : minerTab === 'master-node' ? 'Master ' : ''}Miners Active</h4>
                          <p className="text-sm text-slate-500 mt-2 mb-8 max-w-xs text-center">
                            {minerTab === 'oracle' 
                              ? "Purchase an Oracle Miner NFT to permanently boost your hash rate by 100 Mbps."
                              : minerTab === 'air-node'
                                ? "Purchase an Air Node NFT to permanently boost your hash rate by 10 Mbps and earn AIR."
                                : minerTab === 'master-node'
                                  ? "Connect to a Master Node to secure the network and earn high-yield protocol rewards."
                                  : (activeWalletIndex !== null && !hasClaimedFreeMiner 
                                    ? "Start your mining journey with a free miner and secure the XRPL network." 
                                    : "Start your mining journey by purchasing a miner and secure the XRPL network.")}
                          </p>
                          <button 
                            onClick={() => {
                              if (minerTab === 'air-node') {
                                setCurrentPage('air-nodes');
                              } else if (minerTab === 'master-node') {
                                setCurrentPage('master-nodes');
                              } else {
                                setPurchaseQuantity(1);
                                setPurchaseMinerName('');
                                setShowPurchaseConfirm(true);
                              }
                            }}
                            className="px-8 py-4 rounded-2xl blue-gradient text-white font-black glow-blue shadow-xl shadow-blue-600/20"
                          >
                            {minerTab === 'oracle' ? 'BUY ORACLE MINER (100 XRP)' : minerTab === 'air-node' ? 'BUY AIR NODE' : minerTab === 'master-node' ? 'ESTABLISH MASTER NODE' : (activeWalletIndex !== null && !hasClaimedFreeMiner ? 'CLAIM FREE MINER' : `BUY MINER (${MINER_PRICE_XRP} XRP)`)}
                          </button>
                        </div>
                      )}
                    </div>

                    {totalDashboardMinerPages > 1 && (
                      <div className="flex items-center justify-center gap-2 mt-8">
                        <button
                          onClick={() => setDashboardMinerPage(p => Math.max(1, p - 1))}
                          disabled={dashboardMinerPage === 1}
                          className="p-2 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white disabled:opacity-30 transition-all"
                        >
                          <ChevronRight size={18} className="rotate-180" />
                        </button>
                        <div className="flex items-center gap-1">
                          {Array.from({ length: totalDashboardMinerPages }).map((_, i) => (
                            <button
                              key={i}
                              onClick={() => setDashboardMinerPage(i + 1)}
                              className={cn(
                                "w-8 h-8 rounded-lg text-xs font-bold transition-all",
                                dashboardMinerPage === i + 1 ? "bg-blue-600 text-white" : "bg-white/5 text-slate-400 hover:bg-white/10"
                              )}
                            >
                              {i + 1}
                            </button>
                          ))}
                        </div>
                        <button
                          onClick={() => setDashboardMinerPage(p => Math.min(totalDashboardMinerPages, p + 1))}
                          disabled={dashboardMinerPage === totalDashboardMinerPages}
                          className="p-2 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white disabled:opacity-30 transition-all"
                        >
                          <ChevronRight size={18} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-12 grid grid-cols-1 lg:grid-cols-3 gap-8">
                  {/* Efficiency Stats */}
                  <div className="glass-card p-6 border-purple-500/20 bg-purple-500/5 relative overflow-hidden group flex flex-col h-full">
                    <div className="flex-1">
                      <div className="absolute -right-8 -top-8 opacity-5 group-hover:opacity-10 transition-opacity rotate-12">
                        <TrendingUp size={120} />
                      </div>
                      <div className="flex items-center gap-2 text-purple-400 mb-6">
                        <Zap size={16} />
                        <span className="text-xs font-bold uppercase tracking-widest">Performance Metrics</span>
                      </div>
                      <div className="space-y-6">
                        <div className="flex justify-between items-end">
                          <div className="space-y-1">
                            <span className="text-[10px] text-slate-500 font-bold uppercase tracking-tighter">Avg Multiplier</span>
                            <div className="text-2xl font-black text-white">{avgMultiplier.toFixed(2)}x</div>
                          </div>
                          <div className="text-[10px] font-bold text-purple-400 bg-purple-400/10 px-2 py-1 rounded-lg shrink-0">OPTIMIZED</div>
                        </div>
                        <div className="flex justify-between items-end">
                          <div className="space-y-1">
                            <span className="text-[10px] text-slate-500 font-bold uppercase tracking-tighter">Total Fleet Boost</span>
                            <div className="text-2xl font-black text-white">+{totalBoost} Mbps</div>
                          </div>
                          <div className="text-[10px] font-bold text-blue-400 bg-blue-400/10 px-2 py-1 rounded-lg shrink-0">ACTIVE</div>
                        </div>
                        {activeMiners.some(m => m.turboUntil && m.turboUntil > Date.now()) && (
                          <div className="flex justify-between items-end">
                            <div className="space-y-1">
                              <span className="text-[10px] text-orange-500 font-bold uppercase tracking-tighter">Individual Turbo Boosts</span>
                              <div className="text-2xl font-black text-orange-400">
                                +{activeMiners.filter(m => m.turboUntil && m.turboUntil > Date.now()).reduce((acc, m) => acc + (m.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS), 0)} Mbps
                              </div>
                            </div>
                            <div className="text-[10px] font-bold text-orange-400 bg-orange-400/10 px-2 py-1 rounded-lg animate-pulse shrink-0">ACTIVE</div>
                          </div>
                        )}
                        {airBoost.active && (
                          <div className="flex justify-between items-end">
                            <div className="space-y-1">
                              <span className="text-[10px] text-amber-500 font-bold uppercase tracking-tighter">Global Turbo Bonus</span>
                              <div className="text-2xl font-black text-amber-400">+{airBoost.bonusMbps} Mbps</div>
                            </div>
                            <div className="text-[10px] font-bold text-amber-400 bg-amber-400/10 px-2 py-1 rounded-lg animate-pulse shrink-0">ACTIVE</div>
                          </div>
                        )}
                        {/* Master Node Connection Status */}
                        <div className="flex justify-between items-end pt-4 border-t border-purple-500/10">
                          <div className="space-y-1">
                            <span className="text-[10px] text-blue-500 font-bold uppercase tracking-tighter">Master Node Connection</span>
                            <div className="text-sm font-black text-white flex items-center gap-2">
                              {connectedNodeId ? (
                                <>
                                  <Globe size={12} className="text-blue-400 animate-pulse" />
                                  {(masterNodes.find(n => n.id === connectedNodeId) || globalMasterNodes.find(n => n.id === connectedNodeId))?.name || 'Node Connected'}
                                </>
                              ) : (
                                <span className="text-slate-600">DISCONNECTED</span>
                              )}
                            </div>
                          </div>
                          {connectedNodeId && (
                            <button 
                              onClick={() => setConnectedNodeId(null)}
                              className="text-[10px] font-bold text-rose-400 bg-rose-400/10 px-2 py-1 rounded-lg hover:bg-rose-400/20 transition-all shrink-0 uppercase"
                            >
                              Disconnect
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    <button 
                      onClick={startAllMiners}
                      className="w-full py-3 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400 text-xs font-bold hover:bg-purple-500/20 transition-all flex items-center justify-center gap-2 mt-6 uppercase tracking-widest"
                    >
                      <Play size={14} fill="currentColor" />
                      RESUME ENGINE
                    </button>
                  </div>

                  {/* Staking AIR */}
                  <div className="glass-card p-6 border-emerald-500/20 bg-emerald-500/5 relative overflow-hidden group flex flex-col h-full">
                    <div data-air="" className="flex-1">
                      <div className="absolute -right-8 -top-8 opacity-5 group-hover:opacity-10 transition-opacity rotate-12">
                        <Coins size={120} />
                      </div>
                      <div className="flex items-center justify-between mb-6">
                        <div className="flex items-center gap-2 text-emerald-400">
                          <ShieldCheck size={16} />
                          <span className="text-xs font-bold uppercase tracking-widest">Passive AIR</span>
                        </div>
                        <div className="text-[10px] font-bold text-emerald-500/80 uppercase tracking-widest text-right">
                          Total Collected<br/>
                          <span className="text-emerald-400">{(activeWallet?.totalCollectedAir || 0).toFixed(6)} AIR</span>
                        </div>
                      </div>
                      <div className="space-y-6">
                        <div className="flex justify-between items-end">
                          <div data-air="" className="space-y-1">
                            <span className="text-[10px] text-slate-500 font-bold uppercase tracking-tighter">Wallet AIR Balance</span>
                            <div className="flex items-center gap-2">
                              <div className="text-2xl font-black text-white">{activeWallet?.airBalance ? Number(activeWallet.airBalance).toFixed(4) : '0.0000'}</div>
                              <button 
                                onClick={() => setCurrentPage('purchase-air')}
                                className="px-2 py-1 rounded bg-blue-500/20 text-blue-400 text-[10px] font-bold hover:bg-blue-500/30 transition-colors"
                              >
                                PURCHASE
                              </button>
                            </div>
                          </div>
                          <div className="text-[10px] font-bold text-emerald-400 bg-emerald-400/10 px-2 py-1 rounded-lg shrink-0">50% APY / POOL</div>
                        </div>
                        <div className="flex justify-between items-end">
                          <div className="space-y-1">
                            <span className="text-[10px] text-slate-500 font-bold uppercase tracking-tighter">Pending Passive Rewards</span>
                            <div className="text-2xl font-black text-emerald-400">{((activeWallet?.accumulatedStakingAir || 0) + (activeWallet?.accumulatedNodeAir || 0)).toFixed(6)} AIR</div>
                          </div>
                          <div className="text-[10px] font-bold text-slate-400 bg-white/5 px-2 py-1 rounded-lg shrink-0">10% FEE</div>
                        </div>
                      </div>
                    </div>
                    <button 
                      onClick={() => processStakingAndNodeRewards(activeWalletIndex)}
                      disabled={!activeWallet || ((activeWallet.accumulatedStakingAir || 0) + (activeWallet.accumulatedNodeAir || 0)) < 0.00001}
                      className="w-full py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-bold hover:bg-emerald-500/20 transition-all flex items-center justify-center gap-2 mt-6 uppercase tracking-widest disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <ArrowDown size={14} fill="currentColor" />
                      COLLECT REWARDS
                    </button>
                  </div>

                  {/* Live Activity Feed */}
                  <div className="glass-card p-6 flex flex-col h-full">
                    <div className="flex-1">
                      <div className="flex items-center justify-between mb-6">
                        <div className="flex items-center gap-2">
                          <Activity size={16} className="text-blue-400" />
                          <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Live Activity</span>
                        </div>
                        <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      </div>
                      <div className="space-y-4 pr-2">
                        {activityLogs.slice(0, 2).map((log, logIdx) => (
                          <div key={`${log.id}-${logIdx}`} className="flex gap-4 group">
                            <div className={cn(
                              "w-1 h-10 rounded-full transition-all group-hover:h-12",
                              log.type === 'purchase' ? 'bg-blue-500' : 
                              log.type === 'collect' ? 'bg-emerald-500' : 'bg-purple-500'
                            )} />
                            <div className="flex-1 min-w-0">
                              <div className="flex justify-between items-start mb-1">
                                <span className="text-[11px] font-bold text-white truncate group-hover:text-blue-400 transition-colors">{log.message}</span>
                                <span className="text-[11px] font-black text-blue-400 ml-2 whitespace-nowrap">{log.amount}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-[8px] text-slate-500 font-bold uppercase tracking-widest">
                                  {new Date(log.timestamp).toLocaleTimeString()}
                                </span>
                                <span className="w-1 h-1 rounded-full bg-slate-700" />
                                <span className="text-[8px] text-slate-600 font-bold uppercase">Mainnet</span>
                              </div>
                            </div>
                          </div>
                        ))}
                        {activityLogs.length === 0 && (
                          <div className="h-full flex flex-col items-center justify-center text-center opacity-50 py-4">
                            <History size={32} className="text-slate-600 mb-2" />
                            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">No Activity Yet</p>
                          </div>
                        )}
                      </div>
                    </div>
                    <button 
                      onClick={() => setCurrentPage('activity')}
                      className="w-full py-3 rounded-xl bg-white/5 border border-white/10 text-slate-400 text-xs font-bold hover:text-white hover:bg-white/10 transition-all flex items-center justify-center gap-2 mt-6 uppercase tracking-widest"
                    >
                      <History size={14} />
                      VIEW FULL LEDGER
                    </button>
                  </div>
                </div>
              </div>

              {/* Dashboard Miner Fleet */}
              {/* Removed from here as it was moved to the main area */}
            </motion.div>
          )}

          {currentPage === 'estimates' && (
            <motion.div
              key="estimates"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                  <h2 className="text-3xl font-black text-white tracking-tight">Speed Test Estimates</h2>
                  <p className="text-slate-500 mt-1">Projected earnings based on your current active fleet's hash power.</p>
                </div>
                <div className="flex items-center gap-2 bg-black/40 p-1 rounded-lg border border-white/10 shrink-0">
                  <button data-air=""
                    onClick={() => setPurchaseToken('AIR')}
                    className={cn(
                      "px-3 py-1.5 rounded-md text-[10px] font-bold transition-all",
                      purchaseToken === 'AIR' ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                    )}
                  >
                    AIR
                  </button>
                  <button
                    onClick={() => setPurchaseToken('RLUSD')}
                    className={cn(
                      "px-3 py-1.5 rounded-md text-[10px] font-bold transition-all",
                      purchaseToken === 'RLUSD' ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                    )}
                  >
                    RLUSD
                  </button>
                </div>
              </div>
              
              <div className="glass-card p-4 sm:p-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 mb-8">
                  <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
                    <div className="text-[10px] font-bold text-slate-500 uppercase mb-1">Current Speed</div>
                    <div className="text-xl font-black text-white">{totalFleetSpeed.toFixed(1)} <span className="text-xs text-slate-500">Mbps</span></div>
                  </div>
                  <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
                    <div className="text-[10px] font-bold text-slate-500 uppercase mb-1">Hash Power</div>
                    <div className="text-xl font-black text-white">{fleetHashPower.toFixed(1)} <span className="text-xs text-slate-500">H/s</span></div>
                  </div>
                  <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
                    <div className="text-[10px] font-bold text-slate-500 uppercase mb-1">Active Fleet</div>
                    <div className="text-xl font-black text-white">{activeMiners.length} <span className="text-xs text-slate-500">Units</span></div>
                    <div className="flex gap-2 mt-1">
                      <span className="text-[10px] font-bold text-blue-400">{activeMiners.filter(m => m.minerType === 'oracle').length} Oracle</span>
                      <span className="text-[10px] font-bold text-emerald-400">{activeMiners.filter(m => m.minerType !== 'oracle').length} Platform</span>
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 relative overflow-hidden group">
                    <div className="absolute top-0 right-0 p-2 opacity-5 group-hover:opacity-10 transition-opacity">
                      <Coins size={40} className="text-amber-500" />
                    </div>
                    <div className="text-[10px] font-bold text-amber-500 uppercase tracking-widest mb-1">Miner Fees Estimate</div>
                    
                    <div className="flex flex-col gap-1 relative z-10">
                      {isFeeEliminatedForWallet(activeWallet?.address) && (
                        <div className="flex items-center gap-1 mb-2 bg-emerald-500/10 text-emerald-400 px-2 py-1 rounded max-w-fit border border-emerald-500/20">
                          <CheckCircle size={10} />
                          <span className="text-[10px] font-black uppercase tracking-widest">FEES ELIMINATED (Savings: {(miners.filter(m => m.walletAddress === activeWallet?.address).reduce((acc, m) => acc + ((m.minerType === 'oracle' ? 0.10 : MINER_SERVICE_FEE_XRP) * 30), 0)).toFixed(2)} XRP/mo)</span>
                        </div>
                      )}
                      
                      <div className="flex items-baseline gap-1">
                        <span className="text-xl font-black text-amber-400 tabular-nums">
                          {isFeeEliminatedForWallet(activeWallet?.address) ? (
                            <span className="text-slate-500 line-through mr-1 text-sm">{(miners.filter(m => m.walletAddress === activeWallet?.address).reduce((acc, m) => acc + (m.minerType === 'oracle' ? 0.10 : MINER_SERVICE_FEE_XRP), 0)).toFixed(2)}</span>
                          ) : ""}
                          <span className={isFeeEliminatedForWallet(activeWallet?.address) ? "text-emerald-400" : ""}>{(isFeeEliminatedForWallet(activeWallet?.address) ? 0 : miners.filter(m => m.walletAddress === activeWallet?.address).reduce((acc, m) => acc + (m.minerType === 'oracle' ? 0.10 : MINER_SERVICE_FEE_XRP), 0)).toFixed(2)}</span>
                        </span>
                        <span className="text-xs font-bold text-slate-500">XRP / Day</span>
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-lg font-black text-amber-400/80 tabular-nums">
                          {isFeeEliminatedForWallet(activeWallet?.address) ? (
                            <span className="text-slate-500 line-through mr-1 text-base">{(miners.filter(m => m.walletAddress === activeWallet?.address).reduce((acc, m) => acc + ((m.minerType === 'oracle' ? 0.10 : MINER_SERVICE_FEE_XRP) * 30), 0)).toFixed(2)}</span>
                          ) : ""}
                          <span className={isFeeEliminatedForWallet(activeWallet?.address) ? "text-emerald-400" : ""}>{(isFeeEliminatedForWallet(activeWallet?.address) ? 0 : miners.filter(m => m.walletAddress === activeWallet?.address).reduce((acc, m) => acc + ((m.minerType === 'oracle' ? 0.10 : MINER_SERVICE_FEE_XRP) * 30), 0)).toFixed(2)}</span>
                        </span>
                        <span className="text-[10px] font-bold text-slate-500">XRP / Month</span>
                      </div>

                    </div>
                    <p className="text-[8px] text-slate-500 mt-2 font-medium">Auto-deducted daily if Auto-Pay is ON. Fees are eliminated if you own at least 1 Paid Miner.</p>
                  </div>
                </div>

                <div className="mb-8 p-4 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex flex-col md:flex-row gap-4 justify-between items-center">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400">
                      <Zap size={16} />
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-blue-400 uppercase tracking-widest">Hashrate Ratio</div>
                      <div className="text-sm font-black text-white">1 Mbps = 1 Hash Power</div>
                    </div>
                  </div>
                  <div className="w-px h-8 bg-blue-500/20 hidden md:block" />
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-400">
                      <Coins size={16} />
                    </div>
                    <div data-air="">
                      <div className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest">AIR Yield Ratio</div>
                      <div className="text-sm font-black text-white">1 Mbps = 100 AIR / Day</div>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  {(() => {
                    const activeMiners = miners.filter(m => m.status === 'active');
                    const allActiveMinersCount = miners.filter(m => m.status === 'active').length;
                    const currentNetworkBonus = allActiveMinersCount > 0 ? miningStats.currentSpeed / allActiveMinersCount : 0;
                    const xrpPerSec = activeMiners.reduce((acc, m) => {
                      const mSpeed = (m.minerType === 'oracle' ? 100 : (10 + m.boostLevel + (m.turboUntil && m.turboUntil > Date.now() ? (m.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (m.nitroUntil && m.nitroUntil > Date.now() ? (m.nitroBonusMbps || 0) : 0) + (airBoost.active ? airBoost.bonusMbps : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0) + walletBoost)) + currentNetworkBonus;
                      const hashPower = mSpeed * HASH_PER_MBPS;
                      const effectiveMultiplier = m.minerType === 'oracle' ? 1.0 : m.multiplier;
                      return acc + (hashPower * EARNING_RATE_PER_SEC * effectiveMultiplier);
                    }, 0);

                    const rlusdPrice = ammInfoRlusd ? (Number(ammInfoRlusd.amount2.value) / (Number(ammInfoRlusd.amount) / 1000000)) : 1.0;
                    const rlusdPerSec = xrpPerSec * rlusdPrice;

                    // Wallet specific projections
                    const walletActiveMiners = activeMiners.filter(m => m.walletAddress === activeWallet?.address);
                    const walletXrpPerSec = walletActiveMiners.reduce((acc, m) => {
                      const mSpeed = (m.minerType === 'oracle' ? 100 : (10 + m.boostLevel + (m.turboUntil && m.turboUntil > Date.now() ? (m.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (m.nitroUntil && m.nitroUntil > Date.now() ? (m.nitroBonusMbps || 0) : 0) + (airBoost.active ? airBoost.bonusMbps : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0) + walletBoost)) + currentNetworkBonus;
                      const hashPower = mSpeed * HASH_PER_MBPS;
                      const effectiveMultiplier = m.minerType === 'oracle' ? 1.0 : m.multiplier;
                      return acc + (hashPower * EARNING_RATE_PER_SEC * effectiveMultiplier);
                    }, 0);
                    const walletAirPerSec = walletActiveMiners.reduce((acc, m) => {
                      const mSpeed = (m.minerType === 'oracle' ? 100 : (10 + m.boostLevel + (m.turboUntil && m.turboUntil > Date.now() ? (m.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (m.nitroUntil && m.nitroUntil > Date.now() ? (m.nitroBonusMbps || 0) : 0) + (airBoost.active ? airBoost.bonusMbps : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0) + walletBoost)) + currentNetworkBonus;
                      return acc + (mSpeed * (100 / 86400));
                    }, 0);
                    const walletRlusdPerSec = walletXrpPerSec * rlusdPrice;

                    const airPerSec = activeMiners.reduce((acc, m) => {
                      const mSpeed = (m.minerType === 'oracle' ? 100 : (10 + m.boostLevel + (m.turboUntil && m.turboUntil > Date.now() ? (m.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS) : 0) + (m.nitroUntil && m.nitroUntil > Date.now() ? (m.nitroBonusMbps || 0) : 0) + (airBoost.active ? airBoost.bonusMbps : 0) + (nitroBoost.active ? nitroBoost.bonusMbps : 0) + walletBoost)) + currentNetworkBonus;
                      return acc + (mSpeed * (100 / 86400));
                    }, 0);

                    const estimates = [
                      { 
                        label: 'Per Second', 
                        value: xrpPerSec, airValue: airPerSec, rlusdValue: rlusdPerSec,
                        walletXrp: walletXrpPerSec, walletAir: walletAirPerSec, walletRlusd: walletRlusdPerSec
                      },
                      { 
                        label: 'Per Minute', 
                        value: xrpPerSec * 60, airValue: airPerSec * 60, rlusdValue: rlusdPerSec * 60,
                        walletXrp: walletXrpPerSec * 60, walletAir: walletAirPerSec * 60, walletRlusd: walletRlusdPerSec * 60
                      },
                      { 
                        label: 'Per Hour', 
                        value: xrpPerSec * 3600, airValue: airPerSec * 3600, rlusdValue: rlusdPerSec * 3600,
                        walletXrp: walletXrpPerSec * 3600, walletAir: walletAirPerSec * 3600, walletRlusd: walletRlusdPerSec * 3600
                      },
                      { 
                        label: 'Per Day', 
                        value: xrpPerSec * 86400, airValue: airPerSec * 86400, rlusdValue: rlusdPerSec * 86400,
                        walletXrp: walletXrpPerSec * 86400, walletAir: walletAirPerSec * 86400, walletRlusd: walletRlusdPerSec * 86400
                      },
                      { 
                        label: 'Per Week', 
                        value: xrpPerSec * 604800, airValue: airPerSec * 604800, rlusdValue: rlusdPerSec * 604800,
                        walletXrp: walletXrpPerSec * 604800, walletAir: walletAirPerSec * 604800, walletRlusd: walletRlusdPerSec * 604800
                      },
                      { 
                        label: 'Per Month', 
                        value: xrpPerSec * 2592000, airValue: airPerSec * 2592000, rlusdValue: rlusdPerSec * 2592000,
                        walletXrp: walletXrpPerSec * 2592000, walletAir: walletAirPerSec * 2592000, walletRlusd: walletRlusdPerSec * 2592000
                      },
                      { 
                        label: 'Per Year', 
                        value: xrpPerSec * 31536000, airValue: airPerSec * 31536000, rlusdValue: rlusdPerSec * 31536000,
                        walletXrp: walletXrpPerSec * 31536000, walletAir: walletAirPerSec * 31536000, walletRlusd: walletRlusdPerSec * 31536000
                      },
                    ];

                    return (
                      <>
                        {estimates.map((est, i) => (
                          <div key={est.label} className={cn(
                            "flex flex-col sm:flex-row justify-between sm:items-center p-3 sm:p-4 rounded-xl transition-all gap-2 sm:gap-0",
                            i === 3 ? "bg-blue-500/10 border border-blue-500/20" : "bg-white/5 border border-white/5"
                          )}>
                            <span className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest mb-2 sm:mb-0 w-24 flex-shrink-0">{est.label}</span>
                            <div className="grid grid-cols-3 gap-2 sm:gap-6 w-full sm:w-auto flex-1 justify-end">
                              <div className={cn(
                                "text-right flex flex-col items-end w-full transition-all duration-300",
                                purchaseToken === 'AIR' ? "opacity-30 grayscale" : "opacity-100"
                              )}>
                                <div className="text-[10px] sm:text-sm font-black text-white font-mono w-full text-right">{est.walletXrp.toFixed(6)}</div>
                                <div className="text-[8px] font-bold text-slate-500 uppercase tracking-tighter mt-0.5">XRP (Wallet)</div>
                                {est.value > est.walletXrp && <div className="text-[7px] text-slate-600">Fleet: {est.value.toFixed(4)}</div>}
                              </div>
                              <div data-air="" className={cn(
                                "text-right flex flex-col items-end border-l border-white/10 pl-2 sm:pl-6 w-full transition-all duration-300",
                                purchaseToken === 'AIR' ? "opacity-100 ring-1 ring-emerald-500/20 bg-emerald-500/5 rounded-lg -m-1 p-1" : "opacity-30 grayscale"
                              )}>
                                <div className="text-[10px] sm:text-sm font-black text-emerald-400 font-mono w-full text-right">
                                  {est.walletAir < 1 ? est.walletAir.toFixed(6) : est.walletAir.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                                </div>
                                <div className="text-[8px] font-bold text-slate-500 uppercase tracking-tighter mt-0.5">AIR (Wallet)</div>
                                {est.airValue > est.walletAir && <div className="text-[7px] text-slate-600">Fleet: {est.airValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>}
                              </div>
                              <div className={cn(
                                "text-right flex flex-col items-end border-l border-white/10 pl-2 sm:pl-6 w-full transition-all duration-300",
                                purchaseToken === 'RLUSD' ? "opacity-100 ring-1 ring-blue-500/20 bg-blue-500/5 rounded-lg -m-1 p-1" : "opacity-30 grayscale"
                              )}>
                                <div className="text-[10px] sm:text-sm font-black text-blue-400 font-mono w-full text-right">
                                  {est.walletRlusd < 1 ? est.walletRlusd.toFixed(6) : est.walletRlusd.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                                </div>
                                <div className="text-[8px] font-bold text-slate-500 uppercase tracking-tighter mt-0.5">RLUSD (Wallet)</div>
                                {est.rlusdValue > est.walletRlusd && <div className="text-[7px] text-slate-600">Fleet: {est.rlusdValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>}
                              </div>
                            </div>
                          </div>
                        ))}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
                          <button
                            onClick={() => handleTweet(
                              estimates, 
                              totalFleetSpeed, 
                              activeMiners.length, 
                              activeMiners.reduce((acc, m) => acc + m.boostLevel, 0),
                              'XRP'
                            )}
                            className="w-full py-3 rounded-xl bg-sky-500/10 text-sky-400 font-bold text-[10px] hover:bg-sky-500/20 transition-all border border-sky-500/20 flex items-center justify-center gap-2"
                          >
                            <Twitter size={14} />
                            SHARE XRP ON X
                          </button>
                          <button data-air=""
                            onClick={() => handleTweet(
                              estimates, 
                              totalFleetSpeed, 
                              activeMiners.length, 
                              activeMiners.reduce((acc, m) => acc + m.boostLevel, 0),
                              'AIR'
                            )}
                            className="w-full py-3 rounded-xl bg-emerald-500/10 text-emerald-400 font-bold text-[10px] hover:bg-emerald-500/20 transition-all border border-emerald-500/20 flex items-center justify-center gap-2"
                          >
                            <Twitter size={14} />
                            SHARE AIR ON X
                          </button>
                          <button
                            onClick={() => handleTweet(
                              estimates, 
                              totalFleetSpeed, 
                              activeMiners.length, 
                              activeMiners.reduce((acc, m) => acc + m.boostLevel, 0),
                              'RLUSD'
                            )}
                            className="w-full py-3 rounded-xl bg-blue-500/10 text-blue-400 font-bold text-[10px] hover:bg-blue-500/20 transition-all border border-blue-500/20 flex items-center justify-center gap-2"
                          >
                            <Twitter size={14} />
                            SHARE RLUSD ON X
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>
            </motion.div>
          )}

          {currentPage === 'miners' && (
            <motion.div
              key="miners"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6">
                <div className="w-full lg:w-auto">
                  <h2 className="text-3xl font-black text-white tracking-tight">Mining Fleet</h2>
                  <p className="text-slate-500 mt-1">Manage and collect from your individual mining units.</p>
                  
                  {/* Mobile Global Controls */}
                  <div className="lg:hidden w-full space-y-2 mt-6 mb-2">
                    <div className="flex items-center gap-2 px-2 mb-2">
                      <Activity size={12} className="text-blue-400" />
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Global Controls</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button 
                        onClick={startAllMiners}
                        className="flex items-center justify-center gap-2 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[10px] font-bold hover:bg-emerald-500/20 transition-all"
                      >
                        <Play size={10} fill="currentColor" /> START ALL
                      </button>
                      <button 
                        onClick={pauseAllMiners}
                        className="flex items-center justify-center gap-2 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 text-[10px] font-bold hover:bg-amber-500/20 transition-all"
                      >
                        <Pause size={10} fill="currentColor" /> PAUSE ALL
                      </button>
                      <button 
                        onClick={stopAllMiners}
                        className="flex items-center justify-center gap-2 py-2 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-[10px] font-bold hover:bg-rose-500/20 transition-all col-span-2"
                      >
                        <Square size={10} fill="currentColor" /> STOP ALL MINING
                      </button>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap lg:flex-nowrap items-center gap-3 w-full lg:w-auto overflow-x-auto pb-2 lg:pb-0 scrollbar-hide">
                  <div className="flex bg-white/5 p-1 rounded-xl border border-white/10 shrink-0">
                    <button
                      onClick={() => { setMinerTab('all'); setDashboardMinerPage(1); setMinerPage(1); }}
                      className={cn(
                        "px-4 py-2 rounded-lg text-xs font-bold transition-all",
                        minerTab === 'all' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white"
                      )}
                    >
                      All Miners
                    </button>
                    <button
                      onClick={() => { setMinerTab('platform'); setDashboardMinerPage(1); setMinerPage(1); }}
                      className={cn(
                        "px-4 py-2 rounded-lg text-xs font-bold transition-all",
                        minerTab === 'platform' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white"
                      )}
                    >
                      Platform Miners
                    </button>
                    <button
                      onClick={() => { setMinerTab('oracle'); setDashboardMinerPage(1); setMinerPage(1); }}
                      className={cn(
                        "px-4 py-2 rounded-lg text-xs font-bold transition-all shrink-0",
                        minerTab === 'oracle' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white"
                      )}
                    >
                      Oracle Miners
                    </button>
                    <button
                      data-air="" onClick={() => { setMinerTab('air-node'); setDashboardMinerPage(1); setMinerPage(1); }}
                      className={cn(
                        "px-4 py-2 rounded-lg text-xs font-bold transition-all shrink-0",
                        minerTab === 'air-node' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white"
                      )}
                    >
                      Air Nodes
                    </button>
                    <button
                      onClick={() => { setMinerTab('master-node'); setDashboardMinerPage(1); setMinerPage(1); }}
                      className={cn(
                        "px-4 py-2 rounded-lg text-xs font-bold transition-all shrink-0",
                        minerTab === 'master-node' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white"
                      )}
                    >
                      Master Nodes
                    </button>
                  </div>
                  {minerTab === 'oracle' && (
                    <div className="flex gap-2 shrink-0">
                      <button 
                        onClick={handleConvertMiners}
                        className="px-4 py-2 bg-blue-500/10 text-blue-400 rounded-xl text-xs font-bold hover:bg-blue-500/20 transition-colors border border-blue-500/20"
                      >
                        CONVERT MINERS
                      </button>
                      <button 
                        onClick={() => setShowAcceptOfferModal(true)}
                        className="px-4 py-2 bg-purple-500/10 text-purple-400 rounded-xl text-xs font-bold hover:bg-purple-500/20 transition-colors border border-purple-500/20"
                      >
                        ACCEPT TRANSFER
                      </button>
                    </div>
                  )}
                  <div className="relative flex-1 lg:flex-none min-w-[150px]">
                    <input 
                      type="text"
                      placeholder="Search miners..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full lg:w-64 pl-10 pr-4 py-3 rounded-xl bg-white/5 border border-white/10 text-sm text-white focus:outline-none focus:border-blue-500/50 transition-all"
                    />
                    <Activity size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                  </div>
                  
                  <button
                    onClick={() => setSortByFavorites(!sortByFavorites)}
                    className={cn(
                      "p-3 rounded-xl border transition-all shrink-0 flex items-center justify-center",
                      sortByFavorites 
                        ? "bg-amber-500/20 border-amber-500/50 text-amber-400" 
                        : "bg-white/5 border-white/10 text-slate-400 hover:text-white"
                    )}
                    title="Sort by Favorites"
                  >
                    <Star size={18} className={sortByFavorites ? "fill-amber-400" : ""} />
                  </button>

                  <div className="flex items-center gap-2 bg-white/5 p-1 rounded-xl border border-white/10 shrink-0">
                    <button 
                      onClick={() => setViewMode('grid-2')}
                      className={cn("p-2 rounded-lg transition-all text-xs font-bold", viewMode === 'grid-2' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white")}
                      title="2x2 Grid"
                    >
                      2x2
                    </button>
                    <button 
                      onClick={() => setViewMode('grid-3')}
                      className={cn("p-2 rounded-lg transition-all text-xs font-bold", viewMode === 'grid-3' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white")}
                      title="3x3 Grid"
                    >
                      3x3
                    </button>
                    <button 
                      onClick={() => setViewMode('grid-4')}
                      className={cn("p-2 rounded-lg transition-all text-xs font-bold", viewMode === 'grid-4' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white")}
                      title="4x4 Grid"
                    >
                      4x4
                    </button>
                    <button 
                      onClick={() => setViewMode('list')}
                      className={cn("p-2 rounded-lg transition-all", viewMode === 'list' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white")}
                      title="List View"
                    >
                      <ListIcon size={18} />
                    </button>
                    <button 
                      onClick={() => setViewMode('compact-list')}
                      className={cn("p-2 rounded-lg transition-all", viewMode === 'compact-list' ? "bg-blue-600 text-white shadow-lg shadow-blue-600/20" : "text-slate-500 hover:text-white")}
                      title="Compact List View"
                    >
                      <Table size={18} />
                    </button>
                  </div>

                  {(viewMode === 'list' || viewMode === 'compact-list') && (
                    <button
                      onClick={() => setSortByFavorites(!sortByFavorites)}
                      className={cn("px-4 py-2 rounded-xl border text-xs font-bold transition-all", sortByFavorites ? "bg-blue-500/10 border-blue-500/30 text-blue-400" : "bg-white/5 border-white/10 text-slate-500 hover:text-white")}
                    >
                      Favs First
                    </button>
                  )}

                  <div className="flex items-center gap-2">
                    {autoCollectConfig.enabled && autoCollectConfig.nextCollectTime && (
                      <div className="px-3 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 font-mono text-[10px] flex items-center gap-2">
                        <Timer size={14} />
                        {Math.max(0, Math.floor((autoCollectConfig.nextCollectTime - Date.now()) / 1000 / 60))}m {Math.max(0, Math.floor(((autoCollectConfig.nextCollectTime - Date.now()) / 1000) % 60))}s
                      </div>
                    )}
                    <button 
                      onClick={() => setShowAutoCollectModal(true)}
                      className={cn(
                        "p-3 rounded-xl border transition-all",
                        autoCollectConfig.enabled 
                          ? "bg-blue-500/20 border-blue-500/40 text-blue-400" 
                          : "bg-white/5 border-white/10 text-slate-500 hover:text-white"
                      )}
                      title="Auto Collect Settings"
                    >
                      <Timer size={18} />
                    </button>
                    <button 
                      onClick={() => openCollectAllModal('all')}
                      className="px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20 transition-all font-black text-xs flex items-center gap-2"
                      title="Collect All Miners"
                    >
                      <Coins size={18} />
                      COLLECT ALL
                    </button>
                    <label className="p-3 rounded-xl bg-white/5 border border-white/10 text-slate-500 hover:text-white cursor-pointer transition-all" title="Import Miner Data">
                      <ArrowUpRight size={18} />
                      <input type="file" className="hidden" accept=".json" onChange={importData} />
                    </label>
                    <button 
                      onClick={exportData}
                      className="p-3 rounded-xl bg-white/5 border border-white/10 text-slate-500 hover:text-white transition-all"
                      title="Export JSON Data"
                    >
                      <ArrowDown size={18} />
                    </button>
                  </div>

                  <button 
                    onClick={() => {
                      if (minerTab === 'air-node') {
                        setCurrentPage('air-nodes');
                      } else {
                        setPurchaseQuantity(1);
                        setPurchaseMinerName('');
                        setShowPurchaseConfirm(true);
                      }
                    }}
                    className="flex-1 lg:flex-none px-6 py-3 blue-gradient text-white rounded-xl font-black glow-blue flex items-center justify-center gap-2"
                  >
                    <Plus size={18} />
                    {minerTab === 'oracle' ? 'BUY ORACLE MINER (100 XRP)' : minerTab === 'air-node' ? 'BUY AIR NODE' : (activeWalletIndex !== null && !hasClaimedFreeMiner ? 'CLAIM FREE MINER' : `BUY MINER (${MINER_PRICE_XRP} XRP)`)}
                  </button>
                </div>
              </div>

              {(minerTab === 'master-node' ? masterNodes.length : filteredMiners.length) === 0 ? (
                <div className="glass-card p-20 text-center flex flex-col items-center">
                  <div className="w-20 h-20 rounded-3xl bg-white/5 flex items-center justify-center text-slate-600 mb-6">
                    {minerTab === 'master-node' ? <Globe size={40} className="text-blue-400" /> : <HardDrive size={40} />}
                  </div>
                  <h3 className="text-xl font-bold text-white mb-2">No {minerTab === 'oracle' ? 'Oracle ' : minerTab === 'air-node' ? 'Air ' : minerTab === 'master-node' ? 'Master ' : ''}Miners Found</h3>
                  <p className="text-slate-500 mb-8 max-w-xs">
                    {minerTab === 'master-node'
                      ? "Establish a Master Node to provision liquidity to the network and earn premium owner rewards."
                      : minerTab === 'oracle' 
                        ? "Purchase an Oracle Miner NFT to permanently boost your hash rate by 100 Mbps."
                        : minerTab === 'air-node'
                          ? "Purchase an Air Node NFT to permanently boost your hash rate by 10 Mbps and earn AIR."
                          : (activeWalletIndex !== null && !hasClaimedFreeMiner 
                            ? "Your fleet is empty. Claim your first miner for free to start mining XRP on the XRPL." 
                            : "Your fleet is empty. Purchase a miner to start mining XRP on the XRPL.")}
                  </p>
                  <button 
                    onClick={() => {
                      if (minerTab === 'air-node' || minerTab === 'master-node') {
                        setCurrentPage('air-nodes');
                      } else {
                        setPurchaseQuantity(1);
                        setPurchaseMinerName('');
                        setShowPurchaseConfirm(true);
                      }
                    }}
                    className="px-8 py-4 blue-gradient text-white rounded-2xl font-black glow-blue"
                  >
                    {minerTab === 'master-node' ? 'ESTABLISH MASTER NODE' : minerTab === 'oracle' ? 'BUY ORACLE MINER (100 XRP)' : minerTab === 'air-node' ? 'BUY AIR NODE' : (activeWalletIndex !== null && !hasClaimedFreeMiner ? 'CLAIM FREE MINER' : `BUY MINER (${MINER_PRICE_XRP} XRP)`)}
                  </button>
                </div>
              ) : (
                <div className={cn(
                  "gap-6",
                  viewMode === 'grid-2' ? "grid grid-cols-1 md:grid-cols-2 gap-6" :
                  viewMode === 'grid-3' ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" :
                  viewMode === 'grid-4' ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6" :
                  "flex flex-col gap-6"
                )}>
                  {minerTab === 'master-node' ? (
                     masterNodes.map((node) => renderMasterNodeCard(node))
                  ) : (
                    paginatedMiners.map((miner) => renderMinerCard(miner))
                  )}
                </div>
              )}

              {totalMinerPages > 1 && (
                <div className="flex items-center justify-center gap-2 mt-8">
                  <button
                    onClick={() => setMinerPage(p => Math.max(1, p - 1))}
                    disabled={minerPage === 1}
                    className="p-2 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white disabled:opacity-30 transition-all"
                  >
                    <ChevronRight size={18} className="rotate-180" />
                  </button>
                  <div className="flex items-center gap-1">
                    {Array.from({ length: totalMinerPages }).map((_, i) => (
                      <button
                        key={i}
                        onClick={() => setMinerPage(i + 1)}
                        className={cn(
                          "w-8 h-8 rounded-lg text-xs font-bold transition-all",
                          minerPage === i + 1 ? "bg-blue-600 text-white" : "bg-white/5 text-slate-400 hover:bg-white/10"
                        )}
                      >
                        {i + 1}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => setMinerPage(p => Math.min(totalMinerPages, p + 1))}
                    disabled={minerPage === totalMinerPages}
                    className="p-2 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white disabled:opacity-30 transition-all"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              )}
            </motion.div>
          )}



          {currentPage === 'swap' && (
            <motion.div
              key="swap"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-6 max-w-5xl mx-auto"
            >
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 mb-4">
                <div>
                  <h2 className="text-3xl font-black text-white tracking-tight flex items-center gap-3">
                    <ArrowLeftRight className="text-blue-500" />
                    AMM Swap & Liquidity
                  </h2>
                  <p className="text-slate-500 mt-1">Trade XRP and {ammPair} instantly or provide liquidity to earn fees.</p>
                </div>
                <div className="flex items-center gap-4 w-full sm:w-auto">
                  <div className="flex bg-black/40 p-1 rounded-lg border border-white/10 w-full sm:w-auto">
                    <button data-air=""
                      onClick={() => {
                        setAmmPair('AIR');
                        setSwapDirection('XRP_TO_AIR');
                      }}
                      className={cn(
                        "flex-1 sm:flex-none px-4 py-1.5 rounded-md text-xs font-bold transition-all",
                        ammPair === 'AIR' ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                      )}
                    >
                      XRP / AIR
                    </button>
                    <button
                      onClick={() => {
                        setAmmPair('RLUSD');
                        setSwapDirection('XRP_TO_RLUSD');
                      }}
                      className={cn(
                        "flex-1 sm:flex-none px-4 py-1.5 rounded-md text-xs font-bold transition-all",
                        ammPair === 'RLUSD' ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                      )}
                    >
                      XRP / RLUSD
                    </button>
                  </div>
                  <button
                    onClick={fetchAmmInfo}
                    disabled={isFetchingAmm}
                    className="p-3 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 transition-colors shrink-0"
                  >
                    <RefreshCw size={20} className={isFetchingAmm ? "animate-spin" : ""} />
                  </button>
                </div>
              </div>

              {/* Banner */}
              <div className="glass-card p-6 relative overflow-hidden flex items-center justify-between">
                <div className="absolute -right-20 -top-20 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl" />
                <div className="relative z-10 max-w-2xl">
                  <div className="flex items-center gap-3 mb-2">
                    <span className="px-2 py-0.5 rounded text-[10px] font-black bg-blue-500 text-white tracking-widest">DEFI</span>
                    <h3 className="text-xl font-black text-white">Automated Market Maker</h3>
                  </div>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    Swap tokens instantly without a centralized exchange. Provide liquidity to AMM pools to earn a share of the trading fees. The XRPL's native AMM ensures fast, low-cost, and secure decentralized trading.
                  </p>
                </div>
                <div className="relative z-10 hidden sm:flex items-center justify-center w-24 h-24 rounded-full bg-blue-500/10 border border-blue-500/20 shrink-0 ml-6">
                  <ArrowLeftRight size={40} className="text-blue-400" />
                </div>
              </div>

              {/* Stats Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="glass-card p-5">
                  <div className="flex justify-between items-start mb-4">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Pooled XRP</span>
                    <div className="p-1.5 rounded bg-blue-500/10 text-blue-400"><Database size={14} /></div>
                  </div>
                  <div className="text-2xl font-black text-white">
                    {ammPair === 'AIR' ? (ammInfo ? dropsToXrp(ammInfo.amount) : '0') : (ammInfoRlusd ? dropsToXrp(ammInfoRlusd.amount) : '0')}
                  </div>
                </div>
                <div className="glass-card p-5">
                  <div className="flex justify-between items-start mb-4">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Pooled {ammPair}</span>
                    <div className="p-1.5 rounded bg-emerald-500/10 text-emerald-400"><Database size={14} /></div>
                  </div>
                  <div className="text-2xl font-black text-white">
                    {ammPair === 'AIR' ? (ammInfo ? Number(ammInfo.amount2.value).toLocaleString(undefined, {maximumFractionDigits: 2}) : '0') : (ammInfoRlusd ? Number(ammInfoRlusd.amount2.value).toLocaleString(undefined, {maximumFractionDigits: 2}) : '0')}
                  </div>
                </div>
                <div className="glass-card p-5">
                  <div className="flex justify-between items-start mb-4">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Exchange Rate</span>
                    <div className="p-1.5 rounded bg-purple-500/10 text-purple-400"><Activity size={14} /></div>
                  </div>
                  <div className="text-xl font-black text-white mb-1">1 XRP</div>
                  <div className="text-xs font-mono text-slate-400">
                    = {ammPair === 'AIR' ? (ammInfo ? (Number(ammInfo.amount2.value) / Number(dropsToXrp(ammInfo.amount))).toFixed(6) : '0') : (ammInfoRlusd ? (Number(ammInfoRlusd.amount2.value) / Number(dropsToXrp(ammInfoRlusd.amount))).toFixed(6) : '0')} {ammPair}
                  </div>
                </div>
                <div className="glass-card p-5">
                  <div className="flex justify-between items-start mb-4">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Your LP Tokens</span>
                    <div className="p-1.5 rounded bg-amber-500/10 text-amber-400"><Droplets size={14} /></div>
                  </div>
                  <div className="text-2xl font-black text-white">
                    {ammPair === 'AIR' ? (ammInfo?.lp_token?.value ? Number(ammInfo.lp_token.value).toLocaleString(undefined, {maximumFractionDigits: 2}) : '0') : (ammInfoRlusd?.lp_token?.value ? Number(ammInfoRlusd.lp_token.value).toLocaleString(undefined, {maximumFractionDigits: 2}) : '0')}
                  </div>
                </div>
              </div>

              {/* Tabs */}
              <div className="flex bg-black/40 p-1 rounded-xl border border-white/10">
                <button
                  onClick={() => setAmmTab('swap')}
                  className={cn(
                    "flex-1 py-3 rounded-lg text-sm font-bold transition-all flex items-center justify-center gap-2",
                    ammTab === 'swap' ? "bg-blue-600 text-white shadow-lg" : "text-slate-400 hover:text-white hover:bg-white/5"
                  )}
                >
                  <ArrowLeftRight size={16} /> Swap
                </button>
                <button
                  onClick={() => setAmmTab('liquidity')}
                  className={cn(
                    "flex-1 py-3 rounded-lg text-sm font-bold transition-all flex items-center justify-center gap-2",
                    ammTab === 'liquidity' ? "bg-blue-600 text-white shadow-lg" : "text-slate-400 hover:text-white hover:bg-white/5"
                  )}
                >
                  <Droplets size={16} /> Liquidity
                </button>
              </div>

              {/* Main Action Area */}
              <div className="glass-card p-6 lg:p-8 relative overflow-hidden">
                <div className="absolute -right-20 -top-20 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl" />
                
                {ammTab === 'swap' ? (
                  <div className="relative space-y-6 max-w-2xl mx-auto">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                      <h3 className="text-xl font-black text-white">Trade</h3>
                      <div className="flex items-center gap-1 sm:gap-2 bg-black/40 p-1 rounded-lg border border-white/10 flex-wrap w-full sm:w-auto">
                        <button
                          onClick={() => setSwapDirection(ammPair === 'AIR' ? 'XRP_TO_AIR' : 'XRP_TO_RLUSD')}
                          className={cn(
                            "flex-1 sm:flex-none px-2 sm:px-3 py-1.5 rounded-md text-[10px] sm:text-xs font-bold transition-all whitespace-nowrap text-center",
                            (swapDirection === 'XRP_TO_AIR' || swapDirection === 'XRP_TO_RLUSD') ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                          )}
                        >
                          Buy {ammPair}
                        </button>
                        <button
                          onClick={() => setSwapDirection(ammPair === 'AIR' ? 'AIR_TO_XRP' : 'RLUSD_TO_XRP')}
                          className={cn(
                            "flex-1 sm:flex-none px-2 sm:px-3 py-1.5 rounded-md text-[10px] sm:text-xs font-bold transition-all whitespace-nowrap text-center",
                            (swapDirection === 'AIR_TO_XRP' || swapDirection === 'RLUSD_TO_XRP') ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                          )}
                        >
                          Sell {ammPair}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="p-4 rounded-xl bg-black/40 border border-white/5 relative">
                        <div className="flex justify-between mb-2">
                          <span className="text-xs font-bold text-slate-500 uppercase">You Pay</span>
                          <span className="text-xs font-bold text-slate-400">
                            Balance: {activeWallet ? (swapDirection === 'XRP_TO_AIR' || swapDirection === 'XRP_TO_RLUSD' ? activeWallet.balance : swapDirection === 'AIR_TO_XRP' ? (activeWallet.airBalance || '0') : (activeWallet.rlusdBalance || '0')) : '0'}
                          </span>
                        </div>
                        <div className="flex items-center gap-4">
                          <input
                            type="number"
                            value={swapAmount}
                            onChange={(e) => setSwapAmount(e.target.value)}
                            placeholder="0.00"
                            className="bg-transparent text-3xl font-black text-white w-full outline-none placeholder:text-slate-700"
                          />
                          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/10 font-bold text-white shrink-0">
                            {swapDirection === 'XRP_TO_AIR' || swapDirection === 'XRP_TO_RLUSD' ? 'XRP' : swapDirection === 'AIR_TO_XRP' ? 'AIR' : 'RLUSD'}
                          </div>
                        </div>
                      </div>

                      <div className="flex justify-center -my-2 relative z-10">
                        <button 
                          onClick={() => setSwapDirection(prev => {
                            if (prev === 'XRP_TO_AIR') return 'AIR_TO_XRP';
                            if (prev === 'AIR_TO_XRP') return 'XRP_TO_AIR';
                            if (prev === 'XRP_TO_RLUSD') return 'RLUSD_TO_XRP';
                            return 'XRP_TO_RLUSD';
                          })}
                          className="p-2 rounded-full bg-white/5 border border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-all"
                        >
                          <RefreshCw size={16} />
                        </button>
                      </div>

                      <div className="p-4 rounded-xl bg-black/40 border border-white/5 relative">
                        <div className="flex justify-between mb-2">
                          <span className="text-xs font-bold text-slate-500 uppercase">You Receive (Est.)</span>
                        </div>
                        <div className="flex items-center gap-4">
                          <input
                            type="text"
                            value={swapAmount && (swapDirection.includes('AIR') ? ammInfo : ammInfoRlusd) ? (
                              swapDirection === 'XRP_TO_AIR' ? (Number(swapAmount) * 100000).toFixed(6) : 
                              swapDirection === 'AIR_TO_XRP' ? (Number(swapAmount) / 100000).toFixed(6) :
                              swapDirection === 'XRP_TO_RLUSD' ? (Number(swapAmount) * 0.99).toFixed(6) :
                              (Number(swapAmount) * 0.99).toFixed(6)
                            ) : '---'}
                            disabled
                            className="bg-transparent text-3xl font-black text-slate-500 w-full outline-none"
                          />
                          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/10 font-bold text-white shrink-0">
                            {swapDirection === 'XRP_TO_AIR' ? 'AIR' : swapDirection === 'AIR_TO_XRP' ? 'XRP' : swapDirection === 'XRP_TO_RLUSD' ? 'RLUSD' : 'XRP'}
                          </div>
                        </div>
                      </div>
                      
                      {swapAmount && Number(swapAmount) > 0 && (swapDirection.includes('AIR') ? ammInfo : ammInfoRlusd) && (
                        <div className="bg-slate-900/50 rounded-xl p-4 space-y-3 mt-4 border border-white/5">
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-500">Price Impact</span>
                            <span className="text-emerald-400 font-mono">&lt; 0.01%</span>
                          </div>
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-500">Minimum Received</span>
                            <span className="text-white font-mono">
                              {swapDirection === 'XRP_TO_AIR' 
                                ? (Number(swapAmount) * 100000 * 0.995).toFixed(6) + ' AIR'
                                : swapDirection === 'AIR_TO_XRP'
                                ? (Number(swapAmount) / 100000 * 0.995).toFixed(6) + ' XRP'
                                : swapDirection === 'XRP_TO_RLUSD'
                                ? (Number(swapAmount) * 1.0 * 0.99).toFixed(6) + ' RLUSD'
                                : (Number(swapAmount) * 1.0 * 0.99).toFixed(6) + ' XRP'}
                            </span>
                          </div>
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-500 flex items-center gap-1">
                              App Fee
                              <button 
                                onClick={() => setShowAppFeeInfoModal(true)}
                                className="text-slate-500 hover:text-white transition-colors"
                                title="App Fee Info"
                              >
                                <Info size={12} />
                              </button>
                            </span>
                            <span className="text-emerald-400 font-black animate-pulse drop-shadow-[0_0_8px_rgba(52,211,153,0.4)]">
                              0%
                            </span>
                          </div>
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-500">AMM Trading Fee</span>
                            <span className="text-white font-mono">{((swapDirection.includes('AIR') ? ammInfo : ammInfoRlusd).trading_fee / 1000).toFixed(2)}%</span>
                          </div>
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-500">Route</span>
                            <span className="text-blue-400 font-mono">XRPL AMM</span>
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      onClick={handleSwap}
                      disabled={!activeWallet || !swapAmount || !(swapDirection.includes('AIR') ? ammInfo : ammInfoRlusd)}
                      className={cn(
                        "w-full py-4 rounded-xl font-black text-sm uppercase tracking-widest transition-all",
                        !activeWallet || !swapAmount || !(swapDirection.includes('AIR') ? ammInfo : ammInfoRlusd)
                          ? "bg-slate-800 text-slate-500 cursor-not-allowed"
                          : "blue-gradient text-white glow-blue hover:scale-[1.02]"
                      )}
                    >
                      {!activeWallet ? 'Connect Wallet' : !(swapDirection.includes('AIR') ? ammInfo : ammInfoRlusd) ? 'AMM Not Found' : 'Swap Now'}
                    </button>
                  </div>
                ) : (
                  <div className="relative space-y-6 max-w-2xl mx-auto">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                      <div className="flex items-center gap-1 sm:gap-2 bg-black/40 p-1 rounded-lg border border-white/10 flex-wrap w-full sm:w-auto">
                        <button
                          onClick={() => setLiquidityAction('add')}
                          className={cn(
                            "flex-1 sm:flex-none px-4 py-2 rounded-md text-xs font-bold transition-all whitespace-nowrap text-center flex items-center justify-center gap-2",
                            liquidityAction === 'add' ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                          )}
                        >
                          <Plus size={14} /> Add Liquidity
                        </button>
                        <button
                          onClick={() => setLiquidityAction('remove')}
                          className={cn(
                            "flex-1 sm:flex-none px-4 py-2 rounded-md text-xs font-bold transition-all whitespace-nowrap text-center flex items-center justify-center gap-2",
                            liquidityAction === 'remove' ? "bg-rose-500/20 text-rose-400" : "text-slate-500 hover:text-slate-300"
                          )}
                        >
                          <Minus size={14} /> Remove Liquidity
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        {activeWallet && !hasClaimedFreeMiner && (
                           <button
                             onClick={() => {
                               setCurrentPage('dashboard');
                               setMinerTab('platform');
                               setPurchaseQuantity(1);
                               setPurchaseMinerName('');
                               setShowPurchaseConfirm(true);
                             }}
                             className="px-4 py-2 rounded-xl font-black text-[10px] flex items-center justify-center gap-2 uppercase tracking-widest transition-all bg-gradient-to-r from-blue-500 to-indigo-400 text-white shadow-lg"
                           >
                             FREE MINER
                           </button>
                        )}
                        {activeWallet && !activeWallet.airdropClaimed && (
                          <button
                            onClick={() => handleClaimAir()}
                            className="px-4 py-2 rounded-xl font-black text-[10px] flex items-center justify-center gap-2 uppercase tracking-widest transition-all bg-gradient-to-r from-teal-500 to-emerald-400 text-white shadow-lg"
                          >
                            10K AIR
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex bg-black/40 p-1 rounded-lg border border-white/10 mb-6">
                      <button
                        onClick={() => setLiquidityType('both')}
                        className={cn(
                          "flex-1 py-2 rounded-md text-xs font-bold transition-all",
                          liquidityType === 'both' ? "bg-blue-600 text-white" : "text-slate-500 hover:text-slate-300"
                        )}
                      >
                        Double Sided
                      </button>
                      <button
                        onClick={() => setLiquidityType('single_xrp')}
                        className={cn(
                          "flex-1 py-2 rounded-md text-xs font-bold transition-all",
                          liquidityType === 'single_xrp' || liquidityType === 'single_token' ? "bg-blue-600 text-white" : "text-slate-500 hover:text-slate-300"
                        )}
                      >
                        Single Sided
                      </button>
                    </div>

                    {(liquidityType === 'single_xrp' || liquidityType === 'single_token') && (
                      <div className="flex gap-2 mb-4">
                        <button
                          onClick={() => setLiquidityType('single_xrp')}
                          className={cn(
                            "flex-1 py-2 rounded-lg font-bold text-xs transition-all border",
                            liquidityType === 'single_xrp' ? "bg-blue-500/20 text-blue-400 border-blue-500/50" : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10"
                          )}
                        >
                          XRP Only
                        </button>
                        <button
                          onClick={() => setLiquidityType('single_token')}
                          className={cn(
                            "flex-1 py-2 rounded-lg font-bold text-xs transition-all border",
                            liquidityType === 'single_token' ? "bg-blue-500/20 text-blue-400 border-blue-500/50" : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10"
                          )}
                        >
                          {ammPair} Only
                        </button>
                      </div>
                    )}

                    <div className="space-y-4">
                      {liquidityAction === 'remove' && liquidityType === 'both' ? (
                        <div className="p-4 rounded-xl bg-black/40 border border-white/5 relative">
                          <div className="flex justify-between mb-2">
                            <span className="text-xs font-bold text-slate-500 uppercase">LP Tokens to Return</span>
                            <span className="text-xs font-bold text-slate-400">
                              Balance: {ammPair === 'AIR' ? (ammInfo?.lp_token?.value || '0') : (ammInfoRlusd?.lp_token?.value || '0')}
                            </span>
                          </div>
                          <div className="flex items-center gap-4">
                            <input
                              type="number"
                              value={liquidityLpTokens}
                              onChange={(e) => setLiquidityLpTokens(e.target.value)}
                              placeholder="0.00"
                              className="bg-transparent text-3xl font-black text-white w-full outline-none placeholder:text-slate-700"
                            />
                            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-purple-500/20 text-purple-400 font-bold shrink-0">
                              LPT
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                          {(liquidityType === 'both' || liquidityType === 'single_xrp') && (
                            <div className="p-4 rounded-xl bg-black/40 border border-white/5 relative">
                              <div className="flex justify-between mb-2">
                                <span className="text-xs font-bold text-slate-500 uppercase">{liquidityAction === 'add' ? 'Deposit' : 'Withdraw'} XRP</span>
                                <span className="text-xs font-bold text-slate-400">
                                  Balance: {activeWallet?.balance || '0'}
                                </span>
                              </div>
                              <div className="flex items-center gap-4">
                                <input
                                  type="number"
                                  value={liquidityAmountXrp}
                                  onChange={(e) => setLiquidityAmountXrp(e.target.value)}
                                  placeholder="0.00"
                                  className="bg-transparent text-3xl font-black text-white w-full outline-none placeholder:text-slate-700"
                                />
                                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/10 font-bold text-white shrink-0">
                                  XRP
                                </div>
                              </div>
                            </div>
                          )}

                          {(liquidityType === 'both' || liquidityType === 'single_token') && (
                            <div className="p-4 rounded-xl bg-black/40 border border-white/5 relative">
                              <div className="flex justify-between mb-2">
                                <span className="text-xs font-bold text-slate-500 uppercase">{liquidityAction === 'add' ? 'Deposit' : 'Withdraw'} {ammPair}</span>
                                <span className="text-xs font-bold text-slate-400">
                                  Balance: {activeWallet ? (ammPair === 'AIR' ? (activeWallet.airBalance || '0') : (activeWallet.rlusdBalance || '0')) : '0'}
                                </span>
                              </div>
                              <div className="flex items-center gap-4">
                                <input
                                  type="number"
                                  value={liquidityAmountToken}
                                  onChange={(e) => setLiquidityAmountToken(e.target.value)}
                                  placeholder="0.00"
                                  className="bg-transparent text-3xl font-black text-white w-full outline-none placeholder:text-slate-700"
                                />
                                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/10 font-bold text-white shrink-0">
                                  {ammPair}
                                </div>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <button
                      onClick={liquidityAction === 'add' ? handleAddLiquidity : handleRemoveLiquidity}
                      disabled={!activeWallet || !(ammPair === 'AIR' ? ammInfo : ammInfoRlusd)}
                      className={cn(
                        "w-full py-4 rounded-xl font-black text-sm uppercase tracking-widest transition-all",
                        !activeWallet || !(ammPair === 'AIR' ? ammInfo : ammInfoRlusd)
                          ? "bg-slate-800 text-slate-500 cursor-not-allowed"
                          : liquidityAction === 'add' ? "bg-blue-600 text-white hover:bg-blue-500" : "bg-rose-600 text-white hover:bg-rose-500"
                      )}
                    >
                      {!activeWallet ? 'Connect Wallet' : !(ammPair === 'AIR' ? ammInfo : ammInfoRlusd) ? 'AMM Not Found' : `${liquidityAction === 'add' ? 'Add' : 'Remove'} Liquidity`}
                    </button>
                    
                    {!(ammPair === 'AIR' ? ammInfo : ammInfoRlusd) && activeWallet && (
                      <button
                        onClick={() => handleCreateAmm(ammPair)}
                        className="w-full py-3 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 font-bold text-sm hover:bg-amber-500/20 transition-all mt-4"
                      >
                        Create AMM Pool
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* AMM Pool Info Footer */}
              <div className="glass-card p-6">
                <h3 className="text-sm font-bold text-white flex items-center gap-2 mb-4">
                  <Info size={16} className="text-blue-400" />
                  AMM Pool Info
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                  <div className="p-4 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Asset 1 Reserves</span>
                    <span className="text-sm font-mono text-white">{ammPair === 'AIR' ? (ammInfo ? dropsToXrp(ammInfo.amount) : '0') : (ammInfoRlusd ? dropsToXrp(ammInfoRlusd.amount) : '0')} XRP</span>
                  </div>
                  <div className="p-4 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Asset 2 Reserves</span>
                    <span className="text-sm font-mono text-white">{ammPair === 'AIR' ? (ammInfo ? Number(ammInfo.amount2.value).toLocaleString(undefined, {maximumFractionDigits: 2}) : '0') : (ammInfoRlusd ? Number(ammInfoRlusd.amount2.value).toLocaleString(undefined, {maximumFractionDigits: 2}) : '0')} {ammPair}</span>
                  </div>
                  <div className="p-4 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Exchange Rate</span>
                    <span className="text-sm font-mono text-white">1 XRP = {ammPair === 'AIR' ? (ammInfo ? (Number(ammInfo.amount2.value) / Number(dropsToXrp(ammInfo.amount))).toFixed(6) : '0') : (ammInfoRlusd ? (Number(ammInfoRlusd.amount2.value) / Number(dropsToXrp(ammInfoRlusd.amount))).toFixed(6) : '0')} {ammPair}</span>
                  </div>
                  <div className="p-4 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Trading Fee</span>
                    <span className="text-sm font-mono text-white">{ammPair === 'AIR' ? (ammInfo ? (ammInfo.trading_fee / 1000).toFixed(2) : '0') : (ammInfoRlusd ? (ammInfoRlusd.trading_fee / 1000).toFixed(2) : '0')}%</span>
                  </div>
                  <div className="p-4 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">AMM Pool Address</span>
                    <span className="text-xs font-mono text-slate-400 truncate block" title={ammPair === 'AIR' ? (ammInfo?.account || 'N/A') : (ammInfoRlusd?.account || 'N/A')}>
                      {ammPair === 'AIR' ? (ammInfo?.account || 'N/A') : (ammInfoRlusd?.account || 'N/A')}
                    </span>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

{currentPage === 'purchase-air' && (
            <motion.div
              key="purchase-air"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 mb-4">
                <div>
                  <h2 className="text-3xl font-black text-white tracking-tight flex items-center gap-3">
                    <Coins className="text-emerald-500" />
                    Purchase Tokens
                  </h2>
                  <p className="text-slate-500 mt-1">Acquire {purchaseToken} via Direct Purchase or AMM Pool.</p>
                </div>
                <div className="flex bg-black/40 p-1 rounded-lg border border-white/10 w-full sm:w-auto">
                   <button data-air=""
                     onClick={() => setPurchaseToken('AIR')}
                     className={cn(
                       "flex-1 sm:flex-none px-4 py-1.5 rounded-md text-xs font-bold transition-all",
                       purchaseToken === 'AIR' ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                     )}
                   >
                     AIR Token
                   </button>
                   <button
                     onClick={() => setPurchaseToken('RLUSD')}
                     className={cn(
                       "flex-1 sm:flex-none px-4 py-1.5 rounded-md text-xs font-bold transition-all",
                       purchaseToken === 'RLUSD' ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                     )}
                   >
                     RLUSD Stable
                   </button>
                 </div>
              </div>

               {/* Banner */}
               <div className="glass-card p-6 relative overflow-hidden flex items-center justify-between">
                 <div className="absolute -right-20 -top-20 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl" />
                 <div className="relative z-10 max-w-2xl">
                   <div className="flex items-center gap-3 mb-2">
                     <span className="px-2 py-0.5 rounded text-[10px] font-black bg-emerald-500 text-white tracking-widest">ECOSYSTEM</span>
                     <h3 className="text-xl font-black text-white">Direct & Liquidity Procurement</h3>
                   </div>
                   <p className="text-sm text-slate-400 leading-relaxed">
                     Acquire ecosystem tokens through multiple routes. Direct purchases from the fee wallet provide guaranteed liquidity at fixed rates, while AMM swaps use decentralized pools on the XRPL.
                   </p>
                 </div>
                 <div className="relative z-10 hidden sm:flex items-center justify-center w-24 h-24 rounded-full bg-emerald-500/10 border border-emerald-500/20 shrink-0 ml-6">
                   <TrendingUp size={40} className="text-emerald-400" />
                 </div>
               </div>

               {/* Stats Cards */}
               <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                 <div data-air="" className="glass-card p-5">
                   <div className="flex justify-between items-start mb-4">
                     <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Direct Rate</span>
                     <div className="p-1.5 rounded bg-blue-500/10 text-blue-400"><History size={14} /></div>
                   </div>
                   <div className="text-xl font-black text-white">
                     1 XRP = {purchaseToken === 'AIR' ? '100,000 AIR' : '1.00 RLUSD'}
                   </div>
                   <div className="text-[10px] text-slate-500 mt-1 uppercase font-bold tracking-tighter">Fixed Protocol Rate</div>
                   <div className="mt-4 pt-4 border-t border-white/5 flex flex-col gap-2">
                     <div className="flex justify-between items-center text-[10px] font-bold">
                       <span className="text-slate-500 uppercase">Availability</span>
                       <span className="text-blue-400 uppercase tracking-widest">Instant</span>
                     </div>
                     <div className="flex justify-between items-center text-[10px] font-bold">
                       <span className="text-slate-500 uppercase">Slippage</span>
                       <span className="text-slate-300 font-mono">0.00%</span>
                     </div>
                   </div>
                 </div>
                 <div className="glass-card p-5">
                   <div className="flex justify-between items-start mb-4">
                     <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">AMM Market Price</span>
                     <div className="p-1.5 rounded bg-purple-500/10 text-purple-400"><Activity size={14} /></div>
                   </div>
                   <div className="text-xl font-black text-white mb-1 flex items-baseline gap-2">
                     1 XRP = {purchaseToken === 'AIR' ? (ammInfo ? (Number(ammInfo.amount2.value) / Number(dropsToXrp(ammInfo.amount))).toFixed(0).toLocaleString() : '---') : (ammInfoRlusd ? (Number(ammInfoRlusd.amount2.value) / Number(dropsToXrp(ammInfoRlusd.amount))).toFixed(4) : '---')}
                     <span className="text-xs text-slate-500 font-bold">{purchaseToken}</span>
                   </div>
                   
                   <div className="mt-4 space-y-2 pt-4 border-t border-white/5">
                     <div className="flex justify-between items-center text-[10px] font-bold">
                       <span className="text-slate-500 uppercase tracking-tighter">XRP Reserve</span>
                       <span className="text-white font-mono">
                         {purchaseToken === 'AIR' ? (ammInfo ? Number(dropsToXrp(ammInfo.amount)).toLocaleString() : '0') : (ammInfoRlusd ? Number(dropsToXrp(ammInfoRlusd.amount)).toLocaleString() : '0')}
                       </span>
                     </div>
                     <div className="flex justify-between items-center text-[10px] font-bold">
                       <span className="text-slate-500 uppercase tracking-tighter">{purchaseToken} Reserve</span>
                       <span className="text-white font-mono">
                         {purchaseToken === 'AIR' ? (ammInfo ? Number(ammInfo.amount2.value).toLocaleString() : '0') : (ammInfoRlusd ? Number(ammInfoRlusd.amount2.value).toLocaleString() : '0')}
                       </span>
                     </div>
                     <div className="flex justify-between items-center text-[10px] font-bold pt-1">
                       <span className="text-slate-500 uppercase tracking-tighter">Pool Health</span>
                       <div className="flex items-center gap-1.5">
                         <span className="relative flex h-1.5 w-1.5">
                           <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                           <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                         </span>
                         <span className="text-emerald-400 uppercase tracking-widest">Optimal</span>
                       </div>
                     </div>
                   </div>
                 </div>
                 <div className="glass-card p-5">
                   <div className="flex justify-between items-start mb-4">
                     <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Route Advantage</span>
                     <div className="p-1.5 rounded bg-amber-500/10 text-amber-400"><Info size={14} /></div>
                   </div>
                   <div className="text-sm font-bold text-white leading-tight">
                     {purchaseToken === 'AIR' ? 'Direct: Fixed Supply' : 'AMM: 0% Platform Fee'}
                   </div>
                   <div className="text-[10px] text-slate-500 mt-1 uppercase font-bold tracking-tighter">Best Execution Strategy</div>
                   <div className="mt-4 pt-4 border-t border-white/5 flex flex-col gap-2">
                      <div className="flex justify-between items-center text-[10px] font-bold">
                       <span className="text-slate-500 uppercase">Provider</span>
                       <span className="text-slate-300">XRPL AMM</span>
                     </div>
                     <div className="flex justify-between items-center text-[10px] font-bold">
                       <span className="text-slate-500 uppercase">Fee Status</span>
                       <span className="text-emerald-400 uppercase animate-pulse">0% Promo</span>
                     </div>
                   </div>
                 </div>
               </div>

               <div className="glass-card p-6 lg:p-8 relative overflow-hidden">
                 <div className="absolute -left-20 -top-20 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl" />
                 
                 <div className="relative space-y-6 max-w-2xl mx-auto">
                   <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                     <h3 className="text-xl font-black text-white">Purchase Configuration</h3>
                     {purchaseToken === 'AIR' && (
                       <div className="flex items-center gap-2 bg-black/40 p-1 rounded-lg border border-white/10 w-full sm:w-auto">
                         <button
                           onClick={() => setPurchaseMethod('direct')}
                           className={cn(
                             "flex-1 sm:flex-none px-3 py-1.5 rounded-md text-xs font-bold transition-all",
                             purchaseMethod === 'direct' ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                           )}
                         >
                           Direct (Fee Wallet)
                         </button>
                         <button
                           onClick={() => setPurchaseMethod('amm')}
                           className={cn(
                             "flex-1 sm:flex-none px-3 py-1.5 rounded-md text-xs font-bold transition-all",
                             purchaseMethod === 'amm' ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                           )}
                         >
                           AMM (Decentralized)
                         </button>
                       </div>
                     )}
                   </div>

                   <div className="space-y-4">
                     <div className="p-4 rounded-xl bg-black/40 border border-white/5 relative">
                        <div className="flex justify-between mb-2">
                          <span className="text-xs font-bold text-slate-500 uppercase">You Pay (XRP)</span>
                          <span className="text-xs font-bold text-slate-400">
                            Balance: {activeWallet?.balance || '0.00'}
                          </span>
                        </div>
                        <div className="flex items-center gap-4">
                          <input
                            type="number"
                            value={purchaseAmountXrp}
                            onChange={(e) => setPurchaseAmountXrp(e.target.value)}
                            placeholder="0.00"
                            className="bg-transparent text-3xl font-black text-white w-full outline-none placeholder:text-slate-700 font-mono"
                          />
                          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/10 font-bold text-white shrink-0">
                            XRP
                          </div>
                        </div>
                      </div>

                      <div className="flex justify-center -my-2 relative z-10">
                        <div className="p-2 rounded-full bg-white/5 border border-white/10 text-slate-500">
                          <ArrowDown size={16} />
                        </div>
                      </div>

                      <div className="p-4 rounded-xl bg-black/40 border border-white/5 relative">
                        <div className="flex justify-between mb-2">
                          <span className="text-xs font-bold text-slate-500 uppercase">You Receive ({purchaseToken})</span>
                        </div>
                        <div className="flex items-center gap-4">
                          <input
                            type="text"
                            value={purchaseAmountXrp ? (
                              purchaseToken === 'AIR' 
                                ? (purchaseMethod === 'direct' ? (Number(purchaseAmountXrp) * 100000).toLocaleString(undefined, { maximumFractionDigits: 2 }) : (ammInfo ? (Number(purchaseAmountXrp) * (Number(ammInfo.amount2.value) / (Number(ammInfo.amount) / 1000000))).toLocaleString(undefined, { maximumFractionDigits: 2 }) : (Number(purchaseAmountXrp) * 100000).toLocaleString(undefined, { maximumFractionDigits: 2 })))
                                : (ammInfoRlusd ? (Number(purchaseAmountXrp) * (Number(ammInfoRlusd.amount2.value) / (Number(ammInfoRlusd.amount) / 1000000))).toLocaleString(undefined, { maximumFractionDigits: 6 }) : (Number(purchaseAmountXrp) * 1.0).toLocaleString(undefined, { maximumFractionDigits: 6 }))
                            ) : '---'}
                            disabled
                            className="bg-transparent text-3xl font-black text-emerald-400 w-full outline-none font-mono"
                          />
                          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/10 font-bold text-white shrink-0">
                            {purchaseToken}
                          </div>
                        </div>
                      </div>

                      {purchaseAmountXrp && Number(purchaseAmountXrp) > 0 && (
                        <div className="bg-slate-900/50 rounded-xl p-4 space-y-3 mt-4 border border-white/5">
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-500 font-bold uppercase tracking-tighter">Execution Route</span>
                            <span className="text-blue-400 font-mono font-bold">
                              {purchaseToken === 'RLUSD' || purchaseMethod === 'amm' ? 'AMM POOL' : 'DIRECT POOL'}
                            </span>
                          </div>
                          
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-500 font-bold uppercase tracking-tighter">Price Reference</span>
                            <span className="text-white font-mono">
                              {purchaseToken === 'AIR' && purchaseMethod === 'direct' 
                                ? '1 XRP = 100,000 AIR' 
                                : 'AMM Dynamic Rate'}
                            </span>
                          </div>

                          <div className="flex justify-between text-xs">
                            <span className="text-slate-500 font-bold uppercase tracking-tighter flex items-center gap-1">
                              App Fee
                              <button 
                                onClick={() => setShowAppFeeInfoModal(true)}
                                className="text-slate-500 hover:text-white transition-colors"
                              >
                                <Info size={10} />
                              </button>
                            </span>
                            <span className="text-emerald-400 font-black animate-pulse drop-shadow-[0_0_8px_rgba(52,211,153,0.4)]">0% (Limited Time)</span>
                          </div>

                          <div className="flex justify-between text-xs border-t border-white/5 pt-2">
                            <span className="text-slate-500 font-bold uppercase tracking-tighter">Est. Network Fee</span>
                            <span className="text-white font-mono">~0.000012 XRP</span>
                          </div>
                        </div>
                      )}
                   </div>

                   <button
                    onClick={() => handlePurchaseToken(false)}
                    disabled={
                      !purchaseAmountXrp || 
                      isNaN(Number(purchaseAmountXrp)) || 
                      Number(purchaseAmountXrp) <= 0 || 
                      isPurchasingAir ||
                      (purchaseToken === 'RLUSD' && !ammInfoRlusd) ||
                      (purchaseToken === 'AIR' && purchaseMethod === 'amm' && !ammInfo)
                    }
                    className={cn(
                      "w-full py-4 rounded-xl font-black text-sm uppercase tracking-widest transition-all mt-4",
                      !purchaseAmountXrp || isPurchasingAir || (purchaseToken === 'RLUSD' && !ammInfoRlusd) || (purchaseToken === 'AIR' && purchaseMethod === 'amm' && !ammInfo)
                        ? "bg-slate-800 text-slate-500 cursor-not-allowed"
                        : "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-600/20 hover:scale-[1.02]"
                    )}
                   >
                    {isPurchasingAir ? (
                      <div className="flex items-center justify-center gap-2">
                        <RefreshCw size={18} className="animate-spin" />
                        PURCHASING...
                      </div>
                    ) : (purchaseToken === 'RLUSD' && !ammInfoRlusd) || (purchaseToken === 'AIR' && purchaseMethod === 'amm' && !ammInfo) ? (
                      <div className="flex items-center justify-center gap-2">
                        <AlertTriangle size={18} />
                        AMM POOL NOT FOUND
                      </div>
                    ) : (
                      <div className="flex items-center justify-center gap-2">
                        <Coins size={18} />
                        COMPLETE PURCHASE
                      </div>
                    )}
                   </button>
                 </div>
               </div>
             </motion.div>
           )}

          {currentPage === 'activity' && (
            <motion.div
              key="activity"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              <div className="flex justify-between items-end">
                <div>
                  <h2 className="text-3xl font-black text-white tracking-tight">Wallet Activity</h2>
                  <p className="text-slate-500 mt-1">Live transaction history from the XRP Ledger.</p>
                </div>
                {activeWallet && (
                  <a 
                    href={`https://xrpscan.com/account/${activeWallet.address}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-sm font-bold text-white transition-colors"
                  >
                    View on XRPSCAN <ExternalLink size={16} />
                  </a>
                )}
              </div>

              {activeWallet ? (
                <div className="space-y-6">
                  {/* Platform Internal Activity */}
                  <div className="glass-card overflow-hidden">
                    <div className="p-4 bg-white/5 border-b border-white/10 flex justify-between items-center">
                      <h3 className="text-sm font-black text-white uppercase tracking-widest flex items-center gap-2">
                        <Activity size={14} className="text-blue-400" /> Platform Event Log
                      </h3>
                      <button 
                        onClick={() => {
                          setActivityLogs([]);
                          localStorage.removeItem(storageKey('airminer_logs'));
                        }}
                        className="text-[10px] font-bold text-slate-500 hover:text-rose-400 uppercase tracking-widest transition-colors"
                      >
                        Clear History
                      </button>
                    </div>
                    <div className="max-h-[300px] overflow-y-auto divide-y divide-white/5">
                      {activityLogs.length === 0 ? (
                        <div className="p-8 text-center text-slate-600 text-[10px] font-bold uppercase tracking-widest">No local events recorded</div>
                      ) : (
                        activityLogs.slice().reverse().map(log => (
                          <div key={log.id} className="p-4 hover:bg-white/[0.02] transition-colors flex justify-between items-center gap-4">
                            <div className="flex items-center gap-3">
                              <div className={cn(
                                "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
                                log.type === 'master-node' ? "bg-purple-500/10 text-purple-400" :
                                log.type === 'air-node' ? "bg-blue-500/10 text-blue-400" :
                                log.type === 'purchase' ? "bg-emerald-500/10 text-emerald-400" : "bg-white/5 text-slate-500"
                              )}>
                                {log.type === 'master-node' ? <Globe size={14} /> : 
                                 log.type === 'air-node' ? <Server size={14} /> : 
                                 log.type === 'purchase' ? <Plus size={14} /> : <Activity size={14} />}
                              </div>
                              <div>
                                <div className="text-xs font-bold text-white leading-tight">{log.message}</div>
                                <div className="text-[10px] text-slate-500 font-mono mt-0.5">{new Date(log.timestamp).toLocaleString()}</div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                               {log.amount && <div className="text-xs font-black text-white">{log.amount} <span data-air="" className="text-[8px] text-slate-500">AIR</span></div>}
                               {log.txHash && (
                                 <a 
                                   href={`https://xrpscan.com/tx/${log.txHash}`} 
                                   target="_blank" 
                                   rel="noopener noreferrer" 
                                   className="text-[10px] text-blue-400 hover:text-blue-300 font-mono"
                                 >
                                   {log.txHash.slice(0, 8)}...
                                 </a>
                               )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* On-Chain Transaction History */}
                  <div className="glass-card overflow-hidden">
                    <div className="p-4 bg-white/5 border-b border-white/10">
                      <h3 className="text-sm font-black text-white uppercase tracking-widest flex items-center gap-2">
                        <History size={14} className="text-emerald-400" /> On-Chain Transactions
                      </h3>
                    </div>
                  {isFetchingTransactions ? (
                    <div className="p-12 flex flex-col items-center justify-center text-slate-500">
                      <Loader2 size={32} className="animate-spin mb-4 text-blue-500" />
                      <p className="font-bold tracking-widest uppercase text-xs">Syncing with Ledger...</p>
                    </div>
                  ) : walletTransactions.length === 0 ? (
                    <div className="p-12 text-center text-slate-500">
                      <History size={48} className="mx-auto mb-4 opacity-20" />
                      <p>No transactions found for this wallet.</p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-white/5 border-b border-white/10">
                            <th className="p-4 text-xs font-bold text-slate-500 uppercase tracking-widest">Type</th>
                            <th className="p-4 text-xs font-bold text-slate-500 uppercase tracking-widest">Amount</th>
                            <th className="p-4 text-xs font-bold text-slate-500 uppercase tracking-widest">Fee (XRP)</th>
                            <th className="p-4 text-xs font-bold text-slate-500 uppercase tracking-widest">Date</th>
                            <th className="p-4 text-xs font-bold text-slate-500 uppercase tracking-widest text-right">Hash</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {walletTransactions.map((txWrapper, i) => {
                            const tx = txWrapper.tx || txWrapper.tx_json || txWrapper;
                            if (!tx) return null;
                            const meta = txWrapper.meta;
                            const isSuccess = meta?.TransactionResult === 'tesSUCCESS';
                            
                            // Determine transaction type and styling
                            let typeColor = "text-slate-400";
                            let TypeIcon = ArrowUpRight;
                            let amountDisplay = "---";
                            
                            if (tx.TransactionType === 'Payment') {
                              const isIncoming = tx.Destination === activeWallet.address;
                              TypeIcon = isIncoming ? ArrowDownRight : ArrowUpRight;
                              typeColor = isIncoming ? "text-emerald-400" : "text-rose-400";
                              
                              if (typeof tx.Amount === 'string') {
                                amountDisplay = `${(Number(tx.Amount) / 1000000).toFixed(6)} XRP`;
                              } else if (tx.Amount && typeof tx.Amount === 'object') {
                                amountDisplay = `${Number(tx.Amount.value).toFixed(2)} ${tx.Amount.currency}`;
                              }
                              
                              if (isIncoming) {
                                amountDisplay = `+${amountDisplay}`;
                              } else {
                                amountDisplay = `-${amountDisplay}`;
                              }
                            } else if (tx.TransactionType === 'TrustSet') {
                              TypeIcon = ShieldCheck;
                              typeColor = "text-blue-400";
                              if (tx.LimitAmount && typeof tx.LimitAmount === 'object') {
                                amountDisplay = `Trust ${tx.LimitAmount.currency}`;
                              }
                            } else if (tx.TransactionType === 'AMMDeposit' || tx.TransactionType === 'AMMWithdraw') {
                              TypeIcon = RefreshCw;
                              typeColor = "text-purple-400";
                              amountDisplay = "Liquidity";
                            }
                            
                            const date = tx.date ? new Date((tx.date + 946684800) * 1000).toLocaleString() : 'Unknown';
                            const hash = tx.hash || txWrapper.hash;
                            
                            return (
                              <tr key={hash || i} className="hover:bg-white/[0.02] transition-colors">
                                <td className="p-4">
                                  <div className="flex items-center gap-3">
                                    <div className={cn("w-8 h-8 rounded-full flex items-center justify-center bg-white/5", typeColor)}>
                                      <TypeIcon size={14} />
                                    </div>
                                    <div>
                                      <div className="text-sm font-bold text-white">
                                        {tx.TransactionType}
                                      </div>
                                      <div className="text-[10px] text-slate-500 font-mono">
                                        {isSuccess ? (
                                          <span className="text-emerald-400">Success</span>
                                        ) : (
                                          <span className="text-rose-400">Failed</span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="p-4 font-bold text-white">
                                  {amountDisplay}
                                </td>
                                <td className="p-4 text-xs font-mono text-slate-400">
                                  {tx.Fee ? (Number(tx.Fee) / 1000000).toFixed(6) : '0.000000'}
                                </td>
                                <td className="p-4 text-xs text-slate-400">
                                  {date}
                                </td>
                                <td className="p-4 text-right">
                                  <a 
                                    href={`https://xrpscan.com/tx/${hash}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 transition-colors text-xs font-mono bg-blue-500/10 px-2 py-1 rounded-md"
                                  >
                                    {hash ? `${hash.substring(0, 8)}...` : 'Unknown'}
                                    <ExternalLink size={12} />
                                  </a>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            ) : (
                <div className="glass-card p-12 text-center">
                  <WalletIcon size={48} className="mx-auto mb-4 text-slate-500 opacity-50" />
                  <h3 className="text-xl font-bold text-white mb-2">No Wallet Connected</h3>
                  <p className="text-slate-400 mb-6">Connect a wallet to view your transaction history.</p>
                  <button 
                    onClick={() => setCurrentPage('wallets')}
                    className="px-6 py-3 bg-white/10 hover:bg-white/20 text-white rounded-xl font-bold transition-colors"
                  >
                    Go to Wallets
                  </button>
                </div>
              )}
            </motion.div>
          )}

          {currentPage === 'wallets' && (
            <motion.div
              key="wallets"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              <div className="flex justify-between items-center">
                <div>
                  <h2 className="text-3xl font-black text-white tracking-tight">Wallet Manager</h2>
                  <p className="text-slate-500 mt-1">Securely manage your XRPL accounts locally.</p>
                </div>
                <div className="flex items-center gap-4">
                  <button 
                    onClick={scanAndAcceptTransfers}
                    className="px-6 py-3 bg-white/10 hover:bg-white/20 text-white rounded-xl font-bold flex items-center gap-2 transition-colors"
                  >
                    <RefreshCw size={18} />
                    ACCEPT TRANSFERS
                  </button>
                  <button 
                    onClick={handleGenerateWallet}
                    className="px-6 py-3 bg-white/10 hover:bg-white/20 text-white rounded-xl font-bold flex items-center gap-2 transition-colors"
                  >
                    <Plus size={18} />
                    GENERATE WALLET
                  </button>
                  <button 
                    onClick={() => setShowAddWallet(true)}
                    className="px-6 py-3 blue-gradient text-white rounded-xl font-bold glow-blue flex items-center gap-2"
                  >
                    <Plus size={18} />
                    ADD WALLET
                  </button>
                </div>
              </div>

              <div className="wallets-grid grid grid-cols-1 md:grid-cols-2 gap-6">
                {wallets.map((wallet, index) => {
                  const walletsToHide = ['MASTER NODE FEE WALLET', 'AIRMINER MAC', 'MASTER NODE WALLET'];
                  if (walletsToHide.includes(wallet.name)) return null;
                  return (
                    <div 
                      key={wallet.address}
                      className={cn(
                        "glass-card p-8 border-2 transition-all",
                        activeWalletIndex === index ? "border-blue-500/50 bg-blue-500/5" : "border-transparent"
                      )}
                    >
                      <div className="flex justify-between items-start mb-8">
                        <div className="flex items-center gap-4">
                          <div className="w-14 h-14 rounded-2xl bg-white/5 flex items-center justify-center text-slate-400">
                            <WalletIcon size={28} />
                          </div>
                          <div>
                            <h3 className="text-lg font-bold text-white">{wallet.name}</h3>
                            <code className="text-[10px] text-slate-500 block">{wallet.address}</code>
                            <div className="flex items-center gap-2 mt-1">
                              <code className="text-[10px] text-slate-600">
                                {showSeeds[wallet.address] ? wallet.seed : '••••••••••••••••••••••••••••••'}
                              </code>
                              <button 
                                onClick={() => setShowSeeds(prev => ({ ...prev, [wallet.address]: !prev[wallet.address] }))}
                                className="text-slate-500 hover:text-slate-300 transition-colors"
                              >
                                {showSeeds[wallet.address] ? <EyeOff size={12} /> : <Eye size={12} />}
                              </button>
                            </div>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button 
                            onClick={() => refreshBalance(index)}
                            className="p-2 rounded-lg hover:bg-white/10 text-slate-500"
                          >
                            <RefreshCw size={18} className={isConnecting ? "animate-spin" : ""} />
                          </button>
                          <button 
                            onClick={() => {
                              const updated = wallets.filter((_, i) => i !== index);
                              setWallets(updated);
                              if (activeWalletIndex === index) setActiveWalletIndex(null);
                            }}
                            className="p-2 rounded-lg hover:bg-rose-500/10 text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-4 lg:gap-0">
                        <div>
                          <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Available Balances</span>
                          <div className="wallet-balances flex flex-col gap-2 mt-2">
                            <div className="text-3xl lg:text-4xl font-black text-white break-all">
                              {wallet.balance} <span className="text-sm font-bold text-slate-500">XRP</span>
                            </div>
                            <div className="flex items-center gap-4">
                              <div data-air="" className="text-3xl lg:text-4xl font-black text-blue-400 break-all">
                                {wallet.airBalance || '0'} <span data-air="" className="text-sm font-bold text-slate-500">AIR</span>
                              </div>
                              {!wallet.hasAirTrustline && wallet.isActivated && (
                                <button data-air="" 
                                  onClick={() => setTrustline('AIR', index)}
                                  className="px-3 py-1 bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 rounded-lg text-xs font-bold transition-colors"
                                >
                                  Setup AIR Trustline
                                </button>
                              )}
                            </div>
                            <div className="flex items-center gap-4">
                              <div className="text-3xl lg:text-4xl font-black text-emerald-400 break-all">
                                {wallet.rlusdBalance || '0'} <span className="text-sm font-bold text-slate-500">RLUSD</span>
                              </div>
                              {!wallet.hasRlusdTrustline && wallet.isActivated && (
                                <button 
                                  onClick={() => setTrustline('RLUSD', index)}
                                  className="px-3 py-1 bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 rounded-lg text-xs font-bold transition-colors"
                                >
                                  Setup RLUSD Trustline
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="mt-4 flex items-center gap-2">
                            {wallet.isActivated === undefined ? (
                              <span className="text-xs text-slate-500 flex items-center gap-1">
                                <RefreshCw size={12} className="animate-spin" /> Checking status...
                              </span>
                            ) : wallet.isActivated ? (
                              <span className="text-xs text-emerald-400 font-bold flex items-center gap-1 bg-emerald-400/10 px-2 py-1 rounded-md">
                                <ShieldCheck size={12} /> Activated (Reserve: {wallet.reserveXrp?.toFixed(2) || '1.00'} XRP)
                              </span>
                            ) : (
                              <span className="text-xs text-rose-400 font-bold flex items-center gap-1 bg-rose-400/10 px-2 py-1 rounded-md">
                                <AlertCircle size={12} /> Not Activated (Requires 1 XRP)
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2 w-full lg:w-auto">
                          {activeWalletIndex === index && (
                            <>
                              <button 
                                onClick={() => setShowSendModal(true)}
                                className="flex-1 lg:flex-none px-4 py-2 rounded-lg text-xs font-bold bg-white/5 text-blue-400 hover:bg-blue-500/10 transition-all border border-blue-500/20"
                              >
                                SEND
                              </button>
                              <button 
                                onClick={() => setShowReceiveModal(true)}
                                className="flex-1 lg:flex-none px-4 py-2 rounded-lg text-xs font-bold bg-white/5 text-emerald-400 hover:bg-emerald-500/10 transition-all border border-emerald-500/20"
                              >
                                RECEIVE
                              </button>
                              <button 
                                onClick={() => setCurrentPage('purchase-air')}
                                className="flex-1 lg:flex-none px-4 py-2 rounded-lg text-xs font-bold bg-white/5 text-purple-400 hover:bg-purple-500/10 transition-all border border-purple-500/20"
                              >
                                PURCHASE TOKENS
                              </button>
                            </>
                          )}
                          <button 
                            onClick={() => setActiveWalletIndex(index)}
                            className={cn(
                              "flex-1 lg:flex-none px-4 py-2 rounded-lg text-xs font-bold transition-all",
                              activeWalletIndex === index ? "bg-blue-500 text-white" : "bg-white/5 text-slate-500 hover:bg-white/10"
                            )}
                          >
                            {activeWalletIndex === index ? 'ACTIVE' : 'SELECT'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {activeWalletIndex !== null && (
                <div className="mt-12 space-y-6">
                  <h3 className="text-2xl font-black text-white tracking-tight">Active Wallet Analytics</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="glass-card p-6 border-white/10">
                      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Platform Hashrate</div>
                      <div className="text-3xl font-black text-white">{fleetHashPower.toLocaleString(undefined, {maximumFractionDigits: 0})} <span className="text-sm text-slate-500">H/s</span></div>
                    </div>
                    <div className="glass-card p-6 border-white/10">
                      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Active Miners</div>
                      <div className="text-3xl font-black text-white">{activeMiners.length} <span className="text-sm text-slate-500">/ {relevantMiners.length}</span></div>
                    </div>
                    <div className="glass-card p-6 border-white/10">
                      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Total Collected (XRP)</div>
                      <div className="text-3xl font-black text-white">{wallets[activeWalletIndex].totalCollectedXrp?.toFixed(4) || '0.0000'}</div>
                    </div>
                    <div data-air="" className="glass-card p-6 border-white/10">
                      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Total Collected (AIR)</div>
                      <div className="text-3xl font-black text-blue-400">{wallets[activeWalletIndex].totalCollectedAir?.toFixed(4) || '0.0000'}</div>
                    </div>
                  </div>

                  <h3 className="text-xl font-black text-white tracking-tight mt-8">Pending Collections</h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="glass-card p-6 border-white/10">
                      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Pending XRP</div>
                      <div className="text-2xl font-black text-white">{walletAccumulatedXrp.toFixed(6)}</div>
                    </div>
                    <div data-air="" className="glass-card p-6 border-white/10">
                      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Pending AIR</div>
                      <div className="text-2xl font-black text-blue-400">{walletAccumulatedAir.toFixed(6)}</div>
                    </div>
                    <div className="glass-card p-6 border-white/10">
                      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Pending RLUSD</div>
                      <div className="text-2xl font-black text-emerald-400">{walletAccumulatedRlusd.toFixed(6)}</div>
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {currentPage === 'about' && (
            <motion.div
              key="about"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8 max-w-7xl w-full mx-auto"
            >
              <div className="text-center space-y-4">
                <div className="w-20 h-20 blue-gradient rounded-3xl flex items-center justify-center glow-blue mx-auto mb-6">
                  <Zap className="text-white fill-white/20" size={40} />
                </div>
                <h2 className="text-4xl font-black text-white tracking-tighter glow-text">ABOUT AIRMINER</h2>
                <p className="text-slate-400 text-lg max-w-2xl mx-auto leading-relaxed">
                  The most advanced decentralized mining infrastructure on the XRP Ledger. 
                  Harnessing real-time internet speeds as <span className="text-white font-bold">Hashrate</span> to secure the future of finance.
                </p>
              </div>

              {/* Tab Switcher */}
              <div className="flex justify-center mb-8">
                <div className="flex p-1 bg-white/5 rounded-2xl border border-white/10 w-full max-w-md">
                  <button
                    onClick={() => setAboutTab('platform')}
                    className={cn(
                      "flex-1 py-3 px-6 rounded-xl font-bold text-sm transition-all",
                      aboutTab === 'platform' ? "bg-blue-500 text-white shadow-lg" : "text-slate-400 hover:text-white hover:bg-white/5"
                    )}
                  >
                    PLATFORM
                  </button>
                  <button data-air=""
                    onClick={() => setAboutTab('token')}
                    className={cn(
                      "flex-1 py-3 px-6 rounded-xl font-bold text-sm transition-all",
                      aboutTab === 'token' ? "bg-blue-500 text-white shadow-lg" : "text-slate-400 hover:text-white hover:bg-white/5"
                    )}
                  >
                    $AIR TOKEN
                  </button>
                </div>
              </div>

              {aboutTab === 'platform' && (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="space-y-8"
                >
                  {/* Hero Section */}
                  <div className="glass-card p-10 relative overflow-hidden group">
                    <div className="absolute inset-0 bg-gradient-to-br from-blue-500/10 via-transparent to-purple-500/10 opacity-50" />
                    <div className="relative z-10 space-y-4">
                      <h3 className="text-3xl font-black text-white tracking-tight">The AIRMINER Ecosystem</h3>
                      <p className="text-slate-400 text-lg leading-relaxed max-w-3xl">
                        AIRMINER is a revolutionary decentralized infrastructure platform built on the XRP Ledger. By bridging real-world network bandwidth with blockchain consensus, we've created a sustainable, high-yield ecosystem for miners, node operators, and token holders.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    {/* Consensus */}
                    <div className="glass-card p-8 space-y-6">
                      <div className="flex items-center gap-4 text-blue-400">
                        <div className="w-12 h-12 rounded-2xl bg-blue-500/10 flex items-center justify-center">
                          <Cpu size={24} />
                        </div>
                        <h3 className="text-xl font-black tracking-tight">Proof-of-Throughput</h3>
                      </div>
                      <div className="space-y-4 text-slate-400 text-sm leading-relaxed">
                        <p>
                          AIRMINER utilizes a proprietary <span className="text-white font-bold">Proof-of-Throughput</span> consensus mechanism. 
                          Unlike traditional energy-intensive ASIC mining, your hashrate is directly proportional to your network cluster's bandwidth (Mbps) and the hardware you deploy.
                        </p>
                        <div className="p-4 bg-white/5 rounded-xl border border-white/10 font-mono text-[10px] text-blue-300">
                          Hashrate Ratio = 1:1 (1 Mbps = 1 Hash Power)<br/>
                          Variable APY = ~365% (Based on active Hash Power)
                        </div>
                        <p>
                          This eco-friendly approach ensures that network security scales linearly with decentralized bandwidth provision, rewarding operators in real-time.
                        </p>
                      </div>
                    </div>

                    {/* Hardware */}
                    <div className="glass-card p-8 space-y-6">
                      <div className="flex items-center gap-4 text-purple-400">
                        <div className="w-12 h-12 rounded-2xl bg-purple-500/10 flex items-center justify-center">
                          <HardDrive size={24} />
                        </div>
                        <h3 className="text-xl font-black tracking-tight">Mining Hardware</h3>
                      </div>
                      <div className="space-y-4 text-slate-400 text-sm leading-relaxed">
                        <p>
                          Deploy a diverse fleet of virtual mining hardware to maximize your yield. Each tier offers unique advantages and scaling capabilities.
                        </p>
                        <ul className="space-y-3">
                          <li className="flex items-start gap-2">
                            <div className="w-1.5 h-1.5 rounded-full bg-slate-400 mt-1.5 shrink-0" />
                            <span><strong className="text-white">Free Miners:</strong> Entry-level hardware to begin your journey. Generates base yield with zero upfront cost.</span>
                          </li>
                          <li className="flex items-start gap-2">
                            <div className="w-1.5 h-1.5 rounded-full bg-blue-400 mt-1.5 shrink-0" />
                            <span><strong className="text-white">Platform Miners:</strong> Standard hardware ({MINER_PRICE_XRP} XRP) providing reliable, scalable hash power.</span>
                          </li>
                          <li className="flex items-start gap-2">
                            <div className="w-1.5 h-1.5 rounded-full bg-purple-400 mt-1.5 shrink-0" />
                            <span><strong className="text-white">Oracle Miners:</strong> Premium NFT hardware (100 XRP) delivering a massive 100 Mbps base speed.</span>
                          </li>
                        </ul>
                      </div>
                    </div>

                    {/* Air Nodes */}
                    <div className="glass-card p-8 space-y-6">
                      <div className="flex items-center gap-4 text-emerald-400">
                        <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 flex items-center justify-center">
                          <Server size={24} />
                        </div>
                        <h3 className="text-xl font-black tracking-tight">Air Nodes & NFTs</h3>
                      </div>
                      <div data-air="" className="space-y-4 text-slate-400 text-sm leading-relaxed">
                        <p>
                          <span className="text-white font-bold">Air Nodes</span> are specialized NFT infrastructure that permanently boost your entire fleet's capabilities.
                        </p>
                        <p>
                          Purchasing an Air Node (10 XRP) triggers a deflationary event where the fee wallet burns <span className="text-emerald-400 font-bold">100,000 AIR</span>. In return, the node grants a permanent <span className="text-white font-bold">+10 Mbps</span> global boost and slowly earns back 100% of the burned AIR (100,000 AIR) over 365 days (50% APY).
                        </p>
                        <div className="p-3 bg-emerald-500/10 rounded-xl border border-emerald-500/20 text-emerald-400 font-bold text-xs flex items-center gap-2">
                          <Zap size={14} />
                          Purchasing an Air Node activates 24H Global Turbo Mode!
                        </div>
                      </div>
                    </div>

                    {/* XRPL Integration */}
                    <div className="glass-card p-8 space-y-6">
                      <div className="flex items-center gap-4 text-amber-400">
                        <div className="w-12 h-12 rounded-2xl bg-amber-500/10 flex items-center justify-center">
                          <ShieldCheck size={24} />
                        </div>
                        <h3 className="text-xl font-black tracking-tight">XRPL Integration & Fees</h3>
                      </div>
                      <div className="space-y-4 text-slate-400 text-sm leading-relaxed">
                        <p>
                          All rewards are settled via <span className="text-white font-bold">Atomic Transactions</span> on the XRP Ledger, ensuring sub-second finality and cryptographic security.
                        </p>
                        <p>
                          To maintain the decentralized infrastructure, a <span className="text-white font-bold">Monthly Service Fee</span> is required:
                        </p>
                        <ul className="space-y-2">
                          <li className="flex justify-between items-center p-2 bg-white/5 rounded-lg">
                            <span>Standard Miners</span>
                            <span className="text-white font-bold">{MINER_SERVICE_FEE_XRP} XRP / 24 Hours</span>
                          </li>
                          <li className="flex justify-between items-center p-2 bg-white/5 rounded-lg">
                            <span>Oracle Miners</span>
                            <span className="text-white font-bold">0.10 XRP / 24 Hours</span>
                          </li>
                          <li className="flex justify-between items-center p-2 bg-white/5 rounded-lg">
                            <span>Air Nodes</span>
                            <span className="text-white font-bold">{MINER_SERVICE_FEE_XRP} XRP / 24 Hours</span>
                          </li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* Telemetry */}
                  <div className="glass-card p-8 space-y-8">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4 text-blue-400">
                        <div className="w-12 h-12 rounded-2xl bg-blue-500/10 flex items-center justify-center">
                          <Activity size={24} />
                        </div>
                        <h3 className="text-xl font-black tracking-tight">Advanced Telemetry</h3>
                      </div>
                      <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-bold">
                        <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
                        LIVE NETWORK DATA
                      </div>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Protocol</span>
                        <div className="text-lg font-black text-white">XRPL v2.1.0</div>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Consensus</span>
                        <div className="text-lg font-black text-white">UNL Validated</div>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Latency</span>
                        <div className="text-lg font-black text-white">~120ms</div>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Uptime</span>
                        <div className="text-lg font-black text-white">99.99%</div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-8 border-t border-white/5">
                      <div className="space-y-4">
                        <h4 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Network Topology</h4>
                        <div className="space-y-3">
                          <div className="flex justify-between items-center p-3 rounded-xl bg-white/5 border border-white/10">
                            <span className="text-[10px] font-bold text-slate-400">Relay Nodes</span>
                            <span className="text-xs font-black text-white">Active (1,240)</span>
                          </div>
                          <div className="flex justify-between items-center p-3 rounded-xl bg-white/5 border border-white/10">
                            <span className="text-[10px] font-bold text-slate-400">Cluster Efficiency</span>
                            <span className="text-xs font-black text-emerald-400">98.4%</span>
                          </div>
                          <div className="flex justify-between items-center p-3 rounded-xl bg-white/5 border border-white/10">
                            <span className="text-[10px] font-bold text-slate-400">Global Bandwidth</span>
                            <span className="text-xs font-black text-blue-400">~4.2 Tbps</span>
                          </div>
                        </div>
                      </div>
                      <div className="space-y-4">
                        <h4 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Recent Activity Ledger</h4>
                        <div className="space-y-3 max-h-[160px] overflow-y-auto pr-2 custom-scrollbar">
                          {activityLogs.map(log => (
                            <div key={log.id} className="flex items-center justify-between py-2 border-b border-white/5 last:border-0">
                              <div className="flex items-center gap-3">
                                <div className={cn(
                                  "w-1.5 h-1.5 rounded-full",
                                  log.type === 'purchase' ? 'bg-blue-500' : 
                                  log.type === 'collect' ? 'bg-emerald-500' : 
                                  log.type === 'air-node' ? 'bg-amber-400' : 'bg-purple-500'
                                )} />
                                <div className="text-[10px] font-bold text-white truncate max-w-[120px]">{log.message}</div>
                              </div>
                              <div className="text-[9px] font-black text-blue-400">{log.amount || '-'}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}

            {aboutTab === 'token' && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-8"
              >
                {/* Hero Section */}
                <div className="glass-card p-10 relative overflow-hidden group">
                  <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/10 via-transparent to-blue-500/10 opacity-50" />
                  <div className="relative z-10 space-y-4">
                    <h3 className="text-3xl font-black text-white tracking-tight">The $AIR Token</h3>
                    <p className="text-slate-400 text-lg leading-relaxed max-w-3xl">
                      $AIR is the native utility and governance token of the AIRMINER ecosystem, built securely on the XRP Ledger. It powers the decentralized infrastructure, rewards participants, and acts as the primary medium of exchange across all platform features.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="glass-card p-6 flex flex-col items-center text-center border-blue-500/20">
                    <div className="w-12 h-12 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400 mb-4">
                      <Coins size={24} />
                    </div>
                    <div className="text-sm font-bold text-slate-500 mb-1">TOTAL SUPPLY</div>
                    <div className="text-2xl font-black text-white">100 Billion</div>
                    <div className="text-xs text-slate-400 mt-1">Hard Capped $AIR</div>
                  </div>
                  
                  <div className="glass-card p-6 flex flex-col items-center text-center border-emerald-500/20">
                    <div className="w-12 h-12 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-400 mb-4">
                      <Rocket size={24} />
                    </div>
                    <div className="text-sm font-bold text-slate-500 mb-1">DIRECT PRICE</div>
                    <div className="text-2xl font-black text-white">0.0001 XRP</div>
                    <div className="text-xs text-slate-400 mt-1">Per $AIR Token</div>
                  </div>

                  <div className="glass-card p-6 flex flex-col items-center text-center border-purple-500/20">
                    <div className="w-12 h-12 rounded-full bg-purple-500/20 flex items-center justify-center text-purple-400 mb-4">
                      <Activity size={24} />
                    </div>
                    <div className="text-sm font-bold text-slate-500 mb-1">TOTAL AIRDROP</div>
                    <div className="text-2xl font-black text-white">1 Billion</div>
                    <div className="text-xs text-slate-400 mt-1">1% of Total Supply</div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {/* Mining & Staking */}
                  <div className="glass-card p-8 space-y-6">
                    <div className="flex items-center gap-4 text-emerald-400">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 flex items-center justify-center">
                        <TrendingUp size={24} />
                      </div>
                      <h3 className="text-xl font-black tracking-tight">Mining & Staking</h3>
                    </div>
                    <div className="space-y-4 text-slate-400 text-sm leading-relaxed">
                      <p>
                        Active miners continuously earn $AIR based on their Hashrate. But the earning doesn't stop there.
                      </p>
                      <p>
                        Holding $AIR in your connected wallet automatically stakes it, earning up to <span className="text-emerald-400 font-bold">50% APY</span> in passive rewards. This dual-yield system ensures maximum capital efficiency for ecosystem participants.
                      </p>
                    </div>
                  </div>

                  {/* Deflationary Mechanics */}
                  <div className="glass-card p-8 space-y-6">
                    <div className="flex items-center gap-4 text-rose-400">
                      <div className="w-12 h-12 rounded-2xl bg-rose-500/10 flex items-center justify-center">
                        <Zap size={24} />
                      </div>
                      <h3 className="text-xl font-black tracking-tight">Deflationary Mechanics</h3>
                    </div>
                    <div className="space-y-4 text-slate-400 text-sm leading-relaxed">
                      <p>
                        $AIR features built-in deflationary mechanics designed to reduce the circulating supply over time.
                      </p>
                      <p>
                        Every time an <span className="text-white font-bold">Air Node</span> is purchased, the fee wallet permanently burns <span className="text-rose-400 font-bold">100,000 AIR</span> to the issuer. This continuous burning mechanism creates scarcity as the network grows.
                      </p>
                    </div>
                  </div>

                  {/* Direct Purchase */}
                  <div className="glass-card p-8 space-y-6">
                    <div className="flex items-center gap-4 text-blue-400">
                      <div className="w-12 h-12 rounded-2xl bg-blue-500/10 flex items-center justify-center">
                        <Coins size={24} />
                      </div>
                      <h3 className="text-xl font-black tracking-tight">Direct Purchase</h3>
                    </div>
                    <div className="space-y-4 text-slate-400 text-sm leading-relaxed">
                      <p>
                        You can purchase $AIR directly from the platform at a fixed rate of <span className="text-white font-bold">0.00001 XRP per token</span>.
                      </p>
                      <p>
                        Direct purchases incur <span className="text-emerald-400 font-bold">0% App Fees</span>, ensuring you get the maximum value for your XRP. This provides a straightforward on-ramp for users looking to participate in staking or node acquisition.
                      </p>
                    </div>
                  </div>

                  {/* The Airdrop */}
                  <div className="glass-card p-8 space-y-6 border-purple-500/30 bg-purple-500/5">
                    <div className="flex items-center gap-4 text-purple-400">
                      <div className="w-12 h-12 rounded-2xl bg-purple-500/10 flex items-center justify-center">
                        <Rocket size={24} />
                      </div>
                      <h3 className="text-xl font-black tracking-tight">The 1 Billion Airdrop</h3>
                    </div>
                    <div className="space-y-4 text-slate-400 text-sm leading-relaxed">
                      <p>
                        To bootstrap the network and reward early adopters, we are conducting a massive <span className="text-white font-bold">1 Billion $AIR Airdrop</span>.
                      </p>
                      <p>
                        This represents exactly 1% of the total hard-capped supply. Participate by setting up a miner, holding tokens, and engaging with the AIRMINER ecosystem to secure your share of the airdrop.
                      </p>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </motion.div>
        )}

        {currentPage === 'settings' && (
          <motion.div
            key="settings"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="space-y-8 max-w-4xl mx-auto"
          >
            <div className="hidden">
              <div className="w-12 h-12 rounded-2xl bg-blue-500/10 flex items-center justify-center text-blue-400">
                <Settings size={24} />
              </div>
              <div>
                <h2 className="text-3xl font-black text-white tracking-tight">Settings</h2>
                <p className="text-slate-400">Customize your AIRMINER experience</p>
              </div>
            </div>

            <div className="glass-card p-8">
              <h3 className="text-xl font-bold text-white mb-6 flex items-center gap-2">
                <LayoutDashboard className="text-blue-400" size={20} />
                Appearance
              </h3>
              
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <button
                  onClick={() => setTheme('glass')}
                  className={cn(
                    "p-6 rounded-2xl border-2 text-left transition-all relative overflow-hidden",
                    theme === 'glass' 
                      ? "border-blue-500 bg-blue-500/10" 
                      : "border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/10"
                  )}
                >
                  <div className="absolute inset-0 bg-gradient-to-br from-blue-500/20 to-transparent opacity-50" />
                  <div className="relative z-10">
                    <div className="w-8 h-8 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400 mb-4">
                      <Zap size={16} />
                    </div>
                    <h4 className="text-white font-bold mb-1">Glass (Default)</h4>
                    <p className="text-xs text-slate-400">Premium gradients and blur effects</p>
                  </div>
                  {theme === 'glass' && (
                    <div className="absolute top-4 right-4 text-blue-500">
                      <CheckCircle2 size={20} />
                    </div>
                  )}
                </button>

                <button
                  onClick={() => setTheme('light')}
                  className={cn(
                    "p-6 rounded-2xl border-2 text-left transition-all relative overflow-hidden",
                    theme === 'light' 
                      ? "border-blue-500 bg-blue-500/10" 
                      : "border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/10"
                  )}
                >
                  <div className="absolute inset-0 bg-white opacity-10" />
                  <div className="relative z-10">
                    <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center text-slate-600 mb-4">
                      <LayoutDashboard size={16} />
                    </div>
                    <h4 className="text-white font-bold mb-1">Light Mode</h4>
                    <p className="text-xs text-slate-400">Clean, bright, and easy to read</p>
                  </div>
                  {theme === 'light' && (
                    <div className="absolute top-4 right-4 text-blue-500">
                      <CheckCircle2 size={20} />
                    </div>
                  )}
                </button>

                <button
                  onClick={() => setTheme('blackout')}
                  className={cn(
                    "p-6 rounded-2xl border-2 text-left transition-all relative overflow-hidden",
                    theme === 'blackout' 
                      ? "border-blue-500 bg-blue-500/10" 
                      : "border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/10"
                  )}
                >
                  <div className="absolute inset-0 bg-black opacity-50" />
                  <div className="relative z-10">
                    <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-300 mb-4">
                      <HardDrive size={16} />
                    </div>
                    <h4 className="text-white font-bold mb-1">Blackout</h4>
                    <p className="text-xs text-slate-400">Pure black, white, and silver</p>
                  </div>
                  {theme === 'blackout' && (
                    <div className="absolute top-4 right-4 text-blue-500">
                      <CheckCircle2 size={20} />
                    </div>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        )}

        {/* Master Nodes Page */}
        {currentPage === 'master-nodes' && IS_LUMA && <XrplOnly feature="Master Nodes" />}
        {currentPage === 'master-nodes' && !IS_LUMA && (
          <motion.div 
            key="master-nodes"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="space-y-8"
          >
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-6 mb-8">
              <div>
                <h2 className="text-3xl font-black text-white tracking-tight flex items-center gap-3">
                  <Globe className="text-blue-500" />
                  Master Nodes
                </h2>
                <p className="text-slate-500 mt-1">AIR Token Liquidity Network — Become a backbone of the decentralized ecosystem.</p>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full sm:w-auto">
                {activeWallet && !hasClaimedFreeMiner && (
                  <button
                    onClick={() => {
                      setCurrentPage('dashboard');
                      setMinerTab('platform');
                      setPurchaseQuantity(1);
                      setPurchaseMinerName('');
                      setShowPurchaseConfirm(true);
                    }}
                    className="px-6 py-3 rounded-2xl font-black text-xs flex items-center justify-center gap-2 uppercase tracking-widest transition-all bg-gradient-to-r from-blue-500 to-indigo-400 text-white shadow-[0_0_20px_rgba(59,130,246,0.4)] hover:scale-105 whitespace-nowrap"
                  >
                    <HardDrive size={16} />
                    CLAIM FREE MINER
                  </button>
                )}
                {activeWallet && !activeWallet.airdropClaimed && (
                  <button data-air=""
                    onClick={() => handleClaimAir()}
                    className="px-6 py-3 rounded-2xl font-black text-xs flex items-center justify-center gap-2 uppercase tracking-widest transition-all bg-gradient-to-r from-teal-500 to-emerald-400 text-white shadow-[0_0_20px_rgba(20,184,166,0.4)] hover:scale-105 whitespace-nowrap"
                  >
                    <Coins size={16} />
                    FREE COLLECT 10K AIR
                  </button>
                )}
              </div>
            </div>

            <div className="flex bg-black/40 p-1 rounded-2xl border border-white/10 w-full sm:w-auto overflow-x-auto scrollbar-hide">
                <button
                  onClick={() => setMasterNodeTab('global')}
                  className={cn(
                    "flex-1 sm:flex-none px-4 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap",
                    masterNodeTab === 'global' ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                  )}
                >
                  GLOBAL DISCOVERY
                </button>
                <button
                  onClick={() => setMasterNodeTab('my-nodes')}
                  className={cn(
                    "flex-1 sm:flex-none px-4 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap",
                    masterNodeTab === 'my-nodes' ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                  )}
                >
                  MY NODES
                </button>
                <button
                  onClick={() => setMasterNodeTab('my-connections')}
                  className={cn(
                    "flex-1 sm:flex-none px-4 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap",
                    masterNodeTab === 'my-connections' ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"
                  )}
                >
                  MY CONNECTIONS
                </button>
              </div>

            <div className={cn(
              "grid gap-4 sm:gap-6",
              masterNodeTab === 'my-nodes' 
                ? "grid-cols-2 md:grid-cols-4 lg:grid-cols-7" 
                : "grid-cols-1 md:grid-cols-3"
            )}>
              <div className="glass-card p-4 sm:p-6 border-blue-500/20 relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-br from-blue-500/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="flex justify-between items-start mb-4 relative text-blue-400">
                  <Globe size={20} className="sm:size-6" />
                  <div className="text-right">
                    <div className="text-xl sm:text-2xl font-black text-white">{globalMasterNodes.length}</div>
                    <div className="text-[8px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest">Active Global Nodes</div>
                  </div>
                </div>
              </div>
              <div className="glass-card p-4 sm:p-6 border-emerald-500/20 relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="flex justify-between items-start mb-4 relative text-emerald-400">
                  <Droplets size={20} className="sm:size-6" />
                  <div className="text-right">
                    <div className="text-xl sm:text-2xl font-black text-white">{(globalMasterNodes.reduce((acc, n) => acc + Number(n.airBalance), 0) / 1000000).toFixed(1)}M</div>
                    <div className="text-[8px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest">Total Air Liquidity</div>
                  </div>
                </div>
              </div>
              <div className="glass-card p-4 sm:p-6 border-purple-500/20 relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-br from-purple-500/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="flex justify-between items-start mb-4 relative text-purple-400">
                  <Network size={20} className="sm:size-6" />
                  <div className="text-right">
                    <div className="text-xl sm:text-2xl font-black text-white">{activeWallet?.connectedNodes?.length || 0}</div>
                    <div className="text-[8px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest">Active Links</div>
                  </div>
                </div>
              </div>

              {masterNodeTab === 'my-nodes' && (
                <>
                  <div className="glass-card p-4 border-emerald-500/20 bg-emerald-500/5 transition-all hover:bg-emerald-500/10">
                    <div className="text-[8px] font-bold text-emerald-400 uppercase tracking-widest mb-1">Total Rewarded AIR</div>
                    <div className="text-xl font-black text-white">{masterNodes.reduce((acc, n) => acc + (n.totalDistributedAir || 0), 0).toLocaleString()}</div>
                  </div>
                  <div className="glass-card p-4 border-blue-500/20 bg-blue-500/5 transition-all hover:bg-blue-500/10">
                    <div className="text-[8px] font-bold text-blue-400 uppercase tracking-widest mb-1">Active Participants</div>
                    <div className="text-xl font-black text-white">{masterNodes.reduce((acc, n) => acc + (n.activeTerminals || 0), 0).toLocaleString()}</div>
                  </div>
                  <div className="glass-card p-4 border-purple-500/20 bg-purple-500/5 transition-all hover:bg-purple-500/10">
                    <div className="text-[8px] font-bold text-purple-400 uppercase tracking-widest mb-1">Creator Accrued</div>
                    <div className="text-xl font-black text-white">{masterNodes.reduce((acc, n) => acc + (n.creatorAccruedAir || 0), 0).toLocaleString()}</div>
                  </div>
                  <div className="glass-card p-4 border-amber-500/20 bg-amber-500/5 transition-all hover:bg-amber-500/10">
                    <div className="text-[8px] font-bold text-amber-400 uppercase tracking-widest mb-1">Avg Reward Yield</div>
                    <div className="text-xl font-black text-white">{(masterNodes.reduce((acc, n) => acc + n.rewardPercentage, 0) / (masterNodes.length || 1)).toFixed(1)}%</div>
                  </div>
                </>
              )}
            </div>

            {/* Tab Search/Discovery Views */}
            {masterNodeTab === 'global' ? (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-xl font-black text-white tracking-tight">Global Network</h3>
                    <p className="text-xs text-slate-500 mt-1 uppercase font-bold tracking-widest">Scanning XRP Ledger for Taxon 3000 NFTs</p>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    <div className="relative group">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-blue-400 transition-colors" size={14} />
                      <input 
                        type="text"
                        placeholder="SEARCH NODES / WALLETS / NFTs..."
                        value={nodeSearchQuery}
                        onChange={(e) => setNodeSearchQuery(e.target.value)}
                        className="bg-black/40 border border-white/10 rounded-xl pl-9 pr-4 py-2 text-[10px] font-bold text-white focus:outline-none focus:border-blue-500/50 w-64 placeholder:text-slate-700 transition-all"
                      />
                    </div>

                    <div className="flex p-1 bg-black/40 rounded-xl border border-white/10">
                      {(['2x2', '3x3', '4x4', 'list'] as const).map((l) => (
                        <button
                          key={l}
                          onClick={() => setDiscoveryLayout(l)}
                          className={cn(
                            "px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all",
                            discoveryLayout === l ? "bg-white/10 text-white shadow-sm" : "text-slate-500 hover:text-slate-300"
                          )}
                        >
                          {l === 'list' ? <Table size={12} /> : l}
                        </button>
                      ))}
                    </div>
                    
                    <button 
                      onClick={fetchGlobalMasterNodes}
                      className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-bold text-white transition-all active:scale-95"
                    >
                      <RefreshCw size={14} className={isFetchingGlobalNodes ? "animate-spin" : ""} />
                      REFRESH
                    </button>
                  </div>
                </div>

                {isFetchingGlobalNodes ? (
                  <div className="glass-card p-24 flex flex-col items-center justify-center border-dashed border-2 border-white/10 text-center">
                    <div className="w-20 h-20 bg-blue-500/10 rounded-full flex items-center justify-center mb-6 ring-8 ring-blue-500/5">
                      <Loader2 size={40} className="animate-spin text-blue-500" />
                    </div>
                    <h4 className="text-lg font-black text-white mb-2 uppercase tracking-widest">Network Crawl in Progress</h4>
                    <p className="text-slate-500 text-sm max-w-sm">
                      Identifying Master Node registries on the XRP Ledger. Validating liquidity depth and connection status...
                    </p>
                  </div>
                ) : globalMasterNodes.length === 0 ? (
                  <div className="glass-card p-24 text-center border-dashed border-2 border-white/10">
                    <div className="w-20 h-20 bg-white/5 rounded-full flex items-center justify-center mx-auto mb-6 text-slate-600">
                      <Globe size={40} />
                    </div>
                    <h4 className="text-xl font-black text-white mb-2 uppercase tracking-widest">No Active Nodes Identified</h4>
                    <p className="text-slate-500 text-sm max-w-md mx-auto mb-8 leading-relaxed">
                      We couldn't find any active Master Nodes on the network. Be the first to provide liquidity by launching your own node.
                    </p>
                    <button 
                      onClick={() => setMasterNodeTab('my-nodes')}
                      className="px-8 py-3 bg-blue-500 text-white rounded-xl font-black glow-blue uppercase tracking-widest text-xs"
                    >
                      LAUNCH A NODE
                    </button>
                  </div>
                ) : (
                  <div className={cn(
                    "grid gap-6",
                    discoveryLayout === '2x2' && "grid-cols-1 md:grid-cols-2",
                    discoveryLayout === '3x3' && "grid-cols-1 md:grid-cols-2 lg:grid-cols-3",
                    discoveryLayout === '4x4' && "grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
                    discoveryLayout === 'list' && "grid-cols-1"
                  )}>
                    {globalMasterNodes.filter(node => {
                      if (!nodeSearchQuery) return true;
                      const q = nodeSearchQuery.toLowerCase();
                      return (
                        node.name.toLowerCase().includes(q) ||
                        node.nodeAddress.toLowerCase().includes(q) ||
                        node.id.toLowerCase().includes(q) ||
                        (node.nftTokenId && node.nftTokenId.toLowerCase().includes(q))
                      );
                    }).map((node, i) => (
                      <React.Fragment key={`${node.id}-${i}-global`}>
                        {renderMasterNodeCard(node, true)}
                      </React.Fragment>
                    ))}
                  </div>
                )}

                <div className="glass-card p-10 bg-gradient-to-br from-blue-900/10 to-transparent border-blue-500/20">
                  <div className="flex flex-col md:flex-row gap-10 items-center">
                    <div className="flex-1 space-y-4">
                      <div className="inline-flex items-center gap-2 px-3 py-1 bg-blue-500/10 rounded-full border border-blue-500/20 text-blue-400 text-[10px] font-black uppercase tracking-widest">
                        Protocol v1.1
                      </div>
                      <h3 className="text-2xl font-black text-white">Master Node Infrastructure</h3>
                      <p className="text-slate-400 leading-relaxed text-sm">
                        Master Nodes are distributed liquidity vaults on the XRPL. By funding a node, you enable community members to stream AIR rewards directly from your node's wallet.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
                        <div className="space-y-1">
                          <h4 className="text-white font-bold flex items-center gap-2">
                             <TrendingUp size={14} className="text-emerald-400" />
                             100% Owner Rewards
                          </h4>
                          <p className="text-[10px] text-slate-500">Owners earn a 100% premium on all AIR distributed through their node. These rewards are accrued and can be claimed at any time.</p>
                        </div>
                        <div className="space-y-1">
                          <h4 className="text-white font-bold flex items-center gap-2">
                             <Coins size={14} className="text-blue-400" />
                             Streaming Payouts
                          </h4>
                          <p className="text-[10px] text-slate-500">Connected users receive AIR rewards directly from the Node's XRPL wallet balance in real-time as they mine.</p>
                        </div>
                        <div className="space-y-1">
                          <h4 className="text-white font-bold flex items-center gap-2">
                             <Database size={14} className="text-purple-400" />
                             On-Chain Custody
                          </h4>
                          <p className="text-[10px] text-slate-500">Your node operates as a standalone XRPL wallet. You maintain control of the seed phrase and manage the liquidity levels.</p>
                        </div>
                        <div className="space-y-1">
                          <h4 className="text-white font-bold flex items-center gap-2">
                             <ShieldCheck size={14} className="text-amber-400" />
                             10% Protocol Fee
                          </h4>
                          <p className="text-[10px] text-slate-500">A 10% service fee is applied to distributions to maintain the global AIRMINER infrastructure and support governance.</p>
                        </div>
                      </div>
                    </div>
                    <div className="w-full md:w-64 space-y-4">
                      <div className="p-4 bg-black/40 rounded-2xl border border-white/5">
                        <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Creation Cost</div>
                        <div className="text-xl font-black text-white">0 XRP <span className="text-xs text-slate-600">(LIFETIME)</span></div>
                      </div>
                      <div className="p-4 bg-black/40 rounded-2xl border border-white/5">
                        <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Activation Reserve</div>
                        <div className="text-xl font-black text-white">2.0 XRP <span className="text-xs text-slate-600">(LEDGER)</span></div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : masterNodeTab === 'my-nodes' ? (
<div className="space-y-8">

                <div className="glass-card p-10 relative overflow-hidden bg-gradient-to-br from-blue-900/20 via-transparent to-transparent border-blue-500/20">
                  <div className="absolute -right-20 -top-20 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl opacity-50" />
                  <div className="relative z-10 max-w-3xl space-y-6">
                    <div className="w-16 h-16 bg-blue-500/20 rounded-2xl flex items-center justify-center text-blue-400 ring-1 ring-blue-500/30 glow-blue">
                      <Plus size={32} />
                    </div>
                    <div>
                      <h3 className="text-3xl font-black text-white tracking-tight">Launch Liquidity Infrastructure</h3>
                      <p className="text-slate-400 text-lg leading-relaxed mt-2">
                        Deploy a Master Node NFT to the XRP Ledger. Your node will act as a shared pool that provides streaming liquidity to the entire AIRMINER community.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pt-4">
                       <div className="space-y-2">
                          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Node Identifier / Name</label>
                          <input 
                             type="text" 
                             id="newNodeName"
                             placeholder="e.g. Apollo Liquidity Node"
                             className="w-full bg-black/60 border border-white/10 rounded-2xl px-5 py-4 text-white focus:outline-none focus:border-blue-500/50 transition-all font-bold placeholder:text-slate-800"
                          />
                       </div>
                       <div className="space-y-2">
                          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Reward Share % (Yield)</label>
                          <input 
                             type="number" 
                             id="newNodePercentage"
                             placeholder="100"
                             min="1"
                             max="10000"
                             defaultValue="100"
                             className="w-full bg-black/60 border border-white/10 rounded-2xl px-5 py-4 text-white focus:outline-none focus:border-blue-500/50 transition-all font-mono font-bold placeholder:text-slate-800"
                          />
                       </div>
                       <div className="space-y-2">
                          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Initial AIR Funding</label>
                          <input 
                             type="number" 
                             id="newNodeInitialAir"
                             placeholder="10000"
                             defaultValue="10000"
                             className="w-full bg-black/60 border border-white/10 rounded-2xl px-5 py-4 text-white focus:outline-none focus:border-blue-500/50 transition-all font-mono font-bold placeholder:text-slate-800"
                          />
                       </div>
                       <div className="space-y-2">
                          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Connection Fee (AIR)</label>
                          <input 
                             type="number" 
                             id="newNodeConnectionFee"
                             placeholder="0"
                             min="0"
                             defaultValue="0"
                             className="w-full bg-black/60 border border-white/10 rounded-2xl px-5 py-4 text-white focus:outline-none focus:border-amber-500/50 transition-all font-mono font-bold placeholder:text-slate-800"
                          />
                       </div>
                       <div className="space-y-2">
                          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Deposit Fee (%)</label>
                          <input 
                             type="number" 
                             id="newNodeDepositFee"
                             placeholder="0"
                             min="0"
                             max="100"
                             defaultValue="0"
                             className="w-full bg-black/60 border border-white/10 rounded-2xl px-5 py-4 text-white focus:outline-none focus:border-emerald-500/50 transition-all font-mono font-bold placeholder:text-slate-800"
                          />
                       </div>
                       <div className="space-y-2">
                          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Withdrawal Fee (%)</label>
                          <input 
                             type="number" 
                             id="newNodeWithdrawalFee"
                             placeholder="0"
                             min="0"
                             max="100"
                             defaultValue="0"
                             className="w-full bg-black/60 border border-white/10 rounded-2xl px-5 py-4 text-white focus:outline-none focus:border-rose-500/50 transition-all font-mono font-bold placeholder:text-slate-800"
                          />
                       </div>
                    </div>
                    
                    <div className="flex flex-col sm:flex-row items-center gap-6 pt-6">
                        <button 
                          onClick={() => {
                            const nameEl = document.getElementById('newNodeName') as HTMLInputElement;
                            const percEl = document.getElementById('newNodePercentage') as HTMLInputElement;
                            const airEl = document.getElementById('newNodeInitialAir') as HTMLInputElement;
                            const feeEl = document.getElementById('newNodeConnectionFee') as HTMLInputElement;
                            const depFeeEl = document.getElementById('newNodeDepositFee') as HTMLInputElement;
                            const withFeeEl = document.getElementById('newNodeWithdrawalFee') as HTMLInputElement;
                            if (nameEl && percEl && airEl && feeEl && depFeeEl && withFeeEl) {
                              handleCreateMasterNode(nameEl.value || 'Master Node', Number(percEl.value), Number(airEl.value), Number(feeEl.value), Number(depFeeEl.value), Number(withFeeEl.value));
                            }
                          }}
                          disabled={isCreatingMasterNode || !activeWallet}
                          className="w-full sm:w-auto px-10 py-5 blue-gradient text-white rounded-2xl font-black glow-blue uppercase tracking-widest text-xs transition-all hover:scale-105 active:scale-95 disabled:opacity-50 disabled:grayscale"
                        >
                          {isCreatingMasterNode ? 'LEDGER HANDSHAKE...' : 'DEPLOY TO MAINNET (100 XRP + ~0.00001 XRP)'}
                        </button>
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2 text-[10px] font-bold text-white uppercase tracking-widest">
                            <Rocket size={14} className="text-blue-400" />
                            100 XRP Deployment Fee Inclusion:
                          </div>
                          <div className="flex flex-col gap-0.5 ml-5">
                            <div className="text-[9px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                              <CheckCircle2 size={10} className="text-emerald-500" />
                              10,000,000 AIR Initial Protocol Funding
                            </div>
                            <div className="text-[9px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                              <CheckCircle2 size={10} className="text-emerald-500" />
                              Full Node Wallet Setup & Activation (2 XRP)
                            </div>
                            <div className="text-[9px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                              <CheckCircle2 size={10} className="text-emerald-500" />
                              NFT Identity Minting & Global Registry Sync
                            </div>
                          </div>
                        </div>
                      </div>
                  </div>
                </div>

                <div className="space-y-6">
                   <div className="flex items-center justify-between">
                     <h3 className="text-2xl font-black text-white tracking-tight">Active Infrastructure</h3>
                     <div className="flex items-center gap-4">
                       <div className="relative group hidden sm:block">
                         <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-blue-400 transition-colors" size={14} />
                         <input 
                           type="text"
                           placeholder="FILTER MY NODES..."
                           value={nodeSearchQuery}
                           onChange={(e) => setNodeSearchQuery(e.target.value)}
                           className="bg-black/40 border border-white/10 rounded-xl pl-9 pr-4 py-2 text-[10px] font-bold text-white focus:outline-none focus:border-blue-500/50 w-56 placeholder:text-slate-700 transition-all font-sans"
                         />
                       </div>
                       <span className="px-3 py-1 bg-white/5 rounded-lg border border-white/10 text-[10px] font-bold text-slate-500 uppercase tracking-widest whitespace-nowrap">
                         {masterNodes.filter(n => n.status === 'active').length} Nodes Online
                       </span>
                     </div>
                   </div>

                   {masterNodes.length === 0 ? (
                     <div className="glass-card p-24 text-center flex flex-col items-center border-dashed border-2 border-white/10">
                        <div className="w-20 h-20 rounded-full bg-white/5 flex items-center justify-center text-slate-700 mb-6">
                           <Server size={40} />
                        </div>
                        <p className="text-slate-500 font-bold uppercase tracking-widest text-xs">No local master nodes identified</p>
                        <p className="text-slate-600 text-[10px] mt-2 max-w-xs mx-auto">Your deployed Master Nodes will appear here after deployment finality.</p>
                     </div>
                   ) : (
                     <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {masterNodes.filter(node => {
                          if (!nodeSearchQuery) return true;
                          const q = nodeSearchQuery.toLowerCase();
                          return (
                            node.name.toLowerCase().includes(q) ||
                            node.nodeAddress.toLowerCase().includes(q) ||
                            node.id.toLowerCase().includes(q) ||
                            (node.nftTokenId && node.nftTokenId.toLowerCase().includes(q))
                          );
                        }).map(node => renderMasterNodeCard(node, false))}
                     </div>
                   )}

                   {/* Creator Advantages and Process Documentation */}
                   <div className="mt-12 grid grid-cols-1 xl:grid-cols-3 gap-8">
                      <div className="xl:col-span-2 space-y-8">
                         <div className="glass-card p-8 border-blue-500/10 bg-blue-500/5">
                            <h4 className="text-xl font-black text-white mb-6 flex items-center gap-2">
                               <Shield size={20} className="text-blue-500" />
                               OPERATIONAL ARCHITECTURE: DEPLOYMENT & YIELD
                            </h4>
                            <div className="space-y-8">
                               <div className="flex gap-4">
                                  <div className="w-10 h-10 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center font-black text-sm shrink-0 ring-1 ring-blue-500/40 shadow-[0_0_15px_rgba(59,130,246,0.2)]">1</div>
                                  <div>
                                     <h5 className="text-white font-bold text-sm tracking-tight">On-Chain Initialization (Taxon 3000)</h5>
                                     <p className="text-xs text-slate-400 leading-relaxed mt-1.5">
                                        Your node exists as an independent, non-custodial wallet on the XRP Ledger. Deployment mints a unique Taxon 3000 NFT to serve as its unforgeable identity. A 1 XRP reserve activates the node and establishes the AIR trustline.
                                     </p>
                                  </div>
                               </div>
                               <div className="flex gap-4">
                                  <div className="w-10 h-10 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center font-black text-sm shrink-0 ring-1 ring-blue-500/40 shadow-[0_0_15px_rgba(59,130,246,0.2)]">2</div>
                                  <div>
                                     <h5 className="text-white font-bold text-sm tracking-tight">Dynamic Yield Configuration (Taxon 3004)</h5>
                                     <p className="text-xs text-slate-400 leading-relaxed mt-1.5">
                                        Node Operators can dynamically adjust their Annual Reward Yield curve up to 10000% via the settings menu. Every yield update mints a persistent Taxon 3004 NFT on the XRPL to permanently log the operational parameter change.
                                     </p>
                                  </div>
                               </div>
                               <div className="flex gap-4">
                                  <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-black text-sm shrink-0 ring-1 ring-emerald-500/40 shadow-[0_0_15px_rgba(16,185,129,0.2)]">3</div>
                                  <div>
                                     <h5 className="text-white font-bold text-sm tracking-tight">Direct Monetization (10 XRP Super Boosts)</h5>
                                     <p className="text-xs text-slate-400 leading-relaxed mt-1.5">
                                        Connected miners can choose to supercharge their individual streaming rates by paying a 10 XRP boost fee. This 10 XRP payment is deposited <span className="text-emerald-400 font-bold">directly</span> into the Node's XRPL wallet, creating immediate secondary revenue for the operator.
                                     </p>
                                  </div>
                               </div>
                               <div className="flex gap-4">
                                  <div className="w-10 h-10 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center font-black text-sm shrink-0 ring-1 ring-amber-500/40 shadow-[0_0_15px_rgba(245,158,11,0.2)]">4</div>
                                  <div>
                                     <h5 className="text-white font-bold text-sm tracking-tight">Deep Liquidity Sharing Model</h5>
                                     <p className="text-xs text-slate-400 leading-relaxed mt-1.5">
                                        The global node yield is intelligently split: 50% is divided evenly among all active connected terminals, while the remaining 50% is algorithmically distributed to users based on the percentage of AIR liquidity they inject into the Node's pool.
                                     </p>
                                  </div>
                               </div>
                            </div>
                         </div>

                         <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="glass-card p-6 border-emerald-500/20 bg-emerald-500/5 group hover:bg-emerald-500/10 transition-colors">
                               <div className="w-12 h-12 bg-emerald-500/20 rounded-xl flex items-center justify-center text-emerald-400 mb-5 ring-1 ring-emerald-500/30 group-hover:scale-110 transition-transform shadow-[0_0_20px_rgba(16,185,129,0.2)]">
                                  <TrendingUp size={24} />
                               </div>
                               <h5 className="text-white font-black mb-2 tracking-tight">100% Owner Premium</h5>
                               <p className="text-xs text-slate-400 leading-relaxed">
                                  As the node owner, you automatically receive 100% of the AIR distributed through your infrastructure. This generates massive direct passive income derived from provided liquidity.
                               </p>
                            </div>
                            <div className="glass-card p-6 border-purple-500/20 bg-purple-500/5 group hover:bg-purple-500/10 transition-colors">
                               <div className="w-12 h-12 bg-purple-500/20 rounded-xl flex items-center justify-center text-purple-400 mb-5 ring-1 ring-purple-500/30 group-hover:scale-110 transition-transform shadow-[0_0_20px_rgba(168,85,247,0.2)]">
                                  <Award size={24} />
                               </div>
                               <h5 className="text-white font-black mb-2 tracking-tight">5% Creator Perpetual</h5>
                               <p className="text-xs text-slate-400 leading-relaxed">
                                  The address that officially mints the node NFT receives a permanent 5% royalty on all historical yield, even if the node NFT is eventually sold or transferred on the XRPL DEX.
                               </p>
                            </div>
                         </div>
                      </div>

                      <div className="space-y-6">
                         <div className="glass-card p-6 border-white/10">
                            <h4 className="text-xs font-black text-white mb-6 uppercase tracking-widest text-center">Protocol Advantages</h4>
                            <ul className="space-y-5">
                               <li className="flex gap-4 items-start">
                                  <div className="mt-0.5 shrink-0 w-6 h-6 rounded-full bg-blue-500/20 flex items-center justify-center ring-1 ring-blue-500/40"><Check size={12} className="text-blue-400" /></div>
                                  <div className="text-xs text-slate-400 leading-relaxed"><span className="text-white font-bold block mb-0.5">XRP Revenue Streams</span> Every user boost generates real XRP directly to your core wallet.</div>
                               </li>
                               <li className="flex gap-4 items-start">
                                  <div className="mt-0.5 shrink-0 w-6 h-6 rounded-full bg-blue-500/20 flex items-center justify-center ring-1 ring-blue-500/40"><Check size={12} className="text-blue-400" /></div>
                                  <div className="text-xs text-slate-400 leading-relaxed"><span className="text-white font-bold block mb-0.5">Absolute Custody</span> You hold the ultimate private keys. Start, stop, or drain the liquidity pool instantly.</div>
                               </li>
                               <li className="flex gap-4 items-start">
                                  <div className="mt-0.5 shrink-0 w-6 h-6 rounded-full bg-blue-500/20 flex items-center justify-center ring-1 ring-blue-500/40"><Check size={12} className="text-blue-400" /></div>
                                  <div className="text-xs text-slate-400 leading-relaxed"><span className="text-white font-bold block mb-0.5">Asset Re-sale</span> Mature Master Nodes with high connected volume command massive premiums in the secondary NFT market.</div>
                               </li>
                               <li className="flex gap-4 items-start">
                                  <div className="mt-0.5 shrink-0 w-6 h-6 rounded-full bg-blue-500/20 flex items-center justify-center ring-1 ring-blue-500/40"><Check size={12} className="text-blue-400" /></div>
                                  <div className="text-xs text-slate-400 leading-relaxed"><span className="text-white font-bold block mb-0.5">0% Hosting Fee</span> Unlike legacy cloud mining, XRPL infrastructure requires 0 recurring operating costs beyond baseline liquidity.</div>
                               </li>
                            </ul>
                         </div>

                         <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-500 text-[10px] space-y-3">
                            <div className="flex items-center gap-2 font-black uppercase tracking-widest text-xs">
                               <AlertCircle size={16} />
                               Risk Disclosure
                            </div>
                            <p className="leading-relaxed opacity-90 text-[11px] font-medium">
                               Owner and Creator yields are disbursed programmatically and perpetually. Ensure your node's liquidity reserve is actively maintained. If AIR drops below 1 integer unit, the master node will automatically force-disconnect all streaming terminals to prevent network insolvency.
                            </p>
                         </div>
                      </div>
                   </div>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                <div>
                  <h3 className="text-xl font-black text-white tracking-tight">Node Connections</h3>
                  <p className="text-xs text-slate-500 mt-1 uppercase font-bold tracking-widest">Active reward streams validated via Taxon 3000 NFTs</p>
                </div>

                {activeWallet?.connectedNodes && activeWallet.connectedNodes.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {activeWallet.connectedNodes.map(conn => {
                      const node = globalMasterNodes.find(n => n.id === conn.nodeId) || masterNodes.find(n => n.id === conn.nodeId);
                      if (!node) return null;
                      return (
                        <div key={conn.nodeId} className="glass-card p-6 border-emerald-500/20 relative group">
                          <div className="flex items-start gap-4 mb-4">
                            <div className="w-12 h-12 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400 group-hover:scale-110 transition-transform">
                              <Zap size={24} fill="currentColor" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <h4 className="text-lg font-black text-white truncate uppercase tracking-tight leading-none mb-1">{node.name}</h4>
                              <div className="text-[8px] font-bold text-slate-600 uppercase tracking-widest">NFT: {conn.nftTokenId.slice(0, 12)}...</div>
                            </div>
                          </div>
                          <div className="space-y-3 pt-2 border-t border-white/5">
                            <div className="flex justify-between items-center">
                              <span className="text-[9px] font-bold text-slate-500 uppercase">Yield Status</span>
                              <span className="text-[10px] font-black text-emerald-400 uppercase tracking-widest">Streaming</span>
                            </div>
                            <button 
                              onClick={() => {
                                setConnectedNodeId(node.id);
                                setCurrentPage('master-nodes');
                                setMasterNodeTab('global');
                              }}
                              className="w-full py-2 bg-white/5 hover:bg-white/10 text-white rounded-lg text-[10px] font-black uppercase tracking-widest transition-all"
                            >
                              MANAGE CONNECTION
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <div className="glass-card p-24 text-center border-dashed border-2 border-white/10">
                    <div className="w-20 h-20 bg-white/5 rounded-full flex items-center justify-center mx-auto mb-6 text-slate-700">
                      <Link size={40} />
                    </div>
                    <h4 className="text-xl font-black text-white mb-2 uppercase tracking-widest">No Active Node Links</h4>
                    <p className="text-slate-500 text-sm max-w-sm mx-auto mb-8">
                      You are not currently streaming rewards from any Master Nodes. Browse the Global Discovery to establish new on-chain connections.
                    </p>
                    <button 
                      onClick={() => setMasterNodeTab('global')}
                      className="px-8 py-3 bg-blue-500 text-white rounded-xl font-black glow-blue uppercase tracking-widest text-xs"
                    >
                      BROWSE ECOSYSTEM
                    </button>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}

        {/* Global Miners Page */}
        {currentPage === 'global-miners' && (
          <motion.div 
            key="global-miners"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="space-y-8"
          >
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
              <div>
                <h2 className="text-3xl font-black text-white tracking-tight flex items-center gap-3 uppercase">
                  <Users className="text-amber-500" />
                  Global Miners
                </h2>
                <p className="text-slate-500 mt-1 uppercase tracking-widest text-[10px] font-bold opacity-70">
                  Network participants scanned via Taxon & Account ID verification
                </p>
              </div>
              <div className="flex items-center gap-3 w-full sm:w-auto">
                <div className="relative flex-1 sm:flex-none">
                  <input 
                    type="text"
                    placeholder="Search Wallets..."
                    value={globalParticipantSearchQuery}
                    onChange={(e) => setGlobalParticipantSearchQuery(e.target.value)}
                    className="w-full sm:w-64 pl-10 pr-4 py-3 rounded-xl bg-white/5 border border-white/10 text-sm text-white focus:outline-none focus:border-amber-500/50 transition-all font-mono"
                  />
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                </div>
                <button 
                  onClick={fetchGlobalMiners}
                  disabled={isFetchingGlobalParticipants}
                  className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-500 hover:bg-amber-500/20 transition-all group"
                  title="Rescan Network"
                >
                  <RefreshCw size={20} className={cn(isFetchingGlobalParticipants ? "animate-spin" : "group-hover:rotate-180 transition-transform duration-500")} />
                </button>
              </div>
            </div>

            {/* Quick Stats Banner */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="glass-card p-6 border-amber-500/20 bg-amber-500/5 relative overflow-hidden group">
                 <div className="absolute top-0 right-0 p-3 opacity-10 group-hover:scale-125 transition-transform"><Users size={40} /></div>
                 <div className="text-xs font-bold text-amber-500/70 uppercase tracking-widest mb-1">Total Wallets Scanned</div>
                 <div className="text-3xl font-black text-white leading-none">{mergedParticipants.length}</div>
                 <div className="text-[8px] font-bold text-slate-500 mt-2 uppercase">Identified via Taxon Scan</div>
              </div>
              <div className="glass-card p-6 border-blue-500/20 bg-blue-500/5 relative overflow-hidden group">
                 <div className="absolute top-0 right-0 p-3 opacity-10 group-hover:scale-125 transition-transform"><HardDrive size={40} /></div>
                 <div className="text-xs font-bold text-blue-500/70 uppercase tracking-widest mb-1">Hybrid Participation</div>
                 <div className="text-3xl font-black text-white leading-none">
                   {mergedParticipants.filter(p => (p.platformMiners > 0 || p.oracleMiners > 0) && p.masterNodes > 0).length}
                 </div>
                 <div className="text-[8px] font-bold text-slate-500 mt-2 uppercase font-mono">Miner + Node Holders</div>
              </div>
              <div data-air="" className="glass-card p-6 border-emerald-500/20 bg-emerald-500/5 relative overflow-hidden group">
                 <div className="absolute top-0 right-0 p-3 opacity-10 group-hover:scale-125 transition-transform"><Coins size={40} /></div>
                 <div className="text-xs font-bold text-emerald-500/70 uppercase tracking-widest mb-1">Circulating AIR (Scanned)</div>
                 <div className="text-3xl font-black text-white leading-none">
                   {mergedParticipants.reduce((acc, p) => acc + Number(p.airBalance), 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                 </div>
                 <div className="text-[8px] font-bold text-slate-500 mt-2 uppercase">Total Distributed Rewards</div>
              </div>
              <div className="glass-card p-6 border-purple-500/20 bg-purple-500/5 relative overflow-hidden group">
                 <div className="absolute top-0 right-0 p-3 opacity-10 group-hover:scale-125 transition-transform"><Database size={40} /></div>
                 <div className="text-xs font-bold text-purple-500/70 uppercase tracking-widest mb-1">Infrastructure Load</div>
                 <div className="text-3xl font-black text-white leading-none">
                  {(mergedParticipants.reduce((acc, p) => acc + p.platformMiners + p.oracleMiners + p.masterNodes, 0)).toLocaleString()}
                 </div>
                 <div className="text-[8px] font-bold text-slate-500 mt-2 uppercase">Total Units Verified</div>
              </div>
            </div>

            {isFetchingGlobalParticipants ? (
              <div className="flex flex-col items-center justify-center py-32 space-y-6">
                <div className="w-16 h-16 border-4 border-amber-500/20 border-t-amber-500 rounded-full animate-spin" />
                <div className="text-center space-y-2">
                  <h3 className="text-xl font-black text-white uppercase tracking-widest">Network Discovery In Progress</h3>
                  <p className="text-slate-500 text-sm font-mono animate-pulse">Scanning XRPL Transactions & Taxon 1000/2000/3000 Inventories...</p>
                </div>
              </div>
            ) : (
              <div className="glass-card overflow-hidden border-white/10 shadow-2xl">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-white/5 border-b border-white/10">
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-widest">Participant Address</th>
                        <th data-air="" className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-widest text-center">AIR Balance</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-widest text-center">Platform</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-widest text-center">Oracle</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-widest text-center">Nodes</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-widest text-center">Total NFTs</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-widest text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {mergedParticipants
                        .filter(p => p.address.toLowerCase().includes(globalParticipantSearchQuery.toLowerCase()))
                        .map((p, idx) => (
                          <tr key={p.address} className="hover:bg-white/[0.02] transition-colors group">
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <div className={cn(
                                  "w-8 h-8 rounded-lg flex items-center justify-center font-black text-[10px] shadow-lg",
                                  wallets.some(w => w.address === p.address) ? "bg-amber-500 text-black" : "bg-white/10 text-slate-400"
                                )}>
                                  {idx + 1}
                                </div>
                                <div className="space-y-0.5">
                                  <div className="font-mono text-xs text-white flex items-center gap-2">
                                    {p.address}
                                    {wallets.some(w => w.address === p.address) && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-500 text-black text-[8px] font-black uppercase">YOU</span>
                                    )}
                                    {((p.platformMiners > 0 || p.oracleMiners > 0) && p.masterNodes > 0) && (
                                      <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400 border border-blue-500/30 text-[8px] font-black uppercase flex items-center gap-1">
                                        <ShieldCheck size={10} /> HYBRID
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] font-bold text-slate-600 uppercase tracking-tighter flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                    Active on Decentralized Ledger
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-6 py-4 text-center">
                              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                <Coins size={12} fill="currentColor" />
                                <span className="font-mono font-black text-sm">{Number(p.airBalance).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                              </div>
                            </td>
                            <td className="px-6 py-4 text-center">
                               <div className="text-white font-black">{p.platformMiners}</div>
                            </td>
                            <td className="px-6 py-4 text-center text-blue-400 font-black">
                               {p.oracleMiners}
                            </td>
                            <td className="px-6 py-4 text-center text-purple-400 font-black">
                               {p.masterNodes}
                            </td>
                            <td className="px-6 py-4 text-center">
                               <span className="px-2 py-1 rounded bg-white/5 text-slate-400 text-xs font-bold border border-white/10">
                                 {p.totalNfts}
                               </span>
                            </td>
                            <td className="px-6 py-4 text-right">
                              <a 
                                href={`https://xrpscan.com/account/${p.address}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center p-2 rounded-lg bg-white/5 text-slate-500 hover:text-white hover:bg-white/10 transition-all"
                                title="View on XRPSCAN"
                              >
                                <ExternalLink size={16} />
                              </a>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  {globalParticipants.length === 0 && (
                     <div className="p-20 text-center space-y-4">
                        <div className="w-16 h-16 bg-white/5 rounded-2xl flex items-center justify-center mx-auto text-slate-600">
                           <Users size={32} />
                        </div>
                        <p className="text-slate-500 text-sm font-bold uppercase tracking-widest">No participants discovered yet. Run a network scan.</p>
                     </div>
                  )}
                </div>
              </div>
            )}
          </motion.div>
        )}

        {/* Air Nodes Page */}
        {currentPage === 'air-nodes' && IS_LUMA && <XrplOnly feature="Air Nodes" />}
        {currentPage === 'air-nodes' && !IS_LUMA && (
          <motion.div 
            key="air-nodes"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="space-y-8"
          >
            <div>
              <h2 className="text-3xl font-black text-white tracking-tight">Air Nodes</h2>
              <p className="text-slate-500 mt-1">Purchase and manage Air Nodes to boost your fleet's hash power.</p>
            </div>

            <div className="glass-card p-6 border-emerald-500/20 bg-emerald-500/5 flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 flex items-center justify-center text-emerald-400">
                  <ShieldCheck size={24} />
                </div>
                <div>
                  <h3 className="text-white font-bold">AIR Issuer Address</h3>
                  <p className="text-slate-400 text-xs font-mono">{AIR_ISSUER}</p>
                </div>
              </div>
              <div className="text-right">
                <h3 className="text-slate-400 text-xs font-bold mb-1 uppercase tracking-widest">Fee Wallet AIR Balance</h3>
                <p className="text-2xl font-black text-emerald-400">{Number(feeWalletAirBalance).toLocaleString(undefined, { maximumFractionDigits: 2 })} AIR</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="glass-card p-6 border-blue-500/20 relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-br from-blue-500/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="flex justify-between items-start mb-4 relative">
                  <div className="w-12 h-12 rounded-2xl bg-blue-500/20 flex items-center justify-center text-blue-400">
                    <Server size={24} />
                  </div>
                  <div className="text-right">
                    <div className="text-3xl font-black text-white">{activeWallet?.airNodes || 0}</div>
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-widest">Active Nodes</div>
                  </div>
                </div>
                <div className="text-sm text-slate-400">
                  Each node provides a <span className="text-blue-400 font-bold">+10 Mbps</span> boost to your total hash power.
                </div>
              </div>

              <div className="glass-card p-6 border-emerald-500/20 relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="flex justify-between items-start mb-4 relative">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 flex items-center justify-center text-emerald-400">
                    <Coins size={24} />
                  </div>
                  <div className="text-right">
                    <div className="text-3xl font-black text-white">{activeWallet?.airBalance ? Number(activeWallet.airBalance).toLocaleString(undefined, { maximumFractionDigits: 0 }) : '0'}</div>
                    <div data-air="" className="text-xs font-bold text-slate-500 uppercase tracking-widest">AIR Balance</div>
                  </div>
                </div>
                <div className="text-sm text-slate-400">
                  Every 10,000 AIR provides a <span className="text-emerald-400 font-bold">+0.10 Mbps</span> boost.
                </div>
              </div>

              <div className="glass-card p-6 border-purple-500/20 relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-br from-purple-500/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="flex justify-between items-start mb-4 relative">
                  <div className="w-12 h-12 rounded-2xl bg-purple-500/20 flex items-center justify-center text-purple-400">
                    <Zap size={24} />
                  </div>
                  <div className="text-right">
                    <div className="text-3xl font-black text-white">+{walletBoostSum.toFixed(2)}</div>
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-widest">Total Boost (Mbps)</div>
                  </div>
                </div>
                <div className="text-sm text-slate-400">
                  Combined boost applied to each of your active miners.
                </div>
              </div>

              <div className="glass-card p-6 border-amber-500/20 relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-br from-amber-500/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="flex justify-between items-start mb-4 relative">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/20 flex items-center justify-center text-amber-400">
                    <Activity size={24} />
                  </div>
                  <div className="text-right">
                    <div className="text-3xl font-black text-white">
                      {miners.filter(m => m.minerType === 'air-node' && m.walletAddress === activeWallet?.address).reduce((acc, m) => acc + (m.lifetimeAir || 0), 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                    </div>
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-widest">Total AIR Earned</div>
                  </div>
                </div>
                <div className="text-sm text-slate-400">
                  Total AIR earned across all your active Air Nodes.
                </div>
              </div>
            </div>

            <div className="glass-card p-8 border-white/10">
              <div className="flex flex-col md:flex-row gap-8 items-center">
                <div className="flex-1 space-y-4">
                  <h3 className="text-2xl font-black text-white">Purchase Air Node</h3>
                  <p className="text-slate-400">
                    Acquire a dedicated Air Node to permanently increase your mining capabilities. 
                    Each node costs <span className="text-white font-bold">10 XRP</span>. The fee wallet burns <span className="text-blue-400 font-bold">100,000 AIR</span> to the issuer.
                  </p>
                  <p className="text-slate-400">
                    When you purchase an Air Node, an NFT is minted to your wallet. This node adds <span className="text-blue-400 font-bold">10 Mbps</span> to your hash power and earns back 100% of the burned AIR (<span className="text-emerald-400 font-bold">100,000 AIR</span>) over 365 days (50% APY). Plus, your new node starts with <span className="text-amber-400 font-bold">24 hours of Turbo Mode</span>!
                  </p>
                  <div className="flex items-center gap-4 text-sm flex-wrap">
                    <div className="flex items-center gap-2 text-slate-300">
                      <CheckCircle2 size={16} className="text-emerald-400" />
                      Permanent 10 Mbps Boost
                    </div>
                    <div className="flex items-center gap-2 text-slate-300">
                      <CheckCircle2 size={16} className="text-emerald-400" />
                      Earn 100,000 AIR
                    </div>
                    <div className="flex items-center gap-2 text-slate-300">
                      <CheckCircle2 size={16} className="text-emerald-400" />
                      NFT Ownership
                    </div>
                  </div>
                </div>
                <div className="w-full md:w-auto shrink-0">
                  <div className="p-6 bg-white/5 rounded-2xl border border-white/10 text-center min-w-[280px]">
                    <div className="text-sm font-bold text-slate-500 uppercase tracking-widest mb-2">Node Price</div>
                    <div className="text-4xl font-black text-white mb-2">10 <span className="text-xl text-slate-400">XRP</span></div>
                    <div className="text-sm font-bold text-slate-400 mb-6">+ {MINER_SERVICE_FEE_XRP} XRP / 24 Hours</div>
                    <button 
                      onClick={() => purchaseAirNode()}
                      disabled={!activeWallet || !activeWallet.balance || Number(activeWallet.balance) < 10}
                      className="w-full py-4 blue-gradient text-white rounded-xl font-black glow-blue disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                    >
                      {!activeWallet ? 'CONNECT WALLET' : (!activeWallet.balance || Number(activeWallet.balance) < 10) ? 'INSUFFICIENT XRP' : 'BUY AIR NODE'}
                    </button>
                    <div className="mt-4 text-xs text-slate-500">
                      10 XRP fee
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* My Air Nodes List */}
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <h3 className="text-xl font-black text-white">My Air Nodes</h3>
                  <div className="text-sm text-slate-400 font-bold">
                    {miners.filter(m => m.minerType === 'air-node' && m.walletAddress === activeWallet?.address).length} Nodes
                  </div>
                </div>
                {miners.filter(m => m.minerType === 'air-node' && m.walletAddress === activeWallet?.address).length > 0 && (
                  <button 
                    onClick={() => openCollectAllModal('air-node')}
                    className="px-4 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20 transition-all font-bold text-xs flex items-center gap-2"
                    title="Collect All Air Nodes"
                  >
                    <Coins size={14} />
                    COLLECT ALL
                  </button>
                )}
              </div>
              
              {miners.filter(m => m.minerType === 'air-node' && m.walletAddress === activeWallet?.address).length === 0 ? (
                <div className="glass-card p-12 text-center flex flex-col items-center">
                  <div className="w-16 h-16 rounded-2xl bg-white/5 flex items-center justify-center text-slate-600 mb-4">
                    <Server size={32} />
                  </div>
                  <h3 className="text-lg font-bold text-white mb-2">No Air Nodes Found</h3>
                  <p className="text-slate-500 max-w-sm">
                    Purchase your first Air Node to permanently boost your hash rate and start earning AIR.
                  </p>
                </div>
              ) : (
                <div className={cn(
                  "gap-6",
                  viewMode === 'grid-2' ? "grid grid-cols-1 md:grid-cols-2 gap-6" :
                  viewMode === 'grid-3' ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" :
                  viewMode === 'grid-4' ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6" :
                  "flex flex-col gap-6"
                )}>
                  {miners.filter(m => m.minerType === 'air-node' && m.walletAddress === activeWallet?.address).map(miner => renderMinerCard(miner))}
                </div>
              )}
            </div>
          </motion.div>
        )}
        </AnimatePresence>

        {currentPage === 'xrpx-vault' && IS_LUMA && <XrplOnly feature="XRPX Vault" />}
        {/* Persistent XRPX Vault */}
        {!IS_LUMA && (
        <div 
          className={cn(
            "space-y-8 h-full flex flex-col transition-all duration-300",
            currentPage === 'xrpx-vault' 
              ? "opacity-100 relative z-10" 
              : "opacity-0 absolute pointer-events-none -z-10 h-0 overflow-hidden"
          )}
        >
          <div>
            <h2 className="text-3xl font-black text-white tracking-tight">XRPX Vault</h2>
            <p className="text-slate-500 mt-1">Securely manage your XRPX assets.</p>
          </div>

          <div className="glass-card p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-xl font-black text-white">XRPX Vault</h3>
              <p className="text-sm text-slate-400">The vault is a separate app, shown below.</p>
            </div>
            <a href="https://my-google-ai-studio-applet-859357043486.us-west1.run.app/" target="_blank" rel="noreferrer" className="btn-gradient">Open in new tab</a>
          </div>
          <div className="glass-card min-h-[calc(100vh-12rem)] overflow-hidden rounded-2xl border border-white/10 relative">
            <iframe 
              src="https://my-google-ai-studio-applet-859357043486.us-west1.run.app/" 
              className="absolute inset-0 w-full h-full border-0"
              title="XRPX Vault"
              allow="clipboard-write"
            />
          </div>
        </div>
        )}
      </main>

      {/* Convert Miners Modal */}
      {showConvertModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="bg-gray-900 border border-gray-800 rounded-xl max-w-2xl w-full p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                <Cpu className="w-6 h-6 text-purple-400" />
                Convert Platform Miners
              </h2>
              <button 
                onClick={() => setShowConvertModal(false)}
                className="text-gray-400 hover:text-white transition-colors"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="bg-purple-900/20 border border-purple-500/30 rounded-lg p-4 mb-6">
              <p className="text-purple-200 text-sm">
                Select 10 or more Platform Miners to convert into a single, powerful Oracle Miner. 
                Oracle Miners have a base speed of 100 Mbps and earn more rewards.
              </p>
            </div>

            <div className="mb-4 flex justify-between items-center">
              <span className="text-gray-300">
                Selected: <span className={selectedMinersToConvert.length >= 10 ? 'text-green-400 font-bold' : 'text-yellow-400 font-bold'}>{selectedMinersToConvert.length}</span> / 10+
              </span>
              <button
                onClick={() => {
                  const regularMiners = miners.filter(m => m.minerType !== 'oracle' && activeWalletIndex !== null && m.walletAddress === wallets[activeWalletIndex].address);
                  if (selectedMinersToConvert.length === regularMiners.length) {
                    setSelectedMinersToConvert([]);
                  } else {
                    setSelectedMinersToConvert(regularMiners.map(m => m.id));
                  }
                }}
                className="text-sm text-blue-400 hover:text-blue-300"
              >
                {selectedMinersToConvert.length === miners.filter(m => m.minerType !== 'oracle' && activeWalletIndex !== null && m.walletAddress === wallets[activeWalletIndex].address).length ? 'Deselect All' : 'Select All'}
              </button>
            </div>

            <div className="space-y-2 mb-6 max-h-[40vh] overflow-y-auto pr-2 custom-scrollbar">
              {miners.filter(m => m.minerType !== 'oracle' && activeWalletIndex !== null && m.walletAddress === wallets[activeWalletIndex].address).map(miner => (
                <div 
                  key={miner.id}
                  onClick={() => {
                    setSelectedMinersToConvert(prev => 
                      prev.includes(miner.id) 
                        ? prev.filter(id => id !== miner.id)
                        : [...prev, miner.id]
                    );
                  }}
                  className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-colors ${
                    selectedMinersToConvert.includes(miner.id)
                      ? 'bg-blue-900/30 border-blue-500'
                      : 'bg-gray-800/50 border-gray-700 hover:border-gray-600'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-5 h-5 rounded border flex items-center justify-center ${
                      selectedMinersToConvert.includes(miner.id) ? 'bg-blue-500 border-blue-500' : 'border-gray-500'
                    }`}>
                      {selectedMinersToConvert.includes(miner.id) && <Check className="w-3 h-3 text-white" />}
                    </div>
                    <div>
                      <div className="font-medium text-white flex items-center gap-2">
                        {miner.name}
                        {miner.isFavorite && <Star className="w-3 h-3 text-yellow-500 fill-yellow-500" />}
                      </div>
                      <div className="text-xs text-gray-400">
                        Total Speed: {(10 + miner.boostLevel + networkBonus).toFixed(1)} Mbps
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {miner.boostLevel > 0 && (
                      <span className="bg-yellow-500/20 text-yellow-400 text-xs px-2 py-1 rounded-full flex items-center gap-1">
                        <Zap className="w-3 h-3" />
                        +{miner.boostLevel} Boosts
                      </span>
                    )}
                    {miner.turboUntil && miner.turboUntil > Date.now() && (
                      <span className="bg-red-500/20 text-red-400 text-xs px-2 py-1 rounded-full flex items-center gap-1">
                        <Rocket className="w-3 h-3" />
                        Turbo
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setShowConvertModal(false)}
                className="flex-1 px-4 py-3 bg-gray-800 hover:bg-gray-700 text-white rounded-lg font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => executeConvertMiners(false)}
                disabled={selectedMinersToConvert.length < 10}
                className="flex-1 px-4 py-3 bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                <Cpu className="w-5 h-5" />
                Convert {selectedMinersToConvert.length} Miners
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Convert Confirm Modal */}
      {showConvertConfirm && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="bg-gray-900 border border-purple-500/30 rounded-2xl max-w-md w-full p-6 shadow-2xl shadow-purple-500/20">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-black text-white flex items-center gap-2">
                <Flame className="w-6 h-6 text-orange-500" />
                Confirm Conversion
              </h2>
              <button 
                onClick={() => setShowConvertConfirm(false)}
                className="text-gray-400 hover:text-white transition-colors"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            
            <div className="space-y-4 mb-8">
              <p className="text-gray-300 text-lg text-center">
                You are about to burn <span className="text-orange-400 font-bold">{selectedMinersToConvert.length} Platform Miner NFTs</span> to get <span className="text-purple-400 font-bold">1 Oracle Miner NFT</span>.
              </p>
              <p className="text-red-400 text-sm text-center font-bold bg-red-500/10 p-3 rounded-lg border border-red-500/20">
                WARNING: This action is irreversible. The Platform Miner NFTs will be permanently destroyed on the XRPL.
              </p>
            </div>

            <div className="flex gap-3">
              <button 
                onClick={() => setShowConvertConfirm(false)}
                className="flex-1 py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-all"
              >
                CANCEL
              </button>
              <button 
                onClick={() => executeConvertMiners(true)}
                className="flex-1 py-4 bg-gradient-to-r from-orange-500 to-red-500 text-white rounded-2xl font-black shadow-xl shadow-orange-500/20 hover:scale-[1.02] transition-transform flex items-center justify-center gap-2"
              >
                <Flame className="w-5 h-5" />
                BURN & CONVERT
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Turbo Modal */}
      <AnimatePresence>
        {showTurboModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowTurboModal(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-md glass-card p-8 border-amber-500/30 overflow-hidden"
            >
              <div className="absolute -right-20 -top-20 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl" />
              
              <div className="relative text-center">
                <div className="w-20 h-20 mx-auto bg-gradient-to-br from-amber-500 to-orange-400 rounded-full flex items-center justify-center mb-6 shadow-[0_0_30px_rgba(245,158,11,0.4)]">
                  <Zap size={40} className="text-white" />
                </div>
                
                <h3 className="text-2xl font-black text-white tracking-tight mb-2">GLOBAL TURBO MODE</h3>
                <p className="text-sm text-slate-400 mb-6">
                  Activate Global Turbo Mode to provide a massive +100 Mbps boost to your entire mining fleet's hash rate for 1 hour!
                  You can also purchase a 24-hour Turbo boost for 10 XRP per individual miner.
                </p>

                <div className="bg-white/5 border border-white/10 rounded-2xl p-6 mb-8 text-left space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Status</span>
                    {airBoost.active ? (
                      <span className="text-xs font-black text-amber-400 uppercase tracking-widest animate-pulse">Active</span>
                    ) : (
                      <span className="text-xs font-black text-slate-500 uppercase tracking-widest">Inactive</span>
                    )}
                  </div>
                  
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Current Bonus</span>
                    <span className="text-sm font-black text-white">
                      {airBoost.active ? `+${airBoost.bonusMbps} Mbps` : '0 Mbps'}
                    </span>
                  </div>

                  {airBoost.active && airBoost.expiresAt && (
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Time Remaining</span>
                      <span className="text-sm font-black text-amber-400">
                        {(() => {
                          const timeLeft = Math.max(0, airBoost.expiresAt - Date.now());
                          const h = Math.floor(timeLeft / 3600000);
                          const m = Math.floor((timeLeft % 3600000) / 60000);
                          const s = Math.floor((timeLeft % 60000) / 1000);
                          return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
                        })()}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex gap-4">
                  <button
                    onClick={() => setShowTurboModal(false)}
                    className="flex-1 py-4 rounded-2xl bg-white/5 text-white font-bold hover:bg-white/10 transition-colors"
                  >
                    CLOSE
                  </button>
                  <button
                    onClick={purchaseGlobalTurbo}
                    disabled={airBoost.active}
                    className={cn(
                      "flex-1 py-4 rounded-2xl font-black shadow-[0_0_20px_rgba(245,158,11,0.4)] transition-all",
                      airBoost.active 
                        ? "bg-amber-500/20 text-amber-400 cursor-not-allowed" 
                        : "bg-gradient-to-r from-amber-500 to-orange-500 text-white hover:opacity-90"
                    )}
                  >
                    {airBoost.active ? 'ACTIVE' : `ACTIVATE (${TURBO_PRICE_XRP} XRP)`}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Nitro Modal */}
      <AnimatePresence>
        {showNitroModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowNitroModal(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-md glass-card p-8 border-purple-500/30 overflow-hidden"
            >
              <div className="absolute -right-20 -top-20 w-64 h-64 bg-purple-500/10 rounded-full blur-3xl" />
              
              <div className="relative text-center">
                <div className="w-20 h-20 mx-auto bg-gradient-to-br from-purple-500 to-fuchsia-400 rounded-full flex items-center justify-center mb-6 shadow-[0_0_30px_rgba(168,85,247,0.4)]">
                  <Zap size={40} className="text-white" />
                </div>
                
                <h3 className="text-2xl font-black text-white tracking-tight mb-2">GLOBAL NITRO MODE</h3>
                <p className="text-sm text-slate-400 mb-6">
                  Activate Global Nitro Mode to provide a randomized +1 to +250 Mbps boost to your entire mining fleet's hash rate for 1 hour!
                  You can also purchase a 24-hour Nitro boost for 10 XRP per individual miner.
                </p>

                <div className="bg-white/5 border border-white/10 rounded-2xl p-6 mb-8 text-left space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Status</span>
                    {nitroBoost.active ? (
                      <span className="text-xs font-black text-purple-400 uppercase tracking-widest animate-pulse">Active</span>
                    ) : (
                      <span className="text-xs font-black text-slate-500 uppercase tracking-widest">Inactive</span>
                    )}
                  </div>
                  
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Current Bonus</span>
                    <span className="text-sm font-black text-white">
                      {nitroBoost.active ? `+${nitroBoost.bonusMbps} Mbps` : '0 Mbps'}
                    </span>
                  </div>

                  {nitroBoost.active && nitroBoost.expiresAt && (
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Time Remaining</span>
                      <span className="text-sm font-black text-purple-400">
                        {(() => {
                          const timeLeft = Math.max(0, nitroBoost.expiresAt - Date.now());
                          const h = Math.floor(timeLeft / 3600000);
                          const m = Math.floor((timeLeft % 3600000) / 60000);
                          const s = Math.floor((timeLeft % 60000) / 1000);
                          return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
                        })()}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex gap-4">
                  <button
                    onClick={() => setShowNitroModal(false)}
                    className="flex-1 py-4 rounded-2xl bg-white/5 text-white font-bold hover:bg-white/10 transition-colors"
                  >
                    CLOSE
                  </button>
                  <button
                    onClick={purchaseGlobalNitro}
                    disabled={nitroBoost.active}
                    className={cn(
                      "flex-1 py-4 rounded-2xl font-black shadow-[0_0_20px_rgba(168,85,247,0.4)] transition-all",
                      nitroBoost.active 
                        ? "bg-purple-500/20 text-purple-400 cursor-not-allowed" 
                        : "bg-gradient-to-r from-purple-500 to-fuchsia-500 text-white hover:opacity-90"
                    )}
                  >
                    {nitroBoost.active ? 'ACTIVE' : `ACTIVATE (${NITRO_PRICE_XRP} XRP)`}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Claim AIR Modal */}
      <AnimatePresence>
        {showClaimModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowClaimModal(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-md glass-card p-8 border-teal-500/30 overflow-hidden"
            >
              <div className="absolute -right-20 -top-20 w-64 h-64 bg-teal-500/10 rounded-full blur-3xl" />
              
              <div className="relative text-center">
                <div className="w-20 h-20 mx-auto bg-gradient-to-br from-teal-500 to-emerald-400 rounded-full flex items-center justify-center mb-6 shadow-[0_0_30px_rgba(20,184,166,0.4)]">
                  <Coins size={40} className="text-white" />
                </div>
                
                <h3 className="text-2xl font-black text-white tracking-tight mb-2">Claim 10,000 AIR</h3>
                <p className="text-sm text-slate-400 mb-8">
                  You are eligible to claim a one-time airdrop of 10,000 AIR coins. 
                </p>

                <button
                  onClick={collectAir}
                  className="w-full py-4 rounded-2xl bg-gradient-to-r from-teal-500 to-emerald-400 text-white font-black shadow-[0_0_20px_rgba(20,184,166,0.4)] hover:scale-[1.02] transition-transform flex items-center justify-center gap-2"
                >
                  <Coins size={20} />
                  FREE COLLECT 10,000 AIR
                </button>

                <button
                  onClick={() => setShowClaimModal(false)}
                  className="mt-4 text-xs font-bold text-slate-500 hover:text-slate-300 transition-colors uppercase tracking-widest"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Sell Back Confirmation Modal */}
      <AnimatePresence>
        {showSellBackConfirm && sellBackMinerId && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-6 sm:p-8 text-center border-red-500/30 max-h-[90vh] overflow-y-auto"
            >
              <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-2xl bg-red-500/10 flex items-center justify-center text-red-400 mx-auto mb-4 sm:mb-6">
                <Flame size={24} className="sm:w-8 sm:h-8" />
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-white mb-2 tracking-tight">
                Sell Back Air Node
              </h2>
              <p className="text-slate-400 mb-6">
                You are about to burn this Air Node NFT and receive <span className="text-emerald-400 font-bold">50,000 AIR</span> from the fee wallet to your connected wallet. This action cannot be undone.
              </p>
              
              <div className="flex flex-col gap-3">
                <button 
                  onClick={async () => {
                    setShowSellBackConfirm(false);
                    if (activeWalletIndex === null) return;
                    
                    setTxModal({ isOpen: true, status: 'processing', message: 'Processing sell back...' });
                    
                    try {
                      const client = new Client("wss://s.altnet.rippletest.net:51233");
                      await client.connect();
                      
                      const wallet = Wallet.fromSeed(wallets[activeWalletIndex].seed);
                      
                      const miner = miners.find(m => m.id === sellBackMinerId);
                      if (!miner || !miner.nftTokenId) throw new Error("Miner or NFT Token ID not found");
                      
                      // 1. Burn the NFT
                      const burnTx: any = {
                        TransactionType: "NFTokenBurn",
                        Account: wallet.address,
                        NFTokenID: miner.nftTokenId
                      };
                      
                      const preparedBurn = await client.autofill(burnTx);
                      const signedBurn = wallet.sign(preparedBurn);
                      const burnResult = await client.submitAndWait(signedBurn.tx_blob);
                      
                      if ((burnResult.result.meta as any).TransactionResult !== "tesSUCCESS") {
                        throw new Error(`Failed to burn NFT: ${(burnResult.result.meta as any).TransactionResult}`);
                      }
                      
                      // 2. Send 50,000 AIR from fee wallet to user wallet
                      const feeWallet = feeSigner();
                      const airPaymentTx: any = {
                        TransactionType: "Payment",
                        Account: feeWallet.address,
                        Destination: wallet.address,
                        Amount: {
                          currency: AIR_CURRENCY,
                          issuer: AIR_ISSUER,
                          value: "50000"
                        }
                      };
                      const preparedAirPayment = await client.autofill(airPaymentTx);
                      const signedAirPayment = feeWallet.sign(preparedAirPayment);
                      const airPaymentResult = await client.submitAndWait(signedAirPayment.tx_blob);
                      
                      if ((airPaymentResult.result.meta as any).TransactionResult !== "tesSUCCESS") {
                        throw new Error(`Failed to send AIR: ${(airPaymentResult.result.meta as any).TransactionResult}`);
                      }
                      
                      // 3. Remove miner from state
                      setMiners(prev => prev.filter(m => m.id !== sellBackMinerId));
                      
                      setTxModal({ 
                        isOpen: true, 
                        status: 'success', 
                        message: `Successfully sold back Air Node for 50,000 AIR!`,
                        txHash: burnResult.result.hash
                      });
                      
                      refreshBalance(activeWalletIndex);
                    } catch (err: any) {
                      console.error(err);
                      setTxModal({ isOpen: true, status: 'error', message: err.message || 'Failed to sell back Air Node' });
                    }
                  }}
                  className="w-full py-3 sm:py-4 rounded-xl bg-red-500 hover:bg-red-600 text-white font-bold transition-colors shadow-lg shadow-red-500/20"
                >
                  CONFIRM SELL BACK
                </button>
                <button 
                  onClick={() => {
                    setShowSellBackConfirm(false);
                    setSellBackMinerId(null);
                  }}
                  className="w-full py-3 sm:py-4 rounded-xl bg-white/5 hover:bg-white/10 text-white font-bold transition-colors"
                >
                  CANCEL
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Purchase Confirmation Modal */}
      <AnimatePresence>
        {showPurchaseConfirm && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-6 sm:p-8 text-center border-blue-500/30 max-h-[90vh] overflow-y-auto"
            >
              <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-2xl bg-blue-500/10 flex items-center justify-center text-blue-400 mx-auto mb-4 sm:mb-6">
                <HardDrive size={24} className="sm:w-8 sm:h-8" />
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-white mb-2 tracking-tight">
                {activeWalletIndex !== null && !hasClaimedFreeMiner && minerTab === 'platform' ? 'Claim Free Miner' : 'Configure Purchase'}
              </h2>
              <p className="text-slate-400 mb-6">
                {activeWalletIndex !== null && !hasClaimedFreeMiner && minerTab === 'platform' ? (
                  <>You are about to claim your <span className="text-white font-bold">Free Miner</span>.</>
                ) : (
                  <>Customize your {minerTab === 'oracle' ? 'Oracle Miner' : 'miner'} order below.</>
                )}
              </p>

              <div className="space-y-4 mb-6 text-left">
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Miner Name (Optional)</label>
                  <input
                    type="text"
                    value={purchaseMinerName}
                    onChange={(e) => setPurchaseMinerName(e.target.value)}
                    placeholder={minerTab === 'oracle' ? "e.g. Oracle Node" : "e.g. Alpha Node"}
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-600 focus:outline-none focus:border-blue-500/50 transition-colors"
                  />
                </div>

                {(activeWalletIndex !== null && !hasClaimedFreeMiner && minerTab === 'platform' ? false : true) && (
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Quantity</label>
                    <div className="flex items-center gap-4 bg-white/5 border border-white/10 rounded-xl p-2">
                      <button 
                        onClick={() => setPurchaseQuantity(Math.max(1, (typeof purchaseQuantity === 'number' ? purchaseQuantity : 1) - 1))}
                        className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-white hover:bg-white/10 transition-colors"
                      >
                        -
                      </button>
                      <input
                        type="number"
                        min="1"
                        value={purchaseQuantity}
                        onChange={(e) => {
                          const val = parseInt(e.target.value);
                          if (!isNaN(val) && val >= 1) {
                            setPurchaseQuantity(val);
                          } else if (e.target.value === '') {
                            setPurchaseQuantity('');
                          }
                        }}
                        onBlur={() => {
                          if (purchaseQuantity === '') setPurchaseQuantity(1);
                        }}
                        className="flex-1 bg-transparent text-center font-black text-xl text-white outline-none"
                      />
                      <button 
                        onClick={() => setPurchaseQuantity((typeof purchaseQuantity === 'number' ? purchaseQuantity : 1) + 1)}
                        className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-white hover:bg-white/10 transition-colors"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {(activeWalletIndex !== null && !hasClaimedFreeMiner && minerTab === 'platform' ? false : true) && (
                <div className="bg-white/5 border border-white/10 rounded-xl p-4 mb-6 text-left">
                  <h4 className="text-sm font-bold text-white mb-3">Order Summary</h4>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between text-slate-400">
                      <span>Miner Unit Price</span>
                      <span>{minerTab === 'oracle' ? 100 : minerTab === 'air-node' ? 10 : MINER_PRICE_XRP} XRP</span>
                    </div>
                    <div className="flex justify-between text-slate-400">
                      <span>Quantity</span>
                      <span>x {typeof purchaseQuantity === 'number' ? purchaseQuantity : 1}</span>
                    </div>
                    <div className="h-px bg-white/10 my-2" />
                    <div className="flex justify-between text-white font-black text-lg">
                      <span>Total</span>
                      <span className="text-blue-400">{(minerTab === 'oracle' ? 100 : minerTab === 'air-node' ? 10 : MINER_PRICE_XRP) * (typeof purchaseQuantity === 'number' ? purchaseQuantity : 1)} XRP</span>
                    </div>
                  </div>
                </div>
              )}
              
              <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-200/80 text-sm text-left mb-8">
                <div className="flex items-center gap-2 text-amber-400 font-bold mb-2">
                  <AlertTriangle size={16} />
                  <span>Important: Monthly Service Fee</span>
                </div>
                <p>
                  Each miner requires a service fee of <span className="text-white font-bold">{minerTab === 'oracle' ? 0.10 : MINER_SERVICE_FEE_XRP} XRP every 24 hours</span> to continue operating. The first 24 hours are included.
                </p>
              </div>
              
              <div className="flex gap-3">
                <button 
                  onClick={() => setShowPurchaseConfirm(false)}
                  className="flex-1 py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-all"
                >
                  CANCEL
                </button>
                <button 
                  onClick={() => minerTab === 'oracle' ? purchaseOracleMiner(true) : minerTab === 'air-node' ? purchaseAirNode(true) : purchaseMiner(true)}
                  disabled={purchaseQuantity === ''}
                  className="flex-1 py-4 blue-gradient text-white rounded-2xl font-black glow-blue shadow-xl shadow-blue-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {activeWalletIndex !== null && !hasClaimedFreeMiner && minerTab === 'platform' ? 'CLAIM FREE' : `PAY ${(minerTab === 'oracle' ? 100 : minerTab === 'air-node' ? 10 : MINER_PRICE_XRP) * (typeof purchaseQuantity === 'number' ? purchaseQuantity : 1)} XRP`}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Token Purchase Confirmation Modal */}
      <AnimatePresence>
        {showTokenPurchaseConfirm && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-6 sm:p-8 text-center max-h-[90vh] overflow-y-auto"
            >
              <div className="w-16 h-16 rounded-2xl bg-blue-500/10 flex items-center justify-center text-blue-400 mx-auto mb-6">
                <Coins size={32} />
              </div>
              <h2 className="text-2xl font-black text-white mb-2 tracking-tight">Confirm Purchase</h2>
              <p className="text-slate-400 mb-8">
                You are about to purchase <span className="text-white font-bold">{purchaseToken}</span> using <span className="text-white font-bold">{purchaseAmountXrp} XRP</span>.
              </p>

              <div className="bg-white/5 border border-white/10 rounded-xl p-4 mb-8 text-left">
                <h4 className="text-sm font-bold text-white mb-3">Order Summary</h4>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between text-slate-400">
                    <span>Payment Method</span>
                    <span className="text-white">{purchaseToken === 'RLUSD' || purchaseMethod === 'amm' ? 'AMM Swap' : 'Direct Purchase'}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Amount to Pay</span>
                    <span className="text-white">{purchaseAmountXrp} XRP</span>
                  </div>
                  <div className="h-px bg-white/10 my-2" />
                  <div className="flex justify-between text-white font-black text-lg">
                    <span>You Receive (Est.)</span>
                    <span className="text-emerald-400">
                      {purchaseToken === 'AIR' 
                        ? (purchaseMethod === 'direct' ? (Number(purchaseAmountXrp) * 100000).toFixed(6) : (Number(purchaseAmountXrp) * 100000).toFixed(6))
                        : (Number(purchaseAmountXrp) * 0.99).toFixed(6)} {purchaseToken}
                    </span>
                  </div>
                </div>
              </div>
              
              <div className="flex gap-3">
                <button 
                  onClick={() => setShowTokenPurchaseConfirm(false)}
                  className="flex-1 py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-all"
                >
                  CANCEL
                </button>
                <button 
                  onClick={() => handlePurchaseToken(true)}
                  className="flex-1 py-4 blue-gradient text-white rounded-2xl font-black glow-blue shadow-xl shadow-blue-500/20"
                >
                  CONFIRM
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Service Fee Confirmation Modal */}
      <AnimatePresence>
        {showServiceFeeConfirm.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-6 sm:p-8 text-center border-amber-500/30 max-h-[90vh] overflow-y-auto"
            >
              <div className="w-16 h-16 rounded-2xl bg-amber-500/10 flex items-center justify-center text-amber-400 mx-auto mb-6">
                <AlertTriangle size={32} />
              </div>
              <h2 className="text-2xl font-black text-white mb-2 tracking-tight">Pay Service Fee</h2>
              <p className="text-slate-400 mb-8">
                Pay the 24-hour service fee of <span className="text-white font-bold">{miners.find(m => m.id === showServiceFeeConfirm.minerId)?.minerType === 'oracle' ? 0.10 : MINER_SERVICE_FEE_XRP} XRP</span> to keep your miner running.
              </p>
              
              <div className="flex gap-3">
                <button 
                  onClick={() => setShowServiceFeeConfirm({ isOpen: false, minerId: null })}
                  className="flex-1 py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-all"
                >
                  CANCEL
                </button>
                <button 
                  onClick={() => showServiceFeeConfirm.minerId && payServiceFee(showServiceFeeConfirm.minerId, true)}
                  className="flex-1 py-4 bg-amber-500 hover:bg-amber-400 text-black rounded-2xl font-black shadow-xl shadow-amber-500/20 transition-all"
                >
                  PAY ({miners.find(m => m.id === showServiceFeeConfirm.minerId)?.minerType === 'oracle' ? 0.10 : MINER_SERVICE_FEE_XRP} XRP)
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Pay All Service Fees Confirmation Modal */}
      <AnimatePresence>
        {showPayAllFeesConfirm.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-6 sm:p-8 text-center border-amber-500/30 max-h-[90vh] overflow-y-auto"
            >
              <div className="w-16 h-16 rounded-2xl bg-amber-500/10 flex items-center justify-center text-amber-400 mx-auto mb-6">
                <AlertTriangle size={32} />
              </div>
              <h2 className="text-2xl font-black text-white mb-2 tracking-tight">Restart Miners</h2>
              <p className="text-slate-400 mb-8">
                Pay the 24-hour service fee for <span className="text-white font-bold">{showPayAllFeesConfirm.count} stopped miner{showPayAllFeesConfirm.count !== 1 ? 's' : ''}</span> to get them running again.
              </p>
              
              <div className="flex gap-3">
                <button 
                  onClick={() => setShowPayAllFeesConfirm({ isOpen: false, count: 0, totalFee: 0, expiredMiners: [] })}
                  className="flex-1 py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-all"
                >
                  CANCEL
                </button>
                <button 
                  onClick={payAllServiceFees}
                  className="flex-1 py-4 bg-amber-500 hover:bg-amber-400 text-black rounded-2xl font-black shadow-xl shadow-amber-500/20 transition-all"
                >
                  PAY ({showPayAllFeesConfirm.totalFee.toFixed(2)} XRP)
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* App Fee Info Modal */}
      <AnimatePresence>
        {showAppFeeInfoModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-6 sm:p-8 border-blue-500/30 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex justify-between items-center mb-6">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-blue-500/10 flex items-center justify-center text-blue-400">
                    <Info size={24} />
                  </div>
                  <h2 className="text-2xl font-black text-white tracking-tight">App Fee Info</h2>
                </div>
                <button 
                  onClick={() => setShowAppFeeInfoModal(false)}
                  className="p-2 text-slate-400 hover:text-white transition-colors"
                >
                  <XCircle size={24} />
                </button>
              </div>
              
              <div className="space-y-4 text-slate-300">
                <p>
                  Currently, a <span className="text-emerald-400 font-bold animate-pulse">0% App Fee</span> is applied to all token swaps and purchases.
                </p>
                <p>
                  During this initial launch period, the platform is entirely fee-free to encourage ecosystem growth and maximize rewards for our early adopters.
                </p>
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-200/80 text-sm">
                  <Info size={16} className="inline mr-2 mb-0.5" />
                  Enjoy the full value of your XRP conversions with zero deductions from the platform.
                </div>
              </div>
              
              <button 
                onClick={() => setShowAppFeeInfoModal(false)}
                className="w-full mt-8 py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-all"
              >
                GOT IT
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Boost Modal */}
      <AnimatePresence>
        {showBoostModal.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-6 sm:p-8 text-center border-blue-500/30 max-h-[90vh] overflow-y-auto"
            >
              <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-2xl bg-blue-500/10 flex items-center justify-center text-blue-400 mx-auto mb-4 sm:mb-6">
                <Rocket size={24} className="sm:w-8 sm:h-8" />
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-white mb-2 tracking-tight">Boost Miner</h2>
              <p className="text-slate-400 mb-6">
                Select a token to pay for a +{boostQuantity || 1} Mbps boost.
              </p>

              <div className="mb-6 bg-white/5 border border-white/10 p-4 rounded-xl">
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block mb-2">Boost Quantity (Max {10 - (miners.find(m => m.id === showBoostModal.minerId)?.boostLevel || 0)})</label>
                <input 
                  type="number"
                  min="1"
                  max={Math.min(10, 10 - (miners.find(m => m.id === showBoostModal.minerId)?.boostLevel || 0))}
                  step="1"
                  value={boostQuantity}
                  onChange={(e) => {
                    const max = 10 - (miners.find(m => m.id === showBoostModal.minerId)?.boostLevel || 0);
                    let val = e.target.value === '' ? '' : parseInt(e.target.value);
                    if (typeof val === 'number') {
                      if (val > max) val = max;
                      if (val < 1) val = 1;
                    }
                    setBoostQuantity(val);
                  }}
                  className="w-full bg-black/50 border border-white/10 rounded-lg p-3 text-center text-xl font-bold text-white focus:outline-none focus:border-blue-500/50"
                />
              </div>

              <div className="space-y-3 mb-8">
                <button
                  onClick={() => boostMiner(showBoostModal.minerId!, 'XRP')}
                  className="w-full flex items-center justify-between p-4 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400 font-bold text-xs">XRP</div>
                    <span className="text-white font-bold">Pay with XRP</span>
                  </div>
                  <span className="text-blue-400 font-mono font-bold">{BOOST_PRICE_XRP * (Number(boostQuantity) || 1)} XRP</span>
                </button>
                <button
                  onClick={() => boostMiner(showBoostModal.minerId!, 'RLUSD')}
                  className="w-full flex items-center justify-between p-4 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-400 font-bold text-xs">RL</div>
                    <span className="text-white font-bold">Pay with RLUSD</span>
                  </div>
                  <span className="text-emerald-400 font-mono font-bold">{BOOST_PRICE_RLUSD * (Number(boostQuantity) || 1)} RLUSD</span>
                </button>
              </div>
              
              <button 
                onClick={() => setShowBoostModal({ isOpen: false, minerId: null })}
                className="w-full py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-all"
              >
                CANCEL
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Turbo Confirmation Modal */}
      <AnimatePresence>
        {showTurboConfirm.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card p-8 max-w-md w-full relative overflow-hidden"
            >
              <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-amber-500 to-orange-500" />
              
              <div className="w-16 h-16 rounded-2xl bg-amber-500/10 flex items-center justify-center text-amber-500 mb-6">
                <Zap size={32} />
              </div>
              
              <h3 className="text-2xl font-black text-white mb-2 tracking-tight">Activate TURBO Mode</h3>
              <p className="text-slate-400 mb-8">
                You are about to purchase a <span className="text-white font-bold">{miners.find(m => m.id === showTurboConfirm.minerId)?.minerType === 'air-node' ? '100.0' : '10.0'} Hash Power</span> addition for <span className="text-white font-bold">24 hours</span>.
              </p>

              <div className="bg-white/5 rounded-2xl p-4 mb-8 space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Cost</span>
                  <span className="text-white font-bold">10 XRP</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Duration</span>
                  <span className="text-white font-bold">24 Hours</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Bonus Speed</span>
                  <span className="text-amber-400 font-bold">+{miners.find(m => m.id === showTurboConfirm.minerId)?.minerType === 'air-node' ? 100 : TURBO_BONUS_MBPS} Mbps</span>
                </div>
              </div>

              <div className="flex gap-4">
                <button 
                  onClick={() => setShowTurboConfirm({ isOpen: false, minerId: null })}
                  className="flex-1 py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-all"
                >
                  CANCEL
                </button>
                <button 
                  onClick={() => turboMiner(showTurboConfirm.minerId!, true)}
                  className="flex-1 py-4 bg-gradient-to-r from-amber-500 to-orange-500 text-white rounded-2xl font-black shadow-[0_0_20px_rgba(245,158,11,0.4)] hover:opacity-90 transition-all"
                >
                  PURCHASE
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Nitro Confirmation Modal */}
      <AnimatePresence>
        {showNitroConfirm.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card p-8 max-w-md w-full relative overflow-hidden"
            >
              <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-purple-500 to-fuchsia-500" />
              
              <div className="w-16 h-16 rounded-2xl bg-purple-500/10 flex items-center justify-center text-purple-500 mb-6">
                <Zap size={32} />
              </div>
              
              <h3 className="text-2xl font-black text-white mb-2 tracking-tight">Activate NITRO Mode</h3>
              <p className="text-slate-400 mb-8">
                You are about to purchase a <span className="text-white font-bold">Randomized Hash Power</span> addition (1-500 Mbps) for <span className="text-white font-bold">24 hours</span>.
              </p>

              <div className="bg-white/5 rounded-2xl p-4 mb-8 space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Cost</span>
                  <span className="text-white font-bold">{NITRO_PRICE_XRP} XRP</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Duration</span>
                  <span className="text-white font-bold">24 Hours</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Bonus Speed</span>
                  <span className="text-purple-400 font-bold">+1 to +250 Mbps (Random)</span>
                </div>
              </div>

              <div className="flex gap-4">
                <button 
                  onClick={() => setShowNitroConfirm({ isOpen: false, minerId: null })}
                  className="flex-1 py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-all"
                >
                  CANCEL
                </button>
                <button 
                  onClick={() => nitroMiner(showNitroConfirm.minerId!, true)}
                  className="flex-1 py-4 bg-gradient-to-r from-purple-500 to-fuchsia-500 text-white rounded-2xl font-black shadow-[0_0_20px_rgba(168,85,247,0.4)] hover:opacity-90 transition-all"
                >
                  PURCHASE
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Collect All Modal */}
      <AnimatePresence>
        {collectAllState.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-8 text-center border-emerald-500/30"
            >
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 flex items-center justify-center text-emerald-400 mx-auto mb-6">
                <Coins size={32} />
              </div>
              <h2 className="text-2xl font-black text-white mb-2 tracking-tight">Collect All Miners</h2>
              
              {collectAllState.status === 'idle' && (
                <>
                  <p className="text-slate-400 mb-6 text-sm">
                    You are about to collect rewards from <span className="text-white font-bold">{collectAllState.minersToCollect.length}</span> eligible miners.
                    This will process <span className="text-white font-bold">{collectAllState.minersToCollect.length}</span> individual transactions.
                  </p>

                  <div className="space-y-2 mb-8 text-left">
                    <div className="p-4 bg-white/5 rounded-xl border border-white/10">
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase">Total XRP to Collect</span>
                        <span className="text-xs font-black text-white">{collectAllState.report.totalXrp.toFixed(4)} XRP</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] font-bold text-rose-500/80 uppercase">10% Fee</span>
                        <span className="text-xs font-black text-rose-400">-{collectAllState.report.feeXrp.toFixed(4)} XRP</span>
                      </div>
                    </div>
                    
                    <div className="p-4 bg-white/5 rounded-xl border border-white/10">
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase">Total AIR to Collect</span>
                        <span className="text-xs font-black text-white">
                          {collectAllState.report.totalAir < 1 ? collectAllState.report.totalAir.toFixed(4) : Math.floor(collectAllState.report.totalAir).toLocaleString()} AIR
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] font-bold text-rose-500/80 uppercase">10% Fee</span>
                        <span className="text-xs font-black text-rose-400">
                          {collectAllState.report.feeAir < 1 && collectAllState.report.feeAir > 0 ? collectAllState.report.feeAir.toFixed(4) : Math.floor(collectAllState.report.feeAir).toLocaleString()} AIR
                        </span>
                      </div>
                    </div>

                    <div className="p-4 bg-white/5 rounded-xl border border-white/10">
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase">Total RLUSD to Collect</span>
                        <span className="text-xs font-black text-white">
                          {collectAllState.report.totalRlusd < 1 ? collectAllState.report.totalRlusd.toFixed(4) : Math.floor(collectAllState.report.totalRlusd).toLocaleString()} RLUSD
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] font-bold text-rose-500/80 uppercase">10% Fee</span>
                        <span className="text-xs font-black text-rose-400">
                          {collectAllState.report.feeRlusd < 1 && collectAllState.report.feeRlusd > 0 ? collectAllState.report.feeRlusd.toFixed(4) : Math.floor(collectAllState.report.feeRlusd).toLocaleString()} RLUSD
                        </span>
                      </div>
                    </div>

                    {collectAllState.skippedCooldown !== undefined && collectAllState.skippedCooldown > 0 && (
                      <div className="p-2 bg-amber-500/10 rounded-xl border border-amber-500/20 text-center">
                        <span className="text-[9px] font-bold text-amber-500 uppercase">
                          {collectAllState.skippedCooldown} miners in cooldown (skipped)
                        </span>
                      </div>
                    )}
                    
                    <div className="p-2 bg-blue-500/10 rounded-xl border border-blue-500/20 text-center">
                      <span className="text-[10px] font-bold text-blue-400 tracking-tight">Time: ~{Math.ceil((collectAllState.minersToCollect.length * 10) / 60)}m ({collectAllState.minersToCollect.length} units)</span>
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <button 
                      onClick={() => setCollectAllState(prev => ({ ...prev, isOpen: false }))}
                      className="flex-1 py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-all"
                    >
                      CANCEL
                    </button>
                    <button 
                      onClick={() => startCollectAll()}
                      className="flex-1 py-4 bg-emerald-500 text-white rounded-2xl font-black hover:bg-emerald-600 transition-all shadow-lg shadow-emerald-500/20"
                    >
                      START COLLECTION
                    </button>
                  </div>
                </>
              )}

              {collectAllState.status === 'processing' && (
                <div className="py-8">
                  <div className="w-16 h-16 border-4 border-emerald-500/20 border-t-emerald-500 rounded-full animate-spin mx-auto mb-6" />
                  <h3 className="text-xl font-bold text-white mb-2">Processing...</h3>
                  <p className="text-emerald-400 font-bold mb-4">
                    Miner {collectAllState.currentIndex + 1} of {collectAllState.minersToCollect.length}
                  </p>
                  <p className="text-sm text-slate-400">
                    Collecting from: <span className="text-white font-bold">{collectAllState.minersToCollect[collectAllState.currentIndex]?.name}</span>
                  </p>
                  <div className="w-full bg-white/5 rounded-full h-2 mt-6 overflow-hidden">
                    <div 
                      className="bg-emerald-500 h-full transition-all duration-500"
                      style={{ width: `${((collectAllState.currentIndex) / collectAllState.minersToCollect.length) * 100}%` }}
                    />
                  </div>
                  <p className="text-xs text-slate-500 mt-4">Please do not close this window.</p>
                </div>
              )}

              {collectAllState.status === 'completed' && (
                <div className="py-8">
                  <div className="w-16 h-16 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-400 mx-auto mb-6">
                    <Check size={32} />
                  </div>
                  <h3 className="text-xl font-bold text-white mb-2">Collection Complete!</h3>
                  <p className="text-slate-400 mb-8">Successfully collected rewards from all eligible miners.</p>
                  <button 
                    onClick={() => setCollectAllState(prev => ({ ...prev, isOpen: false }))}
                    className="w-full py-4 bg-emerald-500 text-white rounded-2xl font-black hover:bg-emerald-600 transition-all shadow-lg shadow-emerald-500/20"
                  >
                    CLOSE
                  </button>
                </div>
              )}

              {collectAllState.status === 'error' && (
                <div className="py-8">
                  <div className="w-16 h-16 rounded-full bg-rose-500/20 flex items-center justify-center text-rose-400 mx-auto mb-6">
                    <AlertTriangle size={32} />
                  </div>
                  <h3 className="text-xl font-bold text-white mb-2">Collection Error</h3>
                  <p className="text-rose-400 text-sm mb-8">{collectAllState.error}</p>
                  <div className="flex gap-3">
                    <button 
                      onClick={() => setCollectAllState(prev => ({ ...prev, isOpen: false }))}
                      className="flex-1 py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-all"
                    >
                      CLOSE
                    </button>
                    <button 
                      onClick={() => startCollectAll()}
                      className="flex-1 py-4 bg-emerald-500 text-white rounded-2xl font-black hover:bg-emerald-600 transition-all shadow-lg shadow-emerald-500/20"
                    >
                      RESUME
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Node Payout Confirmation Modal */}
      <AnimatePresence>
        {showNodePayoutConfirm.isOpen && showNodePayoutConfirm.node && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-8 text-center border-blue-500/30"
            >
              <div className="w-16 h-16 rounded-2xl bg-blue-500/10 flex items-center justify-center text-blue-400 mx-auto mb-6">
                <Coins size={32} />
              </div>
              <h2 className="text-2xl font-black text-white mb-2 tracking-tight">Confirm Node Payout</h2>
              <p className="text-slate-400 mb-8 text-sm">
                You must pay a <span className="text-white font-bold">10% service fee</span> to collect your Node rewards. The fee is paid from your wallet to the connected fee wallet before collection.
              </p>

              {(() => {
                const totalAir = showNodePayoutConfirm.amount;
                const feeAir = totalAir * getCollectionFeeRate(activeWallet?.address);
                
                return (
                  <div className="bg-white/5 rounded-2xl p-4 mb-8 space-y-2">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Node Payout (AIR)</span>
                      <span className="text-white font-bold">{totalAir.toFixed(6)} AIR</span>
                    </div>
                    <div className="flex justify-between text-xs mb-2">
                      <span className="text-blue-400">Network Fee ({getCollectionFeeRate(activeWallet?.address) * 100}%)</span>
                      <span className="text-rose-400">-{feeAir.toFixed(6)} AIR</span>
                    </div>
                    <div className="h-px w-full bg-white/10 my-2" />
                    <div className="flex justify-between text-sm font-black">
                      <span className="text-slate-300">You Receive</span>
                      <span className="text-emerald-400">{totalAir.toFixed(6)} AIR</span>
                    </div>
                  </div>
                );
              })()}

              <div className="flex gap-4">
                <button 
                  onClick={() => setShowNodePayoutConfirm({ isOpen: false, node: null, amount: 0 })}
                  className="w-1/2 py-4 rounded-xl font-bold text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
                >
                  CANCEL
                </button>
                <button 
                  onClick={() => {
                    handleClaimMasterNodeRewards(showNodePayoutConfirm.node!, 'user', undefined, true);
                    setShowNodePayoutConfirm({ isOpen: false, node: null, amount: 0 });
                  }}
                  className="w-1/2 py-4 rounded-xl font-black bg-blue-600 text-white hover:bg-blue-500 shadow-lg shadow-blue-500/20 transition-all uppercase tracking-widest text-[10px]"
                >
                  PAY FEE & COLLECT
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Collection Confirmation Modal */}
      <AnimatePresence>
        {showCollectConfirm.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-8 text-center border-emerald-500/30"
            >
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 flex items-center justify-center text-emerald-400 mx-auto mb-6">
                <Coins size={32} />
              </div>
              <h2 className="text-2xl font-black text-white mb-2 tracking-tight">Confirm Collection</h2>
              <p className="text-slate-400 mb-8">
                You must pay a <span className="text-white font-bold">10% service fee</span> to collect your rewards. The fee is paid in the same token you are collecting and will be sent to the fee wallet.
              </p>

              {(() => {
                const miner = miners.find(m => m.id === showCollectConfirm.minerId);
                if (!miner) return null;
                const totalXrp = showCollectConfirm.type === 'xrp' || showCollectConfirm.type === 'all' ? miner.accumulatedXrp : 0;
                const totalAir = showCollectConfirm.type === 'air' || showCollectConfirm.type === 'all' ? (miner.accumulatedAir || 0) : 0;
                const totalRlusd = showCollectConfirm.type === 'rlusd' || showCollectConfirm.type === 'all' ? (miner.accumulatedRlusd || 0) : 0;
                
                const feeXrp = totalXrp * getCollectionFeeRate(activeWallet?.address);
                const feeAir = totalAir * getCollectionFeeRate(activeWallet?.address);
                const feeRlusd = totalRlusd * getCollectionFeeRate(activeWallet?.address);
                
                return (
                  <div className="bg-white/5 rounded-2xl p-4 mb-8 space-y-2">
                    {(showCollectConfirm.type === 'xrp' || showCollectConfirm.type === 'all') && (
                      <>
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-500">Accumulated XRP</span>
                          <span className="text-white font-bold">{totalXrp.toFixed(6)} XRP</span>
                        </div>
                        <div className="flex justify-between text-xs mb-2">
                          <span className="text-slate-500">Service Fee (10%)</span>
                          <span className="text-blue-400 font-bold">{feeXrp.toFixed(6)} XRP</span>
                        </div>
                      </>
                    )}
                    {(showCollectConfirm.type === 'air' || showCollectConfirm.type === 'all') && (
                      <>
                        <div data-air="" className="flex justify-between text-xs">
                          <span className="text-slate-500">Accumulated AIR</span>
                          <span className="text-white font-bold">{totalAir.toFixed(6)} AIR</span>
                        </div>
                        <div className="flex justify-between text-xs mb-2">
                          <span className="text-slate-500">Service Fee (10%)</span>
                          <span className="text-emerald-400 font-bold">{feeAir.toFixed(6)} AIR</span>
                        </div>
                      </>
                    )}
                    {(showCollectConfirm.type === 'rlusd' || showCollectConfirm.type === 'all') && (
                      <>
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-500">Accumulated RLUSD</span>
                          <span className="text-white font-bold">{totalRlusd.toFixed(6)} RLUSD</span>
                        </div>
                        <div className="flex justify-between text-xs mb-2">
                          <span className="text-slate-500">Service Fee (10%)</span>
                          <span className="text-blue-400 font-bold">{feeRlusd.toFixed(6)} RLUSD</span>
                        </div>
                      </>
                    )}
                    <div className="pt-2 border-t border-white/5 flex flex-col gap-1 text-sm">
                      <div className="flex justify-between">
                        <span className="text-slate-300 font-bold">You will receive</span>
                        <div className="text-right">
                          {(showCollectConfirm.type === 'xrp' || showCollectConfirm.type === 'all') && (
                            <div className="text-blue-400 font-black">{totalXrp.toFixed(6)} XRP</div>
                          )}
                          {(showCollectConfirm.type === 'air' || showCollectConfirm.type === 'all') && (
                            <div className="text-emerald-400 font-black">{totalAir.toFixed(6)} AIR</div>
                          )}
                          {(showCollectConfirm.type === 'rlusd' || showCollectConfirm.type === 'all') && (
                            <div className="text-blue-400 font-black">{totalRlusd.toFixed(6)} RLUSD</div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
              
              <div className="flex gap-3">
                <button 
                  onClick={() => setShowCollectConfirm({ isOpen: false, minerId: null, type: 'all' })}
                  className="flex-1 py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-all"
                >
                  CANCEL
                </button>
                <button 
                  onClick={() => collectRewards(showCollectConfirm.minerId!, showCollectConfirm.type, true)}
                  className="flex-1 py-4 bg-gradient-to-br from-emerald-600 to-emerald-400 text-white rounded-2xl font-black shadow-xl shadow-emerald-500/20"
                >
                  PAY FEE & COLLECT
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Transaction Modal */}
      <AnimatePresence>
        {txModal.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-10 text-center border-white/20"
            >
              {txModal.status === 'processing' && (
                <div className="flex flex-col items-center">
                  <Loader2 size={60} className="text-blue-500 animate-spin mb-6" />
                  <h2 className="text-2xl font-black text-white mb-2 tracking-tight">Processing Transaction</h2>
                  <p className="text-slate-500">{txModal.message}</p>
                </div>
              )}

              {txModal.status === 'success' && (
                <div className="flex flex-col items-center">
                  <CheckCircle2 size={60} className="text-emerald-500 mb-6" />
                  <h2 className="text-2xl font-black text-white mb-2 tracking-tight">Success!</h2>
                  <p className="text-slate-500 mb-6">{txModal.message}</p>
                  {txModal.txHash && (
                    <div className="w-full p-4 bg-white/5 rounded-xl border border-white/10 mb-8">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block mb-1">Hash</span>
                      <code className="text-[10px] text-blue-400 break-all mb-3 block">{txModal.txHash}</code>
                      <a 
                        href={`https://xrpscan.com/tx/${txModal.txHash}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-center gap-2 py-2 rounded-lg bg-blue-500/10 text-blue-400 text-[10px] font-bold hover:bg-blue-500/20 transition-all border border-blue-500/20"
                      >
                        VIEW ON XRPSCAN <ExternalLink size={12} />
                      </a>
                    </div>
                  )}
                  <button 
                    onClick={() => setTxModal(prev => ({ ...prev, isOpen: false }))}
                    className="w-full py-4 blue-gradient text-white rounded-2xl font-black glow-blue"
                  >
                    CONTINUE
                  </button>
                </div>
              )}

              {txModal.status === 'error' && (
                <div className="flex flex-col items-center">
                  <XCircle size={60} className="text-rose-500 mb-6" />
                  <h2 className="text-2xl font-black text-white mb-2 tracking-tight">Transaction Failed</h2>
                  <p className="text-slate-500 mb-8">{txModal.message}</p>
                  <button 
                    onClick={() => setTxModal(prev => ({ ...prev, isOpen: false }))}
                    className="w-full py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10"
                  >
                    CLOSE
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Add Wallet Modal */}
      <AnimatePresence>
        {showAddWallet && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-6 sm:p-8 shadow-2xl border-white/20 max-h-[90vh] overflow-y-auto"
            >
              <h2 className="text-2xl font-bold text-white mb-6 flex items-center gap-2">
                <Plus className="text-blue-500" />
                Add New Wallet
              </h2>
              
              <div className="space-y-6">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Wallet Name</label>
                  <input 
                    type="text" 
                    value={newWalletName}
                    onChange={(e) => setNewWalletName(e.target.value)}
                    placeholder="e.g. My Savings"
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Seed Phrase (Optional)</label>
                  <input 
                    type="password" 
                    value={newWalletSeed}
                    onChange={(e) => setNewWalletSeed(e.target.value)}
                    placeholder="Leave blank to generate new"
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-colors"
                  />
                  <p className="text-[10px] text-slate-500 mt-2">
                    Wallets are stored locally in your browser. Never share your seed.
                  </p>
                </div>

                {error && (
                  <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-medium">
                    {error}
                  </div>
                )}

                <div className="flex gap-3 pt-4">
                  <button 
                    onClick={() => setShowAddWallet(false)}
                    className="flex-1 py-3 rounded-xl bg-white/5 text-white font-bold hover:bg-white/10 transition-colors"
                  >
                    CANCEL
                  </button>
                  <button 
                    onClick={handleAddWallet}
                    className="flex-1 py-3 rounded-xl blue-gradient text-white font-bold hover:bg-blue-600 transition-colors shadow-lg shadow-blue-500/20"
                  >
                    ADD WALLET
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Add Liquidity Modal */}
      <AnimatePresence>
        {showAddLiquidityModal.isOpen && activeWalletIndex !== null && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-8"
            >
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-black text-white tracking-tight">Add Liquidity</h2>
                <button 
                  onClick={() => setShowAddLiquidityModal({ isOpen: false, token: 'AIR' })}
                  className="p-2 rounded-lg hover:bg-white/10 text-slate-400 transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="space-y-6">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Liquidity Type</label>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setLiquidityType('both')}
                      className={cn(
                        "flex-1 py-2 rounded-lg font-bold text-xs transition-all border",
                        liquidityType === 'both' ? "bg-blue-500/20 text-blue-400 border-blue-500/50" : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10"
                      )}
                    >
                      Both Assets
                    </button>
                    <button
                      onClick={() => setLiquidityType('single_xrp')}
                      className={cn(
                        "flex-1 py-2 rounded-lg font-bold text-xs transition-all border",
                        liquidityType === 'single_xrp' ? "bg-blue-500/20 text-blue-400 border-blue-500/50" : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10"
                      )}
                    >
                      Single (XRP)
                    </button>
                    <button
                      onClick={() => setLiquidityType('single_token')}
                      className={cn(
                        "flex-1 py-2 rounded-lg font-bold text-xs transition-all border",
                        liquidityType === 'single_token' ? "bg-blue-500/20 text-blue-400 border-blue-500/50" : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10"
                      )}
                    >
                      Single ({showAddLiquidityModal.token})
                    </button>
                  </div>
                </div>

                {(liquidityType === 'both' || liquidityType === 'single_xrp') && (
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Amount (XRP)</label>
                    <input
                      type="number"
                      value={liquidityAmountXrp}
                      onChange={(e) => setLiquidityAmountXrp(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-slate-900/50 border border-white/10 rounded-xl px-4 py-3 text-white font-mono text-lg focus:outline-none focus:border-blue-500/50 transition-colors"
                    />
                  </div>
                )}

                {(liquidityType === 'both' || liquidityType === 'single_token') && (
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Amount ({showAddLiquidityModal.token})</label>
                    <input
                      type="number"
                      value={liquidityAmountToken}
                      onChange={(e) => setLiquidityAmountToken(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-slate-900/50 border border-white/10 rounded-xl px-4 py-3 text-white font-mono text-lg focus:outline-none focus:border-blue-500/50 transition-colors"
                    />
                  </div>
                )}

                <button 
                  onClick={handleAddLiquidity}
                  disabled={
                    (liquidityType === 'both' && (!liquidityAmountXrp || !liquidityAmountToken)) ||
                    (liquidityType === 'single_xrp' && !liquidityAmountXrp) ||
                    (liquidityType === 'single_token' && !liquidityAmountToken)
                  }
                  className="w-full py-4 blue-gradient text-white rounded-xl font-black tracking-widest uppercase hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  ADD LIQUIDITY
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Remove Liquidity Modal */}
      <AnimatePresence>
        {showRemoveLiquidityModal.isOpen && activeWalletIndex !== null && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-8"
            >
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-black text-white tracking-tight">Remove Liquidity</h2>
                <button 
                  onClick={() => setShowRemoveLiquidityModal({ isOpen: false, token: 'AIR' })}
                  className="p-2 rounded-lg hover:bg-white/10 text-slate-400 transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="space-y-6">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Liquidity Type</label>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setLiquidityType('both')}
                      className={cn(
                        "flex-1 py-2 rounded-lg font-bold text-xs transition-all border",
                        liquidityType === 'both' ? "bg-red-500/20 text-red-400 border-red-500/50" : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10"
                      )}
                    >
                      Both Assets
                    </button>
                    <button
                      onClick={() => setLiquidityType('single_xrp')}
                      className={cn(
                        "flex-1 py-2 rounded-lg font-bold text-xs transition-all border",
                        liquidityType === 'single_xrp' ? "bg-red-500/20 text-red-400 border-red-500/50" : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10"
                      )}
                    >
                      Single (XRP)
                    </button>
                    <button
                      onClick={() => setLiquidityType('single_token')}
                      className={cn(
                        "flex-1 py-2 rounded-lg font-bold text-xs transition-all border",
                        liquidityType === 'single_token' ? "bg-red-500/20 text-red-400 border-red-500/50" : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10"
                      )}
                    >
                      Single ({showRemoveLiquidityModal.token})
                    </button>
                  </div>
                </div>

                {(liquidityType === 'both' || liquidityType === 'single_xrp') && (
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Amount (XRP)</label>
                    <input
                      type="number"
                      value={liquidityAmountXrp}
                      onChange={(e) => setLiquidityAmountXrp(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-slate-900/50 border border-white/10 rounded-xl px-4 py-3 text-white font-mono text-lg focus:outline-none focus:border-red-500/50 transition-colors"
                    />
                  </div>
                )}

                {(liquidityType === 'both' || liquidityType === 'single_token') && (
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Amount ({showRemoveLiquidityModal.token})</label>
                    <input
                      type="number"
                      value={liquidityAmountToken}
                      onChange={(e) => setLiquidityAmountToken(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-slate-900/50 border border-white/10 rounded-xl px-4 py-3 text-white font-mono text-lg focus:outline-none focus:border-red-500/50 transition-colors"
                    />
                  </div>
                )}

                <button 
                  onClick={handleRemoveLiquidity}
                  disabled={
                    (liquidityType === 'both' && (!liquidityAmountXrp || !liquidityAmountToken)) ||
                    (liquidityType === 'single_xrp' && !liquidityAmountXrp) ||
                    (liquidityType === 'single_token' && !liquidityAmountToken)
                  }
                  className="w-full py-4 bg-red-500/20 text-red-400 border border-red-500/50 rounded-xl font-black tracking-widest uppercase hover:bg-red-500/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  REMOVE LIQUIDITY
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* NFT Offer Modals */}
      <AnimatePresence>
        {showNftOfferModal.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-8 border-white/20"
            >
              <div className="flex justify-between items-center mb-8">
                <h2 className="text-2xl font-black text-white tracking-tight">Transfer / Sell NFT</h2>
                <button onClick={() => setShowNftOfferModal({ isOpen: false, minerId: null, nftTokenId: null })} className="text-slate-500 hover:text-white">
                  <XCircle size={24} />
                </button>
              </div>

              <div className="space-y-6">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block mb-2">Destination Wallet Address</label>
                  <input 
                    type="text" 
                    value={nftOfferDestination}
                    onChange={(e) => setNftOfferDestination(e.target.value)}
                    placeholder="r..."
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-purple-500/50 font-mono text-sm"
                  />
                </div>
                
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block mb-2">Amount (XRP) - Leave empty for free transfer</label>
                  <input 
                    type="number" 
                    value={nftOfferAmount}
                    onChange={(e) => setNftOfferAmount(e.target.value)}
                    placeholder="0"
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-purple-500/50 font-mono text-sm"
                  />
                </div>

                <button 
                  onClick={handleCreateNftOffer}
                  disabled={!nftOfferDestination}
                  className="w-full py-4 bg-purple-600 hover:bg-purple-500 text-white rounded-2xl font-black shadow-xl shadow-purple-600/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  CREATE OFFER
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAcceptOfferModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-8 border-white/20"
            >
              <div className="flex justify-between items-center mb-8">
                <h2 className="text-2xl font-black text-white tracking-tight">Accept NFT Transfer</h2>
                <button onClick={() => setShowAcceptOfferModal(false)} className="text-slate-500 hover:text-white">
                  <XCircle size={24} />
                </button>
              </div>

              <div className="space-y-6">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block mb-2">NFT Token ID</label>
                  <input 
                    type="text" 
                    value={acceptOfferTokenId}
                    onChange={(e) => setAcceptOfferTokenId(e.target.value)}
                    placeholder="00080000..."
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-purple-500/50 font-mono text-sm"
                  />
                  <p className="text-xs text-slate-500 mt-2">Paste the NFT Token ID from the sender to find and accept their transfer offer.</p>
                </div>

                <button 
                  onClick={handleAcceptNftOffer}
                  disabled={!acceptOfferTokenId}
                  className="w-full py-4 bg-purple-600 hover:bg-purple-500 text-white rounded-2xl font-black shadow-xl shadow-purple-600/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  FIND & ACCEPT OFFER
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Send Modal */}
      <AnimatePresence>
        {showSendModal && activeWalletIndex !== null && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-6 sm:p-8 border-white/20 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex justify-between items-center mb-8">
                <h2 className="text-2xl font-black text-white tracking-tight">Send Assets</h2>
                <button onClick={() => setShowSendModal(false)} className="text-slate-500 hover:text-white">
                  <XCircle size={24} />
                </button>
              </div>

              <div className="space-y-6">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block mb-2">Asset</label>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setSendToken('XRP')}
                      className={cn(
                        "flex-1 py-2 rounded-lg font-bold text-xs transition-all border",
                        sendToken === 'XRP' ? "bg-blue-500/20 text-blue-400 border-blue-500/50" : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10"
                      )}
                    >
                      XRP
                    </button>
                    <button data-air=""
                      onClick={() => setSendToken('AIR')}
                      className={cn(
                        "flex-1 py-2 rounded-lg font-bold text-xs transition-all border",
                        sendToken === 'AIR' ? "bg-blue-500/20 text-blue-400 border-blue-500/50" : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10"
                      )}
                    >
                      AIR
                    </button>
                    <button
                      onClick={() => setSendToken('RLUSD')}
                      className={cn(
                        "flex-1 py-2 rounded-lg font-bold text-xs transition-all border",
                        sendToken === 'RLUSD' ? "bg-blue-500/20 text-blue-400 border-blue-500/50" : "bg-white/5 text-slate-400 border-white/10 hover:bg-white/10"
                      )}
                    >
                      RLUSD
                    </button>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block mb-2">Destination Address</label>
                  <input 
                    type="text" 
                    value={sendAddress}
                    onChange={(e) => setSendAddress(e.target.value)}
                    placeholder="r..."
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:border-blue-500/50 transition-all outline-none"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block mb-2">Amount ({sendToken})</label>
                  <input 
                    type="number" 
                    value={sendAmount}
                    onChange={(e) => setSendAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:border-blue-500/50 transition-all outline-none"
                  />
                </div>

                <div className="p-4 bg-blue-500/5 rounded-xl border border-blue-500/10">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-500">From Wallet</span>
                    <span className="text-white font-bold">{wallets[activeWalletIndex].name}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">Balance</span>
                    <span className="text-blue-400 font-bold">
                      {sendToken === 'XRP' ? wallets[activeWalletIndex].balance : sendToken === 'AIR' ? (wallets[activeWalletIndex].airBalance || '0') : (wallets[activeWalletIndex].rlusdBalance || '0')} {sendToken}
                    </span>
                  </div>
                </div>

                <button 
                  onClick={handleSend}
                  disabled={!sendAddress || !sendAmount}
                  className="w-full py-4 blue-gradient text-white rounded-2xl font-black glow-blue disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  SEND {sendToken}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Receive Modal */}
      <AnimatePresence>
        {showReceiveModal && activeWalletIndex !== null && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-6 sm:p-8 text-center border-white/20 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex justify-between items-center mb-8">
                <h2 className="text-2xl font-black text-white tracking-tight">Receive Assets</h2>
                <button onClick={() => setShowReceiveModal(false)} className="text-slate-500 hover:text-white">
                  <XCircle size={24} />
                </button>
              </div>

              <div className="flex flex-col items-center">
                <div className="p-6 bg-white rounded-3xl mb-8">
                  <QRCodeSVG value={displayAddress(wallets[activeWalletIndex].address)} size={200} />
                </div>

                <div className="w-full p-4 bg-white/5 rounded-xl border border-white/10 mb-8 relative">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block mb-1">Your Address</span>
                  <code className="text-xs text-blue-400 break-all block pr-10">{wallets[activeWalletIndex].address}</code>
                  <button 
                    onClick={() => {
                      navigator.clipboard.writeText(displayAddress(wallets[activeWalletIndex].address));
                    }}
                    className="absolute right-4 top-1/2 -translate-y-1/2 p-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400"
                  >
                    <ArrowUpRight size={16} />
                  </button>
                </div>

                <p className="text-xs text-slate-500 mb-8">
                  Send <span className="text-white font-bold">XRP, AIR, or RLUSD</span> to this address. 
                  Sending other assets may require a trustline first.
                </p>

                <button 
                  onClick={() => setShowReceiveModal(false)}
                  className="w-full py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10"
                >
                  DONE
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Auto Collect Settings Modal */}
      <AnimatePresence>
        {showAutoCollectModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass-card w-full max-w-md p-8 border-white/20"
            >
              <div className="flex justify-between items-center mb-8">
                <h2 className="text-2xl font-black text-white tracking-tight">Auto Collect</h2>
                <button onClick={() => setShowAutoCollectModal(false)} className="text-slate-500 hover:text-white">
                  <XCircle size={24} />
                </button>
              </div>

              <div className="space-y-6">
                <div className="flex items-center justify-between p-4 bg-white/5 rounded-xl border border-white/10">
                  <div>
                    <div className="font-bold text-white">Enable Auto Collect</div>
                    <div className="text-xs text-slate-400">Automatically collect rewards from all eligible miners</div>
                  </div>
                  <button 
                    onClick={() => setAutoCollectConfig(prev => ({ 
                      ...prev, 
                      enabled: !prev.enabled,
                      nextCollectTime: !prev.enabled ? Date.now() + prev.intervalMs : null
                    }))}
                    className={cn(
                      "w-12 h-6 rounded-full transition-colors relative",
                      autoCollectConfig.enabled ? "bg-blue-500" : "bg-slate-700"
                    )}
                  >
                    <div className={cn(
                      "w-4 h-4 rounded-full bg-white absolute top-1 transition-all",
                      autoCollectConfig.enabled ? "left-7" : "left-1"
                    )} />
                  </button>
                </div>

                <div className={cn("space-y-4 transition-opacity", autoCollectConfig.enabled ? "opacity-100" : "opacity-50 pointer-events-none")}>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block">Collection Interval</label>
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { label: '15 Minutes', value: 15 * 60 * 1000 },
                      { label: '1 Hour', value: 60 * 60 * 1000 },
                      { label: '12 Hours', value: 12 * 60 * 60 * 1000 },
                      { label: '24 Hours', value: 24 * 60 * 60 * 1000 },
                    ].map(option => (
                      <button
                        key={option.value}
                        onClick={() => setAutoCollectConfig(prev => ({
                          ...prev,
                          intervalMs: option.value,
                          nextCollectTime: prev.enabled ? Date.now() + option.value : null
                        }))}
                        className={cn(
                          "py-3 rounded-xl text-xs font-bold transition-all border",
                          autoCollectConfig.intervalMs === option.value
                            ? "bg-blue-500/20 border-blue-500/50 text-blue-400"
                            : "bg-white/5 border-white/10 text-slate-400 hover:bg-white/10"
                        )}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>

                  {autoCollectConfig.enabled && autoCollectConfig.nextCollectTime && (
                    <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-xl text-center">
                      <div className="text-xs text-blue-400/70 uppercase tracking-widest font-bold mb-1">Next Collection In</div>
                      <div className="text-2xl font-black text-blue-400 font-mono">
                        {Math.max(0, Math.floor((autoCollectConfig.nextCollectTime - Date.now()) / 1000 / 60 / 60))}h {Math.max(0, Math.floor(((autoCollectConfig.nextCollectTime - Date.now()) / 1000 / 60) % 60))}m {Math.max(0, Math.floor(((autoCollectConfig.nextCollectTime - Date.now()) / 1000) % 60))}s
                      </div>
                    </div>
                  )}
                </div>

                <button 
                  onClick={() => setShowAutoCollectModal(false)}
                  className="w-full py-4 bg-white/5 text-white rounded-2xl font-black border border-white/10 hover:bg-white/10 transition-colors"
                >
                  DONE
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

        {/* Master Node Seed Modal */}
        <AnimatePresence>
          {showSeedModal && (
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/95 backdrop-blur-xl">
              <motion.div 
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="glass-card w-full max-w-lg p-8 border-amber-500/30 shadow-[0_0_50px_rgba(245,158,11,0.2)] relative overflow-hidden"
              >
                <div className="absolute -right-20 -top-20 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl opacity-50" />
                
                <div className="text-center space-y-6 relative">
                  <div className="w-20 h-20 bg-amber-500/20 rounded-3xl flex items-center justify-center mx-auto text-amber-500 ring-2 ring-amber-500/20 shadow-[0_0_20px_rgba(245,158,11,0.3)]">
                    <AlertTriangle size={40} />
                  </div>
                  
                  <div className="space-y-2">
                    <h2 className="text-3xl font-black text-white tracking-tight uppercase tracking-widest">Store Seed Safely</h2>
                    <p className="text-slate-400 text-sm leading-relaxed">
                      This is the <span className="text-amber-400 font-bold uppercase">Private Key</span> for your Master Node. 
                      Others don't see this, but it powers the node globally. 
                      If you lose this seed, you lose access to the liquidity.
                    </p>
                  </div>
                  
                  <div className="space-y-4">
                    <div className="p-5 bg-black/60 border border-amber-500/20 rounded-2xl relative group">
                      <div className="flex justify-between items-center mb-2">
                        <span className="text-[10px] font-bold text-amber-500/60 uppercase tracking-widest">Private Seed Phrase</span>
                        <div className="flex gap-2">
                           <button 
                            onClick={() => {
                              navigator.clipboard.writeText(showSeedModal.seed);
                              addLog('system', 'Copied Node Seed to clipboard');
                            }}
                            className="p-1.5 text-slate-500 hover:text-amber-500 transition-colors bg-white/5 rounded-lg"
                          >
                            <Copy size={14} />
                          </button>
                        </div>
                      </div>
                      <div className="text-lg font-mono text-white break-all select-all leading-tight">
                        {showSeedModal.seed}
                      </div>
                    </div>

                    <div className="p-4 bg-white/5 border border-white/10 rounded-2xl">
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Public Node Address</span>
                        <button 
                          onClick={() => {
                            navigator.clipboard.writeText(showSeedModal.address);
                            addLog('system', 'Copied Node Address to clipboard');
                          }}
                          className="p-1.5 text-slate-500 hover:text-white transition-colors"
                        >
                          <Copy size={12} />
                        </button>
                      </div>
                      <div className="text-xs font-mono text-slate-400 break-all">{showSeedModal.address}</div>
                    </div>
                  </div>

                  <div className="pt-4">
                    <button 
                      onClick={() => setShowSeedModal(null)}
                      className="w-full py-4 bg-white text-black font-black rounded-2xl hover:bg-slate-200 transition-all uppercase tracking-widest shadow-xl active:scale-95"
                    >
                      I HAVE SAVED IT SECURELY
                    </button>
                    <p className="mt-4 text-[10px] text-slate-500 font-bold uppercase tracking-widest">
                      * YOU MUST MANUALLY FUND THIS ADDRESS WITH AIR TO ACTIVATE
                    </p>
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Node Activity Modal */}
        <AnimatePresence>
          {nodeActivityModal.isOpen && (
            <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="glass-card w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden relative shadow-[0_0_100px_rgba(59,130,246,0.1)] border-white/10"
              >
                <div className="p-6 border-b border-white/10 flex justify-between items-center bg-white/5">
                  <div>
                    <h3 className="text-xl font-black text-white uppercase tracking-tight flex items-center gap-2">
                       <History className="text-blue-400" size={20} />
                       Node Activity History
                    </h3>
                    <p className="text-[10px] text-slate-500 font-mono mt-1">{nodeActivityModal.address}</p>
                  </div>
                  <button 
                    onClick={() => setNodeActivityModal(prev => ({ ...prev, isOpen: false }))}
                    className="p-2 hover:bg-white/10 rounded-full transition-colors"
                  >
                    <X size={20} className="text-slate-400" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-4">
                  {nodeActivityModal.isLoading ? (
                    <div className="flex flex-col items-center justify-center py-20 gap-4">
                      <Loader2 size={40} className="text-blue-500 animate-spin" />
                      <p className="text-sm font-bold text-slate-400 uppercase tracking-widest animate-pulse">Scanning XRPL Ledger...</p>
                    </div>
                  ) : nodeActivityModal.transactions.length === 0 ? (
                    <div className="text-center py-20 bg-black/20 rounded-2xl border border-dashed border-white/5">
                      <div className="w-16 h-16 bg-white/5 rounded-2xl flex items-center justify-center mx-auto mb-4 text-slate-600">
                        <History size={32} />
                      </div>
                      <p className="text-slate-500 text-xs font-bold uppercase tracking-widest">No transaction history found on-chain</p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {nodeActivityModal.transactions.map((tx: any, idx: number) => {
                        // The transaction data can be in tx.tx or the item itself depending on library version/format
                        const data = tx.tx || (tx.TransactionType ? tx : {});
                        const txHash = data.hash || tx.hash || data.Hash || tx.Hash;
                        
                        // XRP Ledger addresses are case-sensitive. Use exact match for destination.
                        const isDeposit = data.Destination === nodeActivityModal.address;
                        
                        // Resilient amount parsing covering more transaction types
                        let amountText = 'No value';
                        const rawAmount = data.Amount || data.LimitAmount || data.TakerGets || data.DeliverMin;
                        
                        if (rawAmount) {
                           if (typeof rawAmount === 'string') {
                              amountText = `${dropsToXrp(rawAmount)} XRP`;
                           } else if (rawAmount.value && rawAmount.currency) {
                              amountText = `${rawAmount.value} ${rawAmount.currency}`;
                           } else {
                              amountText = JSON.stringify(rawAmount);
                           }
                        } else if (data.TransactionType === 'TrustSet' && data.LimitAmount) {
                            // Already handled by rawAmount check but being explicit
                            const la = data.LimitAmount;
                            amountText = typeof la === 'string' ? `${dropsToXrp(la)} XRP` : `${la.value} ${la.currency}`;
                        }
                        
                        // Correctly handle the XRP Epoch date (starts at Jan 1, 2000)
                        const rawDate = data.date || tx.date;
                        const txDate = rawDate ? new Date((rawDate + 946684800) * 1000) : new Date();
                        
                        // Extract addresses safely
                        const sender = data.Account || tx.Account;
                        const target = data.Destination || tx.Destination || data.Target || tx.Target;
                        
                        return (
                          <div key={idx} className="p-4 bg-white/5 rounded-2xl border border-white/10 hover:border-blue-500/30 transition-all group relative overflow-hidden">
                             <div className="absolute inset-0 bg-blue-500/5 opacity-0 group-hover:opacity-100 transition-opacity" />
                            <div className="relative z-10 flex justify-between items-start gap-4">
                              <div className="flex items-center gap-3">
                                <div className={cn(
                                  "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-lg",
                                  isDeposit ? "bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/30" : "bg-blue-500/20 text-blue-400 ring-1 ring-blue-500/30"
                                )}>
                                  {isDeposit ? <ArrowDownRight size={18} /> : <ArrowUpRight size={18} />}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-[10px] font-black text-white uppercase tracking-widest flex items-center gap-2">
                                    {isDeposit ? 'Incoming Fund' : 'Outgoing Activity'}
                                    <span className="w-1 h-1 rounded-full bg-slate-700" />
                                    <span className="text-slate-500 font-bold">{data.TransactionType || 'TX'}</span>
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate max-w-[200px]" title={txHash}>
                                    Hash: {txHash ? `${txHash.slice(0, 8)}...${txHash.slice(-8)}` : 'UNKNOWN'}
                                  </div>
                                </div>
                              </div>
                              <div className="text-right">
                                <div className={cn(
                                  "text-sm font-black font-mono tracking-tight",
                                  isDeposit ? "text-emerald-400" : "text-blue-400"
                                )}>
                                  {isDeposit ? '+' : '-'}{amountText}
                                </div>
                                <div className="text-[10px] text-slate-600 font-bold uppercase mt-1">
                                  {txDate.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                                </div>
                              </div>
                            </div>
                            
                            <div className="mt-4 pt-4 border-t border-white/5 flex items-center justify-between relative z-10">
                               <div className="flex gap-4">
                                  <div className="flex flex-col">
                                     <span className="text-[8px] font-bold text-slate-500 uppercase tracking-widest">Sender</span>
                                     <span className="text-[10px] text-slate-300 font-mono truncate max-w-[100px]" title={sender}>{sender ? `${sender.slice(0, 6)}...${sender.slice(-4)}` : 'N/A'}</span>
                                  </div>
                                  <div className="flex flex-col">
                                     <span className="text-[8px] font-bold text-slate-500 uppercase tracking-widest">Target</span>
                                     <span className="text-[10px] text-slate-300 font-mono truncate max-w-[100px]" title={target}>{target ? `${target.slice(0, 6)}...${target.slice(-4)}` : (data.TransactionType === 'TrustSet' ? 'Ledger (Trust)' : 'N/A')}</span>
                                  </div>
                               </div>
                               {txHash && (
                                 <a 
                                   href={`https://xrpscan.com/tx/${txHash}`}
                                   target="_blank"
                                   rel="noopener noreferrer"
                                   className="px-3 py-1.5 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20 text-[10px] font-black hover:bg-blue-500/20 transition-all flex items-center gap-1.5 uppercase tracking-widest"
                                 >
                                   XRPSCAN <ExternalLink size={10} />
                                 </a>
                               )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                
                <div className="p-4 bg-white/5 border-t border-white/10 flex items-center justify-center">
                   <p className="text-[8px] font-bold text-slate-600 uppercase tracking-widest">Real-time ledger data provided by XRPL Labs</p>
                </div>
              </motion.div>
            </div>
          )}
      </AnimatePresence>
    </div>
  );
}
