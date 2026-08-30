# ADR 0014: Native authentication and owner onboarding

## Context

Requiring Docker and Keycloak makes first use unsuitable for a law firm. The
application already has a signed session cookie, a database session store, and
server-side membership authorization.

## Decision

Add native email/password registration and sign-in on top of that session store.
The first registration creates one cabinet, an ACTIVE OWNER membership, and an
explicit grant for every current functional permission in one transaction.
Passwords use salted scrypt hashes and are never returned or logged. OIDC stays
available only when all OIDC settings are supplied, for legacy deployments.
Invitations may be accepted through a pending invitation id in the onboarding
link; the invited email must match after normalization.

## Consequences

The API can run without Keycloak. SMTP is optional in local development and,
when configured, invitation creation sends an Arabic join link. Password reset,
email verification, and multi-cabinet selection remain follow-up work.
