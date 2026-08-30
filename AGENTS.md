# AGENTS.md — Moroccan Law Firm Management System

This file is the operating contract for every human or AI contributor working in this repository. Follow it for all planning, implementation, review, documentation, database, UI, API, testing, and Git operations.

If a task conflicts with this file, stop and explain the conflict before changing code. Do not silently weaken these requirements.

## 1. Product Mission

Build the easiest, safest, and most fluid management system for Moroccan law firms.

The product identity is:

> **منصة متكاملة لإدارة مكتب المحاماة** — or simply **نظام إدارة مكتب المحاماة**.

The product is not merely a client list or document archive. It is a digital legal-office operating system that:

- tells each user what requires attention;
- protects hearings, deadlines, and appeal periods;
- gives every dossier a complete chronological memory;
- makes the next required legal action explicit;
- reduces repetitive administrative work;
- remains easy enough for lawyers and their authorised assistants to use with minimal training;
- serves Moroccan legal practice in Arabic;
- protects highly confidential legal and personal information.

The core product promise is:

> Open the system and immediately know what needs attention. Open a dossier and understand it in one minute. Record an event once and let the system organise the follow-up.

### 1.1 Scope — internal law-firm software only

This is an **internal law firm management system**. Its only users are:

- المحامون — lawyers and law-firm administrators;
- المساعدون المصرح لهم داخل مكتب المحاماة — assistants authorised inside the firm.

It is **not** a public legal platform. It is not built for clients, courts, bailiffs, opposing counsel, or the general public. Nobody outside the cabinet ever signs in.

Never design, plan, or implement:

- بوابة العميل — a client portal or any client-facing login;
- تتبع قضية عامة — public case tracking;
- التسجيل العام — public account creation is allowed only for an internal cabinet
  owner onboarding flow; it must create a cabinet and must not create a client
  portal or any client-facing account;
- البحث عن محام / تقييم المحامين — lawyer directory, search, or ratings;
- طلب استشارة / سوق الخدمات القانونية — consultation requests or a legal-services marketplace.

Every screen, workflow, label, dashboard metric, and feature must be designed around the daily operations of a Moroccan law firm. Do not expand into unrelated legal-industry features.

### 1.2 Guiding question

Evaluate every proposed feature from this perspective:

> "A Moroccan lawyer opens the system in the morning. What does the law firm need to manage today?"

If a feature does not serve the firm's own operations, it is out of scope.

### 1.3 Domain priority order

When sequencing work or resolving a trade-off, these come first, in this order:

1. الموكل — client
2. الملف — dossier
3. الجلسة — hearing
4. الوثيقة — document
5. التبليغ — notification file
6. التنفيذ — enforcement file
7. المهمة — task
8. الموعد — appointment
9. المصاريف والأتعاب — expenses and fees
10. المساعد والصلاحيات — assistants and permissions

## 2. Non-Negotiable Domain Model

The system must preserve this hierarchy:

```text
Cabinet
├── Lawyers and authorised assistants
├── Clients
│   └── Dossiers / affaires
│       ├── Parties and representatives
│       ├── Court and procedural information
│       ├── Hearings and legal actions
│       ├── Documents and versions
│       ├── Notification files (ملف التبليغ)
│       ├── Enforcement files (ملف التنفيذ)
│       ├── Deadlines, tasks, and reminders
│       ├── Appointments and notes
│       ├── Fees, payments, and expenses
│       └── Immutable activity timeline
├── Calendar
├── Legal templates
├── Reports
├── Archive
└── Administration and audit
```

A client may have many dossiers. Case-specific documents, hearings, deadlines, parties, procedural actions, and finances belong to a dossier, not directly to the client. Shared client identity documents may live on the client profile and be linked to relevant dossiers.

Never collapse the client and dossier concepts into one entity.

### Users — lawyer and assistants

The primary account belongs to the lawyer or the law-firm administrator. That account can create one or more assistant accounts inside the same cabinet.

Assistants do not share a single fixed role. Each assistant carries an explicit permission set, drawn from a functional vocabulary that must cover at least:

