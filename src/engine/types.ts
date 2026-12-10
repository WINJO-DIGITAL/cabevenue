/**
 * Shared types for the calculation engine.
 *
 * Units used everywhere in the engine:
 *  - money in pounds (GBP). Human-entered *rates* are stored in PENCE where UK drivers
 *    think in pence (fuel p/litre, electricity p/kWh, running-cost p/mile) and are
 *    converted explicitly (÷100) inside the engine.
 *  - distance in UK miles, fuel economy in UK imperial MPG, volume in litres,
 *    energy in kWh, charger power in kW, time in minutes.
 */

export type FuelType = 'ev' | 'petrol' | 'diesel' | 'hybrid' | 'phev';

export type CostLayerKey = 'tyres' | 'servicing' | 'depreciation' | 'insurance' | 'finance';

/** per_mile: `amount` is pence per mile. per_hour: `amount` is pounds per hour worked. */
export type CostBasis = 'per_mile' | 'per_hour';

export interface CostLayer {
  enabled: boolean;
  amount: number;
  basis: CostBasis;
}

export type CostLayers = Record<CostLayerKey, CostLayer>;

/** tariff id -> percentage (0-100) of the job's energy charged at that tariff. */
export type ChargeMix = Record<string, number>;

export interface Tariff {
  id: string;
  name: string;
  /** Energy price in pence per kWh. */
  ratePence: number;
  /** Fixed fee per charging session, in pounds (0 if none). */
  sessionFee: number;
  /** Typical energy per session (kWh), used only to spread the session fee over kWh. */
  avgSessionKwh: number;
  /** Charger power in kW. Null = unknown (charging time is then not estimated). */
  chargerKw: number | null;
}

export interface Vehicle {
  id: string;
  name: string;
  year: number | null;
  type: FuelType;
  notes: string;

  // --- Electric (ev, phev) ---
  /** Usable battery capacity, kWh. */
  batteryKwh: number;
  /** Baseline efficiency, miles per kWh. */
  milesPerKwh: number;
  /** If set (> 0) this real-world figure REPLACES baseline × seasonal adjustment. */
  milesPerKwhOverride: number | null;
  /** Signed % applied to baseline efficiency (e.g. -15 for cold winter driving). */
  seasonalAdjustmentPct: number;
  /** % of usable battery capacity lost to age (affects battery % used, not mi/kWh). */
  batteryDegradationPct: number;
  /** % extra energy drawn from the charger versus energy that reaches the battery. */
  chargingLossPct: number;
  /** Share of energy charged at each tariff. Percentages. */
  chargeMix: ChargeMix;

  // --- Combustion (petrol, diesel, hybrid, phev) ---
  /** UK imperial miles per gallon. */
  mpg: number;
  /** Fuel price in pence per litre. */
  fuelPricePence: number;

  // --- Plug-in hybrid ---
  /** % of miles driven on electric power. */
  electricSharePct: number;

  costLayers: CostLayers;
}

export interface Assumptions {
  /** Average speed (mph) used to estimate the time of legs the user has not timed. */
  avgMph: number;
}

export interface EngineContext {
  vehicle: Vehicle;
  tariffs: Tariff[];
  assumptions: Assumptions;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export interface TariffShare {
  tariffId: string;
  name: string;
  /** Normalised share, 0..1. */
  share: number;
  ratePence: number;
  /** kWh billed at this tariff (includes charging losses). */
  billedKwh: number;
  energyCost: number;
  sessionFeeCost: number;
  chargingMinutes: number | null;
}

export interface EnergyResult {
  kind: 'ev' | 'combustion' | 'phev';
  miles: number;
  /** Total energy/fuel cost in pounds, rounded to pence. */
  cost: number;
  costPerMile: number | null;
  electricCost: number;
  fuelCost: number;

  electricMiles: number;
  /** kWh that must reach the battery to drive the electric miles. */
  kwhConsumed: number;
  /** kWh drawn from chargers (consumed × (1 + losses)). */
  kwhBilled: number;
  effectiveMilesPerKwh: number | null;
  usableBatteryKwh: number;
  batteryPctUsed: number | null;
  /** Weighted energy price (pence/kWh), excluding session fees. */
  weightedRatePence: number | null;
  /** All-in pence per billed kWh, including session fees. */
  allInPencePerKwh: number | null;
  /** Null unless every tariff in the mix has a charger power (kW). */
  chargingMinutes: number | null;
  tariffShares: TariffShare[];

  fuelMiles: number;
  litres: number;
  mpg: number;
  fuelPricePence: number;

