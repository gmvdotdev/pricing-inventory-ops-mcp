import assert from 'node:assert/strict';
import { invoke } from '../src/lib/common.mjs';

export function run(tool, args) {
  const result = invoke(tool, args);
  assert.equal(result.isError, false, result.content[0].text);
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  return result.structuredContent;
}

export function invalid(tool, args, code = 'INVALID_INPUT') {
  const result = invoke(tool, args);
  assert.equal(result.isError, true);
  assert.equal(result.structuredContent.error.code, code);
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
}
