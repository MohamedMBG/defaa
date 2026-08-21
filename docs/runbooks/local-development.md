# Local Development Runbook

## First Setup

```powershell
pnpm install
Copy-Item .env.example .env
pnpm infra:up
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Use placeholder `.env.example` values for local development only. Do not put
real credentials, client information, or case data in `.env`.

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
```

Properties:

- **Idempotent.** Every write is an upsert on a fixed id or a natural unique
  key, and grants are inserted with `skipDuplicates`. Re-running revokes
  nothing and duplicates nothing.
- **Development only.** It throws with `NODE_ENV=production`, and it requires
  `DATABASE_URL`.
- **Fictional data only.** The cabinet is a made-up firm and the addresses use
  `.invalid`, which can never resolve to a real mailbox.
- **No secret is produced or printed.** It writes ids, not credentials.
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

## Authentication Configuration

The Vite dev server takes `http://localhost:8080`, so local Keycloak is
published on `http://localhost:8081` (override with `KEYCLOAK_PORT`).
`.env.example` carries the matching values:

```text
APP_BASE_URL=http://localhost:8080
OIDC_ISSUER_URL=http://localhost:8081/realms/dossier-calm
OIDC_CLIENT_ID=dossier-calm-local
```

`pnpm infra:up` starts Keycloak with `--import-realm` and provisions
`infra/docker/keycloak/dossier-calm-realm.json` on first run: the `dossier-calm`
realm, the confidential client `dossier-calm-local` (PKCE S256, redirect URI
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
