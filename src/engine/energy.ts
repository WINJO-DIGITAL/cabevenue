import type { ChargeMix, EnergyResult, Tariff, TariffShare, Vehicle } from './types';
import { LITRES_PER_UK_GALLON, cleanNonNegative, round2, roundTo, safeDiv } from './round';

const fmt = (n: number, dp = 2) => n.toFixed(dp);

/**
 * Effective electric efficiency in miles per kWh.
 *   override (if > 0)            -> used as-is (it is the user's real-world figure)
 *   otherwise baseline × (1 + seasonal adjustment %)
 */
export function effectiveMilesPerKwh(v: Pick<Vehicle, 'milesPerKwh' | 'milesPerKwhOverride' | 'seasonalAdjustmentPct'>): number | null {
  if (v.milesPerKwhOverride !== null && v.milesPerKwhOverride > 0) return v.milesPerKwhOverride;
  const adj = Number.isFinite(v.seasonalAdjustmentPct) ? v.seasonalAdjustmentPct : 0;
  const value = v.milesPerKwh * (1 + adj / 100);
  return value > 0 && Number.isFinite(value) ? value : null;
}

/** Usable battery capacity after degradation, kWh. */
export function usableBatteryKwh(v: Pick<Vehicle, 'batteryKwh' | 'batteryDegradationPct'>): number {
  const deg = Math.min(Math.max(v.batteryDegradationPct || 0, 0), 100);
  return Math.max(v.batteryKwh, 0) * (1 - deg / 100);
}

interface NormalisedMix {
  entries: { tariff: Tariff; share: number }[];
  totalPct: number;
  warnings: string[];
}

/**
 * Turn a % mix into normalised shares (summing to 1) over tariffs that exist.
 * If the percentages do not add to 100 they are scaled proportionally and a warning is raised.
 */
export function normaliseMix(mix: ChargeMix | null | undefined, tariffs: Tariff[]): NormalisedMix {
  const warnings: string[] = [];
  const entries: { tariff: Tariff; pct: number }[] = [];
  for (const tariff of tariffs) {
    const raw = mix?.[tariff.id];
    const pct = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0;
    if (pct > 0) entries.push({ tariff, pct });
  }
  const totalPct = entries.reduce((s, e) => s + e.pct, 0);
  if (totalPct > 0 && Math.abs(totalPct - 100) > 0.01) {
    warnings.push(
      `Charging shares add up to ${roundTo(totalPct, 1)}%, not 100% – they have been scaled proportionally.`,
    );
  }
  return {
    entries: totalPct > 0 ? entries.map((e) => ({ tariff: e.tariff, share: e.pct / totalPct })) : [],
    totalPct,
    warnings,
  };
}

/** Weighted average energy price in pence/kWh (energy rate only, no session fees). */
export function weightedRatePence(mix: ChargeMix | null | undefined, tariffs: Tariff[]): number | null {
  const n = normaliseMix(mix, tariffs);
  if (n.entries.length === 0) return null;
  return n.entries.reduce((s, e) => s + e.share * e.tariff.ratePence, 0);
}

interface ElectricPart {
  cost: number;
  miles: number;
  kwhConsumed: number;
  kwhBilled: number;
  effectiveMilesPerKwh: number | null;
  usableKwh: number;
  batteryPctUsed: number | null;
  weightedRatePence: number | null;
  allInPencePerKwh: number | null;
  chargingMinutes: number | null;
  shares: TariffShare[];
  incomplete: boolean;
  warnings: string[];
  workings: string[];
}

/**
 * Electric portion.
 *   energy consumed (kWh at battery) = miles ÷ miles-per-kWh
 *   energy billed (kWh from charger)  = consumed × (1 + charging losses)
 *   cost = Σ over tariffs [ billed × share × rate  +  sessions × session fee ]
 * Charger POWER (kW) is only ever used to estimate charging TIME, never energy.
 */
