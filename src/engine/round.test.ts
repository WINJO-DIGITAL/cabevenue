import { describe, expect, it } from 'vitest';
import { ceil2, cleanNonNegative, roundTo, safeDiv } from './round';

describe('roundTo', () => {
  it('rounds half away from zero despite binary floating point error', () => {
    expect(roundTo(1.005, 2)).toBe(1.01); // 1.005 is stored as 1.00499999999999989…
    expect(roundTo(2.675, 2)).toBe(2.68);
    expect(roundTo(-1.005, 2)).toBe(-1.01);
    expect(roundTo(3.125, 2)).toBe(3.13);
  });
  it('handles decimals, zero and invalid values', () => {
    expect(roundTo(12.345678, 4)).toBe(12.3457);
    expect(roundTo(0.1 + 0.2, 2)).toBe(0.3);
    expect(Object.is(roundTo(-0.0001, 2), 0)).toBe(true); // never -0
    expect(roundTo(NaN)).toBe(0);
    expect(roundTo(Infinity)).toBe(0);
  });
  it('ceil2 always rounds up to the next penny', () => {
    expect(ceil2(5.46)).toBe(5.46);
    expect(ceil2(5.461)).toBe(5.47);
    expect(ceil2(75.46 + 1e-13)).toBe(75.46); // float noise is not a real extra penny
    expect(ceil2(0.1 + 0.2)).toBe(0.3);
  });
});

describe('input cleaning', () => {
  it('rejects negatives and non-numbers, recording an issue', () => {
    const issues: string[] = [];
    expect(cleanNonNegative(-5, 'Fare', issues)).toBe(0);
    expect(cleanNonNegative(NaN, 'Miles', issues)).toBe(0);
    expect(cleanNonNegative('abc', 'Tolls', issues)).toBe(0);
    expect(cleanNonNegative(Infinity, 'Hours', issues)).toBe(0);
    expect(issues).toHaveLength(4);
  });
  it('accepts decimals and treats blank as 0 without complaint', () => {
    const issues: string[] = [];
    expect(cleanNonNegative(12.75, 'Fare', issues)).toBe(12.75);
    expect(cleanNonNegative('', 'Fare', issues)).toBe(0);
    expect(cleanNonNegative(null, 'Fare', issues)).toBe(0);
    expect(issues).toHaveLength(0);
  });
  it('safeDiv returns null instead of NaN/Infinity', () => {
    expect(safeDiv(10, 0)).toBeNull();
    expect(safeDiv(10, -1)).toBeNull();
    expect(safeDiv(10, 4)).toBe(2.5);
  });
});
