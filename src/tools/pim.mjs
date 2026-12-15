import { z } from 'zod/v4';
import { check, dictionary, MAX_SKUS } from '../lib/common.mjs';
import { ratioBps, usd } from '../lib/money.mjs';

const core = ['sku', 'brand', 'images', 'weightKg', 'costPerItemUsd'];
const dimensions = ['lengthCm', 'widthCm', 'heightCm'];
const customs = ['hsCode', 'countryOfOrigin'];
const fields = {
  shopify: [...core, 'taxCode', ...customs],
  woocommerce: [...core, 'taxCode', ...dimensions],
  amazon: [...core, 'gtin', ...dimensions, ...customs],
  google_shopping: [...core, 'gtin', 'taxCode'],
};
const channels = Object.keys(fields);
const text = z.string().trim().max(128).nullish();
const measure = z.number().nonnegative().max(1e9).nullish();
const product = z.strictObject({
  sku: text, gtin: text, brand: text, taxCode: text,
  weightKg: measure, lengthCm: measure, widthCm: measure, heightCm: measure,
  hsCode: text, countryOfOrigin: text,
  images: z.array(z.string().trim().max(2048)).max(30).nullish(),
  isVariant: z.boolean().default(false),
  variantOptions: z.array(z.string().trim().max(128)).max(20).nullish(),
  costPerItemUsd: usd.nullish(),
});

function complete(row, key) {
  const value = row[key];
  if (value == null) return false;
  if (key === 'gtin') return /^(?:\d{8}|\d{12,14})$/.test(value);
  if (key === 'countryOfOrigin') return /^[a-z]{2}$/i.test(value);
  if (key === 'hsCode') return /^\d{6,10}$/.test(value);
  if (key === 'costPerItemUsd') return true; // Zero can be a recorded cost.
  if (Array.isArray(value)) return value.some(Boolean);
  return Boolean(value);
}

export const pim = {
  name: 'audit_pim_attribute_completeness',
  title: 'PIM attribute completeness by channel',
  description: 'Lint up to 5,000 products against operational Shopify, WooCommerce, Amazon and Google Shopping profiles. Rank blocking SKUs and count missing fields per channel.',
  schema: z.strictObject({
    products: z.array(product).min(1).max(MAX_SKUS).describe('Catalog rows. Supply GTIN and HS as digit strings, images and variant options as arrays'),
    channels: z.array(z.enum(channels)).min(1).max(4).default(channels).describe('Distinct channel profiles to audit'),
  }),
  run({ products, channels }) {
    check(new Set(channels).size === channels.length, 'Duplicate channel');
    const seen = new Set();
    const blocked = [];
    const summary = dictionary();
    for (const name of channels) summary[name] = { readyCount: 0, missingFields: dictionary() };
    for (const [i, row] of products.entries()) {
      check(!row.sku || !seen.has(row.sku), 'Duplicate SKU at row ' + (i + 1));
      seen.add(row.sku);
      const missingByChannel = dictionary();
      let blockers = 0;
      for (const name of channels) {
        const stats = summary[name];
        const missing = fields[name].filter(key => !complete(row, key));
        if (row.isVariant && !complete(row, 'variantOptions')) missing.push('variantOptions');
        if (!missing.length) {
          stats.readyCount++;
          continue;
        }
        missingByChannel[name] = missing;
        blockers += missing.length;
        for (const key of missing) stats.missingFields[key] = (stats.missingFields[key] ?? 0) + 1;
      }
      if (blockers) blocked.push({ row: i + 1, sku: row.sku || null, blockers, missingByChannel });
    }
    for (const stats of Object.values(summary)) {
      stats.readinessPct = Number(ratioBps(BigInt(stats.readyCount), BigInt(products.length))) / 100;
    }
    blocked.sort((a, b) => b.blockers - a.blockers || a.row - b.row);
    return {
      skuCount: products.length, channels: summary,
      blockedCount: blocked.length, topBlockingSkus: blocked.slice(0, 20),
    };
  },
};
