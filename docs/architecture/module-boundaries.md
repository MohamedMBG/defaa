# API Module Boundaries

## Purpose

The API is a modular monolith. Each business capability owns its controllers,
services, and Nest registration. `AppModule` is only the composition root: it
must not directly register a feature controller or feature service.

This lets a change remain within its own area. A feature may depend only on a
module that explicitly exports the provider it needs; it must never reach into
another module's private provider list or depend on `AppModule` as a service
locator.

## Implemented modules

| Module               | Owns                                                               | Explicit dependencies |
| -------------------- | ------------------------------------------------------------------ | --------------------- |
| `CoreModule`         | Prisma tenant transactions and append-only audit writes            | None                  |
| `SecurityModule`     | Global permission guard and session/OIDC configuration             | None                  |
| `HealthModule`       | Liveness, readiness, and version endpoints                         | None                  |
| `TeamModule`         | Members, grants, and invitations                                   | Core, Security        |
| `AuthModule`         | Sessions, native/OIDC login, and request authentication middleware | Core, Security, Team  |
| `DossierModule`      | Dossiers, assignments, access rules, and dossier access resolver   | Core                  |
| `PartyModule`        | Reusable parties and links to dossier parties                      | Core, Dossier         |
| `ClientModule`       | Client relationships and accessible client dossiers                | Core, Dossier         |
| `HearingModule`      | Hearings and recorded outcomes                                     | Core, Dossier         |
| `DeadlineModule`     | Safety-critical deadlines and their state changes                  | Core, Dossier         |
| `TaskModule`         | Dossier tasks                                                      | Core, Dossier         |
| `DocumentModule`     | Document metadata, storage abstraction, and downloads              | Core, Dossier         |
| `FinanceModule`      | Invoices, payments, and sensitive invoice PDF exports              | Core                  |
| `ActivityModule`     | Dossier timeline and notes                                         | Core, Dossier         |
| `NotificationModule` | Member notification reads and read state                           | Core                  |
| `SettingsModule`     | Cabinet settings                                                   | Core                  |
| `AssistantModule`    | Authenticated, rate-limited Groq product-usage assistance          | Core                  |

`DossierAccessResolver` remains physically located under `parties/` for
backward-compatible imports, but is owned and exported by `DossierModule`.
Its relocation is deliberately deferred: moving it changes paths throughout
the codebase without improving the dependency boundary.

## Boundary rules

1. Add a controller and its service to the owning feature module, not
   `AppModule`.
2. Add dependencies through `imports` and `exports`; do not duplicate shared
   providers in feature modules.
3. `CoreModule` is infrastructure only. It must not import a legal-domain
   module.
4. Cross-dossier access is resolved only through `DossierModule`'s exported
   resolver, so no feature reimplements permission filtering or leaks a
   restricted dossier.
5. Authentication configuration and the global permission guard remain in
   `SecurityModule`; a new route still needs its own `@RequirePermission`.
6. A proposed module stays out of `AppModule` until it has validation,
   server-side authorization, tenant scoping, audit behaviour, tests, and
   documentation.

## Assistant module boundaries

`AssistantModule` provides `POST /api/v1/assistant/chat` to signed-in members
with `dossier.view`. It validates and bounds each message, rate-limits each
membership, writes an id-only audit event, and never receives dossier, client,
document, or user-supplied identity context. It keeps no conversation history.
The Groq key stays server-side. The model is configured with `GROQ_MODEL` and
defaults to `openai/gpt-oss-20b`.

This is product-usage assistance only: it cannot access legal records and must
not provide legal conclusions, deadline calculations, or case recommendations.
Legal retrieval and source-grounded legal assistance remain a separate feature.

## Verification

After changing module wiring, run:

```sh
pnpm --filter @dossier-calm/api typecheck
pnpm --filter @dossier-calm/api test
pnpm --filter @dossier-calm/api build
```

Then boot the API and call `GET /api/v1/health/live`; successful startup proves
that Nest can resolve the complete provider graph.
