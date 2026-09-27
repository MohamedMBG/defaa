# syntax=docker/dockerfile:1.7

# The API image. Built from the repository root, because a pnpm workspace
# package cannot be installed without the lockfile and the manifests of every
# package it depends on.
#
#   docker build -f infra/docker/api.Dockerfile -t defaa/api .

ARG NODE_VERSION=24.15.0

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@10.33.1 --activate
WORKDIR /repo

# --- dependencies -----------------------------------------------------------
# Only the manifests are copied first, so a source-only change does not
# invalidate the install layer.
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

# --- build ------------------------------------------------------------------
FROM deps AS build
COPY . .
# Turbo resolves the build order from the workspace graph: config,
# observability, contracts, and the Prisma client all have to exist before this
# package compiles, and listing them by hand is how that drifts.
RUN pnpm exec turbo run build --filter=@defaa/api

# --- runtime ----------------------------------------------------------------
# The dependency tree is carried over from the build stage rather than
# reinstalled with --prod. Prisma's client is generated code that lives inside
# node_modules, and a second, separately-resolved install is a tree the
# generated client was never generated against — the failure mode is a runtime
# "did you run prisma generate", found in production rather than here. Carrying
# one tree costs image size and buys the guarantee that the client and the
# schema it came from are the same pair the build verified.
FROM base AS runtime
ENV NODE_ENV=production
# `node` exists in the base image and owns nothing it can modify.
USER node
WORKDIR /repo

COPY --from=build --chown=node:node /repo/node_modules /repo/node_modules
COPY --from=build --chown=node:node /repo/packages /repo/packages
COPY --from=build --chown=node:node /repo/apps/api/node_modules /repo/apps/api/node_modules
COPY --from=build --chown=node:node /repo/apps/api/dist /repo/apps/api/dist
# The OFL Arabic font the PDF exporters embed. Shipped with the image so a
# generated طلب تبليغ or طلب تنفيذ never depends on a host font — and never
# silently loses its Arabic, its amounts, or its dates to a missing glyph.
COPY --from=build --chown=node:node /repo/apps/api/assets /repo/apps/api/assets
# The legal-ingestion CLI reads reviewed source text from this directory. Keep
# it in the API image so an operator can perform the audited, idempotent import
# against the deployed database without copying a corpus through a browser or
# exposing it through an HTTP endpoint.
COPY --from=build --chown=node:node /repo/legal-data /repo/legal-data
COPY --from=build --chown=node:node /repo/apps/api/package.json /repo/apps/api/package.json
COPY --from=build --chown=node:node /repo/package.json /repo/package.json
COPY --from=build --chown=node:node /repo/infra/docker/api-entrypoint.sh /usr/local/bin/defaa-api-entrypoint
RUN chmod 755 /usr/local/bin/defaa-api-entrypoint

EXPOSE 3001
WORKDIR /repo/apps/api
# The entrypoint keeps migrations and application startup in one image-owned
# command. It execs Node after migration, so PID 1 still receives SIGTERM.
CMD ["/usr/local/bin/defaa-api-entrypoint"]
