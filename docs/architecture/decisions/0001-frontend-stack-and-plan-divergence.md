# ADR 0001 — Frontend stack and divergence from the master plan

- Status: Accepted
- Date: 2026-07-29

## Context

`MASTER_IMPLEMENTATION_PLAN.md` specifies a production architecture: a pnpm +
Turborepo monorepo with a Next.js (App Router) web app, a NestJS modular
monolith API, PostgreSQL/Prisma, Redis/BullMQ, OIDC authentication, and
S3-compatible storage.

The repository as it exists today is a single-package **frontend-only
prototype** generated with Lovable. It has no backend, database,
authentication, or file storage. Its purpose is to validate the product's
information architecture, bilingual (French/Arabic) experience, and core
screen flows against fictional mock data.

The actual stack is:

- Vite as the build tool and dev server
- TanStack Start + TanStack Router (file-based routes in `src/routes/`)
- React 19, TypeScript in strict mode
- Tailwind CSS v4 with shadcn/ui source components over Radix primitives
- TanStack Query, React Hook Form + Zod, `sonner`, `date-fns`, `lucide-react`,
  `cmdk`
- A custom in-repo i18n helper (`src/lib/i18n.tsx`), not `next-intl`
- `bun` as the package manager

## Decision

Continue building the prototype on its existing Vite + TanStack stack for the
frontend-validation phase. Do **not** migrate to Next.js/NestJS as part of
this phase. Record the divergence explicitly rather than silently deviating
from the master plan.

## Consequences

- The plan's milestone tracker (M0–M10) does not map one-to-one onto this
  repository; the tracker describes the intended production system, not the
  prototype.
- No feature here provides real authorization, tenancy, or persistence.
  Frontend hiding is **not** security; this is stated wherever access modes or
  restricted dossiers appear in the UI.
- Adopting the production architecture later is a deliberate, separate
  migration: it would introduce the monorepo, the NestJS API, PostgreSQL, and
  OIDC as described in the plan. Screen flows and the message catalogues built
  here are intended to carry forward.
- Where the plan and this prototype conflict, the plan and `AGENTS.md` remain
  authoritative for the eventual production build; the stricter rule wins.
