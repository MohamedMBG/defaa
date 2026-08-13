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
Dossier ──< CaseParty >── Party
                │
                └─ role, is_firm_client, notes
```

Three rules hold this together (ADR 0009):

1. **The legal role lives on `CaseParty`, never on `Party`.** The same person is
   مدعى عليه in one file and مستأنف in the next; a role on the identity would
   force a duplicate party per matter.
2. **موكل المكتب is explicit, not inferred.** `is_firm_client` is set per
   dossier because the firm acts for the plaintiff in one matter and the
   defendant in another. It remains the single source of truth now that
   `Dossier` exists: the dossier deliberately has no `clientId` column to
   disagree with it (ADR 0010). When a `Client` model lands, a dossier's client
   must be derived from or reconciled with this flag, never stored twice.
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

There is still no `Client` table. When one is added it must **reference a Party**
rather than copy name, CIN, phone, and address into a second table, so the same
human is never stored twice. Landing the party model first is what keeps that
option open.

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
