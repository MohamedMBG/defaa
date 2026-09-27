# Delivery evidence log

`docs/runbooks/first-client-delivery.md` is the gate. This is the record that
the gate was actually walked, on a named environment, by a named operator.
Copy this file per installation, fill it in as each item is done, and keep the
filled copy with the signed agreement. An unfilled row means the item was not
done; it never means the item was fine.

Rules that make the record worth keeping: fictional data only, evidence
referenced by identifier rather than pasted content, and no row marked from a
local run when the row concerns the target host.

## Installation

| Field                | Value |
| -------------------- | ----- |
| Cabinet              |       |
| Cabinet identifier   |       |
| Release commit / tag |       |
| Host and DNS name    |       |
| Operator             |       |
| Date started         |       |
| Date accepted        |       |

## Repository gate

| #   | Item                                                                        | Evidence      | Date | By  |
| --- | --------------------------------------------------------------------------- | ------------- | ---- | --- |
| R1  | Release reviewed and committed on a dedicated branch; local work reconciled | commit        |      |     |
| R2  | `pnpm run check` passed                                                     | output        |      |     |
| R3  | `pnpm audit --audit-level high` clean                                       | output        |      |     |
| R4  | Database integration tests passed against an isolated migrated database     | output        |      |     |
| R5  | `pnpm test:e2e` passed against a second dedicated database                  | output        |      |     |
| R6  | Licence migration and authorization/audit changes reviewed explicitly       | reviewer      |      |     |
| R7  | API, worker, and web production images built                                | image digests |      |     |
| R8  | Migrations applied to a fresh database and to a copy of the previous schema | output        |      |     |

## Deployment gate

| #   | Item                                                                                                               | Evidence                  | Date | By  |
| --- | ------------------------------------------------------------------------------------------------------------------ | ------------------------- | ---- | --- |
| D1  | DNS resolves to the host; Caddy issued a certificate; readiness verified externally over HTTPS                     | URL and response          |      |     |
| D2  | `.env.production` present, `chmod 600`, every secret unique and randomly generated                                 | host check                |      |     |
| D3  | Document object storage private; bucket initialised before the API started                                         | host check                |      |     |
| D4  | ClamAV reachable; an upload refuses while it is stopped (fail-closed proven, not assumed)                          | audit entry               |      |     |
| D5  | Production SMTP configured; a fictional deadline reminder was actually delivered, with correct Moroccan local time | message id                |      |     |
| D6  | Licence issued, verified offline with `pnpm license verify`, activated; writes unlocked                            | licence id                |      |     |
| D7  | An altered licence, a foreign-cabinet licence, and a foreign issuer key each rejected                              | three `REJECTED` outputs  |      |     |
| D8  | Paired backup taken; encrypted copy placed off-host                                                                | backup stamp, destination |      |     |
| D9  | Both halves restored into an isolated host from the same stamp; document bytes and dossier relations verified      | notes                     |      |     |
| D10 | Recovery duration measured                                                                                         | duration                  |      |     |
| D11 | Health-check and backup timers enabled; alerts routed and seen by a person                                         | alert sample              |      |     |

## Cabinet acceptance

All with fictional data.

| #   | Item                                                                                                                                                 | Evidence            | Date | By  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ---- | --- |
| A1  | Owner onboarded; Arabic RTL correct; session survives reload; logout and sign-in work                                                                | notes               |      |     |
| A2  | One client with two dossiers, independently searchable; next action and chronological history correct                                                | dossier ids         |      |     |
| A3  | Hearing scheduled, outcome recorded, rescheduled; prior date, audit event, and follow-up all present                                                 | hearing id          |      |     |
| A4  | Deadline created, verified by a second user, rescheduled with reason, completed; overdue visible; dismissing a notification does not complete it     | deadline id         |      |     |
| A5  | Document uploaded, approved, submitted; a second version uploaded and the submitted version survives                                                 | document id         |      |     |
| A6  | Upload safely refused while scanning unavailable                                                                                                     | audit entry         |      |     |
| A7  | Notification and enforcement copy requests generated; Arabic A4 PDF and Word downloaded and read                                                     | request ids         |      |     |
| A8  | Invoice numbered automatically, TVA option applied, partial payment recorded, PDF downloaded                                                         | invoice number      |      |     |
| A9  | Assistant granted Dossier A and denied Dossier B; B absent from direct API calls, search, counts, and downloads                                      | notes               |      |     |
| A10 | Same isolation verified across a second cabinet                                                                                                      | notes               |      |     |
| A11 | Arabic RTL verified on desktop and a narrow mobile viewport; keyboard focus, empty/error/retry states, and a renewal failure preserving entered text | notes               |      |     |
| A12 | Support, renewal, incident, and outage-continuity arrangements agreed with the cabinet                                                               | agreement reference |      |     |

## Commercial and data-protection prerequisites

From `docs/product/delivery-agreement.md`. None of these is a software step.

| #   | Item                                                                  | Evidence              | Date | By  |
| --- | --------------------------------------------------------------------- | --------------------- | ---- | --- |
| C1  | Scope and exclusions written into the agreement                       | agreement reference   |      |     |
| C2  | Legal answering disabled, and not demonstrated as delivered           | config value          |      |     |
| C3  | Licence term, price, renewal notice, and expiry behaviour agreed      | agreement reference   |      |     |
| C4  | Off-host backup ownership, location, retention, and key holder agreed | agreement reference   |      |     |
| C5  | Cabinet's CNDP declaration covers this processing                     | declaration reference |      |     |
| C6  | Processing agreement signed between cabinet and operator              | agreement reference   |      |     |
| C7  | Termination export and destruction terms agreed                       | agreement reference   |      |     |

## Outstanding at acceptance

Anything not done, with the reason and the date it will be. An empty section is
a claim that nothing was outstanding; leave it empty only if that is true.
