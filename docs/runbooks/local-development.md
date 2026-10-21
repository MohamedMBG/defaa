# Local Development Runbook

## First Setup

```powershell
pnpm install
Copy-Item .env.example .env
pnpm db:generate
pnpm dev
```

`pnpm dev` runs `infra/scripts/dev-infra.mjs` first, which starts the Docker
stack, applies the committed migrations (`prisma migrate deploy`), and seeds the
development cabinet when the database has none. A database that already carries
a cabinet is left alone, so the seed never overwrites work in progress.

That bootstrap is what makes signing in possible at all: with an empty database
the OIDC login succeeds at Keycloak, finds no membership to scope a session to,
and the callback redirects back to the login screen with
`?auth_error=NO_ACTIVE_MEMBERSHIP`.

Use placeholder `.env.example` values for local development only. Do not put
real credentials, client information, or case data in `.env`.

### Moving an existing local installation to DEFAA

The DEFAA `.env.example` values name a **new** local database, bucket, OIDC
realm/client, and session cookie. They are safe for a fresh checkout only. If
your existing Docker volumes contain work you need to keep, retain the current
`POSTGRES_*`, `DATABASE_URL`, `S3_BUCKET`, OIDC, and session-cookie values in
your ignored `.env` while taking the new application build; these identifiers
are storage and authentication locators, not user-facing branding. Back up the
database and document bucket before any separate infrastructure-name migration.

Do not point an existing PostgreSQL or MinIO volume at the new example names:
PostgreSQL creates its initial database and role only on first initialization,
and MinIO treats a renamed bucket as a different location. Moving either is an
explicit backup-and-restore operation, not part of the application rebrand.

### Previewing a production build

The web build targets a Cloudflare Worker. After `pnpm --filter
@defaa/web build`, run `pnpm --filter @defaa/web preview` to serve
the generated worker locally through Wrangler. `vite preview` is not compatible
with this deployment target. The preview serves the web shell; run the API and
infrastructure as well when testing authenticated workflows.

## Development Seed

`pnpm db:seed` creates the one cabinet a fresh database needs to be usable by
hand: a development `Cabinet`, one `ACTIVE` `OWNER` membership, and that
membership's full grant set, taken from the same `ROLE_PRESET_PERMISSIONS` table
the invitation flow uses. It exists because nothing in the application creates a
cabinet — there is no registration endpoint and there must not be one
(`AGENTS.md` §1.1), so a real firm is onboarded out of band.

```sh
pnpm db:seed                                  # after pnpm db:migrate
DEV_SEED_OWNER_EMAIL=me@example.invalid pnpm db:seed
DEV_SEED_OIDC_SUBJECT=<your-keycloak-sub> pnpm db:seed
DEV_SEED_SAMPLE_WORK=true pnpm db:seed        # add fictional demo clients + dossiers
```

To seed the same fictional demo work into an existing owner's cabinet, use
PowerShell and set the owner's email. The account must already have exactly one
active owner membership:

```powershell
$env:DEV_SEED_SAMPLE_WORK_FOR_EMAIL = "demo-cabinet@example.invalid"
pnpm db:seed
Remove-Item Env:DEV_SEED_SAMPLE_WORK_FOR_EMAIL
```

This targeted mode writes three clients and dossiers, with varied client types,
dossier categories, and Moroccan cities, plus the sample hearings, deadlines,
and tasks. It is repeatable and does not create or change the account or cabinet.

Properties:

- **Idempotent.** Every write is an upsert on a fixed id or a natural unique
  key, and grants are inserted with `skipDuplicates`. Re-running revokes
  nothing and duplicates nothing.
- **Development only.** It throws with `NODE_ENV=production`, and it requires
  `DATABASE_URL`.
- **Fictional data only.** The cabinet is a made-up firm and the addresses use
  `.invalid`, which can never resolve to a real mailbox.
- **No secret is produced or printed.** It writes ids, not credentials.
- **No sample work by default.** The bootstrap writes the cabinet, owner,
  grants, and invitation only, so every screen shows its real empty state. Set
  `DEV_SEED_SAMPLE_WORK=true` for fictional clients, dossiers, hearings,
  deadlines, and tasks in the fixed development cabinet; running without that
  flag deletes only those fixed-id sample rows and leaves anything created by
  hand alone. The targeted email mode above uses separate cabinet-scoped ids and
  does not remove sample work when the default seed is run.
