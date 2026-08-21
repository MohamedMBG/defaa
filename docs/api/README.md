# API Documentation

The API is a NestJS REST service. API routes are versioned under `/api/v1`.

## Current Endpoints

| Method | Path                   | Purpose                  |
| ------ | ---------------------- | ------------------------ |
| GET    | `/api/v1/health/live`  | Process liveness         |
| GET    | `/api/v1/health/ready` | Dependency readiness     |
| GET    | `/api/v1/version`      | Service version metadata |

### Authentication

Public by design (no `@RequirePermission`); all four answer `404` while
`AUTH_SESSIONS_ENABLED=false`.

| Method | Path                    | Purpose                            |
| ------ | ----------------------- | ---------------------------------- |
| GET    | `/api/v1/auth/login`    | Start the OIDC authorization flow  |
| GET    | `/api/v1/auth/callback` | Complete login and set the session |
| GET    | `/api/v1/auth/session`  | The caller's own session context   |
| POST   | `/api/v1/auth/logout`   | Revoke the current session         |

#### `GET /api/v1/auth/session`

The one endpoint a client may call before it knows anything about itself. It
answers: am I signed in, who am I, which cabinet is active, which membership is
active, and what may that membership do.

`200` — the active session context:

```json
{
  "user": { "id": "uuid", "displayName": "…" },
  "cabinet": { "id": "uuid", "name": "…" },
  "membership": {
    "id": "uuid",
    "status": "ACTIVE",
    "rolePreset": "LAWYER",
    "accessMode": "ALL_NON_RESTRICTED",
    "language": "ar",
    "permissions": ["client.view", "dossier.view"]
  }
}
```

- The shape is `sessionIdentitySchema` in `@dossier-calm/contracts`
  (`packages/contracts/src/session.ts`), so the web app parses the response with
  the same definition the API answers with. `subjectFromSession` rebuilds an
  `AuthzSubject` from it, so a client evaluating an affordance uses the shared
  evaluator instead of a second, drifting copy of the rules.
- **`permissions` is the membership's explicit grant set, not the role preset's
  defaults**, and it is read from `request.authzSubject` — the very object
  `PermissionsGuard` evaluates — rather than from a second query. What the UI is
  told it may do and what the API will actually allow therefore cannot diverge.
  Grant names outside the current `FUNCTIONAL_PERMISSIONS` vocabulary are already
  dropped by `buildAuthzSubject`. The list is sorted, so the response is stable.
- `status` and `accessMode` come from the same subject; `rolePreset`, `language`,
  the user's `displayName`, and the cabinet's `name` are read from the database.
- **The response describes the ACTIVE cabinet and membership only.** A user
  holding memberships in several cabinets sees the one their session is scoped to
  and learns nothing about the others — not their ids, names, role presets, or
  permissions. Explicit cabinet selection remains a later slice; login still
  scopes the session to the first active membership.
- Nothing else is returned. No session id, cookie, expiry, or token; no OIDC
  claim or OIDC subject; no email; no other membership; no permission grant
  belonging to another membership; no internal column (`accessVersion`,
  `version`, `createdBy`, `deletedAt`, cabinet `timezone`/`locale`/`status`). The
  contract schema is `.strict()` so a future field cannot be added silently.

`401 AUTHENTICATION_REQUIRED` — standard problem-details, for **every**
unauthenticated cause: no cookie, a tampered or wrongly-signed cookie, an expired
session, a revoked session, and a membership or cabinet that has since gone are
all reported with an identical body. Only `requestId` differs. Which of them
applied is not the caller's to learn.

`404` — empty, exactly like the sibling auth routes, when
`AUTH_SESSIONS_ENABLED=false`.

**A non-ACTIVE membership is reported, not refused.** `INVITED`, `SUSPENDED`, and
`DEACTIVATED` return `200` carrying that status. This preserves the existing
middleware policy: `AuthContextMiddleware` resolves such a session and leaves the
refusal to `PermissionsGuard`, which answers `403` on every protected route.
Collapsing it into a `401` here would send a suspended member back to a login
that keeps succeeding, and round again; the client needs to distinguish "not
signed in" from "signed in but suspended" to say so in Arabic.

