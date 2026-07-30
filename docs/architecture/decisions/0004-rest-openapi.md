# ADR 0004 - REST And OpenAPI

- Status: Accepted
- Date: 2026-07-29

## Context

The product needs predictable API contracts, permission documentation, and
stable resource semantics for web, tests, and future integrations.

## Decision

Expose versioned REST endpoints under `/api/v1` and generate or maintain
OpenAPI documentation for product endpoints. Request and response schemas must
be validated at trust boundaries.

## Alternatives Considered

- GraphQL: rejected for Release 1 because it adds authorization and query
  complexity without a current need.
- Unversioned ad hoc endpoints: rejected because they make compatibility and
  review harder.

## Consequences

- Resource names, pagination, filtering, errors, idempotency, and permissions
  must be consistent.
- OpenAPI coverage becomes part of endpoint definition of done.