| Arabic | Capability |
| --- | --- |
| مشاهدة الموكلين | view clients |
| إضافة موكل | create a client |
| تعديل بيانات الموكل | update client details |
| الاطلاع على الملفات | view dossiers |
| إضافة ملف | create a dossier |
| تعديل ملف | update a dossier |
| رفع الوثائق | upload documents |
| إنشاء الوثائق | generate documents from templates |
| تحميل الوثائق | download documents |
| إدارة الجلسات | manage hearings |
| إدارة المواعيد | manage appointments |
| إدارة المهام | manage tasks |
| الاطلاع على ملف التبليغ | view a notification file |
| تعديل ملف التبليغ | edit a notification file |
| الاطلاع على ملف التنفيذ | view an enforcement file |
| تعديل ملف التنفيذ | edit an enforcement file |
| إدارة المصاريف | manage expenses |
| الاطلاع على الأتعاب | view fees |

Permissions are additionally scoped **per dossier**. An assistant may be allowed into الملف A and الملف B while being explicitly denied الملف C and الملف D.

These rules are authorisation, not presentation:

- Enforce every functional and per-dossier rule **server-side, on every request**. Hiding a control in the UI is never authorisation.
- An explicit deny always wins over a role preset, an assignment, an explicit allow, or a broad access mode.
- A denied dossier must not leak its existence through error codes, counts, search results, or dashboard metrics.
- Every permission or access-rule change is audited.

### Client

Support individuals and organisations. A client record may contain:

- name or company name;
- CIN, passport, ICE, RC, and other identifiers;
- contact details and address;
- preferred language;
- representatives or company contacts;
- confidential notes and identity documents;
- active, closed, and archived dossiers;
- communication and appointment history;
- consolidated financial position.

### Dossier / Affaire

Every dossier must support:

- a unique internal cabinet reference;
- an official tribunal reference;
- previous or related case references;
- title, category, procedural stage, and status;
- court, city, chamber, and relevant officials;
- assigned lawyer and responsible team members;
- client role and all involved parties;
- opening, hearing, judgment, appeal, enforcement, closure, and archive dates where relevant;
- an explicit next legal action;
- complete timeline and audit history.

Do not store important parties, courts, hearings, deadlines, or document sources as unstructured text when they should be searchable, reusable, or auditable records.

### Procedural actions

The model must be extensible and support, among others:

- requête introductive / المقال الافتتاحي;
- mémoire en réponse / المذكرة الجوابية;
- mémoire en réplique and additional submissions;
- evidence submission;
- expert report;
- hearing and postponement;
- deliberation and judgment;
- notification;
- appeal and cassation;
- enforcement procedure.

Each action can have an author, source/side, date, result, documents, responsible person, hearing, deadline, next action, and notes.

### Documents

Documents must be classified by source:

- our submissions;
- opposing party;
- tribunal;
- client;
- internal/private.

Support metadata, access level, tags, related events, submission receipts, and version history. Draft, reviewed, approved, and submitted versions must remain distinguishable. A newer upload must never silently overwrite an approved or submitted document.

### ملف التبليغ — notification file

A dedicated, first-class record, always linked to a dossier. It is an **internal law-firm workflow** for preparing and following up a notification — not a channel to or from the notified party, and not a public service.

It must carry:

- نموذج جاهز قابل للتعديل — a prepared, editable template;
- معلومات الملف المرتبط — the linked dossier;
- الموكل — the client;
- الطرف المراد تبليغه — the party to be notified;
- العنوان — the address;
- نوع التبليغ — notification type;
- موضوع التبليغ — subject;
- المحكمة — the court;
- تتبع الإجراءات — procedural follow-up steps;
- الحالة — status;
- الملاحظات — notes;
- المرفقات — attachments;
- المسؤول عن المتابعة — the member responsible for follow-up.

Supported actions: تعديل، حفظ، معاينة، تحميل PDF، تحميل Word، طباعة.

### ملف التنفيذ — enforcement file

