import { z } from 'zod/v4';
import { check, units } from '../lib/common.mjs';
import { BPS, ceil, charge, optionalCost, optionalRate, pct, positivePart, positiveUsd, ratioBps, round, scaled } from '../lib/money.mjs';

export const landed = {
  name: 'calculate_landed_cost_tariff',
  title: 'Landed cost and tariff margin',
  description: 'Allocate freight, marine insurance, duty and receiving to an EXW or FOB order. Compare margins and solve for the minimum selling price to preserve margin.',
  schema: z.strictObject({
    unitCostUsd: positiveUsd.describe('EXW or FOB factory cost per unit'),
    quantity: units.describe('Units in this shipment'),
    freightUsd: optionalCost.describe('Total air or ocean freight, including any origin pickup'),
    insurancePct: optionalRate.describe('Marine insurance on goods plus freight'),
    tariffPct: scaled(100_000n).describe('Duty on factory value, up to 1,000%'),
    brokerageUsd: optionalCost.describe('Total customs brokerage'),
    drayageUsd: optionalCost.describe('Total drayage'),
    receivingPerUnitUsd: optionalCost.describe('3PL receiving charge per unit'),
    sellingPriceUsd: positiveUsd.describe('Current selling price per unit'),
    feePct: optionalRate.describe('Combined marketplace and payment rate'),
    targetMarginPct: pct.optional().describe('Defaults to the exact pre-duty margin'),
  }),
  run(a) {
    const qty = BigInt(a.quantity);
    const factory = a.unitCostUsd * qty;
    const insurance = charge(factory + a.freightUsd, a.insurancePct);
    const duty = charge(factory, a.tariffPct);
    const before = factory + a.freightUsd + insurance + a.brokerageUsd + a.drayageUsd + a.receivingPerUnitUsd * qty;
    const total = before + duty;
    const revenue = a.sellingPriceUsd * qty;
    const retained = BPS - a.feePct;
    const available = retained - (a.targetMarginPct ?? 0n);
    check(available > 0n, 'Fee plus target margin must be below 100%');
    // Use shipment totals throughout so a fractional cent per unit is never lost.
    const target = a.targetMarginPct === undefined
      ? ceil(a.sellingPriceUsd * total, before)
      : ceil(total * BPS, qty * available);
    return {
      factoryCents: factory, insuranceCents: insurance, tariffCents: duty,
      totalLandedCents: total, landedCostPerUnitCents: round(total, qty),
      tariffShareBps: ratioBps(duty, total),
      grossMarginBeforeBps: round(retained * revenue - before * BPS, revenue),
      grossMarginAfterBps: round(retained * revenue - total * BPS, revenue),
      requiredPriceCents: target, priceIncreaseCents: positivePart(target - a.sellingPriceUsd),
    };
  },
};
