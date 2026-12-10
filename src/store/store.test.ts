import { describe, expect, it } from 'vitest';
import { defaultState, sanitizeState, STATE_VERSION } from './state';
import { clearState, loadState, saveState, STORAGE_KEY } from './storage';
import { feeStatus } from '../lib/airports';
import { dateLabel, duration, gbp, gbpSigned, miles, pence } from '../lib/format';
import { filterJobs, totalsOf, weeklyRows } from '../lib/history';
import type { SavedJob } from '../lib/history';
import { addDays, weekStart } from '../lib/dates';
import { lookupRoute } from '../lib/routing';
import { TESLA_ID } from '../data/defaults';

class FakeStorage {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
  removeItem(k: string) { this.data.delete(k); }
}

const NOW = new Date(2026, 11, 10, 12, 0, 0); // 10 Dec 2026 (local)

describe('default state', () => {
  const s = defaultState(NOW);
  it('preloads the Tesla Model Y RWD 2023 with the starting presets', () => {
    const t = s.vehicles.find((v) => v.id === TESLA_ID)!;
    expect(t.name).toMatch(/Model Y/);
    expect(t.year).toBe(2023);
    expect(t.batteryKwh).toBe(57);
    expect(t.milesPerKwh).toBe(3.7);
    expect(s.settings.activeVehicleId).toBe(TESLA_ID);
  });
  it('includes example EV, petrol, diesel, hybrid and plug-in hybrid profiles with their own figures', () => {
    expect(new Set(s.vehicles.map((v) => v.type))).toEqual(new Set(['ev', 'petrol', 'diesel', 'hybrid', 'phev']));
    const mpgs = s.vehicles.filter((v) => v.mpg > 0).map((v) => v.mpg);
    expect(new Set(mpgs).size).toBe(mpgs.length); // no shared category-wide MPG
  });
  it('has all six charging sources and the four airports; fees start unverified', () => {
    expect(s.tariffs.map((t) => t.name)).toEqual([
      'Home off-peak', 'Home peak', 'Public AC', 'Rapid charging', 'Tesla Supercharger', 'Custom tariff',
    ]);
    expect(s.airports.map((a) => a.name)).toEqual([
      'Manchester Airport', 'Liverpool John Lennon Airport', 'Leeds Bradford Airport', 'Birmingham Airport',
    ]);
    expect(s.airports.every((a) => a.feeLastVerified === null)).toBe(true);
    expect(s.airports.every((a) => a.homeBaseMiles === null)).toBe(true); // distances are never invented
  });
});

describe('storage', () => {
  it('round-trips state', () => {
    const fs = new FakeStorage();
    const s = defaultState(NOW);
    s.settings.targetPerHour = 22.5;
    expect(saveState(s, fs)).toBe(true);
    expect(loadState(fs, NOW).settings.targetPerHour).toBe(22.5);
    clearState(fs);
    expect(fs.getItem(STORAGE_KEY)).toBeNull();
  });
  it('falls back to defaults on corrupt JSON, wrong version or no storage', () => {
    const fs = new FakeStorage();
    fs.setItem(STORAGE_KEY, '{not json');
    expect(loadState(fs, NOW).vehicles.length).toBeGreaterThan(0);
    fs.setItem(STORAGE_KEY, JSON.stringify({ version: 999, vehicles: [] }));
    expect(loadState(fs, NOW).version).toBe(STATE_VERSION);
    expect(loadState(null, NOW).version).toBe(STATE_VERSION);
  });
  it('reports a failed write instead of throwing', () => {
    const full = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
    expect(saveState(defaultState(NOW), full)).toBe(false);
  });
  it('repairs garbage fields: negatives, wrong types, unknown active vehicle, missing cost layers', () => {
    const raw = {
      version: STATE_VERSION,
      settings: { activeVehicleId: 'ghost', avgMph: -5, targetPerHour: 'lots' },
      vehicles: [{ id: 'v1', name: 'X', type: 'diesel', mpg: -40, fuelPricePence: 'abc', costLayers: { tyres: { enabled: true, amount: -9, basis: 'weird' } } }, 42, null],
      tariffs: [{ id: 't1', name: 'T', ratePence: -3 }],
      airports: 'nope',
      drafts: { airport: { passengerFare: 'free', milesWithPassenger: 12, bogus: 1 }, uber: null },
      history: [{ id: 'j', kind: 'airport', date: 'yesterday' }, { id: 'ok', kind: 'airport', date: '2026-12-01', profit: 10 }],
    };
    const s = sanitizeState(raw, NOW);
    expect(s.settings.activeVehicleId).toBe('v1');
    expect(s.settings.avgMph).toBeGreaterThanOrEqual(5);
    expect(s.vehicles).toHaveLength(1);
    expect(s.vehicles[0]!.mpg).toBe(0);
    expect(s.vehicles[0]!.costLayers.tyres.amount).toBe(0);
    expect(s.vehicles[0]!.costLayers.tyres.basis).toBe('per_mile');
    expect(s.vehicles[0]!.costLayers.finance.basis).toBe('per_hour'); // filled from defaults
    expect(s.tariffs[0]!.ratePence).toBe(0);
    expect(s.airports.length).toBe(4); // restored defaults
    expect(s.drafts.airport.passengerFare).toBe(0);
    expect(s.drafts.airport.milesWithPassenger).toBe(12);
    expect('bogus' in s.drafts.airport).toBe(false);
    expect(s.history.map((j) => j.id)).toEqual(['ok']);
  });
});

