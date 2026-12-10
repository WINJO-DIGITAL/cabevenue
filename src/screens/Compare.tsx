import { useMemo, useState } from 'react';
import { airportBreakEven, returnFareEffect, uberHourlyNeeded } from '../engine/breakeven';
import { compareSummaries } from '../engine/compare';
import type { Comparison } from '../engine/compare';
import { calcAirportJob, calcUberJob } from '../engine/trip';
import type { Summary } from '../engine/types';
import { applyWhatIf, isWhatIfActive, NO_WHAT_IF } from '../engine/whatif';
import type { WhatIf } from '../engine/whatif';
import { duration, gbp, gbpSigned, miles, pct } from '../lib/format';
import { exampleAirportInput, exampleUberInput } from '../data/defaults';
import { useEngineContext, useStore } from '../store/StoreProvider';
import { Card, Chip, Fold, Notice } from '../ui/blocks';
import { NumField, OptNumField, SelectField, SliderField } from '../ui/fields';
import type { Go } from './nav';

const AIRPORT = 'Airport job';
const UBER = 'Uber';

function verdict(cmp: Comparison, a: Summary, b: Summary): { headline: string; detail: string } {
  const h = cmp.perHour;
  let headline: string;
  if (h.winner === 'none' || a.perHour === null || b.perHour === null) {
    headline = 'Add time and miles to both jobs to compare them per hour.';
  } else if (h.winner === 'tie') {
    headline = `${AIRPORT} and ${UBER} pay about the same per hour (${gbp(a.perHour)}).`;
  } else {
    const aWins = h.winner === 'a';
    const better = aWins ? a.perHour : b.perHour;
    const worse = aWins ? b.perHour : a.perHour;
    const more = worse !== 0 ? ` (${pct(((better - worse) / Math.abs(worse)) * 100, 0)} more)` : '';
    headline = `${aWins ? AIRPORT : UBER} pays ${gbp(better - worse)} more per hour than ${aWins ? UBER : AIRPORT}${more}.`;
  }

  const t = cmp.profit;
  let detail = '';
  if (t.winner === 'a' || t.winner === 'b') {
    const bigger = t.winner === 'a' ? AIRPORT : UBER;
    detail = `${bigger} earns ${gbp(Math.abs(t.diff ?? 0))} more in total, but they take different amounts of time (${duration(a.minutes)} vs ${duration(b.minutes)}), so per hour is the fair comparison.`;
  } else if (t.winner === 'tie') detail = 'Total profit is the same.';
  return { headline, detail };
}

function HourBars({ a, b }: { a: Summary; b: Summary }) {
  const rows = [
    { label: AIRPORT, v: a.perHour, cls: 'airport' },
    { label: UBER, v: b.perHour, cls: 'uber' },
  ];
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.v ?? 0)));
  return (
    <div className="hourbars" role="img" aria-label={`Profit per hour: ${rows.map((r) => `${r.label} ${gbp(r.v)}`).join(', ')}`}>
      {rows.map((r) => (
        <div className="hb-row" key={r.label}>
          <span className="hb-label">{r.label}</span>
          <span className="hb-track">
            <span className={`hb-bar ${r.cls} ${r.v !== null && r.v < 0 ? 'neg' : ''}`} style={{ width: `${(Math.abs(r.v ?? 0) / max) * 100}%` }} />
          </span>
          <span className="hb-val">{gbp(r.v)}<small>/h</small></span>
        </div>
      ))}
    </div>
  );
}

function Best({ show }: { show: boolean }) {
  return show ? <span className="best" aria-label="best">▲</span> : null;
}

