import { defaultState, sanitizeState } from './state';
import type { AppState } from './state';

export const STORAGE_KEY = 'cabevenue:v1';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // storage blocked (private mode etc.)
  }
}

/** Load saved state; falls back to defaults on missing, corrupt or incompatible data. */
export function loadState(storage: StorageLike | null = browserStorage(), now: Date = new Date()): AppState {
  if (!storage) return defaultState(now);
  try {
    const text = storage.getItem(STORAGE_KEY);
    if (!text) return defaultState(now);
    return sanitizeState(JSON.parse(text), now);
  } catch {
    return defaultState(now);
  }
}

/** Returns false if the browser refused the write (quota, private mode). */
export function saveState(state: AppState, storage: StorageLike | null = browserStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearState(storage: StorageLike | null = browserStorage()): void {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
