import { Client } from 'xrpl';
import { CHAIN } from './config';
import { payoutsReady } from './payout';
import { limited, pause } from './rate';

// Money sent to the fee wallet is only worth anything if rewards can come back, so refuse it
// before signing unless a payout server is answering.
async function refuseUndeliverable(tx: any) {
  if (typeof tx === 'object' && tx?.Destination === CHAIN.feeWallet && !(await payoutsReady())) {
    throw new Error('Purchases and fee payments are switched off here, because nothing could be delivered. Nothing was sent.');
  }
}

/**
 * xrpl.js v4 returns account_tx rows as `tx_json` with `DeliverMax`; the app reads `tx` and `Amount`.
 * Normalising here fixes history, collection cooldowns and participant scans in one place.
 */
export class ChainClient extends Client {
  constructor(url: string, opts?: ConstructorParameters<typeof Client>[1]) {
    super(url, { connectionTimeout: 8000, ...opts });
    const open = this.connect.bind(this);
    this.connect = async () => {
      // Each app action makes its own client, so one dead node would otherwise break that action.
      const urls = [url, ...CHAIN.nodes.filter(n => n !== url)];
      for (let i = 0; ; i++) {
        (this as any).connection.url = urls[i];
        try { return await open(); } catch (e) {
          if (i >= urls.length - 1) throw e;
        }
      }
    };
    for (const name of ['autofill', 'submit', 'submitAndWait'] as const) {
      const original = (this as any)[name].bind(this);
      (this as any)[name] = async (tx: any, ...rest: any[]) => {
        await refuseUndeliverable(tx);
        return original(tx, ...rest);
      };
    }
    const once = this.request.bind(this) as (req: any) => Promise<any>;
    // A server that refuses a read for being busy is not an error to show anyone: ask another one, then wait.
    const elsewhere = async (req: any, skip: string) => {
      for (const other of CHAIN.nodes.filter(n => n !== skip)) {
        const c = new Client(other, { connectionTimeout: 5000 });
        try { await c.connect(); return await c.request(req); } catch { /* try the next */ } finally { c.disconnect().catch(() => {}); }
      }
      return null;
    };
    const raw = async (req: any) => {
      for (let attempt = 0; ; attempt++) {
        try { return await once(req); } catch (e: any) {
          if (attempt >= 4 || !limited(e)) throw e;
          // A page marker only means something to the server that issued it.
          if (!attempt && req?.command !== 'submit' && !req?.marker) {
            const res: any = await elsewhere(req, this.url);
            // A marker from that server cannot be continued here, so wait instead of taking a partial page.
            if (res && !res.result?.marker) return res;
          }
          await pause(e, attempt);
        }
      }
    };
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
