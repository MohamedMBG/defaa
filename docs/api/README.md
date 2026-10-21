# API Documentation

The API is a NestJS REST service. API routes are versioned under `/api/v1`.

## Current Endpoints

| Method | Path                   | Purpose                  |
| ------ | ---------------------- | ------------------------ |
| GET    | `/api/v1/health/live`  | Process liveness         |
| GET    | `/api/v1/health/ready` | Dependency readiness     |
| GET    | `/api/v1/version`      | Service version metadata |

### Reports

| Method | Path                       | Permission    | Purpose                                                                                 |
| ------ | -------------------------- | ------------- | --------------------------------------------------------------------------------------- |
| GET    | `/api/v1/reports/overview` | `report.view` | Aggregate visible dossiers by category and city, and non-archived clients by party type |

The response includes the dossier section only when the member also has
`dossier.view`, and the client section only with `client.view`. Dossier totals
and groups use the existing per-dossier access resolver, exclude archived
files, and therefore never count a restricted file the member cannot open.
Client totals and groups exclude archived clients. The city list is bounded to
the 20 most common recorded cities, plus a separate count for files without a
city.

Optional `from` and `to` query parameters are ISO calendar dates (`YYYY-MM-DD`).
They are inclusive dates in `Africa/Casablanca`; `from` must not exceed `to`.
The dossier section filters `openedAt`, and the client section filters
`clientSince`. An active period excludes records with a missing relevant date.
Without a period, dated and undated records are included. Invalid or unknown
query parameters return `422 VALIDATION_FAILED`. Report filters do not expand
the caller's tenant or dossier access.

### Settings, notifications, and dossier activity

| Method | Path                                         | Permission       | Purpose                                                                                  |
| ------ | -------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------- |
| GET    | `/api/v1/settings`                           | `cabinet.manage` | Read the active cabinet settings and the caller's notification preferences               |
| PATCH  | `/api/v1/settings`                           | `cabinet.manage` | Update cabinet identity and the caller's notification preferences; writes an audit event |
| GET    | `/api/v1/notifications`                      | `team.view`      | List notifications for the active membership, newest first                               |
| PATCH  | `/api/v1/notifications/:id`                  | `team.view`      | Mark the caller's notification read or unread; does not alter legal records              |
| GET    | `/api/v1/dossiers/:dossierId/activity`       | `dossier.view`   | Read the persisted dossier activity projection                                           |
| POST   | `/api/v1/dossiers/:dossierId/activity/notes` | `dossier.update` | Append an immutable internal note to the dossier timeline                                |

All settings, notifications, and notes are tenant-scoped server-side. A dossier
the caller cannot access is returned as `404`, not a distinguishable denial.

### Notification files — ملف التبليغ

| Method | Path                                                     | Permission                                       | Purpose                                                                      |
| ------ | -------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------- |
| GET    | `/api/v1/notification-files`                             | `notification_file.view`                         | List only notification files on dossiers visible to the member               |
| GET    | `/api/v1/notification-files/:id`                         | `notification_file.view`                         | Read one internal notification workflow                                      |
| POST   | `/api/v1/notification-files`                             | `notification_file.manage`                       | Create a prepared workflow with linked dossier, client, recipient, and steps |
| PATCH  | `/api/v1/notification-files/:id`                         | `notification_file.manage`                       | Update metadata or advance/cancel its status                                 |
| PATCH  | `/api/v1/notification-files/:id/steps/:stepId`           | `notification_file.manage`                       | Update one procedural follow-up step                                         |
| POST   | `/api/v1/notification-files/:id/attachments/:documentId` | `notification_file.manage` + document visibility | Attach an existing document from the same dossier                            |
| DELETE | `/api/v1/notification-files/:id/attachments/:documentId` | `notification_file.manage`                       | Remove a document attachment                                                 |
| GET    | `/api/v1/notification-files/:id/pdf`                     | `notification_file.view`                         | Download an audited PDF export                                               |
| GET    | `/api/v1/notification-files/:id/word`                    | `notification_file.view`                         | Download an audited Word-compatible export                                   |

These are internal cabinet records only. They do not send a notification to the
recipient or expose a client-facing channel. Dossier access is resolved before
listing or reading, and inaccessible records are indistinguishable from missing
records. The migration is `20260907010000_notification_files`.

### Enforcement files — ملف التنفيذ

