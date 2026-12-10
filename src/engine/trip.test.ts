import { describe, expect, it } from 'vitest';
import { blankUberInput, ID, makeCostLayers } from '../data/defaults';
import { calcAirportJob, calcUberJob, summarise } from './trip';
import { calcWear } from './wear';
import { ctx, exampleAirport, exampleUber, NO_WEAR, petrol, tesla } from '../test/fixtures';

/**
 * Worked example used throughout (Tesla Model Y RWD, wear layers OFF so only energy is in costs):
 *   125 miles -> electricity £5.46 (see energy.test.ts)
 *   Airport £95:  profit = 95 − 5.46 = £89.54 ; 140 min = 2.3333 h ; £38.37/h ; £0.7163/mile
 *   150 miles -> electricity = 150 ÷ 3.7 × 1.1 × 0.147 = £6.5554 -> £6.56
 *   Uber £140 payout, 5 h: profit = 140 − 6.56 = £133.44 ; £26.69/h ; £0.8896/mile
 */
describe('airport job – the brief\'s worked example', () => {
  const r = calcAirportJob(exampleAirport(), ctx());
  it('revenue, energy, profit', () => {
    expect(r.revenue.total).toBe(95);
    expect(r.costs.energy).toBe(5.46);
    expect(r.costs.total).toBe(5.46);
    expect(r.operatingProfit).toBe(89.54);
  });
  it('distance: 5 + 60 + 60 = 125 miles, 65 of them empty', () => {
    expect(r.distance.total).toBe(125);
    expect(r.distance.paid).toBe(60);
    expect(r.distance.empty).toBe(65);
    expect(r.distance.emptySharePct).toBe(52);
  });
  it('time 2h20 and ratios', () => {
    expect(r.time.totalMinutes).toBe(140);
    expect(r.time.hours).toBeCloseTo(2.3333, 4);
    expect(r.metrics.profitPerHour).toBe(38.37); // 89.54 ÷ 2.3333
    expect(r.metrics.profitPerMile).toBeCloseTo(0.7163, 4); // 89.54 ÷ 125
    expect(r.metrics.revenuePerMile).toBeCloseTo(0.76, 4); // 95 ÷ 125
    expect(r.metrics.operatingCostPerMile).toBeCloseTo(0.0437, 4);
  });
  it('revenue minus costs always equals operating profit', () => {
    expect(r.revenue.total - r.costs.total).toBeCloseTo(r.operatingProfit, 9);
  });
});

