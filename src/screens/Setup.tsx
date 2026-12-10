import { useState } from 'react';
import { blankVehicle } from '../data/defaults';
import type { AirportPreset } from '../data/defaults';
import { COST_LAYER_HELP, COST_LAYER_LABELS, COST_LAYER_ORDER } from '../engine/wear';
import type { CostLayerKey, FuelType, Tariff, Vehicle } from '../engine/types';
import { feeStatus } from '../lib/airports';
import { todayISO } from '../lib/dates';
import { dateLabel } from '../lib/format';
import { defaultState } from '../store/state';
import { uid, useStore } from '../store/StoreProvider';
import { Card, ChargeMixEditor, Chip, Fold, Notice } from '../ui/blocks';
import { NumField, OptNumField, Segmented, SelectField, TextField, Toggle } from '../ui/fields';

type Section = 'vehicles' | 'charging' | 'airports' | 'app';

const TYPE_LABEL: Record<FuelType, string> = {
  ev: 'Electric',
  petrol: 'Petrol',
  diesel: 'Diesel',
  hybrid: 'Hybrid (self-charging)',
  phev: 'Plug-in hybrid',
};

export function SetupScreen() {
  const [section, setSection] = useState<Section>('vehicles');
  return (
    <div className="screen">
      <header className="screen-head">
        <h1>Setup</h1>
        <p className="lede">Your vehicles, charging prices and airport fees. Every figure here is yours to edit.</p>
        <Segmented
          label="Setup section"
          value={section}
          onChange={setSection}
          options={[
            { value: 'vehicles', label: 'Vehicles' },
            { value: 'charging', label: 'Charging' },
            { value: 'airports', label: 'Airports' },
            { value: 'app', label: 'App' },
          ]}
        />
      </header>
      {section === 'vehicles' && <VehiclesSection />}
      {section === 'charging' && <ChargingSection />}
      {section === 'airports' && <AirportsSection />}
      {section === 'app' && <AppSection />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vehicles
// ---------------------------------------------------------------------------

function VehiclesSection() {
  const { state, update } = useStore();
  const [openId, setOpenId] = useState<string | null>(state.settings.activeVehicleId);
  const [newType, setNewType] = useState<FuelType>('petrol');

  const patch = (id: string, p: Partial<Vehicle>) =>
    update((s) => ({ ...s, vehicles: s.vehicles.map((v) => (v.id === id ? { ...v, ...p } : v)) }));

  const add = () => {
    const id = uid('vehicle');
    update((s) => ({
      ...s,
      vehicles: [...s.vehicles, { ...blankVehicle(id, newType), name: `My ${TYPE_LABEL[newType].toLowerCase()}` }],
    }));
    setOpenId(id);
  };

  const duplicate = (v: Vehicle) => {
    const id = uid('vehicle');
    update((s) => ({ ...s, vehicles: [...s.vehicles, { ...structuredClone(v), id, name: `${v.name} (copy)` }] }));
    setOpenId(id);
  };

  const remove = (v: Vehicle) => {
    if (state.vehicles.length <= 1) return;
    if (!window.confirm(`Delete “${v.name}”? Saved calculations keep their own copy of the name.`)) return;
    update((s) => {
      const vehicles = s.vehicles.filter((x) => x.id !== v.id);
      const activeVehicleId = s.settings.activeVehicleId === v.id ? vehicles[0]!.id : s.settings.activeVehicleId;
      return { ...s, vehicles, settings: { ...s.settings, activeVehicleId } };
    });
    setOpenId(null);
  };

  return (
    <>
      {state.vehicles.map((v) => {
        const active = v.id === state.settings.activeVehicleId;
        const open = openId === v.id;
        return (
          <Card key={v.id}>
            <div className="vehicle-head">
              <button type="button" className="vehicle-toggle" aria-expanded={open} onClick={() => setOpenId(open ? null : v.id)}>
                <span className="vehicle-name">{v.name}</span>
                <span className="muted">{TYPE_LABEL[v.type]}{v.year ? ` · ${v.year}` : ''}</span>
              </button>
              {active ? <Chip tone="ok">In use</Chip> : (
                <button type="button" className="btn btn-small"
                  onClick={() => update((s) => ({ ...s, settings: { ...s.settings, activeVehicleId: v.id } }))}>
                  Use this
                </button>
              )}
            </div>
            {open && <VehicleEditor v={v} onPatch={(p) => patch(v.id, p)} />}
            {open && (
              <div className="actions">
                <button type="button" className="btn btn-quiet" onClick={() => duplicate(v)}>Duplicate</button>
                <button type="button" className="btn btn-danger" disabled={state.vehicles.length <= 1} onClick={() => remove(v)}>Delete</button>
              </div>
            )}
          </Card>
        );
      })}
      <Card title="Add a vehicle">
        <SelectField label="Type" value={newType} onChange={setNewType}
          options={(Object.keys(TYPE_LABEL) as FuelType[]).map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
          hint="Fuel economy varies by individual car – start from a type, then enter your own figures." />
        <button type="button" className="btn btn-primary" onClick={add}>Add vehicle</button>
      </Card>
    </>
  );
}

function VehicleEditor({ v, onPatch }: { v: Vehicle; onPatch: (p: Partial<Vehicle>) => void }) {
  const { state } = useStore();
  const electric = v.type === 'ev' || v.type === 'phev';
  const fuel = v.type !== 'ev';
  const setLayer = (key: CostLayerKey, p: Partial<Vehicle['costLayers'][CostLayerKey]>) =>
    onPatch({ costLayers: { ...v.costLayers, [key]: { ...v.costLayers[key], ...p } } });

  return (
    <div className="editor">
      <TextField label="Name" value={v.name} onChange={(name) => onPatch({ name })} />
      <div className="two">
        <SelectField label="Type" value={v.type}
          onChange={(type) => {
            const base = blankVehicle(v.id, type);
            // Keep what the driver typed; fill in the fields the new type needs but this one lacked.
            onPatch({
              type,
              batteryKwh: v.batteryKwh || base.batteryKwh,
              milesPerKwh: v.milesPerKwh || base.milesPerKwh,
              mpg: v.mpg || base.mpg,
              fuelPricePence: v.fuelPricePence || base.fuelPricePence,
              electricSharePct: type === 'phev' ? (v.electricSharePct || base.electricSharePct) : v.electricSharePct,
              chargeMix: Object.keys(v.chargeMix).length > 0 ? v.chargeMix : base.chargeMix,
              chargingLossPct: v.chargingLossPct || base.chargingLossPct,
            });
          }}
          options={(Object.keys(TYPE_LABEL) as FuelType[]).map((t) => ({ value: t, label: TYPE_LABEL[t] }))} />
        <OptNumField label="Year" value={v.year} placeholder="–" max={2100} onChange={(year) => onPatch({ year })} />
      </div>

      {electric && (
        <fieldset className="group">
          <legend>Electric</legend>
          <div className="two">
            <NumField label="Usable battery" unit="kWh" assumption value={v.batteryKwh} onChange={(batteryKwh) => onPatch({ batteryKwh })}
              hint="kWh is energy (battery size). kW is charger power – set that on the tariff." />
            <NumField label="Efficiency" unit="mi/kWh" assumption value={v.milesPerKwh} onChange={(milesPerKwh) => onPatch({ milesPerKwh })} />
          </div>
          <div className="two">
            <NumField label="Seasonal adjustment" unit="%" allowNegative assumption value={v.seasonalAdjustmentPct}
              onChange={(seasonalAdjustmentPct) => onPatch({ seasonalAdjustmentPct })}
              hint="e.g. -15 for cold-weather driving. Applied to the efficiency above." />
            <OptNumField label="Manual override" unit="mi/kWh" assumption value={v.milesPerKwhOverride}
              onChange={(milesPerKwhOverride) => onPatch({ milesPerKwhOverride })}
              hint="If set, replaces efficiency × seasonal adjustment." />
          </div>
          <div className="two">
            <NumField label="Charging losses" unit="%" max={100} assumption value={v.chargingLossPct}
              onChange={(chargingLossPct) => onPatch({ chargingLossPct })}
              hint="Energy you pay for that never reaches the battery." />
            <NumField label="Battery degradation" unit="%" max={100} assumption value={v.batteryDegradationPct}
              onChange={(batteryDegradationPct) => onPatch({ batteryDegradationPct })}
              hint="Reduces usable capacity (affects battery % used)." />
          </div>
          <p className="field-label">Where this car usually charges</p>
          <ChargeMixEditor mix={v.chargeMix} tariffs={state.tariffs} onChange={(chargeMix) => onPatch({ chargeMix })} />
        </fieldset>
      )}

      {fuel && (
        <fieldset className="group">
          <legend>{v.type === 'phev' ? 'Petrol engine' : 'Fuel'}</legend>
          <div className="two">
            <NumField label="Fuel economy" unit="MPG" assumption value={v.mpg} onChange={(mpg) => onPatch({ mpg })}
              hint="UK imperial MPG (4.54609 litres per gallon)." />
            <NumField label="Fuel price" unit="p/litre" assumption value={v.fuelPricePence} onChange={(fuelPricePence) => onPatch({ fuelPricePence })} />
          </div>
          {v.type === 'phev' && (
            <NumField label="Miles driven on electric" unit="%" max={100} assumption value={v.electricSharePct}
              onChange={(electricSharePct) => onPatch({ electricSharePct })}
              hint="The rest of the miles use petrol. Be realistic – it depends on how often you charge." />
          )}
        </fieldset>
      )}

      <fieldset className="group">
        <legend>Running-cost layers</legend>
        <p className="hint">Switch on only what you want counted, and avoid counting the same cost twice.</p>
        {COST_LAYER_ORDER.map((key) => {
          const l = v.costLayers[key];
          const help = COST_LAYER_HELP[key];
          return (
            <div className="layer" key={key}>
              <Toggle label={COST_LAYER_LABELS[key]} checked={l.enabled} onChange={(enabled) => setLayer(key, { enabled })} />
              {l.enabled && (
                <>
                  <div className="two">
                    <NumField label="Amount" assumption prefix={l.basis === 'per_hour' ? '£' : undefined}
                      unit={l.basis === 'per_hour' ? '/hour' : 'p/mile'} value={l.amount} onChange={(amount) => setLayer(key, { amount })} />
                    <SelectField label="Charged per" value={l.basis} onChange={(basis) => setLayer(key, { basis })}
                      options={[{ value: 'per_mile', label: 'Mile (pence)' }, { value: 'per_hour', label: 'Hour worked (£)' }]} />
                  </div>
                  <p className="hint"><b>Includes:</b> {help.includes} <b>Avoid:</b> {help.avoid}</p>
                </>
              )}
            </div>
          );
        })}
        {v.costLayers.depreciation.enabled && v.costLayers.finance.enabled && (
          <Notice>Depreciation and finance/lease both switched on – that can double count the cost of owning the car.</Notice>
        )}
      </fieldset>

      <TextField label="Notes" value={v.notes} onChange={(notes) => onPatch({ notes })} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Charging tariffs
// ---------------------------------------------------------------------------

function ChargingSection() {
  const { state, update } = useStore();
  const patch = (id: string, p: Partial<Tariff>) =>
    update((s) => ({ ...s, tariffs: s.tariffs.map((t) => (t.id === id ? { ...t, ...p } : t)) }));

  const add = () =>
    update((s) => ({
      ...s,
      tariffs: [...s.tariffs, { id: uid('tariff'), name: 'New tariff', ratePence: 30, sessionFee: 0, avgSessionKwh: 30, chargerKw: null }],
    }));

  const remove = (t: Tariff) => {
    if (state.tariffs.length <= 1) return;
    if (!window.confirm(`Delete “${t.name}”? It is removed from every vehicle's charging mix.`)) return;
    update((s) => ({
      ...s,
      tariffs: s.tariffs.filter((x) => x.id !== t.id),
      vehicles: s.vehicles.map((v) => ({ ...v, chargeMix: omit(v.chargeMix, t.id) })),
      drafts: {
        ...s.drafts,
        airport: dropFromMix(s.drafts.airport, t.id),
        uber: dropFromMix(s.drafts.uber, t.id),
      },
      whatIf: { ...s.whatIf, chargeMix: s.whatIf.chargeMix ? omit(s.whatIf.chargeMix, t.id) : null },
    }));
  };

  return (
    <>
      <Notice kind="info">
        The prices below are starting estimates, not your real tariffs. Replace them with what you actually pay.
      </Notice>
      {state.tariffs.map((t) => (
        <Card key={t.id}>
          <TextField label="Name" value={t.name} onChange={(name) => patch(t.id, { name })} />
          <div className="two">
            <NumField label="Price" unit="p/kWh" assumption value={t.ratePence} onChange={(ratePence) => patch(t.id, { ratePence })} />
            <NumField label="Session fee" prefix="£" assumption value={t.sessionFee} onChange={(sessionFee) => patch(t.id, { sessionFee })}
              hint="Charged once per charging session." />
          </div>
          <Fold title="Advanced">
            <div className="two">
              <NumField label="Typical session" unit="kWh" assumption value={t.avgSessionKwh} onChange={(avgSessionKwh) => patch(t.id, { avgSessionKwh })}
                hint="Used only to spread the session fee over the energy." />
              <OptNumField label="Charger power" unit="kW" assumption value={t.chargerKw} placeholder="unknown"
                onChange={(chargerKw) => patch(t.id, { chargerKw })}
                hint="kW (power), not kWh (energy). Leave blank and charging time isn't estimated." />
            </div>
          </Fold>
          <div className="actions">
            <button type="button" className="btn btn-danger" disabled={state.tariffs.length <= 1} onClick={() => remove(t)}>Delete tariff</button>
          </div>
        </Card>
      ))}
      <button type="button" className="btn btn-primary" onClick={add}>Add a tariff</button>
    </>
  );
}

function omit(obj: Record<string, number>, key: string): Record<string, number> {
  return Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));
}

function dropFromMix<T extends { chargeMix: Record<string, number> | null }>(input: T, id: string): T {
  return input.chargeMix ? { ...input, chargeMix: omit(input.chargeMix, id) } : input;
}

// ---------------------------------------------------------------------------
// Airports
// ---------------------------------------------------------------------------

function AirportsSection() {
  const { state, update } = useStore();
  const today = todayISO();
  const patch = (id: string, p: Partial<AirportPreset>) =>
    update((s) => ({ ...s, airports: s.airports.map((a) => (a.id === id ? { ...a, ...p } : a)) }));

  const add = () =>
    update((s) => ({
      ...s,
      airports: [...s.airports, {
        id: uid('airport'), name: 'Other airport', dropOffFee: 0, parkingFee: 0, feeLastVerified: null, feeSource: '',
        homeBaseMiles: null, typicalJourneyMinutes: null, typicalDeadMiles: null, notes: '',
      }],
    }));

  const remove = (a: AirportPreset) => {
    if (state.airports.length <= 1) return;
    if (!window.confirm(`Delete “${a.name}”?`)) return;
    update((s) => ({ ...s, airports: s.airports.filter((x) => x.id !== a.id) }));
  };

  return (
    <>
      <Notice kind="info">
        Airport fees change and taxi / private-hire rates can differ from the public drop-off charge. They start at £0 and
        “not verified” on purpose – enter the figure from the airport&apos;s own tariff and record the date you checked it.
        Distances are never pre-filled either: enter your own from your home base.
      </Notice>
      {state.airports.map((a) => {
        const st = feeStatus(a.feeLastVerified, today);
        return (
          <Card key={a.id}>
            <div className="card-head">
              <h2>{a.name}</h2>
              <Chip tone={st.level === 'ok' ? 'ok' : st.level === 'stale' ? 'warn' : 'muted'}>
                {st.level === 'ok' ? 'Verified' : st.level === 'stale' ? 'Stale' : 'Unverified'}
              </Chip>
            </div>
            <TextField label="Name" value={a.name} onChange={(name) => patch(a.id, { name })} />
            <div className="two">
              <NumField label="Drop-off fee" prefix="£" assumption value={a.dropOffFee} onChange={(dropOffFee) => patch(a.id, { dropOffFee })} />
              <NumField label="Parking / waiting" prefix="£" assumption value={a.parkingFee} onChange={(parkingFee) => patch(a.id, { parkingFee })} />
            </div>
            <TextField label="Fees last verified" type="date" value={a.feeLastVerified ?? ''}
              onChange={(v) => patch(a.id, { feeLastVerified: v || null })}
              hint={<>{st.label}.{a.feeLastVerified ? ` Checked ${dateLabel(a.feeLastVerified)}.` : ''}{' '}
                <button type="button" className="link" onClick={() => patch(a.id, { feeLastVerified: today })}>Set to today</button></>} />
            <TextField label="Where to check the fee" value={a.feeSource} onChange={(feeSource) => patch(a.id, { feeSource })}
              hint={a.feeSource.startsWith('http') ? <a href={a.feeSource} target="_blank" rel="noreferrer noopener">Open this page</a> : undefined} />
            <Fold title="Typical journey from your home base">
              <div className="two">
                <OptNumField label="Distance" unit="mi" assumption value={a.homeBaseMiles} onChange={(homeBaseMiles) => patch(a.id, { homeBaseMiles })} />
                <OptNumField label="Journey time" unit="min" assumption value={a.typicalJourneyMinutes}
                  onChange={(typicalJourneyMinutes) => patch(a.id, { typicalJourneyMinutes })} />
              </div>
              <OptNumField label="Typical empty miles back" unit="mi" assumption value={a.typicalDeadMiles}
                onChange={(typicalDeadMiles) => patch(a.id, { typicalDeadMiles })} hint="Blank = same as the distance above." />
              <TextField label="Notes" value={a.notes} onChange={(notes) => patch(a.id, { notes })} />
            </Fold>
            <div className="actions">
              <button type="button" className="btn btn-danger" disabled={state.airports.length <= 1} onClick={() => remove(a)}>Delete</button>
            </div>
          </Card>
        );
      })}
      <button type="button" className="btn btn-primary" onClick={add}>Add an airport</button>
    </>
  );
}

// ---------------------------------------------------------------------------
// App settings, export, reset
// ---------------------------------------------------------------------------

function AppSection() {
  const { state, update, replace, persisted } = useStore();

  const exportData = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cabevenue-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const reset = () => {
    if (!window.confirm('Reset everything – vehicles, tariffs, airports, drafts and saved history – to the starting defaults? This cannot be undone.')) return;
    replace(defaultState());
  };

  return (
    <>
      {!persisted && <Notice kind="bad">Your browser would not save data (private mode or storage full). Changes will be lost when you close this tab – export a copy.</Notice>}
      <Card title="Calculation defaults">
        <div className="two">
          <NumField label="Average speed" unit="mph" assumption value={state.settings.avgMph}
            onChange={(avgMph) => update((s) => ({ ...s, settings: { ...s.settings, avgMph: Math.max(5, avgMph) } }))}
            hint="Only used to estimate the time of legs you have not timed." />
          <NumField label="Target profit" prefix="£" unit="/hour" assumption value={state.settings.targetPerHour}
            onChange={(targetPerHour) => update((s) => ({ ...s, settings: { ...s.settings, targetPerHour } }))}
            hint="Used by the break-even answers." />
        </div>
      </Card>
      <Card title="Your data">
        <p className="hint">Everything is stored in this browser only. Nothing is sent anywhere and there is no account.</p>
        <div className="actions">
          <button type="button" className="btn" onClick={exportData}>Export a copy (JSON)</button>
          <button type="button" className="btn btn-danger" onClick={reset}>Reset everything</button>
        </div>
      </Card>
      <Card title="About these numbers">
        <p className="hint">
          Results are estimated <b>operating profit</b>: revenue minus the running costs you have switched on. They are
          before tax, National Insurance and any costs you haven&apos;t entered, so they are not take-home pay. Fares,
          Uber earnings and what-if values are what you type in – the app doesn&apos;t forecast earnings.
        </p>
      </Card>
    </>
  );
}
