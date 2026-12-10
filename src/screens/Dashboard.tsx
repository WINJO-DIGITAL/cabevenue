import { useMemo } from 'react';
import { exampleAirportInput, exampleUberInput } from '../data/defaults';
import { compareSummaries } from '../engine/compare';
import { calcAirportJob, calcUberJob, summarise } from '../engine/trip';
import { todayISO } from '../lib/dates';
import { dateLabel, duration, gbp, miles } from '../lib/format';
import { totalsOf } from '../lib/history';
import type { SavedJob } from '../lib/history';
import { useActiveVehicle, useEngineContext, useStore } from '../store/StoreProvider';
import { Card } from '../ui/blocks';
import { NumField } from '../ui/fields';
import type { Go } from './nav';

export const KIND_LABEL: Record<SavedJob['kind'], string> = {
  airport: 'Airport',
  uber_trip: 'Uber trip',
  uber_shift: 'Uber shift',
};

export function JobRow({ job, onDelete }: { job: SavedJob; onDelete?: () => void }) {
  return (
    <li className="job">
      <div className="job-main">
        <p className="job-title"><span className={`kind kind-${job.kind}`}>{KIND_LABEL[job.kind]}</span> {job.label}</p>
        <p className="job-meta">
          {dateLabel(job.date)} · {miles(job.miles)} · {duration(job.minutes)} · {job.vehicleName || 'vehicle'}
          {job.note ? ` · ${job.note}` : ''}
        </p>
      </div>
      <div className="job-nums">
        <p className={`job-profit ${job.profit < 0 ? 'neg' : ''}`}>{gbp(job.profit)}</p>
        <p className="job-meta">{gbp(job.perHour)}/h · fare {gbp(job.fare)}</p>
      </div>
      {onDelete && (
        <button type="button" className="icon-btn" aria-label={`Delete saved ${KIND_LABEL[job.kind]} on ${dateLabel(job.date)}`}
          onClick={() => { if (window.confirm('Delete this saved calculation?')) onDelete(); }}>✕</button>
      )}
    </li>
  );
}

export function DashboardScreen({ go }: { go: Go }) {
  const { state, update } = useStore();
  const ctx = useEngineContext();
  const vehicle = useActiveVehicle();
  const today = todayISO();
  const { airport, uber } = state.drafts;

  const todays = state.history.filter((j) => j.date === today);
  const t = totalsOf(todays);
  const tally = state.todayEarnings.date === today ? state.todayEarnings.amount : 0;

  const a = useMemo(() => summarise(calcAirportJob(airport, ctx)), [airport, ctx]);
  const b = useMemo(() => summarise(calcUberJob(uber, ctx)), [uber, ctx]);
  const hasAirport = airport.passengerFare > 0 && a.hours > 0;
  const hasUber = (uber.netPayout > 0 || uber.grossFare > 0) && b.hours > 0;
  const cmp = compareSummaries(a, b);
  const recent = [...state.history].sort((x, y) => y.savedAt.localeCompare(x.savedAt)).slice(0, 5);

  return (
    <div className="screen">
      <header className="screen-head hero">
        <p className="eyebrow">Cabevenue</p>
        <h1>What&apos;s your time actually worth?</h1>
        <p className="lede">Profit per hour and per mile, after fuel or charging, fees and the miles you drive empty.</p>
        <button type="button" className="btn btn-primary btn-xl" onClick={() => go('calc')}>Calculate a new job</button>
        <p className="vehicle-line">Vehicle: <b>{vehicle.name}</b> · <button type="button" className="link" onClick={() => go('setup')}>change</button></p>
      </header>

      <Card title="Today" aside={<span className="muted">{dateLabel(today)}</span>}>
        <NumField label="Earnings so far today (your own tally)" prefix="£" value={tally}
          onChange={(v) => update((s) => ({ ...s, todayEarnings: { date: today, amount: v } }))}
          hint="Optional. Typed by you – it isn't used in any calculation." />
        {todays.length === 0 ? (
          <p className="empty">Save a calculation and today&apos;s estimated profit, £/hour and £/mile appear here. Nothing is shown until you have real figures.</p>
        ) : (
          <dl className="kpi-row">
            <div><dt>Est. operating profit</dt><dd>{gbp(t.profit)}</dd></div>
            <div><dt>Per hour</dt><dd>{gbp(t.perHour)}</dd></div>
            <div><dt>Per mile</dt><dd>{gbp(t.perMile)}</dd></div>
            <div><dt>Jobs · miles · time</dt><dd className="small">{t.count} · {miles(t.miles)} · {duration(t.hours * 60)}</dd></div>
          </dl>
        )}
      </Card>

      <Card title="Airport job vs Uber">
        {hasAirport && hasUber ? (
          <>
            <div className="duel">
              <div className={cmp.perHour.winner === 'a' ? 'win' : ''}>
                <p className="duel-name">Airport job</p>
                <p className="duel-num">{gbp(a.perHour)}<small>/h</small></p>
                <p className="muted">{gbp(a.profit)} profit · {duration(a.minutes)}</p>
              </div>
              <div className={cmp.perHour.winner === 'b' ? 'win' : ''}>
                <p className="duel-name">Uber</p>
                <p className="duel-num">{gbp(b.perHour)}<small>/h</small></p>
                <p className="muted">{gbp(b.profit)} profit · {duration(b.minutes)}</p>
              </div>
            </div>
            <button type="button" className="btn" onClick={() => go('compare')}>Full comparison & what-ifs</button>
          </>
        ) : (
          <>
            <p className="empty">Enter an airport job and an Uber job or shift to see them side by side.</p>
            <div className="actions">
              <button type="button" className="btn" onClick={() => go('calc', 'airport')}>Airport job</button>
              <button type="button" className="btn" onClick={() => go('calc', 'uber')}>Uber job</button>
              <button type="button" className="btn btn-quiet" onClick={() => update((s) => ({ ...s, drafts: { airport: exampleAirportInput(), uber: exampleUberInput() } }))}>Load worked example</button>
            </div>
          </>
        )}
      </Card>

      <Card title="Recent calculations" aside={recent.length > 0 ? <button type="button" className="link" onClick={() => go('history')}>All history</button> : undefined}>
        {recent.length === 0 ? (
          <p className="empty">Nothing saved yet. Use “Save this calculation” on a result.</p>
        ) : (
          <ul className="jobs">{recent.map((j) => <JobRow key={j.id} job={j} />)}</ul>
        )}
      </Card>
    </div>
  );
}
