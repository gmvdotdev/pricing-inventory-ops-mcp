import { z } from 'zod/v4';
import { check, count, label } from '../lib/common.mjs';
import { charge, optionalCost, optionalRate, pct, positiveUsd, ratioBps, round, scaled, usd } from '../lib/money.mjs';

const orderTier = z.strictObject({ aboveOrders: count, perOrderUsd: usd });
const gmvTier = z.strictObject({ aboveGmvUsd: usd, ratePct: pct });
const app = z.strictObject({
  name: label,
  baseMonthlyUsd: usd,
  orderTiers: z.array(orderTier).max(30).default([]),
  gmvTiers: z.array(gmvTier).max(30).default([]),
  gatewayPct: optionalRate,
  baselineGatewayPct: optionalRate,
  implementationUsd: optionalCost,
  migrationUsd: optionalCost,
  monthlyOpsHours: scaled(10_000_000n).prefault(0),
  hourlyRateUsd: optionalCost,
});
const scenario = z.strictObject({
  name: label, replace: z.array(label).min(1).max(15),
  replacementMonthlyUsd: usd, switchingUsd: optionalCost,
});

// Each threshold starts a marginal band. The first threshold is the included allowance.
function overage(volume, tiers, key, fee) {
  let total = 0n;
  for (const [i, tier] of tiers.entries()) {
    const start = BigInt(tier[key]);
    const next = tiers[i + 1];
    const end = next ? BigInt(next[key]) : volume;
    check(!next || end > start, 'Tier thresholds must increase strictly');
    if (volume > start) total += fee((end < volume ? end : volume) - start, tier);
  }
  return total;
}

export const tco = {
  name: 'estimate_ecommerce_saas_tco',
  title: 'Ecommerce SaaS stack TCO',
  description: 'Rank up to 15 apps by first-year costs with marginal order and GMV tiers, gateway differentials, setup and ops labor. Compare 12- and 36-month consolidation savings.',
  schema: z.strictObject({
    monthlyGmvUsd: positiveUsd.describe('Monthly merchandise volume shared by apps'),
    monthlyOrders: count.describe('Orders per month'),
    apps: z.array(app).min(1).max(15).describe('Unique app names. Enter marginal tiers in ascending order and gateway rates as percentages'),
    scenarios: z.array(scenario).max(15).default([]).describe('App names to replace with one all-in monthly quote and switching cost'),
  }),
  run({ monthlyGmvUsd: gmv, monthlyOrders, apps, scenarios }) {
    const drivers = apps.map(a => {
      check(!a.monthlyOpsHours || a.hourlyRateUsd, 'Ops hours require a positive hourly rate');
      const orders = overage(BigInt(monthlyOrders), a.orderTiers, 'aboveOrders', (n, t) => n * t.perOrderUsd);
      const volume = overage(gmv, a.gmvTiers, 'aboveGmvUsd', (n, t) => charge(n, t.ratePct));
      const gateway = charge(gmv, a.gatewayPct - a.baselineGatewayPct);
      const labor = round(a.monthlyOpsHours * a.hourlyRateUsd, 100n);
      const setup = a.implementationUsd + a.migrationUsd;
      const monthly = a.baseMonthlyUsd + orders + volume + gateway + labor;
      return {
        name: a.name, baseCents: a.baseMonthlyUsd, orderOverageCents: orders,
        gmvOverageCents: volume, gatewayDeltaCents: gateway, opsCents: labor,
        setupCents: setup, monthlyCents: monthly, annualCents: monthly * 12n + setup,
      };
    });
    drivers.sort((a, b) => a.annualCents === b.annualCents ? 0 : a.annualCents > b.annualCents ? -1 : 1);
    const byName = new Map(drivers.map(d => [d.name, d]));
    check(byName.size === apps.length, 'App names must be unique');
    const monthly = drivers.reduce((sum, d) => sum + d.monthlyCents, 0n);
    const setup = drivers.reduce((sum, d) => sum + d.setupCents, 0n);
    const annual = monthly * 12n + setup;
    const savings = scenarios.map(s => {
      check(new Set(s.replace).size === s.replace.length, 'Cannot replace one app twice');
      let recurring = -s.replacementMonthlyUsd;
      let upfront = -s.switchingUsd;
      for (const name of s.replace) {
        const driver = byName.get(name);
        check(driver, 'Unknown app in consolidation scenario');
        recurring += driver.monthlyCents;
        upfront += driver.setupCents;
      }
      return { name: s.name, monthlySavingsCents: recurring,
        savings12MonthsCents: recurring * 12n + upfront, savings36MonthsCents: recurring * 36n + upfront };
    });
    return {
      monthlyTcoCents: monthly, setupCents: setup, annualTcoCents: annual,
      tco36MonthsCents: monthly * 36n + setup, tcoToGmvBps: ratioBps(annual, gmv * 12n),
      drivers, savings,
    };
  },
};