| Method | Path                                                    | Permission                                 | Purpose                                                                      |
| ------ | ------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------- |
| GET    | `/api/v1/enforcement-files`                             | `enforcement.view`                         | List files on accessible dossiers                                            |
| GET    | `/api/v1/enforcement-files/:id`                         | `enforcement.view`                         | Read one internal enforcement workflow                                       |
| POST   | `/api/v1/enforcement-files`                             | `enforcement.manage`                       | Create a workflow linked to an originating dossier, client, and debtor party |
| PATCH  | `/api/v1/enforcement-files/:id`                         | `enforcement.manage`                       | Update metadata or advance, suspend, or cancel status                        |
| PATCH  | `/api/v1/enforcement-files/:id/steps/:stepId`           | `enforcement.manage`                       | Update one enforcement procedure step                                        |
| POST   | `/api/v1/enforcement-files/:id/attachments/:documentId` | `enforcement.manage` + document visibility | Attach an existing document from the same dossier                            |
| DELETE | `/api/v1/enforcement-files/:id/attachments/:documentId` | `enforcement.manage`                       | Remove a document attachment                                                 |
| GET    | `/api/v1/enforcement-files/:id/pdf`                     | `enforcement.view`                         | Download an audited PDF export                                               |
| GET    | `/api/v1/enforcement-files/:id/word`                    | `enforcement.view`                         | Download an audited Word-compatible export                                   |

The workflow is internal and sends no message to the debtor. The migration is
`20260907020000_enforcement_files`; inaccessible dossiers return the same 404 as
missing records.

### Procedural copy requests — طلبات التبليغ والتنفيذ

The unified `/procedural-documents` page exposes the same versioned
طلب تبليغ، طلب تنفيذ، and طلب تبليغ وتنفيذ workflow globally and from a dossier's
Documents tab. Both entry points use the same preparation, validation, create,
approval, and export routes. Existing notification/enforcement records remain
available through the legacy routes above and are also shown on the unified page.
The procedural routes, permissions, validation, and frozen template rules are documented in
[`procedural-documents.md`](procedural-documents.md).

### Internal assistant

| Method | Path                     | Permission     | Purpose                                      |
| ------ | ------------------------ | -------------- | -------------------------------------------- |
| POST   | `/api/v1/assistant/chat` | `dossier.view` | Arabic guidance on using the internal system |

The request accepts a message (1–1600 characters) and an optional current
feature. The signed-in member and cabinet are read only from the session; no
client, dossier, document, or conversation identifier is accepted. The route
uses `GROQ_API_KEY` and `GROQ_MODEL` (default `openai/gpt-oss-20b`), rate-limits
requests per membership, and writes an audit event without prompt or reply text.
It is product-use guidance, not legal advice or a search across cabinet records.

Questions about Moroccan law are answered by the legal knowledge base below, not
here.

### قاعدة المعرفة القانونية — Moroccan legal knowledge base

| Method | Path                  | Permission     | Purpose                                                         |
| ------ | --------------------- | -------------- | --------------------------------------------------------------- |
| POST   | `/api/v1/legal/ask`   | `dossier.view` | Grounded answer over the stored Moroccan legal corpus           |
| GET    | `/api/v1/legal/codes` | `dossier.view` | Catalog of covered laws with stored and verified passage counts |

The database, not the language model, is the source of truth for Moroccan law.
A question is answered by detecting any explicit citation, retrieving candidates
from the corpus by exact reference, full-text, and vector similarity, reranking
them, and validating that they actually support an answer. Only then does Groq
see them — labelled `SOURCE_1`, `SOURCE_2`, … — and it may cite nothing else.
The backend resolves those handles back to stored rows, so every law name,
article number, publisher, and URL a lawyer reads comes from the database rather
than from generated text. See ADR 0016 and
`docs/architecture/moroccan-legal-knowledge-base.md`.

`POST /api/v1/legal/ask` accepts:

```json
{
  "question": "…",
  "includeHistorical": false,
  "asOfDate": "2019-06-01",
  "conversation": [{ "role": "user", "content": "…" }]
}
```

`conversation` is optional, contains at most six prior turns of up to 600
characters each, and supports follow-up questions. Prior turns help resolve
context but are not legal evidence. The current request's retrieved legal
passages remain the only citation source. The question and context are sent to
the configured answer provider and are not written to application logs or audit
records; users should omit client identifiers and confidential details.

`question` is 3–1200 characters. `includeHistorical` and `asOfDate` are
optional: retrieval prefers texts in force, and these ask instead for the law as
it stood at a past date — which is what governs a dispute over earlier facts.
No cabinet, dossier, or client may be named; both are read from the session.

The response carries the answer and its citations as separate structured fields,
so the interface never parses metadata out of prose:

