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
- `Hearing` (الجلسة): one sitting of a court on one dossier — when, why, where,
  before whom, and what it produced. See below.
- `Deadline` (الأجل): one legal period running on one dossier, with its own
  lifecycle, criticality flag, and independent verification. See below.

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

```text
الموكل (Client):
الشخص أو الجهة التي يمثلها مكتب المحاماة.

الطرف (Party):
شخص أو جهة مرتبطة بنزاع أو ملف يخص الموكل، ولا تعتبر موكلاً للمكتب تلقائياً.
```

A **party** is anyone involved in a matter — in practice, the side the client's
dispute is against or with. A **client** (موكل) is a party the firm represents.
Every client is a party in the files they are involved in; most parties are not
clients, and **a party never becomes a client by being linked to a file**. The
only write that makes someone a client is an explicit one: `POST /clients`, or
`POST /clients/:id/dossiers` for a file they already have.

A file therefore reads:

```text
Dossier / ملف
│
├── Client / الموكل        ← the person or company the firm represents
└── Parties / الأطراف      ← the people or companies the matter is with
```

The two are never merged into one model even though they share name, CIN, ICE,
phone, and address: `Client` holds none of those fields and reaches them through
the `Party` it references, so the shared shape is a join, not a reason to
collapse two business concepts into one (ADR 0013).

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

### الجلسة — the hearing model

A `Hearing` is one sitting of a court on **one** dossier. It belongs to no client
and no party: who is involved stays in `Party`/`CaseParty` (ADR 0009), and the
matter itself stays in `Dossier` (ADR 0010).

| Field                                                | Meaning                                                     |
| ---------------------------------------------------- | ----------------------------------------------------------- |
| `scheduled_at`                                       | when the court sits (UTC; rendered in the cabinet timezone) |
| `purpose` + `purpose_label`                          | why it sits; free text only with `OTHER`                    |
| `status`                                             | lifecycle, below                                            |
| `court`, `chamber`, `courtroom`, `judge_panel`       | where and before whom                                       |
| `result`, `result_recorded_at`, `result_recorded_by` | what the court did, and who recorded it                     |
| `next_hearing_id`                                    | the sitting this one was postponed to                       |
| `cancelled_at`, `cancelled_by`, `cancel_reason`      | the only removal a hearing has                              |

Court and chamber are repeated on the hearing rather than read from the dossier
on purpose: a file moves from first instance to appeal, and each past sitting
must keep saying where it actually sat.

| Vocabulary       | Values                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| `HearingStatus`  | `SCHEDULED`, `HELD`, `POSTPONED`, `ADJOURNED_FOR_DELIBERATION`, `CANCELLED`                                  |
| `HearingPurpose` | `FIRST_HEARING`, `PLEADING`, `EVIDENCE`, `EXPERT_REPORT`, `DELIBERATION`, `JUDGMENT`, `ENFORCEMENT`, `OTHER` |

Two rules hold the model together:

1. **A hearing is never deleted.** Its procedural history is evidence. Removal is
   `status = CANCELLED` with `cancelled_at` and a **required** `cancel_reason`;
   there is no `deleted_at`, and CHECK constraints refuse to let the status and
   those columns disagree.
2. **The outcome has one writer.** `status`, `result`, `result_recorded_at`,
   `result_recorded_by`, and `next_hearing_id` are written only by the
   record-result operation (`hearing.record_result`). The ordinary update schema
   cannot reach any of them, so a hearing marked `HELD` with no result — or one
   still `SCHEDULED` while carrying a result — is not a state the API can
   produce, and a CHECK constraint says the same under concurrency.

`SCHEDULED` is the only state a hearing is created in. Entering a sitting that
already took place is two audited calls, not one write.

تأجيل — a postponement — records the result on the old sitting and links it to
the new one through `next_hearing_id`, which is unique: a hearing is postponed to
at most one follow-up, and a follow-up belongs to at most one postponement, so a
file reads as a chain rather than a fork.

### الأجل — the deadline model

A `Deadline` is a **safety-critical** record, not a notification
(`AGENTS.md` §2). Missing an appeal or cassation period ends a client's case.

| Field                                           | Meaning                                                 |
| ----------------------------------------------- | ------------------------------------------------------- |
| `title`, `kind`                                 | what must be done, and which period is running          |
| `due_at`                                        | when it expires (UTC)                                   |
| `is_critical`                                   | loss is irreversible; supports independent verification |
| `verified_at`, `verified_by`                    | a second member checked the date against its source     |
| `status`                                        | `PENDING`, `COMPLETED`, `CANCELLED`                     |
| `completed_at`, `completed_by`                  | the work was done                                       |
| `cancelled_at`, `cancelled_by`, `cancel_reason` | it no longer applies, and why                           |
| `responsible_membership_id`                     | the member answerable, or `NULL` for the file's team    |

`DeadlineKind` is `APPEAL`, `CASSATION`, `OPPOSITION`, `FILING`,
`EVIDENCE_SUBMISSION`, `PAYMENT`, `ENFORCEMENT`, `ADMINISTRATIVE`, `OTHER`.

