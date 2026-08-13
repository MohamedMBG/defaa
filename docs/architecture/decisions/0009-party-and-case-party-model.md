# ADR 0009 - Party (الطرف) And CaseParty As The Case-Involvement Model

- Status: Accepted
- Date: 2026-08-09

## Context

`AGENTS.md` §2 requires a dossier to carry "parties and representatives" as
structured records, and the product needs to represent a file such as
**شركة الأمل ضد محمد العلوي** without collapsing into a single client/opponent
pair. A real matter routinely holds two plaintiffs, four defendants, an
intervening party, a company, and a public administration.

An audit of the current implementation found less than the task assumed:

- There is **no `Client` model** and **no `Dossier` model** in the database. The
  schema is the Milestone 1 foundation only — `Cabinet`, `User`, `Membership`,
  `Session`, `PermissionGrant`, `DossierAccessRule`, `Invitation`, `AuditEvent`.
- Clients and dossiers exist solely as frontend mock data
  (`apps/web/src/lib/mock-data.ts`), which is not persisted anywhere.
- There is therefore **no legacy opponent field** of any kind: no
  `opponentName`, `adverseParty`, `defendant`, or `Dossier.clientId`. Nothing to
  migrate, and no ambiguous free-text opponent string to reinterpret as a legal
  role.
- `DossierAccessRule.dossierId` is already an unconstrained `uuid` with a
  documented note that the FK arrives with the Dossier model.
- `party.manage` already exists in `FUNCTIONAL_PERMISSIONS` with no
  implementation behind it.

So the party model lands _before_ the client and dossier models, not after.

## Decision

Introduce `Party` and `CaseParty`, and treat Party as the identity record that
the future Client and Dossier models build on rather than duplicate.

### 1. Party — reusable identity, no role

`parties` holds one legal identity inside one cabinet: `type` (PERSON, COMPANY,
ORGANIZATION, ADMINISTRATION, OTHER), a display name, a folded `search_name`,
type-appropriate identifiers (CIN for persons; RC/ICE/legal representative for
entities), contact details, and notes.

A party carries **no legal role and no dossier link**. Identity is stable; roles
are not.

Every identifier is optional. An opposing party first met through a filing is
often known only by a name, and a model that refuses to record them pushes the
information into a notes field where nothing can search it. Identifiers are
validated _by type_: a person with an RC or a company with a CIN is rejected as
a data-entry error rather than stored as noise.

### 2. CaseParty — the role lives on the relationship

`case_parties` links one party to one dossier with `role`, `is_firm_client`,
optional `role_label`, and case notes.

The role is on the link because it is a property of the matter, never of the
person: محمد العلوي is `DEFENDANT` in one file, `APPELLANT` in the next, and
`COMPLAINANT` in a third. A `party.role` column would force a duplicate party
per matter, which is precisely the duplication this model exists to prevent.

`PartyRole` is a **Prisma enum**, not a lookup table. The vocabulary is stable
legal terminology, an enum gives exhaustiveness checking in the API and the
future UI, and every other closed vocabulary here (`RolePreset`,
`DossierAccessMode`, `InvitationStatus`) is stored the same way. The escape
hatch is `OTHER` plus the free-text `role_label`, so an unusual role never
blocks a filing on an enum migration. Adding a value later is additive.

### 3. موكل المكتب is explicit

`case_parties.is_firm_client` marks the firm's own client for that dossier. It
is **not** inferred from the role: the firm acts for the plaintiff in one matter
and the defendant in the next.

Because no `Dossier.clientId` exists, this is the single authoritative source and
there is nothing for it to disagree with. When the Client and Dossier models
land, a dossier's client must be _derived from or reconciled with_ this flag, not
stored as a second independent truth.

### 4. Party is the future identity anchor

The Client model does not exist yet. When it does, a client should **reference a
Party** (or be a party flagged as a client) rather than copy name, CIN, phone,
and address into a second table. Landing Party first is what makes that possible;
had the Client model shipped first with its own identity columns, the same human
would already be stored twice.

### 5. Uniqueness is advisory, not enforced

No unique constraint on any party field. Names are never unique, and CIN, RC, and
ICE are routinely missing, mistyped, or shared across historical records. A
unique index would reject a legitimate filing at the worst possible moment, and a
name-based one would be simply wrong.

