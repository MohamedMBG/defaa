# Testing Strategy

97 Vitest files hold 1,110 tests, plus a `node:test` suite for the corpus
extractor. Measured on 2026-09-12 against a migrated pgvector/pg16 database:

| Workspace                   | Files | Tests | What it covers                                                          |
| --------------------------- | ----: | ----: | ----------------------------------------------------------------------- |
| `packages/contracts`        |    16 |   269 | Permission and policy evaluation as pure functions                      |
| `apps/api`                  |    49 |   482 | Controllers, services, guards, and 17 database-backed integration files |
| `apps/web`                  |    27 |   301 | Arabic screens, RTL behaviour, i18n parity, dialogs, route data         |
| `packages/database`         |     2 |    39 | Prisma schema validation and row-level-security isolation               |
| `packages/config`           |     1 |    17 | Environment validation, including the production refusals               |
| `packages/observability`    |     1 |     1 | Log redaction                                                           |
| `apps/worker`               |     1 |     1 | Health boundary                                                         |
| `infra/scripts` (node:test) |     1 |    13 | Arabic article segmentation and extraction-corruption detection         |

## The database gate

18 files need a real, migrated PostgreSQL: row-level security, transaction
rollback, unique-constraint behaviour, and pgvector retrieval cannot be
exercised against a mock. They read `DATABASE_URL` and **skip themselves** when
it is absent, so an offline run stays green — and reports 254 skipped tests
(248 in `apps/api`, 6 in `packages/database`).

**A local run without a database covers less than 80% of the suite.** Point it
at a dedicated, empty test database — never the development one, whose ingested
legal corpus makes the knowledge-base suite refuse to run:

```sh
docker compose --env-file .env -f infra/docker/docker-compose.yml up -d postgres
docker compose --env-file .env -f infra/docker/docker-compose.yml exec postgres \
  psql -U dossier_calm -d postgres -c "CREATE DATABASE dossier_calm_test OWNER dossier_calm;"
DATABASE_URL=postgresql://dossier_calm:<password>@localhost:5432/dossier_calm_test \
  pnpm --filter @dossier-calm/database prisma:deploy
DATABASE_URL=postgresql://dossier_calm:<password>@localhost:5432/dossier_calm_test pnpm test
```

The full procedure, including re-applying migrations after a pull, is
`docs/runbooks/local-development.md`. CI runs a `pgvector/pgvector:pg16` service
and applies migrations before the test step, so the gated suites run there on
every pull request.

### Sharing one database between parallel files

`apps/api/vitest.config.ts` caps workers at 4 and bounds each Prisma client's
connection pool, because Prisma sizes a pool from the host CPU count and a
fully-parallel run opened more connections than PostgreSQL accepts.

Every integration file owns its rows: it creates them under fresh UUIDs and
deletes exactly those in `afterAll`. **Never clean up by a shared pattern.** A
cleanup that deleted users matching `@x.test` swept rows another file had just
created, and failed on that file's foreign key — a defect of the test run that
looks exactly like a defect of the code.

## What is not covered

- **Limited end-to-end coverage.** `pnpm test:e2e` drives Chromium against the
  real API for signup, session persistence, logout/login, refused credentials,
  dossier display and cross-cabinet HTTP isolation. CI runs it after building,
  with PostgreSQL and Redis. See `apps/e2e/README.md`. Upload/scanning, reminder
  delivery, licensing and the production Caddy path still require the
  cabinet-acceptance walk in `docs/runbooks/first-client-delivery.md`.
- **No load or performance testing.** No k6, no measured ceiling on the
  single-host stack.
- **No component gallery.** No Storybook; RTL and Arabic typography are checked
  by assertions and by eye.
- **Nothing proves production behaviour.** Mail delivery, TLS, licence
  activation against a real clock, backup restore, and alert routing are all
  verified on the target host by a person. A green suite says the code is
  consistent with itself.

## Reliability notes

The heavier `apps/web` route suites import a large module graph before their
first render, and the 5-second default per-test timeout can expire on that
import while Vite's transform cache is cold — 9 of 27 files failed on a first
cold run on a loaded Windows host and all 27 passed on the next run. If a web
suite fails with `Test timed out in 5000ms` and passes when repeated, that is
this, not a regression. Anything that fails twice is real.
