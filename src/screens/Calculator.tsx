import { useMemo, useState } from 'react';
import { exampleAirportInput, exampleUberInput } from '../data/defaults';
import type { AirportPreset } from '../data/defaults';
import { calcAirportJob, calcUberJob } from '../engine/trip';
import { effectiveMilesPerKwh } from '../engine/energy';
import type { AirportJobInput, ReturnScenario, TripResult, UberFeeMode, UberInput, Vehicle } from '../engine/types';
import { feeStatus } from '../lib/airports';
import { todayISO } from '../lib/dates';
import { isRoutingConfigured, lookupRoute } from '../lib/routing';
import type { SavedJob } from '../lib/history';
import { uid, useActiveVehicle, useEngineContext, useStore } from '../store/StoreProvider';
import { Card, ChargeMixEditor, Chip, Fold, Notice } from '../ui/blocks';
import { DurationField, NumField, OptNumField, SelectField, Segmented, TextField, Toggle } from '../ui/fields';
import { MiniResult, ResultCard } from '../ui/ResultCard';

import type { CalcKind } from './nav';
export type { CalcKind };

function vehicleSummary(v: Vehicle): string {
  const bits: string[] = [];
  if (v.type === 'ev' || v.type === 'phev') {
    const eff = effectiveMilesPerKwh(v);
    bits.push(eff ? `${eff.toFixed(2)} mi/kWh` : 'no efficiency set');
  }
  if (v.type !== 'ev') bits.push(v.mpg > 0 ? `${v.mpg} MPG` : 'no MPG set');
  if (v.type === 'phev') bits.push(`${v.electricSharePct}% electric`);
  const label = { ev: 'Electric', petrol: 'Petrol', diesel: 'Diesel', hybrid: 'Hybrid', phev: 'Plug-in hybrid' }[v.type];
  return `${label} · ${bits.join(' · ')}`;
}

function VehicleBar({ goSetup }: { goSetup: () => void }) {
  const { state, update } = useStore();
  const v = useActiveVehicle();
  return (
    <div className="vehiclebar">
      <SelectField
        label="Vehicle"
        value={v.id}
        options={state.vehicles.map((x) => ({ value: x.id, label: `${x.name}${x.year ? ` (${x.year})` : ''}` }))}
        onChange={(id) => update((s) => ({ ...s, settings: { ...s.settings, activeVehicleId: id } }))}
        hint={<>{vehicleSummary(v)} · <button type="button" className="link" onClick={goSetup}>edit vehicle</button></>}
      />
    </div>
  );
}

function useSave(r: TripResult, label: string) {
  const { update } = useStore();
  const v = useActiveVehicle();
  const [saved, setSaved] = useState(false);
  const save = (note: string) => {
    const job: SavedJob = {
      id: uid('job'),
      savedAt: new Date().toISOString(),
      date: todayISO(),
      kind: r.kind,
      label,
      note: note.trim(),
      vehicleId: v.id,
      vehicleName: v.name,
      fare: r.revenue.total,
      miles: r.distance.total,
      minutes: r.time.totalMinutes,
      profit: r.operatingProfit,
      perHour: r.metrics.profitPerHour,
    };
    update((s) => ({ ...s, history: [job, ...s.history] }));
    setSaved(true);
  };
  return { saved, save };
}

// ---------------------------------------------------------------------------
// Airport
// ---------------------------------------------------------------------------

const SCENARIOS: { value: ReturnScenario; label: string; help: string }[] = [
  { value: 'empty', label: 'Empty return', help: 'One paid journey, then you drive back with nobody on board. Every mile back is on your costs.' },
  { value: 'paid', label: 'Paid return', help: 'A second booking brings you back (e.g. a return transfer). Both directions are paid.' },
  { value: 'next_fare', label: 'Next fare', help: 'You pick up another fare at the airport, after some dead miles to the pickup point.' },
  { value: 'partial', label: 'Part-paid', help: 'Part of the way back is paid (or you drop someone en route) and the rest is empty.' },
];

function presetPatch(p: AirportPreset, cur: AirportJobInput): Partial<AirportJobInput> {
  const patch: Partial<AirportJobInput> = {
    airportId: p.id,
    airportFee: p.dropOffFee,
    parkingFee: p.parkingFee,
    destination: cur.destination.trim() ? cur.destination : p.name,
  };
  if (p.homeBaseMiles !== null) {
    patch.milesWithPassenger = p.homeBaseMiles;
    patch.returnEmptyMiles = p.typicalDeadMiles ?? p.homeBaseMiles;
  } else if (p.typicalDeadMiles !== null) {
    patch.returnEmptyMiles = p.typicalDeadMiles;
  }
  if (p.typicalJourneyMinutes !== null) patch.journeyMinutes = p.typicalJourneyMinutes;
  return patch;
}