A dedicated, first-class record, linked to the originating dossier and managed internally by the firm.

It must carry:

- نموذج جاهز قابل للتعديل — a prepared, editable template;
- رقم ملف التنفيذ — enforcement file number;
- الملف الأصلي — the originating dossier;
- الموكل — the client;
- المنفذ ضده — the party subject to enforcement;
- المحكمة — the court;
- الحكم أو القرار — the judgment or decision;
- تاريخ الحكم — judgment date;
- موضوع التنفيذ — enforcement subject;
- المبلغ — the amount, where applicable;
- إجراءات التنفيذ — enforcement steps;
- المرفقات — attachments;
- الحالة — status;
- المسؤول عن المتابعة — the member responsible for follow-up.

Supported actions: تعديل، حفظ، معاينة، تحميل PDF، تحميل Word، طباعة.

Both files follow the ordinary dossier rules: tenant-owned, permission-gated (view and edit are separate permissions), audited, and represented on the dossier timeline. Generated PDF/Word output is a sensitive export and is subject to §6.

### Deadlines and reminders

Deadlines are safety-critical domain records, not disposable notifications.

- A deadline remains active until completed, cancelled with a reason, or formally rescheduled.
- Reading or dismissing a notification must not complete the deadline.
- Critical deadlines should support multiple reminders and independent verification.
- Every date change must preserve the previous value in the audit history.
- Overdue states must be visible and actionable.
- Timezone and locale behaviour must be explicit and tested.

### Timeline and audit

Meaningful actions must create chronological dossier events. The system should preserve who did what, when, and where appropriate why.

Audit records must be append-only from normal application flows. Never rewrite history to make the current state appear as though it was always true.

## 3. Priority Product Capabilities

Build features in this order unless an approved specification says otherwise.

### Essential

- authentication, cabinet tenancy, roles, and permissions;
- clients and organisations;
- dossiers and parties;
- court and procedural information;
- document classification and versioning;
- hearings;
- deadlines, reminders, appointments, and calendar;
- tasks and responsibility;
- notification files (ملف التبليغ);
- enforcement files (ملف التنفيذ);
- next legal action;
- chronological timeline;
- global Arabic search;
- activity and security audit.

### Cabinet operations

- fees, instalments, payments, and expenses;
- reusable legal templates (النماذج القانونية) and document generation;
- missing-document checklists;
- assistant workload;
- in-app notifications and reminders for firm members;
- reporting;
- internal communications history;
- archive (الأرشيف).

There is no client portal and no external-user surface of any kind. See §1.1.

### Differentiating capabilities

- guided post-hearing assistant;
- one-minute dossier summary grounded in stored records;
- dossier health/risk indicator;
- conflict-of-interest detection;
- Arabic name and document search, tolerant of spelling and transliteration variants;
- document text extraction;
- internal precedent and similar-case discovery;
- suggested next actions with source references and human confirmation.

Any AI-generated legal summary, classification, or suggestion must:

- be presented as assistance, not legal fact;
- cite or link to the internal source records used;
- never invent missing facts;
- expose uncertainty;
- require human confirmation before changing legal records, dates, tasks, or dossier status.

## 4. UX and UI Principles

Ease of use is a product requirement, not decoration.

Every screen should answer:

1. Where am I?
2. What requires attention?
3. What should I do next?

### Navigation

The sidebar is Arabic and centred on law-firm operations. This is the canonical order:

| Arabic | Route concept |
| --- | --- |
| لوحة التحكم | dashboard |
| الموكلون | clients |
| الملفات | dossiers |
| الجلسات | hearings |
| المواعيد | appointments |
| المهام | tasks |
| الوثائق | documents |
| التبليغ | notification files |
| التنفيذ | enforcement files |
| النماذج القانونية | legal templates |
| المصاريف والأتعاب | expenses and fees |
| المساعدون | assistants |
| التقارير | reports |
| الأرشيف | archive |

Pinned at the bottom: **الإعدادات** and **تسجيل الخروج**.

