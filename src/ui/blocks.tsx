import type { ReactNode } from 'react';
import { weightedRatePence } from '../engine/energy';
import type { ChargeMix, Tariff } from '../engine/types';
import { pence } from '../lib/format';
import { NumField } from './fields';

export function Card({
  title, aside, children, tone, id,
}: {
  title?: string;
  aside?: ReactNode;
  children: ReactNode;
  tone?: 'plain' | 'dark';
  id?: string;
}) {
  return (
    <section className={`card ${tone === 'dark' ? 'card-dark' : ''}`} id={id}>
      {(title || aside) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}

export function Fold({
  title, children, open, summary,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
  summary?: ReactNode;
}) {
  return (
    <details className="fold" open={open}>
      <summary>
        <span>{title}</span>
        {summary && <span className="fold-sum">{summary}</span>}
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

export function Notice({
  kind = 'warn', children,
}: {
  kind?: 'warn' | 'info' | 'bad';
  children: ReactNode;
}) {
  return <p className={`notice notice-${kind}`} role={kind === 'bad' ? 'alert' : undefined}>{children}</p>;
}

export function Chip({ tone, children }: { tone: 'ok' | 'warn' | 'bad' | 'muted'; children: ReactNode }) {
  return <span className={`chip chip-${tone}`}>{children}</span>;
}

export interface BarSegment {
  label: string;
  value: number;
  className: string;
}

/** Where each £ of revenue went. Costs first, profit last, so the gap between revenue and profit is obvious. */
export function MoneyBar({ segments, revenue }: { segments: BarSegment[]; revenue: number }) {
  const parts = segments.filter((s) => s.value > 0.004);
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (total <= 0 || revenue <= 0) return null;
  return (
    <div className="moneybar">
      <div className="bar" role="img"
        aria-label={`Of £${revenue.toFixed(2)} revenue: ${parts.map((p) => `${p.label} £${p.value.toFixed(2)}`).join(', ')}`}>
        {parts.map((p) => (
          <span key={p.label} className={p.className} style={{ width: `${(p.value / total) * 100}%` }} />
        ))}
      </div>
      <ul className="legend">
        {parts.map((p) => (
          <li key={p.label}>
            <i className={p.className} />
            {p.label} <b>£{p.value.toFixed(2)}</b>
            <span className="muted"> · {Math.round((p.value / revenue) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface MileSegment {
  label: string;
  miles: number;
  paid: boolean;
}

/** Every mile driven, paid vs empty, in the order it happens. */
export function MilesBar({ segments }: { segments: MileSegment[] }) {
  const parts = segments.filter((s) => s.miles > 0);
  const total = parts.reduce((s, p) => s + p.miles, 0);
  if (total <= 0) return null;
  const empty = parts.filter((p) => !p.paid).reduce((s, p) => s + p.miles, 0);
  return (
    <div className="milesbar">
      <div className="bar" role="img"
        aria-label={`${total.toFixed(1)} miles driven, ${empty.toFixed(1)} of them empty`}>
        {parts.map((p) => (
          <span key={p.label} className={p.paid ? 'paid' : 'empty'} style={{ width: `${(p.miles / total) * 100}%` }}
            title={`${p.label}: ${p.miles} mi`}>
            {(p.miles / total) * 100 > 14 ? `${Math.round(p.miles * 10) / 10}` : ''}
          </span>
        ))}
      </div>
      <ul className="legend">
        {parts.map((p) => (
          <li key={p.label}>
            <i className={p.paid ? 'paid' : 'empty'} />
            {p.label} <b>{Math.round(p.miles * 10) / 10} mi</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Percentage of energy charged at each tariff, with a running weighted average. */
export function ChargeMixEditor({
  mix, tariffs, onChange,
}: {
  mix: ChargeMix;
  tariffs: Tariff[];
  onChange: (mix: ChargeMix) => void;
}) {
  const total = tariffs.reduce((s, t) => s + (mix[t.id] ?? 0), 0);
  const weighted = weightedRatePence(mix, tariffs);
  const ok = Math.abs(total - 100) < 0.01;
  return (
    <div className="mix">
      <div className="mix-grid">
        {tariffs.map((t) => (
          <NumField
            key={t.id}
            label={t.name}
            hint={`${t.ratePence}p/kWh${t.sessionFee > 0 ? ` + £${t.sessionFee.toFixed(2)}/session` : ''}`}
            unit="%"
            max={100}
            value={mix[t.id] ?? 0}
            onChange={(v) => {
              const next = { ...mix };
              if (v > 0) next[t.id] = v;
              else delete next[t.id];
              onChange(next);
            }}
          />
        ))}
      </div>
      <p className={`mix-total ${ok ? 'ok' : 'off'}`} aria-live="polite">
        {total === 0
          ? 'No charging selected – energy cost will be missing.'
          : ok
            ? `Adds up to 100%. Weighted average ${pence(weighted, 'pence', 2)}/kWh (before losses).`
            : `Adds up to ${Math.round(total * 10) / 10}%, not 100% – shares will be scaled proportionally.`}
      </p>
    </div>
  );
}
