# DEFAA (دفاع) — Version 1.0 Delivery Roadmap

**نظام إدارة مكتب المحاماة** — Moroccan Law Firm Management System.

This document synthesizes the codebase analysis, current architectural status, and actionable roadmap required to deliver the first production version (v1.0 / First-Client Delivery) of DEFAA to a Moroccan law firm.

---

## 1. Executive Summary & Codebase Health Check

DEFAA is an internal digital operating system tailored strictly for Moroccan law firms (lawyers and authorized assistants). It is Arabic-only, RTL by construction, and strictly internal (no client portal, no public tracking, no marketplace as mandated by `AGENTS.md` §1.1).

### Automated Health Verification

- **Build**: `turbo build` passes cleanly across all 11 packages in the monorepo.
- **Typecheck**: `turbo typecheck` passes with zero errors (`tsc --noEmit`).
- **Test Suite**: Over 600 tests pass (313 web tests, 274 API unit tests, contracts, and database RLS integration tests).
- **Security Audit**: `pnpm audit --audit-level high` reports **0 known vulnerabilities**.
- **Stack**: NestJS modular monolith (`apps/api`), TanStack Start + React 19 (`apps/web`), PostgreSQL 16 with forced Row-Level Security (`packages/database`), Redis, MinIO (S3), ClamAV malware scanning, Caddy reverse proxy with automatic TLS, and offline cryptographic licensing (`DEFAA1`).

---

## 2. Scope Definition for Version 1.0

Per `docs/runbooks/first-client-delivery.md` and `docs/product/features.md`, Version 1.0 is intended for single-host production deployment at a real Moroccan law firm.

### What is Delivered in v1.0:

1. **Identity & Authorization**: Email/password authentication, role presets, per-dossier access rules (explicit `ALLOW`/`DENY`), and PostgreSQL RLS tenant isolation.
2. **Clients & Parties** (ADR 0009): Representation relationship (`الموكل`) kept strictly separated from dispute parties (`الأطراف`).
3. **Dossiers (`الملفات`)**: Categorization, procedural stages, tribunal references, one-minute summary, and explicit next legal action.
4. **Hearings (`الجلسات`) & Calendar**: Scheduling, calendar week view, and outcome recording (`POST /hearings/:id/result`) with mandatory follow-up and next action.
5. **Deadlines (`الآجال`) & Tasks**: Rescheduling with reason, two-person verification (`deadline.verify`), completion, urgency tracking, and SMTP reminders via `apps/worker`.
6. **Documents (`الوثائق`)**: ClamAV fail-closed scanning, S3 storage, non-destructive versioning, and status progression (`DRAFT` → `REVIEWED` → `APPROVED` → `SUBMITTED`).
7. **Procedural Requests (`طلبات التبليغ والتنفيذ`)**: Generating versioned notification and executory copy requests with A4 RTL preview, Amiri font PDF and DOCX exports (`docs/features/procedural-documents.md`).
8. **Invoicing & Fees (`المصاريف والأتعاب`)**: Auto-sequenced invoice numbering, optional 20% TVA, partial payments, remaining balance calculation, and audited PDF exports.
9. **Offline Licensing**: Cryptographic `DEFAA1` license issuance and verification with read-only grace period on expiration (`docs/runbooks/licensing.md`).

### Explicitly Deferred (Do NOT Build for v1.0):

- **External Client Portal / Public Case Tracker**: Strictly prohibited by `AGENTS.md` §1.1.
- **Freeform Legal Research / AI Legal Advice**: Keep `LEGAL_RESEARCH_ENABLED=false` or limited to exact-article lookup. The 8 Moroccan legal codes in `legal-data/legislation/` are currently marked `IMPORTED_UNVERIFIED` and must not be sold as verified counsel without prior legal proofreading (`docs/runbooks/deployment.md`).
- **Rich Legal Template Editor & Custom Reporting**: Procedural copy requests cover the primary court registry needs for v1.0; general report builders and an archive browser belong in v1.1.

---

## 3. Action Plan to Deliver Version 1.0

