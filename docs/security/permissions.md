# Permission Model

Authorization is enforced on the server in this order:

1. Authenticated user.
2. Active cabinet membership.
3. Functional permission.
4. Dossier access rule.
5. Document confidentiality permission.
6. Field/action permission.

Steps 2–4 are implemented as pure, testable evaluation in
`@defaa/contracts` (`packages/contracts/src/permissions.ts`). Team
membership administration policy is implemented in
`packages/contracts/src/team-policy.ts`. No prototype UI control is a security
boundary; the API must call these same functions server-side on every request.

All six steps are now enforced on the server:

- Step 1 is `AuthContextMiddleware` resolving the signed session cookie against
  the `Session` table (see [Session store and authentication
  middleware](#session-store-and-authentication-middleware-implemented)).
- Step 5 is `document.view_internal`, checked by `DocumentService` and by the
  notification- and enforcement-file services before an internal document is
  listed, opened, or downloaded.
- Step 6 exists as distinct action permissions — `document.review`,
  `document.approve`, `document.submit`, `hearing.record_result`,
  `deadline.verify`, `task.complete` — so recording an outcome is a grant of its
  own, separate from editing the record. There is no field-level masking: a
  caller who may read a record reads all of its fields.

Sessions are configuration-gated. `AUTH_SESSIONS_ENABLED` defaults to **false**,
which is a deliberate default for a local workspace and not a statement about
what is implemented; production Compose sets it to `true`, and with it off every
protected route answers 401. `NATIVE_AUTH_ENABLED` defaults to true: email and
password is the delivered sign-in path, and OIDC is the optional legacy one.
When `AUTH_SESSIONS_ENABLED=true`, startup validation requires `APP_BASE_URL` and
`SESSION_SECRET`, and in production requires the ClamAV endpoint and an `https`
`APP_BASE_URL`. `OIDC_ISSUER_URL` and the client settings are optional — they are
only validated as `https` when they are set — because a native-auth deployment
does not have a provider.

API authorization-denial helpers are implemented in `apps/api/src/authorization.ts`.
They use the shared permission engine and map dossier-access denials to a
non-disclosing `404 RESOURCE_NOT_FOUND` problem-details response. Functional
denials remain `403 AUTHORIZATION_DENIED`, and missing authentication is
`401 AUTHENTICATION_REQUIRED`.

The notification-file workflow adds two functional permissions:
`notification_file.view` and `notification_file.manage`. Every notification
file read is filtered by the caller's accessible dossier set, and every write
re-checks both the permission and dossier access. The API returns a non-
disclosing `404` for an inaccessible file. Status and procedural-step changes
write audit events; the recipient is stored only as an internal party link and
the feature sends no external communication.

## Row-Level Security (implemented, defence in depth)

Application repository scoping is the first tenant boundary; PostgreSQL RLS is
the second. Migration `20260803120000_tenant_rls` forces RLS on `cabinets`,
`memberships`, `permission_grants`, and `dossier_access_rules`. Each policy
confines rows to the cabinet named by the `app.current_cabinet_id` connection
setting (read through `app_current_cabinet_id()`), and `WITH CHECK` blocks
writing a row into another cabinet.

- The runtime must connect as the non-superuser `dossier_app` role and set
  `app.current_cabinet_id` from the authenticated session on each request.
  Wiring the API connection and per-request GUC lands with the tenant-context
  guard slice; **superusers bypass RLS by design** (migrations, seeds, admin).
- When the setting is unset the policy matches no rows (fail-closed).
- The pre-tenant auth path is the one exception, and it is explicit rather than
  implied by a superuser connection: see "The auth bootstrap role" below.

Behaviour is pinned by `packages/database/prisma/rls.integration.test.ts`
(per-cabinet isolation, fail-closed reads, and `WITH CHECK` write rejection),
which runs against the CI Postgres service.

## Evaluation core (implemented)

- `FUNCTIONAL_PERMISSIONS` — the functional permission vocabulary (Plan §8).
- `ROLE_PRESET_PERMISSIONS` — default grants per role preset. Presets are
  **defaults only**; a membership stores its explicit grant set and may diverge.
  `CUSTOM` starts empty (least privilege).
- `hasPermission(subject, permission)` — functional check. Inactive membership
  is never granted.
- `canAccessDossier(subject, ctx)` — dossier discovery/access by access mode
  plus explicit allow/deny.
- `canPerformOnDossier(subject, permission, ctx)` — full pipeline: functional
  permission first, then dossier access.

Each returns a decision with a machine-readable `reason` so callers can audit
the exact deny path and a denial can map to a non-disclosing response.

## Capability vocabulary (product view)

The product describes assistant capabilities in Arabic (`AGENTS.md` §2). This is
how those map onto `FUNCTIONAL_PERMISSIONS` today.

| Arabic capability       | Permission                     | Status                                        |
| ----------------------- | ------------------------------ | --------------------------------------------- |
| مشاهدة الموكلين         | `client.view`                  | implemented                                   |
| إضافة موكل              | `client.create`                | implemented                                   |
| تعديل بيانات الموكل     | `client.update`                | implemented                                   |
| أرشفة الموكل            | `client.archive`               | implemented                                   |
| الاطلاع على الملفات     | `dossier.view`                 | implemented                                   |
| إضافة ملف               | `dossier.create`               | implemented                                   |
| تعديل ملف               | `dossier.update`               | implemented                                   |
| الاطلاع على الأطراف     | `party.view`                   | implemented                                   |
| إدارة الأطراف           | `party.manage`                 | implemented                                   |
| رفع الوثائق             | `document.upload`              | implemented                                   |
| تحميل الوثائق           | `document.download`            | implemented                                   |
| إدارة الجلسات           | `hearing.manage`               | implemented                                   |
| إدارة المهام            | `task.manage`                  | implemented                                   |
| إنشاء الوثائق           | `procedural_document.create`   | implemented for versioned procedural requests |
| تعديل مسودة الوثيقة     | `procedural_document.update`   | implemented                                   |
| اعتماد الوثيقة          | `procedural_document.finalize` | implemented for lawyer presets                |
| تحميل الوثائق الإجرائية | `procedural_document.export`   | implemented                                   |
| إدارة المواعيد          | `appointment.manage`           | **not in the vocabulary yet**                 |
| الاطلاع على ملف التبليغ | `notification_file.view`       | implemented                                   |
| تعديل ملف التبليغ       | `notification_file.manage`     | implemented                                   |
| الاطلاع على ملف التنفيذ | `enforcement.view`             | implemented                                   |
| تعديل ملف التنفيذ       | `enforcement.manage`           | implemented                                   |
| إدارة المصاريف          | `finance.manage`               | implemented, not yet split from fees          |
| الاطلاع على الأتعاب     | `finance.view`                 | implemented, not yet split from expenses      |

The remaining missing names are planned additions and land with the appointment
and template slices. Adding a permission is additive —
existing grants stay valid — but each new name must also be seeded into
`ROLE_PRESET_PERMISSIONS`, and `CUSTOM` must keep starting empty.

Separating المصاريف from الأتعاب means splitting `finance.view`/`finance.manage`
into expense and fee permissions. That is a narrowing change: a membership
holding the current broad grant must be migrated deliberately rather than
silently widened or dropped.

`party.view` was split out of `party.manage` in migration `20260809000000_party`
so read-only roles can see who is in a file without holding a write grant. The
split is widening, not narrowing, so it was safe to backfill: the migration
grants `party.view` to every membership already holding `party.manage`, and no
grant was removed. This is the pattern for any future read/write split — the
`finance` split above is the opposite case and cannot be backfilled this way.

## Client access (implemented)

الموكل reuses the permissions the vocabulary already carried — `client.view`,
`client.create`, `client.update`, `client.archive`. **No permission was added and
no preset was widened** when the model landed (ADR 0013), so there is no
migration touching `permission_grants` in that slice.

| Operation                                   | Permission       | Additional gate              |
| ------------------------------------------- | ---------------- | ---------------------------- |
| `GET /clients`, `GET /clients/:id`          | `client.view`    | tenant (RLS)                 |
| `POST /clients`                             | `client.create`  | the party must be in-cabinet |
| `PATCH /clients/:id`                        | `client.update`  | tenant (RLS)                 |
| `DELETE /clients/:id`                       | `client.archive` | tenant (RLS)                 |
| `GET /clients/:id/dossiers`                 | `client.view`    | per-dossier filtering        |
| `POST`/`DELETE /clients/:id/dossiers[/:id]` | `client.update`  | access to **that** dossier   |
| `GET /dossiers/:id/clients`                 | `client.view`    | access to **that** dossier   |

The party register requires `party.view`. Its client relationship field is
selected and returned only with `client.view`; without that permission the field
is absent, not `null`. The `isClient=true|false` list filter also requires
`client.view`, and the API rejects it with `403` when the grant is missing.
`POST /parties` and `POST /clients` remain separate writes under `party.manage`
and `client.create` respectively.

`GET /reports/overview` requires `report.view`. The dossier section is returned
only with `dossier.view`, and its counts use the per-dossier access resolver, so
restricted or explicitly denied files cannot enter a group or total. The client
section is returned only with `client.view`. Both sections exclude archived
records; the endpoint runs inside the caller's cabinet transaction.

Three things this surface deliberately does:

1. **Linking a client to a dossier is `client.update`, not a new permission and
   not `dossier.update`.** Recording who the firm acts for is a
   client-relationship fact; the dossier gate it needs is access to the file,
   which is resolved separately. This mirrors `party.manage` governing case links
   while `DossierAccessResolver` answers for the file.
2. **Holding the permission is never sufficient.** Every dossier-touching
   operation resolves the dossier first, and a file the caller cannot open is a
   `404`, never a `403` — a `403` would confirm it exists. The permission check
   is repeated in the service so it survives a controller refactor.
3. **Being linked to a client grants no dossier access.** Nothing in the client
   model feeds `DossierAccessContext`. An assistant who may read a client still
   sees only the files their access mode, assignments, and explicit rules allow,
   and a client's dossier list is filtered — including any count derivable from
   it.

`LEGAL_ASSISTANT` and `SECRETARY` hold client permissions by preset. That is the
existing product policy (`AGENTS.md` §2 lists إضافة موكل and تعديل بيانات الموكل
among assistant capabilities), and it was followed rather than overridden.
`SECRETARY` holds `client.view` and `client.create` but neither `client.update`
nor `client.archive`, so a secretary can register a walk-in client and cannot
change or end an engagement — or link one to a matter.

## Hearings and deadlines (implemented)

الجلسة and الأجل exist as contracts, Prisma models, migration
`20260822000000_hearing_and_deadline`, and the HTTP surface below, implemented in
`apps/api/src/hearings/` and `apps/api/src/deadlines/`. The Arabic screens follow
in the next slice.

**No permission was added and no preset was widened.** `hearing.view`,
`hearing.manage`, `hearing.record_result`, `deadline.view`, `deadline.manage`,
and `deadline.verify` have been in `FUNCTIONAL_PERMISSIONS` and in the role
presets since the authorization core landed, so the migration touches no
`permission_grants` row.

| Operation                              | Permission              | Additional gate                   |
| -------------------------------------- | ----------------------- | --------------------------------- |
| `GET /hearings`, `GET /hearings/:id`   | `hearing.view`          | tenant (RLS) + per-dossier access |
| `GET /dossiers/:id/hearings`           | `hearing.view`          | access to **that** dossier        |
| `POST /hearings`                       | `hearing.manage`        | access to the body's dossier      |
| `PATCH /hearings/:id`                  | `hearing.manage`        | access to the hearing's dossier   |
| `POST /hearings/:id/result`            | `hearing.record_result` | access to the hearing's dossier   |
| `GET /deadlines`, `GET /deadlines/:id` | `deadline.view`         | tenant (RLS) + per-dossier access |
| `GET /dossiers/:id/deadlines`          | `deadline.view`         | access to **that** dossier        |
| `POST /deadlines`                      | `deadline.manage`       | access to the body's dossier      |
| `PATCH /deadlines/:id`                 | `deadline.manage`       | access to the deadline's dossier  |
| `POST /deadlines/:id/complete`         | `deadline.manage`       | access to the deadline's dossier  |
| `POST /deadlines/:id/cancel`           | `deadline.manage`       | access to the deadline's dossier  |
| `POST /deadlines/:id/reschedule`       | `deadline.manage`       | access to the deadline's dossier  |
| `POST /deadlines/:id/verify`           | `deadline.verify`       | access to the deadline's dossier  |

Four properties this surface has, each pinned by
`apps/api/src/hearings/hearing.service.integration.test.ts` and
`apps/api/src/deadlines/deadline.service.integration.test.ts`:

1. **Recording a hearing result is its own permission.** `hearing.record_result`
   is separate from `hearing.manage` because the two are different acts: putting
   a date in the calendar is scheduling, and stating what a court decided is a
   claim about the file's legal history. `SECRETARY` and `TRAINEE` hold
   `hearing.view` only; `LEGAL_ASSISTANT` holds `hearing.manage` but **not**
   `hearing.record_result`, so an assistant can keep the diary without writing
   what the court did.
2. **Verification is independent by construction.** `deadline.verify` is held by
   the OWNER, ADMINISTRATOR, LAWYER, and ASSOCIATE*LAWYER presets and not by
   `LEGAL_ASSISTANT`, and it writes `verified_at`/`verified_by` — plus the
   ordinary `version`/`updated_by` audit columns — and nothing else.
   `deadlineUpdateSchema` cannot reach the verification pair, so a member cannot
   verify a critical date by editing the record — the point of verification is
   that a second person looked. Re-verifying is refused rather than allowed to
   overwrite who checked; requiring a \_different* member than the one who
   recorded the deadline is not yet enforced, because a sole practitioner has no
   second member to call on.
3. **The settled columns are unreachable by mass assignment.** Every schema in
   `packages/contracts/src/{hearings,deadlines}.ts` is `.strict()` and omits
   `cabinetId`, `dossierId`, `version`, the audit columns, and every status /
   result / completion / cancellation / verification field. `dueAt` is
   additionally omitted from the deadline update schema: moving a legal deadline
   is `POST /deadlines/:id/reschedule`, which requires a reason so the previous
   value survives in the audit history (`AGENTS.md` §2).
4. **Holding the permission is never sufficient.** Every route resolves the
   dossier first through `DossierAccessResolver`; a file the caller cannot open
   is a `404`, never a `403`, and a hearing or deadline on such a file must not
   surface in a list, a count, a calendar cell, or a dashboard metric.

Both tables are tenant-owned with forced RLS and a `dossier_app` grant, and both
carry a composite `(dossier_id, cabinet_id)` foreign key so cross-cabinet
attachment is impossible even for a superuser — RLS alone would not bind
migrations, seeds, or admin tooling.

## Tasks (implemented)

Tasks reuse the existing `task.view`, `task.manage`, and `task.complete`
capabilities; no role preset was widened. `task.view` permits reads only,
`task.manage` permits creation, correction, cancellation, and reasoned reopening,
and `task.complete` permits the common completion action without granting edit or
cancellation authority.

Every route additionally resolves the underlying dossier through
`DossierAccessResolver`. The global list builds the accessible dossier-id set
before fetching rows and counting, so an explicit DENY removes the task from
both. By-id, update, and lifecycle routes return the same `404` for missing,
cross-cabinet, and inaccessible records. The web hides the task tab and does not
issue its query without `task.view`; this is an affordance only, while the API is
the authority.

The database independently forces tenant RLS on `tasks` and uses composite
`(id, cabinet_id)` foreign keys for dossier and optional assignee. Assignees are
also checked as ACTIVE in the service before writes. Strict request schemas and
field-by-field Prisma payloads prevent mass assignment of cabinet, dossier,
status, audit actors, lifecycle stamps, or version. Version-conditional writes
prevent two concurrent transitions from both succeeding. Creation, edits,
completion, cancellation, and reopening are audited; task title/description are
not copied into audit metadata.

## Invoices and payments (implemented)

الأتعاب reuse `invoice.view` (reads, the invoice PDF export, and payment
history) and `invoice.manage` (creation, correction, issuing, cancelling, and
recording a payment). No permission was added and no preset was widened.

Holding a finance permission is never sufficient. Every invoice and payment
route additionally resolves the invoice's dossier through
`DossierAccessResolver`:

- the global invoice list resolves the accessible dossier-id set before it
  fetches or counts, so an explicitly denied or otherwise inaccessible file
  contributes neither rows nor `total`;
- every by-id operation — read, PDF export, edit, issue, cancel, record a
  payment, list payments — answers the same `404` body for a missing,
  cross-cabinet, or inaccessible invoice, and changes and audits nothing;
- `GET`/`POST /dossiers/:dossierId/invoices` answer the same `404` for a missing
  or inaccessible file, and access is checked before the archived-file conflict
  so a `409` cannot confirm a denied file exists.

An explicit DENY wins over the role preset (including `FINANCE_EMPLOYEE`), an
assignment, an explicit allow elsewhere, and the `ALL_EXCEPT_DENIED` mode. The
regression suite is `apps/api/src/invoices/finance-dossier-access.integration.test.ts`.

## Party visibility (implemented)

A party (الطرف) is deliberately reachable across matters, which makes it a
disclosure surface: knowing a party appears in three files leaks two files the
caller may not open. Party access therefore has three independent gates:

1. **Cabinet** — `parties` and `case_parties` are tenant-owned and under RLS. A
   party in another cabinet is invisible, not merely denied.
2. **Functional permission** — `party.view` to read, `party.manage` to write,
   enforced by `PermissionsGuard` like every other route.
3. **Per-dossier access** — the functional permission never grants access to a
   particular file. `DossierAccessResolver` (`apps/api/src/parties/`) builds the
   `DossierAccessContext` from the caller's access mode and their effective
   `DossierAccessRule` rows in one query, and every read exposing dossier links
   filters through it. `GET /parties/:id` returns only the case links whose
   dossier the caller may reach, so an assistant allowed onto الملف A but denied
   الملف B sees only A when reading a party involved in both — and cannot infer B
   from a count.

Until the `Dossier` model lands, `isRestricted` and `isAssigned` have no data
source and are reported as `false`. That fails **closed**: an `ASSIGNED_ONLY`
membership is denied every dossier unless an explicit `ALLOW` rule names it.

Every denial on the party surface is `404 RESOURCE_NOT_FOUND` — an inaccessible
dossier, a cross-cabinet party, and a nonexistent id are indistinguishable.

## Per-dossier scoping (product view)

An assistant may be permitted into some dossiers and explicitly refused others —
allowed الملف A and الملف B while denied الملف C and الملف D. That is the
`ALL_EXCEPT_DENIED` access mode plus explicit `DENY` rules, or `SELECTED_ONLY`
plus explicit `ALLOW` rules, evaluated by `canAccessDossier`.

This is enforced in the API, never by hiding UI. A denied dossier must not leak
its existence through error codes, list counts, search results, or dashboard
metrics: dossier-access denials map to `404 RESOURCE_NOT_FOUND`, and any
aggregate shown on a screen is computed over the records the viewer may see.

## Invariants

- **Explicit deny always wins** — over role, assignment, explicit allow, access
  mode, and owner emergency access.
- **Restricted dossiers require an explicit allow** — assignment or a broad
  access mode is not enough. Cabinet owner emergency access may open one without
  an allow, but the caller MUST audit and visibly justify it — implemented as
  `POST /api/v1/dossiers/:id/emergency-access` (ADR 0012).
- Access modes: `ALL_NON_RESTRICTED`, `ASSIGNED_ONLY`, `SELECTED_ONLY`,
  `ALL_EXCEPT_DENIED`, `NONE`.

Behaviour is pinned by `packages/contracts/src/permissions.test.ts` (deny
precedence, restricted access, every access mode, and the full pipeline).

## Team membership administration (implemented)

`membershipAdminUpdateSchema` is the only accepted input shape for
security-sensitive membership administration. It is strict and permits only:

- `rolePreset`;
- `permissions`;
- `accessMode`;
- `status` (`ACTIVE`, `SUSPENDED`, or `DEACTIVATED`);
- `language` (`fr` or `ar` — `fr` is legacy; the product is Arabic-only per
  ADR 0007, and narrowing this enum is scheduled follow-up work).

Client-supplied `userId`, `cabinetId`, `accessVersion`, audit fields, and other
unknown fields are rejected to prevent mass assignment.

`canAdministerMembershipUpdate(actor, target, update)` enforces these rules:

- inactive actors cannot administer memberships;
- deactivated target memberships cannot be modified through the normal update
  path;
- an actor cannot modify their own security-sensitive membership fields;
- role or permission changes require `team.manage_roles`;
- access mode, status, or language changes require `team.manage_access`;
- assigning the `OWNER` preset requires `cabinet.manage`;
- granting permissions the actor does not already hold requires
  `cabinet.manage`.

The policy returns machine-readable deny reasons for audit and non-disclosing
HTTP mapping. Behaviour is pinned by
`packages/contracts/src/team-policy.test.ts`, including self-escalation and
mass-assignment cases.

## Per-dossier access rules (implemented)

`dossierAccessRuleInputSchema` is the only accepted input shape for writing an
explicit per-membership ALLOW/DENY on a single dossier. It is strict and
requires `dossierId`, `membershipId`, `effect` (`ALLOW`/`DENY`), a non-empty
audit `reason`, and an optional `validFrom`/`validUntil` window
(`validUntil` must be after `validFrom`). Unknown fields are rejected.

`canManageDossierAccessRule(actor, rule)` enforces:

- inactive actors cannot write access rules;
- writing rules requires `dossier.manage_access` **or** `team.manage_access`
  (`DOSSIER_ACCESS_MANAGE_PERMISSIONS`). The dossier-scoped permission is held by
  the OWNER, ADMINISTRATOR, and LAWYER presets so the lawyer running a matter can
  open their own confidential file to a colleague without cabinet-wide team
  administration; `team.manage_access` (OWNER/ADMINISTRATOR only) is kept because
  it has governed this surface since the helper was written and grants those two
  presets nothing new. An assistant receives the capability only by explicit
  membership grant. See ADR 0011 and migration
  `20260813000300_dossier_manage_access_permission`;
- an actor cannot set a rule on their own membership (no self-granting into a
  restricted dossier and no lifting a deny placed on themselves).

Holding the permission is necessary, never sufficient: the API resolves access to
the dossier **first**, so a member can never write a rule for a file they cannot
open themselves, and an unreachable dossier stays a non-disclosing `404`.

`isAccessRuleEffectiveAt(rule, at)` decides whether a stored rule is in effect
at a given instant (`validFrom` inclusive, `validUntil` exclusive). An expired
ALLOW must not feed `isExplicitlyAllowed`, and an expired DENY must not keep
blocking, when the stored rules are projected onto `canAccessDossier`.

Behaviour is pinned by `packages/contracts/src/dossier-access.test.ts`.

### Restriction self-access (ADR 0011)

Because a restricted dossier requires an explicit ALLOW under **every** access
mode, marking a file confidential would otherwise lock out the person doing it.
`DossierService` therefore guarantees, in the same transaction as the write:

- an effective ALLOW already held by the caller → nothing is written;
- no rule → an open-ended ALLOW is created for the caller and audited as
  `dossier.access_rule.self_preserved`;
- an explicit DENY, or an ALLOW that is not in effect → the update is **rejected**
  (`409 CONFLICT`). Neither is overwritten: doing so would silently reverse an
  access decision someone else made.

This is the only self-targeting ALLOW the system writes, and it deliberately does
not pass through `canManageDossierAccessRule` — it preserves access the caller
already had (they had to reach the file to restrict it) rather than granting new
access. Creating a dossier already restricted carries the same guarantee.

### Per-dossier access rules (API, implemented)

`DossierAccessRuleController` / `DossierAccessRuleService`
(`apps/api/src/dossiers/`) expose `GET`/`POST`/`PATCH`/`DELETE` on
`/api/v1/dossiers/:id/access-rules`. Reading needs `dossier.view`; writing needs
`dossier.manage_access`. Each operation checks the dossier, then the policy
above, then the target membership — the order matters, and each denial maps to a
non-disclosing response. One rule per `(dossier, membership)`: a duplicate is a
`409`, never an overwrite, and revocation is a hard delete so a stale ALLOW can
never keep granting access.

The rule's `reason` is stored for review and never enters the audit trail;
metadata is ids, the effect, and whether a window was set.

### Per-dossier access rules (Arabic workspace)

The dossier workspace renders **الوصول إلى الملف** only for a viewer with
`dossier.manage_access`. The panel reads the existing rules, then creates,
changes, or revokes one by calling the API above; it deliberately does not
calculate effective access locally. A new rule requires a selected cabinet
member, `ALLOW` or `DENY`, and a non-empty reason. Revocation asks for explicit
confirmation because it restores the member's broader access-mode behaviour.
The panel lists only dossier records the caller already reached, and all changes
remain server-authorized and audited.

Behaviour is pinned by
`apps/api/src/dossiers/access-rule.service.integration.test.ts` (authorization,
tenancy, duplicates, windows, DENY precedence, the restriction guarantee, and the
audit trail) against a real Postgres.

### Emergency access recovery (ADR 0012)

Rules are revocable, so a cabinet can revoke the last effective ALLOW on a
restricted dossier and strand it: nobody can open it, and nobody can write a rule
for it either, because the write path resolves dossier access first.

`POST /api/v1/dossiers/:id/emergency-access` recovers it, gated on
`cabinet.manage` (exactly the OWNER and ADMINISTRATOR presets — break-glass is
not a capability to delegate, so it gets no permission of its own). The service
re-checks the permission, then supplies the evaluator's `ownerEmergencyAccess`
input and takes `canAccessDossier`'s answer. There is no second authorization
path: explicit DENY, `ACCESS_MODE_NONE`, and an inactive membership all still
refuse, because each is evaluated before the emergency branch.

On success it persists an open-ended ALLOW for the caller's own membership on
that one dossier — nothing cabinet-wide, no functional permission, no second file
— carrying the required justification as the rule's `reason`. An existing rule
that is not an effective ALLOW is refused rather than rewritten, matching the
ADR 0011 restriction rule. Repeating the call writes no second rule.

Recoveries are audited as `dossier.emergency_access_recovered` at **CRITICAL**
severity and refusals as `dossier.emergency_access_refused` at `WARNING`, with
ids and closed vocabulary only; the justification stays on the rule.

## Request enforcement (API)

The pure decisions above are enforced on every HTTP request by the NestJS API:

- `RequestContextMiddleware` stamps each request with a correlation `requestId`,
  reusing an inbound `x-request-id` when present. Problem-details error bodies
  and logs carry this id.
- `@RequirePermission('<permission>')` marks a route or controller as requiring
  a functional permission. Undecorated routes (health, version, and future OIDC
  callbacks) are public.
- The global `PermissionsGuard` reads that metadata and calls
  `assertFunctionalPermission`, which maps deny reasons to non-disclosing
  responses: `401 AUTHENTICATION_REQUIRED` when no subject is resolved, and
  `403 AUTHORIZATION_DENIED` for an inactive membership or a missing permission.

The authenticated subject (`request.authzSubject`) is populated by
`AuthContextMiddleware` from the session cookie, and database-connection tenant
scoping — connecting as the non-superuser `dossier_app` role and setting
`app.current_cabinet_id` per request so RLS is enforced at runtime — is
`PrismaService.withTenant`. Both are described below. With
`AUTH_SESSIONS_ENABLED=false` no subject is resolved and protected routes answer
401, which is the correct answer, not a gap.

Behaviour is pinned by `apps/api/src/permissions.guard.test.ts` and
`apps/api/src/request-context.test.ts`.

## Runtime RLS enforcement (database connection)

The tenant Row-Level Security policies (migration `20260803120000_tenant_rls`)
only bite when the connection is a non-superuser role with
`app.current_cabinet_id` set. `PrismaService.withTenant(cabinetId, work)`
enforces this at runtime: it opens a transaction, issues `SET LOCAL ROLE
dossier_app`, sets the GUC with `cabinetId` as a bound parameter, and runs
`work` on that transaction client. `SET LOCAL` scopes both to the transaction so
pooled connections never carry tenant context between requests.

Dropping to `dossier_app` inside the transaction means RLS is enforced even when
the process connects as a superuser (local and CI), which is exactly what the
integration test relies on. In production the app connects as `dossier_app`
directly and the role change is a harmless no-op.

`cabinetId` is validated as a UUID before any SQL runs. Behaviour is pinned by
`apps/api/src/prisma.service.integration.test.ts` (read isolation, cross-cabinet
write rejection, non-UUID rejection), which runs against the CI Postgres service
and skips when no `DATABASE_URL` is configured.

### The auth bootstrap role

Four things necessarily happen before a cabinet is known: resolving a session
from the id in its cookie, finding which cabinet an email signs in to,
consuming an invitation, and creating the cabinet a sign-up will be scoped to.
None of them can run under `withTenant`, and all of them touch tenant-owned
tables.

Those queries used to run on the base connection and worked only because the
connection happened to be a superuser — `FORCE ROW LEVEL SECURITY` subjects the
table owner to the tenant policies too, so on a managed database, where the
application connects as the database owner, every one of them failed with
Postgres `42501`.

Migration `20260916120000_auth_bootstrap_role` makes the privilege explicit
instead of implied. The `dossier_auth` role holds permissive policies on exactly
six tables — `users`, `cabinets`, `memberships`, `permission_grants`,
`sessions`, `invitations` — and `PrismaService.withAuthBootstrap(work)` enters
it with `SET LOCAL ROLE dossier_auth` for the duration of one transaction. The
runtime roles hold their membership in it `WITH INHERIT FALSE`, so a connection
carries the privilege only inside a transaction that asked for it; every other
query stays under `tenant_isolation`. Anything that has a cabinet to be scoped
to uses `withTenant`, never this.

Deciding which cabinet a request is scoped to — reading it from the caller's
resolved membership — is `AuthContextMiddleware`'s job; `withTenant` is the
mechanism it calls.

## OIDC authentication (protocol core)

Authentication is OpenID Connect authorization-code with PKCE (Plan §4). The
provider-independent, dependency-free protocol core lives in
`apps/api/src/auth/oidc.ts`:

- `createAuthorizationRequest` builds the authorize URL with an S256 PKCE
  challenge and fresh `state`/`nonce`. The caller persists `state`, `nonce`, and
  `codeVerifier` server-side, tied to the browser, until the callback.
- `validateCallbackParams` rejects a provider error, a missing/mismatched
  `state` (CSRF), or a missing code before the code is trusted.
- `validateIdTokenClaims` checks issuer, audience (and `azp` when multiple
  audiences), expiry with a configurable clock skew, `nonce` (replay), and
  subject presence.

Signature verification against the provider JWKS MUST run before these claims
are trusted; it, along with OIDC discovery, the token exchange, and session
persistence, is delivered in following slices. The authorization endpoint is
supplied from discovery rather than hard-coded, keeping the integration
provider-independent (Keycloak in local development).

Behaviour is pinned by `apps/api/src/auth/oidc.test.ts`.

## Session cookie (signed)

The session cookie carries only an opaque session id and its expiry, signed with
`SESSION_SECRET` (HMAC-SHA256). `createSessionToken` /
`readSessionToken` (`apps/api/src/auth/session-cookie.ts`) let the middleware
reject a tampered, wrong-secret, malformed, or expired cookie in constant time
before any database lookup. The cookie is never trusted for identity beyond the
session id it names.

The authoritative session record — user, membership, revocation, device/login
metadata — lives in the database. The session store (a `Session` table) and the
middleware that reads the cookie, loads the session and membership, and sets
`request.authzSubject` plus the request's cabinet id (which
`PrismaService.withTenant` consumes) are delivered in following slices, along
with the OIDC login/callback/logout endpoints that create and revoke sessions.

Behaviour is pinned by `apps/api/src/auth/session-cookie.test.ts`.

## Session store and authentication middleware (implemented)

The signed cookie is resolved to a request identity by `AuthContextMiddleware`
(`apps/api/src/auth/`), which runs after the request-context middleware and
before the permission guard:

1. `readCookie` extracts the session cookie; `readSessionToken` verifies its
   signature and expiry. A missing, tampered, or expired cookie leaves the
   request unauthenticated (no error).
2. `SessionService.findValid` loads the session **only** when it exists, is not
   revoked, and is unexpired, together with its membership status, access mode,
   and permission grants.
3. `buildAuthzSubject` maps those into an `AuthzSubject`, dropping grant names
   outside the current `FUNCTIONAL_PERMISSIONS` vocabulary so a stale row can
   never widen access.
4. The middleware sets `request.authzSubject` (consumed by `PermissionsGuard`)
   and `request.cabinetId` (consumed by `PrismaService.withTenant`).

The authoritative session record is the `Session` table (migration
`20260804000000_session`): id, cabinet, user, membership, `expiresAt`,
`revokedAt`, `createdAt`. It is tenant-owned and carries the same RLS policy as
the other tenant tables. Session resolution runs before the tenant context is
known, so it reads by primary key on the base (unscoped) connection; RLS still
confines any in-cabinet session query. The middleware is a no-op when sessions
are disabled (`AUTH_SESSIONS_ENABLED=false`), so protected routes answer 401
until OIDC login is wired.

Behaviour is pinned by `apps/api/src/auth/subject.test.ts`,
`apps/api/src/auth/auth-context.middleware.test.ts`, and the DATABASE_URL-gated
`apps/api/src/auth/session.service.integration.test.ts`.

## OIDC client (discovery, exchange, verification)

`OidcClient` (`apps/api/src/auth/oidc-client.ts`) adds the network and signature
steps to the protocol core:

- `discover()` reads `/.well-known/openid-configuration` (cached) for the
  authorization, token, and JWKS endpoints.
- `createLoginRequest(redirectUri)` builds the PKCE authorization request from
  the discovered authorization endpoint.
- `exchangeCode({ code, codeVerifier, redirectUri })` posts the authorization
  code to the token endpoint and returns the id_token.
- `verifyIdToken(idToken, nonce)` verifies the RS256 signature against the
  provider JWKS (`jose`), then re-checks issuer, audience, expiry, and the
  request `nonce` via `validateIdTokenClaims`. Signature or claim failure yields
  a typed result, never a partial trust.

Fetch and key resolution are injectable, so discovery, exchange, and the valid /
wrong-nonce / wrong-key verification paths are pinned offline by
`apps/api/src/auth/oidc-client.test.ts` (which mints RS256 keys with `jose`).
The endpoints that call this client — login redirect, callback, logout — arrive
in the following slice.

## OIDC login endpoints (implemented)

`AuthController` exposes the authorization-code flow; `AuthService` holds the
logic (framework-free, fully unit-tested):

- `GET /api/v1/auth/login` — `beginLogin` builds the provider authorization URL
  and stores `state`, `nonce`, and the PKCE `codeVerifier` in a short-lived
  HMAC-signed **auth-request cookie**, then redirects to the provider.
- `GET /api/v1/auth/callback` — `completeLogin` reads the auth-request cookie,
  validates the returned `state` (CSRF) against it, exchanges the code, verifies
  the id_token (signature + claims + `nonce`), upserts the `User` by OIDC
  subject, resolves the first active membership, opens a `Session`, and sets the
  signed session cookie. Any failure clears the auth-request cookie and redirects
  with an `auth_error` code — never a partial session.
- `GET /api/v1/auth/session` — returns the caller's own session context. See
  below.
- `POST /api/v1/auth/logout` — revokes the cookie's session and clears it.

Session and auth-request cookies are `HttpOnly`, `Secure`/`SameSite` per config,
and `Path=/`. When sessions are disabled the endpoints answer 404. Users holding
memberships in more than one cabinet currently get their first active membership;
explicit cabinet selection is a later slice.

Behaviour is pinned by `apps/api/src/auth/auth.service.test.ts`.

## Session context endpoint (implemented)

`GET /api/v1/auth/session` is the only endpoint a client may call before it knows
anything about itself, and it is the sole source the web app may use for "am I
signed in" and "what may I do". `SessionIdentityService`
(`apps/api/src/auth/session-identity.service.ts`) projects the request context;
the controller is thin glue.

Security properties:

- **No second session-resolution path.** The handler resolves nothing. It reads
  `authzSubject`, `cabinetId`, `userId`, and `membershipId` as
  `AuthContextMiddleware` set them, so the cookie is verified exactly once, in
  one place, by one implementation.
- **Permissions come from the guard's own subject.** `permissions`, `status`, and
  `accessMode` are read from `request.authzSubject` — the object
  `PermissionsGuard` evaluates — not from a second query and not from the role
  preset's defaults. A UI affordance and the server's answer cannot drift apart.
  Stale grant names are already dropped by `buildAuthzSubject`.
- **Not authorization.** A permission in this response tells the client what to
  render. The API re-checks every one of them server-side on each request
  (AGENTS.md §6). Hiding a control is never enforcement.
- **Public route, authenticated answer.** No `@RequirePermission`, because
  requiring a permission to discover one's permissions is circular. No new
  permission was added. Unauthenticated requests get `401`.
- **No request-supplied identity.** Cabinet, user, and membership ids come from
  the session only; none is accepted from a body, query, or header.
- **Tenant isolation intact.** The membership and its cabinet are read inside
  `PrismaService.withTenant`, so RLS confines them to the session's cabinet, and
  the membership read is additionally bound to the session's user. A session
  naming another cabinet's membership resolves to nothing and yields the ordinary
  `401` rather than that cabinet's row. `users` carries no cabinet column, no RLS
  policy, and no grant to `dossier_app` — it is global identity by design — so it
  is read by primary key on the base connection, the pattern session resolution
  already uses for `sessions`. No grant, policy, or model was changed.
- **Active context only.** A user with memberships in several cabinets receives
  the one their session is scoped to, and learns nothing about the others.
- **Non-disclosing 401.** Missing cookie, tampered cookie, wrong signature,
  expired session, revoked session, and a vanished membership or cabinet all
  return an identical body; only `requestId` differs.
- **Minimal projection.** Session id, cookie, expiry, tokens, OIDC claims, the
  OIDC subject, email, other memberships, other memberships' grants, and internal
  columns (`accessVersion`, `version`, `createdBy`, `deletedAt`, cabinet
  `timezone`/`locale`/`status`) are all absent. `sessionIdentitySchema` in
  `@defaa/contracts` is `.strict()`, so the shape cannot grow silently.

Non-ACTIVE memberships (`INVITED`, `SUSPENDED`, `DEACTIVATED`) return `200` with
that status rather than `401`, preserving the middleware's existing policy: it
resolves such a session and `PermissionsGuard` refuses with `403` on every
protected route. The client needs to tell "not signed in" from "signed in but
suspended" to say so in Arabic; a `401` would loop the member through a login
that keeps succeeding.

Known gap, unchanged by this slice: neither `SessionService.findValid` nor
`AuthContextMiddleware` filters on `Membership.deletedAt`, so a soft-deleted
membership still resolves and is reported here with its stored status. This
endpoint deliberately does not diverge from that policy — one policy, one place.
Tightening it belongs with the middleware, not with a projection of it.

Behaviour is pinned by `apps/api/src/auth/auth.controller.test.ts`,
`apps/api/src/auth/session-identity.service.test.ts`, and the DATABASE_URL-gated
`apps/api/src/auth/session-identity.service.integration.test.ts`, which drives the
real middleware and the real session store against PostgreSQL.

## Team membership administration (API, implemented)

`TeamController` exposes membership management; `TeamService` enforces the rules:

- `GET /api/v1/team/memberships` (`team.view`) — lists the cabinet's memberships
  (tenant-scoped via `withTenant`).
- `PATCH /api/v1/team/memberships/:id` (`team.view` guard, then full policy) —
  updates role preset, permissions, access mode, status, or language. The body
  is parsed with `membershipAdminUpdateSchema` (rejects mass assignment), then
  `canAdministerMembershipUpdate` runs server-side. The change and any
  permission-grant replacement happen in one `withTenant` transaction that also
  bumps `accessVersion`; because the auth middleware re-resolves the subject on
  every request, the change takes effect on the next request. An audit event is
  appended on success.

Denials — self-modification, missing `team.manage_roles`/`team.manage_access`,
`OWNER` preset without `cabinet.manage`, granting an unheld permission, or a
deactivated target — return a non-disclosing `403`. An unknown membership returns
`404`.

Behaviour is pinned by `apps/api/src/team/team.service.integration.test.ts`
(apply path plus every deny path) against the CI Postgres service.

## Team invitations (implemented)

Invitees have no OIDC identity until they first sign in, so a pending
`Invitation` (tenant-owned, RLS; migration `20260804010000_invitation`) holds the
state rather than a placeholder user.

- `POST /api/v1/team/invitations` (`team.invite`) — parses
  `invitationCreateSchema`, runs `canInviteMembership` server-side (active +
  `team.invite`; `OWNER` preset needs `cabinet.manage`; an actor without
  `cabinet.manage` cannot seed a permission it does not hold), then creates a
  `PENDING` invitation (tenant-scoped) seeding the accepted membership's grants.
  A duplicate email in the cabinet returns `409`; a policy denial returns `403`.
- On the invitee's first sign-in, `AuthService.completeLogin` finds no active
  membership and consumes a `PENDING` invitation matching the **verified** email,
  creating (or activating) their membership with the seeded grants and marking
  the invitation `ACCEPTED`. Matching by verified email prevents a different
  signed-in user claiming someone else's invitation.

Both creation and acceptance are audited. The acceptance path runs on the base
connection (it spans the global users table and matches by email before the
tenant context exists); creation is tenant-scoped via `withTenant`.

Behaviour is pinned by `apps/api/src/team/invitation.service.integration.test.ts`
(create, duplicate, deny, accept-on-login) against the CI Postgres service.
