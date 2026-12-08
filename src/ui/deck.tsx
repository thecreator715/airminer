import { ReactNode } from 'react';
import './deck.css';

export interface Metric { label: string; value: string; note?: string }

export const Metrics = ({ items }: { items: Metric[] }) => (
  <div className="dk-metrics">{items.map(m => <div key={m.label}><small>{m.label}</small><b title={m.value}>{m.value}</b>{m.note && <em>{m.note}</em>}</div>)}</div>
);

export const Steps = ({ items }: { items: [string, string][] }) => (
  <div className="dk-flowline">{items.map(([h, t]) => <div key={h}><b>{h}</b><p>{t}</p></div>)}</div>
);

/** Page header: headline figure on the left, a live picture of the real state on the right. */
export const Hero = ({ eyebrow, title, text, big, unit, art, metrics, children }: {
  eyebrow: string; title: string; text: string; big: string; unit: string; art: ReactNode; metrics: Metric[]; children?: ReactNode;
}) => (
  <section className="dk-surface dk-hero">
    <div className="dk-split">
      <div style={{ minWidth: 0 }}>
        <span className="dk-eyebrow"><i />{eyebrow}</span>
        <h2>{title}</h2>
        <p style={{ maxWidth: 500 }}>{text}</p>
        <div className="dk-big"><b>{big}</b><span>{unit}</span></div>
        {children}
      </div>
      <div style={{ minWidth: 0 }}>{art}</div>
    </div>
    <Metrics items={metrics} />
  </section>
);