describe('empty return miles and paid return bookings', () => {
  it('ignoring the empty return flatters the job: all-miles £/mile is lower than passenger-miles £/mile', () => {
    const r = calcAirportJob(exampleAirport(), ctx());
    const passengerOnly = r.operatingProfit / r.distance.withPassenger;
    expect(passengerOnly).toBeGreaterThan(r.metrics.profitPerMile!);
  });

  it('empty return: 120 miles of driving for 60 paid miles when nothing else is added', () => {
    const r = calcAirportJob(exampleAirport({ milesToPickup: 0, totalMinutesOverride: null }), ctx());
    expect(r.distance.total).toBe(120);
    expect(r.distance.empty).toBe(60);
  });

  it('paid return booking adds revenue, makes the return miles paid, and ignores empty miles', () => {
    const empty = calcAirportJob(exampleAirport({ totalMinutesOverride: null }), ctx());
    const paid = calcAirportJob(
      exampleAirport({ totalMinutesOverride: null, returnScenario: 'paid', returnFare: 80, returnPaidMiles: 60, returnEmptyMiles: 999 }),
      ctx(),
    );
    expect(paid.distance.total).toBe(125); // 5 + 60 + 60 paid (the 999 empty miles are not used in this scenario)
    expect(paid.distance.paid).toBe(120);
    expect(paid.distance.empty).toBe(5);
    expect(paid.revenue.total).toBe(175);
    expect(paid.operatingProfit).toBeGreaterThan(empty.operatingProfit);
    expect(paid.operatingProfit - empty.operatingProfit).toBeCloseTo(80, 2); // same miles/time, +£80
  });

  it('airport pickup followed by another fare: dead miles to the next pickup + the next fare', () => {
    const r = calcAirportJob(
      exampleAirport({ totalMinutesOverride: null, returnScenario: 'next_fare', returnEmptyMiles: 12, returnPaidMiles: 40, returnFare: 70 }),
      ctx(),
    );
    expect(r.distance.total).toBe(5 + 60 + 12 + 40);
    expect(r.distance.empty).toBe(5 + 12);
    expect(r.revenue.fare).toBe(165);
  });

  it('partly empty return: both empty and paid miles count', () => {
    const r = calcAirportJob(
      exampleAirport({ totalMinutesOverride: null, returnScenario: 'partial', returnEmptyMiles: 30, returnPaidMiles: 30, returnFare: 35 }),
      ctx(),
    );
    expect(r.distance.total).toBe(5 + 60 + 30 + 30);
    expect(r.distance.empty).toBe(35);
    expect(r.revenue.total).toBe(130);
  });

  it('a stale return fare is ignored when the scenario is "empty"', () => {
    const r = calcAirportJob(exampleAirport({ returnFare: 500, returnPaidMiles: 200 }), ctx());
    expect(r.revenue.total).toBe(95);
    expect(r.distance.total).toBe(125);
  });

  it('typed total miles replaces the legs; empty = total − paid', () => {
    const r = calcAirportJob(exampleAirport({ totalMilesOverride: 140 }), ctx());
    expect(r.distance.total).toBe(140);
    expect(r.distance.paid).toBe(60);
    expect(r.distance.empty).toBe(80);
    expect(r.distance.overridden).toBe(true);
  });
});

describe('airport fees', () => {
  const base = () => calcAirportJob(exampleAirport(), ctx());
  it('absorbed by the driver: reduces profit by the full fee', () => {
    const r = calcAirportJob(exampleAirport({ airportFee: 7, feeHandling: 'absorbed' }), ctx());
    expect(r.costs.airportFees).toBe(7);
    expect(r.revenue.total).toBe(95);
    expect(r.operatingProfit).toBeCloseTo(base().operatingProfit - 7, 9);
  });
  it('added to the customer fare: revenue rises by the fee, profit is unchanged', () => {
    const r = calcAirportJob(exampleAirport({ airportFee: 7, feeHandling: 'added_to_fare' }), ctx());
    expect(r.revenue.passedOnFees).toBe(7);
    expect(r.revenue.total).toBe(102);
    expect(r.costs.airportFees).toBe(7);
    expect(r.operatingProfit).toBe(base().operatingProfit);
  });
  it('parking, tolls, other expenses and customer extras flow through', () => {
    const r = calcAirportJob(
      exampleAirport({ parkingFee: 3, tolls: 2.5, otherExpenses: 1.25, extraCharges: 10 }),
      ctx(),
    );
    expect(r.costs.parking).toBe(3);
    expect(r.costs.tolls).toBe(2.5);
    expect(r.costs.otherExpenses).toBe(1.25);
    expect(r.revenue.extras).toBe(10);
    // 89.54 + 10 extras − 3 − 2.5 − 1.25
    expect(r.operatingProfit).toBe(92.79);
  });
});

describe('time estimates', () => {
  it('estimates unlabelled legs from the average speed and says so', () => {
    // 5 mi @ 40 = 7.5 min ; 60 mi @ 40 = 90 ; 60 mi @ 40 = 90 -> 187.5 min
    const r = calcAirportJob(exampleAirport({ totalMinutesOverride: null }), ctx());
    expect(r.time.totalMinutes).toBeCloseTo(187.5, 6);
    expect(r.time.estimated).toBe(true);
  });
  it('uses the entered journey duration and waiting time', () => {
    // 7.5 + 70 journey + 20 waiting + 90 empty return = 187.5
    const r = calcAirportJob(
      exampleAirport({ totalMinutesOverride: null, journeyMinutes: 70, waitingMinutes: 20 }),
      ctx(),
    );
    expect(r.time.totalMinutes).toBeCloseTo(187.5, 6);
    expect(r.time.waitingMinutes).toBe(20);
  });
});

