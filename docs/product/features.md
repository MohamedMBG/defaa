# Feature Catalogue

Status of each screen as implemented in the frontend prototype. All data is
fictional local mock data; "works" means the interaction works client-side only,
with no persistence or backend enforcement.

| Status      | Meaning                          |
| ----------- | -------------------------------- |
| Implemented | Implemented and interactive      |
| Demo        | Visual/demo only, no real effect |

## Scope

This is internal law-firm software for lawyers and their authorised assistants.
No client portal, public registration, public case tracking, lawyer directory,
consultation requests, or marketplace — see ADR 0007 and `AGENTS.md` §1.1. The
interface is Arabic-only and fully RTL.

## Product terminology

One vocabulary is used across the sidebar, page headers, tables, forms, empty
states, dialogs, and search. It lives in the Arabic catalogue
(`apps/web/src/lib/i18n.tsx`); no screen hard-codes a user-facing label.

| Concept                     | Term                        | Not                    |
| --------------------------- | --------------------------- | ---------------------- |
| Dashboard                   | لوحة التحكم                 | اليوم، الرئيسية        |
| Person the firm represents  | موكل/الموكلون               | عميل، العملاء          |
| The firm's case file        | الملف/الملفات               | القضية (court context) |
| Court hearing               | الجلسة                      | —                      |
| Appointment                 | الموعد                      | —                      |
| Document                    | الوثيقة                     | الملف (ambiguous)      |
| Task                        | المهمة                      | —                      |
| Firm members and assistants | المساعدون                   | الفريق، المستخدمون     |
| Add / Edit / Save / Cancel  | إضافة / تعديل / حفظ / إلغاء | Create, Nouveau        |

`القضايا` is reserved for the court case itself; the firm's internal record is
`الملف`. `عميل` is not used for legal clients.

## Navigation

The sidebar lists only modules with a working route — no disabled placeholders.
Section order follows `AGENTS.md` §4; unimplemented entries are omitted, not
stubbed.

| Sidebar (Arabic)  | Route                | Section          |
| ----------------- | -------------------- | ---------------- |
| لوحة التحكم       | `index.tsx`          | core work        |
| الموكلون          | `clients.tsx`        | core work        |
| الأطراف           | `parties.index.tsx`  | core work        |
| الملفات           | `dossiers.index.tsx` | core work        |
| الجلسات والمواعيد | `calendrier.tsx`     | core work        |
| المهام            | `taches.tsx`         | core work        |
| الوثائق           | `documents.tsx`      | core work        |
| المساعدون         | `equipe.tsx`         | office (divider) |
| الإعدادات         | `parametres.tsx`     | pinned bottom    |

Hearings and appointments share one screen (`الجلسات والمواعيد`) because there is
one calendar route; splitting them into `الجلسات` and `المواعيد` waits for a
dedicated hearings screen. `تسجيل الخروج` stays in the account menu, disabled,
until the web app is wired to API authentication — a sidebar entry that logs
nobody out would be a dead control.

Not in the sidebar because they are not built: التبليغ، التنفيذ، النماذج
القانونية، المصاريف والأتعاب، التقارير، الأرشيف.

Routes keep their existing English/French file names (`clients`, `dossiers`,
`calendrier`, `taches`, `equipe`, `parametres`). Route identifiers are source
code, not user-facing text (`AGENTS.md` §4); renaming them is a separate change
with no product benefit.

A list route that also has a detail route must be a `*.index.tsx` file. TanStack
flat routing makes `dossiers.tsx` the **parent layout** of `dossiers.$id.tsx`, so
a list component with no `<Outlet />` swallows its own detail page: before this
was fixed, `/dossiers/:id` silently rendered the dossier list. `dossiers.tsx` and
`parties.tsx` are therefore `dossiers.index.tsx` and `parties.index.tsx`, which
lets the generator supply a pathless parent that renders the outlet. URLs are
unchanged.

## Shell

- Implemented: responsive sidebar (desktop rail, collapsed rail, mobile drawer)
  and top bar in `apps/web/src/components/app-layout.tsx`.
- Implemented: global search palette over local clients and dossiers,
  placeholder `ابحث عن موكل، ملف، وثيقة…`.
- Implemented: `إضافة` quick-action palette.
- Implemented: Arabic-only, `dir="rtl"` set on the server-rendered document. The
  French catalogue and the language switcher are removed (ADR 0008).
- Demo: notification bell shows a toast only.

## لوحة التحكم

Route: `apps/web/src/routes/index.tsx`

- Implemented: page header `لوحة التحكم` / `ما يحتاج مكتب المحاماة اليوم.`
- Implemented: actionable sections — جلسات اليوم، الآجال العاجلة، المهام المعلقة
  والإجراءات القادمة، الملفات المفتوحة مؤخراً — each with an empty state.
