# End-to-end tests

A real browser against the real API and a real PostgreSQL. Every other suite in
this repository stops at a boundary: the web tests mock the API client, and the
API integration tests call services directly. Neither can tell you that a person
signs in through the browser and that the session cookie carries them to a
dossier they created.

## What it covers

- Onboarding a cabinet through `/signup`, the Arabic RTL shell, the session
  surviving a reload, sign-out, sign-in, and a refused password.
- A dossier from creation to the list that renders it and its own page.
- The tenant boundary through HTTP: another cabinet's dossier answers `404`, and
  never appears in a list.

## Running it

Two prerequisites, both the operator's:

1. PostgreSQL and Redis running (`pnpm dev:infra` or `pnpm infra:up`). Export
   `DATABASE_URL` and `REDIS_URL` explicitly; the suite does not load `.env`.
2. A **dedicated, migrated** database in `DATABASE_URL`. These tests register
   cabinets and write dossiers — pointing them at the development database mixes
   fixtures into work you were keeping.

```sh
docker compose --env-file .env -f infra/docker/docker-compose.yml exec postgres \
  psql -U dossier_calm -d postgres -c "CREATE DATABASE dossier_calm_e2e OWNER dossier_calm;"

export DATABASE_URL=postgresql://dossier_calm:<password>@localhost:5432/dossier_calm_e2e
export REDIS_URL=redis://localhost:6379
pnpm --filter @dossier-calm/database prisma:deploy

pnpm build                      # the suite runs apps/api/dist, not a watcher
pnpm --filter @dossier-calm/e2e e2e:install   # once, for the Chromium build
pnpm test:e2e
```

Playwright raises both servers itself — the compiled API on `E2E_API_PORT`
(4174) and the web dev server on `E2E_WEB_PORT` (4173), which proxies `/api/v1`
to the API exactly as a developer's machine does — and tears them down when the
run ends. Nothing else has to be started.

The suite generates an ephemeral session secret, disables optional legal
assistance and licensing for these development-only tests, and refuses to
reuse existing servers. This prevents testing a different database or stale
application by accident. It creates five cabinets within the real signup
rate limit; production throttling is unchanged. Fixtures remain in the dedicated
database for inspection; discard that isolated database when no longer needed.

CI runs this suite after the application build. Its temporary PostgreSQL service
contains only fictional test fixtures. Windows paths use `fileURLToPath` so the
same configuration works on Windows and Linux.

## Deliberately not covered

Document upload needs MinIO and ClamAV, mail needs a relay, and the legal
assistant needs a third-party key. Each would make the suite depend on
infrastructure a contributor may not have running, so they stay in the
cabinet-acceptance walk (`docs/runbooks/first-client-delivery.md`), which a
person performs against the target host.

A green run says the stack holds together. It does not say the deployment works:
TLS, DNS, the mail relay, licence activation, backups, and alert routing are all
proven on the real host, by a person.
