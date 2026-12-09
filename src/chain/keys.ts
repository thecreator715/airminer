import { ECDSA, Wallet } from 'xrpl';
import { decodeSeed, encodeSeed } from 'ripple-address-codec';

/**
 * xrpl.js turns a plain s… seed into an ed25519 key, but rippled and many wallet apps turn the same seed
 * into a secp256k1 key, which is a different address. Seeds known to be the second kind are remembered here,
 * and every Wallet.fromSeed in the app (and the signing that follows) honours that.
 */
const KEY = 'airminer_secp_seeds';
const secp = new Set<string>((() => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } })());
export function registerSecp(seed: string) {
  secp.add(seed);
  try { localStorage.setItem(KEY, JSON.stringify([...secp])); } catch { /* the key is still used this session */ }
}
const original = Wallet.fromSeed.bind(Wallet);
(Wallet as any).fromSeed = (seed: string, opts?: any) =>
  original(seed, opts?.algorithm || !secp.has(seed) ? opts : { ...opts, algorithm: ECDSA.secp256k1 });

export interface KeyOption { address: string; seed: string; secp: boolean; how: string }

/** Every address a pasted secret can open, so the person can pick the one their wallet shows. */
export function keyOptions(input: string): KeyOption[] {
  const t = input.trim().replace(/^["']|["']$/g, '');
  const out: KeyOption[] = [];
  const add = (seed: string, how: string, types: ECDSA[]) => {
    for (const algorithm of types) {
      try {
        const address = Wallet.fromSeed(seed, { algorithm }).address;
        if (!out.some(o => o.address === address)) out.push({ address, seed, secp: algorithm !== ECDSA.ed25519, how: `${algorithm === ECDSA.ed25519 ? 'ed25519 key' : 'secp256k1 key'} · ${how}` });
      } catch { /* not valid this way */ }
    }
  };
  try {
    if (/^s[1-9A-HJ-NP-Za-km-z]{20,}$/.test(t)) {
      const d = decodeSeed(t);
      add(t, 'seed', d.type === 'ed25519' ? [ECDSA.ed25519] : [ECDSA.secp256k1, ECDSA.ed25519]);
    } else if (/^(0x)?[0-9a-fA-F]{32}$/.test(t)) {
      const hex = t.replace(/^0x/i, '');
      add(encodeSeed(Uint8Array.from(hex.match(/../g)!.map(h => parseInt(h, 16))), 'secp256k1'), '16-byte hex secret', [ECDSA.secp256k1, ECDSA.ed25519]);
    }
  } catch { /* nothing readable */ }
  return out;
}
