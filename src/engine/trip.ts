import { calcEnergy } from './energy';
import { calcWear } from './wear';
import {
  cleanNonNegative,
  cleanNullable,
  clampWithIssue,
  round2,
  roundTo,
  safeDiv,
} from './round';
import type {
  AirportJobInput,
  CostLines,
  DistanceBreakdown,
  EngineContext,
  JobKind,
  Metrics,
  RevenueLines,
  Summary,
  TimeBreakdown,
  TripResult,
  UberInput,
} from './types';

const sum = (...xs: number[]) => round2(xs.reduce((a, b) => a + b, 0));

function estimateMinutes(miles: number, avgMph: number): number {
  return avgMph > 0 ? (miles / avgMph) * 60 : 0;
}

interface AssembleParams {
  kind: JobKind;
  ctx: EngineContext;
  revenue: Omit<RevenueLines, 'total'>;
  platformFees: number;
  airportFees: number;
  parking: number;
  tolls: number;
  otherExpenses: number;
  distance: DistanceBreakdown;
  time: TimeBreakdown;
  chargeMix: AirportJobInput['chargeMix'];
  warnings: string[];
  workings: string[];
}

/** Single place where revenue, costs, profit and ratios are put together. */
function assemble(p: AssembleParams): TripResult {
  const { ctx, distance, time } = p;
  const energy = calcEnergy(ctx.vehicle, ctx.tariffs, p.chargeMix, distance.total);
  const wear = calcWear(ctx.vehicle.costLayers, distance.total, time.hours);

  const revenueTotal = sum(p.revenue.fare, p.revenue.extras, p.revenue.tips, p.revenue.bonuses, p.revenue.passedOnFees);
  const revenue: RevenueLines = { ...p.revenue, total: revenueTotal };

  const costTotal = sum(p.platformFees, energy.cost, p.airportFees, p.parking, p.tolls, p.otherExpenses, wear.total);
  const costs: CostLines = {
    platformFees: p.platformFees,
    energy: energy.cost,
    airportFees: p.airportFees,
    parking: p.parking,
    tolls: p.tolls,
    otherExpenses: p.otherExpenses,
    wear: wear.total,
    total: costTotal,
  };

  const operatingProfit = round2(revenueTotal - costTotal);
  const miles = distance.total;
  const metrics: Metrics = {
    profitPerHour: nullable(safeDiv(operatingProfit, time.hours), 2),
    profitPerMile: nullable(safeDiv(operatingProfit, miles), 4),
    revenuePerMile: nullable(safeDiv(revenueTotal, miles), 4),
    operatingCostPerMile: nullable(safeDiv(costTotal, miles), 4),
    runningCostPerMile: nullable(safeDiv(energy.cost + wear.total, miles), 4),
    marginPct: nullable(safeDiv(operatingProfit * 100, revenueTotal), 1),
  };

  const warnings = [...p.warnings, ...energy.warnings, ...wear.warnings];
  if (energy.incomplete) warnings.push('Energy/fuel cost is incomplete, so profit is overstated.');
  if (miles <= 0) warnings.push('Enter some miles to see per-mile figures and running costs.');
  if (time.hours <= 0) warnings.push('Enter the time taken to see profit per hour.');

  const workings = [
    ...p.workings,
    ...energy.workings,
    ...wear.workings,
    `Revenue £${revenueTotal.toFixed(2)} − costs £${costTotal.toFixed(2)} = operating profit £${operatingProfit.toFixed(2)}`,
  ];

  return { kind: p.kind, revenue, costs, energy, wear, operatingProfit, distance, time, metrics, warnings: dedupe(warnings), workings };
}

const nullable = (v: number | null, dp: number) => (v === null ? null : roundTo(v, dp));
const dedupe = (xs: string[]) => [...new Set(xs)];

// ---------------------------------------------------------------------------
// Airport
// ---------------------------------------------------------------------------

