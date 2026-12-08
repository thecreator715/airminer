/** Public ledger servers ration reads. These help wait it out and remember the last good answer. */
export const limited = (e: any) =>
  ['tooBusy', 'slowDown'].includes(e?.data?.error) || /rate.?limit|quota/i.test(`${e?.message} ${e?.data?.error} ${e?.data?.error_message}`);
/** How long the server asked us to wait ("retry in ~6496ms"), else a growing pause. */
export const pause = (e: any, attempt: number) => {
  const asked = Number(/retry in ~?(\d+)\s*ms/i.exec(`${e?.message} ${e?.data?.error_message}`)?.[1]);
  return new Promise(r => setTimeout(r, Math.min(asked ? asked + 250 : 900 * (attempt + 1), 12000)));
};
export function remember<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}
export function keep(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* full or blocked: just read again next time */ }
}
