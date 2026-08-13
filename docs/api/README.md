# API Documentation

The API is a NestJS REST service. API routes are versioned under `/api/v1`.

## Current Endpoints

| Method | Path                   | Purpose                  |
| ------ | ---------------------- | ------------------------ |
| GET    | `/api/v1/health/live`  | Process liveness         |
| GET    | `/api/v1/health/ready` | Dependency readiness     |
| GET    | `/api/v1/version`      | Service version metadata |

### Authentication

Public by design (no `@RequirePermission`); all three answer `404` while
`AUTH_SESSIONS_ENABLED=false`.

| Method | Path                    | Purpose                            |
| ------ | ----------------------- | ---------------------------------- |
| GET    | `/api/v1/auth/login`    | Start the OIDC authorization flow  |
| GET    | `/api/v1/auth/callback` | Complete login and set the session |
| POST   | `/api/v1/auth/logout`   | Revoke the current session         |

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