export function calcAirportJob(rawInput: AirportJobInput, ctx: EngineContext): TripResult {
  const issues: string[] = [];
  const n = (v: number, label: string) => cleanNonNegative(v, label, issues);
  const avgMph = ctx.assumptions.avgMph;

  const fare = n(rawInput.passengerFare, 'Passenger fare');
  const extras = n(rawInput.extraCharges, 'Extra charges');
  const airportFee = n(rawInput.airportFee, 'Airport fee');
  const parking = n(rawInput.parkingFee, 'Parking fee');
  const tolls = n(rawInput.tolls, 'Tolls');
  const other = n(rawInput.otherExpenses, 'Other expenses');
  const waiting = n(rawInput.waitingMinutes, 'Waiting time');
  const toPickup = n(rawInput.milesToPickup, 'Miles to pickup');
  const withPassenger = n(rawInput.milesWithPassenger, 'Miles with passenger');
  const journeyMinutesIn = cleanNullable(rawInput.journeyMinutes, 'Journey duration', issues);

  const scenario = rawInput.returnScenario;
  const usesFare = scenario !== 'empty';
  const usesEmpty = scenario !== 'paid';
  const returnFare = usesFare ? n(rawInput.returnFare, 'Return fare') : 0;
  const returnPaid = usesFare ? n(rawInput.returnPaidMiles, 'Paid return miles') : 0;
  const returnEmpty = usesEmpty ? n(rawInput.returnEmptyMiles, 'Empty return miles') : 0;
  const returnJourneyIn = usesFare ? cleanNullable(rawInput.returnJourneyMinutes, 'Return journey duration', issues) : null;

  const milesOverride = cleanNullable(rawInput.totalMilesOverride, 'Total miles', issues);
  const minutesOverride = cleanNullable(rawInput.totalMinutesOverride, 'Total time', issues);

  // ---- distance ----
  const legTotal = toPickup + withPassenger + returnPaid + returnEmpty;
  const paidLegMiles = withPassenger + returnPaid;
  let distance: DistanceBreakdown;
  if (milesOverride !== null && milesOverride > 0) {
    const paid = Math.min(milesOverride, paidLegMiles);
    distance = {
      total: milesOverride,
      paid,
      empty: milesOverride - paid,
      toPickup,
      withPassenger,
      returnPaid,
      returnEmpty,
      emptySharePct: 0,
      overridden: true,
    };
  } else {
    distance = {
      total: legTotal,
      paid: paidLegMiles,
      empty: toPickup + returnEmpty,
      toPickup,
      withPassenger,
      returnPaid,
      returnEmpty,
      emptySharePct: 0,
      overridden: false,
    };
  }
  distance.emptySharePct = distance.total > 0 ? roundTo((distance.empty / distance.total) * 100, 1) : null;

  // ---- time ----
  let estimated = false;
  const est = (miles: number) => {
    if (miles > 0) estimated = true;
    return estimateMinutes(miles, avgMph);
  };
  const pickupMin = est(toPickup);
  const journeyMin = journeyMinutesIn ?? est(withPassenger);
  const returnPaidMin = returnPaid > 0 ? (returnJourneyIn ?? est(returnPaid)) : 0;
  const returnEmptyMin = est(returnEmpty);
  const legMinutes = pickupMin + journeyMin + waiting + returnPaidMin + returnEmptyMin;
  const totalMinutes = minutesOverride !== null && minutesOverride > 0 ? minutesOverride : legMinutes;
  const time: TimeBreakdown = {
    totalMinutes,
    hours: totalMinutes / 60,
    waitingMinutes: waiting,
    estimated: minutesOverride !== null && minutesOverride > 0 ? false : estimated,
    overridden: minutesOverride !== null && minutesOverride > 0,
  };

  // ---- airport fee: pass-through or absorbed ----
  const passedOn = rawInput.feeHandling === 'added_to_fare' ? airportFee : 0;

  const warnings = [...issues];
  if (milesOverride !== null && milesOverride > 0 && milesOverride < paidLegMiles) {
    warnings.push('Total miles is less than the miles with a passenger – check the figures.');
  }

  const workings = [
    `Miles: ${toPickup.toFixed(1)} to pickup + ${withPassenger.toFixed(1)} with passenger + ${returnPaid.toFixed(1)} paid return + ${returnEmpty.toFixed(1)} empty return = ${legTotal.toFixed(1)}` +
      (distance.overridden ? ` (replaced by your total of ${distance.total.toFixed(1)})` : ''),
    `Time: ${time.totalMinutes.toFixed(0)} min = ${time.hours.toFixed(2)} h` +
      (time.estimated ? ` (some legs estimated at ${avgMph} mph)` : '') +
      (time.overridden ? ' (your total)' : ''),
    airportFee > 0
      ? rawInput.feeHandling === 'added_to_fare'
        ? `Airport fee £${airportFee.toFixed(2)} is added to the customer's price and is also a cost to you (net £0).`
        : `Airport fee £${airportFee.toFixed(2)} is absorbed by you (reduces profit).`
      : 'No airport fee entered.',
  ];

  return assemble({
    kind: 'airport',
    ctx,
    revenue: {
      fare: round2(fare + returnFare),
      extras: round2(extras),
      tips: 0,
      bonuses: 0,
      passedOnFees: round2(passedOn),
    },
    platformFees: 0,
    airportFees: round2(airportFee),
    parking: round2(parking),
    tolls: round2(tolls),
    otherExpenses: round2(other),
    distance,
    time,
    chargeMix: rawInput.chargeMix,
    warnings,
    workings,
  });
}