describe('Uber – commission vs net payout (no double counting)', () => {
  const gross = (over = {}) => ({ ...blankUberInput('trip'), grossFare: 100, totalMinutes: 60, totalMilesOverride: 20, ...over });

  it('percentage commission: 25% of £100 = £25 fee', () => {
    const r = calcUberJob(gross({ feeMode: 'percent', feePercent: 25 }), ctx());
    expect(r.costs.platformFees).toBe(25);
    expect(r.revenue.total).toBe(100);
  });
  it('fixed fee amount, capped at the fare', () => {
    expect(calcUberJob(gross({ feeMode: 'amount', feeAmount: 18.4 }), ctx()).costs.platformFees).toBe(18.4);
    expect(calcUberJob(gross({ feeMode: 'amount', feeAmount: 500 }), ctx()).costs.platformFees).toBe(100);
  });
  it('the same job entered as % fee, as £ fee, or as payout gives the same profit', () => {
    const pct = calcUberJob(gross({ feeMode: 'percent', feePercent: 25 }), ctx());
    const amt = calcUberJob(gross({ feeMode: 'amount', feeAmount: 25 }), ctx());
    const payout = calcUberJob(gross({ feeMode: 'payout', netPayout: 75 }), ctx());
    const payoutOnly = calcUberJob(gross({ feeMode: 'payout', netPayout: 75, grossFare: 0 }), ctx());
    expect(amt.operatingProfit).toBe(pct.operatingProfit);
    expect(payout.operatingProfit).toBe(pct.operatingProfit);
    expect(payoutOnly.operatingProfit).toBe(pct.operatingProfit);
    expect(payout.costs.platformFees).toBe(25); // derived: 100 − 75
    expect(payoutOnly.costs.platformFees).toBe(0); // no gross entered, nothing to show
  });
  it('payout mode never applies the commission % or surge on top', () => {
    const r = calcUberJob(gross({ feeMode: 'payout', netPayout: 75, feePercent: 25, surgeMultiplier: 2 }), ctx());
    expect(r.costs.platformFees).toBe(25);
    expect(r.operatingProfit).toBe(calcUberJob(gross({ feeMode: 'payout', netPayout: 75 }), ctx()).operatingProfit);
    expect(r.warnings.join(' ')).toMatch(/Surge multiplier is ignored/);
  });
  it('tips and promotions are added after the fee and are not commissioned', () => {
    const r = calcUberJob(gross({ feeMode: 'percent', feePercent: 25, tips: 10, promotions: 5 }), ctx());
    expect(r.revenue.total).toBe(115);
    expect(r.costs.platformFees).toBe(25); // still 25% of the £100 fare only
    expect(r.costs.energy).toBe(0.87); // 20 mi ÷ 3.7 × 1.1 × £0.147
    expect(r.operatingProfit).toBe(89.13); // 115 − 25 − 0.87
  });
  it('surge multiplier applies to a base fare before the % fee', () => {
    const r = calcUberJob(gross({ grossFare: 50, surgeMultiplier: 1.5, feeMode: 'percent', feePercent: 20 }), ctx());
    expect(r.revenue.fare).toBe(75);
    expect(r.costs.platformFees).toBe(15);
  });
});

