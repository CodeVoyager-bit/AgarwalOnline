# The shop on its own server (Hostinger VPS, deployed by Coolify). Vercel never reads this file.
# Coolify passes the two build arguments (docs/hosting/HOSTINGER_RUNBOOK.md); by hand:
#   docker build --build-arg NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=… --build-arg SOURCE_COMMIT=$(git rev-parse HEAD) .

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The same key for every build keeps server actions (basket, checkout, forms) working on a page that was
# opened before a deploy; the commit is each deploy's id, so Next reloads such a page instead of failing.
ARG NEXT_SERVER_ACTIONS_ENCRYPTION_KEY
ARG SOURCE_COMMIT
ENV NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=$NEXT_SERVER_ACTIONS_ENCRYPTION_KEY \
    NEXT_DEPLOYMENT_ID=$SOURCE_COMMIT \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT=standalone
RUN npm run build

FROM node:22-bookworm-slim AS run
WORKDIR /app
ARG SOURCE_COMMIT
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_DEPLOYMENT_ID=$SOURCE_COMMIT \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
# Chromium for bill PDFs (src/lib/documents/pdf.ts): the build this playwright-core expects, with the
# system libraries it needs. Installed by its own CLI, then the CLI is thrown away.
COPY --from=deps /app/node_modules/playwright-core /tmp/playwright-core
# tini as process 1: Next already finishes its requests on SIGTERM, but Chromium's helper processes that
# outlive a crashed PDF render are handed to process 1, and Node never reaps them (they'd pile up as zombies)
RUN node /tmp/playwright-core/cli.js install --with-deps --only-shell chromium \
    && apt-get update && apt-get install -y --no-install-recommends tini \
    && rm -rf /tmp/playwright-core /var/lib/apt/lists/*
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# the trimmed standalone copy of playwright-core misses files it reads at run time (browsers.json): the whole package
COPY --from=deps /app/node_modules/playwright-core ./node_modules/playwright-core
COPY --chown=node:node scripts/cron.mjs scripts/migrate-photos-to-disk.mjs scripts/scrub-staging.mjs ./scripts/
# uploaded photos: mount a persistent volume here, or every deploy loses them
RUN mkdir -p .local/uploads && chown -R node:node .local
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server.js"]