// ---------------------------------------------------------------------------
// Uber (single trip or whole shift)
// ---------------------------------------------------------------------------

export function calcUberJob(rawInput: UberInput, ctx: EngineContext): TripResult {
  const issues: string[] = [];
  const n = (v: number, label: string) => cleanNonNegative(v, label, issues);

  const gross = n(rawInput.grossFare, 'Gross fare');
  const tips = n(rawInput.tips, 'Tips');
  const promos = n(rawInput.promotions, 'Promotions & bonuses');
  const toPickup = n(rawInput.milesToPickup, 'Miles to pickup');
  const withPassenger = n(rawInput.milesWithPassenger, 'Passenger miles');
  const dead = n(rawInput.deadMiles, 'Dead miles');
  const milesOverride = cleanNullable(rawInput.totalMilesOverride, 'Total miles', issues);
  const totalMinutes = n(rawInput.totalMinutes, 'Total time');
  const waiting = n(rawInput.waitingMinutes, 'Waiting time');
  let surge = Number.isFinite(rawInput.surgeMultiplier) && rawInput.surgeMultiplier > 0 ? rawInput.surgeMultiplier : 1;
  surge = clampWithIssue(surge, 0.1, 10, 'Surge multiplier', issues);

  const warnings = [...issues];
  const workings: string[] = [];

  let fareGross: number; // gross fare before the Uber fee
  let fee: number; //       Uber's fee
  if (rawInput.feeMode === 'payout') {
    // The payout already has Uber's cut taken off. Never apply a % or surge on top of it.
    const payout = n(rawInput.netPayout, 'Net payout');
    if (surge !== 1) warnings.push('Surge multiplier is ignored when you enter the payout you actually received.');
    if (gross > 0 && payout > gross) {
      warnings.push('Payout is higher than the gross fare entered – the gross fare was ignored.');
    }
    fareGross = gross > 0 ? Math.max(gross, payout) : payout;
    fee = round2(fareGross - payout);
    workings.push(
      gross > 0
        ? `Uber fee = gross £${fareGross.toFixed(2)} − payout £${payout.toFixed(2)} = £${fee.toFixed(2)} (derived; no commission applied on top)`
        : `Payout £${payout.toFixed(2)} used as revenue (no gross fare entered, so no separate fee shown)`,
    );
  } else {
    fareGross = round2(gross * surge);
    if (surge !== 1) workings.push(`Fare: £${gross.toFixed(2)} × ${surge} surge = £${fareGross.toFixed(2)}`);
    if (rawInput.feeMode === 'percent') {
      const pct = clampWithIssue(n(rawInput.feePercent, 'Uber fee %'), 0, 100, 'Uber fee %', warnings);
      fee = round2((fareGross * pct) / 100);
      workings.push(`Uber fee: ${pct}% of £${fareGross.toFixed(2)} = £${fee.toFixed(2)} (tips and promotions are not charged a fee)`);
    } else {
      const amount = n(rawInput.feeAmount, 'Uber fee');
      fee = round2(Math.min(amount, fareGross));
      if (amount > fareGross) warnings.push('Uber fee is larger than the fare – capped at the fare.');
      workings.push(`Uber fee: £${fee.toFixed(2)} (entered amount)`);
    }
  }

  // ---- distance ----
  const legTotal = toPickup + withPassenger + dead;
  const overridden = milesOverride !== null && milesOverride > 0;
  const totalMiles = overridden ? milesOverride : legTotal;
  const paid = overridden ? Math.min(totalMiles, withPassenger) : withPassenger;
  const distance: DistanceBreakdown = {
    total: totalMiles,
    paid,
    empty: totalMiles - paid,
    toPickup,
    withPassenger,
    returnPaid: 0,
    returnEmpty: dead,
    emptySharePct: totalMiles > 0 ? roundTo(((totalMiles - paid) / totalMiles) * 100, 1) : null,
    overridden,
  };
  workings.push(
    overridden
      ? `Miles: ${totalMiles.toFixed(1)} total driven (all online miles, including empty ones)`
      : `Miles: ${toPickup.toFixed(1)} to pickup + ${withPassenger.toFixed(1)} with passenger + ${dead.toFixed(1)} dead = ${legTotal.toFixed(1)}`,
  );

  if (waiting > totalMinutes && totalMinutes > 0) {
    warnings.push('Waiting time is longer than the total time – waiting time is part of the total.');
  }
  const time: TimeBreakdown = {
    totalMinutes,
    hours: totalMinutes / 60,
    waitingMinutes: Math.min(waiting, totalMinutes),
    estimated: false,
    overridden: false,
  };
  workings.push(`Time: ${totalMinutes.toFixed(0)} min = ${time.hours.toFixed(2)} h (waiting is included, not added)`);

  return assemble({
    kind: rawInput.kind === 'shift' ? 'uber_shift' : 'uber_trip',
    ctx,
    revenue: { fare: fareGross, extras: 0, tips: round2(tips), bonuses: round2(promos), passedOnFees: 0 },
    platformFees: fee,
    airportFees: 0,
    parking: 0,
    tolls: 0,
    otherExpenses: 0,
    distance,
    time,
    chargeMix: rawInput.chargeMix,
    warnings,
    workings,
  });
}

