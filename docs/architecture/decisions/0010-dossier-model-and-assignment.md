# 10. Dossier model, assignment, and archive semantics

Date: 2026-08-13

## Status

Accepted.

## Context

`Dossier` did not exist. Two tables — `case_parties` and `dossier_access_rules` —
already carried a `dossier_id` column with no foreign key, pointing at a table
that had never been created, and `DossierAccessResolver` hardcoded
`isRestricted: false` and `isAssigned: false` because neither fact had a home.
The per-dossier authorization engine in `@dossier-calm/contracts` was complete
and tested, and could not be exercised against anything real.

Several decisions had to be made together, because each constrains the others.

## Decision

### 1. The dossier holds the matter, never the people

`Dossier` stores the internal reference, the court reference, title, category,
stage, status, court/city/chamber, opening date, next action, confidentiality
flag, and notes. It stores no name, CIN, RC, ICE, phone, or address, and it has
no `clientId`.

Who is involved — including the firm's own client (موكل المكتب) — stays in
`Party`/`CaseParty` (ADR 0009). Adding a `clientId` here would create a second
source of truth that could disagree with `CaseParty.isFirmClient`, and would
tempt the next writer to copy identity fields into the dossier row.

### 2. Archive is the only removal, and it is one state

A dossier has no `deleted_at`. `ARCHIVED` is already in the canonical status
vocabulary, so a separate soft-delete column would be a second way to say the
same thing and an invitation for the two to disagree. `DELETE /dossiers/:id`
writes `status = ARCHIVED` and `archived_at` in one update, and a database CHECK
constraint enforces `archived_at IS NOT NULL ⇔ status = 'ARCHIVED'`.

`ARCHIVED` is consequently not settable through create or update — the contracts
schemas reject it — so the flag and the status cannot drift apart through the
ordinary API.

Archiving touches nothing else: parties, case links, and access rules survive. A
law firm does not delete a file it is required to keep.

### 3. Assignment and access rule are different things

`DossierAssignment` records **responsibility**: this member works this matter.
`DossierAccessRule` records an **exception**: an explicit ALLOW or DENY with a
reason and an optional validity window.

Assignment is guarded by its own permission, `dossier.assign`, held by the
`OWNER`, `ADMINISTRATOR`, and `LAWYER` presets.

It is not `team.manage_access`: naming who is responsible for a file is case
management, and the `LAWYER` preset — which holds no `team.manage_*` permission
— must be able to do it for their own matters. Granting an exception to the
cabinet's access rules remains the more privileged act and keeps
`team.manage_access`.

It is also not `dossier.update`, which was the first implementation and was
wrong: the `LEGAL_ASSISTANT` preset holds `dossier.update`, so an assistant who
may edit a matter could also hand a colleague access to it. Editing a file and
staffing it are different acts. `ASSOCIATE_LAWYER` and the remaining presets do
not receive `dossier.assign` either; an assistant who genuinely needs it is
granted it explicitly on their membership, which is what the per-membership
grant model is for.

An assignment confers no dossier action by itself. It satisfies `isAssigned` and
nothing else — the assignee still needs their own functional permissions.

Migration `20260813000200_dossier_assign_permission` backfills the grant onto
existing `OWNER`, `ADMINISTRATOR`, and `LAWYER` memberships. `CUSTOM` memberships
are untouched: their grants were chosen by a human and a migration must not widen
them.

An assignment is never an override. The evaluator is unchanged: an explicit DENY
still wins over it, and a restricted dossier still requires an explicit ALLOW
even from an assigned member.

Assignments are hard-deleted rather than soft-deleted. Under `ASSIGNED_ONLY` a
lingering soft-deleted row would keep granting access; the audit trail carries
the history instead.

### 4. Foreign keys abort rather than delete

Adding the two foreign keys makes every pre-existing `case_parties` and
`dossier_access_rules` row an orphan, because `dossiers` starts empty. The
migration counts them and raises an exception naming the counts, rather than
deleting them.

This is why the work is **two** migrations: `20260813000000_dossier` creates the
tables and always applies, and `20260813000100_dossier_foreign_keys` carries the
guard and the keys. Verification against a real database showed the original
single migration made its own documented recovery impossible — the abort rolled
back the table creation too, so there was no `dossiers` table for the operator to
insert the missing files into. Split, the first migration stays applied and the
recovery works. Those rows are the record of who was involved in a matter and of
an access decision; discarding evidence is not a call a migration may make.
`docs/runbooks/migrations.md` documents both remediations.

`case_parties.dossier_id` is `ON DELETE RESTRICT` — deleting a dossier must never
erase involvement history. `dossier_access_rules.dossier_id` and
`dossier_assignments.dossier_id` are `ON DELETE CASCADE` — a rule or assignment
naming a dossier that no longer exists grants and denies nothing.

### 5. Access is filtered in SQL, then re-checked by the evaluator

`DossierService.list` encodes `canAccessDossier` as a Prisma predicate so
pagination and `total` stay honest. Filtering a fetched page in memory would let
an unreachable file consume a row of the page and be counted, and a count is a
disclosure (`AGENTS.md` §2).

That predicate duplicates the evaluator's logic, so every page is additionally
passed back through `DossierAccessResolver`. Any future drift between the two can
therefore only hide rows, never expose them.

### 6. Status and stage are separate closed enums

`status` is lifecycle, `stage` is procedural position, and they move
independently: a `STAYED` matter still sits at `PLEADING`. Both are enums for the
reason `PartyRole` is one — stable legal vocabulary, compile-time exhaustiveness
in the API and the future UI — with `OTHER` absorbing the rare case so an unusual
procedure never blocks on a migration.

## Consequences

- The two dangling `dossier_id` columns are closed; orphan rows are now
  impossible.
- `DossierAccessResolver` contains no hardcoded values. All five access modes
  evaluate against real data.
- Party endpoints only work against a dossier that exists, which is the intended
  constraint and required updating the party integration fixtures.
- A dossier cannot be hard-deleted through the API at all. If an administrative
  hard delete is ever needed, it must be a deliberate, audited, separately
  permissioned operation — and the `RESTRICT` on `case_parties` will refuse it
  while any party link survives.
- `DossierAccessResolver` still lives under `apps/api/src/parties/`, where it was
  introduced. It is now a shared concern of both modules; moving it is a
  mechanical follow-up deliberately left out of this change.
- There is still no endpoint for writing `DossierAccessRule` rows;
  `canManageDossierAccessRule` remains uncalled. Assignment covers the common
  case, exceptions do not yet have a UI or an API.
- `Client` is still absent, and `AGENTS.md` §1.3 ranks الموكل before الملف. The
  dossier landed first because two tables already pointed at it and the
  authorization engine could not be verified without it; the client model must
  reference a `Party` when it arrives.
