import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const bin = fileURLToPath(new URL('../bin/pricing-inventory-ops-mcp.mjs', import.meta.url));
const { cases } = JSON.parse(readFileSync(new URL('../eval/cases.json', import.meta.url), 'utf8'));

test('both CLI flags provide the version and all three links', () => {
  for (const flag of ['--version', '--help']) {
    const output = execFileSync(process.execPath, [bin, flag], { encoding: 'utf8' });
    assert.ok(output.includes('gmv-pricing-inventory-ops-mcp v1.0.0'));
    for (const path of ['tools/gmv-pricing-inventory-ops-mcp', 'free-tools/inventory-abc-calculator', 'reports/ecommerce-ai-pricing-index'])
      assert.ok(output.includes('https://gmv.dev/' + path));
  }
});

test('SDK stdio discovery, deterministic dual results and structured errors for all six tools', async t => {
  const client = new Client({ name: 'local-test', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bin] }));
  const { tools } = await client.listTools();
  assert.equal(tools.length, 6);
  for (const tool of tools) {
    assert.deepEqual(tool.annotations, {
      readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
    });
    assert.equal(tool.inputSchema.type, 'object');
    const sample = cases.find(c => c.tool === tool.name && !c.expectError);
    const call = args => client.callTool({ name: tool.name, arguments: args });
    const result = await call(sample.arguments);
    assert.equal(result.isError, false);
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
    assert.deepEqual(await call(sample.arguments), result);
    const bad = await call({});
    assert.equal(bad.isError, true);
    assert.equal(bad.structuredContent.error.code, 'INVALID_INPUT');
    assert.deepEqual(JSON.parse(bad.content[0].text), bad.structuredContent);
  }
  const bad = await client.callTool({ name: 'audit_pim_attribute_completeness',
    arguments: { products: [JSON.parse('{"__proto__":{"polluted":true}}')] } });
  assert.equal(bad.structuredContent.error.code, 'UNSAFE_KEY');
});
