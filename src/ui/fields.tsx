import { useId, useState } from 'react';
import type { ReactNode } from 'react';

// ---------------------------------------------------------------------------
// Numeric input: decimal keypad, no negatives (unless allowed), friendly parsing
// ---------------------------------------------------------------------------

export function sanitizeNumberText(raw: string, allowNegative: boolean): string {
  let s = raw.replace(/[£,\s]/g, '');
  const negative = allowNegative && s.startsWith('-');
  s = s.replace(/[^0-9.]/g, '');
  const dot = s.indexOf('.');
  if (dot !== -1) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '');
  return (negative ? '-' : '') + s;
}

export function parseNumberText(s: string): number | null {
  if (s === '' || s === '-' || s === '.' || s === '-.') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

interface FieldChrome {
  label: string;
  hint?: ReactNode;
  prefix?: string;
  unit?: string;
  /** Tinted style: an editable assumption (rate, MPG, …), not a figure from today's job. */
  assumption?: boolean;
  big?: boolean;
  disabled?: boolean;
  placeholder?: string;
  max?: number;
  allowNegative?: boolean;
  className?: string;
}

interface NumInputProps extends FieldChrome {
  value: number | null;
  nullable: boolean;
  onChange: (v: number | null) => void;
}

function toText(value: number | null, nullable: boolean): string {
  if (value === null) return '';
  if (value === 0 && !nullable) return '';
  return String(value);
}

function NumInput({
  label, hint, prefix, unit, assumption, big, disabled, placeholder, max, allowNegative = false,
  className, value, nullable, onChange,
}: NumInputProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const [text, setText] = useState(() => toText(value, nullable));
  const [seen, setSeen] = useState(value);

  // Re-sync when the value is changed from outside (preset applied, example loaded, reset…)
  if (value !== seen) {
    setSeen(value);
    const current = parseNumberText(text);
    if ((current ?? (nullable ? null : 0)) !== value) setText(toText(value, nullable));
  }

  const handle = (raw: string) => {
    let next = sanitizeNumberText(raw, allowNegative);
    let parsed = parseNumberText(next);
    if (parsed !== null && max !== undefined && parsed > max) {
      parsed = max;
      next = String(max);
    }
    setText(next);
    const out = parsed === null ? (nullable ? null : 0) : parsed;
    setSeen(out);
    onChange(out);
  };

  return (
    <div className={`field ${big ? 'field-big' : ''} ${className ?? ''}`}>
      <label htmlFor={id}>
        {label}
        {assumption && <span className="tag">assumption</span>}
      </label>
      <div className={`input-wrap ${assumption ? 'is-assumption' : ''}`}>
        {prefix && <span className="affix" aria-hidden="true">{prefix}</span>}
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="next"
          disabled={disabled}
          value={text}
          placeholder={placeholder ?? (nullable ? 'auto' : '0')}
          aria-describedby={hint ? hintId : undefined}
          onChange={(e) => handle(e.target.value)}
          onBlur={() => setText(toText(value, nullable))}
          onFocus={(e) => e.target.select()}
        />
        {unit && <span className="affix" aria-hidden="true">{unit}</span>}
      </div>
      {hint && <p className="hint" id={hintId}>{hint}</p>}
    </div>
  );
}

/** Number field; blank means 0. */
export function NumField(props: FieldChrome & { value: number; onChange: (v: number) => void }) {
  const { onChange, value, ...rest } = props;
  return <NumInput {...rest} value={value} nullable={false} onChange={(v) => onChange(v ?? 0)} />;
}

/** Number field where blank means "not set" (null). */
export function OptNumField(props: FieldChrome & { value: number | null; onChange: (v: number | null) => void }) {
  return <NumInput {...props} nullable />;
}

/** Hours + minutes entry for a duration held in minutes. Blank = null when `optional`. */
export function DurationField({
  label, value, onChange, optional, hint, big,
}: {
  label: string;
  value: number | null;
  onChange: (minutes: number | null) => void;
  optional?: boolean;
  hint?: ReactNode;
  big?: boolean;
}) {
  const id = useId();
  const total = value ?? 0;
  const h = Math.floor(total / 60);
  const m = Math.round((total - h * 60) * 100) / 100;
  const emit = (hh: number | null, mm: number | null) => {
    const minutes = (hh ?? 0) * 60 + (mm ?? 0);
    onChange(optional && hh === null && mm === null ? null : minutes);
  };
  return (
    <fieldset className={`field duration ${big ? 'field-big' : ''}`} aria-describedby={hint ? `${id}-hint` : undefined}>
      <legend>{label}</legend>
      <div className="duration-row">
        <OptNumField label="Hours" unit="h" value={value === null ? null : h} placeholder={optional ? 'auto' : '0'} max={99}
          onChange={(v) => emit(v, value === null ? null : m)} />
        <OptNumField label="Minutes" unit="min" value={value === null ? null : m} placeholder={optional ? 'auto' : '0'}
          onChange={(v) => emit(value === null ? null : h, v)} />
      </div>
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
    </fieldset>
  );
}

export function TextField({
  label, value, onChange, placeholder, hint, type = 'text', assumption,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: ReactNode;
  type?: 'text' | 'date' | 'url';
  assumption?: boolean;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        {assumption && <span className="tag">assumption</span>}
      </label>
      <div className={`input-wrap ${assumption ? 'is-assumption' : ''}`}>
        <input id={id} type={type} value={value} placeholder={placeholder} autoComplete="off"
          onChange={(e) => onChange(e.target.value)} />
      </div>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function SelectField<T extends string>({
  label, value, onChange, options, hint,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-wrap select-wrap">
        <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function Segmented<T extends string>({
  label, value, onChange, options, compact,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  compact?: boolean;
}) {
  return (
    <div className={`segmented ${compact ? 'compact' : ''}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({
  label, checked, onChange, hint,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="toggle-row">
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>
        {label}
        {hint && <span className="hint block">{hint}</span>}
      </label>
    </div>
  );
}

/** Slider with a numeric box. `override` null = showing the base value, untouched. */
export function SliderField({
  label, base, override, min, max, step, onChange, prefix, unit, hint,
}: {
  label: string;
  base: number;
  override: number | null;
  min: number;
  max: number;
  step: number;
  onChange: (v: number | null) => void;
  prefix?: string;
  unit?: string;
  hint?: ReactNode;
}) {
  const id = useId();
  const shown = override ?? base;
  const hi = Math.max(max, shown);
  return (
    <div className="field slider">
      <div className="slider-head">
        <label htmlFor={id}>{label}</label>
        {override !== null ? (
          <button type="button" className="link" onClick={() => onChange(null)}>reset</button>
        ) : (
          <span className="tag muted">as entered</span>
        )}
      </div>
      <input id={id} type="range" min={min} max={hi} step={step} value={shown}
        onChange={(e) => onChange(Number(e.target.value))} />
      <OptNumField label={`${label} (type a value)`} value={override ?? null} placeholder={String(Math.round(base * 100) / 100)}
        prefix={prefix} unit={unit} onChange={onChange} className="slider-num" />
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}
