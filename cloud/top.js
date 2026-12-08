// Public wallet list for the Global Miners page: addresses and miner counts only, never admin settings.
import entry from './entry.js';
export * from './entry.js';

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname !== '/api/wallets' || req.method !== 'GET') return entry.fetch(req, env, ctx);
    const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=15' };
    try {
      const network = url.searchParams.get('network') === 'LUMA' ? 'LUMA' : 'XRPL';
      const { results } = await env.DB.prepare('SELECT address, data, last_seen FROM wallets WHERE network = ? ORDER BY last_seen DESC LIMIT 500').bind(network).all();
      return Response.json(results.map((r) => {
        const d = JSON.parse(r.data);
        return { address: r.address, xrpBalance: d.xrpBalance, airBalance: d.airBalance, platformMiners: d.platformMiners, oracleMiners: d.oracleMiners, lastActive: r.last_seen };
      }), { headers });
    } catch (e) {
      console.error(e);
      return Response.json({ error: 'Server error' }, { status: 500, headers });
    }
  },
};
