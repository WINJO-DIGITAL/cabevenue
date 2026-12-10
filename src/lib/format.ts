import { roundTo } from '../engine/round';

const MINUS = '−';
const nf = (dp: number) =>
  new Intl.NumberFormat('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp });

const isNum = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

/** £1,234.50 / −£12.00 / — for missing. */
export function gbp(n: number | null | undefined, dp = 2): string {
  if (!isNum(n)) return '—';
  const r = roundTo(n, dp);
  return `${r < 0 ? MINUS : ''}£${nf(dp).format(Math.abs(r))}`;
}

/** Signed difference: +£4.20 / −£4.20 */
export function gbpSigned(n: number | null | undefined, dp = 2): string {
  if (!isNum(n)) return '—';
  const r = roundTo(n, dp);
  if (r === 0) return `£${nf(dp).format(0)}`;
  return `${r < 0 ? MINUS : '+'}£${nf(dp).format(Math.abs(r))}`;
}

/** Pence with one decimal: 4.4p */
export function pence(poundsOrPence: number | null | undefined, unit: 'pounds' | 'pence' = 'pounds', dp = 1): string {
  if (!isNum(poundsOrPence)) return '—';
  const p = unit === 'pounds' ? poundsOrPence * 100 : poundsOrPence;
  return `${nf(dp).format(roundTo(p, dp))}p`;
}

export function miles(n: number | null | undefined): string {
  if (!isNum(n)) return '—';
  const r = roundTo(n, 1);
  return `${Number.isInteger(r) ? nf(0).format(r) : nf(1).format(r)} mi`;
}

/** 140 -> "2h 20m", 45 -> "45m", 300 -> "5h" */
export function duration(minutes: number | null | undefined): string {
  if (!isNum(minutes)) return '—';
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function pct(n: number | null | undefined, dp = 0): string {
  if (!isNum(n)) return '—';
  return `${nf(dp).format(roundTo(n, dp))}%`;
}

export function kwh(n: number | null | undefined): string {
  if (!isNum(n)) return '—';
  return `${nf(2).format(roundTo(n, 2))} kWh`;
}

/** "12 Nov 2026" from an ISO date (YYYY-MM-DD) without timezone surprises. */
export function dateLabel(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
