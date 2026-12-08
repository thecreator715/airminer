/** Sends coins and tokens, and opens trust lines, on either ledger. Signs on this device only. */
import { Client, Wallet, convertStringToHex, dropsToXrp, isValidClassicAddress, xrpToDrops } from 'xrpl';
import { NetworkId, wireAddress } from './config';
import { NETS } from './portfolio';

export interface Asset { currency?: string; issuer?: string; name: string }
export interface Draft { tx: any; fee: string; notes: string[] }

async function withClient<T>(net: NetworkId, work: (c: Client) => Promise<T>): Promise<T> {
  let last: unknown;
  for (const url of NETS[net].nodes) {
    const c = new Client(url, { connectionTimeout: 7000 });
    try { await c.connect(); } catch (e) { last = e; continue; }
    try { return await work(c); } finally { c.disconnect().catch(() => {}); }
  }
  throw last instanceof Error ? last : new Error(`Could not reach ${net}.`);
}

const account = async (c: Client, address: string): Promise<any> => {
  try { return (await c.request({ command: 'account_info', account: address, ledger_index: 'validated' })).result.account_data; }
  catch (e: any) { if (e?.data?.error === 'actNotFound') return null; throw e; }
};

/** A three letter code is used as it is; a longer name is written in the ledger's 40 character form. */
export function currencyCode(input: string) {
  const s = input.trim();
  if (/^[0-9a-fA-F]{40}$/.test(s)) return s.toUpperCase();
  if (s.length === 3 && s.toUpperCase() !== 'XRP') return s;
  const hex = convertStringToHex(s);
  if (s.length < 3 || s.length === 3 || hex.length > 40) throw new Error('Enter a token code of 3 to 20 characters.');
  return hex.padEnd(40, '0');
}

function checkAddress(net: NetworkId, input: string) {
  if (net !== 'LUMA' && input.trim().startsWith('L')) throw new Error('That is a LUMA address. Switch to LUMA to send to it.');
  const to = wireAddress(input);
  if (!isValidClassicAddress(to)) throw new Error('That address is not valid.');
  return to;
}

/** Checks everything that can be checked before signing, and returns the exact transaction. */
export async function preparePayment(net: NetworkId, from: string, input: string, asset: Asset, amount: string, tag: string): Promise<Draft> {
  const to = checkAddress(net, input);
  if (to === from) throw new Error('That is this wallet’s own address.');
  const value = amount.trim();
  if (!/^\d+(\.\d+)?$/.test(value) || !(Number(value) > 0)) throw new Error('Enter an amount above zero.');
  if (tag.trim() && !(/^\d+$/.test(tag.trim()) && Number(tag) <= 4294967295)) throw new Error('A destination tag is a whole number.');
  const native = NETS[net].native;
  return withClient(net, async c => {
    const dest = await account(c, to);
    const notes: string[] = [];
    if (dest && (dest.Flags & 0x00020000) && !tag.trim()) throw new Error('The recipient requires a destination tag.');
    const tx: any = { TransactionType: 'Payment', Account: from, Destination: to };
    if (tag.trim()) tx.DestinationTag = Number(tag);
    const fees = (await c.request({ command: 'server_info' })).result.info.validated_ledger;
    if (!asset.currency) {
      if ((value.split('.')[1] || '').length > 6) throw new Error(`${native} has at most 6 decimal places.`);
      const base = fees?.reserve_base_xrp ?? 1;
      if (!dest && Number(value) < base) throw new Error(`That wallet is not funded yet. The first payment must be at least ${base} ${native}.`);
      const me = await account(c, from);
      const free = Number(dropsToXrp(me.Balance)) - base - (fees?.reserve_inc_xrp ?? 0.2) * me.OwnerCount;
      if (Number(value) >= free) throw new Error(`Only ${Math.max(0, free).toFixed(6)} ${native} is spendable, and the network fee comes out of that too.`);
      tx.Amount = xrpToDrops(value);
    } else {
      if (!dest) throw new Error('That wallet is not funded yet, so it cannot hold tokens.');
      const issuer = asset.issuer!;
      tx.Amount = { currency: asset.currency, issuer, value };
      if (to !== issuer) {
        const lines = (await c.request({ command: 'account_lines', account: to, peer: issuer, ledger_index: 'validated' })).result.lines;
        if (!lines.some((l: any) => l.currency === asset.currency)) throw new Error(`The recipient has no trust line for ${asset.name} yet. They add the token first, then you can send.`);
      }
      if (issuer === from) notes.push(`This wallet is the issuer, so this creates ${value} new ${asset.name}.`);
      else if (to !== issuer) {
        const rate = (await account(c, issuer))?.TransferRate;
        if (rate > 1e9) {
          tx.SendMax = { currency: asset.currency, issuer, value: String(Number((Number(value) * rate / 1e9).toPrecision(15))) };
          notes.push(`The issuer charges a ${((rate / 1e9 - 1) * 100).toFixed(3)}% transfer fee, so you spend ${tx.SendMax.value} ${asset.name}.`);
        }
      }
    }
    const filled = await c.autofill(tx);
    return { tx: filled, fee: `${dropsToXrp(filled.Fee!)} ${native}`, notes };
  });
}

export async function prepareTrust(net: NetworkId, from: string, name: string, issuerInput: string): Promise<Draft> {
  const currency = currencyCode(name);
  const issuer = checkAddress(net, issuerInput);
  if (issuer === from) throw new Error('A wallet cannot trust itself.');
  return withClient(net, async c => {
    if (!await account(c, issuer)) throw new Error('That issuer wallet is not funded on this network.');
    const fees = (await c.request({ command: 'server_info' })).result.info.validated_ledger;
    const filled: any = await c.autofill({ TransactionType: 'TrustSet', Account: from, LimitAmount: { currency, issuer, value: '1000000000000' }, Flags: 0x00020000 });
    return { tx: filled, fee: `${dropsToXrp(filled.Fee!)} ${NETS[net].native}`, notes: [`Holds ${fees?.reserve_inc_xrp ?? 0.2} ${NETS[net].native} in reserve while the token is added.`] };
  });
}

export async function submit(net: NetworkId, seed: string, draft: Draft): Promise<string> {
  const wallet = Wallet.fromSeed(seed);
  if (wallet.address !== draft.tx.Account) throw new Error('The saved key does not belong to this wallet. Nothing was sent.');
  const { tx_blob, hash } = wallet.sign(draft.tx);
  return withClient(net, async c => {
    let result: any;
    try { result = (await c.submitAndWait(tx_blob)).result; }
    catch (e: any) { throw new Error(`${e?.message || 'No answer'}. Check transaction ${hash.slice(0, 12)}… before sending again.`); }
    const code = result.meta?.TransactionResult;
    if (code !== 'tesSUCCESS') throw new Error(`The ledger refused it: ${code}.`);
    return hash;
  });
}
