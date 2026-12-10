import { useState } from 'react';
import { CalculatorScreen } from './screens/Calculator';
import { CompareScreen } from './screens/Compare';
import { DashboardScreen } from './screens/Dashboard';
import { HistoryScreen } from './screens/History';
import type { CalcKind, Go, Tab } from './screens/nav';
import { SetupScreen } from './screens/Setup';
import { StoreProvider } from './store/StoreProvider';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'home', label: 'Home', icon: 'M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z' },
  { id: 'calc', label: 'Calculate', icon: 'M5 3h14a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm2 3v3h10V6zm0 6v2h3v-2zm5 0v2h3v-2zm-5 4v2h3v-2zm5 0v2h3v-2z' },
  { id: 'compare', label: 'Compare', icon: 'M4 20V10h4v10zm6 0V4h4v16zm6 0v-7h4v7z' },
  { id: 'history', label: 'History', icon: 'M12 3a9 9 0 1 0 9 9h-2a7 7 0 1 1-2.05-4.95L14 9h7V2l-2.64 2.64A8.96 8.96 0 0 0 12 3zm-1 5v5l4 2.4.8-1.3-3.3-2V8z' },
  { id: 'setup', label: 'Setup', icon: 'M19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3.4h-4l-.4 2.6a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1c.5.4 1.1.7 1.7 1l.4 2.6h4l.4-2.6c.6-.3 1.2-.6 1.7-1l2.4 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z' },
];

export default function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [kind, setKind] = useState<CalcKind>('airport');

  const go: Go = (next, nextKind) => {
    if (nextKind) setKind(nextKind);
    setTab(next);
    window.scrollTo({ top: 0 });
  };

  return (
    <StoreProvider>
      <a className="skip" href="#main">Skip to content</a>
      <main id="main" className="app">
        {tab === 'home' && <DashboardScreen go={go} />}
        {tab === 'calc' && <CalculatorScreen kind={kind} setKind={setKind} goSetup={() => go('setup')} />}
        {tab === 'compare' && <CompareScreen go={go} />}
        {tab === 'history' && <HistoryScreen />}
        {tab === 'setup' && <SetupScreen />}
      </main>
      <nav className="tabbar" aria-label="Main">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={tab === t.id ? 'on' : ''} aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => go(t.id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={t.icon} /></svg>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </StoreProvider>
  );
}
