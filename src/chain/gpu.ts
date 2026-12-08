/**
 * The GPU miner's engine: real SHA-256 work on this device's GPU through WebGPU. The metered rate is
 * what the GPU actually computed. It does not secure any ledger; it sets the GPU's bonus in the app.
 */
declare const GPUBufferUsage: any;
declare const GPUMapMode: any;

export const GPU_PRICE = 100;
export const GPU_URI = 'AIR MINER GPU MINER';
/** 1 MH/s of measured work adds 1 Mbps/hash; capped at what the 100 purchase covers. */
export const GPU_MAX_BONUS = 1000;
export const LEVELS = { low: 0.25, medium: 0.55, high: 0.9 } as const;
export type Level = keyof typeof LEVELS;

const GROUP = 64;
const SHADER = `
@group(0) @binding(0) var<uniform> base: vec4<u32>;
@group(0) @binding(1) var<storage, read_write> out: array<atomic<u32>, 10>;
const K = array<u32,64>(
 0x428a2f98u,0x71374491u,0xb5c0fbcfu,0xe9b5dba5u,0x3956c25bu,0x59f111f1u,0x923f82a4u,0xab1c5ed5u,0xd807aa98u,0x12835b01u,0x243185beu,0x550c7dc3u,0x72be5d74u,0x80deb1feu,0x9bdc06a7u,0xc19bf174u,
 0xe49b69c1u,0xefbe4786u,0x0fc19dc6u,0x240ca1ccu,0x2de92c6fu,0x4a7484aau,0x5cb0a9dcu,0x76f988dau,0x983e5152u,0xa831c66du,0xb00327c8u,0xbf597fc7u,0xc6e00bf3u,0xd5a79147u,0x06ca6351u,0x14292967u,
 0x27b70a85u,0x2e1b2138u,0x4d2c6dfcu,0x53380d13u,0x650a7354u,0x766a0abbu,0x81c2c92eu,0x92722c85u,0xa2bfe8a1u,0xa81a664bu,0xc24b8b70u,0xc76c51a3u,0xd192e819u,0xd6990624u,0xf40e3585u,0x106aa070u,
 0x19a4c116u,0x1e376c08u,0x2748774cu,0x34b0bcb5u,0x391c0cb3u,0x4ed8aa4au,0x5b9cca4fu,0x682e6ff3u,0x748f82eeu,0x78a5636fu,0x84c87814u,0x8cc70208u,0x90befffau,0xa4506cebu,0xbef9a3f7u,0xc67178f2u);
fn rotr(x: u32, n: u32) -> u32 { return (x >> n) | (x << (32u - n)); }
@compute @workgroup_size(${GROUP})
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let nonce = base.x + id.x;
  var w: array<u32,64>;
  w[0] = nonce; w[1] = 0x80000000u; w[15] = 32u;
  for (var i = 16u; i < 64u; i++) {
    let s0 = rotr(w[i-15u],7u) ^ rotr(w[i-15u],18u) ^ (w[i-15u] >> 3u);
    let s1 = rotr(w[i-2u],17u) ^ rotr(w[i-2u],19u) ^ (w[i-2u] >> 10u);
    w[i] = w[i-16u] + s0 + w[i-7u] + s1;
  }
  var h = array<u32,8>(0x6a09e667u,0xbb67ae85u,0x3c6ef372u,0xa54ff53au,0x510e527fu,0x9b05688cu,0x1f83d9abu,0x5be0cd19u);
  var a = h[0]; var b = h[1]; var c = h[2]; var d = h[3]; var e = h[4]; var f = h[5]; var g = h[6]; var k = h[7];
  for (var i = 0u; i < 64u; i++) {
    let t1 = k + (rotr(e,6u) ^ rotr(e,11u) ^ rotr(e,25u)) + ((e & f) ^ (~e & g)) + K[i] + w[i];
    let t2 = (rotr(a,2u) ^ rotr(a,13u) ^ rotr(a,22u)) + ((a & b) ^ (a & c) ^ (b & c));
    k = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2;
  }
  // out[0..7]: digest of the first nonce (self-test). out[8]: smallest first word (best share).
  if (id.x == 0u) {
    let r = array<u32,8>(h[0]+a,h[1]+b,h[2]+c,h[3]+d,h[4]+e,h[5]+f,h[6]+g,h[7]+k);
    for (var i = 0u; i < 8u; i++) { atomicStore(&out[i], r[i]); }
  }
  atomicMin(&out[8], h[0] + a);
}`;

