import { storageKey } from './config';

/** What each miner really earned today, recorded as it happens. Order: native, AIR, stable. */
export type Point = [time: number, native: number, air: number, stable: number];
interface Record_ { day: string; last: number[]; total: number[]; points: Point[] }

const KEY = () => storageKey('airminer_earnings_today');
const STEP = 5 * 60 * 1000;
let data: Record<string, Record_> | null = null;
let savedAt = 0;

const load = () => {
  if (!data) { try { data = JSON.parse(localStorage.getItem(KEY()) || '{}') || {}; } catch { data = {}; } }
  return data!;
};
export const saveEarnings = () => {
  if (!data) return;
  savedAt = Date.now();
  try { localStorage.setItem(KEY(), JSON.stringify(data)); } catch { /* storage full: keep in memory */ }
};

export function recordEarnings(miners: any[], now = Date.now()) {
  const all = load();
  const day = new Date(now).toDateString();
  for (const m of miners) {
    const cur = [m.accumulatedXrp || 0, m.accumulatedAir || 0, m.accumulatedRlusd || 0];
    let r = all[m.id];
    if (!r || r.day !== day) { all[m.id] = { day, last: cur, total: [0, 0, 0], points: [[now, 0, 0, 0]] }; continue; }
    // A drop means the rewards were collected; only increases are earnings.
    r.total = r.total.map((t, i) => t + Math.max(0, cur[i] - r!.last[i]));
    r.last = cur;
    if (now - r.points[r.points.length - 1][0] >= STEP) r.points.push([now, r.total[0], r.total[1], r.total[2]]);
  }
  if (now - savedAt > 10000) saveEarnings();
}

/** Today's recorded points, ending with the live total. */
export function todaySeries(id: string, now = Date.now()): Point[] {
  const r = load()[id];
  if (!r || r.day !== new Date(now).toDateString()) return [];
  return [...r.points, [now, r.total[0], r.total[1], r.total[2]]];
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', saveEarnings);
