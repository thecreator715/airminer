import './nodeHero.css';

export interface HeroStat { label: string; value: string; note?: string }

/** Vault-style header for the node pages: rotating core, live figures and how it works. */
export function NodeHero({ tone, title, text, stats, steps, share }: { tone: 'air' | 'master'; title: string; text: string; stats: HeroStat[]; steps: [string, string][]; share: number }) {
  const pct = Math.round(Math.min(1, Math.max(0, share || 0)) * 100);
  return (
    <section className="nh" data-tone={tone}>
      <div className="nh-top">
        <div className="nh-core" style={{ '--p': `${pct}%` } as any}>
          <i /><i /><i />
          <div><b>{pct}%</b><small>online</small></div>
        </div>
        <div className="nh-copy">
          <h3>{title}</h3>
          <p>{text}</p>
        </div>
      </div>
      <div className="nh-stats">
        {stats.map(s => <div key={s.label}><small>{s.label}</small><b>{s.value}</b>{s.note && <em>{s.note}</em>}</div>)}
      </div>
      <ol className="nh-steps">
        {steps.map(([head, body], n) => <li key={head}><span>{n + 1}</span><div><b>{head}</b><p>{body}</p></div></li>)}
      </ol>
    </section>
  );
}
