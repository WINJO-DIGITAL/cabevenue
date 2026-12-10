import type { Summary } from './types';
import { roundTo } from './round';

export type Winner = 'a' | 'b' | 'tie' | 'none';

export interface MetricComparison {
  /** a minus b. Positive means A is better (all three metrics are "higher is better"). */
  diff: number | null;
  /** diff as a % of |b|, null if b is 0 or missing. */
  pctDiff: number | null;
  winner: Winner;
}

export interface Comparison {
  profit: MetricComparison;
  perHour: MetricComparison;
  perMile: MetricComparison;
  /**
   * Fair comparison of jobs that take different amounts of time: what B would have
   * earned in A's time, at B's own profit-per-hour.
   */
  equalTime: { hours: number; aProfit: number; bProfit: number | null; diff: number | null } | null;
}

function compareMetric(a: number | null, b: number | null, tolerance: number, dp: number): MetricComparison {
  if (a === null || b === null) return { diff: null, pctDiff: null, winner: 'none' };
  const diff = roundTo(a - b, dp);
  const winner: Winner = Math.abs(a - b) <= tolerance ? 'tie' : a > b ? 'a' : 'b';
  const pctDiff = b !== 0 ? roundTo(((a - b) / Math.abs(b)) * 100, 1) : null;
  return { diff, pctDiff, winner };
}

/** Compare two jobs. A and B are symmetrical; the UI decides which is "airport" and which is "Uber". */
export function compareSummaries(a: Summary, b: Summary): Comparison {
  const bInATime = b.perHour !== null && a.hours > 0 ? roundTo(b.perHour * a.hours, 2) : null;
  return {
    profit: compareMetric(a.profit, b.profit, 0.005, 2),
    perHour: compareMetric(a.perHour, b.perHour, 0.005, 2),
    perMile: compareMetric(a.perMile, b.perMile, 0.00005, 4),
    equalTime:
      a.hours > 0
        ? {
            hours: a.hours,
            aProfit: a.profit,
            bProfit: bInATime,
            diff: bInATime === null ? null : roundTo(a.profit - bInATime, 2),
          }
        : null,
  };
}
