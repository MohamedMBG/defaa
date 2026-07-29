# Testing Strategy

Current bootstrap coverage:

- Environment validation unit tests in `packages/config`.
- Logging redaction unit tests in `packages/observability`.
- API controller-level liveness smoke test in `apps/api`.
- Existing i18n parity tests in `apps/web`.
- Prisma schema validation in `packages/database`.

The next Milestone 0 quality slice should add HTTP-level API smoke coverage,
Playwright, Testcontainers, k6, and Storybook wiring. Milestone 1 must add
integration and security tests for authentication, tenant isolation, permission
denial, session revocation, and restricted dossier discovery.
