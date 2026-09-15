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

| Module                     | Owns                                                                                            | Explicit dependencies                   |
| -------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------- |
| `CoreModule`               | Prisma tenant transactions and append-only audit writes                                         | None                                    |
| `SecurityModule`           | Global permission guard and session/OIDC configuration                                          | None                                    |
| `HealthModule`             | Liveness, readiness, and version endpoints                                                      | None                                    |
| `TeamModule`               | Members, grants, and invitations                                                                | Core, Security                          |
| `AuthModule`               | Sessions, native/OIDC login, and request authentication middleware                              | Core, Security, Team                    |
| `DossierModule`            | Dossiers, assignments, access rules, and dossier access resolver                                | Core                                    |
| `PartyModule`              | Reusable parties and links to dossier parties                                                   | Core, Dossier                           |
| `ClientModule`             | Client relationships and accessible client dossiers                                             | Core, Dossier                           |
| `HearingModule`            | Hearings and recorded outcomes                                                                  | Core, Dossier                           |
| `DeadlineModule`           | Safety-critical deadlines and their state changes                                               | Core, Dossier                           |
| `TaskModule`               | Dossier tasks                                                                                   | Core, Dossier                           |
| `DocumentModule`           | Document metadata, storage abstraction, and downloads                                           | Core, Dossier                           |
| `ProceduralDocumentModule` | Versioned Arabic legal-request templates, deterministic rendering, exports, and dossier history | Core, Dossier, Document, LegalKnowledge |
| `FinanceModule`            | Invoices, payments, and sensitive invoice PDF exports                                           | Core                                    |
| `ActivityModule`           | Dossier timeline and notes                                                                      | Core, Dossier                           |
| `NotificationModule`       | Member notification reads and read state                                                        | Core                                    |
| `SettingsModule`           | Cabinet settings                                                                                | Core                                    |
| `AssistantModule`          | Authenticated, rate-limited product-usage guidance                                              | Core                                    |
| `LegalKnowledgeModule`     | The Moroccan legal corpus, its retrieval pipeline, and grounded answering                       | Core                                    |

`DossierAccessResolver` remains physically located under `parties/` for
backward-compatible imports, but is owned and exported by `DossierModule`.
Its relocation is deliberately deferred: moving it changes paths throughout
the codebase without improving the dependency boundary.

`ProceduralDocumentModule` keeps approved wording in a code-controlled,
versioned registry and stores each rendered request in `ProceduralDocument`.
It consumes `DocumentModule` only for optional PDF filing into the dossier and
`LegalKnowledgeModule` only to resolve the registry's stored article citations;
it never asks the model to compose the request text.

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

Product-use guidance cannot access legal records and must not provide legal
conclusions, deadline calculations, or case recommendations. Answering a
question about Moroccan law is a different capability with a different risk
profile and belongs to `LegalKnowledgeModule`; `AssistantModule` must not grow a
second, ungrounded path back.

## Legal knowledge module boundaries

`LegalKnowledgeModule` provides `POST /api/v1/legal/ask` and
`GET /api/v1/legal/codes` to signed-in members with `dossier.view`. It depends
on `CoreModule` for tenant transactions and audit writes, and on nothing else:
it reads no dossier, client, or document. Shared legislation is reference data
with no cabinet; a firm's own legal material stays inside this module's corpus
rather than being pulled from the case record, and row-level security — not an
application filter — keeps the two apart.

The database is the source of truth for Moroccan law. Groq receives only the
passages retrieval selected, labelled with opaque `SOURCE_n` handles, and may
cite nothing else; the backend resolves those handles to stored rows after the
model has answered. The embedding provider and the reranker are bound to
injection tokens so either can be replaced without changing the pipeline.

Ingestion is a command, not an endpoint: it writes the corpus every cabinet is
answered from, so it runs out of band as the migration role. See
`docs/architecture/moroccan-legal-knowledge-base.md` and ADR 0016.

## Verification

After changing module wiring, run:

```sh
pnpm --filter @defaa/api typecheck
pnpm --filter @defaa/api test
pnpm --filter @defaa/api build
```

Then boot the API and call `GET /api/v1/health/live`; successful startup proves
that Nest can resolve the complete provider graph.
