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