Provide persistent global search and permission-appropriate quick actions. Never add a public-facing entry (§1.1). A navigation item the signed-in member has no permission for is hidden — and the route behind it still refuses the request server-side.

### لوحة التحكم — dashboard

The dashboard answers one question: **ماذا يحتاج مكتب المحاماة اليوم؟**

Show work that can be acted on:

- جلسات اليوم — today's hearings;
- الجلسات القادمة — upcoming hearings;
- الملفات النشطة — active dossiers;
- ملفات التبليغ قيد المتابعة — notification files under follow-up;
- ملفات التنفيذ قيد التنفيذ — enforcement files in progress;
- المهام المتأخرة — overdue tasks;
- المهام المستحقة اليوم — tasks due today;
- آخر الوثائق المضافة — recently added documents;
- آخر النشاطات — recent activity;
- الأتعاب غير المؤداة — unpaid fees, once finances are supported;
- المصاريف الأخيرة — recent expenses, once finances are supported.

Every item links directly to the filtered records or the action itself. Reject vanity metrics: a number nobody acts on does not belong on this screen. Dashboard figures are computed from records the viewer is permitted to see, so a denied dossier never surfaces in a count.

### Dossier workspace

The dossier overview must be understandable in approximately one minute. Show:

- identity and references;
- current stage and status;
- last important event;
- next hearing;
- next required action;
- urgent deadlines;
- missing documents;
- responsible team member;
- financial balance;
- recent timeline.

Every dossier behaves as a workspace: the lawyer and authorised assistants manage the file's whole lifecycle from one place, without leaving for another module. The canonical tabs are:

| Arabic | Tab |
| --- | --- |
| نظرة عامة | overview |
| معلومات الملف | file information |
| الجلسات | hearings |
| الوثائق | documents |
| التبليغ | notification file |
| التنفيذ | enforcement file |
| المهام | tasks |
| المصاريف والأتعاب | expenses and fees |
| الملاحظات | notes |
| سجل النشاط | activity log |

Put uncommon fields behind progressive disclosure rather than presenting a wall of inputs. A tab the member lacks permission for is not rendered, and its data is not sent to the client.

### Guided workflows

Prefer short, guided workflows to long forms. Users must be able to save a valid minimal draft and complete optional information later.

The post-hearing workflow should collect the result once and, after confirmation:

- update the hearing;
- create the timeline event;
- create or update the next hearing;
- create tasks and reminders;
- update the next legal action;
- notify responsible users.

These related changes must succeed atomically or fail safely without leaving a partially updated dossier.

### Interaction quality

- Avoid duplicate data entry.
- Autosave recoverable drafts where appropriate.
- Provide undo for reversible actions.
- Confirm only destructive or legally significant actions.
- Preserve unsaved work after recoverable failures.
- Use clear empty states, inline validation, and actionable errors.
- Use skeleton loading for expected waits.
- Support keyboard navigation and accessible focus states.
- Meet WCAG 2.2 AA for contrast, labels, focus, and keyboard use.
- Design desktop-first for office work, with a strong responsive experience for hearings and quick updates.
- Never rely on colour alone to communicate urgency or status.
- Animations must be subtle, purposeful, and respect reduced-motion preferences.

### Language and locale

The user-facing application is **Arabic-only** and **fully RTL**.

- Write professional Arabic appropriate to a Moroccan law firm — the register a lawyer would use in practice, not machine translation and not colloquial Darija.
- The layout is RTL by construction, not an LTR layout with translated labels.
- Do not put French or English in visible UI. The only exceptions are official legal identifiers and technical values that are genuinely issued in that form (for example a tribunal reference, ICE, or RC number); render those verbatim, in their own direction, without translating them.
- Source-code identifiers, routes, database columns, API fields, permission names, and log messages stay English. This rule governs what the user sees, not what the developer types.
- Avoid hard-coded user-facing strings; every label goes through the catalogue.
- Test long Arabic labels, RTL mirroring of icons and layout, and Arabic numeral/date rendering in every major workflow.
- Use explicit Moroccan date, currency (MAD), phone, and identifier formatting.
- Search must tolerate common Arabic spelling and transliteration variation without hiding exact matches.

