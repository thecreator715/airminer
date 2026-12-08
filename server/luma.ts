/** Payout routes for the Node server, keeping its records in a local file. */
import fs from "fs";
import path from "path";
import type { Express } from "express";
import { Paid, Store, chains, collect, status } from "./payoutCore";

const FILE = path.join(process.cwd(), "luma-payouts.json");
type Data = { paid: Record<string, Paid>; log: any[] };
// A corrupt file must stop payouts, not silently reset everyone's clock.
const load = (): Data => (fs.existsSync(FILE) ? { paid: {}, log: [], ...JSON.parse(fs.readFileSync(FILE, "utf8")) } : { paid: {}, log: [] });
const change = (fn: (d: Data) => void) => {
  const d = load();
  fn(d);
  fs.writeFileSync(FILE + ".tmp", JSON.stringify(d, null, 2));
  fs.renameSync(FILE + ".tmp", FILE);
};

const locked = new Set<string>();
const store: Store = {
  lock: async (c) => !locked.has(c) && !!locked.add(c),
  unlock: async (c) => void locked.delete(c),
  get: async (k, a) => load().paid[`${k}:${a}`] ?? null,
  set: async (k, a, v) => change((d) => { if (v) d.paid[`${k}:${a}`] = v; else delete d.paid[`${k}:${a}`]; }),
  spent: async (c, a, since) => load().log.filter((e) => e.chain === c && e.asset === a && e.at >= since).reduce((n, e) => n + e.amount, 0),
  log: async (entry) => change((d) => { d.log = [...d.log.slice(-5000), entry]; }),
  unlog: async (hash) => change((d) => { d.log = d.log.filter((e) => e.hash !== hash); }),
};

export function mountLuma(app: Express) {
  for (const chain of Object.values(chains(process.env))) {
    app.get(`/api/${chain.id}/status`, async (_req, res) => res.json(await status(chain, process.env[chain.seedVar])));
    app.post(`/api/${chain.id}/collect`, async (req, res) => {
      try {
        const [code, body] = await collect(chain, process.env, store, req.body);
        res.status(code).json(body);
      } catch (e: any) {
        console.error(e);
        res.status(500).json({ error: "Payout failed" });
      }
    });
  }
}