export function CompareScreen({ go }: { go: Go }) {
  const { state, update } = useStore();
  const ctx = useEngineContext();
  const { airport, uber } = state.drafts;
  const w = state.whatIf;
  const setW = (patch: Partial<WhatIf>) => update((s) => ({ ...s, whatIf: { ...s.whatIf, ...patch } }));

  const airportBase = useMemo(() => calcAirportJob(airport, ctx), [airport, ctx]);
  const uberBase = useMemo(() => calcUberJob(uber, ctx), [uber, ctx]);
  const outcome = useMemo(() => applyWhatIf(airport, uber, w, ctx), [airport, uber, w, ctx]);
  const cmp = useMemo(() => compareSummaries(outcome.airport, outcome.uber), [outcome]);
  const active = isWhatIfActive(w);
  const hasData = airport.passengerFare > 0 || uber.netPayout > 0 || uber.grossFare > 0;
  const a = outcome.airport;
  const b = outcome.uber;
  const v = verdict(cmp, a, b);
  const electric = ctx.vehicle.type === 'ev' || ctx.vehicle.type === 'phev';

  const uberNetPerHour = uberBase.time.hours > 0 ? (uberBase.revenue.total - uberBase.costs.platformFees) / uberBase.time.hours : 0;
  const emptyMilesBase = airport.returnEmptyMiles > 0 ? airport.returnEmptyMiles : airport.milesWithPassenger;
  const mixValue = w.chargeMix === null ? 'asis' : (Object.keys(w.chargeMix).length === 1 && Object.values(w.chargeMix)[0] === 100 ? Object.keys(w.chargeMix)[0]! : 'custom');

  // Break-even (based on the jobs as entered in Calculate)
  const target = state.settings.targetPerHour;
  const be = useMemo(() => airportBreakEven(airport, ctx, target, uberBase.metrics.profitPerHour), [airport, ctx, target, uberBase]);
  const uberNeed = useMemo(
    () => (airportBase.metrics.profitPerHour === null ? null : uberHourlyNeeded(uber, ctx, airportBase.metrics.profitPerHour)),
    [uber, ctx, airportBase],
  );
  const [retFare, setRetFare] = useState(0);
  const ret = useMemo(() => returnFareEffect(airport, ctx, retFare, undefined, target), [airport, ctx, retFare, target]);

  const row = (label: string, fa: string, fb: string, winner?: 'a' | 'b' | 'tie' | 'none') => (
    <tr>
      <th scope="row">{label}</th>
      <td>{fa}<Best show={winner === 'a'} /></td>
      <td>{fb}<Best show={winner === 'b'} /></td>
    </tr>
  );

  return (
    <div className="screen">
      <header className="screen-head">
        <h1>Compare</h1>
        <p className="lede">Which option actually makes you the most money for the time you&apos;re working?</p>
      </header>

      {!hasData ? (
        <Card>
          <p>Enter an airport job and an Uber job (or shift) in <b>Calculate</b>, then compare them here.</p>
          <div className="actions">
            <button type="button" className="btn" onClick={() => go('calc', 'airport')}>Enter airport job</button>
            <button type="button" className="btn" onClick={() => go('calc', 'uber')}>Enter Uber job</button>
            <button type="button" className="btn btn-quiet"
              onClick={() => update((s) => ({ ...s, drafts: { airport: exampleAirportInput(), uber: exampleUberInput() } }))}>
              Load worked example
            </button>
          </div>
          <p className="hint">The example is the brief&apos;s: airport £95, 125 miles, 2h 20m vs an Uber shift paying £140 over 150 miles and 5 hours. It isn&apos;t real earnings.</p>
        </Card>
      ) : (
        <>
          {active && (
            <Notice kind="info">
              What-if is active, so these figures differ from the jobs as entered.{' '}
              <button type="button" className="link" onClick={() => update((s) => ({ ...s, whatIf: { ...NO_WHAT_IF } }))}>Reset what-if</button>
            </Notice>
          )}
          <Card tone="dark">
            <p className="eyebrow">Per hour of your time</p>
            <p className="verdict" aria-live="polite">{v.headline}</p>
            <HourBars a={a} b={b} />
            {v.detail && <p className="muted-light">{v.detail}</p>}
            {cmp.equalTime && cmp.equalTime.bProfit !== null && (
              <p className="muted-light">
                In the airport job&apos;s {duration(a.minutes)}, Uber at its own rate would earn {gbp(cmp.equalTime.bProfit)} versus {gbp(a.profit)} from the airport job
                ({gbpSigned(cmp.equalTime.diff)} for the airport job).
              </p>
            )}
          </Card>

          <Card title="Side by side">
            <table className="compare">
              <thead>
                <tr><th scope="col"><span className="sr-only">Measure</span></th><th scope="col">{AIRPORT}</th><th scope="col">{UBER}</th></tr>
              </thead>
              <tbody>
                {row('Revenue', gbp(a.revenue), gbp(b.revenue))}
                {row('Total miles', miles(a.miles), miles(b.miles))}
                {row('…of which empty', miles(a.emptyMiles), miles(b.emptyMiles))}
                {row('Time', duration(a.minutes), duration(b.minutes))}
                {row('Energy / fuel', gbp(a.energyCost), gbp(b.energyCost))}
                {row('Platform & airport fees', gbp(a.platformFees + a.airportFees + a.parking + a.tolls + a.otherExpenses), gbp(b.platformFees + b.airportFees + b.parking + b.tolls + b.otherExpenses))}
                {row('Wear & overhead', gbp(a.wearCost), gbp(b.wearCost))}
                {row('Operating profit', gbp(a.profit), gbp(b.profit), cmp.profit.winner)}
                {row('Profit per hour', gbp(a.perHour), gbp(b.perHour), cmp.perHour.winner)}
                {row('Profit per mile', gbp(a.perMile), gbp(b.perMile), cmp.perMile.winner)}
              </tbody>
            </table>
            <p className="hint">▲ marks the better figure. Operating profit is before tax and NI.</p>
            <div className="actions">
              <button type="button" className="btn btn-quiet" onClick={() => go('calc', 'airport')}>Edit airport job</button>
              <button type="button" className="btn btn-quiet" onClick={() => go('calc', 'uber')}>Edit Uber job</button>
            </div>
          </Card>

          <Card title="What if?" aside={active ? <Chip tone="warn">active</Chip> : undefined}>
            <p className="hint">Slide anything to see the comparison change. Nothing here is saved to your jobs.</p>
            <SliderField label="Airport fare" prefix="£" base={airport.passengerFare} override={w.airportFare} min={0} max={Math.max(300, airport.passengerFare * 2)} step={1}
              onChange={(v2) => setW({ airportFare: v2 })} />
            <SliderField label="Dead (empty) return miles" unit="mi" base={emptyMilesBase} override={w.deadMiles} min={0} max={300} step={1}
              onChange={(v2) => setW({ deadMiles: v2 })}
              hint="Replaces the empty return distance and rebuilds the job from its legs." />
            <div className="field slider">
              <div className="slider-head">
                <label htmlFor="retprob">Chance of a paid return booking</label>
                {w.returnProbabilityPct > 0 ? (
                  <button type="button" className="link" onClick={() => setW({ returnProbabilityPct: 0 })}>reset</button>
                ) : <span className="tag muted">none assumed</span>}
              </div>
              <input id="retprob" type="range" min={0} max={100} step={5} value={w.returnProbabilityPct}
                onChange={(e) => setW({ returnProbabilityPct: Number(e.target.value) })} />
              <p className="slider-readout">{w.returnProbabilityPct}%</p>
              {w.returnProbabilityPct > 0 && (
                <OptNumField label="Fare of that return booking" prefix="£" value={w.returnFare} onChange={(v2) => setW({ returnFare: v2 })}
                  placeholder={String(airport.returnFare || airport.passengerFare)} assumption
                  hint="The airport job becomes the average of a paid-return outcome and an empty-return outcome." />
              )}
            </div>
            <SliderField label="Uber net earnings per hour" prefix="£" unit="/h" base={Math.round(uberNetPerHour * 100) / 100} override={w.uberNetPerHour} min={0} max={80} step={0.5}
              onChange={(v2) => setW({ uberNetPerHour: v2 })}
              hint="After Uber's fee, including tips/promotions, before your running costs. Replaces the Uber payout you entered. These are your figures to try, not a forecast." />
            {electric && (
              <SelectField label="Charging tariff for both jobs" value={mixValue}
                options={[
                  { value: 'asis', label: 'As set on the vehicle / job' },
                  ...state.tariffs.map((t) => ({ value: t.id, label: `100% ${t.name} (${t.ratePence}p/kWh)` })),
                  ...(mixValue === 'custom' ? [{ value: 'custom', label: 'Custom mix' }] : []),
                ]}
                onChange={(id) => { if (id === 'asis') setW({ chargeMix: null }); else if (id !== 'custom') setW({ chargeMix: { [id]: 100 } }); }} />
            )}
            {outcome.notes.map((n) => <Notice key={n} kind="info">{n}</Notice>)}
            {active && <button type="button" className="btn btn-quiet" onClick={() => update((s) => ({ ...s, whatIf: { ...NO_WHAT_IF } }))}>Reset all what-ifs</button>}
          </Card>
        </>
      )}

      <Card title="Break-even">
        <p className="hint">Based on the airport and Uber jobs as entered in Calculate, using the same calculation engine.</p>
        <NumField label="Target profit per hour" prefix="£" assumption value={target}
          onChange={(v2) => update((s) => ({ ...s, settings: { ...s.settings, targetPerHour: v2 } }))}
          hint="Your own target. It is saved and reused." />
        {be.hours <= 0 ? (
          <Notice kind="info">Enter the airport job&apos;s miles and time in Calculate to see break-even fares.</Notice>
        ) : (
          <dl className="be-list">
            <div><dt>Minimum fare to cover all operating costs</dt><dd>{gbp(be.minFareToCoverCosts)}<small>profit £0 · now {gbp(airport.passengerFare)}</small></dd></div>
            <div><dt>Minimum fare for {gbp(target)}/hour</dt><dd>{gbp(be.minFareForTarget)}<small>{be.minFareForTarget !== null && airport.passengerFare >= be.minFareForTarget ? 'you meet this' : 'below target at your current fare'}</small></dd></div>
            {uberBase.metrics.profitPerHour !== null && (
              <div><dt>Fare to match your Uber ({gbp(uberBase.metrics.profitPerHour)}/h)</dt><dd>{gbp(be.minFareToMatchUber)}</dd></div>
            )}
            <div>
              <dt>Maximum empty return miles for {gbp(target)}/hour</dt>
              <dd>
                {be.deadMiles.notAchievable ? 'Not achievable' : be.deadMiles.unlimited ? 'No practical limit' : miles(be.deadMiles.miles)}
                <small>{be.deadMiles.notAchievable ? 'even with no empty miles, this fare is under target' : `empty miles now: ${miles(airportBase.distance.empty)}`}</small>
              </dd>
            </div>
            {uberNeed && (
              <div>
                <dt>Uber net earnings needed per hour to beat this airport job</dt>
                <dd>{gbp(uberNeed.netPerHour)}/h<small>
                  {uberNeed.grossPerHour !== null ? `≈ ${gbp(uberNeed.grossPerHour)}/h in gross fares at your fee · ` : ''}your Uber is {gbp(uberNetPerHour)}/h net · includes {gbp(uberNeed.runningCostPerHour)}/h running costs
                </small></dd>
              </div>
            )}
          </dl>
        )}
        <Fold title="Effect of securing a return fare" open>
          <NumField label="If I get a paid return booking of" prefix="£" value={retFare} onChange={setRetFare}
            hint="Return trip over the same miles as the outbound journey (change the legs in Calculate for something different)." />
          {be.hours > 0 && (
            <dl className="be-list">
              <div><dt>Profit: empty return → paid return</dt><dd>{gbp(ret.empty.profit)} → {gbp(ret.paid.profit)}<small>{gbpSigned(ret.deltaProfit)}</small></dd></div>
              <div><dt>Per hour</dt><dd>{gbp(ret.empty.perHour)} → {gbp(ret.paid.perHour)}<small>{gbpSigned(ret.deltaPerHour)}/h</small></dd></div>
              <div><dt>Return fare needed for {gbp(target)}/hour overall</dt><dd>{gbp(ret.returnFareForTarget)}</dd></div>
            </dl>
          )}
        </Fold>
      </Card>
    </div>
  );
}