  /** True if a required input (mpg, mi/kWh, tariff mix...) was missing, so cost may be understated. */
  incomplete: boolean;
  warnings: string[];
  /** Human-readable working-out lines. */
  workings: string[];
}

export interface WearLine {
  key: CostLayerKey;
  label: string;
  enabled: boolean;
  amount: number;
  basis: CostBasis;
  cost: number;
}

export interface WearResult {
  lines: WearLine[];
  total: number;
  warnings: string[];
  workings: string[];
}

export interface DistanceBreakdown {
  total: number;
  paid: number;
  empty: number;
  toPickup: number;
  withPassenger: number;
  returnPaid: number;
  returnEmpty: number;
  emptySharePct: number | null;
  /** True when the user typed the total instead of entering legs. */
  overridden: boolean;
}

export interface TimeBreakdown {
  totalMinutes: number;
  hours: number;
  waitingMinutes: number;
  /** True if any part of the time was estimated from miles at the average speed. */
  estimated: boolean;
  overridden: boolean;
}

export interface RevenueLines {
  fare: number;
  extras: number;
  tips: number;
  bonuses: number;
  /** Airport fee added on top of the customer's fare (pass-through). */
  passedOnFees: number;
  total: number;
}

export interface CostLines {
  platformFees: number;
  energy: number;
  airportFees: number;
  parking: number;
  tolls: number;
  otherExpenses: number;
  wear: number;
  total: number;
}

export interface Metrics {
  profitPerHour: number | null;
  profitPerMile: number | null;
  revenuePerMile: number | null;
  operatingCostPerMile: number | null;
  /** Energy/fuel + wear/overhead layers only, per mile. */
  runningCostPerMile: number | null;
  /** Operating profit as % of revenue. */
  marginPct: number | null;
}

export type JobKind = 'airport' | 'uber_trip' | 'uber_shift';

export interface TripResult {
  kind: JobKind;
  revenue: RevenueLines;
  costs: CostLines;
  energy: EnergyResult;
  wear: WearResult;
  /** Revenue minus all operating costs. NOT tax-adjusted take-home pay. */
  operatingProfit: number;
  distance: DistanceBreakdown;
  time: TimeBreakdown;
  metrics: Metrics;
  warnings: string[];
  workings: string[];
}

/** Flat numbers used for comparison, blending and history. */
export interface Summary {
  revenue: number;
  platformFees: number;
  energyCost: number;
  airportFees: number;
  parking: number;
  tolls: number;
  otherExpenses: number;
  wearCost: number;
  totalCosts: number;
  profit: number;
  miles: number;
  emptyMiles: number;
  minutes: number;
  hours: number;
  perHour: number | null;
  perMile: number | null;
  revenuePerMile: number | null;
  costPerMile: number | null;
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export type FeeHandling = 'absorbed' | 'added_to_fare';

/**
 * How the return leg after dropping at the airport is treated. Fields used per scenario:
 *  - empty:     returnEmptyMiles
 *  - paid:      returnFare + returnPaidMiles               (no empty miles)
 *  - next_fare: returnEmptyMiles (dead miles to next pickup) + returnFare + returnPaidMiles
 *  - partial:   returnEmptyMiles + returnFare + returnPaidMiles
 */
export type ReturnScenario = 'empty' | 'paid' | 'next_fare' | 'partial';

export interface AirportJobInput {
  airportId: string;
  pickup: string;
  destination: string;

  passengerFare: number;
  /** Extra charges paid by the customer (waiting charge, reimbursed tolls, etc.). */
  extraCharges: number;

  airportFee: number;
  feeHandling: FeeHandling;
  parkingFee: number;
  tolls: number;
  otherExpenses: number;

  /** Minutes the driver waited (billable or not). */
  waitingMinutes: number;
  /** Minutes with the passenger on board. Null = estimate from miles at the average speed. */
  journeyMinutes: number | null;

  milesToPickup: number;
  milesWithPassenger: number;

  returnScenario: ReturnScenario;
  returnEmptyMiles: number;
  returnPaidMiles: number;
  returnFare: number;
  /** Minutes of the paid return leg. Null = estimate. */
  returnJourneyMinutes: number | null;

  /** If set, replaces the sum of legs as total miles. */
  totalMilesOverride: number | null;
  /** If set, replaces the sum of leg times as total minutes. */
  totalMinutesOverride: number | null;

  /** Charging mix for this job. Null = use the vehicle's default mix. */
  chargeMix: ChargeMix | null;
}

export type UberFeeMode = 'percent' | 'amount' | 'payout';

export interface UberInput {
  kind: 'trip' | 'shift';

  /** Gross fare(s) before Uber's fee. For a shift: total of gross fares. */
  grossFare: number;
  /** Only for a base fare entered BEFORE surge. 1 = fare already includes any surge. */
  surgeMultiplier: number;

  feeMode: UberFeeMode;
  feePercent: number;
  feeAmount: number;
  /** Payout actually received for the fare(s), excluding tips and promotions. */
  netPayout: number;

  tips: number;
  promotions: number;

  milesToPickup: number;
  milesWithPassenger: number;
  deadMiles: number;
  /** For a shift: total miles driven online. Replaces the three legs when set. */
  totalMilesOverride: number | null;

  /** Total time spent (includes any waiting). */
  totalMinutes: number;
  /** Information only: part of totalMinutes. */
  waitingMinutes: number;

  chargeMix: ChargeMix | null;
}
