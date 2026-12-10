import { calcAirportJob, calcUberJob, summarise } from './trip';
import { airportWithEmptyReturn, airportWithPaidReturn } from './whatif';
import { ceil2, round2, roundTo } from './round';
import type { AirportJobInput, EngineContext, Summary, TripResult, UberInput } from './types';

/** Every solver below calls the same calc functions as the calculator screens. */

const evalAirport = (input: AirportJobInput, ctx: EngineContext): TripResult => calcAirportJob(input, ctx);

/**
 * Profit is a straight line in the passenger fare (slope 1: a pound of fare is a pound of
 * profit when no commission applies), but we measure the slope with the engine rather than
 * assume it.
 */
function fareLine(input: AirportJobInput, ctx: EngineContext, key: 'passengerFare' | 'returnFare') {
  const at = (fare: number) => evalAirport({ ...input, [key]: fare }, ctx).operatingProfit;
  const p0 = at(0);
  const slope = (at(1000) - p0) / 1000;
  return { p0, slope };
}

/** Fare at which operating profit equals `targetProfit`. Null if fare cannot change profit. */
function solveFare(
  input: AirportJobInput,
  ctx: EngineContext,
  targetProfit: number,
  key: 'passengerFare' | 'returnFare' = 'passengerFare',
): number | null {
  const { p0, slope } = fareLine(input, ctx, key);
  if (!(slope > 0)) return null;
  return Math.max(0, ceil2((targetProfit - p0) / slope));
}

export interface DeadMileAnswer {
  /** Largest empty return distance that still meets the target; null when it cannot be met at all. */
  miles: number | null;
  /** True when even 0 empty miles misses the target. */
  notAchievable: boolean;
  /** True when the target is met at any realistic distance (search cap reached). */
  unlimited: boolean;
}

const DEAD_MILE_CAP = 1000;

/** Biggest empty-return distance for which profit per hour stays at or above `targetPerHour`. */
export function maxDeadMiles(input: AirportJobInput, ctx: EngineContext, targetPerHour: number): DeadMileAnswer {
  const base: AirportJobInput = {
    ...input,
    returnScenario: input.returnScenario === 'paid' ? 'partial' : input.returnScenario,
    totalMilesOverride: null,
    totalMinutesOverride: null,
  };
  const perHourAt = (x: number) => evalAirport({ ...base, returnEmptyMiles: x }, ctx).metrics.profitPerHour;
  const meets = (x: number) => {
    const v = perHourAt(x);
    return v !== null && v >= targetPerHour - 1e-9;
  };
  if (!meets(0)) return { miles: null, notAchievable: true, unlimited: false };
  if (meets(DEAD_MILE_CAP)) return { miles: DEAD_MILE_CAP, notAchievable: false, unlimited: true };
  let lo = 0;
  let hi = DEAD_MILE_CAP;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (meets(mid)) lo = mid;
    else hi = mid;
  }
  return { miles: Math.floor(lo * 10) / 10, notAchievable: false, unlimited: false };
}

export interface AirportBreakEven {
  hours: number;
  /** Operating profit if the passenger paid nothing (i.e. minus all costs). */
  costsToCover: number;
  /** Lowest passenger fare that gives zero operating profit. */
  minFareToCoverCosts: number | null;
  /** Lowest passenger fare that reaches `targetPerHour`. */
  minFareForTarget: number | null;
  /** Lowest passenger fare that matches the Uber job's profit per hour. */
  minFareToMatchUber: number | null;
  deadMiles: DeadMileAnswer;
}

export function airportBreakEven(
  input: AirportJobInput,
  ctx: EngineContext,
  targetPerHour: number,
  uberPerHour: number | null,
): AirportBreakEven {
  const now = evalAirport(input, ctx);
  const hours = now.time.hours;
  const { p0 } = fareLine(input, ctx, 'passengerFare');
  return {
    hours,
    costsToCover: round2(-p0),
    minFareToCoverCosts: solveFare(input, ctx, 0),
    minFareForTarget: hours > 0 ? solveFare(input, ctx, targetPerHour * hours) : null,
    minFareToMatchUber: hours > 0 && uberPerHour !== null ? solveFare(input, ctx, uberPerHour * hours) : null,
    deadMiles: maxDeadMiles(input, ctx, targetPerHour),
  };
}

export interface UberNeeded {
  hours: number;
  /** Operating profit per hour if Uber paid nothing: the running costs of the shift per hour. */
  runningCostPerHour: number;
  /** Net earnings per hour (after Uber's fee, incl. tips/promos, before running costs) needed to match. */
  netPerHour: number;
  /** Equivalent gross fares per hour when the Uber fee is a percentage (ignores tips/promos). */
  grossPerHour: number | null;
}

/** Uber hourly earnings needed to beat a fixed airport booking paying `airportPerHour`. */
export function uberHourlyNeeded(uber: UberInput, ctx: EngineContext, airportPerHour: number): UberNeeded | null {
  const hours = uber.totalMinutes / 60;
  if (!(hours > 0)) return null;
  const zero = calcUberJob({ ...uber, feeMode: 'payout', grossFare: 0, netPayout: 0, tips: 0, promotions: 0 }, ctx);
  const runningCostPerHour = roundTo(-zero.operatingProfit / hours, 2);
  const netPerHour = roundTo(airportPerHour + runningCostPerHour, 2);
  const pct = uber.feePercent;
  const grossPerHour =
    uber.feeMode === 'percent' && pct >= 0 && pct < 100 ? roundTo(netPerHour / (1 - pct / 100), 2) : null;
  return { hours, runningCostPerHour, netPerHour, grossPerHour };
}

export interface ReturnEffect {
  empty: Summary;
  paid: Summary;
  deltaProfit: number;
  deltaPerHour: number | null;
  /** Return fare needed (given the paid-return miles) for the whole job to reach the target £/hour. */
  returnFareForTarget: number | null;
}

/** What securing a paid return fare does to the job. */
export function returnFareEffect(
  input: AirportJobInput,
  ctx: EngineContext,
  returnFare: number,
  returnPaidMiles: number | undefined,
  targetPerHour: number,
): ReturnEffect {
  const emptyInput = airportWithEmptyReturn(input);
  const paidInput = airportWithPaidReturn(input, returnFare, returnPaidMiles);
  const empty = summarise(evalAirport(emptyInput, ctx));
  const paid = summarise(evalAirport(paidInput, ctx));
  const hours = paid.hours;
  return {
    empty,
    paid,
    deltaProfit: round2(paid.profit - empty.profit),
    deltaPerHour: empty.perHour !== null && paid.perHour !== null ? roundTo(paid.perHour - empty.perHour, 2) : null,
    returnFareForTarget:
      hours > 0 ? solveFare(paidInput, ctx, targetPerHour * hours, 'returnFare') : null,
  };
}
