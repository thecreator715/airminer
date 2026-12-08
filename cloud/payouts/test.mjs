// Runs the real Worker (wrangler dev) against a pretend ledger. No network, no real money.
import assert from 'node:assert';
import { WebSocketServer } from 'ws';
import { spawn, execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { Wallet, convertStringToHex, decode } from 'xrpl';
import { sign } from 'ripple-keypairs';

const wrangler = process.env.WRANGLER || 'npx wrangler';
const payer = Wallet.generate(), user = Wallet.generate(), other = Wallet.generate();
const FEE = 'rKxBBMmY969Ph1y63ddVfYyN7xmxwDfVq6';
const submitted = {};
const ledger = new WebSocketServer({ port: 8991 });
ledger.on('connection', (ws) => ws.on('message', (m) => {
  const q = JSON.parse(m);
  let result = {};
  if (q.command === 'server_info') result = { info: { build_version: '2.5.0', validated_ledger: { base_fee_xrp: 0.00001, reserve_base_xrp: 1, reserve_inc_xrp: 0.2, seq: 100 }, load_factor: 1, network_id: 0 } };
  if (q.command === 'account_info') result = { account_data: { Balance: '50000000', Sequence: 5 }, ledger_current_index: 100 };
  if (q.command === 'account_nfts') result = { account_nfts: [] };
  if (q.command === 'account_lines') result = { lines: [{ currency: 'AIR', account: 'rphatRpwXcPAo7CVm46dC78JAQ6kLMqb2M', balance: '1000000' }] };
  if (q.command === 'ledger') result = { ledger_index: 100 };
  if (q.command === 'ledger_current') result = { ledger_current_index: 100 };
  if (q.command === 'account_tx') result = { transactions: [{ meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '20000000' }, tx_json: { TransactionType: 'Payment', Account: q.account, Destination: FEE, Memos: [{ Memo: { MemoType: convertStringToHex('AIRMINER_PURCHASE') } }], date: Math.floor(Date.now() / 1000) - 946684800 - 3 * 86400 } }] };
  if (q.command === 'submit') { const tx = decode(q.tx_blob); const hash = 'LAST'; submitted[hash] = tx; submitted.all = (submitted.all || []).concat(tx); result = { engine_result: 'tesSUCCESS', tx_blob: q.tx_blob, tx_json: tx }; }
  if (q.command === 'tx') result = { validated: true, hash: q.transaction, meta: { TransactionResult: 'tesSUCCESS' }, tx_json: submitted.LAST, ledger_index: 101 };
  if (q.command === 'tx' && q.transaction === 'DEAD') return ws.send(JSON.stringify({ id: q.id, status: 'error', type: 'response', error: 'txnNotFound' }));
  ws.send(JSON.stringify({ id: q.id, status: 'success', type: 'response', result }));
}));

const state = '/tmp/airminer-d1';
rmSync(state, { recursive: true, force: true });
const config = ['-c', 'cloud/payouts/wrangler.jsonc', '--persist-to', state];
execSync(`${wrangler} d1 execute airminer --local ${config.join(' ')} --file cloud/payouts/schema.sql`, { stdio: 'ignore' });
// A payment whose outcome was never seen and can no longer happen must not cost the wallet its rewards.
const stuck = Wallet.generate();
const pending = JSON.stringify({ hash: 'DEAD', lls: 50, before: null });
execSync(`${wrangler} d1 execute airminer --local ${config.join(' ')} --command "INSERT INTO payouts VALUES ('xrpl:${stuck.address}', 'XRP', ${Date.now()}, ${Date.now()}, '${pending.replaceAll('"', '\\"')}')"`, { stdio: 'ignore' });
const dev = spawn(`${wrangler} dev ${config.join(' ')} --port 8992 --var XRPL_PAYOUT_SEED:${payer.seed} --var XRPL_NODES:ws://127.0.0.1:8991 --var CAP_XRP:0.02`, { shell: true, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
dev.stdout.on('data', (d) => (log += d));
dev.stderr.on('data', (d) => (log += d));
const base = 'http://127.0.0.1:8992/api';
const collect = async (wallet, amount, extra = {}) => {
  const ts = Date.now();
  const items = [{ asset: 'XRP', amount }, ...(extra.air ? [{ asset: 'AIR', amount: extra.air }] : [])];
  const signature = sign(convertStringToHex(`airminer-collect|XRPL|${wallet.address}|${items.map((i) => `${i.asset}=${i.amount}`).join(',')}|${ts}`), wallet.privateKey);
  const r = await fetch(`${base}/xrpl/collect`, { method: 'POST', body: JSON.stringify({ address: wallet.address, items, ts, publicKey: wallet.publicKey, signature, ...extra }) });
  const out = await r.json();
  return [r.status, { ...out, ...out.results?.find((x) => x.asset === 'XRP') }];
};
try {
  for (let i = 0; i < 60; i++) { try { await fetch(base); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
  assert.deepEqual(await (await fetch(`${base}/xrpl/status`)).json(), { ready: true, stableReady: false, address: payer.address });
  assert.equal((await (await fetch(`${base}/luma/status`)).json()).ready, false);
  assert.equal((await collect(user, 0.001, { address: other.address }))[0], 403, 'someone else cannot collect');
  const [code, body] = await collect(user, 0.01, { air: 5 });
  assert.equal(code, 200, JSON.stringify(body));
  assert.equal(body.paid, 0.01);
  const [xrp, air] = submitted.all.slice(-2);
  assert.equal(xrp.Destination, user.address);
  assert.equal(xrp.Amount, '10000');
  assert.equal(air.Amount.value, '5');
  assert.equal(air.Sequence, xrp.Sequence + 1, 'batch uses consecutive sequences');
  assert.equal(body.results.filter((r) => r.paid).length, 2);
  assert.equal((await collect(other, 5))[1].paid, 0.01, 'daily cap trims the payment');
  const again = await collect(stuck, 0.01);
  assert.match(again[1].error, /limit is reached/, 'lost payment is settled, then the normal rules apply: ' + JSON.stringify(again));
  assert.match((await collect(Wallet.generate(), 1))[1].error, /limit is reached/);
  console.log('payout worker: all checks passed');
} catch (e) {
  console.error(log.slice(-3000));
  throw e;
} finally {
  process.kill(-dev.pid);
  ledger.close();
}
