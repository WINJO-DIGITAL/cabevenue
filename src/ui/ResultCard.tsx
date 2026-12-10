import { useState } from 'react';
import type { ReactNode } from 'react';
import type { TripResult } from '../engine/types';
import { duration, gbp, kwh, miles, pct, pence } from '../lib/format';
import { Card, Fold, MilesBar, MoneyBar, Notice } from './blocks';
import type { BarSegment, MileSegment } from './blocks';

export function moneySegments(r: TripResult): BarSegment[] {
  const c = r.costs;
  return [
    { label: 'Platform fee', value: c.platformFees, className: 'c-platform' },
    { label: r.energy.kind === 'combustion' ? 'Fuel' : r.energy.kind === 'phev' ? 'Electricity & fuel' : 'Electricity', value: c.energy, className: 'c-energy' },
    { label: 'Airport, parking, tolls & other', value: c.airportFees + c.parking + c.tolls + c.otherExpenses, className: 'c-fees' },
    { label: 'Wear & overhead reserve', value: c.wear, className: 'c-wear' },
    { label: 'Operating profit', value: Math.max(r.operatingProfit, 0), className: 'c-profit' },
  ];
}

export function mileSegments(r: TripResult): MileSegment[] {
  const d = r.distance;
  if (d.overridden) {
    return [
      { label: 'Paid miles', miles: d.paid, paid: true },
      { label: 'Empty miles', miles: d.empty, paid: false },
    ];
  }
  return [
    { label: 'To pickup (empty)', miles: d.toPickup, paid: false },
    { label: 'With passenger', miles: d.withPassenger, paid: true },
    { label: 'Paid return', miles: d.returnPaid, paid: true },
    { label: 'Empty / dead', miles: d.returnEmpty, paid: false },
  ];
}

function Row({ label, value, strong, sub, negative }: { label: string; value: string; strong?: boolean; sub?: boolean; negative?: boolean }) {
  return (
    <tr className={`${strong ? 'strong' : ''} ${sub ? 'sub' : ''}`}>
      <th scope="row">{label}</th>
      <td className={negative ? 'neg' : ''}>{value}</td>
    </tr>
  );
}

export function EnergyDetail({ r }: { r: TripResult }) {
  const e = r.energy;
  const items: ReactNode[] = [];
  if (e.kind !== 'combustion' && e.electricMiles > 0) {
    items.push(<li key="k"><b>{kwh(e.kwhConsumed)}</b> used by the car ({kwh(e.kwhBilled)} drawn from chargers incl. losses)</li>);
    if (e.weightedRatePence !== null) {
      items.push(<li key="w">Weighted average price <b>{pence(e.weightedRatePence, 'pence', 2)}/kWh</b>
        {e.allInPencePerKwh !== null && Math.abs(e.allInPencePerKwh - e.weightedRatePence) > 0.05 ? ` (${pence(e.allInPencePerKwh, 'pence', 2)} with session fees)` : ''}</li>);
    }
    if (e.batteryPctUsed !== null) {
      items.push(<li key="b">About <b>{pct(e.batteryPctUsed, 0)}</b> of the {kwh(e.usableBatteryKwh)} usable battery</li>);
    }
    items.push(
      <li key="t">
        {e.chargingMinutes !== null
          ? <>Charging time at the rated power: <b>{duration(e.chargingMinutes)}</b> (real sessions taper, so allow longer)</>
          : <span className="muted">Charging time: add each charger&apos;s power (kW) in Setup → Charging to see it.</span>}
      </li>,
    );
  }
  if (e.kind !== 'ev' && e.fuelMiles > 0) {
    items.push(<li key="f"><b>{e.litres.toFixed(2)} litres</b> of fuel for {miles(e.fuelMiles)} at {e.mpg} MPG, {e.fuelPricePence}p/litre</li>);
  }
  if (items.length === 0) return null;
  return <ul className="detail-list">{items}</ul>;
}