The route is public at the controller level because a `@RequirePermission` on it
would be circular — a client cannot know which permissions it holds until it has
asked. Authentication still gates the answer: the handler reads only what
`AuthContextMiddleware` already resolved from the session cookie and creates no
second session-resolution path. No cabinet, user, or membership id is accepted
from the request. The membership and cabinet are read under
`PrismaService.withTenant` (RLS), bound additionally to the session's user;
`users` is global identity with no cabinet column, no RLS policy, and no grant to
the tenant role, so it is read by primary key on the base connection — the same
pattern session resolution itself uses for `sessions`.

Behaviour is pinned by `apps/api/src/auth/auth.controller.test.ts`,
`apps/api/src/auth/session-identity.service.test.ts`, and the DATABASE_URL-gated
`apps/api/src/auth/session-identity.service.integration.test.ts`.

### Team

| Method | Path                                  | Permission     |
| ------ | ------------------------------------- | -------------- |
| GET    | `/api/v1/team/memberships`            | `team.view`    |
| PATCH  | `/api/v1/team/memberships/:id`        | `team.view` \* |
| GET    | `/api/v1/team/invitations`            | `team.view`    |
| POST   | `/api/v1/team/invitations`            | `team.invite`  |
| POST   | `/api/v1/team/invitations/:id/revoke` | `team.invite`  |

\* The route guard is the entry check only. `TeamService.updateMembership` then
calls `canAdministerMembershipUpdate`, which requires `team.manage_roles` for a
role or grant change and `team.manage_access` for an access-mode or language
change, and refuses self-modification.

Both membership routes answer the same `MembershipSummary`: `id`, `userId`,
`displayName`, `status`, `rolePreset`, `accessMode`, `language`, and the
membership's explicit `permissions`. `PATCH` returns the stored row, so a client
refreshes from what the server actually wrote rather than from what it sent.

- `displayName` is the only field taken from `users`. The address and the OIDC
  subject are not exposed: naming a colleague inside your own cabinet is
  ordinary team awareness, their login identity is not. It is read by primary
  key on the base connection, because `users` is global identity with no cabinet
  column, no RLS policy, and no grant to the tenant role — the same pattern
  `SessionIdentityService` uses, and only ever for ids that came out of this
  cabinet's own memberships.
- `permissions` is the membership's explicit grant set, never the role preset's
  defaults, so a membership whose grants diverge from its preset is reported
  honestly.
- The list covers the caller's cabinet only (`withTenant`) and excludes
  soft-deleted memberships, ordered oldest first.

### Dossiers (الملفات)

Implemented in `apps/api/src/dossiers/`. Every route is tenant-scoped through
`PrismaService.withTenant`; the cabinet comes from the session and is never read
from a request body or query.

| Method | Path                                             | Permission        |
| ------ | ------------------------------------------------ | ----------------- |
| GET    | `/api/v1/dossiers`                               | `dossier.view`    |
| GET    | `/api/v1/dossiers/:id`                           | `dossier.view`    |
| POST   | `/api/v1/dossiers`                               | `dossier.create`  |
| PATCH  | `/api/v1/dossiers/:id`                           | `dossier.update`  |
| DELETE | `/api/v1/dossiers/:id`                           | `dossier.archive` |
| GET    | `/api/v1/dossiers/:id/assignments`               | `dossier.view`    |
| POST   | `/api/v1/dossiers/:id/assignments`               | `dossier.assign`  |
| DELETE | `/api/v1/dossiers/:id/assignments/:membershipId` | `dossier.assign`  |

Per-dossier access rules (ADR 0011), implemented in
`apps/api/src/dossiers/access-rule.controller.ts`:

