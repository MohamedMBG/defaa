# Domain Model

This is the current canonical product model. Only a small foundation subset is
implemented in code today.

## Ownership Hierarchy

```text
Cabinet
  Users and teams
  Clients
    Dossiers / affaires
      Parties and representatives
      Court and procedural information
      Hearings and legal actions
      Documents and versions
      Deadlines, tasks, and reminders
      Communications and notes
      Fees, payments, and expenses
      Immutable activity timeline
  Calendar
  Templates
  Reports
  Administration and audit
```

A client may own many dossiers. Dossier-specific legal records belong to the
dossier, not directly to the client.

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