export interface GpuState {
  running: boolean; starting: boolean; error: string; adapter: string; verified: boolean;
  rate: number; peak: number; hashes: number; since: number; best: number; samples: number[]; level: Level; /** Stop by itself after this many minutes; 0 runs until stopped. */ limit: number;
}
export const gpu: GpuState = { running: false, starting: false, error: '', adapter: '', verified: false, rate: 0, peak: 0, hashes: 0, since: 0, best: 0xffffffff, samples: [], level: 'medium', limit: 0 };
export const GPU_EVENT = 'airminer-gpu';
const emit = () => window.dispatchEvent(new Event(GPU_EVENT));

export const gpuSupported = () => !!(navigator as any).gpu;
/** Bonus added to fleet speed right now. Zero unless the GPU is really working. */
export const gpuMbps = () => (gpu.running ? Math.min(GPU_MAX_BONUS, Math.round(gpu.rate / 1e5) / 10) : 0);

export interface GpuTotals { hashes: number; ms: number; sessions: number; peak: number; last: number }
const TOTALS = 'airminer_gpu_totals';
export function gpuTotals(): GpuTotals {
  const zero = { hashes: 0, ms: 0, sessions: 0, peak: 0, last: 0 };
  try { return { ...zero, ...JSON.parse(localStorage.getItem(TOTALS) || '{}') }; } catch { return zero; }
}
function track(hashes: number, ms: number, rate: number, started = false) {
  const t = gpuTotals();
  try { localStorage.setItem(TOTALS, JSON.stringify({ hashes: t.hashes + hashes, ms: t.ms + ms, sessions: t.sessions + (started ? 1 : 0), peak: Math.max(t.peak, rate), last: Date.now() })); } catch { /* not saved */ }
}

/** What this device measured, by day, by power level and by session. */
export interface GpuLog {
  days: Record<string, { hashes: number; ms: number; peak: number }>;
  levels: Partial<Record<Level, { hashes: number; ms: number }>>;
  sessions: { start: number; ms: number; hashes: number; peak: number; level: Level; bits: number }[];
}
const LOG = 'airminer_gpu_log';
export const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function gpuLog(): GpuLog {
  const zero: GpuLog = { days: {}, levels: {}, sessions: [] };
  try { return { ...zero, ...JSON.parse(localStorage.getItem(LOG) || '{}') }; } catch { return zero; }
}
function record(hashes: number, ms: number, rate: number) {
  const log = gpuLog();
  const d = (log.days[dayKey(Date.now())] ||= { hashes: 0, ms: 0, peak: 0 });
  d.hashes += hashes; d.ms += ms; d.peak = Math.max(d.peak, rate);
  Object.keys(log.days).sort().slice(0, -90).forEach(k => delete log.days[k]);
  const l = (log.levels[gpu.level] ||= { hashes: 0, ms: 0 });
  l.hashes += hashes; l.ms += ms;
  let s = log.sessions.find(x => x.start === gpu.since);
  if (!s) log.sessions.unshift(s = { start: gpu.since, ms: 0, hashes: 0, peak: 0, level: gpu.level, bits: 0 });
  s.ms += ms; s.hashes += hashes; s.peak = Math.max(s.peak, rate); s.level = gpu.level;
  s.bits = gpu.best === 0xffffffff ? 0 : Math.clz32(gpu.best);
  log.sessions = log.sessions.slice(0, 100);
  try { localStorage.setItem(LOG, JSON.stringify(log)); } catch { /* not saved */ }
}

