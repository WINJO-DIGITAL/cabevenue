import { describe, expect, it } from 'vitest';
import { ID } from '../data/defaults';
import { airportBreakEven, maxDeadMiles, returnFareEffect, uberHourlyNeeded } from './breakeven';
import { compareSummaries } from './compare';
import { applyWhatIf, NO_WHAT_IF } from './whatif';
import { blendSummaries, calcAirportJob, calcUberJob, summarise } from './trip';
import { ctx, exampleAirport, exampleUber } from '../test/fixtures';

const c = ctx();
const airport = exampleAirport(); // £95, 125 mi, 140 min, energy £5.46 -> profit £89.54, £38.37/h
const uber = exampleUber(); //        £140 payout, 150 mi, 5 h, energy £6.56 -> profit £133.44, £26.69/h

describe('comparison', () => {
  const a = summarise(calcAirportJob(airport, c));
  const b = summarise(calcUberJob(uber, c));
  const cmp = compareSummaries(a, b);

  it('Uber shift earns more in total, airport pays more per hour and per mile? (checked, not assumed)', () => {
    expect(cmp.profit.winner).toBe('b'); //  133.44 > 89.54
    expect(cmp.profit.diff).toBe(-43.9); //  89.54 − 133.44
    expect(cmp.perHour.winner).toBe('a'); // 38.37 > 26.69
    expect(cmp.perHour.diff).toBe(11.68);
    expect(cmp.perMile.winner).toBe('b'); // 0.7163 < 0.8896
  });
  it('shows the % difference', () => {
    expect(cmp.perHour.pctDiff).toBeCloseTo(43.8, 1); // 11.68 ÷ 26.69
  });
  it('equal-time view: Uber at £26.69/h for the airport job\'s 2.33 h = £62.28', () => {
    expect(cmp.equalTime!.bProfit).toBe(62.28); // 26.69 × 2.3333 = 62.2767
    expect(cmp.equalTime!.diff).toBe(27.26); //    89.54 − 62.28
  });
  it('ties within half a penny; missing data gives no winner', () => {
    expect(compareSummaries(a, a).profit.winner).toBe('tie');
    expect(compareSummaries(a, { ...b, perHour: null }).perHour.winner).toBe('none');
  });
});

describe('break-even fare for the airport job', () => {
  it('minimum fare to cover all operating costs = the costs (£5.46 energy only)', () => {
    const be = airportBreakEven(airport, c, 20, null);
    expect(be.costsToCover).toBe(5.46);
    expect(be.minFareToCoverCosts).toBe(5.46);
    expect(calcAirportJob({ ...airport, passengerFare: be.minFareToCoverCosts! }, c).operatingProfit).toBeGreaterThanOrEqual(0);
    expect(calcAirportJob({ ...airport, passengerFare: be.minFareToCoverCosts! - 0.01 }, c).operatingProfit).toBeLessThan(0);
  });
  it('minimum fare for a £30/h target: 2.3333 h × £30 = £70 profit -> fare £75.46', () => {
    const be = airportBreakEven(airport, c, 30, null);
    expect(be.minFareForTarget).toBe(75.46);
    const at = calcAirportJob({ ...airport, passengerFare: be.minFareForTarget! }, c);
    expect(at.metrics.profitPerHour!).toBeGreaterThanOrEqual(30);
    // one penny less misses the target (compare unrounded £/h: the displayed ratio is rounded to pence)
    const under = calcAirportJob({ ...airport, passengerFare: be.minFareForTarget! - 0.01 }, c);
    expect(under.operatingProfit / under.time.hours).toBeLessThan(30);
  });
  it('fare needed to match Uber\'s profit per hour (£26.69/h) is lower than the current £95', () => {
    const be = airportBreakEven(airport, c, 30, 26.69);
    expect(be.minFareToMatchUber).toBe(67.74); // 26.69 × 2.3333 + 5.46 = 62.2767 + 5.46 = 67.7367 -> rounded up
  });
  it('airport fees and wear raise the break-even fare (same engine as the calculator)', () => {
    const plain = airportBreakEven(airport, c, 30, null).minFareForTarget!;
    const withFee = airportBreakEven({ ...airport, airportFee: 7, feeHandling: 'absorbed' }, c, 30, null).minFareForTarget!;
    expect(withFee).toBeCloseTo(plain + 7, 2);
    // fee added to the customer's fare: the customer covers it, so the fare to charge is unchanged
    const passedOn = airportBreakEven({ ...airport, airportFee: 7, feeHandling: 'added_to_fare' }, c, 30, null).minFareForTarget!;
    expect(passedOn).toBeCloseTo(plain, 2);
  });
  it('zero time gives null fare targets rather than nonsense', () => {
    const be = airportBreakEven({ ...airport, totalMinutesOverride: null, milesToPickup: 0, milesWithPassenger: 0, returnEmptyMiles: 0 }, c, 30, null);
    expect(be.minFareForTarget).toBeNull();
  });
});

