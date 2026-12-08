import { useEffect, useState, type ReactNode } from 'react';

const LOCK = 'airminer-single-tab';

/**
 * Two open copies would mine twice, overwrite each other's saved data and could pay the same fee twice,
 * so only one tab runs the app at a time.
 */
export function SingleTab({ children }: { children: ReactNode }) {
  const locks: any = (navigator as any).locks;
  const [state, setState] = useState<'checking' | 'mine' | 'other'>(locks ? 'checking' : 'mine');
  useEffect(() => {
    if (!locks) return;
    let release = () => {};
    let gone = false;
    const hold = () => new Promise<void>(r => { release = r; });
    // Taken over by another tab: reload, so timers and sockets here really stop.
    const lost = () => { if (!gone) location.reload(); };
    // Asking inside a timeout lets React's double mount in development settle first.
    const timer = setTimeout(() => {
      locks.request(LOCK, { ifAvailable: true }, (lock: unknown) => {
        if (!lock) { setState('other'); return; }
        setState('mine');
        return hold();
      }).catch(lost);
    }, 0);
    return () => { gone = true; clearTimeout(timer); release(); };
  }, []);
  if (state === 'mine') return <>{children}</>;
  if (state === 'checking') return null;
  const take = () => {
    locks.request(LOCK, { steal: true }, () => { setState('mine'); return new Promise<void>(() => {}); }).catch(() => location.reload());
  };
  return (
    <div style={{ padding: 32, maxWidth: 480, margin: '15vh auto', textAlign: 'center', color: '#e2e8f0', fontFamily: 'system-ui' }}>
      <h1 style={{ fontSize: 22, fontWeight: 800 }}>AIRMINER is open in another tab</h1>
      <p style={{ margin: '12px 0', color: '#94a3b8' }}>Only one copy runs at a time, so rewards and payments are never counted twice.</p>
      <button onClick={take} style={{ marginTop: 12, padding: '10px 18px', borderRadius: 12, background: '#2563eb', color: '#fff', fontWeight: 700 }}>Use it here</button>
    </div>
  );
}
