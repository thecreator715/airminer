// AIRMINER shared data for the static site: claims, the online list, the wallet registry and admin grants.
// No wallet keys. The admin password is the ADMIN_PASSWORD secret.
const ORIGINS = ['https://thecreator715.github.io', 'http://localhost:3000', 'https://airminer.app'];
const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
const mod = (a, m) => ((a % m) + m) % m;
const pow = (b, e, m) => { let r = 1n; for (b = mod(b, m); e; e >>= 1n) { if (e & 1n) r = r * b % m; b = b * b % m; } return r; };
const inv = (a, m) => pow(a, m - 2n, m);
const add = (a, b) => {
  if (!a) return b; if (!b) return a;
  if (a[0] === b[0] && mod(a[1] + b[1], P) === 0n) return null;
  const l = a[0] === b[0] ? 3n * a[0] * a[0] * inv(2n * a[1], P) : (b[1] - a[1]) * inv(mod(b[0] - a[0], P), P);
  const x = mod(l * l - a[0] - b[0], P);
  return [x, mod(l * (a[0] - x) - a[1], P)];
};
const mul = (k, pt) => { let r = null; for (; k; k >>= 1n) { if (k & 1n) r = add(r, pt); pt = add(pt, pt); } return r; };
const bytes = (hex) => new Uint8Array((hex.match(/../g) || []).map((h) => parseInt(h, 16)));
const big = (u8) => u8.reduce((n, b) => (n << 8n) | BigInt(b), 0n);
const sha = async (alg, data) => new Uint8Array(await crypto.subtle.digest(alg, data));

function secpVerify(hash, der, pub) {
  if (der[0] !== 0x30 || der[2] !== 0x02) return false;
  const rl = der[3], r = big(der.slice(4, 4 + rl));
  if (der[4 + rl] !== 0x02) return false;
  const s = big(der.slice(6 + rl, 6 + rl + der[5 + rl]));
  if (r <= 0n || r >= N || s <= 0n || s >= N) return false;
  const x = big(pub.slice(1));
  let y = pow(x * x * x + 7n, (P + 1n) / 4n, P);
  if (mod(y * y - x * x * x - 7n, P) !== 0n) return false;
  if ((y & 1n) !== BigInt(pub[0] & 1)) y = P - y;
  const w = inv(s, N);
  const pt = add(mul(mod(big(hash) * w, N), G), mul(mod(r * w, N), [x, y]));
  return !!pt && mod(pt[0], N) === r;
}