// ---------------------------------------------------------------------------
// Summary (flat numbers for comparing / blending / saving)
// ---------------------------------------------------------------------------

export function deriveSummary(base: Pick<
  Summary,
  'revenue' | 'platformFees' | 'energyCost' | 'airportFees' | 'parking' | 'tolls' | 'otherExpenses' | 'wearCost' | 'miles' | 'emptyMiles' | 'minutes'
>): Summary {
  const totalCosts = sum(
    base.platformFees,
    base.energyCost,
    base.airportFees,
    base.parking,
    base.tolls,
    base.otherExpenses,
    base.wearCost,
  );
  const profit = round2(base.revenue - totalCosts);
  const hours = base.minutes / 60;
  return {
    ...base,
    totalCosts,
    profit,
    hours,
    perHour: nullable(safeDiv(profit, hours), 2),
    perMile: nullable(safeDiv(profit, base.miles), 4),
    revenuePerMile: nullable(safeDiv(base.revenue, base.miles), 4),
    costPerMile: nullable(safeDiv(totalCosts, base.miles), 4),
  };
}

export function summarise(r: TripResult): Summary {
  return deriveSummary({
    revenue: r.revenue.total,
    platformFees: r.costs.platformFees,
    energyCost: r.costs.energy,
    airportFees: r.costs.airportFees,
    parking: r.costs.parking,
    tolls: r.costs.tolls,
    otherExpenses: r.costs.otherExpenses,
    wearCost: r.costs.wear,
    miles: r.distance.total,
    emptyMiles: r.distance.empty,
    minutes: r.time.totalMinutes,
  });
}

/** Linear blend: weight p on `b`, (1-p) on `a`. Ratios are recomputed from the blended totals. */
export function blendSummaries(a: Summary, b: Summary, p: number): Summary {
  const w = Math.min(Math.max(p, 0), 1);
  const mix = (x: number, y: number) => x * (1 - w) + y * w;
  return deriveSummary({
    revenue: round2(mix(a.revenue, b.revenue)),
    platformFees: round2(mix(a.platformFees, b.platformFees)),
    energyCost: round2(mix(a.energyCost, b.energyCost)),
    airportFees: round2(mix(a.airportFees, b.airportFees)),
    parking: round2(mix(a.parking, b.parking)),
    tolls: round2(mix(a.tolls, b.tolls)),
    otherExpenses: round2(mix(a.otherExpenses, b.otherExpenses)),
    wearCost: round2(mix(a.wearCost, b.wearCost)),
    miles: mix(a.miles, b.miles),
    emptyMiles: mix(a.emptyMiles, b.emptyMiles),
    minutes: mix(a.minutes, b.minutes),
  });
}
