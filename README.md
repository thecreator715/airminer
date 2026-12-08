# AIRMINER

    npm install
    npm run dev          # development
    npm run build && NODE_ENV=production npm start

## Networks
Switch XRPL / LUMA from the top bar. Each keeps its own wallets, miners and history.
LUMA collects LUMA and USD only; Air Nodes, Master Nodes and XRPX Vault are XRPL only.

## Switching on LUMA payouts
1. Make a dedicated LUMA wallet (not genesis), fund it with LUMA and USD.
2. Put `LUMA_PAYOUT_SEED="..."` in `.env` on the server. Never in front-end code, never committed.
3. Run the Node server. Static hosting (GitHub Pages) cannot pay out.
4. Keep `luma-payouts.json` (created next to the server) backed up.

LUMA miners cost 10 LUMA, paid to genesis with the memo AIRMINER_PURCHASE; the server counts these.

## Security: do this before going further
The XRPL fee wallet seed and a master node seed are written in `src/App.tsx`, so every visitor can read them.
Move the funds to new wallets and move XRPL signing to the server.

## Public site (GitHub Pages)

`./deploy-pages.sh` publishes the static build to https://thecreator715.github.io/airminer/.
A static host has no server, so LUMA payouts, shared miner data and free-claim records are not available there.
XRPL payments to the fee wallet are refused because no signing seed is stored in this code.

## Shared data and payouts
- `cloud/` is the Cloudflare Worker `airminer-api` (claim records and the online list, D1 database `airminer`). It holds no keys. `npm run test:cloud` checks it.
- Collecting rewards needs the Node server (`npm run build && npm start`) with `XRPL_PAYOUT_SEED` and/or `LUMA_PAYOUT_SEED` set as secrets on that server. Use a dedicated, funded payout wallet, never an issuer wallet, and never commit a seed.
- All assets are paid in one signed batch (consecutive sequences, confirmed together).
- Server payout limits: 100 Mbps per miner, 7 days of unclaimed time, no cooldown and no fees (daily payout caps still apply). On XRPL only wallets that paid for a miner are paid.

## Payouts on Cloudflare (XRPL and LUMA)
Code: `cloud/payouts/` (rules shared with the Node server in `server/payoutCore.ts`). Worker: `airminer-payouts`.

1. Cloudflare dashboard > Workers & Pages > `airminer-payouts` > Settings > Builds > connect this repository, branch `main`.
   Deploy command: `npx wrangler deploy -c cloud/payouts/wrangler.jsonc`
2. Same Worker > Settings > Variables and Secrets > add secrets `XRPL_PAYOUT_SEED` and `LUMA_PAYOUT_SEED`.
   Never commit a seed. On XRPL the fee and payout wallet is rKxBBMmY969Ph1y63ddVfYyN7xmxwDfVq6.
3. Fund each wallet with its native coin, add trust lines (RLUSD and AIR on XRPL, USD on LUMA) and fund those coins.
4. Check `/api/xrpl/status` and `/api/luma/status` for `"ready": true`.

Daily limits per coin are the `CAP_*` values in `cloud/payouts/wrangler.jsonc`.

## Admin
`/admin` on the site (or `#admin`). The password is the `ADMIN_PASSWORD` secret on the `airminer-api` Worker, checked there; it is not in this repo or the site. Tables: `cloud/schema.sql`.