function ripemd160(msg) {
  const r1 = [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,7,4,13,1,10,6,15,3,12,0,9,5,2,14,11,8,3,10,14,4,9,15,8,1,2,7,0,6,13,11,5,12,1,9,11,10,0,8,12,4,13,3,7,15,14,5,6,2,4,0,5,9,7,12,2,10,14,1,3,8,11,6,15,13];
  const r2 = [5,14,7,0,9,2,11,4,13,6,15,8,1,10,3,12,6,11,3,7,0,13,5,10,14,15,8,12,4,9,1,2,15,5,1,3,7,14,6,9,11,8,12,2,10,0,4,13,8,6,4,1,3,11,15,0,5,12,2,13,9,7,10,14,12,15,10,4,1,5,8,7,6,2,13,14,0,3,9,11];
  const s1 = [11,14,15,12,5,8,7,9,11,13,14,15,6,7,9,8,7,6,8,13,11,9,7,15,7,12,15,9,11,7,13,12,11,13,6,7,14,9,13,15,14,8,13,6,5,12,7,5,11,12,14,15,14,15,9,8,9,14,5,6,8,6,5,12,9,15,5,11,6,8,13,12,5,12,13,14,11,8,5,6];
  const s2 = [8,9,9,11,13,15,15,5,7,7,8,11,14,14,12,6,9,13,15,7,12,8,9,11,7,7,12,7,6,15,13,11,9,7,15,11,8,6,6,14,12,13,5,14,13,13,7,5,15,5,8,11,14,14,6,14,6,9,12,9,12,5,15,8,8,5,12,9,12,5,14,6,8,13,6,5,15,13,11,11];
  const f = (j, x, y, z) => j < 16 ? x ^ y ^ z : j < 32 ? (x & y) | (~x & z) : j < 48 ? (x | ~y) ^ z : j < 64 ? (x & z) | (y & ~z) : x ^ (y | ~z);
  const K1 = [0, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xa953fd4e], K2 = [0x50a28be6, 0x5c4dd124, 0x6d703ef3, 0x7a6d76e9, 0];
  const rol = (x, n) => (x << n) | (x >>> (32 - n));
  const data = new Uint8Array(((msg.length + 72) >> 6) << 6);
  data.set(msg); data[msg.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(data.length - 8, msg.length * 8, true);
  let h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let o = 0; o < data.length; o += 64) {
    let [a, b, c, d, e] = h, [A, B, C, D, E] = h;
    for (let j = 0; j < 80; j++) {
      let t = (rol((a + f(j, b, c, d) + view.getUint32(o + 4 * r1[j], true) + K1[j >> 4]) | 0, s1[j]) + e) | 0;
      a = e; e = d; d = rol(c, 10); c = b; b = t;
      t = (rol((A + f(79 - j, B, C, D) + view.getUint32(o + 4 * r2[j], true) + K2[j >> 4]) | 0, s2[j]) + E) | 0;
      A = E; E = D; D = rol(C, 10); C = B; B = t;
    }
    h = [(h[1] + c + D) | 0, (h[2] + d + E) | 0, (h[3] + e + A) | 0, (h[4] + a + B) | 0, (h[0] + b + C) | 0];
  }
  const out = new DataView(new ArrayBuffer(20));
  h.forEach((v, i) => out.setUint32(4 * i, v >>> 0, true));
  return new Uint8Array(out.buffer);
}

const ALPHABET = 'rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz';
export async function addressOf(pubHex) {
  const id = ripemd160(await sha('SHA-256', bytes(pubHex)));
  const body = new Uint8Array([0, ...id]);
  const check = (await sha('SHA-256', await sha('SHA-256', body))).slice(0, 4);
  const full = new Uint8Array([...body, ...check]);
  let n = big(full), out = '';
  while (n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of full) { if (b) break; out = ALPHABET[0] + out; }
  return out;
}

export async function verifySignature(message, signature, publicKey) {
  if (!/^[0-9A-Fa-f]{66}$/.test(publicKey) || !/^[0-9A-Fa-f]{128,144}$/.test(signature)) return false;
  const data = new TextEncoder().encode(message);
  const pub = bytes(publicKey);
  if (pub[0] === 0xed) {
    const key = await crypto.subtle.importKey('raw', pub.slice(1), { name: 'Ed25519' }, false, ['verify']);
    return crypto.subtle.verify('Ed25519', key, bytes(signature), data);
  }
  return secpVerify((await sha('SHA-512', data)).slice(0, 32), bytes(signature), pub);
}

