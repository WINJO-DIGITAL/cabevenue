import type { JobKind } from '../engine/types';
import { addDays, weekStart } from './dates';
import { roundTo } from '../engine/round';

export interface SavedJob {
  id: string;
  savedAt: string;
  /** ISO date the job was done (defaults to the day it was saved). */
  date: string;
  kind: JobKind;
  label: string;
  note: string;
  vehicleId: string;
  vehicleName: string;
  /** Total revenue of the job. */
  fare: number;
  miles: number;
  minutes: number;
  profit: number;
  perHour: number | null;
}

export interface ManualWeek {
  id: string;
  weekStart: string;
  revenue: number;
  operatingProfit: number;
  miles: number;
  hours: number;
}

export type KindFilter = 'all' | JobKind;
export type PeriodFilter = '7d' | '30d' | 'all';

export interface JobFilter {
  kind: KindFilter;
  vehicleId: 'all' | string;
  period: PeriodFilter;
}

export function filterJobs(jobs: SavedJob[], f: JobFilter, today: string): SavedJob[] {
  const from = f.period === '7d' ? addDays(today, -6) : f.period === '30d' ? addDays(today, -29) : null;
  return jobs
    .filter((j) => (f.kind === 'all' ? true : j.kind === f.kind))
    .filter((j) => (f.vehicleId === 'all' ? true : j.vehicleId === f.vehicleId))
    .filter((j) => (from === null ? true : j.date >= from && j.date <= today))
    .sort((a, b) => (a.date === b.date ? b.savedAt.localeCompare(a.savedAt) : b.date.localeCompare(a.date)));
}

export interface Totals {
  count: number;
  revenue: number;
  profit: number;
  miles: number;
  hours: number;
  perHour: number | null;
  perMile: number | null;
}

export function totalsOf(jobs: Pick<SavedJob, 'fare' | 'profit' | 'miles' | 'minutes'>[]): Totals {
  const revenue = jobs.reduce((s, j) => s + j.fare, 0);
  const profit = jobs.reduce((s, j) => s + j.profit, 0);
  const miles = jobs.reduce((s, j) => s + j.miles, 0);
  const hours = jobs.reduce((s, j) => s + j.minutes, 0) / 60;
  return {
    count: jobs.length,
    revenue: roundTo(revenue, 2),
    profit: roundTo(profit, 2),
    miles: roundTo(miles, 1),
    hours: roundTo(hours, 2),
    perHour: hours > 0 ? roundTo(profit / hours, 2) : null,
    perMile: miles > 0 ? roundTo(profit / miles, 4) : null,
  };
}

export interface WeekRow {
  weekStart: string;
  totals: Totals;
  jobs: number;
  manual: ManualWeek[];
}

/** Weekly totals (Monday start) from saved jobs plus any manual weekly entries. */
export function weeklyRows(jobs: SavedJob[], manual: ManualWeek[]): WeekRow[] {
  const byWeek = new Map<string, { jobs: SavedJob[]; manual: ManualWeek[] }>();
  const bucket = (w: string) => {
    let b = byWeek.get(w);
    if (!b) {
      b = { jobs: [], manual: [] };
      byWeek.set(w, b);
    }
    return b;
  };
  for (const j of jobs) bucket(weekStart(j.date)).jobs.push(j);
  for (const m of manual) bucket(weekStart(m.weekStart)).manual.push(m);

  return [...byWeek.entries()]
    .map(([w, b]) => {
      const asJobs = [
        ...b.jobs.map((j) => ({ fare: j.fare, profit: j.profit, miles: j.miles, minutes: j.minutes })),
        ...b.manual.map((m) => ({ fare: m.revenue, profit: m.operatingProfit, miles: m.miles, minutes: m.hours * 60 })),
      ];
      return { weekStart: w, totals: totalsOf(asJobs), jobs: b.jobs.length, manual: b.manual };
    })
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart));
}
