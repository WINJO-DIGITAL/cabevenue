# Cabevenue – taxi driver profit calculator

A mobile-first, local-only calculator for UK taxi and private-hire drivers. It answers one question:
**which option actually makes me the most money for the time I'm working?** – an airport transfer or
Uber (single trip or a whole shift), after energy/fuel, fees, wear costs and the miles you drive empty.

No account, no backend, no paid or mandatory API. Data lives in your browser's `localStorage`.

## Run it

```bash
npm install
npm run dev        # development server
npm run check      # typecheck + lint + tests + production build
npm test           # unit tests only (Vitest)
```

Stack: Vite, React 19, TypeScript (strict), Vitest, ESLint (flat config).

## Structure

| Path | What it is |
| --- | --- |
| `src/engine/` | Pure calculation engine, no React. `energy` (EV / petrol / diesel / hybrid / PHEV, tariff mix, losses), `wear` (optional cost layers), `trip` (airport job, Uber trip/shift), `compare`, `whatif`, `breakeven`, `round`. Every result carries plain-English `workings`. |
| `src/engine/*.test.ts` | Unit tests with hand-worked sample calculations in the comments. |
| `src/data/defaults.ts` | Starting presets (Tesla Model Y RWD 2023, example vehicles, tariffs, airports). |
| `src/store/`, `src/lib/` | Persistence (sanitising loader), formatting, dates, history filters, optional routing lookup. |
| `src/ui/`, `src/screens/` | Interface: Home, Calculate, Compare, History, Setup. |

## How the numbers work

- **Operating profit = revenue − the costs you have switched on.** It is *not* take-home pay: it is before
  income tax, National Insurance and any cost you haven't entered.
- Money is rounded to pence per line and totals are sums of the rounded lines; per-hour and per-mile figures are
  derived from the rounded profit. Zero miles/hours give "—", never NaN or Infinity.
- **EV:** kWh used = miles ÷ mi/kWh (a manual override beats baseline × seasonal adjustment). Billed kWh = used ×
  (1 + charging loss). Cost = Σ billed kWh × share × tariff rate + session fees. Battery % uses usable capacity
  after degradation. Charging time is shown only if every tariff in the mix has a charger power (kW).
- **Petrol / diesel / hybrid:** litres = miles ÷ MPG × 4.54609 (UK imperial gallons) × p/litre. **PHEV:** the electric
  share of miles uses the EV formula, the rest the fuel formula.
- **All miles count**, not just passenger miles: to the pickup, with the passenger, and the return. Airport return
  scenarios: empty return, paid return, next fare after the airport, partly paid. You can override the total.
- **Uber:** enter the payout you received *or* gross fare + a percentage/amount fee – never both, so the fee isn't
  counted twice. Tips and promotions are added separately; surge applies only to base fares.
- **Wear layers** (tyres, servicing, depreciation, insurance, finance/lease) are individually switchable, with a
  warning if depreciation and finance are both on (double counting).
- **Break-even and what-if** use the same engine functions as the calculator.

## Assumptions to review

Everything below is an editable *starting estimate*, shown in tinted "assumption" fields, not verified data:

- Tesla Model Y RWD 2023: 57 kWh usable, 3.7 mi/kWh, 10% charging loss. Other vehicles are examples only.
- Tariffs (9p, 28p, 55p, 79p, 55p, 30p per kWh), fuel prices (140–148p/litre) and wear costs
  (tyres 2.5p, servicing 2p, depreciation 6p per mile) are placeholders – replace them with your own.
- Average speed 40 mph (only to time legs you haven't timed) and a £15/hour target.
- **Airport fees ship at £0 and "unverified"**, because published figures conflicted and taxi/private-hire rates
  can differ from the public drop-off charge. Enter the figure from the airport's own tariff and set "last
  verified"; entries older than 90 days show as stale. Route distances are never pre-filled.
- Uber earnings per hour in the what-if panel are numbers you type, not forecasts.

## Optional integrations (not configured by default)

- **Routing / distance lookup** – set `VITE_ROUTING_PROXY_URL` to a proxy you host (see `.env.example`). Without
  it, distances are entered by hand and the lookup button is hidden. No API key is ever placed in browser code.
- No live airport-fee, electricity-tariff or fuel-price feeds are connected; all are manual.