```mermaid
flowchart LR
    A["1. Wire Missing UI Controls"] --> B["2. Repository & Code Gates"]
    B --> C["3. Production Stack & Deployment"]
    C --> D["4. Cabinet Acceptance Rehearsal"]
```

### Phase 1: Incomplete UI Wiring Gaps — [COMPLETED]

The remaining UI wiring gaps have been implemented and verified with dedicated test suites:

1. **Case-Party Row Actions in Dossier** (Completed):
   - Implemented `updateDossierParty` and `unlinkDossierParty` in `apps/web/src/lib/api/parties.ts`.
   - Wired row-level editing (`EditCasePartyDialog`) and unlinking (`UnlinkCasePartyDialog`) in `apps/web/src/components/case-parties-panel.tsx`.
   - Added confirmation dialog explicitly explaining that unlinking ends representation in the matter while keeping the party record intact.
   - Added unit test coverage in `apps/web/src/components/case-parties-panel.test.tsx`.
2. **Dossier Assignment UI** (Completed):
   - Implemented `listDossierAssignments`, `assignDossierMember`, and `unassignDossierMember` in `apps/web/src/lib/api/dossiers.ts`.
   - Created `apps/web/src/components/dossier-assignments-panel.tsx` to display assigned members, role presets, and assignment/unassignment actions gated on `dossier.assign`.
   - Replaced placeholder panel in `apps/web/src/routes/dossiers.$id.tsx` with `DossierAssignmentsPanel`.
   - Added test suite in `apps/web/src/components/dossier-assignments-panel.test.tsx`.
3. **License Expiry Alert Banner** (Verified):
   - Active in `apps/web/src/components/app-layout.tsx` via `LicenseBanner` (`apps/web/src/components/license-panel.tsx`), alerting when a license is expiring or in read-only mode.

---

### Phase 2: Repository Gate & Code Cleanliness — [COMPLETED]

1. **Prettier formatting** (Completed): `pnpm run check` passes end to end —
   `format:check`, `lint` (0 errors), `typecheck`, unit and contract tests,
   `legal:fetch:test`, and the production builds.
2. **E2E Acceptance Suite** (Completed): run against a dedicated migrated
   `dossier_calm_e2e` database with the compiled API — 5 tests passed, covering
   signup, the session cookie across a reload, sign-out and sign-in, a refused
   password, dossier creation through the list to its own page, and the
   cross-cabinet boundary answering `404`.
3. **Database dump/restore round trip** (Completed, local): a `pg_dump -Fc` of
   the e2e database, restored into a separate database with a cleaning
   single-transaction `pg_restore`, reproduced identical row counts and
   identical forced-RLS coverage (33 tables, 41 policies). This
   exercises the mechanism the backup scripts use; it is **not** the delivery
   gate's rehearsal, which requires the target host and the off-host encrypted
   copy (Phase 3).
4. **Reconcile Git State**: finalize changes on `chore/render-free-preview`,
   merge to `main`, and tag the release (e.g., `v1.0.0`).

---

### Phase 3: Deployment & Operational Readiness Gate

Follow `docs/runbooks/deployment.md` on the target production single-host server:

1. **Host Configuration (`infra/docker/docker-compose.prod.yml`)**:
   - Configure public DNS pointing to the host; Caddy manages automatic TLS.
   - Prepare `.env.production` (`chmod 600`) with strong random secrets (`openssl rand -base64 48`): `SESSION_SECRET`, `POSTGRES_PASSWORD`, `MINIO_ROOT_PASSWORD`.
   - Configure production `SMTP_URL` and `SMTP_FROM` for deadline notifications.
   - Ensure ClamAV container boots and uploads fail closed if ClamAV is unreachable.
