# API Documentation

The API is a NestJS REST service. API routes are versioned under `/api/v1`.

## Current Endpoints

| Method | Path                   | Purpose                  |
| ------ | ---------------------- | ------------------------ |
| GET    | `/api/v1/health/live`  | Process liveness         |
| GET    | `/api/v1/health/ready` | Dependency readiness     |
| GET    | `/api/v1/version`      | Service version metadata |

## Error Shape

Feature endpoints must use the standard problem-details shape from
`MASTER_IMPLEMENTATION_PLAN.md`. The current health endpoints return simple
status payloads only.

## Permissions

No authenticated product endpoint exists yet. Milestone 1 must add server-side
authentication, tenant context, RBAC, dossier access checks, and denial tests
before any real data endpoint is exposed.
