FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498

LABEL org.opencontainers.image.title="gmv-pricing-inventory-ops-mcp" \
      org.opencontainers.image.description="Offline pricing, inventory, PIM and SaaS cost tools" \
      org.opencontainers.image.url="https://gmv.dev/tools/gmv-pricing-inventory-ops-mcp" \
      org.opencontainers.image.source="https://github.com/gmvdotdev/pricing-inventory-ops-mcp" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="1.0.0" \
      io.modelcontextprotocol.server.name="dev.gmv/pricing-inventory-ops-mcp"

ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
# An optional lockfile-only cache allows isolated builds without baking it into the image.
RUN --mount=type=bind,target=/context \
    if [ -d /context/.npm-cache ]; then \
      cp -R /context/.npm-cache /root/.npm && export npm_config_offline=true; \
    fi && npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force

COPY src ./src
COPY bin ./bin
USER node
ENTRYPOINT ["node", "/app/bin/pricing-inventory-ops-mcp.mjs"]