2. **Issue the First License Key** (`docs/runbooks/licensing.md`):
   - Generate issuer keys offline on an operator machine:
     ```sh
     pnpm license keygen --directory /secure/licence-issuer
     ```
   - Inject `issuer.license-public.txt` into `LICENSE_PUBLIC_KEY_BASE64` and set `LICENSE_ENFORCEMENT_ENABLED=true`.
   - Onboard the cabinet owner, obtain the cabinet UUID from `/parametres`, and issue a signed key:
     ```sh
     pnpm license issue --private-key /secure/licence-issuer/issuer.license-private.pem --cabinet <CABINET_UUID> --expires 2027-09-22T00:00:00Z --output cabinet.license
     ```
   - Verify the file offline before it leaves the operator machine, and produce
     the gate's rejection evidence with the same command rather than by pasting
     a bad licence into a running cabinet:
     ```sh
     pnpm license verify --license cabinet.license --public-key /secure/licence-issuer/issuer.license-public.txt --cabinet <CABINET_UUID>
     ```
     An altered copy, a foreign cabinet identifier, and a different issuer's
     public key must each print `REJECTED` — all three were confirmed against
     the tooling.
   - Activate the license in the UI and confirm write access is unlocked.
3. **Backup & Restore Rehearsal**:
   - Execute the paired backup script (`backup-pair.sh`) creating the synchronized PostgreSQL dump + MinIO document snapshot.
   - Perform a full restore drill into an isolated environment and verify document integrity.
   - The PostgreSQL half of this mechanism was exercised locally (Phase 2), but
     the paired snapshot, the encrypted off-host copy, and the measured recovery
     duration can only be produced on the target host.
4. **Alert Monitoring**:
   - Enable the systemd health-check timer monitoring container health, readiness, backup freshness, disk space, and license expiration.
5. **Record the evidence**:
   - Fill `docs/runbooks/delivery-evidence-log.md` as each item is done. An
     unfilled row means the item was not done.

---

### Phase 4: Acceptance Walkthrough with Moroccan Fictional Data

Before handing credentials to the law firm, run through the rehearsal checklist in `docs/runbooks/first-client-delivery.md`:

| #   | Step                        | Actions & Verification                                                                                                                           |
| --- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **Onboarding**              | Register firm owner account; verify Arabic RTL formatting, session persistence, and logout/login.                                                |
| 2   | **Client & Dossiers**       | Create 1 client, attach 2 dossiers with tribunal references, assign client roles (مدعٍ / مدعى عليه), and link adverse parties.                   |
| 3   | **Hearings & Outcomes**     | Schedule a hearing, record outcome (`POST /hearings/:id/result`), check that next sitting and next action update atomically.                     |
| 4   | **Deadlines**               | Create a deadline, verify it with a 2nd user (`deadline.verify`), reschedule with reason, and mark complete. Verify overdue visibility.          |
| 5   | **Documents & Scanning**    | Upload PDF/DOCX; verify ClamAV scanning, advance status (`DRAFT` → `REVIEWED` → `APPROVED` → `SUBMITTED`), test version replacement.             |
| 6   | **Procedural Requests**     | Generate a `طلب سحب نسخة تنفيذية` and download the verified A4 Arabic PDF and Word files.                                                        |
| 7   | **Finances**                | Generate an auto-numbered invoice, apply 20% TVA option, record a partial installment payment, download invoice PDF.                             |
| 8   | **Permissions & Isolation** | Create an assistant account, grant access to Dossier A, explicitly deny Dossier B, and verify Dossier B never leaks in search, lists, or counts. |

---

### Phase 5: Commercial & Data-Protection Prerequisites

None of these is a software step, and none can be inferred from a passing test
suite. They are detailed in `docs/product/delivery-agreement.md`:

- Written scope and exclusions — no client portal, no legal advice, no template
  editor or report builder, no high availability, no automatic cabinet export.
- Licence term, price, renewal notice, and what expiry does (reads continue,
  writes stop; data is never withheld over a billing dispute).
- Support channel, hours, severities (`docs/security/incident-response.md`), and
  what the cabinet does during an outage.
- Off-host backup ownership, location, retention, and who holds the key.
- The cabinet's CNDP declaration under loi 09-08, and a signed processing
  agreement between cabinet and operator.
- Termination: the cabinet's complete encrypted copy, and destruction terms.

---

## 4. Verification Cheatsheet

```sh
pnpm format:check     # Verify code style
pnpm lint             # ESLint checks across apps and packages
pnpm typecheck        # TypeScript validation across all workspaces
pnpm test             # Unit and contract tests
pnpm test:e2e         # End-to-end browser tests
pnpm build            # Production builds for web, api, and worker
```
