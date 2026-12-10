import { describe, expect, it } from 'vitest';
import { blankVehicle, ID } from '../data/defaults';
import { calcEnergy, effectiveMilesPerKwh, normaliseMix, weightedRatePence } from './energy';
import type { Tariff } from './types';
import { NO_WEAR, petrol, tariffs, tesla } from '../test/fixtures';

/**
 * Sample calculations (worked by hand):
 *
 * EV – Tesla Model Y RWD, 125 miles
 *   energy used  = 125 ÷ 3.7                      = 33.7838 kWh
 *   drawn        = 33.7838 × 1.10 (10% losses)    = 37.1622 kWh
 *   weighted     = 0.70 × 9p + 0.30 × 28p         = 14.7 p/kWh
 *   cost         = 37.1622 × £0.147               = £5.4628  -> £5.46
 *   battery used = 33.7838 ÷ 57                   = 59.27 %
 */
describe('EV energy', () => {
  it('Tesla Model Y 125 miles: 33.78 kWh, £5.46, 59.3% battery', () => {
    const r = calcEnergy(tesla(), tariffs, null, 125);
    expect(r.kind).toBe('ev');
    expect(r.kwhConsumed).toBeCloseTo(33.7838, 3);
    expect(r.kwhBilled).toBeCloseTo(37.1622, 3);
    expect(r.weightedRatePence).toBeCloseTo(14.7, 6);
    expect(r.cost).toBe(5.46);
    expect(r.costPerMile).toBeCloseTo(0.04368, 5);
    expect(r.batteryPctUsed).toBeCloseTo(59.27, 1);
    expect(r.incomplete).toBe(false);
  });

  it('seasonal adjustment lowers efficiency; real-world override replaces it', () => {
    // 3.7 × (1 − 10%) = 3.33 mi/kWh
    expect(effectiveMilesPerKwh({ milesPerKwh: 3.7, milesPerKwhOverride: null, seasonalAdjustmentPct: -10 })).toBeCloseTo(3.33, 6);
    // override wins over baseline AND seasonal
    expect(effectiveMilesPerKwh({ milesPerKwh: 3.7, milesPerKwhOverride: 4.1, seasonalAdjustmentPct: -10 })).toBe(4.1);
    // 37 miles @ 3.33 = 11.11 kWh
    const r = calcEnergy(tesla({ seasonalAdjustmentPct: -10 }), tariffs, null, 37);
    expect(r.kwhConsumed).toBeCloseTo(11.1111, 3);
  });

  it('battery degradation reduces usable capacity (affects % used, not mi/kWh)', () => {
    const fresh = calcEnergy(tesla(), tariffs, null, 100);
    const aged = calcEnergy(tesla({ batteryDegradationPct: 10 }), tariffs, null, 100);
    expect(aged.kwhConsumed).toBeCloseTo(fresh.kwhConsumed, 9);
    expect(aged.usableBatteryKwh).toBeCloseTo(51.3, 6); // 57 × 0.9
    expect(aged.batteryPctUsed!).toBeGreaterThan(fresh.batteryPctUsed!);
  });

  it('warns when a job needs more than a full battery', () => {
    const r = calcEnergy(tesla(), tariffs, null, 400);
    expect(r.batteryPctUsed!).toBeGreaterThan(100);
    expect(r.warnings.join(' ')).toMatch(/charge mid-job/);
  });
});

