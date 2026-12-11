<p align="center">
  <img src="logo_neavy.png" alt="DEFAA" width="320">
</p>

<h1 align="center">DEFAA · نظام إدارة مكتب المحاماة</h1>

<p align="center">
  An Arabic-first management system for Moroccan law firms: case files, hearings,
  deadlines, documents and finance in one place.
</p>

<p align="center">
  <a href="https://github.com/MohamedMBG/defaa/actions/workflows/ci.yml"><img src="https://github.com/MohamedMBG/defaa/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
</p>

> **Status:** active development, pre-release.

## Overview

DEFAA is internal software for a law firm. The lawyer or firm administrator and
the assistants they create are its only users: there is no client portal, public
case tracking or lawyer directory. The interface is Arabic and fully
right-to-left.

The product goals:

- Open the system and know immediately what needs attention.
- Open a case file and understand it in one minute.
- Record an event once and let the system organise the follow-up.

## Features

- **Case files:** clients, parties, assignments, court details and restricted
  files
- **Agenda:** hearings, deadlines, tasks, calendar and dashboard
- **Documents:** uploads scanned for malware, with audited attachments
- **Procedures:** notification and enforcement files, with Arabic PDF and
  Word-compatible exports
- **Office:** finance, team management and custom roles
- **Reminders:** deadline reminders by email
- **Legal knowledge base:** Moroccan legislation with a search assistant. The
  texts were extracted from official PDFs and are not yet verified article by
  article, so they are not legal advice.

## Architecture

```mermaid
flowchart LR
  User[Browser] --> Web["apps/web<br/>TanStack Start"]
  Web --> API["apps/api<br/>NestJS"]
  API --> DB[("PostgreSQL<br/>row-level security")]
  API --> Files[("S3-compatible<br/>storage")]
  API --> AV[ClamAV]
  Worker["apps/worker"] --> DB
  Worker --> Mail[SMTP]
```

| Layer          | Technology                                             |
| -------------- | ------------------------------------------------------ |
| Web            | React 19, TypeScript, TanStack Start, Tailwind CSS 4   |
| API            | NestJS 11 modular monolith                             |
| Data           | PostgreSQL 16, Prisma 6, forward-only migrations       |
| Documents      | S3-compatible storage (MinIO locally), ClamAV          |
| Authentication | Email and password sessions, optional OIDC (Keycloak)  |
| Tooling        | pnpm workspaces, Turborepo, Vitest, Playwright, Docker |

## Security

- Firms are isolated with forced PostgreSQL row-level security, covered by
  database-backed tests.
- Permissions are checked in the API, per firm and per case file.
- Sensitive actions are recorded as audit events.
- Uploads are scanned before storage. Production configuration refuses to start
  without a scanner.

## Getting started

Requirements: Node.js `24.15.0`, pnpm `10.33.1` and Docker with Compose.

```sh
pnpm install
cp .env.example .env
pnpm db:generate
pnpm dev
```

`pnpm dev` starts the Docker Compose services, waits for them to be healthy and
then boots the web app, API and worker. `.env.example` holds local placeholder
values only. Use fictional data in development.

| Command           | Purpose                                   |
| ----------------- | ----------------------------------------- |
| `pnpm dev`        | Start infrastructure and all apps         |
| `pnpm test`       | Unit and integration tests                |
| `pnpm test:e2e`   | Playwright browser tests                  |
| `pnpm run check`  | Format, lint, type check, tests and build |
| `pnpm infra:down` | Stop the local services                   |

Before the first browser test run, install the browser with
`pnpm --filter @defaa/e2e e2e:install`.

## Continuous integration

GitHub Actions checks every pull request: formatting, lint, types, unit tests,
build, Playwright browser tests, migration schema validation, dependency audit
and container image builds. Images are published to GitHub Container Registry
from `main` and version tags.

## Project structure

```text
apps/
  web/       Arabic right-to-left web application
  api/       NestJS API
  worker/    Background jobs
  e2e/       Playwright tests
packages/    Configuration, contracts, database, i18n, observability, testing, UI
infra/       Docker images, Compose stacks and operations scripts
docs/        Architecture, API, security, testing and runbooks
```

## Documentation

- [Architecture overview](docs/architecture/overview.md)
- [Architecture decisions](docs/architecture/decisions)
- [Domain model](docs/product/domain-model.md)
- [Permissions](docs/security/permissions.md)
- [Testing strategy](docs/testing/strategy.md)
- [Deployment](docs/runbooks/deployment.md)
- [Contributor guide](AGENTS.md)

## License

Copyright © 2026. All rights reserved. No open-source license is granted.
