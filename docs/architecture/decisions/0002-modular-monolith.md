# ADR 0002 - Modular Monolith

- Status: Accepted
- Date: 2026-07-29

## Context

The system must enforce confidentiality, cabinet isolation, auditability, and
safe legal workflows without introducing operational complexity before it is
needed.

## Decision

Use a TypeScript modular monolith. The NestJS API owns product modules behind
explicit service boundaries. Controllers must not contain domain rules, and
Prisma records must not leak directly into web or API contracts.

## Alternatives Considered

- Microservices: rejected for Release 1 because the operational burden is not
  justified by current scale.
- Frontend-only persistence: rejected because it cannot enforce security,
  tenancy, audit, or legal-date safety.

## Consequences

- Product capability boundaries are visible in code and documentation.
- Cross-module calls stay in-process until measured needs justify separation.
- Future extraction remains possible when interfaces and ownership are kept
  explicit.
