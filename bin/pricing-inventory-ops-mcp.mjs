#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createPricingInventoryServer, homepage, SERVER_NAME, SERVER_VERSION, tools } from '../src/server.mjs';

const args = process.argv.slice(2);
const origin = new URL(homepage).origin;
const links = [homepage, origin + '/free-tools/inventory-abc-calculator', origin + '/reports/ecommerce-ai-pricing-index'];
if (args.length === 0) {
  const server = createPricingInventoryServer();
  await server.connect(new StdioServerTransport());
  const shutdown = async () => {
    await server.close();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} else if (args.length === 1 && ['--help', '-h', '--version', '-v'].includes(args[0])) {
  console.log(SERVER_NAME, 'v' + SERVER_VERSION);
  if (['--help', '-h'].includes(args[0])) {
    console.log('Usage: ' + SERVER_NAME + ' [--version | --help]');
    console.log('With no flags, serve six offline, read-only tools over stdio.');
    for (const tool of tools) console.log('  ' + tool.name + '  ' + tool.title);
  }
  console.log(links.join('\n'));
} else {
  console.error('Use --help for usage.');
  process.exitCode = 2;
}
