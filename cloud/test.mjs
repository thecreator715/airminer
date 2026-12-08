import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { Wallet, convertStringToHex } from 'xrpl';
import { sign } from 'ripple-keypairs';
import worker, { addressOf, verifySignature } from './top.js';
import { generateKeyPairSync, createHash, sign as nodeSign } from 'node:crypto';

for (const algorithm of ['ecdsa-secp256k1', 'ed25519']) for (let i = 0; i < 25; i++) {
  const w = Wallet.generate(algorithm);
  const sig = sign(convertStringToHex('hello ' + i), w.privateKey);
  assert(await verifySignature('hello ' + i, sig, w.publicKey), algorithm);
  assert(!(await verifySignature('other', sig, w.publicKey)));
  assert.equal(await addressOf(w.publicKey), w.address);
}
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE claims(network TEXT, address TEXT, type TEXT, at INTEGER, PRIMARY KEY(network,address,type)); CREATE TABLE presence(address TEXT PRIMARY KEY, data TEXT, at INTEGER);');
import { readFileSync } from 'node:fs';
db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
const stmt = (sql, args = []) => ({
  bind: (...a) => stmt(sql, a),
  run: async () => db.prepare(sql).run(...args),
  all: async () => ({ results: db.prepare(sql).all(...args) }),
  first: async () => db.prepare(sql).get(...args) ?? null,
});
const call = async (path, body) => {
  const r = await worker.fetch(new Request('https://x' + path, body && { method: 'POST', body: JSON.stringify(body) }), { DB: { prepare: stmt }, ADMIN_PASSWORD: 'test-pass' });
  return [r.status, await r.json()];
};
const w = Wallet.generate(), other = Wallet.generate(), ts = Date.now();
const signature = sign(convertStringToHex(`airminer-claim|airdrop|XRPL|${w.address}|${ts}`), w.privateKey);
const req = { address: w.address, network: 'XRPL', ts, publicKey: w.publicKey, signature };
assert.equal((await call('/api/claims/airdrop', { ...req, address: other.address }))[0], 403);
assert.equal((await call('/api/claims/free-miner', req))[0], 403);
assert.equal((await call('/api/claims/airdrop', req))[0], 200);
assert.deepEqual((await call(`/api/claims/${w.address}?network=XRPL`))[1], { freeMiner: false, airdrop: true });
assert.deepEqual((await call(`/api/claims/${w.address}?network=LUMA`))[1], { freeMiner: false, airdrop: false });
assert.equal((await call('/api/presence', { address: w.address, platformMiners: 'x' }))[1].length, 1);
assert.equal((await call('/api/nope'))[0], 404);
assert.equal((await call('/api/admin/overview', { password: 'nope' }))[0], 401);
const seen = (await call('/api/admin/overview', { password: 'test-pass' }))[1];
assert.equal(seen.wallets.length, 1);
await call('/api/admin/grant', { password: 'test-pass', network: 'XRPL', address: w.address, miners: 500, boost: 5 });
await call('/api/admin/grant', { password: 'test-pass', network: 'XRPL', address: '*', miners: 9, boost: 2, turboHours: 1 });
const g = (await call(`/api/grants/${w.address}?network=XRPL`))[1];
assert.equal(g.miners, 100); assert.equal(g.boost, 7); assert(g.turboUntil > Date.now());
assert.equal((await call(`/api/grants/${other.address}?network=XRPL`))[1].miners, 0);
for (let i = 0; i < 5; i++) await call('/api/admin/overview', { password: 'x' });
assert.equal((await call('/api/admin/overview', { password: 'test-pass' }))[0], 429);

// Face ID: a software authenticator that signs the way a real one does.
const env = { DB: { prepare: stmt }, ADMIN_PASSWORD: 'test-pass' };
const site = 'https://thecreator715.github.io';
const post = async (path, body, e = env, ip = 'phone') => {
  const r = await worker.fetch(new Request('https://x/api/admin/' + path, { method: 'POST', headers: { Origin: site, 'CF-Connecting-IP': ip }, body: JSON.stringify(body) }), e);
  return [r.status, await r.json()];
};
db.exec('DELETE FROM admin_fails');
const hash = (v) => createHash('sha256').update(v).digest();
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const spki = publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
const id = 'credential-0123456789';
assert.equal((await post('register', { password: 'nope', id, publicKey: spki }))[0], 401);
assert.equal((await post('register', { password: 'test-pass', id, publicKey: spki }))[0], 200);
const assertion = async ({ flags = 5, origin = site } = {}) => {
  const { challenge } = (await post('challenge', {}))[1];
  const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin }));
  const authenticator = Buffer.concat([hash(new URL(site).hostname), Buffer.from([flags, 0, 0, 0, 0])]);
  const signature = nodeSign('sha256', Buffer.concat([authenticator, hash(clientData)]), privateKey);
  return { id, clientData: clientData.toString('base64url'), authenticator: authenticator.toString('base64url'), signature: signature.toString('base64url') };
};
for (let i = 0; i < 20; i++) assert.equal((await post('passkey', await assertion()))[0], 200);
assert.equal((await post('passkey', await assertion({ flags: 1 })))[0], 401);
assert.equal((await post('passkey', await assertion({ origin: 'https://evil.example' })))[0], 401);
const good = await assertion();
for (let i = 0; i < 5; i++) await post('overview', { password: 'x' });
assert.equal((await post('overview', { password: 'test-pass' }))[0], 429);
const { session } = (await post('passkey', good))[1];
assert.equal((await post('passkey', good))[0], 401, 'a signature works once');
assert.equal((await post('overview', { session }))[0], 200);
assert.equal((await post('grant', { session, network: 'XRPL', address: w.address, miners: 3 }))[1].grant.miners, 3);
assert.equal((await post('overview', { session: 'made-up' }))[0], 401);
assert.equal((await post('overview', { session }, { ...env, ADMIN_PASSWORD: 'changed' }))[0], 401, 'new password signs everyone out');
const list = await (await worker.fetch(new Request('https://x/api/wallets?network=XRPL'), env)).json();
assert.equal(list.length, 1);
assert(!('boost' in list[0]) && !('blocked' in list[0]));
console.log('cloud worker: all checks passed');
