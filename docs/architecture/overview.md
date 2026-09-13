# Architecture Overview

This document describes the repository as currently implemented. `AGENTS.md` is
the binding contributor contract and the authority on product scope; ADR 0007
records the narrowing to internal, Arabic-only law-firm software.

## Runtime Shape

The repository is now a pnpm workspace managed by Turborepo.

```text
apps/
  web/       Arabic web application, Vite + TanStack Start
  api/       NestJS modular monolith serving /api/v1
  worker/    Background worker: deadline reminders, health/readiness
packages/
  config/          Runtime environment validation
  contracts/       Shared API/domain schemas
  database/        Prisma schema and migration tooling
  i18n/            Shared locale/timezone/currency constants
  observability/   Structured logging and redaction helpers
  testing/         Fictional test-data helpers
  ui/              Shared design-token placeholder package
infra/docker/      Local dependency services
```

The web app reads and writes through the API on every screen; the fictional
`apps/web/src/lib/mock-data.ts` it started from no longer exists. It hides
controls the caller has no permission for, but the enforcement point is the
API, never the browser.

The API, worker, database, and infrastructure packages carry the implemented
product modules. Not every planned module exists — `docs/product/features.md`
states, screen by screen, what is backed by the API and what is not.

## Local Dependencies

Docker Compose defines local services for:

- PostgreSQL
- Redis
- MinIO
- Keycloak
- Mailpit
- ClamAV-compatible malware scanning

Local values are copied from `.env.example` into `.env`. Example values are
placeholders for local development only.

## API

The API is a NestJS application. Current endpoints:

- `GET /api/v1/health/live` reports process liveness.
- `GET /api/v1/health/ready` checks configured PostgreSQL and Redis TCP
  reachability.
- `GET /api/v1/version` returns service/version metadata.

Readiness can return `503` when dependencies are missing or unavailable.

## Worker

The worker currently exposes an HTTP health server:

- `GET /health/live`
- `GET /health/ready`

It does not process jobs yet. BullMQ is installed for the future reliable-job
implementation.

## Database

`packages/database/prisma/schema.prisma` establishes the first PostgreSQL
schema shell with `Cabinet`, `AuditEvent`, `User`, `Membership`,
`PermissionGrant`, and `DossierAccessRule`. This supports the Milestone 1
identity and authorization foundation without adding client or dossier records
before their milestone.

## Cross-Cutting Concerns

- **Configuration:** `@dossier-calm/config` validates runtime environment
  variables with Zod. OIDC/session settings are gated behind
  `AUTH_SESSIONS_ENABLED`; when enabled, validation requires issuer, client,
  session secret, and HTTPS/secure-cookie production settings.
- **Observability:** `@dossier-calm/observability` emits structured JSON logs
  and redacts credentials, identity/contact fields, legal document indicators,
  and confidential notes.
- **Localisation:** the web app's screen-level message catalogue is
  `apps/web/src/lib/i18n.tsx`. It is Arabic-only and the document is rendered
  with `lang="ar" dir="rtl"`; the French catalogue and the language switcher were
  removed in ADR 0008, and dates, numbers, and MAD amounts format with `ar-MA`.
  Shared defaults in `@dossier-calm/i18n` still carry the legacy French locale
  (`supportedLocales` is `["fr","ar"]`, `defaultLocale` is `"fr"`), as do
  `membershipLanguageSchema` and the Prisma `locale`/`language` defaults. That
  package currently has no consumers; narrowing the backend values requires a
  migration and stays follow-up work. No new French strings may be added.
- **Security:** UI hiding is not authorization. The first pure authorization
  rules live in `@dossier-calm/contracts`: permission/dossier access evaluation
  and team membership administration policy. API authorization helpers map those
  decisions to problem-details responses, including non-disclosing `404`
  responses for dossier-access denials. API session and guard wiring is still
  pending in Milestone 1.
