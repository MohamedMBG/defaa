# syntax=docker/dockerfile:1.7

# The Arabic web application. TanStack Start builds through Nitro, whose default
# target in this repository is Cloudflare; NITRO_PRESET pins the container build
# to a plain Node server instead, which is what this image runs.
#
# The image serves the application only. `/api/v1` is routed to the API by the
# reverse proxy in front of both (infra/docker/Caddyfile) — the web server has
# no proxy of its own outside `vite dev`.
#
#   docker build -f infra/docker/web.Dockerfile -t dossier-calm/web .

ARG NODE_VERSION=24.15.0

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@10.33.1 --activate
WORKDIR /repo

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/config/package.json packages/config/
COPY packages/contracts/package.json packages/contracts/
COPY packages/database/package.json packages/database/
COPY packages/i18n/package.json packages/i18n/
COPY packages/observability/package.json packages/observability/
COPY packages/testing/package.json packages/testing/
COPY packages/ui/package.json packages/ui/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

FROM deps AS build
ENV NITRO_PRESET=node-server
COPY . .
# Turbo resolves the build order from the workspace graph: config,
# observability, contracts, and the Prisma client all have to exist before this
# package compiles, and listing them by hand is how that drifts.
RUN pnpm exec turbo run build --filter=@dossier-calm/web

# --- runtime ----------------------------------------------------------------
# Nitro bundles its own dependencies into .output, so the runtime image carries
# no node_modules at all.
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production
ENV PORT=3000
USER node
WORKDIR /app

COPY --from=build --chown=node:node /repo/apps/web/.output ./.output

EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