The prototype's French catalogue, the `fr` default locale, and the `fr` membership language value are legacy from the bilingual phase. They are scheduled for removal and must not be extended: add no new French strings, and build no new feature that assumes a language switcher.

### Visual design

Keep the existing design system and visual identity. Do not redesign the product from scratch; extend the established tokens and components.

The interface must communicate الثقة (trust), التنظيم (order), السرية (confidentiality), الاحتراف (professionalism), and الوضوح (clarity). It should feel like premium professional software used every day inside a lawyer's office.

It must not look like a public government website, a sales CRM, a generic admin dashboard, or a startup landing page.

## 5. Scalable Architecture

Design for multiple independent cabinets from the start, even if the first release serves one cabinet.

### Required principles

- Use clear module boundaries based on business capabilities.
- Keep domain logic out of controllers, UI components, and persistence adapters.
- Use stable service interfaces and explicit data contracts.
- Validate input at every trust boundary.
- Centralise authentication, authorisation, tenant scoping, error handling, and audit logging.
- Make cabinet/tenant ownership explicit in every tenant-owned record.
- Enforce tenant isolation in database queries and tests.
- Avoid shared mutable global state.
- Prefer backward-compatible API and schema evolution.
- Use database transactions for multi-record legal workflows.
- Make background jobs idempotent and retry-safe.
- Use pagination and bounded queries for lists, timelines, search, and audit records.
- Avoid N+1 queries and unbounded file or dataset loading.
- Store files through an abstraction that supports local development and production object storage.
- Store timestamps consistently, preferably UTC, and convert only at presentation boundaries.
- Use database constraints for invariants that must hold under concurrency.
- Add indexes based on real query paths, including tenant keys and dossier references.
- Do not introduce a distributed service merely for hypothetical scale. A modular monolith is preferred until measured needs justify separation.

### Configuration

- Never hard-code secrets, tokens, credentials, private URLs, or environment-specific values.
- Provide safe example environment files with placeholders only.
- Fail clearly when required configuration is missing.
- Feature flags must have documented defaults and ownership.

### API design

- Use consistent resource names, validation, pagination, filtering, sorting, and error shapes.
- Never expose internal stack traces or sensitive record existence across tenant boundaries.
- Use idempotency protection where duplicate submissions could create hearings, payments, deadlines, or procedural actions.
- Document permission requirements and significant side effects for each endpoint.

### Database changes

- Every schema change requires a reviewed migration.
- Migrations must be forward-safe and preserve existing data.
- Destructive or irreversible migrations require an explicit rollout and recovery plan.
- Separate schema migration from large data backfills when needed.
- Never edit a migration that may already have run in another environment; add a new migration.

## 6. Security and Privacy

Legal data is highly confidential. Security requirements are part of every feature.

- Apply least-privilege role-based access.
- Enforce permissions server-side; UI hiding is not authorisation.
- Support restricted dossiers and document-level confidentiality when required.
- Protect authentication sessions and support secure logout and session expiration.
- Encrypt transport and use appropriate encryption at rest in production.
- Record security-relevant access, downloads, exports, permission changes, and deletions.
- Never write legal documents, credentials, personal identifiers, access tokens, or confidential notes to ordinary application logs.
- Redact sensitive data from errors, analytics, test fixtures, screenshots, and documentation.
- Validate file type, size, and content; store uploads outside executable paths.
- Use recoverable soft deletion where legally and operationally appropriate.
- Permanent deletion or export must be authorised, explicit, auditable, and documented.
- Backup and restoration procedures must be tested, not merely configured.
- Treat exports as sensitive files with explicit access and expiry.
- Add rate limits and abuse protection to exposed authentication, upload, search, and AI endpoints.
- Evaluate each feature for cross-tenant access, insecure direct object references, mass assignment, injection, and privilege escalation.

Never use real client or case information in development, tests, demos, screenshots, seeds, or AI prompts.

