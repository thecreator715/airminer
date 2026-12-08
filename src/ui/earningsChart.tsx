import { useState } from 'react';
import { CHAIN, IS_LUMA } from '../chain/config';
import { todaySeries } from '../chain/earnings';
import { COLORS, RewardChart } from './rewardChart';

const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const RANGES = [['1H', 3600000], ['6H', 21600000], ['Day', Infinity]] as const;

/** Today's real recorded earnings for one miner: running total, or the pace per hour. */
export function EarningsChart({ id, height = 150, compact }: { id: string; height?: number; compact?: boolean }) {
  const [range, setRange] = useState<string>('Day');
  const [rate, setRate] = useState(false);
  const all = todaySeries(id);
  const since = (all[all.length - 1]?.[0] ?? 0) - RANGES.find(r => r[0] === range)![1];
  const pts = all.filter(p => p[0] >= since);
  // Pace is measured over at least a minute, so the live point cannot spike it.
  const value = (i: number, k: number) => {
    if (!rate) return pts[i][k];
    let j = all.indexOf(pts[i]) - 1;
    while (j > 0 && pts[i][0] - all[j][0] < 60000) j--;
    return j < 0 || pts[i][0] - all[j][0] < 60000 ? 0 : Math.max(0, pts[i][k] - all[j][k]) / ((pts[i][0] - all[j][0]) / 3600000);
  };
  const series = [
    { name: CHAIN.native, k: 1, ...COLORS.native },
    ...(IS_LUMA ? [] : [{ name: 'AIR', k: 2, ...COLORS.air }]),
    { name: CHAIN.stable, k: 3, ...COLORS.stable },
  ].map(({ k, ...s }) => ({ ...s, values: pts.map((_, i) => value(i, k)) }));

  return (
    <div className={compact ? 'rc-wrap compact' : 'rc-wrap'}>
      <div className="rc-bar">
        <div>{[['Earned', false], ['Per hour', true]].map(([n, v]) => <button type="button" key={String(n)} className={rate === v ? 'on' : ''} onClick={() => setRate(v as boolean)}>{n}</button>)}</div>
        <div>{RANGES.map(([n]) => <button type="button" key={n} className={range === n ? 'on' : ''} onClick={() => setRange(n)}>{n}</button>)}</div>
      </div>
      <RewardChart times={pts.map(p => p[0])} series={series} label={hm} height={height} compact={compact} foot={rate ? 'Per hour · own scales' : 'Earned today · own scales'} />
    </div>
  );
}
