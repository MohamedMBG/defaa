# ADR 0005 - OIDC Authentication

- Status: Accepted
- Date: 2026-07-29

## Context

Law firm data is confidential. Authentication must be provider-independent and
support secure sessions, logout, revocation, and MFA-ready configuration.

## Decision

Use OpenID Connect. Keycloak is the local development provider, while the
production provider remains configurable and must be approved before launch.

## Alternatives Considered

- Custom password storage: rejected because it increases security risk and
  operational responsibility.
- Hard-coded provider integration: rejected because production provider choice
  is not confirmed.

## Consequences

- Local infrastructure includes Keycloak.
- Milestone 1 must implement session handling, tenant membership checks, access
  versioning, and revocation.
