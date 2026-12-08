import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { Wallet, convertStringToHex } from 'xrpl';
import { sign } from 'ripple-keypairs';
import worker, { addressOf, verifySignature } from './worker.js';

for (const algorithm of ['ecdsa-secp256k1', 'ed25519']) for (let i = 0; i < 25; i++) {
  const w = Wallet.generate(algorithm);
  const sig = sign(convertStringToHex('hello ' + i), w.privateKey);
  assert(await verifySignature('hello ' + i, sig, w.publicKey), algorithm);
  assert(!(await verifySignature('other', sig, w.publicKey)));
  assert.equal(await addressOf(w.publicKey), w.address);
}
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE claims(network TEXT, address TEXT, type TEXT, at INTEGER, PRIMARY KEY(network,address,type)); CREATE TABLE presence(address TEXT PRIMARY KEY, data TEXT, at INTEGER);');
const stmt = (sql, args = []) => ({
  bind: (...a) => stmt(sql, a),
  run: async () => db.prepare(sql).run(...args),
  all: async () => ({ results: db.prepare(sql).all(...args) }),
});
const call = async (path, body) => {
  const r = await worker.fetch(new Request('https://x' + path, body && { method: 'POST', body: JSON.stringify(body) }), { DB: { prepare: stmt } });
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
console.log('cloud worker: all checks passed');
