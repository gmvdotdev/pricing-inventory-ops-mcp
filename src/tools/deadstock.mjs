import { z } from 'zod/v4';
import { units } from '../lib/common.mjs';
import { BPS, ceil, charge, optionalCost, optionalRate, pct, positivePart, positiveUsd, round, usd } from '../lib/money.mjs';

export const deadstock = {
  name: 'calculate_deadstock_liquidation',
  title: 'Dead stock recovery and carrying costs',
  description: 'Compare holding through a future sale against 20%, 40%, 60% markdowns, bundling and wholesale salvage. Estimate the break-even price and carrying-cost horizon.',
  schema: z.strictObject({
    quantity: units.describe('Units in storage'),
    unitPriceUsd: positiveUsd.describe('Full price per unit'),
    unitCostUsd: usd.describe('Capital tied up per unit'),
    storagePerUnitUsd: usd.describe('Monthly 3PL storage per unit'),
    agingPerUnitUsd: optionalCost.describe('Monthly aging surcharge per unit'),
    annualCapitalPct: optionalRate.describe('Annual simple cost of capital'),
    months: units.max(120).describe('Months until full-price sale'),
    wholesalePerUnitUsd: usd.describe('Immediate wholesale salvage proceeds per unit'),
    bundlePerUnitUsd: usd.describe('Incremental proceeds per bundled unit after bundle costs'),
    sellThroughPct: z.tuple([pct, pct, pct]).prefault([100, 100, 100])
      .describe('Share sold at 20%, 40%, 60% off respectively. Remaining stock goes to wholesale'),
  }),
  run(a) {
    const quantity = BigInt(a.quantity);
    const gross = a.unitPriceUsd * quantity;
    const storage = quantity * (a.storagePerUnitUsd + a.agingPerUnitUsd);
    const capital = round(quantity * a.unitCostUsd * a.annualCapitalPct, 12n * BPS);
    const monthly = storage + capital;
    const hold = gross - monthly * BigInt(a.months);
    const wholesale = quantity * a.wholesalePerUnitUsd;
    const bundle = quantity * a.bundlePerUnitUsd;
    const markdowns = [20, 40, 60].map((discountPct, index) => {
      const sold = charge(quantity, a.sellThroughPct[index]);
      const price = a.unitPriceUsd - charge(a.unitPriceUsd, BigInt(discountPct) * 100n);
      return { discountPct, soldUnits: sold, cashCents: sold * price + (quantity - sold) * a.wholesalePerUnitUsd };
    });
    const best = markdowns.reduce((x, y) => x.cashCents >= y.cashCents ? x : y);
    const floor = ceil(positivePart(hold), quantity);
    const options = [
      { strategy: 'hold', cashCents: hold, recommendation: 'hold_selective' },
      { strategy: 'bundle', cashCents: bundle, recommendation: 'bundle_discount' },
      { strategy: 'markdown', cashCents: best.cashCents, recommendation: 'liquidate_now' },
      { strategy: 'wholesale', cashCents: wholesale, recommendation: 'liquidate_now' },
    ];
    const winner = options.reduce((x, y) => x.cashCents >= y.cashCents ? x : y);
    return {
      monthlyStorageCents: storage, monthlyCapitalCents: capital, monthlyCarryingCents: monthly,
      monthsToWipeout: monthly ? ceil(gross, monthly) : null,
      holdCents: hold, wholesaleCents: wholesale, bundleCents: bundle, markdowns,
      breakEvenUnitPriceCents: floor, maxDiscountBps: (a.unitPriceUsd - floor) * BPS / a.unitPriceUsd,
      optimalDiscountPct: best.discountPct, strategy: winner.strategy,
      recommendation: winner.recommendation, cashRecoveredCents: winner.cashCents,
    };
  },
};
