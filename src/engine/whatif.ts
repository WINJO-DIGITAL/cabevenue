import { blendSummaries, calcAirportJob, calcUberJob, summarise } from './trip';
import type { AirportJobInput, ChargeMix, EngineContext, Summary, UberInput } from './types';

/** Every field is optional: null / 0 means "no change to the base case". */
export interface WhatIf {
  /** Replace the passenger fare of the airport job. */
  airportFare: number | null;
  /** 0-100. Chance of getting a paid return booking from the airport. */
  returnProbabilityPct: number;
  /** Fare of that paid return booking. Null = use the return fare already entered. */
  returnFare: number | null;
  /** Miles of the paid return booking. Null = same as the outbound passenger miles. */
  returnPaidMiles: number | null;
  /** Replace the empty return miles. */
  deadMiles: number | null;
  /** Replace the charging mix (applies to both jobs, same vehicle). */
  chargeMix: ChargeMix | null;
  /**
   * Uber NET earnings per hour (after Uber's fee, including tips/promotions, before your
   * running costs). Replaces the payout entered for the Uber job.
   */
  uberNetPerHour: number | null;
}

export const NO_WHAT_IF: WhatIf = {
  airportFare: null,
  returnProbabilityPct: 0,
  returnFare: null,
  returnPaidMiles: null,
  deadMiles: null,
  chargeMix: null,
  uberNetPerHour: null,
};

export function isWhatIfActive(w: WhatIf): boolean {
  return (
    w.airportFare !== null ||
    w.returnProbabilityPct > 0 ||
    w.deadMiles !== null ||
    w.chargeMix !== null ||
    w.uberNetPerHour !== null
  );
}

export interface WhatIfOutcome {
  airport: Summary;
  uber: Summary;
  notes: string[];
}

/** Empty return miles to use for a blend/dead-mile scenario. */
function baseEmptyReturnMiles(input: AirportJobInput): number {
  return input.returnEmptyMiles > 0 ? input.returnEmptyMiles : input.milesWithPassenger;
}

export function airportWithEmptyReturn(input: AirportJobInput, emptyMiles?: number): AirportJobInput {
  return {
    ...input,
    returnScenario: 'empty',
    returnEmptyMiles: emptyMiles ?? baseEmptyReturnMiles(input),
    returnFare: 0,
    returnPaidMiles: 0,
    returnJourneyMinutes: null,
    totalMilesOverride: null,
    totalMinutesOverride: null,
  };
}

export function airportWithPaidReturn(input: AirportJobInput, returnFare: number, paidMiles?: number): AirportJobInput {
  return {
    ...input,
    returnScenario: 'paid',
    returnFare,
    returnPaidMiles: paidMiles ?? (input.returnPaidMiles > 0 ? input.returnPaidMiles : input.milesWithPassenger),
    returnEmptyMiles: 0,
    totalMilesOverride: null,
    totalMinutesOverride: null,
  };
}

/** Apply a what-if to the two base inputs and compute both outcomes with the normal engine. */
export function applyWhatIf(
  airportBase: AirportJobInput,
  uberBase: UberInput,
  w: WhatIf,
  ctx: EngineContext,
): WhatIfOutcome {
  const notes: string[] = [];
  let airport: AirportJobInput = { ...airportBase };
  let uber: UberInput = { ...uberBase };

  if (w.airportFare !== null) airport.passengerFare = w.airportFare;
  if (w.chargeMix !== null) {
    airport.chargeMix = w.chargeMix;
    uber.chargeMix = w.chargeMix;
  }

  const hasOverrides = airport.totalMilesOverride !== null || airport.totalMinutesOverride !== null;
  const changesLegs = w.deadMiles !== null || w.returnProbabilityPct > 0;
  if (changesLegs && hasOverrides) {
    notes.push('What-if works from the individual legs, so your typed total miles/time for the airport job is ignored.');
  }

  let airportSummary: Summary;
  if (w.returnProbabilityPct > 0) {
    const p = Math.min(w.returnProbabilityPct, 100) / 100;
    const fare = w.returnFare ?? airport.returnFare;
    const emptyMiles = w.deadMiles ?? baseEmptyReturnMiles(airport);
    const withReturn = summarise(calcAirportJob(airportWithPaidReturn(airport, fare, w.returnPaidMiles ?? undefined), ctx));
    const without = summarise(calcAirportJob(airportWithEmptyReturn(airport, emptyMiles), ctx));
    airportSummary = blendSummaries(without, withReturn, p);
    notes.push(
      `Airport job is the average of two outcomes: ${Math.round(p * 100)}% chance of a paid return, ${Math.round((1 - p) * 100)}% empty return.`,
    );
  } else {
    if (w.deadMiles !== null) {
      airport = {
        ...airport,
        returnEmptyMiles: w.deadMiles,
        returnScenario: airport.returnScenario === 'paid' ? 'partial' : airport.returnScenario,
        totalMilesOverride: null,
        totalMinutesOverride: null,
      };
    }
    airportSummary = summarise(calcAirportJob(airport, ctx));
  }

  if (w.uberNetPerHour !== null) {
    if (uber.totalMinutes > 0) {
      uber = {
        ...uber,
        feeMode: 'payout',
        grossFare: 0,
        netPayout: (w.uberNetPerHour * uber.totalMinutes) / 60,
        tips: 0,
        promotions: 0,
      };
    } else {
      notes.push('Enter the Uber time first – hourly earnings need a duration to apply to.');
    }
  }

  return { airport: airportSummary, uber: summarise(calcUberJob(uber, ctx)), notes };
}
