# syntax=docker/dockerfile:1.7
# Multi-target image for Atlas365. Build with:
#   docker build -f infrastructure/docker/Dockerfile --target api    -t atlas365-api .
#   docker build -f infrastructure/docker/Dockerfile --target worker -t atlas365-worker .
#   docker build -f infrastructure/docker/Dockerfile --target web    -t atlas365-web .

ARG NODE_IMAGE=node:26-alpine

FROM ${NODE_IMAGE} AS base
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false

# --- dependency manifests (cached layer) ------------------------------------------
FROM base AS manifests
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/ai-core/package.json packages/ai-core/
COPY packages/ai-providers/package.json packages/ai-providers/
COPY packages/configuration/package.json packages/configuration/
COPY packages/database/package.json packages/database/
COPY packages/mcp-client/package.json packages/mcp-client/
COPY packages/security/package.json packages/security/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/source-connectors/package.json packages/source-connectors/

FROM manifests AS deps
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit

FROM manifests AS prod-deps
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --ignore-scripts

# --- build ---------------------------------------------------------------------------
FROM deps AS build
COPY tsconfig.base.json tsconfig.build.json ./
COPY packages ./packages
COPY apps ./apps
RUN npm run build:ts && npm run build -w @atlas365/web

# --- runtime: API --------------------------------------------------------------------
FROM base AS api
ENV NODE_ENV=production
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/packages ./packages
COPY --from=build --chown=node:node /app/apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
RUN mkdir -p /data/storage && chown node:node /data/storage
ENV STORAGE_DIR=/data/storage
USER node
WORKDIR /app/apps/api
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD wget -qO- http://127.0.0.1:3000/api/health/ready >/dev/null || exit 1
CMD ["node", "--enable-source-maps", "--import", "./dist/instrumentation.js", "dist/main.js"]

# --- runtime: migrations (one-shot) --------------------------------------------------
FROM api AS migrate
WORKDIR /app/packages/database
CMD ["node", "dist/migrate-cli.js"]

# --- runtime: worker -----------------------------------------------------------------
FROM base AS worker
ENV NODE_ENV=production
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/packages ./packages
COPY --from=build --chown=node:node /app/apps/worker/package.json ./apps/worker/package.json
COPY --from=build --chown=node:node /app/apps/worker/dist ./apps/worker/dist
RUN mkdir -p /data/storage && chown node:node /data/storage
ENV STORAGE_DIR=/data/storage
USER node
WORKDIR /app/apps/worker
CMD ["node", "--enable-source-maps", "dist/main.js"]

# --- runtime: web (static files behind nginx, proxies /api to the API) --------------
FROM nginxinc/nginx-unprivileged:1.29-alpine AS web
# Rendered to /etc/nginx/conf.d/default.conf at start; only ATLAS_* variables are substituted.
COPY infrastructure/docker/nginx.conf /etc/nginx/templates/default.conf.template
ENV ATLAS_API_UPSTREAM=http://api:3000 NGINX_ENVSUBST_FILTER=^ATLAS_
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
