# Local Development Runbook

## First Setup

```powershell
pnpm install
Copy-Item .env.example .env
pnpm infra:up
pnpm db:generate
pnpm dev
```

Use placeholder `.env.example` values for local development only. Do not put
real credentials, client information, or case data in `.env`.

## Authentication Configuration

Local Keycloak runs at `http://localhost:8080`, and `.env.example` includes the
intended local issuer URL:

```text
OIDC_ISSUER_URL=http://localhost:8080/realms/dossier-calm
OIDC_CLIENT_ID=dossier-calm-local
```

OIDC-backed sessions are disabled by default with
`AUTH_SESSIONS_ENABLED=false` because login, callback, logout, and session
revocation endpoints are not implemented yet. When a Milestone 1 auth endpoint
enables sessions, runtime validation requires:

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