```json
{
  "answer": "…متن الجواب مع الإحالات [1]",
  "citations": [
    {
      "id": "…",
      "marker": 1,
      "sourceType": "LEGISLATION",
      "authorityLevel": "LEGISLATION",
      "lawCode": "DOC",
      "lawName": "قانون الالتزامات والعقود",
      "articleNumber": "230",
      "excerpt": "…",
      "sourceName": "الأمانة العامة للحكومة",
      "sourceUrl": "https://…",
      "officialSource": true,
      "verification": "OFFICIAL_VERIFIED",
      "isCurrent": true,
      "version": 1,
      "language": "AR",
      "score": 0.91
    }
  ],
  "grounded": true,
  "insufficientSources": false,
  "confidence": "high",
  "detectedReferences": [{ "referenceType": "article", "articleNumber": "230", "lawCode": "DOC" }]
}
```

`marker` matches the `[1]`, `[2]` markers in `answer`. A citation the model made
up resolves to no passage, is discarded, and is removed from the answer text.
Embeddings and internal scoring features are never exposed.

When the corpus cannot support an answer — the cited article is not stored, or
nothing retrieved is relevant enough — the response is `200` with
`grounded: false`, `insufficientSources: true`, no citations, and a professional
Arabic statement that the knowledge base does not contain sufficient verified
references. That is a legitimate answer, not an error: the internal reason is
logged, never shown. `503` means the capability itself is unavailable
(no credential, provider failure, or a model response outside the schema).

Both routes are rate-limited per membership and audit only ids and counts —
never the question, the answer, or a retrieved passage.

Legislation is shared reference data readable by every cabinet. A firm's private
legal material is confined to that cabinet by row-level security, and no tenant
connection can write the shared corpus. Ingestion is a command
(`pnpm legal:ingest`), not an endpoint.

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

- The shape is `sessionIdentitySchema` in `@defaa/contracts`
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
- `POST /dossiers` names **all** of the file's parties in one atomic write.
  `client` (موكل المكتب, linked with `isFirmClient = true`) is named by exactly
  one of `clientId` (an existing, non-archived client), `partyId` (an existing
  party — its client row is reused, or created with `status = ACTIVE` and
  `clientSince = openedAt`), or `party` (a new identity, validated by
  `partyCreateSchema`, created as a `Party` and a `Client`). `parties` (default
  `[]`, at most 20) names the other parties — each `partyId` or `party`, with
  `role`, `roleLabel` (role `OTHER` only), and `notes` — linked with
  `isFirmClient = false`. The same existing `partyId` may not appear twice
  (`422`, field `parties.<i>.partyId`).
- Intake permissions on top of `dossier.create`: a new client identity needs
  `party.manage` **and** `client.create`; registering an existing party as a new
  client needs `client.create`; a non-empty `parties` needs `party.manage` (the
  permission behind `POST /dossiers/:id/parties`). A missing one answers
  `403 AUTHORIZATION_DENIED`. A `partyId` that is unknown, archived, or in
  another cabinet answers `422 VALIDATION_FAILED` with error code
  `PARTY_NOT_FOUND` on `client.partyId` or `parties.<i>.partyId`; a further party
  that is the client again answers `422` with `DUPLICATE_PARTY`; an archived
  client relationship answers `409 CONFLICT` (error code `CLIENT_ARCHIVED`).
  Every refusal is decided before the first write, and a later failure rolls
  the whole intake back, so no party, client, or dossier is left behind. After
  commit the service audits
  `dossier.created`, `party.created` / `client.created` per new row
  (`source: "dossier_intake"`), `dossier.client_linked`, and
  `party.linked_to_dossier` per further party — ids and closed vocabulary only.
- `PATCH /dossiers/:id` accepts `null` for `courtReference`, `court`, `city`,
  `chamber`, `notes`, `openedAt`, `nextActionText`, and `nextActionAt` to clear
  the stored value; omitting a field leaves it untouched. `internalReference`
  and `title` cannot be cleared.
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
- **A party is not a client.** Neither `POST /parties` nor
  `POST /dossiers/:dossierId/parties` writes a `Client` row: being involved in a
  matter is not a representation relationship. The link body's `isFirmClient`
  marks موكل المكتب on that one file and is explicit rather than inferred from
  the role, because the firm acts for the plaintiff in one matter and the
  defendant in the next; registering the party as a client of the cabinet is
  `POST /clients`. The web الأطراف screens send `isFirmClient: false` and offer
  no control to change it, so a party can never become a client as a side effect
  of being linked to a file.
