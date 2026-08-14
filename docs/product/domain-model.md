# Domain Model

This is the current canonical product model. Only a small foundation subset is
implemented in code today.

## Scope

This is internal law-firm software. Every record below belongs to a cabinet and
is read or written only by that cabinet's lawyers and their authorised
assistants. There is no external user, no client-facing account, and no public
surface — see ADR 0007 and `AGENTS.md` §1.1.

## Ownership Hierarchy

```text
Cabinet
  Lawyers and authorised assistants
  Clients
    Dossiers / affaires
      Parties and representatives
      Court and procedural information
      Hearings and legal actions
      Documents and versions
      Notification files (ملف التبليغ)
      Enforcement files (ملف التنفيذ)
      Deadlines, tasks, and reminders
      Appointments and notes
      Fees, payments, and expenses
      Immutable activity timeline
  Calendar
  Legal templates
  Reports
  Archive
  Administration and audit
```

A client may own many dossiers. Dossier-specific legal records belong to the
dossier, not directly to the client.

## Users

The primary account is the lawyer or firm administrator. It creates assistant
accounts inside the same cabinet. An assistant is not a fixed role: the
membership carries an explicit functional permission set plus per-dossier
allow/deny rules, so two assistants in the same firm can differ completely. All
of it is enforced server-side (`docs/security/permissions.md`).

## Implemented Foundation Records

- `Cabinet`: tenant identity, locale, timezone, and status.
- `AuditEvent`: append-only security/administrative evidence shell.
- `User`: global OIDC identity only — never tenant-scoped, so one person can
  belong to several cabinets. No `cabinet_id`.
- `Membership`: a user's link to one cabinet — status, role preset, dossier
  access mode, language, and an `access_version` that bumps to invalidate
  permission caches. Unique per `(cabinet_id, user_id)`.
- `PermissionGrant`: one explicit functional-permission grant on a membership
  (presence == granted). Seeded from a role preset, then edited.
- `DossierAccessRule`: per-membership `ALLOW`/`DENY` for one dossier, with
  optional validity window and reason. Explicit `DENY` always wins.
- `Party` (الطرف): a reusable legal identity — person, company, organisation, or
  public administration — owned by one cabinet. Identity only: name, folded
  search name, type-appropriate identifiers (CIN for persons, RC/ICE/legal
  representative for entities), contact details, notes. Carries no legal role.
- `CaseParty`: one party's involvement in one dossier — the legal role,
  `is_firm_client`, and case notes. Unique per `(dossier_id, party_id, role)`.
- `Dossier` (الملف): the matter itself — internal cabinet reference (unique per
  cabinet), court reference, title, category, procedural stage, lifecycle status,
  court/city/chamber, opening date, the explicit next action and its date,
  `is_restricted`, and notes. Carries no party identity fields.
- `DossierAssignment`: a membership made responsible for one dossier. Unique per
  `(dossier_id, membership_id)`. This is what `ASSIGNED_ONLY` reads.
- `Client` (الموكل): one cabinet's representation relationship with a `Party` —
  the party reference, an optional cabinet client number, `status`,
  `client_since`, relationship notes, and `archived_at`. Carries no identity
  fields at all. Unique per `(cabinet_id, party_id)` and per
  `(cabinet_id, reference)`.

`Role` as a reusable cabinet-level custom role is not yet a table — memberships
carry a `role_preset` seed plus per-membership grants.

### Dossier status, stage, and archive

`status` is lifecycle and `stage` is procedural position; they move
independently, because a `STAYED` matter still sits at `PLEADING`.

| Vocabulary        | Values                                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| `DossierStatus`   | `DRAFT`, `ACTIVE`, `STAYED`, `CLOSED`, `ARCHIVED`                                                                |
| `DossierCategory` | `CIVIL`, `COMMERCIAL`, `CRIMINAL`, `FAMILY`, `ADMINISTRATIVE`, `LABOR`, `REAL_ESTATE`, `OTHER`                   |
| `DossierStage`    | `INTAKE`, `INVESTIGATION`, `PLEADING`, `DELIBERATION`, `JUDGMENT`, `APPEAL`, `CASSATION`, `ENFORCEMENT`, `OTHER` |

A dossier has no `deleted_at`. Archiving is its only removal: `archived_at` and
`status = ARCHIVED` are written together and a database CHECK constraint refuses
to let them disagree. Archiving never touches the file's parties, links, or
access rules (ADR 0010).

### Assignment vs access rule

Both widen or narrow who may open a file, and they are not the same thing:

- `DossierAssignment` — **responsibility**. Naming who works the matter, done by
  anyone holding `dossier.assign` (OWNER, ADMINISTRATOR, LAWYER, or an explicit
  grant). Deliberately not `dossier.update`, which the LEGAL_ASSISTANT preset
  holds: editing a matter must not confer the power to give a colleague access
  to it.
- `DossierAccessRule` — **exception**. An explicit `ALLOW` or `DENY` on one
  membership for one dossier, with a required reason and an optional validity
  window, written by anyone holding `dossier.manage_access` (OWNER,
  ADMINISTRATOR, LAWYER, or an explicit grant).

An assignment is never an override: an explicit `DENY` still wins over it, and a
restricted dossier still requires an explicit `ALLOW`.

One rule exists per `(dossier, membership)`, so there is no such thing as two
competing rules for one person on one file. A duplicate write is refused rather
than merged or versioned, and revocation removes the row — the audit trail, not a
tombstone, carries the history (ADR 0011).

