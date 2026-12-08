import { Wallet, convertStringToHex, dropsToXrp, xrpToDrops } from 'xrpl';
import { ChainClient } from './client';
import { CHAIN, nodeUrl, storageKey, wireAddress } from './config';

/** One-time fee, paid in the native coin, that switches on RLUSD (XRPL) or USD (LUMA) rewards. */
export const ACTIVATION_FEE = 25;
const MEMO = convertStringToHex('AIRMINER_USD_ACTIVATE');
const KEY = () => storageKey('airminer_usd_active');
export const ACTIVATION_EVENT = 'airminer-usd-active';

function activeList(): string[] {
  try { return JSON.parse(localStorage.getItem(KEY()) || '[]'); } catch { return []; }
}

export const isUsdActive = (address?: string | null) => !!address && activeList().includes(wireAddress(address));

function remember(address: string) {
  const next = Array.from(new Set([...activeList(), address]));
  try { localStorage.setItem(KEY(), JSON.stringify(next)); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(ACTIVATION_EVENT));
}

/** Looks for an earlier activation payment on the ledger, so an imported wallet is not charged twice. */
export async function checkActivation(address: string): Promise<boolean> {
  const account = wireAddress(address);
  if (isUsdActive(account)) return true;
  const client = new ChainClient(nodeUrl(), { connectionTimeout: 7000 });
  await client.connect();
  try {
    let marker: unknown;
    do {
      const res: any = await client.request({ command: 'account_tx', account, limit: 200, marker } as any);
      const paid = res.result.transactions.some((row: any) => {
        const tx = row.tx_json || row.tx;
        const amount = row.meta?.delivered_amount ?? tx?.Amount;
        return row.meta?.TransactionResult === 'tesSUCCESS' && tx?.TransactionType === 'Payment'
          && tx.Account === account && [CHAIN.feeWallet, ...CHAIN.oldFeeWallets].includes(tx.Destination)
          && tx.Memos?.some((m: any) => m.Memo?.MemoType?.toUpperCase() === MEMO.toUpperCase())
          && typeof amount === 'string' && Number(dropsToXrp(amount)) >= ACTIVATION_FEE;
      });
      if (paid) { remember(account); return true; }
      marker = res.result.marker;
    } while (marker);
    return false;
  } finally {
    await client.disconnect();
  }
}

export async function activateUsd(seed: string): Promise<void> {
  const wallet = Wallet.fromSeed(seed);
  if (await checkActivation(wallet.address)) return;
  const client = new ChainClient(nodeUrl(), { connectionTimeout: 7000 });
  await client.connect();
  try {
    const done: any = await client.submitAndWait({
      TransactionType: 'Payment',
      Account: wallet.address,
      Destination: CHAIN.feeWallet,
      Amount: xrpToDrops(ACTIVATION_FEE),
      Memos: [{ Memo: { MemoType: MEMO } }],
    }, { wallet });
    const result = done.result.meta?.TransactionResult;
    if (result !== 'tesSUCCESS') throw new Error(`Activation failed: ${result}`);
    remember(wallet.address);
  } finally {
    await client.disconnect();
  }
}