- **No file without a client.** Each sample dossier is written with the party it
  concerns, the client relationship registering that party, and the
  `isFirmClient` case link — the same rows `DossierService.create` writes. A
  client-less dossier is not a state the application can reach, so the seed does
  not create one either.
- It changes no policy: RLS, grants, and the permission model are untouched.

### Logging in after seeding

The seed does not create a session, and it cannot: a session exists only after a
real OIDC login, and only the identity provider knows a user's `sub`. Two paths:

1. **Default — invitation.** The seed leaves a `PENDING` `OWNER` invitation for
   `DEV_SEED_OWNER_EMAIL` (default `dev-lawyer@example.invalid`, which the
   imported Keycloak realm already registers). The first login consumes the
   invitation
   through the ordinary accept-on-login path and that account becomes an owner
   of the dev cabinet.
2. **Known subject.** If you already know your Keycloak user's `sub`, set
   `DEV_SEED_OIDC_SUBJECT`. The seeded owner is written with that subject, so
   the first login lands directly on an `ACTIVE` membership and no invitation is
   involved.

Either way, `AUTH_SESSIONS_ENABLED=true` plus the OIDC settings below are
required before any login is possible.

## Document Storage

الوثائق are stored in an S3-compatible bucket, never in the database.
`pnpm infra:up` starts MinIO on `http://localhost:9000` (console on `:9001`),
and `.env.example` carries the matching settings:

```text
S3_ENDPOINT=http://localhost:9000
S3_BUCKET=defaa-local
S3_ACCESS_KEY_ID=replace-me-local-only
S3_SECRET_ACCESS_KEY=replace-me-local-only
```

Local MinIO accepts its root credentials as an access key pair, so the two
values above match `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`. A real deployment
must use a scoped key instead — never the root account.

The bucket is created on the first upload if it does not exist, so a developer
who has just run `pnpm infra:up` needs no manual setup step. With any of the
four settings missing, storage is treated as unconfigured: uploads and downloads
answer `503` and say which variables to set, rather than failing inside the S3
client with a stack trace that reads like an application bug.

## Authentication Configuration

Native email/password authentication is the default path and does not require
Keycloak. Set `AUTH_SESSIONS_ENABLED=true`, `APP_BASE_URL`, and a random
`SESSION_SECRET` with at least 32 characters. Open `/signup` to create the
first internal cabinet owner. OIDC variables are optional and enable legacy SSO
only when all four OIDC values are configured. Configure `SMTP_URL` and
`SMTP_FROM` to send Arabic invitation emails with join links; without SMTP,
invitation records can still be created for local testing.

The Vite dev server takes `http://localhost:8080`, so local Keycloak is
published on `http://localhost:8081` (override with `KEYCLOAK_PORT`).
`.env.example` carries the matching values:

```text
APP_BASE_URL=http://localhost:8080
OIDC_ISSUER_URL=http://localhost:8081/realms/defaa
OIDC_CLIENT_ID=defaa-local
```

`pnpm infra:up` starts Keycloak with `--import-realm` and provisions
`infra/docker/keycloak/defaa-realm.json` on first run: the `defaa`
realm, the confidential client `defaa-local` (PKCE S256, redirect URI
`http://localhost:8080/api/v1/auth/callback`), and one development user.

Development sign-in credentials — fictional, local only, and valid nowhere else:

```text
username  dev-lawyer   (email dev-lawyer@example.invalid)
password  DevLawyer!2345
```

That address is the seed's default `DEV_SEED_OWNER_EMAIL`, so the first sign-in
consumes the pending `OWNER` invitation and the account becomes an owner of the
development cabinet. The Keycloak admin console is at `http://localhost:8081`
with `KEYCLOAK_ADMIN` / `KEYCLOAK_ADMIN_PASSWORD` from `.env`.

## Sign-in page branding

The hosted login page runs the `defaa` Keycloak theme in
`infra/docker/keycloak-themes/defaa/login`: PatternFly keeps the layout and
`resources/css/defaa.css` repaints it with the DEFAA palette, lockup and
Arabic copy (see `DEFAA_BRAND_IDENTITY.md`). The directory is mounted into
the container and `start-dev` disables theme caching, so a CSS or message edit
shows up on the next page load — no restart, no rebuild.

