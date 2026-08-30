# Dossier Calm

**نظام إدارة مكتب المحاماة** — a management system for Moroccan law firms. The
current repository contains a working modular-monolith foundation and an
Arabic-only web application. It is under active development and is not yet a
production release.

This is internal law-firm software. Its only users are the lawyer or firm
administrator and the assistants that account creates. Public owner onboarding
creates only an internal cabinet account; there is no client portal, public
case tracking, or lawyer directory, and the user interface is Arabic-only and
fully RTL. See ADR 0007 and `AGENTS.md` §1.1.

The product promise is:

> Open the system and immediately know what needs attention. Open a dossier and
> understand it in one minute. Record an event once and let the system organise
> the follow-up.

## Current Status

This is not a production-ready legal system yet.

- `apps/web` is a TanStack Start application with native email/password session
  handling; legacy OIDC remains optional, and
  API-backed team, party, client, dossier, hearing, deadline, task, calendar,
  and dashboard workflows. Document and several office-operation screens still
  contain explicitly fictional placeholders.
- `apps/api` is a NestJS modular monolith with secure sessions, tenant and
  per-dossier authorization, validation, audit events, and the implemented
  legal-domain resources above.
- `apps/worker` currently exposes its health boundary; reminder delivery and
  document-processing jobs are not implemented.
- `packages/database` contains the tenant-owned Prisma schema, forward-only
  migrations, forced PostgreSQL RLS, and database-backed isolation tests.
- `packages/config` validates OIDC/session settings. Secure document storage,
  notification/enforcement files, finances, templates, reporting, backup
  automation, and production deployment remain incomplete.

## Requirements

- Node.js `24.15.0` (`.nvmrc`)
- pnpm `10.33.1`
- Docker Desktop or compatible Docker Compose runtime

## Setup

```powershell
pnpm install
Copy-Item .env.example .env
pnpm db:generate
pnpm dev
```

`pnpm dev` starts Docker Compose itself and waits for Postgres, Redis, and
Keycloak to report healthy before booting the apps, so the API never starts
against a database that is not listening yet. Run `pnpm dev:infra` on its own
to bring the stack up without the apps.

The `.env.example` file contains local placeholder values only. Never use real
client data, case data, credentials, or legal documents in development.

## Common Commands

```sh
pnpm dev          # start infrastructure, then web, api, and worker through Turbo
pnpm dev:infra    # start Docker Compose and wait for it to become healthy
pnpm dev:web      # Arabic web application
pnpm dev:api      # NestJS API
pnpm dev:worker   # worker health server
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm format:check
pnpm run check
pnpm infra:down
pnpm infra:logs
```

## Project Map

```text
apps/
  web/       TanStack Start Arabic/RTL web application
  api/       NestJS modular monolith
  worker/    Background-job and health process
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

- `AGENTS.md` - contributor contract, product scope, and domain rules. This is
  the authority when any other document disagrees.
- `docs/architecture/overview.md` - current implemented architecture.
- `docs/architecture/decisions/` - accepted architecture decisions.
- `docs/product/domain-model.md` - canonical domain hierarchy.
- `docs/product/features.md` - implemented and deferred feature catalogue.
- `docs/runbooks/local-development.md` - local setup and health checks.
- `docs/security/permissions.md` - current authorization status and target
  evaluation order.
- `docs/testing/strategy.md` - current and upcoming test coverage.

## Safety Rules

- Use fictional Moroccan-style demo data only.
- Do not add secrets or real identifiers to `.env`, fixtures, docs, tests, logs,
  screenshots, or prompts.
- UI permission controls in the prototype are not security boundaries. Every
  functional and per-dossier permission is enforced server-side in `apps/api`.
- Do not add public or client-facing features; see `AGENTS.md` §1.1.
- Do not add user-facing French or English strings; see `AGENTS.md` §4.
