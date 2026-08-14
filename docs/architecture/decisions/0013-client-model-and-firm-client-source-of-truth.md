# 13. Client model and the single source of truth for موكل المكتب

Date: 2026-08-14

## Status

Accepted. Extends ADR 0009 and ADR 0010.

## Context

`AGENTS.md` §1.3 ranks الموكل first in the domain priority order, and §2 forbids
collapsing the client and dossier concepts. The dossier model landed first
(ADR 0010) because two tables already pointed at it and the authorization engine
could not be verified without it; that ADR closed by naming `Client` as the
outstanding gap and instructing that it must reference a `Party` when it arrives.

The relevant state before this change:

- `Party` (ADR 0009) is a reusable, cabinet-scoped legal identity. It carries no
  role and no dossier link.
- `CaseParty` links a party to one dossier with a role and `is_firm_client` —
  the explicit marker for موكل المكتب. ADR 0009 made it authoritative and
  instructed that a future dossier client be "derived from or reconciled with
  this flag, not stored as a second independent truth". ADR 0010 honoured that by
  giving `Dossier` no `clientId` column.
- `client.view`, `client.create`, `client.update`, and `client.archive` have been
  in `FUNCTIONAL_PERMISSIONS` since the authorization core, with preset grants
  already assigned and no implementation behind them.

Two questions had to be answered together: what a client _is_ relative to a
party, and where a dossier's client is recorded.

## Decision

### 1. A client is a relationship, not an identity

`clients` holds one cabinet's representation relationship with one `Party`:
`party_id`, an optional cabinet client reference, `status`, `client_since`,
relationship notes, and the usual audit and archive columns.

It stores **no** name, `search_name`, CIN, RC, ICE, phone, email, or address.
Every one of those lives on the party, has exactly one writer
(`PATCH /parties/:id`), and is read through the join. Copying them here would
reproduce precisely the duplication ADR 0009 landed the party model to prevent —
and would put a client's phone number and their opponent's phone number in two
tables that could disagree.

Consequences that fall out of this rather than needing rules of their own:

- the same human is a client of one cabinet and an ordinary opposing party in
  another, because each cabinet holds its own party row;
- a client exists before any dossier does — intake precedes the file;
- `Client.notes` is deliberately distinct from `Party.notes`: the first is about
  the engagement, the second describes the identity and is visible wherever that
  party appears, including in a file where they are the opponent.

### 2. There is no Client–Dossier table

Which dossiers a client has is `case_parties.is_firm_client`, read through the
client's party. Nothing else records it.

A dedicated `dossier_clients` table was the obvious shape and was rejected. It
would be a second answer to a question `is_firm_client` already answers, and the
two would have to be written together, backfilled together, and kept in step
forever. ADR 0009 anticipated exactly this and ruled it out in advance. Every
failure mode of a second table is a wrong answer about who a law firm represents
in a live matter.

What the derived model costs is a legal role on every link: `POST
/clients/:id/dossiers` requires one, because the write lands on `CaseParty` and
`role` is not nullable. That is not a workaround — a client is the مدعي or the
مدعى عليه in the matter, and the file's party list has to say which. The
alternative would have been a client attached to a file with no stated position
in it, which is not a state Moroccan practice has.

What it buys: nothing to backfill, nothing to reconcile, no drift possible, and
every pre-existing `is_firm_client` row remains correct with its meaning
untouched.

### 3. `is_firm_client` is unchanged, and stays authoritative

Not deprecated, not derived, not reinterpreted. This change adds no column that
competes with it and no migration that reads it.

Both write paths therefore agree by construction:

| Path                                      | Effect                                                       |
| ----------------------------------------- | ------------------------------------------------------------ |
| `POST /dossiers/:id/parties`              | sets `is_firm_client` as the caller specifies (unchanged)    |
| `POST /clients/:id/dossiers`              | sets `is_firm_client = true` for that client's party         |
| `DELETE /clients/:id/dossiers/:dossierId` | sets `is_firm_client = false`, leaving the party in the file |

A party flagged موكل المكتب with no `clients` row is a real state — data written
through the party API, or predating this model — and `GET /dossiers/:id/clients`
reports it with `clientId: null` rather than hiding the row or inventing a
registration for it. A migration cannot decide which parties a firm actually
retains; only a human can.

Unlinking deliberately does **not** remove the party from the dossier. They were
involved in the matter and that is legal history; what ended is the
representation. Removing them from the file is
`DELETE /dossiers/:dossierId/parties/:casePartyId` — a different act, under
`party.manage`.

### 4. One client per party per cabinet, enforced by the database

`@@unique([cabinet_id, party_id])`. A second registration of the same party is a
duplicate, not a second relationship.

This is the opposite of the party model's deliberately advisory duplicate
detection, and for a concrete reason: there, the signal is a name or a
frequently-missing CIN, and a hard constraint would reject a legitimate filing.
Here the input is an exact party id, so a duplicate is unambiguous.

