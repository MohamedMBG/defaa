# Changelog

All notable user-visible changes to this project are documented here.
The format is loosely based on [Keep a Changelog](https://keepachangelog.com/).
The web app in `apps/web` is still a prototype: every screen operates on local
fictional mock data and is not wired to the API. The backend in `apps/api` is
real — PostgreSQL, tenant RLS, OIDC sessions, and the team, party, dossier, and
client surfaces — and is exercised only through its own tests and by hand.

## [Unreleased]

### Added

- The الملفات list (`/dossiers`) is wired to the real `GET /api/v1/dossiers`
  (ADR 0010): server-side search, status filter, and pagination, mirroring the
  الموكلون list. `apps/web/src/lib/api/dossiers.ts` validates the response
  against the actual `DossierSummary` shape, so the table shows only fields the
  endpoint really returns — no client name, responsible member, or urgency, all
  of which the mock rows fabricated. The dossier detail route and its tabs are
  unchanged and still run on mock data.

- The dossier detail route (`/dossiers/:id`) is wired to the real
  `GET /api/v1/dossiers/:id`: identity header, restricted badge, and the
  explicit next action come from the live record; loading, unauthorized, and
  not-found states are handled explicitly, and a missing dossier reads the
  same as one the caller cannot access — the API itself never discloses the
  difference. The timeline and hearings tabs, which previously showed the same
  fixed set of fake events for every dossier regardless of its id, now show an
  honest empty state on a real dossier instead: no timeline or hearing backend
  exists yet, and showing invented history for a real legal file would be
  fabrication. Documents and tasks still filter local mock rows by the
  dossier's reference and so read empty too, and the post-hearing dialog
  remains a local-only demo.

- `GET /api/v1/auth/session` — the caller's own session context: their user id
  and display name, the active cabinet, and the active membership's status, role
  preset, dossier access mode, language, and explicit permission grants. It is
  the one endpoint a client may call before it knows anything about itself, and
  it unblocks the web app, which until now had no way to tell whether anyone was
  signed in. Public at the controller level like its sibling auth routes — a
  permission requirement would be circular — and `404` while
  `AUTH_SESSIONS_ENABLED=false`.
  It **resolves no session of its own**: it reads what `AuthContextMiddleware`
  already resolved from the signed cookie, so the cookie is still verified in
  exactly one place, and `permissions`, `status`, and `accessMode` come from the
  very subject the permission guard evaluates rather than a second query or the
  role preset's defaults — what the interface is told it may do and what the API
  will actually allow cannot drift apart. The response covers the **active**
  cabinet and membership only: a user with memberships in several cabinets learns
  nothing about the others. Every unauthenticated cause — no cookie, tampered
  cookie, expired session, revoked session — returns one identical `401`, and a
  non-ACTIVE membership is reported honestly with its status rather than refused,
  preserving the middleware's existing policy that leaves that refusal to the
  guard's `403`. No session id, token, OIDC claim, email, other membership, or
  internal column is returned, and the shared `sessionIdentitySchema` in
  `@dossier-calm/contracts` is `.strict()` so the shape cannot grow silently.
  No permission was added, no preset widened, no model, migration, RLS policy, or
  database grant changed.

- الموكل — the client model and `/api/v1/clients` (ADR 0013). `Client` is the
  firm's representation relationship with a `Party`, not a second copy of that
  party: it stores the party reference, an optional cabinet client number,
  status, since-date, and relationship notes, and no name, CIN, RC, ICE, phone,
  or address at all. So the same human is a client of one cabinet and an ordinary
  opposing party in another with one identity row apiece, a client exists before
  any dossier does, one client holds many dossiers, and one dossier has many
  clients. A party may be a client at most once per cabinet — enforced by the
  database, and re-registering an archived client revives that same row rather
  than stacking a second. A composite foreign key makes a client that references
  another cabinet's party impossible even for a superuser.
  **No Client–Dossier table was added**: `case_parties.is_firm_client` remains
  the single source of truth for موكل المكتب, unchanged and not reinterpreted, so
  `POST /clients/:id/dossiers` writes exactly that flag and requires a legal role,
  and unlinking clears it while leaving the party in the file — their involvement
  is legal history, only the representation ended. Existing party and case-party
  behaviour is untouched, and nothing was backfilled. `DELETE /clients/:id`
  archives under the same CHECK constraint a dossier uses. The existing
  `client.view` / `client.create` / `client.update` / `client.archive`
  permissions were reused with no preset widened; every dossier-touching route
  additionally resolves per-dossier access, so a client never becomes a way to
  see a file, and every write is audited with ids only.
- Emergency access recovery — `POST /api/v1/dossiers/:id/emergency-access`
  (ADR 0012). Access rules are revocable, so a cabinet could revoke the last
  effective ALLOW on a confidential file and strand it permanently: nobody could
  open it, and nobody could write a rule for it either, because the write path
  resolves dossier access first. An owner or administrator (`cabinet.manage`) can
  now recover one such file with a required justification. It is not a bypass —
  the service feeds the evaluator's own `ownerEmergencyAccess` input and takes its
  answer, so an explicit DENY still refuses, a membership with no dossier access
  still refuses, and an existing rule is never rewritten. Recovery persists an
  open-ended ALLOW for the caller on that one dossier and nothing else: no
  cabinet-wide grant, no functional permission, no second file. Repeating it
  writes no second rule. Every recovery is audited at CRITICAL severity and every
  refusal at WARNING, with ids only — the justification is stored on the rule,
  labelled as break-glass, where a reviewer sees it beside the access it bought.
- Per-dossier access rules under `/api/v1/dossiers/:id/access-rules` — list,
  create, update, and revoke the explicit ALLOW/DENY exceptions that decide who
  may open one file (ADR 0011). `DossierAccessRule` and
  `canManageDossierAccessRule` had existed since the foundation with nothing
  calling them; this connects them. Rules carry a required reason and an optional
  validity window (`validFrom` inclusive, `validUntil` exclusive), one per
  (dossier, membership) — a duplicate is refused rather than overwriting an
  existing decision, and revoking removes the row so a stale ALLOW can never keep
  granting access. Reading needs `dossier.view`; writing needs the new
  `dossier.manage_access`, held by the OWNER, ADMINISTRATOR, and LAWYER presets
  (`20260813000300_dossier_manage_access_permission` backfills it) so a lawyer can
  open their own confidential file to a colleague without cabinet-wide team
  administration. An assistant receives it only by explicit grant. The dossier is
  resolved before the policy check, so nobody can hand out access to a file they
  cannot open themselves, and an unreachable file stays a `404`.
- Restricting a dossier no longer locks out the person doing it. Because a
  confidential file requires an explicit ALLOW under every access mode, marking
  one — or creating one already marked — now guarantees the caller an effective
  ALLOW in the same transaction: created if absent, left alone if already there,
  and the whole operation refused with a stable `409` if the caller carries a DENY
  or a lapsed rule, because reversing someone else's decision about them silently
  would be worse than refusing. The dossier update and the rule both land or
  neither does, and the automatic rule is audited as
  `dossier.access_rule.self_preserved`.
- الملف — `Dossier` and `DossierAssignment` in `packages/database`,
  `packages/contracts`, and `apps/api/src/dossiers/` (ADR 0010, migration
  `20260813000000_dossier`). A dossier carries the matter itself: the cabinet's
  own file number (unique per cabinet), the tribunal reference, title, category,
  procedural stage, lifecycle status, court/city/chamber, opening date, the
  explicit next action and its date, a confidentiality flag, and notes. It
  carries no party identity fields and no `clientId`, so who is involved —
  including موكل المكتب — stays in `Party`/`CaseParty` and is never stored twice.
  `DELETE` archives rather than deletes: `status = ARCHIVED` and `archived_at`
  are written together, a database CHECK keeps them from disagreeing, and the
  file's parties, links, and access rules survive untouched.
- `case_parties.dossier_id` and `dossier_access_rules.dossier_id` are now real
  foreign keys (`20260813000100_dossier_foreign_keys`). Both columns had pointed
  at a table that did not exist. The migration counts orphaned rows and aborts
  with an actionable message rather than deleting them — they record who was
  involved in a matter and what access was decided — with both remediations
  documented in `docs/runbooks/migrations.md`. It is a separate migration from
  the table creation precisely so the abort leaves `dossiers` in place and the
  documented recovery is possible.
- `dossier.assign`, a dedicated permission for staffing a file, held by the
  OWNER, ADMINISTRATOR, and LAWYER presets and grantable explicitly on any
  membership (`20260813000200_dossier_assign_permission` backfills it). Adding a
  colleague to a dossier no longer rides on `dossier.update`, which the
  LEGAL_ASSISTANT preset holds: an assistant who may edit a matter must not
  thereby be able to hand a colleague access to it. A lawyer can staff their own
  file without any team-administration permission. The assignment itself grants
  no dossier action — it only satisfies `isAssigned`, and `canAccessDossier`
  stays authoritative.
- Per-dossier access is evaluated against real data. `DossierAccessResolver` no
  longer hardcodes `isRestricted` and `isAssigned`: it reads the dossier's flag,
  the caller's assignments, and their effective access rules, and defers the
  decision to the unchanged `canAccessDossier`. All five access modes now
  behave as specified — an explicit DENY beats an assignment and an ALLOW, an
  `ASSIGNED_ONLY` member sees exactly their assignments, `SELECTED_ONLY` reads
  only explicit ALLOWs, and a confidential file stays invisible without one.
  Dossier lists are filtered in SQL so pagination and totals never disclose a
  file the caller cannot open, then re-checked by the evaluator itself.
- Dossier endpoints under `/api/v1/dossiers`: list (paginated, searchable by
  title or either reference, filterable by status/category/stage, archived
  hidden by default), read, create, update, archive, and assignment
  list/create/remove. Reads need `dossier.view`, writes `dossier.create` /
  `dossier.update` / `dossier.archive`, and changing a file's confidentiality
  additionally needs `dossier.restrict`. Every denial is `404` — an inaccessible
  file, another cabinet's file, and a nonexistent id are indistinguishable — and
  every write is audited with ids and closed vocabulary only.
- Development bootstrap: `pnpm db:seed` creates a fictional development cabinet,
  one ACTIVE OWNER membership, and that membership's grants, then leaves a
  PENDING OWNER invitation so a real OIDC login can claim it through the
  ordinary accept-on-login path. Idempotent, refuses to run with
  `NODE_ENV=production`, prints no secret, and changes no policy. It exists
  because nothing in the application creates a cabinet and nothing should — a
  firm is onboarded out of band, never through public registration
  (`AGENTS.md` §1.1). See `docs/runbooks/local-development.md`.

### Fixed

- Dossier detail was unreachable: TanStack flat routing made `dossiers.tsx` the
  parent layout of `dossiers.$id.tsx`, and the list component renders no
  `<Outlet />`, so `/dossiers/:id` silently rendered the dossier list instead of
  the file. The list routes are now `dossiers.index.tsx` and `parties.index.tsx`,
  which lets the router supply a pathless parent that renders the outlet. URLs
  are unchanged.

### Changed

- The web prototype now reads as a single Arabic law-firm product (ADR 0008).
  The French catalogue, the FR/AR switcher, and the interface-language setting
  are removed; `apps/web/src/lib/i18n.tsx` holds one Arabic catalogue and the
  document is server-rendered with `lang="ar" dir="rtl"`. The fictional demo
  data, page titles, meta descriptions, the 404 and error screens, and the
  server-side fallback error page are Arabic. Terminology is standardised:
  لوحة التحكم for the dashboard, الموكلون (never العملاء), الملفات، الجلسات
  والمواعيد، المهام، الوثائق، المساعدون (was الفريق)، الإعدادات, and the
  إضافة/تعديل/حفظ/إلغاء action vocabulary. The sidebar is grouped into core work,
  office management, and a pinned الإعدادات, and the disabled `المالية`
  placeholder — a navigation item with no route — is gone. Empty states were
  added to the dashboard deadline/task sections, the calendar list, the document
  table, and the assistants table. Presentation layer only: no schema, migration,
  API contract, or route change.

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

- Client detail page (`/clients/:id`): clicking a موكل opens their record —
  identity header with type, account status and file count, **معلومات الموكل**
  showing only the fields that client has, and **ملفات الموكل** listing every
  file the firm holds for them, each opening the file workspace. The file list
  and the count beside the name are filtered through the same per-file access
  rule as the party screens, so a confidential file the viewer cannot open is
  absent rather than hinted at.
- Quick actions on the file workspace: إضافة جلسة، إضافة مهمة، رفع وثيقة، and
  إضافة طرف, each gated on the permission the API enforces for it. إنشاء ملف
  تبليغ and إنشاء ملف تنفيذ appear disabled with a "not active yet" tooltip —
  they have no model or service behind them, so they are shown as the intended
  workflow rather than as controls that would do nothing.
- الأطراف UI in `apps/web`: a parties list (paginated, debounced search over
  name/CIN/RC/ICE/phone, type filter), a party detail page showing only the
  fields that party has, create/edit forms that adapt to the party type, and an
  الأطراف tab in the file workspace. From a file, a party can be picked from the
  cabinet's existing records or created and linked in one pass; both paths end on
  the same **الصفة في الملف** + **موكل المكتب** step. Removing a party from a
  file unlinks it and says so — the party record is never deleted. Party types
  and legal roles resolve through one mapping over the `PARTY_TYPES`/`PARTY_ROLES`
  vocabularies in `@dossier-calm/contracts`, and the create form validates with
  the same `partyCreateSchema` the API parses with, so the client cannot accept
  what the server refuses. Reads are gated on `party.view` and writes on
  `party.manage`; a party's related files — and the count derived from them — are
  filtered through the production `canAccessDossier` evaluator, so a file the
  viewer cannot open never appears and cannot be inferred.
- الأطراف — `Party` and `CaseParty` in `packages/database`, `packages/contracts`,
  and `apps/api/src/parties/` (ADR 0009, migration `20260809000000_party`). A
  dossier is no longer limited to one client and one opponent: it holds any
  number of parties in any combination of roles. `Party` is a reusable identity
  (person, company, organisation, administration) with type-appropriate optional
  identifiers — a person has a CIN, an entity an RC/ICE — and no legal role.
  `CaseParty` carries the role, because the same person is مدعى عليه in one file
  and مستأنف in the next, plus `isFirmClient`, the explicit marker for
  موكل المكتب (the firm acts for the plaintiff in one matter and the defendant in
  another, so it is never inferred from the role). REST routes under `/parties`
  and `/dossiers/:id/parties` create, update, search (paginated), link, relink,
  and unlink; all tenant-scoped under RLS, gated by the new `party.view` and the
  existing `party.manage`, and additionally filtered by per-dossier access so a
  party never discloses a file the caller cannot open. Unlinking and archiving
  are soft deletes that preserve case history, and party identifiers are indexed
  but never unique — duplicate detection is advisory, reported for a human to
  merge, never a blocked write. Additive migration: no existing table, column, or
  row was altered, and `party.view` is backfilled to every membership already
  holding `party.manage`.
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
