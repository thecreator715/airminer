// Admin, grants and the wallet registry, in front of core.js (claims and the online list).
// No wallet keys. The admin password is the ADMIN_PASSWORD secret.
import core, { verifySignature, addressOf } from './core.js';
export { verifySignature, addressOf };

const ORIGINS = ['https://thecreator715.github.io', 'http://localhost:3000', 'https://airminer.app'];
const ADDRESS = /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/;
const network = (v) => (v === 'LUMA' ? 'LUMA' : 'XRPL');
const num = (v) => Math.max(0, Math.floor(Number(v)) || 0);
const sha = async (v) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));

const MAX_GIFT = 100;
const grantOut = (r) => ({ miners: r?.miners || 0, boost: r?.boost || 0, turboUntil: r?.turbo_until || 0, blocked: !!r?.blocked, since: r?.since || 0 });

async function grantsFor(DB, net, address) {
  const { results } = await DB.prepare("SELECT * FROM grants WHERE network = ?1 AND address IN (?2, '*')").bind(net, address).all();
  const own = grantOut(results.find((r) => r.address === address));
  const all = grantOut(results.find((r) => r.address === '*'));
  // '*' is an event for everyone: boost and turbo only.
  return { ...own, boost: own.boost + all.boost, turboUntil: Math.max(own.turboUntil, all.turboUntil) };
}

async function admin(req, env, path, body, json) {
  if (!env.ADMIN_PASSWORD) return json({ error: 'Admin is not set up on the server' }, 503);
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  const now = Date.now();
  // Slow down password guessing, per address and overall.
  const { results: fails } = await env.DB.prepare('SELECT ip FROM admin_fails WHERE at > ?').bind(now - 900000).all();
  if (fails.filter((f) => f.ip === ip).length >= 5 || fails.length >= 40) return json({ error: 'Too many wrong passwords. Wait 15 minutes.' }, 429);
  const [a, b] = await Promise.all([String(body.password || ''), env.ADMIN_PASSWORD].map((v) => sha(v)));
  if (a.reduce((d, v, i) => d | (v ^ b[i]), 0) !== 0) {
    await env.DB.prepare('INSERT INTO admin_fails (ip, at) VALUES (?, ?)').bind(ip, now).run();
    return json({ error: 'Wrong password' }, 401);
  }
  const rows = async (sql) => { try { return (await env.DB.prepare(sql).all()).results; } catch { return []; } };
  if (path === 'overview') {
    return json({
      now,
      wallets: (await rows('SELECT * FROM wallets ORDER BY last_seen DESC LIMIT 2000')).map((r) => ({ ...JSON.parse(r.data), network: r.network, address: r.address, firstSeen: r.first_seen, lastSeen: r.last_seen })),
      grants: (await rows('SELECT * FROM grants')).map((r) => ({ network: r.network, address: r.address, ...grantOut(r) })),
      claims: await rows('SELECT network, address, type, at FROM claims ORDER BY at DESC LIMIT 500'),
      payouts: await rows('SELECT chain, asset, amount, address, hash, at FROM payout_log ORDER BY at DESC LIMIT 500'),
    });
  }
  if (path === 'grant') {
    const net = network(body.network);
    const address = body.address;
    if (address !== '*' && !ADDRESS.test(address || '')) return json({ error: 'Not a wallet address' }, 400);
    const int = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v)) || 0));
    const old = await env.DB.prepare('SELECT since, miners FROM grants WHERE network = ? AND address = ?').bind(net, address).first();
    const miners = address === '*' ? 0 : int(body.miners, MAX_GIFT);
    const hours = int(body.turboHours, 720);
    await env.DB.prepare('INSERT INTO grants (network, address, miners, boost, turbo_until, blocked, since) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(network, address) DO UPDATE SET miners = ?3, boost = ?4, turbo_until = ?5, blocked = ?6, since = ?7')
      .bind(net, address, miners, int(body.boost, 1000), hours ? now + hours * 3600000 : 0, address !== '*' && body.blocked ? 1 : 0, old?.miners && old.since ? old.since : now).run();
    return json({ success: true, grant: await grantsFor(env.DB, net, address) });
  }
  return json({ error: 'Not found' }, 404);
}

// The permanent registry the admin page reads. Reported by the app, so informational only.
async function register(DB, b) {
  if (!ADDRESS.test(b.address || '')) return;
  const money = (v) => (Number.isFinite(Number(v)) ? String(v).slice(0, 24) : '0');
  const record = { xrpBalance: money(b.xrpBalance), airBalance: money(b.airBalance), platformMiners: num(b.platformMiners), oracleMiners: num(b.oracleMiners), activeMiners: num(b.activeMiners), mbps: num(b.mbps), gpu: !!b.gpu, lastCollect: num(b.lastCollect) };
  await DB.prepare('INSERT INTO wallets (network, address, data, first_seen, last_seen) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT(network, address) DO UPDATE SET data = ?3, last_seen = ?4')
    .bind(network(b.network), b.address, JSON.stringify(record), Date.now()).run();
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const adminPath = url.pathname.match(/^\/api\/admin\/(overview|grant)$/);
    const grants = url.pathname.match(/^\/api\/grants\/([^/]+)$/);
    const presence = url.pathname === '/api/presence' && req.method === 'POST';
    if (req.method === 'OPTIONS' || !(adminPath || grants || presence)) return core.fetch(req, env);
    const origin = req.headers.get('Origin') || '';
    const headers = { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], Vary: 'Origin', 'Cache-Control': 'no-store' };
    const json = (body, status = 200) => Response.json(body, { status, headers });
    try {
      let body = {};
      if (req.method === 'POST') {
        const text = await req.clone().text();
        if (text.length > 2000) return json({ error: 'Too large' }, 413);
        try { body = JSON.parse(text) || {}; } catch { return json({ error: 'Bad JSON' }, 400); }
      }
      if (presence) {
        await register(env.DB, body).catch((e) => console.error(e));
        return core.fetch(req, env);
      }
      if (adminPath && req.method === 'POST') return await admin(req, env, adminPath[1], body, json);
      if (grants && req.method === 'GET' && ADDRESS.test(grants[1])) return json(await grantsFor(env.DB, network(url.searchParams.get('network')), grants[1]));
      return json({ error: 'Not found' }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: 'Server error' }, 500);
    }
  },
};