function electricPart(vehicle: Vehicle, tariffs: Tariff[], mix: ChargeMix | null, miles: number): ElectricPart {
  const warnings: string[] = [];
  const workings: string[] = [];
  const eff = effectiveMilesPerKwh(vehicle);
  const usable = usableBatteryKwh(vehicle);
  const lossPct = Math.min(Math.max(vehicle.chargingLossPct || 0, 0), 100);
  const empty: ElectricPart = {
    cost: 0,
    miles,
    kwhConsumed: 0,
    kwhBilled: 0,
    effectiveMilesPerKwh: eff,
    usableKwh: usable,
    batteryPctUsed: null,
    weightedRatePence: null,
    allInPencePerKwh: null,
    chargingMinutes: null,
    shares: [],
    incomplete: false,
    warnings,
    workings,
  };

  if (miles <= 0) return empty;

  if (eff === null) {
    warnings.push('Electric efficiency (miles per kWh) is missing – electricity cost is not included.');
    return { ...empty, incomplete: true };
  }

  const norm = normaliseMix(mix, tariffs);
  warnings.push(...norm.warnings);
  if (norm.entries.length === 0) {
    warnings.push('No charging tariff selected – electricity cost is not included.');
    return { ...empty, incomplete: true };
  }

  const kwhConsumed = miles / eff;
  const kwhBilled = kwhConsumed * (1 + lossPct / 100);
  workings.push(`Energy used: ${fmt(miles, 1)} mi ÷ ${fmt(eff)} mi/kWh = ${fmt(kwhConsumed)} kWh`);
  workings.push(
    `Energy drawn from chargers: ${fmt(kwhConsumed)} kWh × (1 + ${fmt(lossPct, 1)}% losses) = ${fmt(kwhBilled)} kWh`,
  );

  let totalCost = 0;
  let allTimed = true;
  let minutes = 0;
  const shares: TariffShare[] = [];
  for (const { tariff, share } of norm.entries) {
    const billed = kwhBilled * share;
    const energyCost = (billed * tariff.ratePence) / 100;
    const sessions = tariff.sessionFee > 0 && tariff.avgSessionKwh > 0 ? billed / tariff.avgSessionKwh : 0;
    if (tariff.sessionFee > 0 && !(tariff.avgSessionKwh > 0)) {
      warnings.push(`${tariff.name}: add a typical kWh per session so the session fee can be spread over kWh.`);
    }
    const sessionFeeCost = sessions * tariff.sessionFee;
    const chargeMinutes = tariff.chargerKw && tariff.chargerKw > 0 ? (billed / tariff.chargerKw) * 60 : null;
    if (chargeMinutes === null) allTimed = false;
    else minutes += chargeMinutes;
    totalCost += energyCost + sessionFeeCost;
    shares.push({
      tariffId: tariff.id,
      name: tariff.name,
      share,
      ratePence: tariff.ratePence,
      billedKwh: billed,
      energyCost,
      sessionFeeCost,
      chargingMinutes: chargeMinutes,
    });
    workings.push(
      `${tariff.name}: ${fmt(share * 100, 0)}% × ${fmt(kwhBilled)} kWh = ${fmt(billed)} kWh @ ${fmt(tariff.ratePence, 1)}p = £${fmt(energyCost)}` +
        (sessionFeeCost > 0 ? ` + session fees £${fmt(sessionFeeCost)}` : ''),
    );
  }

  const weighted = norm.entries.reduce((s, e) => s + e.share * e.tariff.ratePence, 0);
  const cost = round2(totalCost);
  workings.push(`Weighted average energy price: ${fmt(weighted, 2)}p/kWh`);
  workings.push(`Electricity cost: £${fmt(cost)}`);

  return {
    cost,
    miles,
    kwhConsumed,
    kwhBilled,
    effectiveMilesPerKwh: eff,
    usableKwh: usable,
    batteryPctUsed: usable > 0 ? (kwhConsumed / usable) * 100 : null,
    weightedRatePence: weighted,
    allInPencePerKwh: kwhBilled > 0 ? (totalCost / kwhBilled) * 100 : null,
    chargingMinutes: allTimed && norm.entries.length > 0 ? minutes : null,
    shares,
    incomplete: false,
    warnings,
    workings,
  };
}

interface FuelPart {
  cost: number;
  miles: number;
  litres: number;
  incomplete: boolean;
  warnings: string[];
  workings: string[];
}

/** Litres = miles ÷ UK MPG × 4.54609 ; cost = litres × price per litre. */
function fuelPart(vehicle: Vehicle, miles: number): FuelPart {
  const warnings: string[] = [];
  const workings: string[] = [];
  if (miles <= 0) return { cost: 0, miles, litres: 0, incomplete: false, warnings, workings };
  if (!(vehicle.mpg > 0)) {
    warnings.push('MPG is missing – fuel cost is not included.');
    return { cost: 0, miles, litres: 0, incomplete: true, warnings, workings };
  }
  if (!(vehicle.fuelPricePence > 0)) {
    warnings.push('Fuel price is missing – fuel cost is not included.');
  }
  const litres = (miles / vehicle.mpg) * LITRES_PER_UK_GALLON;
  const cost = round2((litres * vehicle.fuelPricePence) / 100);
  workings.push(
    `Fuel used: ${fmt(miles, 1)} mi ÷ ${fmt(vehicle.mpg, 1)} MPG × ${LITRES_PER_UK_GALLON} L/gal = ${fmt(litres)} L`,
  );
  workings.push(`Fuel cost: ${fmt(litres)} L × ${fmt(vehicle.fuelPricePence, 1)}p = £${fmt(cost)}`);
  return { cost, miles, litres, incomplete: !(vehicle.fuelPricePence > 0), warnings, workings };
}