- No new metrics were added; the widgets are the ones the mock data supports.

## الموكلون

Routes:

- `apps/web/src/routes/clients.index.tsx` — list
- `apps/web/src/routes/clients.$id.tsx` — detail

- Implemented: searchable table with client type, contact, dossier count,
  balance, and status. Each row opens the client's record.
- Implemented: `إضافة موكل` dialog adds a temporary local row and success toast.
- Implemented: empty/no-results state.
- Implemented: client detail — identity header with type, account status, and a
  file count; **معلومات الموكل** showing only the fields that client has; and
  **ملفات الموكل** listing every file the firm holds for them, each linking into
  the file workspace.
- The `لغة المراسلة` field is the client's own correspondence language, not an
  interface setting; it mirrors the `language` column the API already stores.

The client's file list — and the count beside their name — pass through the same
`accessibleDossierRefs` filter the party screens use, so a confidential file the
viewer cannot open is absent rather than teased. A client whose only file is
restricted reads as having none.

### Backend (implemented, not yet wired)

`/api/v1/clients` is real (ADR 0013, `docs/api/README.md`). These screens still
run on mock data; wiring them is a later slice.

The model differs from what the prototype's mock rows imply, and the screens must
follow the model when they are wired, not the other way round:

- a client **references a party** and stores no identity of its own, so the
  identity form on this screen is `PATCH /parties/:id`, and `معلومات الموكل`
  reads from the party;
- a client's files are `case_parties.is_firm_client`, so adding a file to a
  client asks for the legal role (`الصفة في الملف`) the الأطراف tab already
  collects — there is no roleless "attach client to file";
- removing a file from a client ends the representation and leaves the party in
  the file. The confirmation must say that, exactly as `إزالة من الملف` does for
  parties;
- `حالة الموكل` is `PROSPECT` / `ACTIVE` / `INACTIVE` / `ARCHIVED`, and archiving
  is the delete action, never a status a form sets directly.

`balance` and `لغة المراسلة` have no backing column yet: the first belongs to the
finance slice, the second is a party/membership concern. Both remain mock.

## الأطراف

Routes:

- `apps/web/src/routes/parties.index.tsx` — list
- `apps/web/src/routes/parties.$id.tsx` — detail

A **party** (الطرف) is anyone involved in a file; a **client** (موكل) is a party
the firm represents. They are separate screens and separate concepts: every
client is a party in their files, most parties are not clients.

- Implemented: paginated, debounced, server-shaped search over name, CIN, RC,
  ICE, and phone, plus a party-type filter. The browser never holds the whole
  table.
- Implemented: create and edit a party. The form adapts to the type — a person
  is asked for a CIN, a legal entity for RC/ICE/legal representative — and
  validates with `partyCreateSchema` from `@dossier-calm/contracts`, the same
  schema the API parses with.
- Implemented: duplicate hints on create (matching CIN/RC/ICE/folded name),
  advisory only; a suspected duplicate never blocks recording a party.
- Implemented: party detail showing only the fields that party has, and
  **الملفات المرتبطة** filtered to the files the viewer may open.
- Editing a party changes global identity only. A legal role is unreachable from
  this form — that is a case-party edit.

Party types and legal roles are rendered through one mapping
(`apps/web/src/lib/party-labels.ts`) over the `PARTY_TYPES`/`PARTY_ROLES`
vocabularies in `@dossier-calm/contracts`; no component switches on a raw code.

### Permission and disclosure behaviour

`party.view` gates reading, `party.manage` gates every write, evaluated from the
member's role preset through `ROLE_PRESET_PERMISSIONS` (`lib/session.ts`). A
member without `party.view` gets the unauthorized state instead of data.

Involvement is filtered per file with the production `canAccessDossier`
evaluator. A party in an ordinary file and a confidential one shows only the
ordinary file to a member who cannot open the confidential one — and the
**الملفات المرتبطة** count on the list is computed over the same filtered set,
because a count that included the hidden file would disclose it just as surely as
naming it.

Hiding a control is never authorization; the API enforces the same permissions
server-side (`docs/security/permissions.md`).

## الملفات

Routes:

- `apps/web/src/routes/dossiers.index.tsx`
- `apps/web/src/routes/dossiers.$id.tsx`

Implemented:

- Dossier **list** — wired to the real `GET /api/v1/dossiers` (ADR 0010,
  `docs/api/README.md`): server-side search, status filter, and pagination, a
  loading skeleton, an authorization-denied state distinct from a generic load
  error, and a retry action. `apps/web/src/lib/api/dossiers.ts` validates the
  response against the actual `DossierSummary` shape — no fabricated client
  name, responsible member, or urgency field, since the endpoint returns
  none. `apps/web/src/lib/dossier-labels.ts` is the single mapping from the
  backend's status/category/stage vocabularies to the Arabic catalogue.
