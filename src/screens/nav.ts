export type Tab = 'home' | 'calc' | 'compare' | 'history' | 'setup';
export type CalcKind = 'airport' | 'uber';
export type Go = (tab: Tab, kind?: CalcKind) => void;