const ADDRESS = /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/;
const network = (v) => (v === 'LUMA' ? 'LUMA' : 'XRPL');
const count = (v) => Math.max(0, Math.min(100000, Math.floor(Number(v)) || 0));
const count0 = (v) => Math.max(0, Math.floor(Number(v)) || 0);
const amount = (v) => (Number.isFinite(Number(v)) ? String(v).slice(0, 24) : '0');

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
  const [a, b] = await Promise.all([String(body.password || ''), env.ADMIN_PASSWORD].map((v) => sha('SHA-256', new TextEncoder().encode(v))));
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

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const headers = {
      'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type',
      Vary: 'Origin', 'Cache-Control': 'no-store',
    };
    const json = (body, status = 200) => Response.json(body, { status, headers });
    if (req.method === 'OPTIONS') return new Response(null, { headers });
    const url = new URL(req.url);
    try {
      let body = {};
      if (req.method === 'POST') {
        const text = await req.text();
        if (text.length > 2000) return json({ error: 'Too large' }, 413);
        try { body = JSON.parse(text) || {}; } catch { return json({ error: 'Bad JSON' }, 400); }
      }
      if (url.pathname === '/api/health') return json({ status: 'ok' });
      if (url.pathname === '/api/luma/status') return json({ ready: false, address: null });
      if (url.pathname === '/api/luma/collect') return json({ error: 'LUMA payouts are not switched on yet.' }, 503);

      const adminPath = url.pathname.match(/^\/api\/admin\/(overview|grant)$/);
      if (adminPath && req.method === 'POST') return await admin(req, env, adminPath[1], body, json);
      const grants = url.pathname.match(/^\/api\/grants\/([^/]+)$/);
      if (grants && req.method === 'GET' && ADDRESS.test(grants[1])) return json(await grantsFor(env.DB, network(url.searchParams.get('network')), grants[1]));

      const claim = url.pathname.match(/^\/api\/claims\/(free-miner|airdrop)$/);
      if (claim && req.method === 'POST') {
        const { address, ts, publicKey, signature } = body;
        const net = network(body.network);
        if (!ADDRESS.test(address || '') || Math.abs(Date.now() - ts) > 600000) return json({ error: 'Invalid request' }, 400);
        const ok = await verifySignature(`airminer-claim|${claim[1]}|${net}|${address}|${ts}`, signature || '', publicKey || '')
          && (await addressOf(publicKey)) === address;
        if (!ok) return json({ error: 'Signature does not match this wallet' }, 403);
        await env.DB.prepare('INSERT OR IGNORE INTO claims (network, address, type, at) VALUES (?, ?, ?, ?)').bind(net, address, claim[1], Date.now()).run();
        return json({ success: true });
      }
      const read = url.pathname.match(/^\/api\/claims\/([^/]+)$/);
      if (read && req.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT type FROM claims WHERE network = ? AND address = ?').bind(network(url.searchParams.get('network')), read[1]).all();
        return json({ freeMiner: results.some((r) => r.type === 'free-miner'), airdrop: results.some((r) => r.type === 'airdrop') });
      }

      if (url.pathname === '/api/presence') {
        const now = Date.now();
        if (req.method === 'POST' && ADDRESS.test(body.address || '')) {
          const data = {
            address: body.address, xrpBalance: amount(body.xrpBalance), airBalance: amount(body.airBalance),
            platformMiners: count(body.platformMiners), oracleMiners: count(body.oracleMiners), masterNodes: count(body.masterNodes),
          };
          await env.DB.prepare('INSERT INTO presence (address, data, at) VALUES (?1, ?2, ?3) ON CONFLICT(address) DO UPDATE SET data = ?2, at = ?3')
            .bind(body.address, JSON.stringify(data), now).run();
          // The permanent registry the admin page reads. Reported by the app, so informational only.
          const record = { ...data, activeMiners: count(body.activeMiners), airNodes: count(body.airNodes), boosts: count(body.boosts), mbps: count(body.mbps), gpu: !!body.gpu, lastCollect: count0(body.lastCollect) };
          await env.DB.prepare('INSERT INTO wallets (network, address, data, first_seen, last_seen) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT(network, address) DO UPDATE SET data = ?3, last_seen = ?4')
            .bind(network(body.network), body.address, JSON.stringify(record), now).run();
        }
        await env.DB.prepare('DELETE FROM presence WHERE at < ?').bind(now - 180000).run();
        const { results } = await env.DB.prepare('SELECT data, at FROM presence ORDER BY at DESC LIMIT 200').all();
        return json(results.map((r) => ({ ...JSON.parse(r.data), socketId: JSON.parse(r.data).address, lastActive: r.at })));
      }
      return json({ error: 'Not found' }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: 'Server error' }, 500);
    }
  },
};