describe('charging tariff weighting', () => {
  it('weights 70% off-peak 9p / 30% peak 28p = 14.7p/kWh', () => {
    expect(weightedRatePence({ [ID.offPeak]: 70, [ID.peak]: 30 }, tariffs)).toBeCloseTo(14.7, 9);
  });
  it('50/50 split = 18.5p/kWh; single tariff = its own rate', () => {
    expect(weightedRatePence({ [ID.offPeak]: 50, [ID.peak]: 50 }, tariffs)).toBeCloseTo(18.5, 9);
    expect(weightedRatePence({ [ID.rapid]: 100 }, tariffs)).toBe(79);
  });
  it('scales shares that do not add up to 100 and warns', () => {
    const n = normaliseMix({ [ID.offPeak]: 35, [ID.peak]: 15 }, tariffs); // = 70/30 proportionally
    expect(n.totalPct).toBe(50);
    expect(n.warnings[0]).toMatch(/add up to 50%/);
    expect(weightedRatePence({ [ID.offPeak]: 35, [ID.peak]: 15 }, tariffs)).toBeCloseTo(14.7, 9);
  });
  it('ignores unknown tariffs, zero and negative shares', () => {
    expect(weightedRatePence({ nope: 100 }, tariffs)).toBeNull();
    expect(weightedRatePence({ [ID.offPeak]: -50, [ID.peak]: 0 }, tariffs)).toBeNull();
  });
  it('no tariff at all -> cost excluded and flagged incomplete', () => {
    const r = calcEnergy(tesla({ chargeMix: {} }), tariffs, null, 100);
    expect(r.cost).toBe(0);
    expect(r.incomplete).toBe(true);
  });
  it('a per-job mix overrides the vehicle default', () => {
    const rapidOnly = calcEnergy(tesla(), tariffs, { [ID.rapid]: 100 }, 37); // 10 kWh × 1.1 × £0.79
    expect(rapidOnly.cost).toBe(8.69);
  });
});

describe('charging losses', () => {
  const tenPence: Tariff[] = [{ id: 't', name: 'Ten', ratePence: 10, sessionFee: 0, avgSessionKwh: 30, chargerKw: null }];
  const at = (lossPct: number) =>
    calcEnergy(tesla({ chargingLossPct: lossPct, chargeMix: { t: 100 } }), tenPence, null, 37); // exactly 10 kWh at 3.7 mi/kWh
  it('0% losses: 10 kWh × 10p = £1.00; 10% = £1.10; 20% = £1.20', () => {
    expect(at(0).cost).toBe(1);
    expect(at(10).cost).toBe(1.1);
    expect(at(20).cost).toBe(1.2);
  });
  it('losses increase the billed kWh but not the energy consumed', () => {
    expect(at(20).kwhConsumed).toBeCloseTo(10, 9);
    expect(at(20).kwhBilled).toBeCloseTo(12, 9);
  });
});

describe('session fees and charging time (kW is not kWh)', () => {
  it('spreads a session fee over the energy in a session', () => {
    // 111 mi ÷ 3.7 = 30 kWh, no losses, all rapid @79p + £1.50 session fee (30 kWh per session = exactly 1 session)
    const withFee = tariffs.map((t) => (t.id === ID.rapid ? { ...t, sessionFee: 1.5, avgSessionKwh: 30 } : t));
    const v = tesla({ chargingLossPct: 0, chargeMix: { [ID.rapid]: 100 } });
    const r = calcEnergy(v, withFee, null, 111);
    expect(r.cost).toBe(25.2); // 30 × 0.79 + 1.50
  });
  it('only estimates charging time when every tariff used has a charger power', () => {
    const v = tesla({ chargingLossPct: 0, chargeMix: { [ID.offPeak]: 100 } });
    expect(calcEnergy(v, tariffs, null, 37).chargingMinutes).toBeNull();
    const withKw = tariffs.map((t) => (t.id === ID.offPeak ? { ...t, chargerKw: 7 } : t));
    // 10 kWh ÷ 7 kW = 1.4286 h = 85.7 min
    expect(calcEnergy(v, withKw, null, 37).chargingMinutes).toBeCloseTo(85.714, 2);
    // one of two tariffs lacks kW -> not enough data
    const mixed = tesla({ chargingLossPct: 0, chargeMix: { [ID.offPeak]: 50, [ID.peak]: 50 } });
    expect(calcEnergy(mixed, withKw, null, 37).chargingMinutes).toBeNull();
  });
});