## 7. Documentation Is Part of the Work

No feature is complete until its documentation is updated.

For every meaningful change, update the relevant documentation in the same branch and pull request.

At minimum, document:

- user problem and expected outcome;
- business rules and terminology;
- architecture and module ownership;
- data model and migrations;
- API contracts and permissions;
- UI workflow and important states;
- configuration and environment variables;
- security and privacy decisions;
- tests added and how to run them;
- deployment or migration steps;
- known limitations and follow-up work.

### Required project documentation

Maintain these documents as the project grows:

- `README.md` — purpose, local setup, common commands, and project map;
- `docs/product/domain-model.md` — canonical legal concepts and relationships;
- `docs/product/features.md` — feature catalogue, scope, and acceptance criteria;
- `docs/architecture/overview.md` — system boundaries and major decisions;
- `docs/architecture/decisions/` — dated Architecture Decision Records;
- `docs/api/` — API contracts or generated API documentation;
- `docs/security/` — permission model, threat decisions, backup, and incident procedures;
- `docs/runbooks/` — deployment, migration, recovery, and operational procedures;
- `CHANGELOG.md` — user-visible changes by release.

Documentation must describe the current implementation. Do not document planned behaviour as completed. Clearly label proposals, experiments, and future work.

Significant architectural choices require an ADR explaining context, decision, alternatives, consequences, and rollback/migration concerns.

## 8. Engineering Workflow

### Before implementation

1. Read this file and the relevant product and architecture documentation.
2. Inspect the existing implementation before proposing changes.
3. Confirm the user problem, scope, acceptance criteria, permissions, and failure cases.
4. Identify affected modules, data, migrations, security, documentation, and tests.
5. Prefer the smallest coherent change that preserves a scalable design.

Do not perform unrelated refactors inside a feature change.

### During implementation

- Follow existing conventions unless they conflict with an approved architectural decision.
- Keep functions and components focused.
- Use domain names consistently between the Arabic the user sees and the English used in code. Document the mapping where ambiguity exists.
- Add comments for non-obvious intent and legal/business invariants, not for obvious syntax.
- Do not leave silent TODOs. Link deferred work to a tracked issue where possible.
- Preserve backward compatibility or document and coordinate the breaking change.
- Handle loading, empty, validation, permission-denied, offline/retry, and failure states.

### Testing

Every change must include the appropriate tests:

- unit tests for domain rules and calculations;
- integration tests for persistence, permissions, tenancy, and transactions;
- API contract tests for endpoints and validation;
- UI tests for critical interactions and accessibility;
- end-to-end tests for the most important legal workflows;
- migration tests for material schema changes.

Critical workflows include:

- creating a client and multiple dossiers;
- recording a hearing result;
- rescheduling a hearing and preserving its history;
- creating and completing a legal deadline;
- uploading and versioning a submitted document;
- assigning and completing a task;
- permission and restricted-dossier enforcement;
- cross-tenant access rejection;
- conflict detection;
- payment and expense recording.

Test happy paths, edge cases, invalid input, permissions, concurrency where relevant, and safe rollback behaviour.

Do not disable, delete, or weaken a test merely to make the suite pass. Fix the cause or document a legitimate specification change.

### Definition of done

A change is done only when:

- acceptance criteria are satisfied;
- code is formatted and linted;
- type checks and relevant tests pass;
- migrations are safe and reviewed;
- permissions and tenant isolation are verified;
- accessibility and Arabic/RTL behaviour are checked where applicable;
- security and privacy implications are addressed;
- documentation and changelog are updated;
- no secrets or real client data are included;
- the branch is ready for review through a pull request.

## 9. Mandatory Git and Pull Request Policy

### Never work directly on the default branch

- Never commit or push directly to `main`, `master`, or any protected/default branch.
- Never force-push a protected/default branch.
- Never merge a pull request unless the repository policy explicitly authorises the acting contributor to do so.
- If currently on the default branch, create and switch to a dedicated branch before making a commit.
- If uncommitted user work already exists, preserve it. Do not reset, overwrite, discard, or include unrelated changes.