`defaa-realm.json` sets `loginTheme`, but that only applies to a realm
imported from scratch. `pnpm dev` (via `infra/scripts/dev-infra.mjs`) also
re-applies the theme through `kcadm.sh` on every start, so realms created
before the theme existed pick it up too. To set it by hand:

```sh
docker compose --env-file .env -f infra/docker/docker-compose.yml exec keycloak \
  /opt/keycloak/bin/kcadm.sh update realms/defaa -s loginTheme=defaa
```

The realm is imported only when it does not already exist. After editing the
realm file, recreate the container to re-import it:

```sh
docker compose --env-file .env -f infra/docker/docker-compose.yml rm -sfv keycloak
pnpm infra:up
```

`start-dev` keeps its H2 database inside the container and the service mounts no
volume for it, so recreating the container always re-imports the realm from
scratch. The development user therefore carries a **pinned `id`**
(`0f9f9f00-…0010`), which is the `sub` claim the API stores as
`User.oidcSubject`. Without it every recreation would mint a new subject, the
API would upsert a second user, and sign-in would fail with
`NO_ACTIVE_MEMBERSHIP` because the seeded invitation had already been consumed
by the previous subject. Keep that id stable.

If you do hit `NO_ACTIVE_MEMBERSHIP` — for instance after registering a
different Keycloak user — re-run `pnpm db:seed`. It re-opens the `PENDING`
invitation so the next sign-in can claim it.

OIDC-backed sessions are disabled by default with `AUTH_SESSIONS_ENABLED=false`,
so `/api/v1/auth/login`, `/callback`, and `/logout` answer `404` until a
developer opts in. Set `AUTH_SESSIONS_ENABLED=true` in `.env` and restart
`pnpm dev:api`; the API reads `.env` only at start, so a running process does
not pick the change up. When sessions are enabled, runtime validation requires:

- `APP_BASE_URL`;
- `OIDC_ISSUER_URL`;
- `OIDC_CLIENT_ID`;
- `OIDC_CLIENT_SECRET`;
- `SESSION_SECRET` with at least 32 characters.

Production session configuration must use HTTPS for `APP_BASE_URL` and
`OIDC_ISSUER_URL`, and cannot set `SESSION_COOKIE_SECURE=false`.

## Running the Tests

`pnpm test` runs everything. The integration and row-level-security suites are
gated on `DATABASE_URL`: without it they skip themselves, so an offline run is
green while proving nothing about the database.

Point them at a **dedicated, empty test database**, not the development one:

```sh
docker compose --env-file .env -f infra/docker/docker-compose.yml up -d postgres
docker compose --env-file .env -f infra/docker/docker-compose.yml exec postgres   psql -U defaa -d postgres -c "CREATE DATABASE defaa_test OWNER defaa;"
DATABASE_URL=postgresql://defaa:<password>@localhost:5432/defaa_test   pnpm --filter @defaa/database prisma:deploy
DATABASE_URL=postgresql://defaa:<password>@localhost:5432/defaa_test pnpm test
```

On Windows, write `127.0.0.1` and not `localhost` in `DATABASE_URL`. `localhost`
resolves to `::1` first, and the container publishes on IPv4 only, so every
connection pays a failed IPv6 attempt: the concurrency tests then fail with
`Unable to start a transaction in the given time` while the same run passes on
`127.0.0.1`. That is the connection address, not a defect in the code.

The browser suite is separate and is not part of `pnpm test`. It needs its own
migrated database, because it registers cabinets: `pnpm test:e2e`, with the
prerequisites in `apps/e2e/README.md`.

The suites clean up after themselves, but the legal knowledge suite ranks its
fixture corpus against whatever else is stored: if the development database has
had `pnpm legal:ingest` run against it, the ingested articles outrank the
fixtures and the suite stops with an explicit message instead of failing on
ranking. Re-apply migrations on the test database after pulling new ones.

## Useful Commands

```sh
pnpm dev:web
pnpm dev:api
pnpm dev:worker
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm infra:down
```

## Health Checks

- Web: Vite/TanStack development URL printed by `pnpm dev:web`.
- API liveness: `http://localhost:3001/api/v1/health/live`
- API readiness: `http://localhost:3001/api/v1/health/ready`
- Worker liveness: `http://localhost:3002/health/live`
- Worker readiness: `http://localhost:3002/health/ready`
