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
- Row-Level Security policies are added in a later Milestone 1 slice, together
  with the tenant-context session variable that the policies read. Do not enable
  RLS before that wiring exists, or every query is denied.