- Dossier **detail** — wired to the real `GET /api/v1/dossiers/:id`: identity
  header (reference, restricted badge, category/stage/status, court, the
  explicit next action), a loading skeleton, an unauthorized state, and a
  not-found state that reads the same for a missing dossier and one the caller
  cannot access (the API itself never discloses the difference — AGENTS.md §2).
  The one-minute workspace header, tabs for overview, activity log, documents,
  hearings, tasks, and parties, and the guided post-hearing outcome dialog are
  otherwise unchanged. No timeline, hearings, or document-generation backend
  exists yet, so those tabs show an honest empty state on a real dossier rather
  than the prototype's canned demo events — fabricating history for a real
  file would violate AGENTS.md's "never fabricate" rule the way the client and
  dossier lists already avoid. Documents and tasks continue to filter local
  mock rows by the dossier's `internalReference`, so they too read empty for a
  real dossier until those domains are wired. The record-outcome dialog stays a
  local-only demo, as its own disclaimer already states.

### إجراءات سريعة

A quick-action row under the file header, so the common next step does not
require hunting through tabs. Each action is gated on the permission the API
would enforce: `إضافة جلسة` (`hearing.manage`), `إضافة مهمة` (`task.manage`),
`رفع وثيقة` (`document.upload`), and `إضافة طرف` (`party.manage`, which switches
to the الأطراف tab). The first three raise the prototype's demo toast, like the
`إضافة` palette.

`إنشاء ملف تبليغ` and `إنشاء ملف تنفيذ` are rendered **disabled**, with a
tooltip saying the module is not active yet. They are first-class records in
`AGENTS.md` §2 with no model, service, or screen behind them. Showing them
disabled makes the intended workflow visible without shipping a control that
silently does nothing; they become live when those modules land.

### الأطراف tab

`apps/web/src/components/case-parties-panel.tsx` replaces the previous static
party list with the real case-party model.

- Each row shows the name, type, legal role, **موكل المكتب** badge where it
  applies, and phone; the firm's own client sorts first.
- **إضافة طرف** offers two paths: _اختيار طرف موجود_ opens a debounced picker
  over the cabinet's parties, and _إضافة طرف جديد_ records a new party and
  continues straight to its role — the lawyer never has to create a party, leave,
  and search for it again.
- Both paths end on the same role step: **الصفة في الملف** plus an explicit
  **موكل المكتب** switch. The firm-client flag is never inferred from the role,
  because the firm acts for the plaintiff in one matter and the defendant in the
  next.
- **تعديل الصفة** edits the involvement only; a link to _تعديل بيانات الطرف_
  leads to the party's own screen for identity changes.
- **إزالة من الملف** unlinks with a confirmation that states plainly that the
  party's record is not deleted. There is no global party deletion in the UI.

## الجلسات والمواعيد

Route: `apps/web/src/routes/calendrier.tsx`

- Implemented: week/list toggle over fictional events, with a list empty state.
- Demo: two week cells reuse fixed sample entries.

## المهام

Route: `apps/web/src/routes/taches.tsx`

- Implemented: grouped overdue/today/upcoming tasks.
- Implemented: assignee filter and local checkbox completion.

## الوثائق

Route: `apps/web/src/routes/documents.tsx`

- Implemented: table with dossier, document name, source classification,
  version, and upload date, plus an empty state.
- Demo: upload dialog does not select or store a real file.

## المساعدون

Route: `apps/web/src/routes/equipe.tsx`

- Implemented: member table and detail panel for the lawyer and the assistants
  the cabinet employs.
- Demo: access radios and permission switches are local UI only and enforce
  nothing. The real functional and per-dossier authorization exists in the API
  (`docs/security/permissions.md`); this screen is not wired to it.

## الإعدادات

Route: `apps/web/src/routes/parametres.tsx`

- Demo: cabinet identity, timezone, and notification preference controls are
  placeholders. The interface-language selector was removed — the product is
  Arabic-only.

## Not Built

Authentication wiring in the web app, persistence, file storage, hearings as
their own screen, appointments as their own screen, الأطراف as a first-class
model, notification files (ملف التبليغ), enforcement files (ملف التنفيذ), legal
templates, procedural deadlines and law 58.25 rules, PDF/Word generation,
finances, reports, archive, notification delivery, and AI features are deferred
to later production milestones.

Authentication, authorization, and tenancy are implemented in `apps/api` — OIDC
login, sessions, functional permissions, per-dossier access rules, and
PostgreSQL RLS — but the prototype does not call them.
