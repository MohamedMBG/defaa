# DEFAA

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
  handling; legacy OIDC remains optional, and API-backed team, custom-role,
  party, client, dossier, document, hearing, deadline, task, calendar, finance,
  and dashboard workflows. No screen renders fixture data any more.
- `apps/api` is a NestJS modular monolith with secure sessions, tenant and
  per-dossier authorization, validation, audit events, and the implemented
  legal-domain resources above.
- `apps/worker` exposes its health boundary and delivers deadline reminders
  over SMTP when `DEADLINE_REMINDERS_ENABLED=true`. Document-processing jobs
  are not implemented. Uploaded documents are scanned by ClamAV before storage;
  production configuration refuses to start without the scanner endpoint.
- `packages/database` contains the tenant-owned Prisma schema, forward-only
  migrations, forced PostgreSQL RLS, and database-backed isolation tests.
- `packages/config` validates session, storage, mail, and legal-knowledge
  settings. Notification and enforcement files now have tenant- and
  dossier-scoped APIs, Arabic index/create screens, audited document
  attachments, and Arabic-font PDF/Word-compatible exports. Rich legal
  template editing, reporting, and archiving remain unimplemented.
- Deployment exists: `infra/docker/docker-compose.prod.yml` plus one image per
  process, described in `docs/runbooks/deployment.md`. It is a single-host
  stack. Containers log to the host journal, backups capture the database and
  the document bytes together as one verified pair, and a systemd timer pages an
  HTTPS receiver when a container, the reminder loop, a backup, the disk, or the
  licence expiry needs attention. There are no time-series metrics and no
  dashboard, the off-host copy of a backup is manual, and none of it has run on
  a real host yet. CI builds the three images on every pull request and
  publishes them to `ghcr.io` for `main` and every `v*` tag.
- Licences are issued offline and verified by signature; issuing, delivering and
  renewing one is `docs/runbooks/licensing.md`. At expiry a cabinet keeps reads,
  downloads and sign-in and stops being able to save operational records.
- The Moroccan legal knowledge base is wired end to end and its corpus now
  holds six codes downloaded from the Ministry of Justice portal
  (`adala.justice.gov.ma`): civil procedure (58.25), the family code, real
  rights, judicial organisation, and the two lease laws — about 1,600 articles
  in `legal-data/legislation/`. Every one of them is stored as
  `IMPORTED_UNVERIFIED`: the text was extracted from the official PDF and has
  not been read against the publication article by article, and the assistant
  says so on screen. The other ten codes in `legal-data/catalog.json` — among
  them the code of obligations and contracts and the penal code — have an
  identity and aliases but no text, so questions about them still return a
  knowledge gap.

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
pnpm --filter @defaa/web preview  # preview the built Cloudflare worker locally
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
- `docs/product/delivery-agreement.md` - what a cabinet buys, what it does not,
  and the commercial and data-protection prerequisites of a first install.
- `docs/runbooks/local-development.md` - local setup and health checks.
- `docs/runbooks/deployment.md` - production stack, releases, and backups. This
  is the client delivery target; the Render and Fly runbooks are previews.
- `docs/runbooks/first-client-delivery.md` - the delivery gate.
- `docs/runbooks/delivery-evidence-log.md` - the per-install record that the
  gate was walked.
- `docs/security/permissions.md` - current authorization status and target
  evaluation order.
- `docs/security/incident-response.md` - severities, procedures, and the
  controller/processor split when something goes wrong.
- `docs/testing/strategy.md` - current and upcoming test coverage.

## Safety Rules

- Use fictional Moroccan-style demo data only.
- Do not add secrets or real identifiers to `.env`, fixtures, docs, tests, logs,
  screenshots, or prompts.
- UI permission controls in the prototype are not security boundaries. Every
  functional and per-dossier permission is enforced server-side in `apps/api`.
- Do not add public or client-facing features; see `AGENTS.md` §1.1.
- Do not add user-facing French or English strings; see `AGENTS.md` §4.