Archiving does **not** free the slot. Re-registering an archived client revives
that row (`client.restored`, audited) rather than inserting a second one, so the
relationship keeps one continuous history instead of a stack of tombstones —
the same choice `CaseParty` makes when a removed party is re-linked.

`reference` is unique per cabinet and nullable; Postgres treats NULLs as
distinct, so any number of clients may carry no number at all, and two firms may
both use `M/2026/001`.

### 5. Cross-cabinet references are impossible in the database, not only under RLS

The foreign key is composite: `(party_id, cabinet_id) → parties(id, cabinet_id)`,
which required a supporting `@@unique([id, cabinetId])` on `parties` — not an
identity rule, since `id` is already the primary key.

RLS already prevents this for application traffic. Migrations, seeds, and admin
tooling run as a superuser and bypass RLS; a foreign key binds them too. The
integration suite asserts both doors: the service returns `PARTY_NOT_FOUND`, and
a direct superuser insert is refused with `23503`.

### 6. Archive is the only removal, and it is one state

No `deleted_at`. `ARCHIVED` is in the status vocabulary, `archived_at` is stamped
with it, and a CHECK constraint enforces
`archived_at IS NULL ⇔ status <> 'ARCHIVED'` — exactly the dossier convention
(ADR 0010 §2), for the same reason: a separate soft-delete column would be a
second way to say the same thing and an invitation for the two to disagree.
`ARCHIVED` is consequently not settable through create or update.

Archiving touches nothing else. The party, its case links, and every
`is_firm_client` flag survive: a firm keeps the record of who it represented. An
archived client cannot take on a new matter (`409`), and is still readable and
listable with `includeArchived`.

### 7. The existing permissions, unchanged

`client.view`, `client.create`, `client.update`, and `client.archive` already
existed with preset grants assigned. No permission was added, no preset was
widened, and there is no migration in this change that touches
`permission_grants`.

Linking a client to a dossier is governed by `client.update` rather than a new
permission or `dossier.update`. It changes who the firm acts for, which is a
client-relationship fact; the dossier gate it needs is access to the file itself,
which is checked separately. The pattern matches `party.manage` governing case
links while dossier access is resolved independently.

`LEGAL_ASSISTANT` and `SECRETARY` hold client permissions by preset. That is the
existing product policy (`AGENTS.md` §2 lists إضافة موكل and تعديل بيانات الموكل
in the assistant capability vocabulary), so it was followed rather than
overridden here.

Holding the permission is never sufficient. Every dossier-touching operation
resolves the dossier through `DossierAccessResolver` first, and a file the caller
cannot open answers `404`. Being linked to a client confers **no** dossier
access: nothing in this model feeds `DossierAccessContext`.

## Alternatives considered

- **A `dossier_clients` link table.** Rejected: see §2. Two sources of truth for
  موكل المكتب, contradicting ADR 0009, in exchange for a role becoming optional.
- **`Dossier.clientId`.** Rejected for the third time (ADR 0009 §3, ADR 0010 §1).
  A dossier routinely has more than one client, and the column would disagree
  with `is_firm_client` the first time either was written alone.
- **Copying identity onto `Client` and dropping the party reference.** Rejected:
  it is the duplication ADR 0009 exists to prevent, and it would leave the same
  human recorded twice the moment they appeared as an opposing party.
- **A partial unique index `(cabinet_id, party_id) WHERE archived_at IS NULL`,
  so an archived client frees the slot.** Rejected: Prisma cannot express it, so
  it would have to be raw SQL invisible to the schema and reported as drift
  forever. Reviving the archived row gives the better history anyway.
- **A new `client.manage` permission.** Rejected: the vocabulary already
  distinguishes view/create/update/archive, and collapsing them would be a
  narrowing change for the presets that hold only some of them.
- **Advisory duplicate hints on create, mirroring `PartyService.create`.**
  Rejected: the duplicate signal there is a fuzzy name match; here it is an exact
  party id, and returning "possibly already a client" for an exact match would be
  evasive rather than helpful.

## Consequences

- الموكل is implemented, and `AGENTS.md` §1.3's first domain concept is no longer
  the outstanding gap ADR 0010 named.
- `case_parties.is_firm_client` gains a second writer and no second meaning. Any
  future reader of "who is the firm's client in this file" has exactly one
  column to read.
- A client's dossier list is a disclosure surface for the same reason a party's
  is, and is filtered through `DossierAccessResolver` — including the counts a
  caller could infer from it.
- `GET /dossiers/:id/clients` can return rows with `clientId: null`. Registering
  those parties is a product workflow, not a migration.
- Client search runs `contains` on the party's folded `search_name`, which cannot
  use the btree index for an infix match — the same trade-off ADR 0009 accepted
  for party search, bounded by `cabinet_id` and by cabinet-scale data.
- Nothing in this change touches the frontend. The client API is deliberately
  unwired, like the party and dossier APIs before it.
- A client's financial position, communication history, and identity documents —
  listed under §2's client record — are not modelled here. They belong to the
  finance and document slices and must attach to this row rather than
  reintroduce identity columns.