describe('Uber – trip legs vs whole shift', () => {
  it('trip: miles to pickup + passenger miles + dead miles', () => {
    const r = calcUberJob(
      { ...blankUberInput('trip'), grossFare: 20, feeMode: 'percent', feePercent: 25, milesToPickup: 2, milesWithPassenger: 6.5, deadMiles: 3, totalMinutes: 30 },
      ctx(),
    );
    expect(r.kind).toBe('uber_trip');
    expect(r.distance.total).toBe(11.5);
    expect(r.distance.paid).toBe(6.5);
    expect(r.distance.empty).toBe(5);
  });
  it('shift: £140 payout, 150 miles, 5 h -> £133.44 profit, £26.69/h, £0.8896/mile', () => {
    const r = calcUberJob(exampleUber(), ctx());
    expect(r.kind).toBe('uber_shift');
    expect(r.costs.energy).toBe(6.56);
    expect(r.operatingProfit).toBe(133.44);
    expect(r.metrics.profitPerHour).toBe(26.69);
    expect(r.metrics.profitPerMile).toBeCloseTo(0.8896, 4);
  });
  it('waiting time is part of the total, not added to it', () => {
    const a = calcUberJob(exampleUber({ waitingMinutes: 0 }), ctx());
    const b = calcUberJob(exampleUber({ waitingMinutes: 45 }), ctx());
    expect(b.time.totalMinutes).toBe(a.time.totalMinutes);
    expect(b.time.waitingMinutes).toBe(45);
    expect(calcUberJob(exampleUber({ waitingMinutes: 400 }), ctx()).warnings.join(' ')).toMatch(/Waiting time is longer/);
  });
});

describe('vehicle types in a full job', () => {
  it('petrol car: same job, fuel instead of electricity', () => {
    const r = calcAirportJob(exampleAirport(), ctx(petrol()));
    expect(r.costs.energy).toBe(18.42);
    expect(r.operatingProfit).toBe(76.58);
  });
});

describe('wear / overhead layers (and avoiding double counting)', () => {
  /**
   * 125 mi: tyres 2.5p = £3.125 -> £3.13 ; servicing 2p = £2.50 ; depreciation 6p = £7.50
   * insurance £1.20/h × 2.3333 h = £2.80
   */
  it('per-mile layers use miles, per-hour layers use hours', () => {
    const w = calcWear(makeCostLayers({ insurance: { enabled: true, amount: 1.2, basis: 'per_hour' } }), 125, 140 / 60);
    const byKey = Object.fromEntries(w.lines.map((l) => [l.key, l.cost]));
    expect(byKey.tyres).toBe(3.13);
    expect(byKey.servicing).toBe(2.5);
    expect(byKey.depreciation).toBe(7.5);
    expect(byKey.insurance).toBe(2.8);
    expect(byKey.finance).toBe(0);
    expect(w.total).toBe(15.93);
  });
  it('disabled layers cost nothing even if an amount is saved', () => {
    const w = calcWear(makeCostLayers({ tyres: { enabled: false, amount: 50, basis: 'per_mile' } }), 100, 2);
    expect(w.lines.find((l) => l.key === 'tyres')!.cost).toBe(0);
  });
  it('warns when depreciation and finance/lease are both on (the car would be counted twice)', () => {
    const both = calcWear(
      makeCostLayers({ finance: { enabled: true, amount: 3, basis: 'per_hour' } }),
      100,
      2,
    );
    expect(both.warnings.join(' ')).toMatch(/count the vehicle cost twice/);
    const justFinance = calcWear(
      makeCostLayers({
        depreciation: { enabled: false, amount: 6, basis: 'per_mile' },
        finance: { enabled: true, amount: 3, basis: 'per_hour' },
      }),
      100,
      2,
    );
    expect(justFinance.warnings).toHaveLength(0);
  });
  it('wear reduces profit but is shown separately from energy (no double count)', () => {
    const noWear = calcAirportJob(exampleAirport(), ctx(tesla()));
    const withWear = calcAirportJob(exampleAirport(), ctx(tesla({ costLayers: makeCostLayers() })));
    expect(withWear.costs.energy).toBe(noWear.costs.energy);
    expect(withWear.costs.wear).toBe(13.13); // 125 mi × (2.5 + 2 + 6)p = £13.125
    expect(noWear.operatingProfit - withWear.operatingProfit).toBeCloseTo(13.13, 2);
  });
});

