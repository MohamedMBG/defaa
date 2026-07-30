# ADR 0003 - PostgreSQL And Prisma

- Status: Accepted
- Date: 2026-07-29

## Context

The system needs strong relational integrity, tenant-scoped querying,
append-only audit history, safe migrations, and support for search features.

## Decision

Use PostgreSQL as the authoritative database and Prisma as the primary ORM.
Reviewed SQL migrations and targeted raw SQL are allowed for constraints,
indexes, RLS, and performance-sensitive queries.

## Alternatives Considered

- Document database: rejected because the core model is relational and audit
  heavy.
- Multiple operational databases: rejected for initial releases.

## Consequences

- Every tenant-owned table must include explicit cabinet ownership.
- RLS will be added as defence in depth in the tenancy milestone.
- Schema changes require migrations and documented rollout/rollback notes.