| Method | Path                                        | Permission              |
| ------ | ------------------------------------------- | ----------------------- |
| GET    | `/api/v1/dossiers/:id/access-rules`         | `dossier.view`          |
| POST   | `/api/v1/dossiers/:id/access-rules`         | `dossier.manage_access` |
| PATCH  | `/api/v1/dossiers/:id/access-rules/:ruleId` | `dossier.manage_access` |
| DELETE | `/api/v1/dossiers/:id/access-rules/:ruleId` | `dossier.manage_access` |
| POST   | `/api/v1/dossiers/:id/emergency-access`     | `cabinet.manage`        |

Contracts and behaviour:

- Bodies are parsed with `dossierCreateSchema`, `dossierUpdateSchema`, and
  `dossierAssignmentCreateSchema` before reaching a service; unknown fields are
  rejected rather than mass-assigned, so a client cannot set `cabinetId`,
  `version`, or the archive fields. `dossierListQuerySchema` caps `pageSize` at
  100, so no caller can request an unbounded list.
- `internalReference` is unique per cabinet. A collision is `409 CONFLICT`; the
  same file number in a different cabinet is fine.
- Setting or clearing `isRestricted` additionally requires `dossier.restrict`
  and answers `403 AUTHORIZATION_DENIED` without it. This is not a disclosure:
  the caller supplied the flag themselves.
- `DELETE /dossiers/:id` **archives** — `status = ARCHIVED` plus `archivedAt`,
  written together. Parties, case links, and access rules are untouched.
  Archiving an already archived dossier is a no-op success. Archived files are
  excluded from `GET /dossiers` unless `includeArchived=true`.
- The functional permission does **not** grant access to a particular file. The
  service additionally resolves per-dossier access through
  `DossierAccessResolver`, and the list is filtered in SQL so pagination and the
  `total` stay honest — a count that includes an unreachable file is itself a
  disclosure.
- Every denial on this surface is `404 RESOURCE_NOT_FOUND`: an inaccessible
  dossier, a dossier in another cabinet, an unknown membership on an assignment,
  and a nonexistent id are indistinguishable. A `403` would confirm the record
  exists. The two exceptions above (`409`, and `403` on the confidentiality
  flag) disclose nothing the caller did not already send.
- Assignment writes are guarded by their own `dossier.assign`, held by the
  `OWNER`, `ADMINISTRATOR`, and `LAWYER` presets. Not `dossier.update`, which
  `LEGAL_ASSISTANT` also holds — an assistant who may edit a matter must not
  thereby be able to hand a colleague access to it. Not `team.manage_access`
  either: staffing your own file is case management, and a lawyer holds no
  team-administration permission at all. An assistant can be granted
  `dossier.assign` explicitly on their membership. The service re-checks the
  permission after the route guard, so the rule survives a controller refactor.
  A duplicate assignment is `409 CONFLICT`; a suspended or cross-cabinet
  membership is `404`; a missing `dossier.assign` is `403` (the caller's own
  permission, disclosing nothing about the file).
- An assignment grants **no dossier action**. It only satisfies `isAssigned` for
  `canAccessDossier`, which stays authoritative: the assignee still needs their
  own functional permissions, an explicit DENY still overrides the assignment,
  and a restricted file still requires an explicit ALLOW.
- Dossier writes are audited (`dossier.created`, `dossier.updated`,
  `dossier.restriction_changed`, `dossier.archived`, `dossier.assigned`,
  `dossier.unassigned`, `dossier.access_rule.created` / `.updated` / `.revoked` /
  `.self_preserved`) with ids and closed vocabulary only, never the title, the
  parties, the court reference, or an access rule's `reason`. Confidentiality,
  assignment, and access-rule changes are recorded at `WARNING` severity.

Access rules — behaviour:

- Writes need `dossier.manage_access` (OWNER, ADMINISTRATOR, LAWYER presets, or
  an explicit membership grant). `team.manage_access` also satisfies the
  service-side policy, for cabinet administrators. Reading needs only
  `dossier.view`: knowing who may open a matter you already work on is ordinary
  case awareness, and rules name memberships, not personal data.