describe('maximum acceptable dead mileage', () => {
  it('finds the empty-return distance at which profit/hour drops to the target', () => {
    const base = exampleAirport({ totalMinutesOverride: null });
    const target = 30;
    const r = maxDeadMiles(base, c, target);
    expect(r.notAchievable).toBe(false);
    expect(r.miles!).toBeGreaterThan(0);
    const at = (m: number) => calcAirportJob({ ...base, returnEmptyMiles: m }, c).metrics.profitPerHour!;
    expect(at(r.miles!)).toBeGreaterThanOrEqual(target);
    expect(at(r.miles! + 0.5)).toBeLessThan(target);
  });
  it('reports "not achievable" when even a zero-mile empty return misses the target', () => {
    const r = maxDeadMiles(exampleAirport({ totalMinutesOverride: null, passengerFare: 20 }), c, 50);
    expect(r.notAchievable).toBe(true);
    expect(r.miles).toBeNull();
  });
  it('a paid-return scenario is treated as "part-paid" so empty miles can be varied', () => {
    const r = maxDeadMiles(
      exampleAirport({ totalMinutesOverride: null, returnScenario: 'paid', returnFare: 60, returnPaidMiles: 30 }),
      c,
      20,
    );
    expect(r.notAchievable).toBe(false);
  });
});

describe('Uber hourly earnings needed to beat the airport booking', () => {
  it('needs the airport £/h plus its own running costs per hour: 38.37 + 1.31 = £39.68/h net', () => {
    // Uber running cost = £6.56 energy over 5 h = £1.312/h
    const r = uberHourlyNeeded(uber, c, 38.37)!;
    expect(r.runningCostPerHour).toBe(1.31);
    expect(r.netPerHour).toBe(39.68);
    expect(r.grossPerHour).toBeNull(); // payout mode: no % to gross up
  });
  it('shows the gross equivalent when Uber\'s fee is a percentage (25% -> ÷ 0.75)', () => {
    const r = uberHourlyNeeded({ ...uber, feeMode: 'percent', feePercent: 25 }, c, 38.37)!;
    expect(r.grossPerHour).toBeCloseTo(39.68 / 0.75, 2);
  });
  it('is consistent with the calculator: earning that much per hour ties the airport job', () => {
    const r = uberHourlyNeeded(uber, c, 38.37)!;
    const tie = calcUberJob({ ...uber, netPayout: r.netPerHour * 5 }, c);
    expect(tie.metrics.profitPerHour!).toBeCloseTo(38.37, 1);
  });
  it('needs a duration', () => {
    expect(uberHourlyNeeded({ ...uber, totalMinutes: 0 }, c, 30)).toBeNull();
  });
});