function AirportForm({ goSetup }: { goSetup: () => void }) {
  const { state, update } = useStore();
  const ctx = useEngineContext();
  const input = state.drafts.airport;
  const vehicle = ctx.vehicle;
  const set = (patch: Partial<AirportJobInput>) =>
    update((s) => ({ ...s, drafts: { ...s.drafts, airport: { ...s.drafts.airport, ...patch } } }));

  const result = useMemo(() => calcAirportJob(input, ctx), [input, ctx]);
  const preset = state.airports.find((a) => a.id === input.airportId) ?? null;
  const fee = preset ? feeStatus(preset.feeLastVerified, todayISO()) : null;
  const label = `${input.pickup.trim() || 'Pickup'} → ${input.destination.trim() || preset?.name || 'Airport'}`;
  const { saved, save } = useSave(result, label);
  const [routeMsg, setRouteMsg] = useState<string | null>(null);
  const electric = vehicle.type === 'ev' || vehicle.type === 'phev';

  const setScenario = (sc: ReturnScenario) => {
    const patch: Partial<AirportJobInput> = { returnScenario: sc };
    if (sc === 'paid' && input.returnPaidMiles === 0) patch.returnPaidMiles = input.milesWithPassenger;
    if (sc === 'empty' && input.returnEmptyMiles === 0) patch.returnEmptyMiles = input.milesWithPassenger;
    set(patch);
  };

  const doLookup = async () => {
    setRouteMsg('Looking up…');
    try {
      const r = await lookupRoute(input.pickup, input.destination);
      set({
        milesWithPassenger: Math.round(r.miles * 10) / 10,
        journeyMinutes: r.minutes === null ? input.journeyMinutes : Math.round(r.minutes),
        returnEmptyMiles: input.returnEmptyMiles === 0 ? Math.round(r.miles * 10) / 10 : input.returnEmptyMiles,
      });
      setRouteMsg(`Found ${r.miles.toFixed(1)} miles.`);
    } catch (e) {
      setRouteMsg(e instanceof Error ? e.message : 'Lookup failed.');
    }
  };

  const sc = SCENARIOS.find((x) => x.value === input.returnScenario)!;

  return (
    <div className="calc-grid">
      <div className="calc-inputs">
        <VehicleBar goSetup={goSetup} />

        <Card title="Route">
          <SelectField
            label="Airport"
            value={input.airportId}
            options={[
              ...state.airports.map((a) => ({ value: a.id, label: a.name })),
              { value: 'other', label: 'Other / not listed' },
            ]}
            onChange={(id) => {
              const p = state.airports.find((a) => a.id === id);
              set(p ? presetPatch(p, input) : { airportId: 'other' });
            }}
            hint={preset ? 'Choosing an airport fills its fees and typical distances from your presets (Setup → Airports).' : 'Enter the fees and miles yourself.'}
          />
          <div className="two">
            <TextField label="Pickup" value={input.pickup} placeholder="e.g. Blackpool" onChange={(v) => set({ pickup: v })} />
            <TextField label="Destination" value={input.destination} placeholder={preset?.name ?? 'Airport'} onChange={(v) => set({ destination: v })} />
          </div>
          {isRoutingConfigured() && (
            <p className="hint">
              <button type="button" className="link" onClick={doLookup}>Look up miles for this route</button> {routeMsg}
            </p>
          )}
        </Card>

        <Card title="Fare">
          <NumField big label="Passenger fare" prefix="£" value={input.passengerFare} onChange={(v) => set({ passengerFare: v })} />
          <NumField label="Extra charges paid by the customer" prefix="£" value={input.extraCharges} onChange={(v) => set({ extraCharges: v })}
            hint="Waiting charges, tolls or parking the customer reimburses, etc." />
        </Card>

        <Card title="Miles">
          <div className="two">
            <NumField label="Distance to pickup" unit="mi" value={input.milesToPickup} onChange={(v) => set({ milesToPickup: v })} />
            <NumField label="Distance with passenger" unit="mi" value={input.milesWithPassenger} onChange={(v) => set({ milesWithPassenger: v })} />
          </div>
          <p className="field-title">After the drop-off</p>
          <Segmented label="Return journey" value={input.returnScenario} options={SCENARIOS.map(({ value, label }) => ({ value, label }))}
            onChange={setScenario} compact />
          <p className="hint scenario-help">{sc.help}</p>
          {input.returnScenario === 'empty' && (
            <NumField label="Empty return distance" unit="mi" value={input.returnEmptyMiles} onChange={(v) => set({ returnEmptyMiles: v })}
              hint="Miles you drive back with no passenger (dead mileage)." />
          )}
          {input.returnScenario === 'paid' && (
            <div className="two">
              <NumField label="Return fare" prefix="£" value={input.returnFare} onChange={(v) => set({ returnFare: v })} />
              <NumField label="Return miles (paid)" unit="mi" value={input.returnPaidMiles} onChange={(v) => set({ returnPaidMiles: v })} />
            </div>
          )}
          {input.returnScenario === 'next_fare' && (
            <>
              <NumField label="Dead miles to the next pickup" unit="mi" value={input.returnEmptyMiles} onChange={(v) => set({ returnEmptyMiles: v })} />
              <div className="two">
                <NumField label="Next fare" prefix="£" value={input.returnFare} onChange={(v) => set({ returnFare: v })} />
                <NumField label="Next fare miles" unit="mi" value={input.returnPaidMiles} onChange={(v) => set({ returnPaidMiles: v })} />
              </div>
            </>
          )}
          {input.returnScenario === 'partial' && (
            <>
              <div className="two">
                <NumField label="Empty miles on the way back" unit="mi" value={input.returnEmptyMiles} onChange={(v) => set({ returnEmptyMiles: v })} />
                <NumField label="Paid miles on the way back" unit="mi" value={input.returnPaidMiles} onChange={(v) => set({ returnPaidMiles: v })} />
              </div>
              <NumField label="Fare for the paid part" prefix="£" value={input.returnFare} onChange={(v) => set({ returnFare: v })} />
            </>
          )}
        </Card>

        <Card title="Time">
          <DurationField optional label="Journey duration (with passenger)" value={input.journeyMinutes} onChange={(v) => set({ journeyMinutes: v })}
            hint={`Blank = estimated from miles at ${state.settings.avgMph} mph (change in Setup).`} />
          <NumField label="Waiting time" unit="min" value={input.waitingMinutes} onChange={(v) => set({ waitingMinutes: v })}
            hint="Time spent waiting at pickup or the airport." />
        </Card>

        <Card title="Fees & expenses">
          <NumField label="Airport drop-off fee" prefix="£" value={input.airportFee} onChange={(v) => set({ airportFee: v })} />
          {fee && preset && (
            <p className="hint fee-status">
              <Chip tone={fee.level === 'ok' ? 'ok' : fee.level === 'stale' ? 'warn' : 'bad'}>{fee.level === 'ok' ? 'Fee verified' : fee.level === 'stale' ? 'Fee may be stale' : 'Fee unverified'}</Chip>{' '}
              {fee.label}.{' '}
              {preset.feeSource && /^https?:\/\//.test(preset.feeSource) && (
                <a href={preset.feeSource} target="_blank" rel="noreferrer noopener">Airport tariff page</a>
              )}{' '}
              <button type="button" className="link" onClick={goSetup}>Update fees</button>
            </p>
          )}
          <Segmented label="Who pays the airport fee" value={input.feeHandling}
            options={[{ value: 'added_to_fare', label: 'Added to customer’s price' }, { value: 'absorbed', label: 'I absorb it' }]}
            onChange={(v) => set({ feeHandling: v })} compact />
          <p className="hint">
            {input.feeHandling === 'added_to_fare'
              ? 'The customer pays the fee on top of the fare. It is counted as revenue and as a cost, so it nets to £0.'
              : 'The fee is not charged to the customer, so it comes straight out of your profit.'}
          </p>
          <div className="two">
            <NumField label="Parking / waiting charge" prefix="£" value={input.parkingFee} onChange={(v) => set({ parkingFee: v })} />
            <NumField label="Tolls" prefix="£" value={input.tolls} onChange={(v) => set({ tolls: v })} />
          </div>
          <NumField label="Other expenses" prefix="£" value={input.otherExpenses} onChange={(v) => set({ otherExpenses: v })} />
        </Card>

        <Card>
          <Fold title="Advanced: totals and charging for this job">
            <p className="hint">Only use these if you know the actual totals; they replace the figures built from the legs above.</p>
            <div className="two">
              <OptNumField label="Actual total miles driven" unit="mi" value={input.totalMilesOverride} onChange={(v) => set({ totalMilesOverride: v })} placeholder="from legs" />
              <OptNumField label="Actual total time" unit="min" value={input.totalMinutesOverride} onChange={(v) => set({ totalMinutesOverride: v })} placeholder="from legs" />
            </div>
            {electric && <JobChargeMix mix={input.chargeMix} vehicle={vehicle} onChange={(m) => set({ chargeMix: m })} />}
          </Fold>
        </Card>

        <div className="actions">
          <button type="button" className="btn btn-quiet" onClick={() => update((s) => ({ ...s, drafts: { ...s.drafts, airport: exampleAirportInput() } }))}>
            Load worked example
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => update((s) => ({ ...s, drafts: { ...s.drafts, airport: { ...input, passengerFare: 0, extraCharges: 0, milesToPickup: 0, milesWithPassenger: 0, returnEmptyMiles: 0, returnPaidMiles: 0, returnFare: 0, journeyMinutes: null, waitingMinutes: 0, totalMilesOverride: null, totalMinutesOverride: null, tolls: 0, otherExpenses: 0, pickup: '', destination: '' } } }))}>
            Clear job
          </button>
        </div>
      </div>

      <div className="calc-result">
        <ResultCard r={result} onSave={save} saved={saved} />
      </div>
      <MiniResult r={result} />
    </div>
  );
}

