/** Rounding and input-cleaning helpers. */

/**
 * Round half away from zero to `dp` decimal places, correcting binary floating-point
 * error (so 1.005 -> 1.01, not 1.00). Non-finite values become 0. Never returns -0.
 */
export function roundTo(value: number, dp = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** dp;
  const scaled = Math.abs(value) * factor;
  const rounded = Math.round(scaled + 1e-9) / factor;
  if (rounded === 0) return 0;
  return value < 0 ? -rounded : rounded;
}

/** Round to whole pence. */
export const round2 = (value: number): number => roundTo(value, 2);

/** Round UP to the next whole penny (used for minimum-fare answers). */
export function ceil2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.ceil(value * 100 - 1e-9) / 100;
}

/**
 * Coerce an untrusted number into a safe, non-negative, finite value.
 * Records a human-readable issue when the input had to be changed.
 */
export function cleanNonNegative(value: unknown, label: string, issues: string[]): number {
  if (value === null || value === undefined || value === '') return 0;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    issues.push(`${label} is not a valid number – treated as 0.`);
    return 0;
  }
  if (n < 0) {
    issues.push(`${label} cannot be negative – treated as 0.`);
    return 0;
  }
  return n;
}

/** Like cleanNonNegative but keeps null as null (meaning "not provided"). */
export function cleanNullable(value: unknown, label: string, issues: string[]): number | null {
  if (value === null || value === undefined || value === '') return null;
  return cleanNonNegative(value, label, issues);
}

/** Clamp into [min, max], recording an issue if it had to move. */
export function clampWithIssue(
  value: number,
  min: number,
  max: number,
  label: string,
  issues: string[],
): number {
  if (value < min) {
    issues.push(`${label} was below ${min} – set to ${min}.`);
    return min;
  }
  if (value > max) {
    issues.push(`${label} was above ${max} – set to ${max}.`);
    return max;
  }
  return value;
}

/** Safe division: null when the divisor is not positive/finite. */
export function safeDiv(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null;
  return numerator / denominator;
}

export const LITRES_PER_UK_GALLON = 4.54609;