- The dossier gate runs **before** the policy check, so a caller can never write
  a rule for a file they cannot open themselves, and an unreachable dossier stays
  a `404` with no policy detail attached. A policy denial on a dossier the caller
  _can_ reach is a `403` — they have already proved they may see it.
- Nobody may write a rule aimed at their own membership
  (`canManageDossierAccessRule`). The single exception is the automatic ALLOW the
  system writes when a caller restricts a dossier — see below.
- One rule per `(dossier, membership)`. A second `POST` is `409 CONFLICT`, never
  an overwrite: silently replacing an access decision is how a DENY becomes an
  ALLOW. Use `PATCH` to change one; `PATCH` cannot repoint a rule at a different
  membership or dossier. `DELETE` hard-deletes — a soft-deleted ALLOW that still
  granted access would be a security bug.
- `reason` is required on create, capped at 500 characters, stored on the rule
  and never copied into audit metadata.
- Validity windows are `validFrom` inclusive / `validUntil` exclusive, and
  `validUntil` must be after `validFrom` — checked against the stored row on
  `PATCH`, since only one bound may be supplied. `GET` returns expired and
  not-yet-active rules with `isEffective: false`; `?effectiveOnly=true` narrows to
  what `canAccessDossier` would apply right now.
- **Emergency access recovery** (ADR 0012) — `POST /dossiers/:id/emergency-access`
  with `{ "justification": "…" }` repairs the one unreachable state the API can
  otherwise produce: a restricted dossier whose last effective ALLOW was revoked,
  which nobody can open and for which nobody can write a rule. Gated on
  `cabinet.manage`, held by exactly the OWNER and ADMINISTRATOR presets.

  It is not a bypass: the service feeds the evaluator's own
  `ownerEmergencyAccess` input and takes its answer, so an explicit DENY still
  refuses (`409`), `accessMode: NONE` and an inactive membership still refuse
  (`403`), and a non-restricted dossier is decided by the ordinary access mode.
  A rule that exists but is not an effective ALLOW is refused (`409`), never
  rewritten.

  On success it persists an open-ended ALLOW for the caller's own membership on
  that one dossier, carrying the justification as the rule's `reason` behind an
  `Emergency recovery: ` prefix. Nothing cabinet-wide, no functional permission,
  no second file. Repeating it writes no second rule (`created: false`), and a
  dossier in another cabinet is the same `404` as one that does not exist.

  Audited as `dossier.emergency_access_recovered` at **CRITICAL** severity; a
  refused attempt on an existing dossier is `dossier.emergency_access_refused` at
  `WARNING`. Metadata is ids only — the justification stays on the rule.

- **Restriction never removes the restrictor's own access** (ADR 0011). Setting
  `isRestricted=true` — or creating a dossier already restricted — guarantees the
  caller an effective ALLOW in the same transaction: one is created if none
  exists, nothing is written if an effective ALLOW is already there, and the
  whole update is rejected with `409 CONFLICT` if the caller has a DENY or a rule
  that is not currently an effective ALLOW. Neither is overwritten silently.
  Un-restricting leaves the rule for a human to review.

### Parties (الأطراف)

Implemented in `apps/api/src/parties/`. Every route is tenant-scoped through
`PrismaService.withTenant`; the cabinet comes from the session and is never read
from a request body or query.

| Method | Path                                               | Permission     |
| ------ | -------------------------------------------------- | -------------- |
| GET    | `/api/v1/parties`                                  | `party.view`   |
| GET    | `/api/v1/parties/:id`                              | `party.view`   |
| POST   | `/api/v1/parties`                                  | `party.manage` |
| PATCH  | `/api/v1/parties/:id`                              | `party.manage` |
| DELETE | `/api/v1/parties/:id`                              | `party.manage` |
| GET    | `/api/v1/dossiers/:dossierId/parties`              | `party.view`   |
| POST   | `/api/v1/dossiers/:dossierId/parties`              | `party.manage` |
| PATCH  | `/api/v1/dossiers/:dossierId/parties/:casePartyId` | `party.manage` |
| DELETE | `/api/v1/dossiers/:dossierId/parties/:casePartyId` | `party.manage` |

