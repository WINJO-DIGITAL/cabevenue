import { blankAirportInput, blankUberInput, blankVehicle, ID, makeCostLayers, makeDefaultTariffs, TESLA_ID } from '../data/defaults';
import type { AirportJobInput, EngineContext, UberInput, Vehicle } from '../engine/types';

/** Cost layers all off, so fuel/energy and fee maths can be checked in isolation. */
export const NO_WEAR = makeCostLayers({
  tyres: { enabled: false, amount: 0, basis: 'per_mile' },
  servicing: { enabled: false, amount: 0, basis: 'per_mile' },
  depreciation: { enabled: false, amount: 0, basis: 'per_mile' },
});

export const tariffs = makeDefaultTariffs();

/** Tesla Model Y RWD preset: 57 kWh, 3.7 mi/kWh, 10% losses, 70% off-peak (9p) / 30% peak (28p). */
export function tesla(over: Partial<Vehicle> = {}): Vehicle {
  return {
    ...blankVehicle(TESLA_ID, 'ev'),
    name: 'Tesla Model Y RWD',
    batteryKwh: 57,
    milesPerKwh: 3.7,
    chargingLossPct: 10,
    chargeMix: { [ID.offPeak]: 70, [ID.peak]: 30 },
    costLayers: NO_WEAR,
    ...over,
  };
}

export function petrol(over: Partial<Vehicle> = {}): Vehicle {
  return { ...blankVehicle('petrol', 'petrol'), mpg: 45, fuelPricePence: 145.9, costLayers: NO_WEAR, ...over };
}

export function ctx(vehicle: Vehicle = tesla(), avgMph = 40): EngineContext {
  return { vehicle, tariffs, assumptions: { avgMph } };
}

/** The brief's example: £95 fare, 5 + 60 + 60 = 125 miles, 2h20 total. */
export function exampleAirport(over: Partial<AirportJobInput> = {}): AirportJobInput {
  return {
    ...blankAirportInput(),
    passengerFare: 95,
    milesToPickup: 5,
    milesWithPassenger: 60,
    returnScenario: 'empty',
    returnEmptyMiles: 60,
    totalMinutesOverride: 140,
    ...over,
  };
}

/** Uber shift: £140 payout, 150 miles, 5 hours. */
export function exampleUber(over: Partial<UberInput> = {}): UberInput {
  return {
    ...blankUberInput('shift'),
    feeMode: 'payout',
    netPayout: 140,
    totalMilesOverride: 150,
    totalMinutes: 300,
    ...over,
  };
}
