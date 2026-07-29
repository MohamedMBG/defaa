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

The rest of the domain records remain planned and must be implemented in
milestone order. Do not collapse clients and dossiers while building them.