Contracts and behaviour:

- Bodies are parsed with `partyCreateSchema`, `partyUpdateSchema`,
  `casePartyCreateSchema`, and `casePartyUpdateSchema` before reaching a service;
  unknown fields are rejected rather than mass-assigned. `partyListQuerySchema`
  caps `pageSize`, so no caller can request an unbounded list.
- `PATCH /parties/:id` changes **global identity only**; a legal role is only
  reachable through `PATCH /dossiers/:dossierId/parties/:casePartyId`. `type` is
  immutable.
- `POST /parties` returns `{ party, duplicates }`. The duplicates are advisory
  hints (matching CIN, RC, ICE, or folded name) — the create already succeeded.
- `DELETE /parties/:id` archives the party (soft delete) and leaves its case
  links intact. `DELETE /dossiers/:id/parties/:casePartyId` removes the party
  from that dossier only and never touches the party record.
- The functional permission does **not** grant access to a particular dossier.
  Dossier-scoped routes additionally resolve the caller's per-dossier access, and
  `GET /parties/:id` returns only the case links whose dossier the caller may
  reach — including in any count derived from them.
- Every denial on this surface is `404 RESOURCE_NOT_FOUND`: an inaccessible
  dossier, a party in another cabinet, and a nonexistent id are indistinguishable.
  A `403` would confirm the record exists.
- Party writes and link changes are audited (`party.created`, `party.updated`,
  `party.archived`, `party.linked_to_dossier`, `party.case_link_updated`,
  `party.case_role_changed`, `party.removed_from_dossier`) with ids only, never
  names or identifiers.

### Clients (الموكلون)

Implemented in `apps/api/src/clients/`. Every route is tenant-scoped through
`PrismaService.withTenant`; the cabinet comes from the session and is never read
from a request body or query.

| Method | Path                                      | Permission       |
| ------ | ----------------------------------------- | ---------------- |
| GET    | `/api/v1/clients`                         | `client.view`    |
| GET    | `/api/v1/clients/:id`                     | `client.view`    |
| POST   | `/api/v1/clients`                         | `client.create`  |
| PATCH  | `/api/v1/clients/:id`                     | `client.update`  |
| DELETE | `/api/v1/clients/:id`                     | `client.archive` |
| GET    | `/api/v1/clients/:id/dossiers`            | `client.view`    |
| POST   | `/api/v1/clients/:id/dossiers`            | `client.update`  |
| DELETE | `/api/v1/clients/:id/dossiers/:dossierId` | `client.update`  |
| GET    | `/api/v1/dossiers/:dossierId/clients`     | `client.view`    |

Contracts and behaviour:

- A client is a **relationship**, not an identity (ADR 0013). `POST /clients`
  takes a `partyId` and never a name, CIN, RC, ICE, phone, or address —
  `clientCreateSchema` rejects them. Identity is edited through
  `PATCH /parties/:id` and read back on every client response as `displayName`
  and `partyType`.
- Bodies are parsed with `clientCreateSchema`, `clientUpdateSchema`, and
  `clientDossierLinkSchema`; unknown fields are rejected rather than
  mass-assigned, so a client cannot set `cabinetId`, `version`, or the archive
  fields. `clientListQuerySchema` caps `pageSize` at 100.
- `partyId` is immutable after creation: repointing a client at a different
  identity would silently rewrite who the firm represents.
- A party may be a client at most once per cabinet — a second registration is
  `409 CONFLICT`, unlike the advisory duplicate hints on `POST /parties`, because
  the party id is exact. `reference` is unique per cabinet and its collision is a
  separate `409`. Re-registering an **archived** client revives that row
  (`client.restored`) instead of creating a second one.
