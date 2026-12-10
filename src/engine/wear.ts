import type { CostLayerKey, CostLayers, WearLine, WearResult } from './types';
import { round2 } from './round';

export const COST_LAYER_ORDER: CostLayerKey[] = ['tyres', 'servicing', 'depreciation', 'insurance', 'finance'];

export const COST_LAYER_LABELS: Record<CostLayerKey, string> = {
  tyres: 'Tyres',
  servicing: 'Servicing & repairs',
  depreciation: 'Depreciation',
  insurance: 'Insurance allocation',
  finance: 'Finance / lease allocation',
};

/** What each layer covers, and what NOT to put in it, to avoid double counting. */
export const COST_LAYER_HELP: Record<CostLayerKey, { includes: string; avoid: string }> = {
  tyres: {
    includes: 'Replacement tyres, spread over the miles they last.',
    avoid: 'Leave out tyre costs already inside your servicing figure.',
  },
  servicing: {
    includes: 'Routine servicing, brakes, wipers, MOT/plate-test prep and a reserve for repairs.',
    avoid: 'Do not include tyres (own line) or fuel/electricity (calculated separately).',
  },
  depreciation: {
    includes: "Loss in the car's value per mile driven – a reserve for replacing the vehicle.",
    avoid: 'If you pay finance/lease on this car, those payments already cover its loss in value: switch on one of the two, not both.',
  },
  insurance: {
    includes: 'Hire & reward insurance, spread as £ per hour worked (annual premium ÷ hours you work in a year).',
    avoid: 'Do not also include it in a finance or "overheads" figure.',
  },
  finance: {
    includes: 'Lease/PCP/HP payments, spread as £ per hour worked (annual payments ÷ hours worked).',
    avoid: 'Do not switch on together with depreciation – that counts the car twice.',
  },
};

/**
 * Wear, depreciation and overhead layers. Only enabled layers are charged.
 *   per_mile: amount is pence per mile  -> cost = miles × amount ÷ 100
 *   per_hour: amount is £ per hour      -> cost = hours × amount
 */
export function calcWear(layers: CostLayers, miles: number, hours: number): WearResult {
  const lines: WearLine[] = [];
  const workings: string[] = [];
  const warnings: string[] = [];
  let total = 0;

  for (const key of COST_LAYER_ORDER) {
    const layer = layers[key];
    const amount = Number.isFinite(layer.amount) && layer.amount > 0 ? layer.amount : 0;
    const cost =
      layer.enabled && amount > 0
        ? round2(layer.basis === 'per_mile' ? (miles * amount) / 100 : hours * amount)
        : 0;
    lines.push({ key, label: COST_LAYER_LABELS[key], enabled: layer.enabled, amount, basis: layer.basis, cost });
    total += cost;
    if (layer.enabled && amount > 0) {
      workings.push(
        layer.basis === 'per_mile'
          ? `${COST_LAYER_LABELS[key]}: ${miles.toFixed(1)} mi × ${amount.toFixed(2)}p = £${cost.toFixed(2)}`
          : `${COST_LAYER_LABELS[key]}: ${hours.toFixed(2)} h × £${amount.toFixed(2)}/h = £${cost.toFixed(2)}`,
      );
    }
  }

  const on = (k: CostLayerKey) => layers[k].enabled && layers[k].amount > 0;
  if (on('depreciation') && on('finance')) {
    warnings.push(
      'Depreciation and finance/lease are both switched on. Finance payments already pay for the car\'s loss in value, so this may count the vehicle cost twice.',
    );
  }

  return { lines, total: round2(total), warnings, workings };
}
