import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eoq } from '../src/tools/eoq.mjs';
import { deadstock } from '../src/tools/deadstock.mjs';
import { run, invalid } from './helpers.mjs';

const stock = { annualDemand: 10000, dailyDemandStdDev: 5, leadTimeDays: 4,
  unitLandedCostUsd: 20, holdingCostPct: 20, orderingCostUsd: 50, onHand: 45, asOfDate: '2024-02-28' };
const aged = { quantity: 100, unitPriceUsd: 20, unitCostUsd: 10, storagePerUnitUsd: 1,
  months: 6, wholesalePerUnitUsd: 5, bundlePerUnitUsd: 10 };

test('integer EOQ minimizes cycle plus ordering costs and carries the buffer too', () => {
  const r = run(eoq, stock);
  assert.equal(r.eoqUnits, 500);
  assert.equal(r.annualOrderingCents, 100000);
  assert.equal(r.annualHoldingCents, 106800);
  assert.equal(r.annualTotalCents, 206800);
});
test('Z scores and upward whole-unit rounding for all service levels', () => {
  for (const [level, z, safety] of [[90, 1.281552, 13], [95, 1.644854, 17], [97.5, 1.959964, 20], [99, 2.326348, 24]]) {
    const r = run(eoq, { ...stock, serviceLevelPct: level });
    assert.equal(r.zScore, z);
    assert.equal(r.safetyStockUnits, safety);
    assert.equal(r.reorderPointUnits, 110 + safety);
  }
});
test('fractional daily demand and lead time uncertainty combine by variance', () => {
  const { annualDemand, ...daily } = stock;
  const r = run(eoq, { ...daily, dailyDemand: 7.5, leadTimeStdDevDays: 1 });
  assert.equal(r.safetyStockUnits, 21);
  assert.equal(r.reorderPointUnits, 51);
  assert.equal(r.daysOfCover, 6);
  assert.equal(r.stockoutDate, '2024-03-05');
});
test('arrival before depletion moves stock position past the reorder point', () => {
  assert.equal(run(eoq, { ...stock, inboundUnits: 82 }).reorderNow, true);
  assert.equal(run(eoq, { ...stock, inboundUnits: 83 }).reorderNow, false);
  assert.equal(run(eoq, { ...stock, onHand: 0 }).stockoutDate, stock.asOfDate);
});
test('zero variability adds no stock and fractional days round up across leap day', () => {
  const r = run(eoq, { ...stock, dailyDemandStdDev: 0 });
  assert.equal(r.safetyStockUnits, 0);
  assert.equal(r.daysOfCover, 1.64);
  assert.equal(r.stockoutDate, '2024-03-01');
});
test('rejects ambiguous demand, impossible service levels, zero holding and invalid dates', () => {
  for (const patch of [{ dailyDemand: 10 }, { serviceLevelPct: 96 }, { holdingCostPct: 0 }, { asOfDate: '2025-02-29' }])
    invalid(eoq, { ...stock, ...patch });
});
test('storage plus annual capital sets the liquidation breakeven', () => {
  const r = run(deadstock, { ...aged, agingPerUnitUsd: 0.9, annualCapitalPct: 12 });
  assert.equal(r.monthlyCapitalCents, 1000);
  assert.equal(r.monthsToWipeout, 10);
  assert.equal(r.breakEvenUnitPriceCents, 800);
  assert.equal(r.maxDiscountBps, 6000);
  assert.equal(r.cashRecoveredCents, 160000);
  assert.equal(r.recommendation, 'liquidate_now');
});
test('storage-free stock can wait indefinitely', () => {
  const r = run(deadstock, { ...aged, storagePerUnitUsd: 0 });
  assert.equal(r.monthsToWipeout, null);
  assert.equal(r.maxDiscountBps, 0);
  assert.equal(r.recommendation, 'hold_selective');
});
test('bundle wins after wipeout, recovery floor stays nonnegative', () => {
  const r = run(deadstock, { ...aged, bundlePerUnitUsd: 17, months: 24 });
  assert.equal(r.holdCents, -40000);
  assert.equal(r.breakEvenUnitPriceCents, 0);
  assert.equal(r.recommendation, 'bundle_discount');
});
test('limited sell-through can favor a deeper discount with wholesale remainder', () => {
  const r = run(deadstock, { ...aged, sellThroughPct: [10, 90, 100], months: 12 });
  assert.equal(r.optimalDiscountPct, 40);
  assert.equal(r.markdowns[1].cashCents, 113000);
  assert.equal(r.strategy, 'markdown');
});
test('wholesale can beat every markdown and invalid horizons are rejected', () => {
  assert.equal(run(deadstock, { ...aged, wholesalePerUnitUsd: 17 }).strategy, 'wholesale');
  invalid(deadstock, { ...aged, months: 0 });
});