describe('zero, invalid and decimal inputs', () => {
  it('zero fare: profit is minus the costs; ratios are still numbers', () => {
    const r = calcAirportJob(exampleAirport({ passengerFare: 0 }), ctx());
    expect(r.operatingProfit).toBe(-5.46);
    expect(r.metrics.profitPerHour).toBeLessThan(0);
    expect(r.metrics.marginPct).toBeNull(); // no revenue, no margin
  });
  it('zero mileage: no NaN/Infinity, per-mile figures are null, warning shown', () => {
    const r = calcAirportJob(
      { ...exampleAirport(), milesToPickup: 0, milesWithPassenger: 0, returnEmptyMiles: 0, totalMinutesOverride: 60 },
      ctx(),
    );
    expect(r.distance.total).toBe(0);
    expect(r.costs.energy).toBe(0);
    expect(r.metrics.profitPerMile).toBeNull();
    expect(r.metrics.operatingCostPerMile).toBeNull();
    expect(r.metrics.profitPerHour).toBe(95);
    expect(r.warnings.join(' ')).toMatch(/Enter some miles/);
  });
  it('zero time: profit per hour is null, not Infinity', () => {
    const r = calcUberJob(exampleUber({ totalMinutes: 0 }), ctx());
    expect(r.metrics.profitPerHour).toBeNull();
    expect(r.warnings.join(' ')).toMatch(/Enter the time/);
  });
  it('negative and NaN inputs are treated as 0 with a warning (never a negative cost or fare)', () => {
    const r = calcAirportJob(
      exampleAirport({ passengerFare: -50, airportFee: NaN, tolls: -3, parkingFee: Infinity }),
      ctx(),
    );
    expect(r.revenue.fare).toBe(0);
    expect(r.costs.airportFees).toBe(0);
    expect(r.costs.tolls).toBe(0);
    expect(r.costs.parking).toBe(0);
    expect(r.warnings.filter((w) => /negative|not a valid number/.test(w)).length).toBeGreaterThanOrEqual(4);
    for (const v of [r.operatingProfit, r.revenue.total, r.costs.total]) expect(Number.isFinite(v)).toBe(true);
  });
  it('decimal inputs are handled and money is rounded to whole pence', () => {
    const r = calcAirportJob(
      exampleAirport({ passengerFare: 87.65, airportFee: 6.5, milesWithPassenger: 33.3, returnEmptyMiles: 33.3, milesToPickup: 4.4 }),
      ctx(),
    );
    expect(r.distance.total).toBeCloseTo(71, 9);
    for (const v of [r.revenue.total, r.costs.total, r.operatingProfit, r.costs.energy]) {
      expect(Math.round(v * 100)).toBeCloseTo(v * 100, 6);
    }
  });
  it('an incomplete vehicle is flagged so profit is not silently overstated', () => {
    const r = calcAirportJob(exampleAirport(), ctx(petrol({ mpg: 0 })));
    expect(r.warnings.join(' ')).toMatch(/profit is overstated/);
  });
  it('summary matches the result', () => {
    const r = calcAirportJob(exampleAirport(), ctx());
    const s = summarise(r);
    expect(s.profit).toBe(r.operatingProfit);
    expect(s.perHour).toBe(r.metrics.profitPerHour);
    expect(s.miles).toBe(125);
  });
  it('uses a per-job charging mix when given', () => {
    const rapid = calcAirportJob(exampleAirport({ chargeMix: { [ID.rapid]: 100 } }), ctx());
    expect(rapid.costs.energy).toBeGreaterThan(calcAirportJob(exampleAirport(), ctx()).costs.energy);
  });
  it('NO_WEAR fixture really is zero', () => {
    expect(calcWear(NO_WEAR, 1000, 10).total).toBe(0);
  });
});