export function ResultCard({
  r, onSave, saved, saveLabel = 'Save this calculation',
}: {
  r: TripResult;
  onSave: (note: string) => void;
  saved: boolean;
  saveLabel?: string;
}) {
  const [note, setNote] = useState('');
  const m = r.metrics;
  const rev = r.revenue;
  const c = r.costs;
  const loss = r.operatingProfit < 0;

  return (
    <Card tone="dark" id="result">
      <div className="result-head" aria-live="polite">
        <div>
          <p className="eyebrow">Operating profit</p>
          <p className={`big ${loss ? 'neg' : ''}`}>{gbp(r.operatingProfit)}</p>
          <p className="muted-light">of {gbp(rev.total)} revenue{m.marginPct !== null ? ` · ${pct(m.marginPct, 0)} kept` : ''}</p>
        </div>
        <dl className="kpis">
          <div><dt>Per hour</dt><dd className={m.profitPerHour !== null && m.profitPerHour < 0 ? 'neg' : ''}>{gbp(m.profitPerHour)}</dd></div>
          <div><dt>Per mile</dt><dd>{gbp(m.profitPerMile)}</dd></div>
        </dl>
      </div>

      {r.warnings.length > 0 && (
        <div className="warnings">
          {r.warnings.map((w) => <Notice key={w} kind="warn">{w}</Notice>)}
        </div>
      )}

      <h3>Where the revenue went</h3>
      <MoneyBar segments={moneySegments(r)} revenue={Math.max(rev.total, c.total)} />
      {loss && <Notice kind="bad">Costs are higher than revenue on this job: a loss of {gbp(-r.operatingProfit)}.</Notice>}

      <h3>All miles, not just passenger miles</h3>
      <MilesBar segments={mileSegments(r)} />
      <p className="sub-note">
        {miles(r.distance.total)} driven{r.distance.emptySharePct !== null && r.distance.empty > 0 ? `, ${miles(r.distance.empty)} empty (${pct(r.distance.emptySharePct, 0)})` : ''}
        {' · '}{duration(r.time.totalMinutes)}{r.time.estimated ? ' (partly estimated)' : ''}
      </p>

      <table className="ledger">
        <caption className="sr-only">Revenue and cost breakdown</caption>
        <tbody>
          <Row label="Fare(s)" value={gbp(rev.fare)} />
          {rev.extras > 0 && <Row label="Extras paid by customer" value={gbp(rev.extras)} sub />}
          {rev.passedOnFees > 0 && <Row label="Airport fee added to fare" value={gbp(rev.passedOnFees)} sub />}
          {rev.tips > 0 && <Row label="Tips" value={gbp(rev.tips)} sub />}
          {rev.bonuses > 0 && <Row label="Promotions & bonuses" value={gbp(rev.bonuses)} sub />}
          <Row label="Revenue" value={gbp(rev.total)} strong />
          {c.platformFees > 0 && <Row label="Platform fee" value={`−${gbp(c.platformFees)}`} sub />}
          <Row label={r.energy.kind === 'combustion' ? 'Fuel' : r.energy.kind === 'phev' ? 'Electricity & fuel' : 'Electricity'} value={c.energy > 0 ? `−${gbp(c.energy)}` : gbp(0)} sub />
          {c.airportFees > 0 && <Row label="Airport fees" value={`−${gbp(c.airportFees)}`} sub />}
          {c.parking > 0 && <Row label="Parking" value={`−${gbp(c.parking)}`} sub />}
          {c.tolls > 0 && <Row label="Tolls" value={`−${gbp(c.tolls)}`} sub />}
          {c.otherExpenses > 0 && <Row label="Other expenses" value={`−${gbp(c.otherExpenses)}`} sub />}
          {r.wear.lines.filter((l) => l.cost > 0).map((l) => (
            <Row key={l.key} label={l.label} value={`−${gbp(l.cost)}`} sub />
          ))}
          <Row label="Total costs" value={c.total > 0 ? `−${gbp(c.total)}` : gbp(0)} strong />
          <Row label="Operating profit" value={gbp(r.operatingProfit)} strong negative={loss} />
        </tbody>
      </table>

      <dl className="mini-stats">
        <div><dt>Revenue per mile</dt><dd>{gbp(m.revenuePerMile)}</dd></div>
        <div><dt>Operating cost per mile</dt><dd>{m.operatingCostPerMile === null ? '—' : pence(m.operatingCostPerMile)}</dd></div>
        <div><dt>Running cost per mile</dt><dd>{m.runningCostPerMile === null ? '—' : pence(m.runningCostPerMile)}</dd></div>
      </dl>

      <EnergyDetail r={r} />

      <p className="fineprint">
        Operating profit is revenue minus the costs shown here. It is <b>not</b> take-home pay: it is before
        income tax, National Insurance, and any costs you haven&apos;t switched on in your vehicle settings.
      </p>

      <Fold title="Show workings">
        <ol className="workings">{r.workings.map((w, i) => <li key={i}>{w}</li>)}</ol>
      </Fold>

      <div className="save-row">
        <input type="text" aria-label="Note for the saved calculation (optional)" placeholder="Note (optional)" value={note}
          onChange={(e) => setNote(e.target.value)} />
        <button type="button" className="btn btn-light" onClick={() => onSave(note)}>{saved ? 'Saved ✓ – save again' : saveLabel}</button>
      </div>
    </Card>
  );
}

/** Slim summary pinned above the tab bar on phones while editing a job. */
export function MiniResult({ r }: { r: TripResult }) {
  return (
    <a className="miniresult" href="#result" aria-label="Jump to full result">
      <span>Profit <b className={r.operatingProfit < 0 ? 'neg' : ''}>{gbp(r.operatingProfit)}</b></span>
      <span><b>{gbp(r.metrics.profitPerHour)}</b>/h</span>
      <span><b>{gbp(r.metrics.profitPerMile)}</b>/mi</span>
      <span aria-hidden="true">↓</span>
    </a>
  );
}
