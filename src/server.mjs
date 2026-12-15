import { readFileSync } from 'node:fs';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod/v4';

import { invoke } from './lib/common.mjs';
import { landed } from './tools/landed.mjs';
import { promo } from './tools/promo.mjs';
import { eoq } from './tools/eoq.mjs';
import { deadstock } from './tools/deadstock.mjs';
import { pim } from './tools/pim.mjs';
import { tco } from './tools/tco.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
export const SERVER_NAME = 'gmv-pricing-inventory-ops-mcp';
export const SERVER_VERSION = pkg.version;
export const homepage = pkg.homepage;
export const tools = [landed, promo, eoq, deadstock, pim, tco];

const annotations = {
  readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
};

export function createPricingInventoryServer() {
  // Handle schema failures here so even invalid calls receive both result forms.
  const server = new Server({ name: SERVER_NAME, version: SERVER_VERSION }, { capabilities: { tools: {} } });
  const definitions = tools.map(({ name, title, description, schema }) => ({
    name, title, description, annotations,
    inputSchema: z.toJSONSchema(schema, { io: 'input', target: 'draft-7' }),
  }));
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: definitions }));
  // Preserve the original properties for the prototype guard before record parsing.
  const call = CallToolRequestSchema.extend({
    params: CallToolRequestSchema.shape.params.extend({ arguments: z.unknown().optional() }),
  });
  server.setRequestHandler(call, ({ params }) =>
    invoke(tools.find(t => t.name === params.name), params.arguments ?? {}));
  return server;
}
