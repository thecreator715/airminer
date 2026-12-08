// Face ID / Touch ID (passkey) sign-in for the admin page, in front of worker.js.
// A passkey is added only after a password sign-in; changing ADMIN_PASSWORD revokes every passkey and session.
import worker from './worker.js';
export * from './worker.js';

const ORIGINS = ['https://thecreator715.github.io', 'http://localhost:3000', 'https://airminer.app'];
const SESSION_MS = 12 * 3600000;
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(String(s || '').replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sha = async (v) => new Uint8Array(await crypto.subtle.digest('SHA-256', typeof v === 'string' ? new TextEncoder().encode(v) : v));
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));

// WebAuthn gives an ASN.1 signature; WebCrypto wants the two 32-byte numbers side by side.
function rawSignature(der) {
  let at = der[1] & 0x80 ? 2 + (der[1] & 0x7f) : 2;
  const out = new Uint8Array(64);
  for (const end of [32, 64]) {
    const length = der[at + 1];
    let part = der.slice(at + 2, at + 2 + length);
    while (part.length > 32) part = part.slice(1);
    out.set(part, end - part.length);
    at += 2 + length;
  }
  return out;
}

async function useChallenge(DB, challenge) {
  const row = await DB.prepare('SELECT at FROM challenges WHERE challenge = ?').bind(challenge).first();
  if (!row) return false;
  await DB.prepare('DELETE FROM challenges WHERE challenge = ?').bind(challenge).run();
  return Date.now() - row.at < 300000;
}

async function newSession(DB, pw) {
  const session = random();
  await DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(Date.now()).run();
  await DB.prepare('INSERT INTO sessions (hash, pw, expires) VALUES (?, ?, ?)').bind(b64(await sha(session)), pw, Date.now() + SESSION_MS).run();
  return session;
}

const validSession = async (DB, session, pw) => !!(await DB.prepare('SELECT hash FROM sessions WHERE hash = ? AND pw = ? AND expires > ?').bind(b64(await sha(String(session))), pw, Date.now()).first());

async function verifyAssertion(DB, b, pw) {
  const key = await DB.prepare('SELECT public_key, origin FROM passkeys WHERE id = ? AND pw = ?').bind(String(b.id), pw).first();
  if (!key) return false;
  const clientData = unb64(b.clientData), auth = unb64(b.authenticator);
  const client = JSON.parse(new TextDecoder().decode(clientData));
  if (client.type !== 'webauthn.get' || client.origin !== key.origin || !ORIGINS.includes(client.origin)) return false;
  if (!(await useChallenge(DB, client.challenge))) return false;
  // For this site, with the person present and verified (face, finger or device code).
  if (auth.length < 37 || !same(auth.slice(0, 32), await sha(new URL(client.origin).hostname)) || (auth[32] & 5) !== 5) return false;
  const signed = new Uint8Array([...auth, ...(await sha(clientData))]);
  const publicKey = await crypto.subtle.importKey('spki', unb64(key.public_key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, rawSignature(unb64(b.signature)), signed);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const match = url.pathname.match(/^\/api\/admin\/(challenge|passkey|register|overview|grant)$/);
    if (!match || req.method !== 'POST' || !env.ADMIN_PASSWORD) return worker.fetch(req, env, ctx);
    const path = match[1];
    const origin = req.headers.get('Origin') || '';
    const headers = { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], Vary: 'Origin', 'Cache-Control': 'no-store' };
    const json = (body, status = 200) => Response.json(body, { status, headers });
    try {
      const text = await req.clone().text();
      if (text.length > 4000) return json({ error: 'Too large' }, 413);
      let b;
      try { b = JSON.parse(text) || {}; } catch { return json({ error: 'Bad JSON' }, 400); }
      const pw = b64(await sha(env.ADMIN_PASSWORD));
      const ip = req.headers.get('CF-Connecting-IP') || 'local';
      const forgive = () => env.DB.prepare('DELETE FROM admin_fails WHERE ip = ?').bind(ip).run();
      const as = (target, body) => worker.fetch(new Request(new URL(`/api/admin/${target}`, url), { method: 'POST', headers: req.headers, body: JSON.stringify(body) }), env, ctx);

      if (path === 'challenge') {
        const challenge = random();
        await env.DB.prepare('DELETE FROM challenges WHERE at < ?').bind(Date.now() - 300000).run();
        await env.DB.prepare('INSERT INTO challenges (challenge, at) VALUES (?, ?)').bind(challenge, Date.now()).run();
        return json({ challenge });
      }
      if (path === 'passkey') {
        if (!(await verifyAssertion(env.DB, b, pw).catch(() => false))) return json({ error: 'Face ID was not accepted. Sign in with the password and set it up again.' }, 401);
        await forgive();
        return json({ session: await newSession(env.DB, pw) });
      }
      const signedIn = b.session ? await validSession(env.DB, b.session, pw) : false;
      if (b.session && !signedIn) return json({ error: 'Signed out. Unlock again.' }, 401);
      if (path === 'register') {
        if (!signedIn) {
          const check = await as('overview', { password: b.password });
          if (!check.ok) return check;
        }
        if (!ORIGINS.includes(origin) || !/^[\w-]{10,400}$/.test(b.id || '')) return json({ error: 'Cannot set up Face ID from here' }, 400);
        await crypto.subtle.importKey('spki', unb64(b.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        await env.DB.prepare('DELETE FROM passkeys WHERE pw <> ?').bind(pw).run();
        const { results } = await env.DB.prepare('SELECT id FROM passkeys').all();
        if (results.length >= 10) await env.DB.prepare('DELETE FROM passkeys WHERE id = (SELECT id FROM passkeys ORDER BY at LIMIT 1)').run();
        await env.DB.prepare('INSERT OR REPLACE INTO passkeys (id, public_key, origin, pw, at) VALUES (?, ?, ?, ?, ?)').bind(b.id, b.publicKey, origin, pw, Date.now()).run();
        return json({ success: true });
      }
      if (!signedIn) return worker.fetch(req, env, ctx);
      await forgive();
      return await as(path, { ...b, session: undefined, password: env.ADMIN_PASSWORD });
    } catch (e) {
      console.error(e);
      return json({ error: 'Server error' }, 500);
    }
  },
};
