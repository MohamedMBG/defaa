# Changelog

All notable user-visible changes to this project are documented here.
The format is loosely based on [Keep a Changelog](https://keepachangelog.com/).
This is a frontend-only prototype; every feature operates on local fictional
mock data. There is no backend, authentication, database, or real storage.

## [Unreleased]

### Changed

- Product scope narrowed to internal law-firm software, recorded in ADR 0007 and
  `AGENTS.md`. The system serves only lawyers and the assistants they create —
  no client portal, public registration, public case tracking, lawyer directory,
  consultation requests, or marketplace. The user interface is Arabic-only and
  fully RTL; source-code identifiers stay English. The sidebar, dashboard, and
  dossier workspace are respecified around law-firm operations, and ملف التبليغ
  and ملف التنفيذ become first-class dossier-linked records. Documentation only:
  no runtime behaviour changed. The prototype's French catalogue and the `fr`
  locale are now legacy and scheduled for removal; they must not be extended.

### Added

- Invitation list & revoke in `apps/api`: `GET /api/v1/team/invitations`
  (`team.view`) lists the cabinet's still-pending invitations, and
  `POST /api/v1/team/invitations/:id/revoke` (`team.invite`) sets a pending
  invitation to `REVOKED` so `acceptForLogin` can no longer consume it. Both
  are tenant-scoped through `withTenant`; revoke is non-disclosing
  (`404` for missing, already-revoked, or cross-cabinet invitations) and
  audited (`team.invitation.revoked`). Resend is intentionally omitted until
  email delivery exists — there is nothing to send yet.
- Cross-cabinet tenant-isolation integration suite in `apps/api`
  (`tenant-isolation.integration.test.ts`, M1 exit gate): proves the
  `withTenant` + RLS repository pattern denies cross-cabinet access at the
  service layer — `listMemberships` returns only the caller's cabinet rows,
  `updateMembership` on another cabinet's membership is non-disclosing
  (`NOT_FOUND`, never a `DENIED` that would confirm the row exists), and
  invitation uniqueness is cabinet-scoped so a pending invite in one cabinet
  never leaks as a false `409` in another. DB-gated like the sibling
  integration tests; runs in CI against live Postgres.
- Team invitations end-to-end in `apps/api`: `POST /api/v1/team/invitations`
  (`team.invite`) creates a pending `Invitation` (migration
  `20260804010000_invitation`, tenant-owned with RLS) after the
  `canInviteMembership` policy, seeding the accepted membership's grants;
  duplicate emails return `409`. Invitees have no OIDC identity yet, so the
  invitation — not a placeholder user — holds the pending state. On the invitee's
  first sign-in, `completeLogin` consumes a pending invitation matching their
  verified email, creating and activating their membership with the seeded
  grants and marking the invitation accepted. Both paths are audited. Verified
  end-to-end against a live Postgres (create, duplicate, deny, and accept-on-login).
- Team membership administration API in `apps/api`: `GET /api/v1/team/memberships`
  (lists the cabinet's memberships) and `PATCH /api/v1/team/memberships/:id`
  (role preset, granular permissions, access mode, status, language). The
  permission guard gates the routes; `TeamService` re-checks the full
  `canAdministerMembershipUpdate` policy server-side, applies the change and any
  permission-grant replacement in one tenant-scoped (`withTenant`) transaction,
  bumps `accessVersion` so the change takes effect on the next request, and
  writes an audit event. Denials (self-modification, missing permission,
  deactivated target, unheld-permission grant, owner-preset without
  `cabinet.manage`) return non-disclosing responses. A live-Postgres integration
  test covers the apply path (grants, `accessVersion`, audit) and every deny
  path.
- Append-only `AuditService` writing security/administrative events on the base
  connection (outside the tenant transaction, so a tenant-scoped failure cannot
  roll back the audit trail), with redacted id-only metadata.
- The authentication middleware now also exposes the resolved caller's user and
  membership ids on the request, for audit attribution and self-modification
  checks.
- OIDC login endpoints in `apps/api` (`GET /api/v1/auth/login`,
  `GET /api/v1/auth/callback`, `POST /api/v1/auth/logout`) completing the
  authentication loop. `AuthService` drives the authorization-code flow
  framework-free: `beginLogin` stores state/nonce/PKCE-verifier in a short-lived
  HMAC-signed auth-request cookie and redirects to the provider; `completeLogin`
  validates the returned state (CSRF), exchanges the code, verifies the id_token,
  provisions the `User`, resolves the first active membership, and opens a
  session; `logout` revokes it. The controller is thin Express glue setting
  HTTP-only/`Secure`/`SameSite` cookies. Every `completeLogin` branch (disabled,
  missing/expired auth request, state mismatch, verification failure, no active
  membership, success) is unit-tested with mocked collaborators. Cabinet
  selection for users with multiple memberships is deferred.
- OpenID Connect client in `apps/api` (`auth/oidc-client.ts`) adding the network
  and signature steps to the protocol core: provider discovery
  (`/.well-known/openid-configuration`), authorization-code exchange at the token
  endpoint, and id_token verification against the provider JWKS via `jose`
  (RS256 signature, then issuer/audience/expiry/nonce claim checks). HTTP and
  key-resolution dependencies are injectable, so discovery, exchange, and every
  verification path (valid, wrong-nonce, wrong-key) are covered offline. The
  login/callback/logout endpoints that drive it land in the following slice.
- Session store and authentication middleware in `apps/api`, connecting the
  session cookie to request authorization. A `Session` Prisma model (migration
  `20260804000000_session`, tenant-owned with RLS) holds the authoritative
  identity, expiry, and revocation; `SessionService` creates, resolves (only
  when unexpired and unrevoked), and revokes sessions on the base connection
  since the tenant is unknown pre-auth. `AuthContextMiddleware` reads the signed
  cookie, resolves the session and membership, and sets `request.authzSubject`
  (consumed by the permission guard) and the request cabinet id (consumed by
  `PrismaService.withTenant`); any failure leaves the request unauthenticated.
  `buildAuthzSubject` drops grant names outside the current permission
  vocabulary so a stale row cannot widen access. No-op when sessions are
  disabled. The OIDC login/callback/logout endpoints that create and revoke
  these sessions land in the following slice.
- Signed session-cookie core in `apps/api` (`auth/session-cookie.ts`):
  HMAC-SHA256 signing of an opaque session id + expiry with `SESSION_SECRET`,
  and constant-time verification that rejects tampered, wrong-secret, malformed,
  or expired cookies before any database lookup. The authoritative session
  record (user, membership, revocation) lives in the database; the session store
  and the middleware that resolves a cookie to `request.authzSubject` land in
  following slices.
- NestJS request tenant-context and permission enforcement in `apps/api`: a
  request-context middleware that stamps every request with a correlation
  `requestId` (honouring an inbound `x-request-id`), a `@RequirePermission`
  route decorator, and a global `PermissionsGuard` that turns the pure
  `authorization` decisions into request enforcement — 401 when
  unauthenticated, non-disclosing 403 for inactive membership or a missing
  permission. Routes without the decorator stay public. Resolving the caller's
  membership onto the request (`authzSubject`) remains the OIDC session layer's
  job in a later slice; database-connection scoping to `dossier_app` with the
  per-request `app.current_cabinet_id` setting also lands separately.
- Runtime tenant Row-Level Security enforcement: `PrismaService.withTenant`
  runs each tenant-scoped query in a transaction that drops to the non-superuser
  `dossier_app` role and sets the `app.current_cabinet_id` GUC via bound
  parameter (`SET LOCAL`, so pooled connections never leak tenant context), so
  RLS is enforced at runtime rather than bypassed by a superuser connection. The
  `cabinetId` is UUID-validated before it reaches the database. A live-Postgres
  integration test proves per-cabinet read isolation, `WITH CHECK` rejection of
  cross-cabinet writes, and non-UUID rejection. The database package now
  generates the Prisma client as its build step so dependent apps type-check and
  build against it.
- OpenID Connect protocol core in `apps/api` (`auth/oidc.ts`), dependency-free
  and provider-independent: authorization-code request building with PKCE
  (RFC 7636, S256), `state`/`nonce` generation, callback validation with state
  (CSRF) checking, and id_token claim validation (issuer, audience/`azp`,
  expiry with clock skew, nonce replay, subject). Discovery, token exchange,
  JWKS signature verification, and session persistence land in later slices.
- Identity and tenancy schema: `User` (global OIDC identity), `Membership`,
  `PermissionGrant`, and `DossierAccessRule` Prisma models with the first real
  migration (`20260730000000_init`) and an offline schema/migration parity test.
- PostgreSQL Row-Level Security as tenant defence-in-depth (Plan §6, §8):
  migration `20260803120000_tenant_rls` enabling forced RLS on `cabinets`,
  `memberships`, `permission_grants`, and `dossier_access_rules`, keyed on an
  `app.current_cabinet_id` connection setting via `app_current_cabinet_id()`; a
  non-superuser `dossier_app` role; and a live-Postgres integration test proving
  per-cabinet isolation, fail-closed behaviour when unscoped, and `WITH CHECK`
  rejection of cross-cabinet writes. CI now runs a Postgres service and applies
  migrations so the isolation test executes on every pull request.
- Pure authorization core in `@dossier-calm/contracts`: functional permission
  vocabulary, role-preset default grants, dossier access modes, and
  `hasPermission` / `canAccessDossier` / `canPerformOnDossier` evaluation with
  auditable deny reasons (explicit-deny precedence, restricted-dossier allow
  requirement, owner emergency access).
- Team membership administration policy in `@dossier-calm/contracts`: strict
  update schema, mass-assignment rejection, self-modification denial, required
  `team.manage_roles` / `team.manage_access` gates, owner-preset protection, and
  unheld-permission grant checks.
- Team invitation policy in `@dossier-calm/contracts`: strict invitation payload
  schema, preset/explicit grant seeding, `team.invite` requirement, owner-preset
  protection, no-escalation grant checks, and an INVITED → ACTIVE acceptance
  guard that binds acceptance to the invited email.
- Per-dossier access-rule policy in `@dossier-calm/contracts`: strict
  allow/deny input schema (required audit reason, validity window), a
  `team.manage_access` gate, self-access denial, and an
  `isAccessRuleEffectiveAt` validity-window evaluator so expired allows/denies
  stop applying.
- API authorization-denial helpers that map missing authentication,
  functional-permission denials, and dossier-access denials to standard
  problem-details responses, including non-disclosing `404` responses for
  inaccessible dossiers.
- OIDC/session runtime configuration guard in `@dossier-calm/config`, including
  disabled-by-default local sessions, required issuer/client/session settings
  when enabled, and production HTTPS/secure-cookie validation.
- pnpm/Turborepo workspace foundation with `apps/web`, `apps/api`,
  `apps/worker`, and shared `packages/*`.
- NestJS API skeleton with liveness, readiness, and version endpoints.
- Worker health server skeleton.
- Prisma database package with initial `Cabinet` and `AuditEvent` schema shell.
- Local Docker Compose dependencies for PostgreSQL, Redis, MinIO, Keycloak,
  Mailpit, and ClamAV.
- Runtime environment validation and structured logging/redaction packages.
- GitHub Actions CI skeleton for format, lint, typecheck, tests, build,
  migration schema validation, dependency audit, and secret scan.
- Baseline product, API, architecture, security, testing, and local development
  documentation.
- Full Arabic message catalogue at parity with French, plus `{token}`
  interpolation in the `t(key, params)` i18n helper.
- Global command palette (Cmd/Ctrl+K) searching local clients and dossiers,
  with direction-aware layout for RTL.
- Guided post-hearing outcome workflow on the dossier workspace (result,
  next date/deadline/action/responsible/reminder, review step) that updates
  the local timeline and next action.
- `typecheck` and `format:check` scripts.
- Baseline project documentation under `docs/` and this changelog.

### Changed

- Moved the existing frontend prototype into `apps/web`.
- Switched repository package management from Bun to pnpm for the production
  foundation.
- Routed the remaining hardcoded French UI strings through i18n across Today,
  dossiers, documents, calendar, team, tasks, and clients.

### Fixed

- Shared `CommandDialog` now renders an accessible (screen-reader-only)
  dialog title and description, clearing the Radix "DialogContent requires a
  DialogTitle" warning for the search and new-record palettes.
- Windows CRLF lint noise settled via `.gitattributes` and Prettier
  `endOfLine` configuration.

### Known limitations

- `__root.tsx` error and 404 copy is still hardcoded French (it renders
  outside the i18n provider).
- Some team-access radios, permission switches, and settings inputs are
  uncontrolled (no persistence yet).
- The document upload dialog is a visual demo; no file is selected or stored.
- Automated coverage is still early: database-level tenant isolation is tested,
  but application-level authorization enforcement, E2E, and accessibility checks
  are not yet in place.
