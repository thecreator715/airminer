// AIRMINER payouts for XRPL and LUMA. The wallet seeds are Cloudflare secrets; records are in D1.
import { Store, chains, collect, status } from "../../server/payoutCore";

const ORIGINS = ["https://thecreator715.github.io", "http://localhost:3000", "https://airminer.app"];

const d1 = (DB: any): Store => {
  const q = (sql: string, ...args: any[]) => DB.prepare(sql).bind(...args);
  return {
    // The lock expires on its own in case a request is cut off.
    lock: async (c) => (await q("INSERT INTO payout_lock (chain, until) VALUES (?1, ?2) ON CONFLICT(chain) DO UPDATE SET until = ?2 WHERE until < ?3",
      c, Date.now() + 90000, Date.now()).run()).meta.changes > 0,
    unlock: async (c) => { await q("DELETE FROM payout_lock WHERE chain = ?", c).run(); },
    get: async (k, a) => {
      const row: any = await q("SELECT last, upto, pending FROM payouts WHERE key = ? AND asset = ?", k, a).first();
      return row ? { last: row.last, upto: row.upto, ...(row.pending ? { pending: JSON.parse(row.pending) } : {}) } : null;
    },
    set: async (k, a, v) => {
      if (!v) await q("DELETE FROM payouts WHERE key = ? AND asset = ?", k, a).run();
      else await q("INSERT INTO payouts (key, asset, last, upto, pending) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(key, asset) DO UPDATE SET last = ?3, upto = ?4, pending = ?5",
        k, a, v.last, v.upto, v.pending ? JSON.stringify(v.pending) : null).run();
    },
    spent: async (c, a, since) => (await q("SELECT COALESCE(SUM(amount), 0) AS n FROM payout_log WHERE chain = ? AND asset = ? AND at >= ?", c, a, since).first()).n,
    log: async (e) => { await q("INSERT INTO payout_log (chain, asset, amount, address, hash, at) VALUES (?, ?, ?, ?, ?, ?)", e.chain, e.asset, e.amount, e.address, e.hash, e.at).run(); },
    grant: async (c, address) => {
      try {
        const r: any = await q("SELECT miners, since, blocked FROM grants WHERE network = ? AND address = ?", c.toUpperCase(), address).first();
        return r ? { miners: r.miners, since: r.since, blocked: !!r.blocked } : null;
      } catch (e: any) {
        if (String(e?.message).includes("no such table")) return null;
        throw e;
      }
    },
    unlog: async (hash) => { await q("DELETE FROM payout_log WHERE hash = ?", hash).run(); },
  };
};

export default {
  async fetch(req: Request, env: any) {
    const origin = req.headers.get("Origin") || "";
    const headers = {
      "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type",
      Vary: "Origin", "Cache-Control": "no-store",
    };
    const json = (body: unknown, code = 200) => Response.json(body, { status: code, headers });
    if (req.method === "OPTIONS") return new Response(null, { headers });
    const match = new URL(req.url).pathname.match(/^\/api\/(xrpl|luma)\/(status|collect)$/);
    if (!match) return json({ error: "Not found" }, 404);
    const chain = chains(env)[match[1] as "xrpl" | "luma"];
    try {
      if (match[2] === "status") return json(await status(chain, env[chain.seedVar]));
      if (req.method !== "POST") return json({ error: "Not found" }, 404);
      const text = await req.text();
      if (text.length > 2000) return json({ error: "Too large" }, 413);
      let body: any;
      try { body = JSON.parse(text); } catch { return json({ error: "Bad JSON" }, 400); }
      const [code, out] = await collect(chain, env, d1(env.DB), body);
      return json(out, code);
    } catch (e) {
      console.error(e);
      return json({ error: "Server error" }, 500);
    }
  },
};