describe('petrol / diesel / hybrid (UK imperial MPG, 4.54609 L per gallon)', () => {
  it('petrol: 125 mi @ 45 MPG, 145.9p -> 12.628 L, £18.42', () => {
    const r = calcEnergy(petrol(), tariffs, null, 125);
    expect(r.kind).toBe('combustion');
    expect(r.litres).toBeCloseTo(12.628, 3); // 125 ÷ 45 × 4.54609
    expect(r.cost).toBe(18.42);
  });
  it('diesel: 100 mi @ 52 MPG, 150p -> 8.742 L, £13.11', () => {
    const v = { ...blankVehicle('d', 'diesel'), mpg: 52, fuelPricePence: 150, costLayers: NO_WEAR };
    const r = calcEnergy(v, tariffs, null, 100);
    expect(r.litres).toBeCloseTo(8.7425, 3);
    expect(r.cost).toBe(13.11);
  });
  it('hybrid: costed as petrol at its own MPG (100 mi @ 62 MPG, 140p = £10.27)', () => {
    const v = { ...blankVehicle('h', 'hybrid'), mpg: 62, fuelPricePence: 140, costLayers: NO_WEAR };
    const r = calcEnergy(v, tariffs, null, 100);
    expect(r.litres).toBeCloseTo(7.3324, 3);
    expect(r.cost).toBe(10.27);
    expect(r.electricCost).toBe(0);
  });
  it('different MPG in the same category gives different costs (no category-wide assumption)', () => {
    const a = calcEnergy(petrol({ mpg: 35 }), tariffs, null, 100).cost;
    const b = calcEnergy(petrol({ mpg: 55 }), tariffs, null, 100).cost;
    expect(a).toBeGreaterThan(b);
  });
  it('missing MPG is flagged rather than silently free', () => {
    const r = calcEnergy(petrol({ mpg: 0 }), tariffs, null, 100);
    expect(r.cost).toBe(0);
    expect(r.incomplete).toBe(true);
  });
});

describe('plug-in hybrid', () => {
  /**
   * 100 miles, 40% electric, 3.0 mi/kWh, 12% losses, 100% off-peak 9p; 42 MPG @ 140p
   *   electric: 40 mi ÷ 3.0 = 13.333 kWh × 1.12 = 14.933 kWh × £0.09 = £1.344 -> £1.34
   *   petrol:   60 mi ÷ 42 × 4.54609 = 6.4944 L × £1.40 = £9.0922 -> £9.09
   *   total £10.43
   */
  const phev = {
    ...blankVehicle('p', 'phev'),
    batteryKwh: 13,
    milesPerKwh: 3,
    chargingLossPct: 12,
    electricSharePct: 40,
    mpg: 42,
    fuelPricePence: 140,
    chargeMix: { [ID.offPeak]: 100 },
    costLayers: NO_WEAR,
  };
  it('costs the electric and petrol portions independently', () => {
    const r = calcEnergy(phev, tariffs, null, 100);
    expect(r.kind).toBe('phev');
    expect(r.electricMiles).toBeCloseTo(40, 9);
    expect(r.fuelMiles).toBeCloseTo(60, 9);
    expect(r.kwhConsumed).toBeCloseTo(13.3333, 3);
    expect(r.litres).toBeCloseTo(6.4944, 3);
    expect(r.electricCost).toBe(1.34);
    expect(r.fuelCost).toBe(9.09);
    expect(r.cost).toBe(10.43);
  });
  it('0% electric = pure petrol, 100% electric = pure electricity', () => {
    expect(calcEnergy({ ...phev, electricSharePct: 0 }, tariffs, null, 100).electricCost).toBe(0);
    expect(calcEnergy({ ...phev, electricSharePct: 100 }, tariffs, null, 100).fuelCost).toBe(0);
  });
  it('warns if the electric share needs more than the battery holds', () => {
    // 13 kWh × 3.0 = 39 miles of range; 100 miles at 80% electric needs 80 miles
    const r = calcEnergy({ ...phev, electricSharePct: 80 }, tariffs, null, 100);
    expect(r.warnings.join(' ')).toMatch(/recharge during the job/);
  });
});

describe('edge cases', () => {
  it('zero miles gives zero cost and no NaN', () => {
    const r = calcEnergy(tesla(), tariffs, null, 0);
    expect(r.cost).toBe(0);
    expect(r.costPerMile).toBeNull();
    expect(r.batteryPctUsed).toBeNull();
  });
  it('negative or invalid miles are treated as 0', () => {
    expect(calcEnergy(tesla(), tariffs, null, -50).cost).toBe(0);
    expect(calcEnergy(tesla(), tariffs, null, NaN).cost).toBe(0);
  });
  it('decimal miles work', () => {
    const r = calcEnergy(tesla({ chargingLossPct: 0, chargeMix: { [ID.offPeak]: 100 } }), tariffs, null, 12.5);
    expect(r.kwhConsumed).toBeCloseTo(12.5 / 3.7, 9);
  });
});