Instead: cabinet-leading indexes on `search_name`, `national_id`,
`registration_number`, `ice_number`, and `phone`, plus `PartyService.create`
returning `duplicates` — advisory candidates, strongest identifier first — that
the caller can surface for a human to merge. The create always succeeds.

`case_parties` does carry `@@unique([dossier_id, party_id, role])`: the same
party may hold two roles in one dossier (plaintiff and civilly responsible party
is ordinary practice), but the same role twice is a duplicate. Re-adding a
previously removed party revives the soft-deleted row instead of stacking
tombstones.

### 6. Deletion preserves legal history

Both tables soft-delete via `deleted_at`, reusing the `Membership` convention.

- Unlinking sets `case_parties.deleted_at`. The party record is untouched.
- Archiving a party sets `parties.deleted_at` and leaves its case links intact —
  the record of who was involved in a file is legal history.
- The FK is `ON DELETE RESTRICT`. A cascade here would let deleting one party
  erase its involvement across every dossier.

### 7. Dossier access is enforced per request, not inferred

A party is deliberately reachable across matters, which makes it a disclosure
surface: seeing that a party appears in "3 files" leaks two files the caller may
not open. `DossierAccessResolver` builds the `DossierAccessContext` the contracts
evaluator needs from the caller's access mode and their effective
`DossierAccessRule` rows, in one query, and every read that exposes dossier links
filters through it — including counts.

Two inputs are unavailable until the Dossier model exists: `isRestricted` (no
dossier row, so no restriction flag) and `isAssigned` (no assignment table).
Both are reported as `false`, which fails **closed**: an `ASSIGNED_ONLY` member
is denied unless an explicit ALLOW rule names the dossier. Erring the other way
would hand every assistant every file.

### 8. `party.view` split from `party.manage`

Reads use `party.view`, writes `party.manage`. The vocabulary previously had only
`party.manage`, which would have forced read-only roles (SECRETARY, TRAINEE,
READ_ONLY_AUDITOR) to hold a write grant to see who is in a file.

The migration backfills `party.view` to every membership already holding
`party.manage`, so no administrator has to re-grant anything and no existing
caller loses access. Additive and idempotent.

## Alternatives considered

- **Add `Dossier` and `Client` tables in this change so the FKs are real.**
  Rejected: it is a different, larger domain phase, it was explicitly out of
  scope, and designing the dossier model as a side effect of the party model
  would produce a worse dossier model. The FK-less `dossier_id` follows the
  precedent `DossierAccessRule` already set.
- **`Party.role` as a single global role.** Rejected: the same person holds
  different roles in different matters, so a global role forces one party record
  per matter and destroys the reusable identity.
- **A `party_roles` lookup table instead of an enum.** Rejected for the first
  version: it trades compile-time exhaustiveness and a simple join-free read for
  runtime flexibility the domain does not need, since the role vocabulary is
  settled legal terminology. `OTHER` + `role_label` covers the tail. Revisit if
  cabinets ask for their own named roles.
- **Unique `(cabinet_id, national_id)`.** Rejected: see §5. A missing or shared
  CIN is normal in historical files, and a hard constraint converts a data
  quality issue into a blocked filing.
- **Unique `(dossier_id, party_id)`.** Rejected: it would block the legitimate
  case of one party holding two roles in one matter.
- **Reporting an inaccessible dossier as 403.** Rejected: a 403 confirms the
  dossier exists. Every denial in this surface is a 404.

## Consequences

- `case_parties.dossier_id` has no FK and no cascade until the Dossier model
  lands. A dossier deleted at that point will need an explicit cleanup path;
  until then nothing can delete a dossier because nothing stores one.
- Party search uses `contains` on the folded `search_name`, which cannot use the
  btree index for an infix match. Acceptable at cabinet scale (a firm has
  thousands of parties, not millions) and the `cabinet_id` prefix bounds the
  scan. Revisit with a trigram index if search latency shows up.
- `normalizePartyName` folds Arabic letter variants (أ إ آ → ا, ة → ه, ى → ي),
  diacritics, and tatweel. It is a search aid, never an identity: two different
  people may fold to the same key, which is why it drives hints and not
  constraints.
- Duplicate _merging_ is not implemented. The model is compatible with it —
  merging means repointing `case_parties.party_id` and archiving the loser — but
  the merge workflow, its audit trail, and its UI are future work.
- The API tests for this model are DB-gated like every other integration suite
  here, so they are skipped without a live Postgres.
