import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hundredths, round, charge, decimal } from '../src/lib/money.mjs';
import { landed } from '../src/tools/landed.mjs';
import { promo } from '../src/tools/promo.mjs';
import { run, invalid } from './helpers.mjs';

const shipment = { unitCostUsd: 4.52, sellingPriceUsd: 10, quantity: 1, tariffPct: 25 };
const basket = { unitPriceUsd: 50, quantity: 2, unitCogsUsd: 20, fulfillmentUsd: 5 };
const offer = (type, extra) => ({ ...basket, offer: { type, ...extra } });

test('decimal cents and integer bps stay exact beyond floating point products', () => {
  assert.equal(hundredths(4.52) + hundredths('1.13'), 565n);
  assert.equal(charge(9007199254740993n, 5000n), 4503599627370497n);
  assert.equal(decimal(-5n), '-0.05');
});
test('rejects nonfinite, negative, subcent and nonnumeric amounts', () => {
  for (const n of [NaN, Infinity, -0.01, 'NaN', '1e50', 1.001, '', null, true]) {
    assert.throws(() => hundredths(n));
    invalid(landed, { ...shipment, unitCostUsd: n });
  }
});
test('rounding is symmetric on half cents', () => {
  assert.equal(round(5n, 2n), 3n);
  assert.equal(round(-5n, 2n), -3n);
  assert.equal(round(-4n, 3n), -1n);
  assert.throws(() => round(1n, 0n));
});
test('tariff shock restores the unrounded pre-duty margin', () => {
  const r = run(landed, shipment);
  assert.equal(r.landedCostPerUnitCents, 565);
  assert.equal(r.tariffShareBps, 2000);
  assert.equal(r.grossMarginBeforeBps, 5480);
  assert.equal(r.grossMarginAfterBps, 4350);
  assert.equal(r.priceIncreaseCents, 250);
});
test('fractional shipment allocations cannot underprice an explicit target', () => {
  const r = run(landed, { ...shipment, quantity: 3, freightUsd: 0.01, tariffPct: 0, targetMarginPct: 50 });
  assert.equal(r.landedCostPerUnitCents, 452);
  assert.equal(r.requiredPriceCents, 905);
  assert.equal(r.priceIncreaseCents, 0);
});
test('freight is insured but excluded from duty, receiving applies per unit', () => {
  const r = run(landed, { ...shipment, unitCostUsd: 10, quantity: 2, freightUsd: 5, insurancePct: 2,
    brokerageUsd: 2, drayageUsd: 3, receivingPerUnitUsd: 1, feePct: 3 });
  assert.equal(r.insuranceCents, 50);
  assert.equal(r.totalLandedCents, 3750);
  assert.equal(r.grossMarginAfterBps, -9050);
});
test('impossible margins, fractional units and unsafe JSON totals fail', () => {
  invalid(landed, { ...shipment, feePct: 10, targetMarginPct: 90 });
  invalid(landed, { ...shipment, quantity: 1.5 });
  invalid(landed, { ...shipment, unitCostUsd: 1e12, quantity: 100 }, 'OVERFLOW');
});
test('free second item leaves $5 and needs strictly more than 1000% lift', () => {
  const r = run(promo, offer('bogo', { buy: 1, get: 1, discountPct: 100 }));
  assert.equal(r.contributionCents, 500);
  assert.equal(r.contributionUsd, '5.00');
  assert.equal(r.maxSafeDiscountPct, 55);
  assert.equal(r.requiredLiftPct, 1000.01);
});
test('partial BOGO groups earn no additional discount', () => {
  const r = run(promo, { ...offer('bogo', { buy: 2, get: 1, discountPct: 50 }), quantity: 8 });
  assert.equal(r.discountCents, 5000);
});
test('percent and fixed offers charge the reserve once on discounted sales', () => {
  for (const a of [offer('percent', { discountPct: 20 }), offer('fixed', { discountUsd: 20 })]) {
    const r = run(promo, { ...a, paymentFeePct: 3, returnRatePct: 7, shippingSubsidyUsd: 5 });
    assert.equal(r.contributionCents, 2200);
    assert.equal(r.baselineContributionCents, 4000);
    assert.equal(r.maxSafeDiscountPct, 44.44);
  }
});
test('tiered offers include the exact threshold without stacking', () => {
  const a = offer('tiered', { tiers: [{ spendUsd: 50, saveUsd: 5 }, { spendUsd: 100, saveUsd: 20 }] });
  assert.equal(run(promo, a).discountCents, 2000);
  assert.equal(run(promo, { ...a, unitPriceUsd: 49.99 }).discountCents, 500);
  assert.equal(run(promo, { ...a, unitPriceUsd: 20 }).discountCents, 0);
});
test('break-even cannot beat baseline at any volume, an unsafe baseline has no floor', () => {
  const a = offer('fixed', { discountUsd: 55 });
  assert.equal(run(promo, a).requiredLiftPct, null);
  const loss = run(promo, { ...a, unitCogsUsd: 50 });
  assert.equal(loss.maxSafeDiscountPct, null);
  assert.equal(loss.contributionUsd, '-60.00');
});
test('maximum safe discount matches actual rounding at both sides of the floor', () => {
  for (const price of [0.11, 1.01, 11.23, 67.89]) {
    const input = { ...basket, unitPriceUsd: price, unitCogsUsd: 0.03, fulfillmentUsd: 0, paymentFeePct: 2.91 };
    const simulate = discountPct => run(promo, { ...input, offer: { type: 'percent', discountPct } });
    const floor = simulate(0).maxSafeDiscountPct;
    assert.ok(simulate(floor).contributionCents >= 0);
    assert.ok(simulate((floor + 0.01).toFixed(2)).contributionCents < 0);
  }
});
test('rejects excessive discounts, rates and out-of-order tiers', () => {
  invalid(promo, offer('fixed', { discountUsd: 101 }));
  invalid(promo, offer('percent', { discountPct: 101 }));
  invalid(promo, offer('tiered', { tiers: [{ spendUsd: 20, saveUsd: 1 }, { spendUsd: 19, saveUsd: 1 }] }));
  invalid(promo, { ...offer('fixed', { discountUsd: 0 }), paymentFeePct: 4, returnRatePct: 97 });
});
