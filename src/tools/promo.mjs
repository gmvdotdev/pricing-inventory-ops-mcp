import { z } from 'zod/v4';
import { check, units } from '../lib/common.mjs';
import { BPS, charge, decimal, optionalCost, optionalRate, pct, positiveUsd, usd } from '../lib/money.mjs';

const tier = z.strictObject({ spendUsd: positiveUsd, saveUsd: usd });
const offer = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('percent'), discountPct: pct }),
  z.strictObject({ type: z.literal('fixed'), discountUsd: usd }),
  z.strictObject({ type: z.literal('bogo'), buy: units, get: units, discountPct: pct }),
  z.strictObject({ type: z.literal('tiered'), tiers: z.array(tier).min(1).max(50) }),
]);

function discountFor(o, gross, quantity, price) {
  switch (o.type) {
    case 'percent': return charge(gross, o.discountPct);
    case 'fixed': return o.discountUsd;
    case 'bogo': {
      const groups = quantity / BigInt(o.buy + o.get);
      return charge(price * groups * BigInt(o.get), o.discountPct);
    }
    case 'tiered': {
      let discount = 0n;
      let threshold = 0n;
      for (const t of o.tiers) {
        check(t.spendUsd > threshold && t.saveUsd <= t.spendUsd, 'Use ascending thresholds with savings no higher than spend');
        threshold = t.spendUsd;
        if (gross >= threshold) discount = t.saveUsd;
      }
      return discount;
    }
  }
}

export const promo = {
  name: 'simulate_tiered_promo_floor',
  title: 'Promotion margin floor and volume lift',
  description: 'Compare percent, fixed, BOGO or spend tiers against full price for the same basket. Find the largest safe discount and volume lift to beat baseline contribution.',
  schema: z.strictObject({
    unitPriceUsd: positiveUsd.describe('Full price per unit'),
    quantity: units.describe('All units shipped, including discounted items'),
    unitCogsUsd: usd.describe('Cost per shipped unit'),
    fulfillmentUsd: optionalCost.describe('Pick and pack per order'),
    shippingSubsidyUsd: optionalCost.describe('Merchant shipping subsidy per order'),
    paymentFeePct: optionalRate.describe('Payment fee on discounted revenue'),
    returnRatePct: optionalRate.describe('Expected refunded share of revenue, no inventory credit'),
    offer: offer.describe('One promotion. BOGO applies to complete groups, tiers use the highest qualifying spend'),
  }),
  run(a) {
    const quantity = BigInt(a.quantity);
    const gross = a.unitPriceUsd * quantity;
    const costs = quantity * a.unitCogsUsd + a.fulfillmentUsd + a.shippingSubsidyUsd;
    const rate = a.paymentFeePct + a.returnRatePct;
    check(rate <= BPS, 'Fees and refund reserve cannot exceed 100%');
    const discount = discountFor(a.offer, gross, quantity, a.unitPriceUsd);
    check(discount <= gross, 'Discount exceeds basket value');
    const contribution = revenue => revenue - charge(revenue, rate) - costs;
    const baseline = contribution(gross);
    const profit = contribution(gross - discount);

    // Search the same rounded cent amounts used for the actual offer.
    let low = -1n;
    let high = BPS + 1n;
    while (high - low > 1n) {
      const mid = (low + high) / 2n;
      if (contribution(gross - charge(gross, mid)) >= 0n) low = mid;
      else high = mid;
    }
    const lift = profit > 0n ? (baseline - profit) * BPS / profit + 1n : null;
    return {
      subtotalCents: gross, discountCents: discount, revenueCents: gross - discount,
      baselineContributionCents: baseline, contributionCents: profit,
      contributionUsd: decimal(profit), maxSafeDiscountPct: low < 0n ? null : Number(low) / 100,
      requiredLiftPct: lift === null ? null : Number(decimal(lift)),
      requiredLiftBps: lift,
    };
  },
};
