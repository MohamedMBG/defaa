# First-client delivery gate

This is a release checklist, not a declaration that production has passed it.
Use fictional data for every rehearsal. Record the release commit, environment,
date, operator and evidence for each gate before accepting legal records —
`docs/runbooks/delivery-evidence-log.md` is the form for that record.

The gate is technical. The commercial and data-protection prerequisites of a
first install — scope and exclusions in writing, licence term, support and
outage continuity, off-host backup ownership, the cabinet's CNDP declaration,
the processing agreement, and termination terms — are in
`docs/product/delivery-agreement.md` and must be settled as well.

## Repository gate

- Review and commit the complete release on a dedicated branch. Existing local
  work must be reconciled; a clean test result alone does not constitute review.
- Run `pnpm run check`, `pnpm audit --audit-level high` and database integration
  tests against an isolated migrated pgvector/PostgreSQL 16 database.
- Run `pnpm test:e2e` against a second dedicated database (`apps/e2e/README.md`).
  It covers signup, the session cookie, logout/login and cross-cabinet isolation
  through the browser; it does not cover uploads, reminders or licensing.
- Review the licence migration and authorization/audit changes explicitly.
- Build API, worker and web production images. CI builds each image on PRs.
- Apply all migrations to a fresh database and a backup of the previous schema.
  The CI database includes pgvector because legal-knowledge migrations need it.

## Deployment gate

- Use the deployment runbook to configure a real DNS name, TLS, unique secrets,
  production SMTP, private storage and malware scanning. Production Compose
  enables native sessions and initializes the private document bucket before
  the API starts. Only Caddy may publish ports.
- Issue and activate the first cabinet licence using the licensing runbook.
  Confirm the purchased expiry and verify that an altered/foreign key fails.
- Verify readiness externally over HTTPS and collect alerts for process failure,
  failed reminders, backup failure, low disk space and impending licence expiry.
- Send a fictional deadline reminder through the configured relay and verify
  actual delivery, including timezone formatting and retry behavior.
- Back up the database **and** document storage to encrypted off-host storage.
  Restore both into an isolated host and verify that document bytes and dossier
  relations survive. Retain evidence of this rehearsal and recovery duration.

## Cabinet acceptance

- Create one fictional client with two dossiers and independently searchable
  identities/references. Confirm next action and chronological history.
- Upload a document; approve/submit a version; upload another version and confirm
  the earlier submitted version survives. Test safe rejection while scanning is
  unavailable, using no real legal documents.
- Record and reschedule a hearing; verify prior date, audit event and follow-up.
- Create, reschedule and complete a deadline; verify overdue visibility, history,
  responsible user and that dismissing a notification does not complete it.
- Assign an assistant functional permissions and access to one dossier while
  denying another. Verify direct API calls, search, counts and downloads do not
  reveal the denied dossier. Repeat with another cabinet.
- Rehearse notification/enforcement files and any financial workflow included
  in the contracted first release, including sensitive export permissions.
- Verify Arabic/RTL on desktop and a narrow mobile viewport, keyboard focus,
  empty/error/retry states, and a renewal failure that preserves entered text.
- Agree how staff contact support, renew the licence, report incidents and keep
  working during outages. Expiry blocks writes; renewal must precede legal work.

## Scope and outstanding evidence

Legal templates, full reporting and a dedicated archive experience remain
outside the implemented first-release feature set. Optional legal assistance
must stay disabled unless its corpus, retrieval and source grounding have been
accepted separately. Do not sell deferred capabilities as delivered.

The single-host stack has no high availability. An off-host restore rehearsal,
live DNS/TLS verification, SMTP delivery and alert routing are required on the
target environment. A local build or unit test cannot prove these. No real
deployment or first-client acceptance is recorded by this checklist.