describe('formatting (GBP, UK units)', () => {
  it('formats money, negatives, signed and missing values', () => {
    expect(gbp(1234.5)).toBe('£1,234.50');
    expect(gbp(-12)).toBe('−£12.00');
    expect(gbp(-0.001)).toBe('£0.00');
    expect(gbp(null)).toBe('—');
    expect(gbpSigned(4.2)).toBe('+£4.20');
    expect(gbpSigned(-4.2)).toBe('−£4.20');
  });
  it('formats pence, miles, durations and dates', () => {
    expect(pence(0.0437)).toBe('4.4p');
    expect(miles(125)).toBe('125 mi');
    expect(miles(12.34)).toBe('12.3 mi');
    expect(duration(140)).toBe('2h 20m');
    expect(duration(300)).toBe('5h');
    expect(duration(45)).toBe('45m');
    expect(dateLabel('2026-11-12')).toBe('12 Nov 2026');
  });
});

describe('airport fee verification status', () => {
  it('never verified -> unverified', () => expect(feeStatus(null, '2026-12-10').level).toBe('unverified'));
  it('recent -> ok, older than 90 days -> stale', () => {
    expect(feeStatus('2026-12-01', '2026-12-10').level).toBe('ok');
    expect(feeStatus('2026-12-01', '2026-12-10').days).toBe(9);
    expect(feeStatus('2026-06-01', '2026-12-10').level).toBe('stale');
  });
});

describe('history filtering and weekly totals', () => {
  const job = (id: string, date: string, over: Partial<SavedJob> = {}): SavedJob => ({
    id, savedAt: `${date}T10:00:00Z`, date, kind: 'airport', label: '', note: '', vehicleId: 'a', vehicleName: 'A',
    fare: 100, miles: 100, minutes: 120, profit: 80, perHour: 40, ...over,
  });
  const jobs = [
    job('1', '2026-12-10'),
    job('2', '2026-12-08', { kind: 'uber_shift', vehicleId: 'b', fare: 140, profit: 120, minutes: 300, miles: 150 }),
    job('3', '2026-11-20'),
  ];
  it('filters by type, vehicle and period, newest first', () => {
    expect(filterJobs(jobs, { kind: 'all', vehicleId: 'all', period: 'all' }, '2026-12-10').map((j) => j.id)).toEqual(['1', '2', '3']);
    expect(filterJobs(jobs, { kind: 'uber_shift', vehicleId: 'all', period: 'all' }, '2026-12-10').map((j) => j.id)).toEqual(['2']);
    expect(filterJobs(jobs, { kind: 'all', vehicleId: 'a', period: 'all' }, '2026-12-10').map((j) => j.id)).toEqual(['1', '3']);
    expect(filterJobs(jobs, { kind: 'all', vehicleId: 'all', period: '7d' }, '2026-12-10').map((j) => j.id)).toEqual(['1', '2']);
    expect(filterJobs(jobs, { kind: 'all', vehicleId: 'all', period: '30d' }, '2026-12-10')).toHaveLength(3);
  });
  it('totals: revenue, profit, miles, hours and averages', () => {
    const t = totalsOf(jobs.slice(0, 2)); // £200 profit over 7 h, 250 mi
    expect(t.profit).toBe(200);
    expect(t.hours).toBe(7);
    expect(t.perHour).toBe(28.57);
    expect(t.perMile).toBe(0.8);
    expect(totalsOf([]).perHour).toBeNull();
  });
  it('weeks start on Monday and combine saved jobs with manual weekly entries', () => {
    expect(weekStart('2026-12-10')).toBe('2026-12-07'); // Thursday -> Monday
    expect(weekStart('2026-12-13')).toBe('2026-12-07'); // Sunday
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    const rows = weeklyRows(jobs, [{ id: 'm', weekStart: '2026-12-07', revenue: 50, operatingProfit: 40, miles: 50, hours: 1 }]);
    expect(rows.map((r) => r.weekStart)).toEqual(['2026-12-07', '2026-11-16']);
    expect(rows[0]!.totals.profit).toBe(240);
    expect(rows[0]!.jobs).toBe(2);
  });
});

describe('optional routing proxy', () => {
  const ok = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  it('refuses to run when not configured', async () => {
    await expect(lookupRoute('a', 'b', null)).rejects.toThrow(/No routing service/);
  });
  it('returns miles and minutes from a proxy', async () => {
    expect(await lookupRoute('Blackpool', 'MAN', 'https://proxy.test/route', ok({ miles: 58.2, minutes: 71 }))).toEqual({ miles: 58.2, minutes: 71 });
  });
  it('rejects bad responses and missing places', async () => {
    await expect(lookupRoute('a', 'b', 'https://proxy.test/r', ok({ miles: -1 }))).rejects.toThrow(/invalid distance/);
    await expect(lookupRoute('a', 'b', 'https://proxy.test/r', ok({}, 500))).rejects.toThrow(/500/);
    await expect(lookupRoute('', 'b', 'https://proxy.test/r', ok({ miles: 1 }))).rejects.toThrow(/pickup/);
  });
});
