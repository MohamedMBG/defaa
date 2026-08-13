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

`Role` as a reusable cabinet-level custom role is not yet a table — memberships
carry a `role_preset` seed plus per-membership grants. `DossierAccessRule.dossier_id`
has no foreign key until the `Dossier` model lands in Milestone 3.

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
