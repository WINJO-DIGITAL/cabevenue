import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { EngineContext, Vehicle } from '../engine/types';
import { loadState, saveState } from './storage';
import type { AppState } from './state';

type Updater = (s: AppState) => AppState;

interface Store {
  state: AppState;
  update: (fn: Updater) => void;
  replace: (s: AppState) => void;
  /** False if the last attempt to write to local storage failed. */
  persisted: boolean;
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => loadState());
  const [persisted, setPersisted] = useState(true);
  const timer = useRef<number | undefined>(undefined);

  const latest = useRef(state);

  useEffect(() => {
    latest.current = state;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPersisted(saveState(state)), 250);
    return () => window.clearTimeout(timer.current);
  }, [state]);

  // Don't lose the last edit if the tab is closed or backgrounded inside the debounce window.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden') saveState(latest.current);
    };
    const flushNow = () => { saveState(latest.current); };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flushNow);
    return () => {
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', flushNow);
    };
  }, []);

  const store = useMemo<Store>(
    () => ({ state, update: (fn) => setState((s) => fn(s)), replace: setState, persisted }),
    [state, persisted],
  );
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore must be used inside <StoreProvider>');
  return s;
}

export function useActiveVehicle(): Vehicle {
  const { state } = useStore();
  return state.vehicles.find((v) => v.id === state.settings.activeVehicleId) ?? state.vehicles[0]!;
}

/** Everything the calculation engine needs, from the current app state. */
export function useEngineContext(): EngineContext {
  const { state } = useStore();
  const vehicle = useActiveVehicle();
  return useMemo(
    () => ({ vehicle, tariffs: state.tariffs, assumptions: { avgMph: state.settings.avgMph } }),
    [vehicle, state.tariffs, state.settings.avgMph],
  );
}

export const uid = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