let run = 0;
export function stopGpu() {
  run++;
  Object.assign(gpu, { running: false, starting: false, rate: 0 });
  emit();
}

export async function startGpu() {
  if (gpu.running || gpu.starting) return;
  const mine = ++run;
  Object.assign(gpu, { starting: true, error: '', verified: false });
  emit();
  let device: any;
  try {
    const adapter = await (navigator as any).gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('This browser has no WebGPU. Use a current Chrome, Brave, Edge or Safari.');
    const info = adapter.info || {};
    gpu.adapter = info.description || [info.vendor, info.architecture].filter(Boolean).join(' ') || 'GPU';
    device = await adapter.requestDevice();
    const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: SHADER }), entryPoint: 'main' } });
    const uniform = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const storage = device.createBuffer({ size: 40, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    const read = device.createBuffer({ size: 40, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const bind = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: { buffer: storage } }] });
    const batch = async (nonce: number, groups: number) => {
      device.queue.writeBuffer(uniform, 0, new Uint32Array([nonce, 0, 0, 0]));
      device.queue.writeBuffer(storage, 0, new Uint32Array([0, 0, 0, 0, 0, 0, 0, 0, 0xffffffff, 0]));
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipeline); pass.setBindGroup(0, bind); pass.dispatchWorkgroups(groups); pass.end();
      enc.copyBufferToBuffer(storage, 0, read, 0, 40);
      device.queue.submit([enc.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const out = new Uint32Array(read.getMappedRange().slice(0));
      read.unmap();
      return out;
    };

    // Self-test: the GPU must produce the same SHA-256 as the browser.
    const probe = 0x12345678;
    const expected = new DataView(await crypto.subtle.digest('SHA-256', new Uint8Array([0x12, 0x34, 0x56, 0x78])));
    const got = await batch(probe, 1);
    for (let i = 0; i < 8; i++) if (got[i] !== expected.getUint32(i * 4)) throw new Error('The GPU failed the hashing self-test.');
    if (mine !== run) return;
    Object.assign(gpu, { starting: false, running: true, verified: true, since: Date.now(), hashes: 0, peak: 0, best: 0xffffffff, samples: [] });
    track(0, 0, 0, true);
    emit();

    let nonce = 0;
    let groups = 256;
    let windowHashes = 0;
    let windowStart = performance.now();
    while (mine === run) {
      if (document.hidden) {
        gpu.rate = 0; emit();
        await new Promise(r => setTimeout(r, 1000));
        windowStart = performance.now(); windowHashes = 0;
        continue;
      }
      const start = performance.now();
      const out = await batch(nonce, groups);
      const took = performance.now() - start;
      const n = groups * GROUP;
      nonce = (nonce + n) >>> 0;
      windowHashes += n;
      gpu.hashes += n;
      gpu.best = Math.min(gpu.best, out[8]);
      // Aim for ~40 ms batches so the screen stays smooth, then rest according to the level.
      groups = Math.max(64, Math.min(65535, Math.round(groups * Math.min(2, Math.max(0.5, 40 / Math.max(1, took))))));
      const duty = LEVELS[gpu.level];
      await new Promise(r => setTimeout(r, took * (1 - duty) / duty));
      const elapsed = performance.now() - windowStart;
      if (elapsed >= 1000) {
        gpu.rate = windowHashes / (elapsed / 1000);
        gpu.peak = Math.max(gpu.peak, gpu.rate);
        gpu.samples.push(gpu.rate);
        if (gpu.samples.length > 60) gpu.samples.shift();
        track(windowHashes, elapsed, gpu.rate);
        record(windowHashes, elapsed, gpu.rate);
        windowHashes = 0; windowStart = performance.now();
        emit();
        if (gpu.limit && Date.now() - gpu.since >= gpu.limit * 60000) { stopGpu(); }
      }
    }
  } catch (e: any) {
    if (mine === run) { Object.assign(gpu, { running: false, starting: false, rate: 0, error: e?.message || 'The GPU stopped.' }); emit(); }
  } finally {
    device?.destroy();
  }
}
