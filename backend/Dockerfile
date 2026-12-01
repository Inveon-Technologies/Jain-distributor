# syntax=docker/dockerfile:1.7
# Jain Distributor API – hardened production image.
#  - multi-stage: compilers, dev dependencies and npm never reach the runtime image
#  - runs as the unprivileged "node" user (uid 1000) and works with a read-only root filesystem
#  - OS packages are upgraded at build time so security fixes land without waiting for a new base tag

ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force

FROM ${NODE_IMAGE} AS runtime
LABEL org.opencontainers.image.title="jain-distributor-api" \
      org.opencontainers.image.source="https://github.com/Inveon-Technologies/Jain-distributor"
RUN apk upgrade --no-cache \
 # npm/npx/corepack are not needed at runtime and carry their own CVEs.
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn*
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app
COPY --from=prod-deps --chown=root:root /app/node_modules ./node_modules
COPY --from=build --chown=root:root /app/dist ./dist
COPY --chown=root:root migrations ./migrations
COPY --chown=root:root package.json ./
# Code is owned by root and read-only for the app user, so a compromised process cannot modify it.
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" >/dev/null || exit 1
# Pending migrations are applied on start (guarded by an advisory lock), then the server listens.
CMD ["node", "dist/index.js"]
