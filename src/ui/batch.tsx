export interface Receipt {
  assets: { asset: string; paid: number; hash: string }[];
  failed: string[];
  rows: { id: string; name: string; amounts: { asset: string; amount: number }[] }[];
  seconds: number;
}

export function BatchSending({ count }: { count: number }) {
  return (
    <div className="py-8">
      <div className="w-16 h-16 border-4 border-emerald-500/20 border-t-emerald-500 rounded-full animate-spin mx-auto mb-6" />
      <h3 className="text-xl font-bold text-white mb-2">Paying {count} miner{count === 1 ? '' : 's'} at once</h3>
      <p className="text-sm text-slate-400">One batch, confirmed on the ledger. Please keep this window open.</p>
    </div>
  );
}

export function BatchReceipt({ receipt }: { receipt: Receipt }) {
  return (
    <div className="text-left mb-6">
      {receipt.assets.map(a => (
        <div key={a.asset} className="flex justify-between items-center p-3 mb-2 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
          <span className="text-sm font-black text-white">{a.paid.toFixed(6)} {a.asset}</span>
          <span className="text-[10px] font-mono text-slate-500">tx {a.hash.slice(0, 10)}…</span>
        </div>
      ))}
      {receipt.failed.map(f => <p key={f} className="text-xs text-rose-400 mb-2">Not collected - {f}</p>)}
      {receipt.rows.length > 0 && (
        <>
          <p className="text-[10px] font-bold text-slate-500 uppercase mt-4 mb-2">Per miner ({receipt.rows.length}) · {receipt.seconds}s</p>
          <div className="max-h-52 overflow-y-auto rounded-xl border border-white/10 divide-y divide-white/5">
            {receipt.rows.map((r, i) => (
              <div key={r.id} className="flex justify-between gap-3 px-3 py-2 text-xs">
                <span className="text-slate-400 truncate">{i + 1}. {r.name}</span>
                <span className="text-white font-mono text-right">{r.amounts.map(a => `${a.amount.toFixed(6)} ${a.asset}`).join(' · ')}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
