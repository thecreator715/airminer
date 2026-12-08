/**
 * The speed of the internet connection this device is on (your router/line), measured by timing a
 * download. navigator.connection.downlink is not used on its own: browsers cap it at 10 Mbps and
 * Safari and Firefox do not report it at all.
 */
const URL_ = 'https://speed.cloudflare.com/__down?bytes=';
const KEY = 'airminer_net_mbps';
export const SPEED_EVENT = 'airminer-speed';

let mbps = (() => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } })();
let running: Promise<number> | null = null;

export const internetMbps = () => (navigator.onLine === false ? 0 : mbps || Number((navigator as any).connection?.downlink) || 0);

async function download(bytes: number) {
  const res = await fetch(URL_ + bytes, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`speed test ${res.status}`);
  const start = performance.now(); // headers are in: time the body, not the handshake
  const size = (await res.arrayBuffer()).byteLength;
  const seconds = Math.max(0.001, (performance.now() - start) / 1000);
  return { rate: (size * 8) / 1e6 / seconds, seconds };
}

export let measuredAt = 0;
/** Recent measurements, oldest first. */
export const samples: number[] = [];

export function measureSpeed(): Promise<number> {
  running ??= (async () => {
    try {
      let r = await download(1_000_000);
      if (r.seconds < 0.5) r = await download(Math.min(2_500_000, Math.round(r.rate * 125_000))); // fast line: use a longer sample
      mbps = Math.round(r.rate * 10) / 10;
      measuredAt = Date.now();
      samples.push(mbps);
      if (samples.length > 40) samples.shift();
      try { localStorage.setItem(KEY, String(mbps)); } catch { /* not saved */ }
    } catch (e) {
      console.warn('Speed test failed', e);
    }
    running = null;
    window.dispatchEvent(new Event(SPEED_EVENT));
    return internetMbps();
  })();
  return running;
}

export const LIVE_SECONDS = 15;
let timer: ReturnType<typeof setInterval> | undefined;
export const isLive = () => !!timer;
/** Keeps measuring while the page is visible. */
export function setLive(on: boolean) {
  clearInterval(timer);
  timer = on ? setInterval(() => { if (!document.hidden) measureSpeed(); }, LIVE_SECONDS * 1000) : undefined;
  if (on) measureSpeed();
}

// A change of Wi-Fi or a dropped connection shows at once instead of at the next sample.
if (typeof window !== 'undefined') {
  const changed = () => { window.dispatchEvent(new Event(SPEED_EVENT)); if (timer && navigator.onLine) measureSpeed(); };
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  (navigator as any).connection?.addEventListener?.('change', changed);
}
