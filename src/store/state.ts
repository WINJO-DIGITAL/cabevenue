import {
  blankAirportInput,
  blankUberInput,
  blankVehicle,
  makeCostLayers,
  makeDefaultAirports,
  makeDefaultTariffs,
  makeDefaultVehicles,
  TESLA_ID,
} from '../data/defaults';
import type { AirportPreset } from '../data/defaults';
import { COST_LAYER_ORDER } from '../engine/wear';
import { NO_WHAT_IF } from '../engine/whatif';
import type { WhatIf } from '../engine/whatif';
import type { AirportJobInput, Tariff, UberInput, Vehicle, CostLayers } from '../engine/types';
import { isISODate, todayISO } from '../lib/dates';
import type { ManualWeek, SavedJob } from '../lib/history';

export const STATE_VERSION = 1;

export interface Settings {
  activeVehicleId: string;
  /** Average speed used to estimate legs the driver has not timed. */
  avgMph: number;
  /** Target operating profit per hour, used by break-even answers. */
  targetPerHour: number;
}

export interface TodayEarnings {
  date: string;
  amount: number;
}

export interface AppState {
  version: number;
  settings: Settings;
  vehicles: Vehicle[];
  tariffs: Tariff[];
  airports: AirportPreset[];
  drafts: { airport: AirportJobInput; uber: UberInput };
  whatIf: WhatIf;
  history: SavedJob[];
  manualWeeks: ManualWeek[];
  todayEarnings: TodayEarnings;
}

export function defaultState(now: Date = new Date()): AppState {
  return {
    version: STATE_VERSION,
    settings: { activeVehicleId: TESLA_ID, avgMph: 40, targetPerHour: 15 },
    vehicles: makeDefaultVehicles(),
    tariffs: makeDefaultTariffs(),
    airports: makeDefaultAirports(),
    drafts: { airport: blankAirportInput(), uber: blankUberInput('shift') },
    whatIf: { ...NO_WHAT_IF },
    history: [],
    manualWeeks: [],
    todayEarnings: { date: todayISO(now), amount: 0 },
  };
}

// ---------------------------------------------------------------------------
// Loading untrusted (localStorage) data
// ---------------------------------------------------------------------------

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fb: string) => (typeof v === 'string' ? v : fb);
const num = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
const nonNeg = (v: unknown, fb: number) => Math.max(0, num(v, fb));
const optNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

function sanitizeLayers(raw: unknown, fallback: CostLayers): CostLayers {
  const src = isRec(raw) ? raw : {};
  const out = { ...fallback };
  for (const key of COST_LAYER_ORDER) {
    const l = src[key];
    if (isRec(l)) {
      out[key] = {
        enabled: typeof l.enabled === 'boolean' ? l.enabled : fallback[key].enabled,
        amount: nonNeg(l.amount, fallback[key].amount),
        basis: l.basis === 'per_hour' || l.basis === 'per_mile' ? l.basis : fallback[key].basis,
      };
    }
  }
  return out;
}

function sanitizeMix(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (isRec(raw)) for (const [k, v] of Object.entries(raw)) if (typeof v === 'number' && v > 0 && Number.isFinite(v)) out[k] = v;
  return out;
}

const FUEL_TYPES = ['ev', 'petrol', 'diesel', 'hybrid', 'phev'] as const;

function sanitizeVehicle(raw: unknown): Vehicle | null {
  if (!isRec(raw) || typeof raw.id !== 'string' || !raw.id) return null;
  const type = FUEL_TYPES.find((t) => t === raw.type) ?? 'petrol';
  const base = blankVehicle(raw.id, type);
  return {
    ...base,
    name: str(raw.name, base.name),
    year: optNum(raw.year),
    notes: str(raw.notes, ''),
    batteryKwh: nonNeg(raw.batteryKwh, base.batteryKwh),
    milesPerKwh: nonNeg(raw.milesPerKwh, base.milesPerKwh),
    milesPerKwhOverride: optNum(raw.milesPerKwhOverride),
    seasonalAdjustmentPct: Math.min(50, Math.max(-50, num(raw.seasonalAdjustmentPct, 0))),
    batteryDegradationPct: Math.min(100, nonNeg(raw.batteryDegradationPct, 0)),
    chargingLossPct: Math.min(100, nonNeg(raw.chargingLossPct, base.chargingLossPct)),
    chargeMix: raw.chargeMix === undefined ? base.chargeMix : sanitizeMix(raw.chargeMix),
    mpg: nonNeg(raw.mpg, base.mpg),
    fuelPricePence: nonNeg(raw.fuelPricePence, base.fuelPricePence),
    electricSharePct: Math.min(100, nonNeg(raw.electricSharePct, base.electricSharePct)),
    costLayers: sanitizeLayers(raw.costLayers, makeCostLayers()),
  };
}

function sanitizeTariff(raw: unknown): Tariff | null {
  if (!isRec(raw) || typeof raw.id !== 'string' || !raw.id) return null;
  return {
    id: raw.id,
    name: str(raw.name, 'Tariff'),
    ratePence: nonNeg(raw.ratePence, 0),
    sessionFee: nonNeg(raw.sessionFee, 0),
    avgSessionKwh: nonNeg(raw.avgSessionKwh, 30),
    chargerKw: optNum(raw.chargerKw),
  };
}

