// Face ID / Touch ID through the browser's passkeys. The private key never leaves the device.
type Call = (path: string, body?: object) => Promise<any>;
const KEY = 'airminer-admin-passkey';
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export const faceIdSetUp = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };
export const faceIdAvailable = async (): Promise<boolean> => {
  try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
};

export async function createPasskey(call: Call) {
  // Safari wants this straight from the tap, so no network request comes first.
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'AIRMINER admin', id: location.hostname },
      user: { id: new TextEncoder().encode('airminer-admin'), name: 'admin', displayName: 'AIRMINER admin' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000,
    },
  }) as PublicKeyCredential;
  const publicKey = (credential.response as AuthenticatorAttestationResponse).getPublicKey();
  if (!publicKey) throw new Error('This browser cannot set up Face ID here.');
  await call('register', { id: credential.id, publicKey: b64(publicKey) });
  localStorage.setItem(KEY, credential.id);
}

export async function usePasskey(call: Call): Promise<string> {
  const id = localStorage.getItem(KEY)!;
  const { challenge } = await call('challenge');
  const credential = await navigator.credentials.get({
    publicKey: { challenge: unb64(challenge), rpId: location.hostname, allowCredentials: [{ type: 'public-key', id: unb64(id) }], userVerification: 'required', timeout: 60000 },
  }) as PublicKeyCredential;
  const r = credential.response as AuthenticatorAssertionResponse;
  const { session } = await call('passkey', { id: credential.id, clientData: b64(r.clientDataJSON), authenticator: b64(r.authenticatorData), signature: b64(r.signature) });
  return session;
}
