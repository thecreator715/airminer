import { Client } from 'xrpl';
import { CHAIN, IS_LUMA } from './config';

// The fee wallet seed is not part of this code, so XRPL purchases cannot be delivered. A static host
// has no payout server either. Refuse those payments before anything is signed.
const STATIC_HOST = import.meta.env.VITE_STATIC === '1';
function refuseUndeliverable(tx: any) {
  if (typeof tx === 'object' && tx?.Destination === CHAIN.feeWallet && (!IS_LUMA || STATIC_HOST)) {
    throw new Error('Purchases and fee payments are switched off on this site, because nothing could be delivered. Nothing was sent.');
  }
}

/**
 * xrpl.js v4 returns account_tx rows as `tx_json` with `DeliverMax`; the app reads `tx` and `Amount`.
 * Normalising here fixes history, collection cooldowns and participant scans in one place.
 */
export class ChainClient extends Client {
  constructor(url: string, opts?: ConstructorParameters<typeof Client>[1]) {
    super(url, opts);
    for (const name of ['autofill', 'submit', 'submitAndWait'] as const) {
      const original = (this as any)[name].bind(this);
      (this as any)[name] = async (tx: any, ...rest: any[]) => {
        refuseUndeliverable(tx);
        return original(tx, ...rest);
      };
    }
    const raw = this.request.bind(this) as (req: any) => Promise<any>;
    (this as any).request = async (req: any) => {
      const res = await raw(req);
      // account_nfts returns one page (100 by default); follow the marker so large wallets are counted in full.
      if (req?.command === 'account_nfts' && !req.marker && !req.limit) {
        let marker = res?.result?.marker;
        while (marker) {
          const page = await raw({ ...req, marker });
          res.result.account_nfts.push(...page.result.account_nfts);
          marker = page.result.marker;
        }
        delete res.result.marker;
      }
      if (req?.command === 'account_tx') {
        for (const row of res?.result?.transactions ?? []) {
          const t = row.tx_json;
          if (!t) continue;
          if (t.Amount === undefined && t.DeliverMax !== undefined) t.Amount = t.DeliverMax;
          if (t.hash === undefined) t.hash = row.hash;
          row.tx = t;
        }
      }
      return res;
    };
  }
}
