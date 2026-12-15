import { z } from 'zod/v4';

export const MAX_BYTES = 5_000_000;
export const MAX_SKUS = 5_000;
export const count = z.int().min(0).max(1_000_000_000);
export const units = count.min(1);
export const label = z.string().trim().min(1).max(128);
export const dictionary = () => Object.create(null);

export class DomainError extends Error {
  constructor(message, code = 'INVALID_INPUT') {
    super(message);
    this.code = code;
  }
}

export function check(condition, message, code) {
  if (!condition) throw new DomainError(message, code);
}

const blocked = new Set(['__proto__', 'constructor', 'prototype']);

// Check raw arguments before schema parsing can discard keys or expand large arrays.
function guard(value, depth = 0) {
  check(depth <= 10, 'Arguments nested too deeply');
  if (typeof value === 'string') {
    check(value.length <= MAX_BYTES, 'String exceeds 5 MB', 'PAYLOAD_TOO_LARGE');
    check(!blocked.has(value.trim()), 'Reserved identifier', 'UNSAFE_KEY');
  } else if (Array.isArray(value)) {
    check(value.length <= MAX_SKUS, 'Array exceeds 5,000 entries', 'PAYLOAD_TOO_LARGE');
    for (const item of value) guard(item, depth + 1);
  } else if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    check(proto === null || proto === Object.prototype, 'Unexpected prototype', 'UNSAFE_KEY');
    for (const key of Object.keys(value)) {
      check(!blocked.has(key), 'Reserved property name', 'UNSAFE_KEY');
      guard(value[key], depth + 1);
    }
  }
}

function result(structuredContent, isError = false) {
  const text = JSON.stringify(structuredContent, (_, value) => {
    if (typeof value !== 'bigint') return value;
    const integer = Number(value);
    check(Number.isSafeInteger(integer), 'Result exceeds JSON safe integer range', 'OVERFLOW');
    return integer;
  });
  return { content: [{ type: 'text', text }], structuredContent: JSON.parse(text), isError };
}

export function invoke(tool, args) {
  try {
    check(tool, 'Unknown tool', 'UNKNOWN_TOOL');
    guard(args);
    check(Buffer.byteLength(JSON.stringify(args)) <= MAX_BYTES, 'Arguments exceed 5 MB', 'PAYLOAD_TOO_LARGE');
    const parsed = tool.schema.safeParse(args);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new DomainError(`${issue.path.join('.') || 'arguments'}: ${issue.message.slice(0, 250)}`);
    }
    return result(tool.run(parsed.data));
  } catch (err) {
    if (!(err instanceof DomainError)) throw err;
    return result({ error: { code: err.code, message: err.message } }, true);
  }
}
