# Database Migrations

Prisma migrations live in `packages/database/prisma/migrations`. The schema is
`packages/database/prisma/schema.prisma`.

## Create a migration

With a local Postgres running (`pnpm infra:up`):

```bash
pnpm --filter @dossier-calm/database prisma:migrate   # prisma migrate dev
```

Offline (no database), generate the SQL for review without applying it:

```bash
cd packages/database
pnpm exec prisma migrate diff \
  --from-empty --to-schema-datamodel prisma/schema.prisma --script
```

The initial migration (`20260730000000_init`) was generated this way; it creates
the full foundation schema (cabinets, audit_events, users, memberships,
permission_grants, dossier_access_rules).

## Apply / validate

- `pnpm --filter @dossier-calm/database prisma:validate` — schema is well-formed
  (runs in CI; needs no database).
- `pnpm --filter @dossier-calm/database test` — offline parity guard: the schema
  models and the generated migration agree on their table set.
- Applying migrations against a live database requires Postgres and is done with
  `prisma migrate deploy` (production) or `prisma:migrate` (development).

## Rules

- Never edit an applied migration; add a new one.
- Regenerate the migration whenever the schema changes — the parity test fails
  otherwise.
- Every new tenant-owned table needs its RLS policy and its `dossier_app` grant
  in the same migration that creates it (`20260803120000_tenant_rls` is the
  template). The offline parity test asserts this.
- A migration must never delete rows to satisfy a new constraint. Abort with an
  actionable message instead and document the remediation here.

## Client (`20260814000000_client`)

Purely additive, with **nothing to backfill and no data decision to make**. It
creates the `ClientStatus` enum, the `clients` table with its indexes, CHECK
constraint, foreign keys, and RLS policy, plus one supporting unique key
`parties(id, cabinet_id)` so the client-to-party foreign key can be composite.

It does not read, copy, or reinterpret `case_parties.is_firm_client`, which
stays the single source of truth for موكل المكتب (ADR 0009, ADR 0013). Existing
`parties`, `case_parties`, `dossiers`, and access-rule rows keep their exact
meaning, and no permission grant is touched.

A cabinet that already worked with firm-client flags simply has no `clients` rows
after this migration. Registering one is an ordinary `POST /api/v1/clients`, not
a migration: only a human knows which of the parties in a file the firm actually
retains, and `GET /dossiers/:id/clients` reports an unregistered firm-client
party with `clientId: null` in the meantime.

The migration cannot abort and has no remediation path to document.

## Dossier foreign keys (`20260813000100_dossier_foreign_keys`)

`case_parties.dossier_id` and `dossier_access_rules.dossier_id` were opaque UUIDs
until this migration; they are now real foreign keys to `dossiers.id`.

The dossier work is deliberately **two** migrations:

| Migration                             | Contents                                                                                        |
| ------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `20260813000000_dossier`              | enums, `dossiers`, `dossier_assignments`, indexes, CHECK, RLS. Purely additive, always applies. |
| `20260813000100_dossier_foreign_keys` | the orphan guard and the two foreign keys. Can abort.                                           |

They are split so that when the second one aborts the first stays applied — the
`dossiers` table exists and remediation A below is actually possible. A single
combined migration would roll back the table creation along with the failure,
leaving nothing to repoint the orphans at.

Because `dossiers` is created empty by the first migration, **every row that
already exists in those two tables is an orphan by definition**. The second
migration counts them and aborts if any are found:

```text
Cannot add dossier foreign keys: N case_parties row(s) and M
dossier_access_rules row(s) reference a dossier that does not exist.
```

Nothing is deleted automatically: a `case_parties` row records who was involved
in a legal matter and a `dossier_access_rules` row records an access decision.
Both are evidence, and discarding either silently is not a call a migration may
make.

A fresh database (CI, a new machine) has no such rows and the guard is a no-op.
If you hit the error on a development database carrying experimental party data,
pick one:

**A — adopt the rows.** Create the missing dossiers, then re-run `prisma migrate
deploy`. Verified end to end: abort, insert, re-run, foreign keys applied, the
orphaned row preserved and now pointing at a real file.

```sql
-- Inspect what is dangling first.
SELECT DISTINCT cp.cabinet_id, cp.dossier_id
FROM case_parties cp
WHERE NOT EXISTS (SELECT 1 FROM dossiers d WHERE d.id = cp.dossier_id);

-- Then insert a real dossier per id (reference and title are yours to choose).
INSERT INTO dossiers (id, cabinet_id, internal_reference, title, updated_at)
VALUES ('<dossier_id>', '<cabinet_id>', 'RECOVERED/001', 'ملف مُستعاد', now());
```

**B — discard the experiment.** Only on a database whose contents you are
certain are throwaway fixtures, delete the orphaned rows yourself and re-run the
migration. Take a dump first. On a development machine the simplest form of B is
to drop and recreate the database, then `pnpm db:migrate && pnpm db:seed`.
