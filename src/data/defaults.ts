import type {
  AirportJobInput,
  CostLayers,
  Tariff,
  UberInput,
  Vehicle,
} from '../engine/types';

/**
 * ALL numbers in this file are editable STARTING ESTIMATES, not verified data.
 * The Tesla Model Y figures (57 kWh, 3.7 mi/kWh) are the brief's starting presets.
 * Everything else (rates, MPG, running costs, example cars) is a placeholder to be
 * replaced with the driver's own figures.
 */

export const ID = {
  offPeak: 'tariff-home-offpeak',
  peak: 'tariff-home-peak',
  publicAc: 'tariff-public-ac',
  rapid: 'tariff-rapid',
  supercharger: 'tariff-supercharger',
  custom: 'tariff-custom',
} as const;

export function makeDefaultTariffs(): Tariff[] {
  return [
    { id: ID.offPeak, name: 'Home off-peak', ratePence: 9, sessionFee: 0, avgSessionKwh: 30, chargerKw: null },
    { id: ID.peak, name: 'Home peak', ratePence: 28, sessionFee: 0, avgSessionKwh: 30, chargerKw: null },
    { id: ID.publicAc, name: 'Public AC', ratePence: 55, sessionFee: 0, avgSessionKwh: 20, chargerKw: null },
    { id: ID.rapid, name: 'Rapid charging', ratePence: 79, sessionFee: 0, avgSessionKwh: 35, chargerKw: null },
    { id: ID.supercharger, name: 'Tesla Supercharger', ratePence: 55, sessionFee: 0, avgSessionKwh: 35, chargerKw: null },
    { id: ID.custom, name: 'Custom tariff', ratePence: 30, sessionFee: 0, avgSessionKwh: 30, chargerKw: null },
  ];
}

export function makeCostLayers(over: Partial<CostLayers> = {}): CostLayers {
  return {
    tyres: { enabled: true, amount: 2.5, basis: 'per_mile' },
    servicing: { enabled: true, amount: 2, basis: 'per_mile' },
    depreciation: { enabled: true, amount: 6, basis: 'per_mile' },
    insurance: { enabled: false, amount: 0, basis: 'per_hour' },
    finance: { enabled: false, amount: 0, basis: 'per_hour' },
    ...over,
  };
}

export function blankVehicle(id: string, type: Vehicle['type'] = 'petrol'): Vehicle {
  const electric = type === 'ev' || type === 'phev';
  const combustion = type !== 'ev';
  return {
    id,
    name: 'New vehicle',
    year: null,
    type,
    notes: '',
    batteryKwh: electric ? (type === 'ev' ? 60 : 13) : 0,
    milesPerKwh: electric ? (type === 'ev' ? 3.5 : 3) : 0,
    milesPerKwhOverride: null,
    seasonalAdjustmentPct: 0,
    batteryDegradationPct: 0,
    chargingLossPct: electric ? 10 : 0,
    chargeMix: electric ? { [ID.offPeak]: 100 } : {},
    mpg: combustion ? 45 : 0,
    fuelPricePence: combustion ? 140 : 0,
    electricSharePct: type === 'phev' ? 50 : 0,
    costLayers: makeCostLayers(),
  };
}

export const TESLA_ID = 'vehicle-tesla-model-y-rwd-2023';

export function makeDefaultVehicles(): Vehicle[] {
  const tesla: Vehicle = {
    ...blankVehicle(TESLA_ID, 'ev'),
    name: 'Tesla Model Y Rear-Wheel Drive',
    year: 2023,
    notes: 'Starting preset: ~57 kWh usable, ~3.7 mi/kWh. Replace with your own real-world figures.',
    batteryKwh: 57,
    milesPerKwh: 3.7,
    chargingLossPct: 10,
    chargeMix: { [ID.offPeak]: 70, [ID.peak]: 30 },
  };
  return [
    tesla,
    {
      ...blankVehicle('vehicle-example-ev', 'ev'),
      name: 'Example EV (compact)',
      notes: 'Example only – edit to match a real car.',
      batteryKwh: 54,
      milesPerKwh: 4,
      chargeMix: { [ID.offPeak]: 60, [ID.rapid]: 40 },
    },
    {
      ...blankVehicle('vehicle-example-petrol', 'petrol'),
      name: 'Example petrol saloon',
      notes: 'Example only – edit to match a real car.',
      mpg: 44,
      fuelPricePence: 140,
    },
    {
      ...blankVehicle('vehicle-example-diesel', 'diesel'),
      name: 'Example diesel estate',
      notes: 'Example only – edit to match a real car.',
      mpg: 52,
      fuelPricePence: 148,
    },
    {
      ...blankVehicle('vehicle-example-hybrid', 'hybrid'),
      name: 'Example hybrid',
      notes: 'Self-charging hybrid: costed as a petrol car with its own MPG.',
      mpg: 62,
      fuelPricePence: 140,
    },
    {
      ...blankVehicle('vehicle-example-phev', 'phev'),
      name: 'Example plug-in hybrid',
      notes: 'Example only – set the share of miles you really drive on electric.',
      batteryKwh: 13,
      milesPerKwh: 3,
      chargingLossPct: 12,
      electricSharePct: 50,
      mpg: 42,
      fuelPricePence: 140,
      chargeMix: { [ID.offPeak]: 100 },
    },
  ];
}

