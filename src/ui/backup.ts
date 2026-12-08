// Password-encrypted backup of everything the app keeps in this browser, wallet keys included.
const mine = (k: string) => k.startsWith('airminer') && !/passkey|corrupt|sync|tab/.test(k);
const MERGED = /^airminer_(wallets|miners|masternodes|node_seeds)(__luma)?$/;
const to64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const from64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function keyFrom(password: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function makeBackup(password: string): Promise<string> {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (mine(k)) data[k] = localStorage.getItem(k)!;
  }
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt), new TextEncoder().encode(JSON.stringify(data)));
  return JSON.stringify({ airminerBackup: 1, salt: to64(salt), iv: to64(iv), data: to64(new Uint8Array(sealed)) });
}

/** Restores a backup. Wallets and miners already on this device are kept. */
export async function restoreBackup(text: string, password: string) {
  let data: Record<string, string>;
  try {
    const file = JSON.parse(text);
    if (file.airminerBackup !== 1) throw new Error();
    const open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: from64(file.iv) }, await keyFrom(password, from64(file.salt)), from64(file.data));
    data = JSON.parse(new TextDecoder().decode(open));
  } catch { throw new Error('Wrong password, or this is not an AIRMINER backup.'); }
  for (const [k, v] of Object.entries(data)) {
    if (!mine(k)) continue;
    let value = v;
    if (MERGED.test(k)) {
      const id = (x: any) => x.address && k.includes('wallets') ? x.address : x.id || x.nodeAddress;
      const have: any[] = JSON.parse(localStorage.getItem(k) || '[]');
      const known = new Set(have.map(id));
      value = JSON.stringify([...have, ...JSON.parse(v).filter((x: any) => !known.has(id(x)))]);
    }
    localStorage.setItem(k, value);
  }
}
