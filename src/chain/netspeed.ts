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

export const internetMbps = () => mbps || Number((navigator as any).connection?.downlink) || 0;

async function download(bytes: number) {
  const res = await fetch(URL_ + bytes, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`speed test ${res.status}`);
  const start = performance.now(); // headers are in: time the body, not the handshake
  const size = (await res.arrayBuffer()).byteLength;
  const seconds = Math.max(0.001, (performance.now() - start) / 1000);
  return { rate: (size * 8) / 1e6 / seconds, seconds };
}

export function measureSpeed(): Promise<number> {
  running ??= (async () => {
    try {
      let r = await download(2_000_000);
      if (r.seconds < 1) r = await download(Math.min(25_000_000, Math.round(r.rate * 125_000 * 2))); // fast line: use a longer sample
      mbps = Math.round(r.rate * 10) / 10;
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