describe('effect of securing a return fare', () => {
  it('£80 paid return over the same 60 miles adds £80 of profit and lifts £/hour', () => {
    const base = exampleAirport({ totalMinutesOverride: null });
    const e = returnFareEffect(base, c, 80, 60, 30);
    expect(e.deltaProfit).toBe(80);
    expect(e.deltaPerHour!).toBeGreaterThan(0);
    expect(e.paid.miles).toBe(125);
    expect(e.empty.miles).toBe(125);
  });
  it('returns the return fare needed for the whole job to reach the target £/h', () => {
    const base = exampleAirport({ totalMinutesOverride: null });
    const e = returnFareEffect(base, c, 0, 60, 30);
    const paidAtNeeded = calcAirportJob(
      { ...base, returnScenario: 'paid', returnFare: e.returnFareForTarget!, returnPaidMiles: 60, returnEmptyMiles: 0 },
      c,
    );
    expect(paidAtNeeded.metrics.profitPerHour!).toBeGreaterThanOrEqual(30);
  });
});

describe('what-if', () => {
  it('no changes = base case', () => {
    const o = applyWhatIf(airport, uber, NO_WHAT_IF, c);
    expect(o.airport.profit).toBe(89.54);
    expect(o.uber.profit).toBe(133.44);
  });
  it('airport fare override', () => {
    expect(applyWhatIf(airport, uber, { ...NO_WHAT_IF, airportFare: 120 }, c).airport.profit).toBe(114.54);
  });
  it('Uber hourly override: £30/h net for 5 h = £150 payout', () => {
    const o = applyWhatIf(airport, uber, { ...NO_WHAT_IF, uberNetPerHour: 30 }, c);
    expect(o.uber.revenue).toBe(150);
    expect(o.uber.profit).toBe(143.44);
  });
  it('charging tariff override changes both jobs (same vehicle)', () => {
    const o = applyWhatIf(airport, uber, { ...NO_WHAT_IF, chargeMix: { [ID.rapid]: 100 } }, c);
    expect(o.airport.energyCost).toBeGreaterThan(5.46);
    expect(o.uber.energyCost).toBeGreaterThan(6.56);
  });
  it('dead mileage override rebuilds the return leg from legs and ignores typed totals', () => {
    const o = applyWhatIf(airport, uber, { ...NO_WHAT_IF, deadMiles: 20 }, c);
    expect(o.airport.miles).toBe(5 + 60 + 20);
    expect(o.airport.emptyMiles).toBe(5 + 20);
  });
  it('return probability blends a paid-return outcome with an empty-return outcome', () => {
    const base = exampleAirport({ totalMinutesOverride: null });
    const w = { ...NO_WHAT_IF, returnProbabilityPct: 50, returnFare: 80 };
    const o = applyWhatIf(base, uber, w, c);
    const empty = summarise(calcAirportJob(base, c));
    const paid = summarise(calcAirportJob({ ...base, returnScenario: 'paid', returnFare: 80, returnPaidMiles: 60, returnEmptyMiles: 0 }, c));
    expect(o.airport.profit).toBeCloseTo((empty.profit + paid.profit) / 2, 2); // empty 50% / paid 50%
    expect(o.airport.profit).toBeGreaterThan(empty.profit);
    expect(o.airport.profit).toBeLessThan(paid.profit);
  });
  it('0% and 100% probability equal the two pure outcomes', () => {
    const base = exampleAirport({ totalMinutesOverride: null });
    const empty = summarise(calcAirportJob(base, c));
    const paid = summarise(calcAirportJob({ ...base, returnScenario: 'paid', returnFare: 80, returnPaidMiles: 60, returnEmptyMiles: 0 }, c));
    expect(blendSummaries(empty, paid, 0).profit).toBe(empty.profit);
    expect(blendSummaries(empty, paid, 1).profit).toBe(paid.profit);
    const full = applyWhatIf(base, uber, { ...NO_WHAT_IF, returnProbabilityPct: 100, returnFare: 80 }, c);
    expect(full.airport.profit).toBe(paid.profit);
  });
});
