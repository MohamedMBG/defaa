# Dossier Calm

Moroccan law firm management system. The current repository contains the first
Milestone 0 foundation plus the preserved frontend prototype.

The product promise is:

> Open the system and immediately know what needs attention. Open a dossier and
> understand it in one minute. Record an event once and let the system organise
> the follow-up.

## Current Status

This is not a production-ready legal system yet.

- `apps/web` is the existing Vite/TanStack frontend prototype using fictional
  local data.
- `apps/api` is a NestJS API skeleton with health/readiness/version endpoints.
- `apps/worker` is a background worker skeleton with health endpoints.
- `packages/database` contains the initial identity and tenancy Prisma schema.
- `packages/config` validates OIDC/session settings, but real login, callback,
  logout, session revocation, tenant-scoped persistence, document storage,
  notifications, and legal workflows are not implemented yet.

## Requirements

- Node.js `24.15.0` (`.nvmrc`)
- pnpm `10.33.1`
- Docker Desktop or compatible Docker Compose runtime

## Setup

```powershell
pnpm install
Copy-Item .env.example .env
pnpm infra:up
pnpm db:generate
pnpm dev
```

The `.env.example` file contains local placeholder values only. Never use real
client data, case data, credentials, or legal documents in development.

## Common Commands

```sh
pnpm dev          # run web, api, and worker through Turbo
pnpm dev:web      # frontend prototype
pnpm dev:api      # NestJS API
pnpm dev:worker   # worker health server
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm format:check
pnpm run check
pnpm infra:down
```

## Project Map

```text
apps/
  web/       Vite/TanStack frontend prototype
  api/       NestJS API skeleton
  worker/    Worker skeleton
packages/
  config/          Environment validation
  contracts/       Shared schemas
  database/        Prisma schema and tooling
  i18n/            Shared locale defaults
  observability/   Structured logging/redaction
  testing/         Fictional test-data helpers
  ui/              Shared UI token placeholder
docs/
  api/
  architecture/
  product/
  runbooks/
  security/
  testing/
infra/docker/
```

## Documentation

- `MASTER_IMPLEMENTATION_PLAN.md` - approved roadmap and milestone gates.
- `AGENTS.md` - contributor contract.
- `docs/architecture/overview.md` - current implemented architecture.
- `docs/architecture/decisions/` - accepted architecture decisions.
- `docs/product/domain-model.md` - canonical domain hierarchy.
- `docs/product/features.md` - frontend prototype feature catalogue.
- `docs/runbooks/local-development.md` - local setup and health checks.
- `docs/security/permissions.md` - current authorization status and target
  evaluation order.
- `docs/testing/strategy.md` - current and upcoming test coverage.

## Safety Rules

- Use fictional Moroccan-style demo data only.
- Do not add secrets or real identifiers to `.env`, fixtures, docs, tests, logs,
  screenshots, or prompts.
- UI permission controls in the prototype are not security boundaries.
- Start product implementation at the earliest incomplete milestone in
  `MASTER_IMPLEMENTATION_PLAN.md`.
