# API Documentation

The API is a NestJS REST service. API routes are versioned under `/api/v1`.

## Current Endpoints

| Method | Path                   | Purpose                  |
| ------ | ---------------------- | ------------------------ |
| GET    | `/api/v1/health/live`  | Process liveness         |
| GET    | `/api/v1/health/ready` | Dependency readiness     |
| GET    | `/api/v1/version`      | Service version metadata |

## Error Shape

Feature endpoints must use the standard problem-details shape implemented in
`apps/api/src/problem-details.ts`. The current health endpoints return simple
status payloads only.

Error bodies are machine-readable and language-neutral: a stable `code`, a
`requestId`, and no user-facing prose. The Arabic message shown to the user is
chosen by the web app from the code, so the API never becomes a second
translation catalogue.

## Permissions

No authenticated product endpoint exists yet. Milestone 1 must add server-side
authentication, tenant context, RBAC, dossier access checks, and denial tests
before any real data endpoint is exposed.

OIDC/session runtime configuration is implemented in `@dossier-calm/config`.
`AUTH_SESSIONS_ENABLED=false` is the default. When an auth endpoint enables
sessions, startup validation requires OIDC issuer/client settings and a strong
session secret before login, callback, logout, or revocation routes can safely
be exposed.

Future team-membership endpoints must:

- parse update bodies with `membershipAdminUpdateSchema`;
- reject unknown fields rather than mass-assigning ORM records;
- call `canAdministerMembershipUpdate` before changing role presets,
  permission grants, access modes, membership status, or membership language;
- map denials to the standard non-disclosing problem-details error shape;
- audit every allowed and denied security-sensitive change.

Future dossier-scoped endpoints must use `assertDossierAction` from
`apps/api/src/authorization.ts` after resolving the authenticated membership and
dossier access context. The helper maps:

- missing authentication to `401 AUTHENTICATION_REQUIRED`;
- inactive membership or missing functional permission to
  `403 AUTHORIZATION_DENIED`;
- dossier access denial to `404 RESOURCE_NOT_FOUND` without exposing whether
  the dossier exists.