function JobChargeMix({ mix, vehicle, onChange }: { mix: AirportJobInput['chargeMix']; vehicle: Vehicle; onChange: (m: AirportJobInput['chargeMix']) => void }) {
  const { state } = useStore();
  return (
    <div className="job-mix">
      <Toggle label="Use a different charging mix for this job" checked={mix !== null}
        onChange={(on) => onChange(on ? { ...vehicle.chargeMix } : null)}
        hint="Otherwise the vehicle's usual mix is used." />
      {mix !== null && <ChargeMixEditor mix={mix} tariffs={state.tariffs} onChange={onChange} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Uber
// ---------------------------------------------------------------------------

function UberForm({ goSetup }: { goSetup: () => void }) {
  const { state, update } = useStore();
  const ctx = useEngineContext();
  const input = state.drafts.uber;
  const shift = input.kind === 'shift';
  const set = (patch: Partial<UberInput>) =>
    update((s) => ({ ...s, drafts: { ...s.drafts, uber: { ...s.drafts.uber, ...patch } } }));
  const result = useMemo(() => calcUberJob(input, ctx), [input, ctx]);
  const { saved, save } = useSave(result, shift ? 'Uber shift' : 'Uber trip');
  const electric = ctx.vehicle.type === 'ev' || ctx.vehicle.type === 'phev';

  const feeModes: { value: UberFeeMode; label: string }[] = [
    { value: 'payout', label: 'Payout received' },
    { value: 'percent', label: 'Fee %' },
    { value: 'amount', label: 'Fee £' },
  ];

  return (
    <div className="calc-grid">
      <div className="calc-inputs">
        <VehicleBar goSetup={goSetup} />

        <Card title="Earnings">
          <Segmented label="Trip or shift" value={input.kind} compact
            options={[{ value: 'trip', label: 'Single trip' }, { value: 'shift', label: 'Whole shift' }]}
            onChange={(k) => set({ kind: k, totalMilesOverride: k === 'shift' ? input.totalMilesOverride ?? (input.milesToPickup + input.milesWithPassenger + input.deadMiles || null) : null })} />
          <p className="field-title">How did Uber pay you?</p>
          <Segmented label="Fee entry" value={input.feeMode} options={feeModes} onChange={(m) => set({ feeMode: m })} compact />
          {input.feeMode === 'payout' ? (
            <>
              <NumField big label={shift ? 'Payout received for the shift' : 'Payout received'} prefix="£" value={input.netPayout} onChange={(v) => set({ netPayout: v })}
                hint="What Uber paid you for the fares, AFTER its fee and BEFORE tips and promotions. Don't also enter a fee." />
              <NumField label="Gross fares (optional)" prefix="£" value={input.grossFare} onChange={(v) => set({ grossFare: v })}
                hint="Only to show how much Uber took. It doesn't change your profit." />
            </>
          ) : (
            <>
              <NumField big label={shift ? 'Gross fares for the shift' : 'Gross fare'} prefix="£" value={input.grossFare} onChange={(v) => set({ grossFare: v })}
                hint="The fare before Uber's fee." />
              {input.feeMode === 'percent' ? (
                <NumField label="Uber service fee" unit="%" max={100} value={input.feePercent} onChange={(v) => set({ feePercent: v })} assumption
                  hint="Take it from your statement. Tips and promotions are not charged a fee." />
              ) : (
                <NumField label="Uber service fee" prefix="£" value={input.feeAmount} onChange={(v) => set({ feeAmount: v })}
                  hint="The fee in pounds for this trip/shift." />
              )}
            </>
          )}
          <div className="two">
            <NumField label="Tips" prefix="£" value={input.tips} onChange={(v) => set({ tips: v })} />
            <NumField label="Promotions & bonuses" prefix="£" value={input.promotions} onChange={(v) => set({ promotions: v })} />
          </div>
          <p className="hint">If your payout figure already includes tips or promotions, leave those boxes at 0 so they aren&apos;t counted twice.</p>
          {input.feeMode !== 'payout' && !shift && (
            <OptNumField label="Surge multiplier (optional)" unit="×" value={input.surgeMultiplier === 1 ? null : input.surgeMultiplier}
              onChange={(v) => set({ surgeMultiplier: v && v > 0 ? v : 1 })} placeholder="1" assumption
              hint="Only if the fare you entered is the base fare before surge. If it already includes surge, leave blank." />
          )}
        </Card>

        <Card title="Miles">
          {shift ? (
            <NumField big label="Total miles driven in the shift" unit="mi" value={input.totalMilesOverride ?? 0}
              onChange={(v) => set({ totalMilesOverride: v > 0 ? v : null })}
              hint="Every mile while online, including empty miles between jobs." />
          ) : (
            <>
              <NumField label="Miles travelling to pickup" unit="mi" value={input.milesToPickup} onChange={(v) => set({ milesToPickup: v })} />
              <div className="two">
                <NumField label="Passenger journey" unit="mi" value={input.milesWithPassenger} onChange={(v) => set({ milesWithPassenger: v })} />
                <NumField label="Dead miles after drop-off" unit="mi" value={input.deadMiles} onChange={(v) => set({ deadMiles: v })} />
              </div>
            </>
          )}
        </Card>

        <Card title="Time">
          <DurationField big label={shift ? 'Total hours worked' : 'Total time spent'} value={input.totalMinutes}
            onChange={(v) => set({ totalMinutes: v ?? 0 })}
            hint="Online time for a shift; accept-to-finish for a trip. Include any waiting." />
          <NumField label="Of which waiting" unit="min" value={input.waitingMinutes} onChange={(v) => set({ waitingMinutes: v })}
            hint="For information only – it is already inside the total." />
        </Card>

        {electric && (
          <Card>
            <Fold title="Advanced: charging for this job">
              <JobChargeMix mix={input.chargeMix} vehicle={ctx.vehicle} onChange={(m) => set({ chargeMix: m })} />
            </Fold>
          </Card>
        )}

        <div className="actions">
          <button type="button" className="btn btn-quiet" onClick={() => update((s) => ({ ...s, drafts: { ...s.drafts, uber: exampleUberInput() } }))}>Load worked example</button>
        </div>
      </div>

      <div className="calc-result">
        <ResultCard r={result} onSave={save} saved={saved} />
      </div>
      <MiniResult r={result} />
    </div>
  );
}

export function CalculatorScreen({
  kind, setKind, goSetup,
}: {
  kind: CalcKind;
  setKind: (k: CalcKind) => void;
  goSetup: () => void;
}) {
  return (
    <div className="screen">
      <header className="screen-head">
        <h1>Calculate a job</h1>
        <Segmented label="Job type" value={kind} onChange={setKind}
          options={[{ value: 'airport', label: 'Airport transfer' }, { value: 'uber', label: 'Uber' }]} />
        <p className="legend-note"><span className="swatch assume" /> Tinted fields are your editable assumptions. Dark cards are calculated results.</p>
      </header>
      {kind === 'airport' ? <AirportForm goSetup={goSetup} /> : <UberForm goSetup={goSetup} />}
      <Notice kind="info">Examples load the figures from the brief (airport £95 / 125 miles / 2h 20m; Uber shift £140 / 150 miles / 5h). They are examples, not real earnings.</Notice>
    </div>
  );
}
