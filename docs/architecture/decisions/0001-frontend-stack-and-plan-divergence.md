# ADR 0001 - Frontend Stack And Plan Divergence

- Status: Accepted
- Date: 2026-07-29

## Context

`MASTER_IMPLEMENTATION_PLAN.md` specifies a production architecture: a pnpm
Turborepo monorepo with a Next.js App Router web app, a NestJS modular monolith
API, PostgreSQL/Prisma, Redis/BullMQ, OIDC authentication, and S3-compatible
storage.

The repository began as a frontend-only prototype generated with Lovable. Its
purpose is to validate the product information architecture, bilingual
French/Arabic experience, and core screen flows against fictional mock data.

The prototype stack is:

- Vite as the build tool and dev server.
- TanStack Start and TanStack Router with file routes in `apps/web/src/routes/`.
- React 19 and TypeScript in strict mode.
- Tailwind CSS v4 with shadcn/ui source components over Radix primitives.
- TanStack Query, React Hook Form, Zod, sonner, date-fns, lucide-react, and cmdk.
- A custom in-repo i18n helper in `apps/web/src/lib/i18n.tsx`, not `next-intl`.

## Decision

Preserve the prototype on its existing Vite and TanStack stack for the
frontend-validation phase. Introduce the production repository foundation
around it as a pnpm/Turborepo workspace rather than forcing a frontend
framework migration inside the bootstrap slice.

## Consequences

- The web app still diverges from the plan's Next.js decision until a separate
  migration is approved.
- Prototype screens do not provide real authorization, tenancy, or persistence.
  Frontend hiding is not security; this is stated wherever access modes or
  restricted dossiers appear in the UI.
- The repository foundation now includes the monorepo, API, worker, database,
  and local infrastructure shells. Product modules still have to be implemented
  in milestone order.
- Where the plan and this prototype conflict, the plan and `AGENTS.md` remain
  authoritative for the eventual production build; the stricter rule wins.
