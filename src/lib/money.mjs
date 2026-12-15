import { z } from 'zod/v4';
import { check } from './common.mjs';

export const BPS = 10_000n;

// Parse the decimal spelling once. Never multiply a floating point USD amount by 100.
export function hundredths(value) {
  const text = String(value);
  check(['string', 'number'].includes(typeof value) && /^\d{1,13}(\.\d{1,2})?$/.test(text),
    'Expected a nonnegative decimal with up to two fractional digits');
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export function scaled(max, min = 0n) {
  return z.union([z.number().nonnegative(), z.string().max(16).regex(/^\d{1,13}(\.\d{1,2})?$/)])
    .transform(hundredths)
    .refine(value => value >= min && value <= max, `Expected ${min}–${max} hundredths`);
}

export const usd = scaled(100_000_000_000_000n);
export const positiveUsd = usd.refine(x => x > 0n, 'Expected a positive amount');
export const pct = scaled(BPS);
export const optionalCost = usd.prefault(0);
export const optionalRate = pct.prefault(0);

export function round(n, d) {
  check(d > 0n, 'Invalid divisor');
  return n < 0n ? -round(-n, d) : (2n * n + d) / (2n * d);
}

export function ceil(n, d) {
  check(n >= 0n && d > 0n, 'Expected a nonnegative ratio');
  return (n + d - 1n) / d;
}

export const charge = (amount, rate) => round(amount * rate, BPS);
export const ratioBps = (part, total) => total === 0n ? null : round(part * BPS, total);
export const positivePart = value => value > 0n ? value : 0n;

export function decimal(value) {
  const abs = value < 0n ? -value : value;
  return `${value < 0n ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}