- **There is no Client–Dossier table.** `POST /clients/:id/dossiers` writes
  `case_parties.is_firm_client = true` for that client's party — the single
  source of truth for موكل المكتب (ADR 0009) — which is why the body requires a
  legal `role`. Recording the same client twice in one dossier is `409`.
  `DELETE /clients/:id/dossiers/:dossierId` clears the flag and **leaves the
  party in the file**: their involvement is legal history, and only the
  representation ended. Removing them from the dossier entirely remains
  `DELETE /dossiers/:dossierId/parties/:casePartyId`.
- `GET /dossiers/:id/clients` can return a row with `clientId: null` — a party
  flagged موكل المكتب through the party API, or predating this model. That state
  is reported honestly rather than hidden.
- `DELETE /clients/:id` **archives** — `status = ARCHIVED` plus `archivedAt`,
  written together under a CHECK constraint. The party, its case links, and every
  past `isFirmClient` flag survive. Archiving twice is a no-op success; archived
  clients leave `GET /clients` unless `includeArchived=true`, stay readable by
  id, and cannot be linked to a new dossier (`409`).
- The functional permission does **not** grant access to a particular dossier.
  Every dossier-touching route resolves per-dossier access separately, and
  `GET /clients/:id` and `GET /clients/:id/dossiers` return only the files the
  caller may reach — including in any count derived from them. Being linked to a
  client grants no dossier access whatsoever.
- Every denial is `404 RESOURCE_NOT_FOUND`: an inaccessible dossier, a party or
  client in another cabinet, and a nonexistent id are indistinguishable. The
  exceptions disclose nothing new — the `409`s above, and a `403` when the
  service re-check finds the caller lacks `client.update` on a link write.
- Client writes are audited (`client.created`, `client.restored`,
  `client.updated`, `client.archived`, `client.linked_to_dossier`,
  `client.unlinked_from_dossier`) with ids and closed vocabulary only. Field
  _names_ are recorded on an update; the party's name, the client reference, and
  the relationship notes never reach the trail.

## Error Shape

Feature endpoints must use the standard problem-details shape implemented in
`apps/api/src/problem-details.ts`. The current health endpoints return simple
status payloads only.

Error bodies are machine-readable and language-neutral: a stable `code`, a
`requestId`, and no user-facing prose. The Arabic message shown to the user is
chosen by the web app from the code, so the API never becomes a second
translation catalogue.

## Permissions

Every product endpoint is authenticated and permission-gated by
`PermissionsGuard`, which reads the `@RequirePermission` metadata on the route
and evaluates it against the session's resolved membership. The team and party
endpoints follow this pattern; any new endpoint must too.

OIDC/session runtime configuration is implemented in `@dossier-calm/config`.
`AUTH_SESSIONS_ENABLED=false` is the default. When an auth endpoint enables
sessions, startup validation requires OIDC issuer/client settings and a strong
session secret before login, callback, logout, or revocation routes can safely
be exposed.

Team-membership endpoints must (and the implemented ones do):

- parse update bodies with `membershipAdminUpdateSchema`;
- reject unknown fields rather than mass-assigning ORM records;
- call `canAdministerMembershipUpdate` before changing role presets,
  permission grants, access modes, membership status, or membership language;
- map denials to the standard non-disclosing problem-details error shape;
- audit every allowed and denied security-sensitive change.

Dossier-scoped endpoints resolve per-dossier access through
`DossierAccessResolver` (`apps/api/src/parties/dossier-access.resolver.ts`),
which reads the dossier's `is_restricted` flag, the caller's `DossierAssignment`
rows, and their effective `DossierAccessRule` rows, then defers the decision to
`canAccessDossier` in `@dossier-calm/contracts`. The dossier and party services
follow this pattern; any new dossier-scoped endpoint must too.

`assertDossierAction` in `apps/api/src/authorization.ts` remains available for
routes that need the decision mapped straight onto a response. It maps:

- missing authentication to `401 AUTHENTICATION_REQUIRED`;
- inactive membership or missing functional permission to
  `403 AUTHORIZATION_DENIED`;
- dossier access denial to `404 RESOURCE_NOT_FOUND` without exposing whether
  the dossier exists.
