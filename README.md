# GMV Pricing & Inventory Operations MCP

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-gmvdotdev-pricing-inventory-ops-mcp-59009375/badge.svg)](https://www.tensorblock.co/mcp/servers/github-gmvdotdev-pricing-inventory-ops-mcp-59009375)

Six read-only tools for pricing, inventory planning and software costs. The server runs over local stdio with Node.js 20+, the official MCP SDK and Zod. It costs $0 to run, requires no API keys and makes no network calls. MIT licensed.

[GMV tool page](https://gmv.dev/tools/gmv-pricing-inventory-ops-mcp) · [Source](https://github.com/gmvdotdev/pricing-inventory-ops-mcp) · [Evaluation cases](eval/cases.json) · [Execution proof](eval/mcp-proof.json)

Use the [Inventory ABC Calculator](https://gmv.dev/free-tools/inventory-abc-calculator) to choose SKUs for replenishment or clearance. For software comparisons, start with the [Ecommerce AI Pricing Index](https://gmv.dev/reports/ecommerce-ai-pricing-index). For a **Plytix pricing** review, enter the subscription quote and catalog labor. For **Cin7 integrations**, include connector fees, migration work and order limits. All rates and costs come from your inputs.

## Local setup

From this package directory, install the locked dependencies once. On a machine with a populated npm cache, add `--offline` to the install command. Installation on a fresh machine requires dependency access.

```sh
npm ci --ignore-scripts
node bin/pricing-inventory-ops-mcp.mjs --version
node bin/pricing-inventory-ops-mcp.mjs --help
npm test
```

The npm package is `@gmvdotdev/pricing-inventory-ops-mcp`, the executable is `gmv-pricing-inventory-ops-mcp`, and the registry identifier is `dev.gmv/pricing-inventory-ops-mcp`. Launching without flags starts stdio. The server reads arguments in memory and writes protocol responses only. Your MCP client controls its own storage and model access.

### Claude Code and Codex

Run the command for your client from the package directory.

```sh
claude mcp add --transport stdio gmv-ops -- node "$PWD/bin/pricing-inventory-ops-mcp.mjs"
codex mcp add gmv-ops -- node "$PWD/bin/pricing-inventory-ops-mcp.mjs"
```

### Cursor, Claude Desktop, Windsurf and VS Code

Merge this entry into Cursor's `.cursor/mcp.json`, Claude Desktop's `claude_desktop_config.json` or Windsurf's `mcp_config.json`. Replace the absolute path. For VS Code use `.vscode/mcp.json` with the top-level key `servers` and add `"type": "stdio"` to the entry.

```json
{
  "mcpServers": {
    "gmv-ops": {
      "command": "node",
      "args": ["/absolute/path/to/pricing-inventory-ops-mcp/bin/pricing-inventory-ops-mcp.mjs"]
    }
  }
}
```

### Docker

```sh
docker build -t gmv-pricing-inventory-ops-mcp .
docker run --rm -i --network=none gmv-pricing-inventory-ops-mcp
```

The image runs as `node`. To use Docker in the client config, set the command to `docker` and the arguments to `["run","--rm","-i","--network=none","gmv-pricing-inventory-ops-mcp"]`. For an isolated build, pre-cache the pinned Node 22 Alpine base and place the locked npm tarball cache under `.npm-cache/_cacache/content-v2/`. The build uses offline npm when that cache is present. Keep it out of version control.

## Input and output conventions

All tool arguments are JSON objects of at most 5,000,000 UTF-8 bytes. Monetary values are nonnegative USD numbers or plain decimal strings with at most two fractional digits. Percentages use the same format, so 2.9 means 290 basis points. Unspecified optional charges default to zero. Unknown fields, reserved prototype names, excess precision and unsafe integer results return `isError: true` with an error code and message.

Money and rates use BigInt cents and basis points. Charges round to the nearest cent with ties away from zero. Output cents are JSON integers. Each result includes both JSON text in `content` and the equivalent object in `structuredContent`. All tools declare read-only, non-destructive, idempotent, closed-world annotations.

### calculate_landed_cost_tariff

```json
{"unitCostUsd":4.52,"quantity":1,"tariffPct":25,"sellingPriceUsd":10}
```

A $1.13 duty brings the unit to $5.65. Preserving the original margin requires $12.50. Use the EXW or FOB factory price and enter remaining air or ocean freight as `freightUsd`. Insurance applies to goods plus freight. Duty applies to factory value only. Brokerage and drayage are shipment totals. Receiving is per unit. Gross margins include the proportional marketplace/payment fee. The required price rounds up using unrounded shipment allocations and either `targetMarginPct` or the exact pre-duty margin. Tariff rates up to 1,000% are supported. This is a planning assumption for the duty base.

### simulate_tiered_promo_floor

```json
{"unitPriceUsd":50,"quantity":2,"unitCogsUsd":20,"fulfillmentUsd":5,"offer":{"type":"bogo","buy":1,"get":1,"discountPct":100}}
```

Include free units in quantity. Complete BOGO groups repeat. Other offers are `{"type":"percent","discountPct":10}`, `{"type":"fixed","discountUsd":5}` and `{"type":"tiered","tiers":[{"spendUsd":100,"saveUsd":20}]}`. The highest qualifying threshold wins. List thresholds in ascending order.

Net contribution subtracts the combined payment and return reserve on discounted sales, all unit costs, pick/pack and shipping subsidy. Refunds have no salvage credit. The comparison uses the same full-price basket. `maxSafeDiscountPct` searches whole basis points for nonnegative contribution and is null for a loss at full price. `requiredLiftPct` is the smallest relative order or conversion increase in basis-point increments that **beats** baseline profit. It is null at zero or negative contribution.

### calculate_eoq_safety_stock

```json
{"annualDemand":3650,"dailyDemandStdDev":3,"leadTimeDays":9,"leadTimeStdDevDays":1,"serviceLevelPct":95,"unitLandedCostUsd":10,"holdingCostPct":20,"orderingCostUsd":50,"onHand":80,"inboundUnits":20,"asOfDate":"2026-12-27"}
```

Supply either annual units or `dailyDemand` on a 365-day basis. EOQ chooses the integer lot minimizing ordering plus carrying costs. Annual holding includes half the lot and safety stock. Safety stock rounds up the service Z score times the square root of `lead days × daily variance + daily mean² × lead-time variance`, assuming independence. Service levels are 90, 95 (default), 97.5 and 99 percent. The reorder point adds expected lead-time demand rounded up. Cover assumes all inbound units arrive before depletion. The projected UTC date adds whole days of cover rounded up to the supplied date.

### calculate_deadstock_liquidation

```json
{"quantity":100,"unitPriceUsd":20,"unitCostUsd":10,"storagePerUnitUsd":1,"months":6,"wholesalePerUnitUsd":5,"bundlePerUnitUsd":10,"sellThroughPct":[25,90,100]}
```

Compare immediate proceeds against a full-price sale after storage, aging fees and monthly simple capital cost on inventory. Original acquisition cost is sunk. The optional sell-through percentages correspond to 20%, 40% and 60% markdowns, defaulting to full clearance. Unsold units earn wholesale salvage. `optimalDiscountPct` selects the best tested markdown. `breakEvenUnitPriceCents` is the full-clearance price floor against holding. `monthsToWipeout` is null when carrying is free. Ties favor holding, then bundling, markdown and wholesale.

### audit_pim_attribute_completeness

```json
{"products":[{"sku":"A","brand":"Example","costPerItemUsd":5,"weightKg":1,"images":["a.jpg"],"taxCode":"T","hsCode":"442199","countryOfOrigin":"US"}]}
```

Audit up to 5,000 unique SKUs. These operational profiles check completeness and basic formats. They cannot certify marketplace acceptance. All require SKU, brand, images, positive weight and recorded unit cost. Variants need `isVariant: true` and a nonblank entry in `variantOptions`.

| Profile | Additional checks |
| --- | --- |
| shopify | Tax code, HS code and origin |
| woocommerce | Tax code, length, width and height in cm |
| amazon | GTIN, dimensions, HS code and origin |
| google_shopping | GTIN and tax code |

Use digit strings for GTIN (8, 12–14 digits) and HS codes (6–10 digits), and two-letter origin codes. Readiness is the percentage of rows passing every check for a channel. Missing-field counts include all rows. The top 20 blockers rank by missing field/channel pairs with input order breaking ties.

### estimate_ecommerce_saas_tco

```json
{"monthlyGmvUsd":100000,"monthlyOrders":1500,"apps":[{"name":"ERP","baseMonthlyUsd":200,"orderTiers":[{"aboveOrders":1000,"perOrderUsd":0.10}],"monthlyOpsHours":2.5,"hourlyRateUsd":40}],"scenarios":[{"name":"Suite","replace":["ERP"],"replacementMonthlyUsd":300,"switchingUsd":400}]}
```

Enter 1–15 named apps. Order and GMV tiers apply marginally above each ascending threshold. For example `"gmvTiers":[{"aboveGmvUsd":50000,"ratePct":0.1}]` charges 0.1% on excess volume. The gateway adjustment is the quoted rate less the baseline on the same GMV. Enter it only for the app that incurs it. A lower rate gives a credit. Volume, rates and labor stay constant. First-year and 36-month costs include migration and implementation once. Ranking and TCO as a share of GMV use year one. Savings compare new purchases, avoiding replaced setup fees and paying switching costs once.

## Verification

Run `npm test` locally. In the GMV monorepo run `node scripts/qa-mcp.mjs --dir mcp-servers/pricing-inventory-ops-mcp` from the root with Docker available. It exercises real stdio calls and writes `eval/mcp-proof.json`. Check that `dockerNetworkNoneVerified` is true.