### Branches

Use a short, descriptive, impersonal branch name:

```text
feature/dossier-timeline
fix/deadline-reschedule
docs/domain-model
refactor/document-storage
test/tenant-isolation
chore/dependency-updates
```

Never include a human name, AI/agent name, username, initials identifying the contributor, email, or tool/vendor identity in a branch name.

Avoid branch names such as:

```text
name/feature-x
agent/fix-x
ai-generated-feature
codex/update
claude/changes
chatgpt/implementation
```

### Commits

Write concise, impersonal commits that explain the product or technical change:

```text
feat(dossiers): add chronological activity timeline
fix(deadlines): preserve reminders after notification dismissal
docs(domain): clarify client-to-dossier ownership
test(auth): cover cross-cabinet access rejection
```

Never mention contributor names, agent names, AI tools, model names, generated-by statements, co-author identities, or similar attribution in:

- commit subjects or bodies;
- commit trailers;
- branch names;
- tags;
- pull request titles or descriptions;
- source comments;
- generated documentation.

Do not add `Co-authored-by`, `Generated-by`, or equivalent agent/tool attribution.

Commits should be focused, buildable where practical, and free of unrelated formatting or generated-file noise.

### Pull requests

All changes must reach the default branch through a pull request from a dedicated branch.

Before opening or updating a pull request:

1. Review the full diff against the target branch.
2. Remove unrelated, generated, debug, secret, and personal-data changes.
3. Run formatting, linting, type checking, and relevant tests.
4. Update documentation and migrations.
5. Push the dedicated branch, never the default branch.
6. Open a pull request with an impersonal title and complete description.

The pull request must include:

- problem and user impact;
- solution and important design choices;
- screenshots or recordings for visible UI changes, using fictional data;
- database/API/configuration changes;
- security, permissions, and privacy impact;
- tests performed and their results;
- deployment, migration, and rollback notes;
- risks, limitations, and follow-up work.

Never state or imply which human, agent, AI model, or tool produced the work.

Use a draft pull request when work is incomplete. Do not describe incomplete work as ready.

### Reviews

- Treat review feedback as a technical discussion about the change.
- Resolve comments with code, tests, or evidence.
- Do not hide or dismiss unresolved risk.
- Re-run relevant checks after review changes.
- Require explicit review for migrations, authorisation changes, critical deadlines, financial logic, file access, exports, and audit behaviour.

## 10. Quality Guardrails

Never:

- fabricate legal rules, court data, user data, or test results;
- claim a command, test, deployment, or migration succeeded without running or verifying it;
- build a client portal, public case tracking, a lawyer directory, or any other
  surface for users outside the cabinet (§1.1). Public owner onboarding is the
  sole registration exception and is limited to creating an internal cabinet
  account.
- add a user-facing French or English string outside the narrow identifier exception in §4;
- bypass server-side authorisation for convenience;
- rely on hidden UI as the enforcement of a functional or per-dossier permission;
- expose one cabinet's records to another;
- silently overwrite submitted legal documents;
- silently alter or remove deadlines, payments, audit history, or procedural events;
- use production or real client data for development;
- commit secrets or environment files containing credentials;
- introduce a breaking API or migration without documentation and an approved transition;
- add a large dependency without checking necessity, maintenance, security, licence, and bundle/runtime impact;
- mix unrelated changes into the same pull request;
- push directly to the default branch.

When uncertain about a legal workflow, data-retention requirement, permission, destructive action, or irreversible migration, stop and ask for clarification. Record confirmed business rules in the domain documentation so they do not need to be rediscovered.

## 11. Change Handoff

At the end of each task, provide a concise handoff containing:

- what changed;
- important files or modules;
- tests and checks run, including failures;
- migrations or configuration required;
- documentation updated;
- remaining risks or follow-ups;
- branch and pull request status.

Do not claim that changes were pushed, a pull request was created, or a deployment completed unless that action was actually performed and verified.
