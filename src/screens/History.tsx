import { useState } from 'react';
import { todayISO, weekStart } from '../lib/dates';
import { dateLabel, duration, gbp, miles } from '../lib/format';
import { filterJobs, totalsOf, weeklyRows } from '../lib/history';
import type { JobFilter, ManualWeek } from '../lib/history';
import { uid, useStore } from '../store/StoreProvider';
import { Card } from '../ui/blocks';
import { NumField, SelectField, Segmented, TextField } from '../ui/fields';
import { JobRow } from './Dashboard';

export function HistoryScreen() {
  const { state, update } = useStore();
  const today = todayISO();
  const [view, setView] = useState<'jobs' | 'weeks'>('jobs');
  const [filter, setFilter] = useState<JobFilter>({ kind: 'all', vehicleId: 'all', period: '30d' });
  const jobs = filterJobs(state.history, filter, today);
  const totals = totalsOf(jobs);
  const weeks = weeklyRows(state.history, state.manualWeeks);

  const [draft, setDraft] = useState<Omit<ManualWeek, 'id'>>({ weekStart: weekStart(today), revenue: 0, operatingProfit: 0, miles: 0, hours: 0 });
  const addWeek = () => {
    if (draft.revenue <= 0 && draft.operatingProfit === 0 && draft.hours <= 0 && draft.miles <= 0) return;
    update((s) => ({ ...s, manualWeeks: [...s.manualWeeks, { ...draft, weekStart: weekStart(draft.weekStart), id: uid('wk') }] }));
    setDraft({ ...draft, revenue: 0, operatingProfit: 0, miles: 0, hours: 0 });
  };

  return (
    <div className="screen">
      <header className="screen-head">
        <h1>History</h1>
        <Segmented label="View" value={view} onChange={setView} options={[{ value: 'jobs', label: 'Saved jobs' }, { value: 'weeks', label: 'Weekly totals' }]} />
      </header>

      {view === 'jobs' ? (
        <>
          <Card>
            <div className="filters">
              <SelectField label="Type" value={filter.kind} onChange={(kind) => setFilter({ ...filter, kind })}
                options={[{ value: 'all', label: 'All types' }, { value: 'airport', label: 'Airport' }, { value: 'uber_trip', label: 'Uber trips' }, { value: 'uber_shift', label: 'Uber shifts' }]} />
              <SelectField label="Vehicle" value={filter.vehicleId} onChange={(vehicleId) => setFilter({ ...filter, vehicleId })}
                options={[{ value: 'all', label: 'All vehicles' }, ...state.vehicles.map((v) => ({ value: v.id, label: v.name }))]} />
              <SelectField label="Period" value={filter.period} onChange={(period) => setFilter({ ...filter, period })}
                options={[{ value: '7d', label: 'Last 7 days' }, { value: '30d', label: 'Last 30 days' }, { value: 'all', label: 'All time' }]} />
            </div>
          </Card>
          {jobs.length > 0 && (
            <Card tone="dark">
              <dl className="kpi-row">
                <div><dt>{totals.count} job{totals.count === 1 ? '' : 's'}</dt><dd>{gbp(totals.profit)}</dd></div>
                <div><dt>Avg per hour</dt><dd>{gbp(totals.perHour)}</dd></div>
                <div><dt>Avg per mile</dt><dd>{gbp(totals.perMile)}</dd></div>
                <div><dt>Miles · time</dt><dd className="small">{miles(totals.miles)} · {duration(totals.hours * 60)}</dd></div>
              </dl>
              <p className="muted-light">Operating profit before tax. Revenue {gbp(totals.revenue)}.</p>
            </Card>
          )}
          <Card>
            {jobs.length === 0 ? (
              <p className="empty">{state.history.length === 0 ? 'No saved calculations yet.' : 'Nothing matches these filters.'}</p>
            ) : (
              <ul className="jobs">
                {jobs.map((j) => (
                  <JobRow key={j.id} job={j} onDelete={() => update((s) => ({ ...s, history: s.history.filter((x) => x.id !== j.id) }))} />
                ))}
              </ul>
            )}
          </Card>
        </>
      ) : (
        <>
          <Card title="Add weekly totals by hand (optional)">
            <p className="hint">For weeks you tracked outside the calculator. These are your own figures.</p>
            <TextField label="Week containing" type="date" value={draft.weekStart} onChange={(v) => setDraft({ ...draft, weekStart: v || draft.weekStart })} />
            <div className="two">
              <NumField label="Revenue" prefix="£" value={draft.revenue} onChange={(v) => setDraft({ ...draft, revenue: v })} />
              <NumField label="Operating profit" prefix="£" allowNegative value={draft.operatingProfit} onChange={(v) => setDraft({ ...draft, operatingProfit: v })} />
              <NumField label="Miles" unit="mi" value={draft.miles} onChange={(v) => setDraft({ ...draft, miles: v })} />
              <NumField label="Hours" unit="h" value={draft.hours} onChange={(v) => setDraft({ ...draft, hours: v })} />
            </div>
            <button type="button" className="btn" onClick={addWeek}>Add week</button>
          </Card>
          <Card title="Weeks (Monday start)">
            {weeks.length === 0 ? <p className="empty">No weeks yet.</p> : (
              <ul className="jobs">
                {weeks.map((w) => (
                  <li className="job" key={w.weekStart}>
                    <div className="job-main">
                      <p className="job-title">Week of {dateLabel(w.weekStart)}</p>
                      <p className="job-meta">
                        {w.jobs} saved job{w.jobs === 1 ? '' : 's'}{w.manual.length > 0 ? ` + ${w.manual.length} manual entr${w.manual.length === 1 ? 'y' : 'ies'}` : ''}
                        {' · '}revenue {gbp(w.totals.revenue)} · {miles(w.totals.miles)} · {duration(w.totals.hours * 60)}
                      </p>
                    </div>
                    <div className="job-nums">
                      <p className={`job-profit ${w.totals.profit < 0 ? 'neg' : ''}`}>{gbp(w.totals.profit)}</p>
                      <p className="job-meta">{gbp(w.totals.perHour)}/h avg</p>
                    </div>
                    {w.manual.length > 0 && (
                      <button type="button" className="icon-btn" aria-label={`Remove manual totals for week of ${dateLabel(w.weekStart)}`}
                        onClick={() => { if (window.confirm('Remove the manual entries for this week?')) update((s) => ({ ...s, manualWeeks: s.manualWeeks.filter((m) => weekStart(m.weekStart) !== w.weekStart) })); }}>✕</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
