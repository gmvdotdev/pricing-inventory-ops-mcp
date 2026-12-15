import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pim } from '../src/tools/pim.mjs';
import { tco } from '../src/tools/tco.mjs';
import { dictionary } from '../src/lib/common.mjs';
import { run, invalid } from './helpers.mjs';

const item = { sku: 'ONE', gtin: '001234567890', brand: 'Example', weightKg: 2.5, costPerItemUsd: 0,
  lengthCm: 1, widthCm: 2, heightCm: 3, countryOfOrigin: 'JP', hsCode: '123456', images: ['x.png'], taxCode: 'T' };
const app = { name: 'PIM', baseMonthlyUsd: 50 };
const plan = { monthlyGmvUsd: 10000, monthlyOrders: 1600, apps: [app] };

test('catalog reports all four profiles separately, zero recorded cost is valid', () => {
  const r = run(pim, { products: [item, { ...item, sku: 'TWO', gtin: '0123' }] });
  assert.equal(r.channels.shopify.readinessPct, 100);
  assert.equal(r.channels.woocommerce.readinessPct, 100);
  assert.equal(r.channels.amazon.readinessPct, 50);
  assert.equal(r.channels.google_shopping.missingFields.gtin, 1);
});
test('missing SKU uses row identity and blank options only block variants', () => {
  const r = run(pim, { products: [item, { ...item, sku: ' ', isVariant: true, variantOptions: ['  '] }], channels: ['shopify'] });
  assert.deepEqual(r.topBlockingSkus[0], { row: 2, sku: null, blockers: 2, missingByChannel: { shopify: ['sku', 'variantOptions'] } });
});
test('dimensional and customs problems are ranked ahead of a single missing identifier', () => {
  const r = run(pim, { products: [{ ...item, gtin: null }, { ...item, sku: 'TWO', heightCm: 0, hsCode: 'X', countryOfOrigin: 'Japan' }] });
  assert.equal(r.topBlockingSkus[0].sku, 'TWO');
  assert.deepEqual(r.topBlockingSkus[0].missingByChannel.amazon, ['heightCm', 'hsCode', 'countryOfOrigin']);
});
test('null-prototype dictionaries and recursive guards handle hostile fields and values', () => {
  assert.equal(Object.getPrototypeOf(dictionary()), null);
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    invalid(pim, { products: [{ sku: ' ' + key }] }, 'UNSAFE_KEY');
    invalid(pim, { products: [{ [key]: { polluted: 1 } }] }, 'UNSAFE_KEY');
    invalid(tco, { ...plan, apps: [{ ...app, name: key }] }, 'UNSAFE_KEY');
  }
  invalid(pim, { products: [Object.create({ sku: 'inherited' })] }, 'UNSAFE_KEY');
  assert.equal({}.polluted, undefined);
});
test('duplicate SKUs, duplicate channels, unknown fields and empty batches are rejected', () => {
  invalid(pim, { products: [item, item] });
  invalid(pim, { products: [], channels: ['amazon'] });
  invalid(pim, { products: [item], channels: ['shopify', 'shopify'] });
  invalid(pim, { products: [item], channel: 'amazon' });
});
test('5,000 SKUs accepted with bounded output and stable tie order, 5,001 rejected', () => {
  const products = Array.from({ length: 5000 }, (_, i) => ({ sku: String(i) }));
  const r = run(pim, { products });
  assert.equal(r.blockedCount, 5000);
  assert.equal(r.topBlockingSkus.length, 20);
  assert.equal(r.topBlockingSkus[19].row, 20);
  invalid(pim, { products: [...products, item] }, 'PAYLOAD_TOO_LARGE');
});
test('the aggregate 5 MB limit counts UTF-8 bytes', () => {
  const images = Array(10).fill('猫'.repeat(2000));
  invalid(pim, { products: Array.from({ length: 85 }, (_, i) => ({ sku: String(i), images })) }, 'PAYLOAD_TOO_LARGE');
});
test('marginal order and GMV tiers charge each band only once', () => {
  const a = { ...app, orderTiers: [{ aboveOrders: 1000, perOrderUsd: 0.1 }, { aboveOrders: 1250, perOrderUsd: 0.02 }],
    gmvTiers: [{ aboveGmvUsd: 5000, ratePct: 1 }, { aboveGmvUsd: 8000, ratePct: 0.5 }] };
  const [r] = run(tco, { ...plan, apps: [a] }).drivers;
  assert.equal(r.orderOverageCents, 3200);
  assert.equal(r.gmvOverageCents, 4000);
  assert.equal(r.monthlyCents, 12200);
  assert.equal(run(tco, { ...plan, monthlyOrders: 1000, monthlyGmvUsd: 5000, apps: [a] }).monthlyTcoCents, 5000);
});
test('fractional operations hours, gateway credits and setup costs reconcile across horizons', () => {
  const r = run(tco, { ...plan, apps: [app, { name: 'ERP', baseMonthlyUsd: 100, gatewayPct: 2.7, baselineGatewayPct: 2.9,
    monthlyOpsHours: 1.25, hourlyRateUsd: 40, implementationUsd: 500, migrationUsd: 100 }] });
  assert.equal(r.drivers[0].name, 'ERP');
  assert.equal(r.drivers[0].gatewayDeltaCents, -2000);
  assert.equal(r.monthlyTcoCents, 18000);
  assert.equal(r.annualTcoCents, 276000);
  assert.equal(r.tco36MonthsCents, 708000);
  assert.equal(r.tcoToGmvBps, 230);
});
test('consolidation can lose in year one but save over three years', () => {
  const scenario = { name: 'Suite', replace: ['PIM'], replacementMonthlyUsd: 40, switchingUsd: 200 };
  const r = run(tco, { ...plan, scenarios: [scenario] });
  assert.equal(r.savings[0].savings12MonthsCents, -8000);
  assert.equal(r.savings[0].savings36MonthsCents, 16000);
  for (const replace of [['missing'], ['PIM', 'PIM']]) invalid(tco, { ...plan, scenarios: [{ ...scenario, replace }] });
});
test('stack accepts 1–15 unique apps and rejects duplicate tier boundaries', () => {
  const apps = Array.from({ length: 15 }, (_, i) => ({ ...app, name: String(i) }));
  assert.equal(run(tco, { ...plan, apps }).drivers.length, 15);
  invalid(tco, { ...plan, apps: [] });
  invalid(tco, { ...plan, apps: [...apps, app] });
  invalid(tco, { ...plan, apps: [app, app] });
  invalid(tco, { ...plan, apps: [{ ...app, orderTiers: Array(2).fill({ aboveOrders: 0, perOrderUsd: 1 }) }] });
});
