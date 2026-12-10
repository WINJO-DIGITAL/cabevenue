import { daysBetween } from './dates';

export type FeeLevel = 'ok' | 'stale' | 'unverified';

export interface FeeStatus {
  level: FeeLevel;
  days: number | null;
  label: string;
}

/** Airport charges change often, so a fee is only "ok" if checked recently. */
export function feeStatus(lastVerified: string | null, today: string, staleAfterDays = 90): FeeStatus {
  if (!lastVerified) {
    return { level: 'unverified', days: null, label: 'Not verified – check the airport\'s own tariff' };
  }
  const days = daysBetween(lastVerified, today);
  if (days < 0) return { level: 'ok', days, label: 'Verified (date is in the future – check it)' };
  if (days > staleAfterDays) {
    return { level: 'stale', days, label: `Last verified ${days} days ago – may be out of date` };
  }
  return { level: 'ok', days, label: days === 0 ? 'Verified today' : `Verified ${days} day${days === 1 ? '' : 's'} ago` };
}