The product rules, and where each one is actually enforced:

| Rule                                                            | How it holds                                                                                      |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Active until completed, cancelled with a reason, or rescheduled | three dedicated operations; none of them is a field update                                        |
| Reading or dismissing a notification never completes it         | `DeadlineStatus` has **no** `DISMISSED` and no `SNOOZED` value to write                           |
| Critical deadlines support independent verification             | `is_critical` + `verified_at`/`verified_by`, gated on `deadline.verify`                           |
| Every date change preserves the previous value                  | `due_at` is absent from the update schema; rescheduling demands a reason and audits the old value |
| Overdue states are visible and actionable                       | derived, never stored — `isOverdue`/`deadlineUrgency` in `@defaa/contracts`                       |
| Timezone behaviour is explicit and tested                       | `deadlineUrgency(deadline, now, timeZone)` takes both the instant and the zone as arguments       |
| Nothing is silently removed                                     | no `deleted_at`; cancellation keeps the row, and a CHECK requires the reason                      |

`deadlineUrgency` returns `OVERDUE`, `DUE_TODAY`, `UPCOMING`, or `SETTLED`, in
that order of precedence: a settled deadline is never urgent, and a period that
lapsed at 10:00 is **overdue** at 14:00 on the same day rather than merely "due
today". "Today" is the calendar day in the cabinet's timezone
(`Africa/Casablanca` by default), never the runtime's.

### المهمة — the task model

A `Task` is actionable work on exactly one dossier. It carries a title, optional
description, priority (`LOW`, `MEDIUM`, `HIGH`), UTC due instant, optional active
cabinet assignee, and one of three states: `PENDING`, `COMPLETED`, or
`CANCELLED`. It is not a disposable notification and it is never hard-deleted.

Completion and cancellation are dedicated transitions. Cancellation requires a
stored reason and is terminal. A completed task may be reopened with a required
reason; the transition is audited and clears the completion stamp atomically.
Ordinary edits cannot mass-assign status or lifecycle stamps. Due-date changes
preserve both the previous and new values in the append-only audit trail.
`taskUrgency(task, now, timeZone)` derives `OVERDUE`, `DUE_TODAY`, `UPCOMING`, or
`SETTLED`; no background job controls whether overdue work is visible.

### Tenancy of hearings, deadlines, and tasks

All three are tenant-owned via `cabinet_id`, under the same forced RLS policy as
every other tenant table. They reference their dossier with a **composite** foreign key
— `(dossier_id, cabinet_id) → dossiers(id, cabinet_id)` — and `ON DELETE
RESTRICT`, so a hearing, deadline, or task attached to another cabinet's file is
impossible in the database itself (not merely invisible under RLS), and deleting
a dossier can never erase what happened in it. `responsible_membership_id` on
deadlines and `assigned_membership_id` on tasks use the same composite trick
against `memberships(id, cabinet_id)`.

Authorization reads these records through pure policy functions in
`@defaa/contracts` (see `docs/security/permissions.md`): dossier access
evaluation and team membership administration decisions.

The remaining domain records are planned and must be implemented in milestone
order. The first-class working-file foundations below exist in the schema and
API. Do not collapse clients and dossiers while building them.

## Planned dossier-linked records

Two records are first-class rather than document types, because the firm tracks
their procedural state over time. Both are tenant-owned, linked to a dossier,
audited, represented on the dossier timeline, and gated by separate view and
edit permissions. Neither is a channel to the outside: they are the firm's own
working files. Full field lists are in `AGENTS.md` §2.

- **`NotificationFile` (ملف التبليغ)** — implemented foundation: the party to be notified, address,
  notification type, subject, court, procedural follow-up, status, notes,
  attachments, and the member responsible for follow-up. Produced from an
  editable template and exportable to PDF or Word.
- **`EnforcementFile` (ملف التنفيذ)** — implemented foundation: enforcement file number, the originating
  dossier, the party subject to enforcement, court, the judgment or decision and
  its date, enforcement subject, amount where applicable, enforcement steps,
  attachments, status, and the member responsible for follow-up. Also produced
  from an editable template and exportable.

- **`ProceduralDocument` (الوثيقة الإجرائية)** — a generated, dossier-linked
  request instance. It stores the rendered body, template code and version,
  field provenance and overrides, decision/client links, lifecycle status, and
  audit metadata. The initial registry-copy templates are deterministic and
  versioned; they do not replace the separate notification or enforcement
  workflow records.

Generated PDF and Word output is a sensitive, audited export under `AGENTS.md` §6. Invoice
numbers are generated sequentially per cabinet inside the database transaction.
Invoices do not carry a due date: each invoice records a pre-tax subtotal and
an optional fixed 20% VAT, producing the payable total. One or more immutable
payments reduce the remaining balance until it reaches zero. The invoice PDF
download includes the cabinet, lawyer, and client names, the DEFAA mark, tax
breakdown, and date; it is permission-gated and audited.
