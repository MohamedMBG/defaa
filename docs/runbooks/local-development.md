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