- **Client relationship on reads (ADR 0013).** For a member holding
  `client.view`, every item of `GET /parties` and the body of
  `GET /parties/:id` carry
  `client: { id, status, reference } | null` — the party's _live_
  representation relationship (`status` is a `ClientStatus`, `reference` the
  cabinet's رقم الموكل or `null`). `null` means no `Client` row or only an
  archived one: a former client reads like a party never represented. It is
  fetched as a relation select on the same party query, bounded by the page
  (no per-row lookup). Without `client.view` the `client` key is **absent**,
  not `null`, since a `null` would itself say "not a client".
  `PATCH /parties/:id` and `POST /parties` do not return the field.
- `GET /parties?isClient=true|false` narrows the list to parties with a live
  client relationship (`true`), or to those without one, archived clients
  included (`false`). Only the literals `true` and `false` are accepted; any
  other value is `422 VALIDATION_FAILED`. `total` counts the filtered set. The
  filter requires `client.view`: without it the request is refused with
  `403 AUTHORIZATION_DENIED` rather than silently ignored. The refusal is about
  the caller's own permission and is the same whatever the cabinet holds, so
  it discloses no record.
- `DELETE /parties/:id` archives the party (soft delete) and leaves its case
  links intact. `DELETE /dossiers/:id/parties/:casePartyId` removes the party
  from that dossier only and never touches the party record.
- The functional permission does **not** grant access to a particular dossier.
  Dossier-scoped routes additionally resolve the caller's per-dossier access, and
  `GET /parties/:id` returns only the case links whose dossier the caller may
  reach — including in any count derived from them.
- Every record-level denial on this surface is `404 RESOURCE_NOT_FOUND`: an
  inaccessible dossier, a party in another cabinet, and a nonexistent id are
  indistinguishable. A `403` would confirm the record exists. The one `403` is
  the `isClient` filter above, which concerns the caller's permission, not a
  record.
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

### Hearings (الجلسات)

Implemented in `apps/api/src/hearings/`. Every route is tenant-scoped through
`PrismaService.withTenant`; the cabinet comes from the session and is never read
from a request body or query.

| Method | Path                                   | Permission              |
| ------ | -------------------------------------- | ----------------------- |
| GET    | `/api/v1/hearings`                     | `hearing.view`          |
| GET    | `/api/v1/hearings/:id`                 | `hearing.view`          |
| POST   | `/api/v1/hearings`                     | `hearing.manage`        |
| PATCH  | `/api/v1/hearings/:id`                 | `hearing.manage`        |
| POST   | `/api/v1/hearings/:id/result`          | `hearing.record_result` |
| GET    | `/api/v1/dossiers/:dossierId/hearings` | `hearing.view`          |

**Response shape.** Every route answers `HearingSummary`, an explicit field list
rather than a row projection:

```json
{
  "id": "uuid",
  "dossierId": "uuid",
  "scheduledAt": "2026-09-01T09:00:00.000Z",
  "purpose": "PLEADING",
  "purposeLabel": null,
  "status": "SCHEDULED",
  "court": "محكمة الاستئناف",
  "chamber": null,
  "courtroom": null,
  "judgePanel": null,
  "notes": null,
  "result": null,
  "resultRecordedAt": null,
  "nextHearingId": null,
  "cancelledAt": null,
  "cancelReason": null
}
```

The actor columns (`createdBy`, `updatedBy`, `resultRecordedBy`, `cancelledBy`),
`cabinetId`, and `version` are **not** exposed, matching `DossierSummary`. The
two list routes answer `{ items, total, page, pageSize }`.

Contracts and behaviour:

- Bodies are parsed with `hearingCreateSchema`, `hearingUpdateSchema`, and
  `hearingResultSchema` before reaching a service; unknown fields are rejected
  rather than mass-assigned. `hearingListQuerySchema` caps `pageSize` at 100.
- Query parameters on both list routes: `from` (inclusive lower bound on
  `scheduledAt`), `to` (**exclusive** upper bound), `dossierId`, `status`,
  `page`, `pageSize`. `from`/`to` is the calendar window — جلسات اليوم and
  الجلسات القادمة are the same query with different bounds. Rows are ordered by
  `scheduledAt` ascending, then by id. On `GET /dossiers/:dossierId/hearings`
  the path wins over any `dossierId` in the query.
- `POST /hearings` takes `dossierId` in the body alongside the create fields.
  `hearingCreateSchema` is `.strict()` and declares no dossier of its own, so the
  controller splits `dossierId` off, validates it as a UUID, and parses the rest
  with the contract — the body still cannot reach a cabinet, a status, or a
  result.
- A new hearing is always `SCHEDULED`. Entering a sitting that already took place
  is two audited calls — schedule it, then record its result — never one write
  that could claim an outcome nobody recorded.
- **`PATCH` cannot reach the outcome.** `status`, `result`, `resultRecordedAt`,
  `nextHearingId`, `cancelledAt`, `cancelReason`, `cabinetId`, `dossierId`, and
  `version` are absent from the update schema, and the service builds its Prisma
  payload field by field rather than spreading the body. `PATCH` on a hearing
  that already carries an outcome is `409 CONFLICT`.
- A free-text `purposeLabel` is only valid with `purpose: "OTHER"`. The contract
  checks the pair within one payload; the service additionally checks the value
  merged with the stored row, so a partial update cannot produce a state the
  database CHECK constraint refuses. Supplying a label beside a named purpose is
  `422`; moving an existing `OTHER` hearing to a named purpose clears the label,
  because the update schema has no way to clear it otherwise.
- **`POST /hearings/:id/result` is the whole post-hearing workflow, atomically**
  (AGENTS.md §4). In one transaction it settles the hearing
  (`status`/`result`/`resultRecordedAt`/`resultRecordedBy`), creates the
  follow-up sitting when `nextHearingAt` is supplied and links it through
  `nextHearingId`, and updates the dossier's `nextActionText`/`nextActionAt` when
  supplied. All of it lands or none of it does. The response is
  `{ hearing, followUpHearing }`, where `followUpHearing` is `null` when the
  outcome scheduled none.
  - The follow-up inherits the original's `court` and `chamber` — the matter is
    still before the same court — and its purpose is `JUDGMENT` after
    `ADJOURNED_FOR_DELIBERATION` and the original purpose after a تأجيل. The
    room, the bench, the notes, and the result are never copied forward.
  - `CANCELLED` requires `cancelReason` and refuses `nextHearingAt`; the service
    stamps `cancelledAt`/`cancelledBy` in the same write, because a CHECK
    constraint refuses to let the status and those columns disagree.
- **A settled hearing is terminal.** Recording a second outcome is `409 CONFLICT`
  carrying `errors[0].code = "HEARING_ALREADY_SETTLED"`, never a silent
  overwrite. The top-level `code` stays `CONFLICT`, the vocabulary clients
  already map; the field-level code is the stable discriminator.
- The functional permission does **not** grant access to a particular file. Every
  route resolves per-dossier access through `DossierAccessResolver`, and the list
  routes resolve the accessible dossier set **before** the page is fetched, so
  both the rows and `total` are computed over exactly the files the caller may
  open. A count that includes an unreachable file is itself a disclosure.
- Every denial is `404 RESOURCE_NOT_FOUND`: an inaccessible dossier, a hearing in
  another cabinet, and a nonexistent id are indistinguishable. A `403` would
  confirm the record exists.
- Hearing writes are audited (`hearing.created`, `hearing.updated`,
  `hearing.result_recorded`, `hearing.cancelled`) with ids and closed vocabulary
  only — never the result narrative, the cancellation reason, the bench, the
  courtroom, or the notes. A cancellation is recorded at `WARNING` severity, and
  a follow-up sitting gets its own `hearing.created` event carrying
  `previousHearingId`.

### Deadlines (الآجال)

Implemented in `apps/api/src/deadlines/`. Every route is tenant-scoped through
`PrismaService.withTenant`; the cabinet comes from the session and is never read
from a request body or query.

| Method | Path                                    | Permission        |
| ------ | --------------------------------------- | ----------------- |
| GET    | `/api/v1/deadlines`                     | `deadline.view`   |
| GET    | `/api/v1/deadlines/:id`                 | `deadline.view`   |
| POST   | `/api/v1/deadlines`                     | `deadline.manage` |
| PATCH  | `/api/v1/deadlines/:id`                 | `deadline.manage` |
| POST   | `/api/v1/deadlines/:id/complete`        | `deadline.manage` |
| POST   | `/api/v1/deadlines/:id/cancel`          | `deadline.manage` |
| POST   | `/api/v1/deadlines/:id/reschedule`      | `deadline.manage` |
| POST   | `/api/v1/deadlines/:id/verify`          | `deadline.verify` |
| GET    | `/api/v1/dossiers/:dossierId/deadlines` | `deadline.view`   |

There is deliberately no `deadline.complete` permission: completing, cancelling,
and rescheduling are all `deadline.manage`. Verification is the separately held
`deadline.verify`, because the point of verifying a critical date is that a
**second** member looked at it.

**Response shape.** Every route answers `DeadlineSummary`:

```json
{
  "id": "uuid",
  "dossierId": "uuid",
  "title": "أجل الاستئناف",
  "kind": "APPEAL",
  "dueAt": "2026-10-01T00:00:00.000Z",
  "isCritical": true,
  "status": "PENDING",
  "completedAt": null,
  "cancelledAt": null,
  "cancelReason": null,
  "verifiedAt": null,
  "responsibleMembershipId": null,
  "notes": null
}
```

The actor columns (`createdBy`, `updatedBy`, `completedBy`, `cancelledBy`,
`verifiedBy`), `cabinetId`, and `version` are **not** exposed. `status` and
`dueAt` are both present so the client derives urgency with `isOverdue` /
`deadlineUrgency` from `@defaa/contracts` against its own instant and the
cabinet timezone — **overdue is never a stored field**. The two list routes
answer `{ items, total, page, pageSize }`.

Contracts and behaviour:

- Bodies are parsed with `deadlineCreateSchema`, `deadlineUpdateSchema`,
  `deadlineCompleteSchema`, `deadlineCancelSchema`, and
  `deadlineRescheduleSchema`; unknown fields are rejected rather than
  mass-assigned. `deadlineListQuerySchema` caps `pageSize` at 100.
  `POST /deadlines/:id/verify` takes no body.
- Query parameters on both list routes: `from` (inclusive lower bound on
  `dueAt`), `to` (**exclusive** upper bound), `dossierId`, `status`, `kind`,
  `onlyOverdue`, `responsibleMembershipId`, `page`, `pageSize`. Rows are ordered
  by `dueAt` ascending, then by id. On `GET /dossiers/:dossierId/deadlines` the
  path wins over any `dossierId` in the query.
- `onlyOverdue=true` is the dashboard's question (الآجال المتأخرة). It is derived
  in SQL from `status = PENDING` and `dueAt` strictly before the request instant
  — the same rule as `isOverdue` — so a settled deadline is never reported as
  overdue however far behind its date sits, and a reminder job that fails to run
  cannot make a missed period look met. Combining it with a non-`PENDING`
  `status` is refused by the schema rather than answered with a misleading empty
  list.
- `POST /deadlines` takes `dossierId` in the body alongside the create fields,
  for the same reason as hearings. A new deadline is always `PENDING`.
- `responsibleMembershipId` must name an **ACTIVE membership of the caller's own
  cabinet**, checked before the write on both create and update. Anything else is
  `422` with `errors[0].code = "MEMBERSHIP_NOT_ACTIVE"`. This is not a
  disclosure: the caller supplied the id and the answer is scoped to their own
  roster.
- **`PATCH` cannot reach the date or the state.** `dueAt`, `status`,
  `completedAt`, `cancelledAt`, `cancelReason`, `verifiedAt`, `cabinetId`,
  `dossierId`, and `version` are absent from the update schema, and the service
  builds its Prisma payload field by field. An explicit
  `"responsibleMembershipId": null` hands the deadline back to the file's team;
  omitting the field leaves the current owner alone.
- **Rescheduling preserves history** (AGENTS.md §2). `POST
/deadlines/:id/reschedule` requires `{ dueAt, reason }` and writes a
  `deadline.rescheduled` audit event at `WARNING` severity carrying
  `previousDueAt`, the new `dueAt`, and the `reason`. There is no column for a
  previous date, so that event **is** the preservation the product rule demands.
  Rescheduling leaves the deadline `PENDING` — it is not a way to settle one.
- **Cancellation is the only removal.** There is no hard delete and no
  `deletedAt`; the row keeps its reason and its history. The reason is required,
  stored on the row, and repeated in the `deadline.cancelled` audit event
  (`WARNING`), because a legal deadline that vanished with no explanation is the
  silent removal AGENTS.md §10 forbids.
- Completing accepts an optional `note` describing **how** the deadline was met —
  a filing receipt number, the counter that accepted it. There is no column for
  it, so it is preserved in the `deadline.completed` audit event, the only place
  it can survive. The deadline's own `title` and `notes` never reach the trail.
- **Verification writes only its own pair.** `verifiedAt`/`verifiedBy` are
  stamped from the session and the clock. A second verification is `409` with
  `errors[0].code = "DEADLINE_ALREADY_VERIFIED"` rather than an overwrite of who
  actually checked the date. Verification is currently permitted for any member
  holding `deadline.verify`, including the member who recorded the deadline;
  enforcing a different verifier is a product decision that is not yet taken.
- **A settled deadline is terminal.** Completing, cancelling, rescheduling,
  verifying, or editing a `COMPLETED` or `CANCELLED` deadline is `409 CONFLICT`
  carrying `errors[0].code = "DEADLINE_ALREADY_SETTLED"`.
- The functional permission does **not** grant access to a particular file. Every
  route resolves per-dossier access through `DossierAccessResolver`, and the list
  routes resolve the accessible dossier set **before** the page is fetched, so
  both the rows and `total` — including the overdue count a dashboard renders —
  are computed over exactly the files the caller may open.
- Every denial is `404 RESOURCE_NOT_FOUND`: an inaccessible dossier, a deadline
  in another cabinet, and a nonexistent id are indistinguishable.
- Deadline writes are audited (`deadline.created`, `deadline.updated`,
  `deadline.completed`, `deadline.cancelled`, `deadline.rescheduled`,
  `deadline.verified`) with ids, closed vocabulary, and the dates the record's
  history depends on. Creating a **critical** deadline, cancelling one, and
  rescheduling one are recorded at `WARNING` severity.

### Tasks (المهام)

Implemented in `apps/api/src/tasks/`. Tasks are tenant-owned and always belong
to one dossier; functional permission and per-dossier access are checked on
every request.

| Method | Path                                | Permission      |
| ------ | ----------------------------------- | --------------- |
| GET    | `/api/v1/tasks`                     | `task.view`     |
| GET    | `/api/v1/tasks/:id`                 | `task.view`     |
| GET    | `/api/v1/dossiers/:dossierId/tasks` | `task.view`     |
| POST   | `/api/v1/tasks`                     | `task.manage`   |
| PATCH  | `/api/v1/tasks/:id`                 | `task.manage`   |
| POST   | `/api/v1/tasks/:id/complete`        | `task.complete` |
| POST   | `/api/v1/tasks/:id/cancel`          | `task.manage`   |
| POST   | `/api/v1/tasks/:id/reopen`          | `task.manage`   |

Lists return `{ items, total, page, pageSize }`; each item exposes `id`,
`dossierId`, `title`, `description`, `priority`, `dueAt`, `status`, optional
assignee, lifecycle timestamps/reason, and creation/update timestamps. Cabinet,
actor, and version columns are private. Queries support inclusive `from`,
exclusive `to`, dossier, status, priority, assignee, `onlyOverdue`, and bounded
pagination (maximum 100), ordered by due date then id. Rows and `total` are
computed only over dossiers the caller may open.

Create accepts `dossierId`, title, optional description, priority, due date, and
optional assignee. The assignee must be an ACTIVE membership in the same
cabinet. Ordinary update can change descriptive fields, priority, due date, and
assignee only while the task is pending. It cannot reach cabinet, dossier,
status, completion/cancellation stamps, actor columns, or version. Every due-date
change audits the previous and new values.

Completion and cancellation use dedicated transitions; cancellation requires a
reason and is terminal. Reopening is available only for a completed task and
requires a reason. Writes use the row version in the update predicate, so two
simultaneous lifecycle actions cannot both succeed. The loser receives `409`
with `TASK_ALREADY_SETTLED` or `TASK_NOT_COMPLETED`. Task titles and descriptions
are excluded from audit metadata; lifecycle reasons live in the append-only
audit trail. No delete endpoint exists.

An inaccessible dossier/task and a nonexistent one are the same `404`, and an
explicitly denied dossier contributes neither rows nor counts. The migration
also enforces this relationship with forced RLS and composite cabinet foreign
keys (`docs/runbooks/migrations.md`).

### Documents (الوثائق)

Implemented in `apps/api/src/documents/`. A document always belongs to one
dossier; functional permission and per-dossier access are checked on every
request.

| Method | Path                                    | Permission          |
| ------ | --------------------------------------- | ------------------- |
| GET    | `/api/v1/documents`                     | `document.view`     |
| GET    | `/api/v1/documents/:id`                 | `document.view`     |
| GET    | `/api/v1/documents/:id/content`         | `document.download` |
| GET    | `/api/v1/dossiers/:dossierId/documents` | `document.view`     |
| POST   | `/api/v1/dossiers/:dossierId/documents` | `document.upload`   |
| PATCH  | `/api/v1/documents/:id`                 | `document.upload`   |
| POST   | `/api/v1/documents/:id/review`          | `document.review`   |
| POST   | `/api/v1/documents/:id/approve`         | `document.approve`  |
| POST   | `/api/v1/documents/:id/submit`          | `document.submit`   |
| DELETE | `/api/v1/documents/:id`                 | `document.upload`   |

The bytes live in S3-compatible object storage, never in the database. The row
holds a `storage_key` the server assigns from the cabinet and dossier ids plus a
fresh UUID, so an uploader can neither choose where its file lands nor address
another tenant's prefix by crafting a filename. The key is not part of any
response: the browser addresses a document only by id.

Upload is `multipart/form-data` with one `file` part plus optional `name`,
`source`, `isInternal`, and `previousDocumentId` fields. Supplying
`previousDocumentId` creates a new Draft version in the same immutable lineage;
the previous version is never overwritten, including when it is approved or
submitted. The content type is determined from the
bytes' own signature (`content-type.ts`), not from the declared part type or the
filename, because both are attacker-controlled and documents here arrive from
opposing parties. Accepted: PDF, Word (`.doc`/`.docx`), JPEG, PNG, at most
20 MB. Anything else is `422` with a field-level code. Uploads are buffered in
memory rather than to a temp file, so no second copy of client material exists
outside the storage the retention policy covers.

`isInternal` marks cabinet-internal working material. Setting it needs
`document.view_internal`, refused as `403` rather than silently downgraded, and
without that permission such a document contributes neither rows nor `total` to
any listing and its id answers `404` — indistinguishable from absent, like a
restricted dossier.

Downloads answer with `Content-Disposition: attachment` and
`X-Content-Type-Options: nosniff`, so a file supplied by an opposing party can
never be rendered inline in the application's origin. Access is re-evaluated on
the download, not inherited from the listing that surfaced the id.

`DELETE` is a soft removal, like archiving a dossier: the row is hidden and the
stored object is left in place, because a firm may still have to produce the
filing. Removing an already-removed document answers `404`, since it is no
longer visible to the caller.

Uploads are scanned by ClamAV before object storage. An infected file is
rejected and a scanner outage returns `503`; no unscanned bytes are stored.
Production requires `CLAMAV_HOST` and `CLAMAV_PORT`. Object storage is optional
configuration. With `S3_ENDPOINT`, `S3_BUCKET`,
`S3_ACCESS_KEY_ID`, or `S3_SECRET_ACCESS_KEY` absent, the upload and download
routes answer `503 SERVICE_UNAVAILABLE` rather than failing inside the S3
client; listing still works, because the rows are in the database.

### Invoices and payments (الأتعاب والدفعات)

Implemented in `apps/api/src/invoices/`. An invoice always belongs to one
dossier, and a payment to one invoice; functional permission and per-dossier
access are checked on every request.

| Method | Path                                   | Permission       |
| ------ | -------------------------------------- | ---------------- |
| GET    | `/api/v1/invoices`                     | `invoice.view`   |
| GET    | `/api/v1/invoices/:id`                 | `invoice.view`   |
| GET    | `/api/v1/invoices/:id/pdf`             | `invoice.view`   |
| GET    | `/api/v1/dossiers/:dossierId/invoices` | `invoice.view`   |
| POST   | `/api/v1/dossiers/:dossierId/invoices` | `invoice.manage` |
| PATCH  | `/api/v1/invoices/:id`                 | `invoice.manage` |
| POST   | `/api/v1/invoices/:id/issue`           | `invoice.manage` |
| POST   | `/api/v1/invoices/:id/cancel`          | `invoice.manage` |
| GET    | `/api/v1/invoices/:id/payments`        | `invoice.view`   |
| POST   | `/api/v1/invoices/:id/payments`        | `invoice.manage` |

Every route resolves the invoice's dossier through `DossierAccessResolver`. The
global list builds the caller's accessible dossier-id set before it fetches the
page and counts, so an invoice on a file the caller may not open contributes
neither rows nor `total`; a `dossierId` filter naming such a file yields an empty
page. By-id reads, the PDF export, edits, issuing, cancelling, recording a
payment, and listing payments answer `404 RESOURCE_NOT_FOUND` with the same body
for a missing, cross-cabinet, or inaccessible invoice. `GET` and `POST` on
`/dossiers/:dossierId/invoices` answer the same `404` for a missing or
inaccessible dossier, and creating an invoice checks access before the dossier's
archived state, so the `409 DOSSIER_ARCHIVED` answer never reveals a denied
file. An explicit DENY wins over the role preset, an assignment, and the access
mode. No delete endpoint exists.

Invoice exports: `GET /api/v1/invoices/:id/pdf` returns an attachment named with
the generated cabinet invoice number and records an `invoice.download` audit
event; a refused export records nothing. The export includes the cabinet name,
current lawyer name, dossier client name, DEFAA mark, issue date, and VAT
breakdown. Invoice creation generates the number; callers must not provide one.
The `vatEnabled` field applies a fixed 20% VAT to the subtotal. Partial payments
are recorded independently and there is no invoice due-date field.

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

OIDC/session runtime configuration is implemented in `@defaa/config`.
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
`canAccessDossier` in `@defaa/contracts`. The dossier and party services
follow this pattern; any new dossier-scoped endpoint must too.

`assertDossierAction` in `apps/api/src/authorization.ts` remains available for
routes that need the decision mapped straight onto a response. It maps:

- missing authentication to `401 AUTHENTICATION_REQUIRED`;
- inactive membership or missing functional permission to
  `403 AUTHORIZATION_DENIED`;
- dossier access denial to `404 RESOURCE_NOT_FOUND` without exposing whether
  the dossier exists.
