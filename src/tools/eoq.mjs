import { z } from 'zod/v4';
import { check, count, units } from '../lib/common.mjs';
import { BPS, ceil, pct, positiveUsd, round, scaled } from '../lib/money.mjs';

const scores = new Map([[90, 1.281552], [95, 1.644854], [97.5, 1.959964], [99, 2.326348]]);

// At the first q with q(q+1) >= 2DS/H, ordering one more unit no longer
// reduces annual cost. This avoids rounding a floating point square root.
function optimalLot(numerator, denominator) {
  let low = 0n;
  let high = 1n;
  const tooSmall = q => q * (q + 1n) * denominator < numerator;
  while (tooSmall(high)) high *= 2n;
  while (high - low > 1n) {
    const mid = (low + high) / 2n;
    if (tooSmall(mid)) low = mid;
    else high = mid;
  }
  return high;
}

export const eoq = {
  name: 'calculate_eoq_safety_stock',
  title: 'Economic order quantity and safety stock',
  description: 'Plan EOQ, safety stock, reorder point, cover and stockout date from demand and lead-time variability. Includes annual ordering and holding costs.',
  schema: z.strictObject({
    annualDemand: units.optional().describe('Annual demand in units, supply this or dailyDemand'),
    dailyDemand: scaled(100_000_000_000n, 1n).optional().describe('Mean daily units, up to two decimals'),
    dailyDemandStdDev: z.number().min(0).max(1e9).describe('Standard deviation of daily demand in units'),
    leadTimeDays: units.max(3650).describe('Average supplier lead time in days'),
    leadTimeStdDevDays: z.number().min(0).max(3650).default(0).describe('Standard deviation in days'),
    serviceLevelPct: z.union([...scores.keys()].map(v => z.literal(v))).default(95).describe('Cycle service level'),
    unitLandedCostUsd: positiveUsd.describe('Landed cost per unit'),
    holdingCostPct: pct.refine(v => v > 0n, 'Holding rate must be positive').describe('Annual carrying rate'),
    orderingCostUsd: positiveUsd.describe('Fixed cost per PO'),
    onHand: count.describe('Available stock'),
    inboundUnits: count.default(0).describe('Confirmed supply assumed available before depletion'),
    asOfDate: z.iso.date().describe('UTC inventory date YYYY-MM-DD'),
  }),
  run(a) {
    check((a.annualDemand === undefined) !== (a.dailyDemand === undefined), 'Supply exactly one of annualDemand or dailyDemand');
    const annual = a.dailyDemand === undefined ? BigInt(a.annualDemand) * 100n : a.dailyDemand * 365n;
    const holding = a.unitLandedCostUsd * a.holdingCostPct;
    const lot = optimalLot(2n * annual * a.orderingCostUsd * BPS, holding * 100n);
    const daily = Number(annual) / 36500;
    const zScore = scores.get(a.serviceLevelPct);
    const safety = BigInt(Math.ceil(zScore * Math.sqrt(
      a.leadTimeDays * a.dailyDemandStdDev ** 2 + (daily * a.leadTimeStdDevDays) ** 2,
    )));
    const reorder = safety + ceil(annual * BigInt(a.leadTimeDays), 36500n);
    const position = BigInt(a.onHand + a.inboundUnits);
    const cover = position * 36500n;
    const date = new Date(a.asOfDate + 'T00:00:00Z');
    date.setUTCDate(date.getUTCDate() + Number(ceil(cover, annual)));
    check(Number.isFinite(date.valueOf()) && date.getUTCFullYear() <= 9999, 'Stockout date outside calendar range');
    const carrying = round((lot + 2n * safety) * holding, 2n * BPS);
    const orders = round(annual * a.orderingCostUsd, 100n * lot);
    return {
      eoqUnits: lot, zScore, safetyStockUnits: safety, reorderPointUnits: reorder,
      inventoryPosition: position, reorderNow: position <= reorder,
      daysOfCover: Number(round(cover * 100n, annual)) / 100,
      stockoutDate: date.toISOString().slice(0, 10),
      annualHoldingCents: carrying, annualOrderingCents: orders, annualTotalCents: carrying + orders,
    };
  },
};