// ---------------------------------------------------------------------------
// Airport presets
// ---------------------------------------------------------------------------

export interface AirportPreset {
  id: string;
  name: string;
  /** Drop-off / set-down fee payable by the driver, £. */
  dropOffFee: number;
  /** Parking, pick-up zone or waiting charge, £. */
  parkingFee: number;
  /** ISO date (YYYY-MM-DD) the fees were last checked against the airport's own tariff. Null = never. */
  feeLastVerified: string | null;
  /** Where to check the fee (free text / URL). */
  feeSource: string;
  /** One-way miles from the driver's home base. Null = not set yet (preset estimates are never invented). */
  homeBaseMiles: number | null;
  /** Typical minutes with the passenger from the home base. Null = estimate from miles. */
  typicalJourneyMinutes: number | null;
  /** Typical empty miles on the way back. Null = same as homeBaseMiles. */
  typicalDeadMiles: number | null;
  notes: string;
}

const noFee = { dropOffFee: 0, parkingFee: 0, feeLastVerified: null } as const;
const blankTrip = { homeBaseMiles: null, typicalJourneyMinutes: null, typicalDeadMiles: null } as const;

export function makeDefaultAirports(): AirportPreset[] {
  return [
    {
      id: 'airport-man',
      name: 'Manchester Airport',
      ...noFee,
      ...blankTrip,
      feeSource: 'https://www.manchesterairport.co.uk/parking/pick-up-and-drop-off-info/private-hire-operators/',
      notes: 'Private hire / taxi tariffs differ from the public drop-off rate – check the one that applies to you.',
    },
    {
      id: 'airport-lpl',
      name: 'Liverpool John Lennon Airport',
      ...noFee,
      ...blankTrip,
      feeSource: 'https://www.liverpoolairport.com/parking/drop-off-2',
      notes: 'Fees change – confirm the current drop-off charge before relying on it.',
    },
    {
      id: 'airport-lba',
      name: 'Leeds Bradford Airport',
      ...noFee,
      ...blankTrip,
      feeSource: 'https://www.leedsbradfordairport.co.uk',
      notes: 'Reports of the drop-off charge conflict – check the airport\'s own tariff.',
    },
    {
      id: 'airport-bhx',
      name: 'Birmingham Airport',
      ...noFee,
      ...blankTrip,
      feeSource: 'https://www.birminghamairport.co.uk',
      notes: 'Reports of the drop-off charge conflict – check the airport\'s own tariff.',
    },
  ];
}

// ---------------------------------------------------------------------------
// Default (blank) job inputs
// ---------------------------------------------------------------------------

export function blankAirportInput(): AirportJobInput {
  return {
    airportId: 'airport-man',
    pickup: '',
    destination: '',
    passengerFare: 0,
    extraCharges: 0,
    airportFee: 0,
    feeHandling: 'absorbed',
    parkingFee: 0,
    tolls: 0,
    otherExpenses: 0,
    waitingMinutes: 0,
    journeyMinutes: null,
    milesToPickup: 0,
    milesWithPassenger: 0,
    returnScenario: 'empty',
    returnEmptyMiles: 0,
    returnPaidMiles: 0,
    returnFare: 0,
    returnJourneyMinutes: null,
    totalMilesOverride: null,
    totalMinutesOverride: null,
    chargeMix: null,
  };
}

export function blankUberInput(kind: UberInput['kind'] = 'shift'): UberInput {
  return {
    kind,
    grossFare: 0,
    surgeMultiplier: 1,
    feeMode: 'payout',
    feePercent: 25,
    feeAmount: 0,
    netPayout: 0,
    tips: 0,
    promotions: 0,
    milesToPickup: 0,
    milesWithPassenger: 0,
    deadMiles: 0,
    totalMilesOverride: null,
    totalMinutes: 0,
    waitingMinutes: 0,
    chargeMix: null,
  };
}

/**
 * The brief's worked example, loadable on demand and clearly labelled as an example
 * (NOT real earnings): airport £95, 125 total miles, 2h20; Uber shift £140 payout, 150 miles, 5h.
 */
export function exampleAirportInput(): AirportJobInput {
  return {
    ...blankAirportInput(),
    airportId: 'airport-man',
    pickup: 'Blackpool',
    destination: 'Manchester Airport',
    passengerFare: 95,
    milesToPickup: 5,
    milesWithPassenger: 60,
    returnScenario: 'empty',
    returnEmptyMiles: 60,
    totalMinutesOverride: 140,
  };
}

export function exampleUberInput(): UberInput {
  return {
    ...blankUberInput('shift'),
    feeMode: 'payout',
    netPayout: 140,
    totalMilesOverride: 150,
    totalMinutes: 300,
  };
}