function sanitizeAirport(raw: unknown): AirportPreset | null {
  if (!isRec(raw) || typeof raw.id !== 'string' || !raw.id) return null;
  return {
    id: raw.id,
    name: str(raw.name, 'Airport'),
    dropOffFee: nonNeg(raw.dropOffFee, 0),
    parkingFee: nonNeg(raw.parkingFee, 0),
    feeLastVerified: isISODate(raw.feeLastVerified) ? raw.feeLastVerified : null,
    feeSource: str(raw.feeSource, ''),
    homeBaseMiles: optNum(raw.homeBaseMiles),
    typicalJourneyMinutes: optNum(raw.typicalJourneyMinutes),
    typicalDeadMiles: optNum(raw.typicalDeadMiles),
    notes: str(raw.notes, ''),
  };
}

function sanitizeJob(raw: unknown): SavedJob | null {
  if (!isRec(raw) || typeof raw.id !== 'string') return null;
  const kind = raw.kind === 'airport' || raw.kind === 'uber_trip' || raw.kind === 'uber_shift' ? raw.kind : null;
  if (!kind || !isISODate(raw.date)) return null;
  return {
    id: raw.id,
    savedAt: str(raw.savedAt, ''),
    date: raw.date,
    kind,
    label: str(raw.label, ''),
    note: str(raw.note, ''),
    vehicleId: str(raw.vehicleId, ''),
    vehicleName: str(raw.vehicleName, ''),
    fare: num(raw.fare, 0),
    miles: nonNeg(raw.miles, 0),
    minutes: nonNeg(raw.minutes, 0),
    profit: num(raw.profit, 0),
    perHour: typeof raw.perHour === 'number' && Number.isFinite(raw.perHour) ? raw.perHour : null,
  };
}

function sanitizeWeek(raw: unknown): ManualWeek | null {
  if (!isRec(raw) || typeof raw.id !== 'string' || !isISODate(raw.weekStart)) return null;
  return {
    id: raw.id,
    weekStart: raw.weekStart,
    revenue: nonNeg(raw.revenue, 0),
    operatingProfit: num(raw.operatingProfit, 0),
    miles: nonNeg(raw.miles, 0),
    hours: nonNeg(raw.hours, 0),
  };
}

function list<T>(raw: unknown, fn: (x: unknown) => T | null): T[] {
  return Array.isArray(raw) ? raw.map(fn).filter((x): x is T => x !== null) : [];
}

/** Merge saved fields over blank inputs so fields added in later versions get defaults. */
function sanitizeDraft<T extends object>(raw: unknown, blank: T): T {
  if (!isRec(raw)) return blank;
  const out: Rec = { ...(blank as Rec) };
  for (const [k, fallback] of Object.entries(blank)) {
    const v = raw[k];
    if (v === undefined) continue;
    if (typeof fallback === 'number' && typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof fallback === 'string' && typeof v === 'string') out[k] = v;
    else if (fallback === null && (v === null || (typeof v === 'number' && Number.isFinite(v)))) out[k] = v;
    else if (k === 'chargeMix') out[k] = v === null ? null : sanitizeMix(v);
    else if (typeof fallback === 'string' || typeof fallback === 'number') continue;
    else if (typeof fallback === 'boolean' && typeof v === 'boolean') out[k] = v;
  }
  return out as T;
}

/** Turn whatever was in storage into a safe, complete AppState. Never throws. */
export function sanitizeState(raw: unknown, now: Date = new Date()): AppState {
  const fresh = defaultState(now);
  if (!isRec(raw) || raw.version !== STATE_VERSION) return fresh;

  const vehicles = list(raw.vehicles, sanitizeVehicle);
  const tariffs = list(raw.tariffs, sanitizeTariff);
  const airports = list(raw.airports, sanitizeAirport);
  const settingsRaw = isRec(raw.settings) ? raw.settings : {};
  const vehiclesFinal = vehicles.length > 0 ? vehicles : fresh.vehicles;
  const activeId = str(settingsRaw.activeVehicleId, '');
  const draftsRaw = isRec(raw.drafts) ? raw.drafts : {};
  const wi = isRec(raw.whatIf) ? raw.whatIf : {};
  const te = isRec(raw.todayEarnings) ? raw.todayEarnings : {};

  return {
    version: STATE_VERSION,
    settings: {
      activeVehicleId: vehiclesFinal.some((v) => v.id === activeId) ? activeId : (vehiclesFinal[0]?.id ?? ''),
      avgMph: Math.max(5, num(settingsRaw.avgMph, fresh.settings.avgMph)),
      targetPerHour: nonNeg(settingsRaw.targetPerHour, fresh.settings.targetPerHour),
    },
    vehicles: vehiclesFinal,
    tariffs: tariffs.length > 0 ? tariffs : fresh.tariffs,
    airports: airports.length > 0 ? airports : fresh.airports,
    drafts: {
      airport: sanitizeDraft(draftsRaw.airport, blankAirportInput()),
      uber: sanitizeDraft(draftsRaw.uber, blankUberInput('shift')),
    },
    whatIf: {
      airportFare: optNum(wi.airportFare),
      returnProbabilityPct: Math.min(100, nonNeg(wi.returnProbabilityPct, 0)),
      returnFare: optNum(wi.returnFare),
      returnPaidMiles: optNum(wi.returnPaidMiles),
      deadMiles: optNum(wi.deadMiles),
      chargeMix: wi.chargeMix === null || wi.chargeMix === undefined ? null : sanitizeMix(wi.chargeMix),
      uberNetPerHour: optNum(wi.uberNetPerHour),
    },
    history: list(raw.history, sanitizeJob),
    manualWeeks: list(raw.manualWeeks, sanitizeWeek),
    todayEarnings: {
      date: isISODate(te.date) ? te.date : todayISO(now),
      amount: nonNeg(te.amount, 0),
    },
  };
}
