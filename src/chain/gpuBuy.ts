import { Wallet, convertStringToHex, dropsToXrp, xrpToDrops } from 'xrpl';
import { ChainClient } from './client';
import { CHAIN, nodeUrl } from './config';
import { mintMiner } from './mint';
import { GPU_PRICE, GPU_URI } from './gpu';

const TYPE = convertStringToHex('AIRMINER_PURCHASE');
const DATA = convertStringToHex('GPU');
const URI = convertStringToHex(GPU_URI).toUpperCase();

async function withClient<T>(fn: (c: ChainClient) => Promise<T>) {
  const client = new ChainClient(nodeUrl(), { connectionTimeout: 7000 });
  await client.connect();
  try { return await fn(client); } finally { await client.disconnect(); }
}
const token = async (c: ChainClient, account: string): Promise<string | null> => {
  const r: any = await c.request({ command: 'account_nfts', account } as any);
  return r.result.account_nfts.find((n: any) => n.URI?.toUpperCase() === URI)?.NFTokenID ?? null;
};
const paid = async (c: ChainClient, account: string) => {
  let marker: unknown;
  for (let page = 0; page < 10; page++) {
    const r: any = await c.request({ command: 'account_tx', account, limit: 200, marker } as any);
    const hit = r.result.transactions.some((row: any) => {
      const tx = row.tx_json || row.tx;
      const amount = row.meta?.delivered_amount ?? tx?.Amount;
      return row.meta?.TransactionResult === 'tesSUCCESS' && tx?.TransactionType === 'Payment' && tx.Account === account
        && tx.Destination === CHAIN.feeWallet && typeof amount === 'string' && Number(dropsToXrp(amount)) >= GPU_PRICE
        && tx.Memos?.some((m: any) => m.Memo?.MemoData?.toUpperCase() === DATA.toUpperCase());
    });
    if (hit) return true;
    marker = r.result.marker;
    if (!marker) break;
  }
  return false;
};

export const gpuToken = (account: string) => withClient(c => token(c, account));

/** Pays once (never again if an earlier payment is on the ledger) and mints the GPU miner. */
export const buyGpu = (seed: string) => withClient(async c => {
  const wallet = Wallet.fromSeed(seed);
  const owned = await token(c, wallet.address);
  if (owned) return owned;
  if (!(await paid(c, wallet.address))) {
    const done: any = await c.submitAndWait({
      TransactionType: 'Payment', Account: wallet.address, Destination: CHAIN.feeWallet, Amount: xrpToDrops(GPU_PRICE),
      Memos: [{ Memo: { MemoType: TYPE, MemoData: DATA } }],
    }, { wallet });
    if (done.result.meta?.TransactionResult !== 'tesSUCCESS') throw new Error(`Payment failed: ${done.result.meta?.TransactionResult}`);
  }
  return mintMiner(c, wallet, GPU_URI);
});