Marking a dossier confidential guarantees the person doing it keeps an effective
`ALLOW`, created in the same transaction if they have none. If they instead carry
a `DENY`, or an `ALLOW` that is not in effect, the restriction is refused rather
than overwriting someone else's decision about them.

### الطرف vs الموكل

A **party** is anyone involved in a matter. A **client** (موكل) is a party the
firm represents. Every client is a party in the files they are involved in; most
parties are not clients.

```text
Dossier ──< CaseParty >── Party ──< Client
                │                     │
                │                     └─ reference, status, client_since, notes
                └─ role, is_firm_client, notes
```

Three rules hold this together (ADR 0009):

1. **The legal role lives on `CaseParty`, never on `Party`.** The same person is
   مدعى عليه in one file and مستأنف in the next; a role on the identity would
   force a duplicate party per matter.
2. **موكل المكتب is explicit, not inferred.** `is_firm_client` is set per
   dossier because the firm acts for the plaintiff in one matter and the
   defendant in another. It is the single source of truth: the dossier
   deliberately has no `clientId` column (ADR 0010), and `Client` adds no
   competing column or link table (ADR 0013). Two write paths reach it — the
   party API and the client API — and they agree by construction because there
   is only one column to write.
3. **A dossier holds any number of parties in any combination of roles.** Two
   plaintiffs, four defendants, an intervening party, a company, and an
   administration is an ordinary file. A party may even hold two roles in one
   dossier (plaintiff and civilly responsible party); only the identical
   `(party, role)` pair twice is rejected.

Example — **شركة الأمل ضد محمد العلوي**:

| Party       | Type    | Role      | موكل المكتب |
| ----------- | ------- | --------- | ----------- |
| شركة الأمل  | COMPANY | PLAINTIFF | yes         |
| محمد العلوي | PERSON  | DEFENDANT | no          |

### الموكل — the client model (ADR 0013)

A `Client` is a **relationship**, not an identity: it references exactly one
`Party` and copies nothing from it. Name, CIN, RC, ICE, phone, and address have
one writer, `PATCH /parties/:id`, and are read through the join. `Client.notes`
is about the engagement; `Party.notes` describes the identity and is visible
wherever that party appears, including in a file where they are the opponent.

| Rule                                         | How it holds                                                    |
| -------------------------------------------- | --------------------------------------------------------------- |
| A client may exist with no dossier           | nothing links a client to a file; intake precedes the matter    |
| One client, many dossiers                    | one `CaseParty` row per file                                    |
| One dossier, many clients                    | several `is_firm_client` rows on the same dossier               |
| A party is a client at most once per cabinet | `@@unique([cabinet_id, party_id])`                              |
| Client of one cabinet, opponent in another   | each cabinet holds its own party row; falls out of tenancy      |
| No cross-cabinet reference                   | composite FK `(party_id, cabinet_id) → parties(id, cabinet_id)` |

**There is no Client–Dossier table.** A client's dossiers are
`case_parties.is_firm_client` read through their party, so the flag stays the
only record of موكل المكتب. `POST /clients/:id/dossiers` therefore requires a
legal role — the write lands on `CaseParty` — and `DELETE` on that link clears
the flag without removing the party from the file, because their involvement is
legal history and only the representation ended. A party flagged موكل المكتب with
no client registration is a real state and is reported with `clientId: null`
rather than hidden.

Client statuses are `PROSPECT`, `ACTIVE`, `INACTIVE`, `ARCHIVED`. Archiving is
the only removal: `archived_at` and `status = ARCHIVED` are written together
under a CHECK constraint, exactly like a dossier. It leaves the party, the case
links, and every past `is_firm_client` flag intact — a firm keeps the record of
who it represented. An archived client cannot take on a new matter, and
re-registering them revives the same row instead of stacking a second one.

Removing a party from a dossier soft-deletes the `CaseParty` link only; the party
record and its other involvements survive, and archiving a party leaves its case
history intact. Party identifiers are indexed but never unique — names are not
unique and a CIN/RC/ICE is often missing or mistyped — so duplicate detection is
advisory and reported for a human to merge.

Authorization reads these records through pure policy functions in
`@dossier-calm/contracts` (see `docs/security/permissions.md`): dossier access
evaluation and team membership administration decisions.

The rest of the domain records remain planned and must be implemented in
milestone order. Do not collapse clients and dossiers while building them.

## Planned dossier-linked records

Two records are first-class rather than document types, because the firm tracks
their procedural state over time. Both are tenant-owned, linked to a dossier,
audited, represented on the dossier timeline, and gated by separate view and
edit permissions. Neither is a channel to the outside: they are the firm's own
working files. Full field lists are in `AGENTS.md` §2.

- **`NotificationFile` (ملف التبليغ)** — the party to be notified, address,
  notification type, subject, court, procedural follow-up, status, notes,
  attachments, and the member responsible for follow-up. Produced from an
  editable template and exportable to PDF or Word.
- **`EnforcementFile` (ملف التنفيذ)** — enforcement file number, the originating
  dossier, the party subject to enforcement, court, the judgment or decision and
  its date, enforcement subject, amount where applicable, enforcement steps,
  attachments, status, and the member responsible for follow-up. Also produced
  from an editable template and exportable.

Generated PDF and Word output is a sensitive export under `AGENTS.md` §6.