/**
 * Energy/fuel cost for `miles` in `vehicle`.
 *  - ev:                 electricity only
 *  - petrol/diesel/hybrid: fuel only (a conventional hybrid is just a car with a better MPG)
 *  - phev:               electric share and fuel share costed independently
 */
export function calcEnergy(
  vehicle: Vehicle,
  tariffs: Tariff[],
  mix: ChargeMix | null,
  milesInput: number,
): EnergyResult {
  const issues: string[] = [];
  const miles = cleanNonNegative(milesInput, 'Miles', issues);
  const effMix = mix ?? vehicle.chargeMix;

  const base: EnergyResult = {
    kind: vehicle.type === 'ev' ? 'ev' : vehicle.type === 'phev' ? 'phev' : 'combustion',
    miles,
    cost: 0,
    costPerMile: null,
    electricCost: 0,
    fuelCost: 0,
    electricMiles: 0,
    kwhConsumed: 0,
    kwhBilled: 0,
    effectiveMilesPerKwh: null,
    usableBatteryKwh: usableBatteryKwh(vehicle),
    batteryPctUsed: null,
    weightedRatePence: null,
    allInPencePerKwh: null,
    chargingMinutes: null,
    tariffShares: [],
    fuelMiles: 0,
    litres: 0,
    mpg: vehicle.mpg,
    fuelPricePence: vehicle.fuelPricePence,
    incomplete: false,
    warnings: [...issues],
    workings: [],
  };

  const applyElectric = (r: EnergyResult, e: ElectricPart, electricMiles: number): EnergyResult => ({
    ...r,
    electricCost: e.cost,
    electricMiles,
    kwhConsumed: e.kwhConsumed,
    kwhBilled: e.kwhBilled,
    effectiveMilesPerKwh: e.effectiveMilesPerKwh,
    usableBatteryKwh: e.usableKwh,
    batteryPctUsed: e.batteryPctUsed,
    weightedRatePence: e.weightedRatePence,
    allInPencePerKwh: e.allInPencePerKwh,
    chargingMinutes: e.chargingMinutes,
    tariffShares: e.shares,
    incomplete: r.incomplete || e.incomplete,
    warnings: [...r.warnings, ...e.warnings],
    workings: [...r.workings, ...e.workings],
  });
  const applyFuel = (r: EnergyResult, f: FuelPart, fuelMiles: number): EnergyResult => ({
    ...r,
    fuelCost: f.cost,
    fuelMiles,
    litres: f.litres,
    incomplete: r.incomplete || f.incomplete,
    warnings: [...r.warnings, ...f.warnings],
    workings: [...r.workings, ...f.workings],
  });

  let result = base;
  if (vehicle.type === 'ev') {
    result = applyElectric(result, electricPart(vehicle, tariffs, effMix, miles), miles);
  } else if (vehicle.type === 'phev') {
    const share = Math.min(Math.max(vehicle.electricSharePct || 0, 0), 100);
    const electricMiles = (miles * share) / 100;
    const fuelMiles = miles - electricMiles;
    result.workings.push(
      `Plug-in hybrid: ${fmt(share, 0)}% electric = ${fmt(electricMiles, 1)} mi electric + ${fmt(fuelMiles, 1)} mi petrol`,
    );
    result = applyElectric(result, electricPart(vehicle, tariffs, effMix, electricMiles), electricMiles);
    result = applyFuel(result, fuelPart(vehicle, fuelMiles), fuelMiles);
    if (result.batteryPctUsed !== null && result.batteryPctUsed > 100) {
      result.warnings.push(
        `The electric share needs ${roundTo(result.batteryPctUsed, 0)}% of the battery – it assumes you recharge during the job. Lower the electric share if you don't.`,
      );
    }
  } else {
    result = applyFuel(result, fuelPart(vehicle, miles), miles);
  }

  const cost = round2(result.electricCost + result.fuelCost);
  result.cost = cost;
  result.costPerMile = safeDiv(cost, miles);
  if (vehicle.type === 'ev' && result.batteryPctUsed !== null && result.batteryPctUsed > 100) {
    result.warnings.push(
      `This job needs ${roundTo(result.batteryPctUsed, 0)}% of the battery, so a charge mid-job is needed.`,
    );
  }
  return result;
}
