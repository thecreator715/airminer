import { convertStringToHex, type Wallet } from 'xrpl';
import type { ChainClient } from './client';
import { storageKey } from './config';

/** Mints one miner NFT and returns its token id. Throws unless the ledger confirms it. */
export async function mintMiner(client: ChainClient, wallet: Wallet, uri: string): Promise<string> {
  const mine = async () => {
    const r: any = await client.request({ command: 'account_nfts', account: wallet.address });
    const hex = convertStringToHex(uri).toUpperCase();
    return r.result.account_nfts.filter((n: any) => n.URI?.toUpperCase() === hex).map((n: any) => n.NFTokenID as string);
  };
  const before = new Set(await mine());
  const res: any = await client.submitAndWait({
    TransactionType: 'NFTokenMint', Account: wallet.address, URI: convertStringToHex(uri), Flags: 8, NFTokenTaxon: 1000,
  } as any, { wallet });
  if (res.result.meta?.TransactionResult !== 'tesSUCCESS') throw new Error(res.result.meta?.TransactionResult || 'Mint failed');
  const id = res.result.meta.nftoken_id || (await mine()).find((i: string) => !before.has(i));
  if (!id) throw new Error('Minted, but the new token could not be read yet. Refresh the wallet to see it.');
  return id;
}

/** Mints that were already paid for (by XRP or by burning miners) and have not happened yet. */
export type Owed = { platform: number; oracle: number; burnCredit: number };
export const OWED_EVENT = 'airminer-owed';
const KEY = () => storageKey('airminer_owed_mints');
const all = (): Record<string, Owed> => {
  try { return JSON.parse(localStorage.getItem(KEY()) || '{}') || {}; } catch { return {}; }
};
export const getOwed = (address: string): Owed => ({ platform: 0, oracle: 0, burnCredit: 0, ...all()[address] });
export function addOwed(address: string, key: keyof Owed, n: number) {
  const map = all();
  const cur = getOwed(address);
  map[address] = { ...cur, [key]: Math.max(0, cur[key] + n) };
  localStorage.setItem(KEY(), JSON.stringify(map));
  window.dispatchEvent(new Event(OWED_EVENT));
}
