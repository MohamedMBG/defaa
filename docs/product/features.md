# Feature Catalogue

Status of each screen in the current Arabic application. API-backed sections are
explicitly identified; remaining demo sections use fictional local data and are
not represented as persisted work.

| Status      | Meaning                                |
| ----------- | -------------------------------------- |
| Implemented | Persisted and enforced through the API |
| Demo        | Visual/fictional only, no real effect  |

## Scope

This is internal law-firm software for lawyers and their authorised assistants.
No client portal, public registration, public case tracking, lawyer directory,
consultation requests, or marketplace — see ADR 0007 and `AGENTS.md` §1.1. The
interface is Arabic-only and fully RTL.

## Product terminology

One vocabulary is used across the sidebar, page headers, tables, forms, empty
states, dialogs, and search. It lives in the Arabic catalogue
(`apps/web/src/lib/i18n.tsx`); no screen hard-codes a user-facing label.

The two concepts a lawyer must never have to disambiguate:

```text
الموكل (Client):
الشخص أو الجهة التي يمثلها مكتب المحاماة.

الطرف (Party):
شخص أو جهة مرتبطة بنزاع أو ملف يخص الموكل، ولا تعتبر موكلاً للمكتب تلقائياً.
```

They are separate models, separate endpoints, separate screens, and separate
sections inside a file. Linking a party to a dossier never registers them as a
client; registering a client never happens from a party screen.

| Concept                     | Term                        | Not                    |
| --------------------------- | --------------------------- | ---------------------- |
| Dashboard                   | لوحة التحكم                 | اليوم، الرئيسية        |
| Person the firm represents  | موكل/الموكلون               | عميل، العملاء          |
| Person the client disputes  | طرف/الأطراف                 | موكل، خصم المكتب       |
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
| الموكلون          | `clients.index.tsx`  | core work        |
| الأطراف           | `parties.index.tsx`  | core work        |
| الملفات           | `dossiers.index.tsx` | core work        |
| الجلسات والمواعيد | `calendrier.tsx`     | core work        |
| المهام            | `taches.tsx`         | core work        |
| الوثائق           | `documents.tsx`      | core work        |
| المساعدون         | `equipe.tsx`         | office (divider) |
| الإعدادات         | `parametres.tsx`     | pinned bottom    |

Hearings and appointments share one screen (`الجلسات والمواعيد`) because there is
one calendar route; splitting them into `الجلسات` and `المواعيد` waits for a
dedicated hearings screen. `تسجيل الخروج` is live in both the account menu and
the sidebar footer: it calls `POST /api/v1/auth/logout` through `useSession` and
is disabled only while that request is in flight.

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
- Implemented: global search palette (`components/global-search.tsx`) over the
  real `GET /api/v1/clients` and `GET /api/v1/dossiers`, debounced and gated on
  `client.view` / `dossier.view`. Documents never appear in the results because
  no document backend exists; the placeholder `ابحث عن موكل، ملف، وثيقة…` names
  them ahead of the module.
- Implemented: `إضافة` quick-action palette.
- Implemented: Arabic-only, `dir="rtl"` set on the server-rendered document. The
  French catalogue and the language switcher are removed (ADR 0008).
- Implemented: notification bell reads the signed-in member's persisted
  notifications, shows unread state, and marks notifications read through the
  API. It never changes a legal deadline when read.

## لوحة التحكم

Route: `apps/web/src/routes/index.tsx`

- Implemented: page header `لوحة التحكم` / `ما يحتاج مكتب المحاماة اليوم.`
- Implemented: actionable sections — جلسات اليوم، الآجال العاجلة، المهام المعلقة
  والإجراءات القادمة، الملفات المفتوحة مؤخراً — each with an empty state.
- Implemented: every widget reads the API (`listHearings`, `listDeadlines`,
  `listTasks`, `listDossiers`) with `Africa/Casablanca` day boundaries, and a
  pending task is completed in place through `task.complete`. No metric is shown
  that the API does not return.

## الموكلون

Routes:

- `apps/web/src/routes/clients.index.tsx` — list
- `apps/web/src/routes/clients.$id.tsx` — detail

- Implemented: client **list** wired to the real `GET /api/v1/clients` —
  debounced server-side search, pagination, and a table of name, client type,
  reference, client-since date, and status. Each row opens the client's record.
  Loading, authorization-denied, error, retry, and empty/no-results states are
  distinct.
- Implemented: client **detail** wired to `GET /api/v1/clients/:id` — identity
  header with type, account status, and a file count; **معلومات الموكل** showing
  only the fields that client has; **ملفات الموكل** listing the files the firm
  holds for them, each linking into the file workspace; and a link out to the
  underlying party record.
- Implemented: client **create** (`POST /clients`) through **إضافة موكل** on the
  list, gated on `client.create`.
- Implemented: client **edit**, **archive**, and file **attach/detach**
  (`PATCH /clients/:id`, `DELETE /clients/:id`, `POST /clients/:id/dossiers`,
  `DELETE /clients/:id/dossiers/:dossierId`). See below for how each write
  follows the model.

The client's file list — and the count beside their name — pass through the same
`accessibleDossierRefs` filter the party screens use, so a confidential file the
viewer cannot open is absent rather than teased. A client whose only file is
restricted reads as having none.

### Backend writes

All the client writes are wired. The model differs from what a conventional CRM
screen implies, and the screens follow the model rather than the other way round:

- a client **references a party** and stores no identity of its own, so
  **تعديل الموكل** (`PATCH /clients/:id`) reaches only the relationship —
  reference, status, client-since, notes — and never the name or CIN/RC/ICE. The
  identity is edited on the party card (`PATCH /parties/:id`), which the detail
  header links out to, and `معلومات الموكل` reads from the party;
- a client's files are `case_parties.is_firm_client`, so **ربط بملف** asks for
  the legal role (`الصفة في الملف`) the الأطراف tab already collects — there is
  no roleless "attach client to file". The picker lists only reachable files;
- **إزالة من الملف** ends the representation and leaves the party in the file.
  The confirmation says exactly that, mirroring `إزالة من الملف` for parties;
- `حالة الموكل` is `PROSPECT` / `ACTIVE` / `INACTIVE` / `ARCHIVED`. The edit form
  offers only the first three; archiving is the delete action (**أرشفة الموكل**,
  gated on `client.archive`, hidden once already archived), and restoring is
  setting an archived client back to `ACTIVE` — never a status a form sets to
  `ARCHIVED` directly.

A balance column and a `لغة المراسلة` field appeared in the earlier prototype and
are gone: neither has a backing column. The first belongs to the finance slice,
the second is a party/membership concern. Neither is displayed as fiction in the
meantime.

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
- Implemented: party detail showing only the fields that party has, and
  **الملفات المرتبطة** filtered to the files the viewer may open.
- Not wired: creating and editing a party. `POST /parties`, `PATCH /parties/:id`,
  and `DELETE /parties/:id` are implemented in the API, but `إضافة طرف` on the
  list and `تعديل` on the detail render **disabled** with the
  `parties.write.soon` tooltip rather than opening a form that cannot save.
  `components/party-form.tsx`, `lib/party-form-values.ts` (including
  `validatePartyForm` against `partyCreateSchema`), and the duplicate-hint design
  exist ahead of that wiring and are not mounted by any route yet.
- When the form lands, editing a party changes global identity only. A legal role
  is unreachable from it — that is a case-party edit.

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
  The one-minute workspace header and parties are API-backed. The task tab is
  permission-hidden without `task.view`, loads only that dossier's pending tasks,
  persists completion through `task.complete`, and opens dossier-scoped task
  creation through `task.manage`. The الجلسات tab lists the file's real sittings
  from `GET /dossiers/:id/hearings` — status, purpose, court, room, recorded
  result, and cancellation reason — with **تعديل** and **تسجيل النتيجة** per
  sitting, and الجلسة القادمة in the header is the earliest one still
  `SCHEDULED`. Documents remain deferred, while the activity timeline now loads
  persisted dossier records and internal notes from the API.

### إضافة ملف

`apps/web/src/components/new-dossier-dialog.tsx`, gated on `dossier.create`, is
two steps in one form and the first one is **الموكل**:

```text
من نمثل؟            → الموكل   (step 1, required)
ضد/مع من النزاع؟    → الأطراف  (added from the file workspace afterwards)
```

- Step one picks an existing client of the cabinet — a debounced
  `GET /api/v1/clients` search, never a party list — and the client's legal role
  in **this** file (مدعٍ، مدعى عليه…), because the firm acts for the plaintiff in
  one matter and the defendant in the next. A member without `client.view` is
  told plainly that a file cannot be opened without a client rather than shown an
  empty picker.
- Step two is the file's own fields. `isRestricted` is deliberately absent:
  setting it needs `dossier.restrict` and is a decision about an existing matter
  (ADR 0011).
- The dossier and the `CaseParty` naming its client leave as one payload, because
  the API writes them in one transaction — `dossierCreateSchema` requires
  `client`, so a client-less file is not a state this form can produce.
- الأطراف are not collected here. They are linked from the file workspace once
  the file exists, through their own endpoint.

The payload builder lives in `apps/web/src/lib/dossier-intake-values.ts` and is
tested directly against `dossierCreateSchema`.

### تسجيل نتيجة الجلسة

`apps/web/src/components/record-outcome-dialog.tsx` is wired to
`POST /hearings/:id/result` and needs `hearing.record_result`, which is not
`hearing.manage`.

- Step one takes the outcome (`HELD`, `POSTPONED`,
  `ADJOURNED_FOR_DELIBERATION`, `CANCELLED`) and the result text, which is
  required for every outcome including a cancellation. A cancellation also
  demands its own reason — the answer to "on whose decision" — and the step
  refuses to advance without it.
- Step two collects the follow-up sitting and the file's next legal action. A
  cancelled sitting schedules no follow-up: the contract refuses the pair, and
  the field is replaced by the sentence saying so.
- Step three lists exactly the records the one call writes — the settled
  hearing, the follow-up sitting, the next action — and nothing else. The
  earlier prototype also promised a timeline event and a reminder; neither has a
  backend, so neither is claimed.
- A second outcome is refused by the API with `HEARING_ALREADY_SETTLED` and
  surfaced in Arabic rather than overwriting recorded legal history.

### إجراءات سريعة

A quick-action row under the file header, so the common next step does not
require hunting through tabs. Each action is gated on the permission the API
would enforce: `إضافة جلسة` (`hearing.manage`), `إضافة مهمة` (`task.manage`),
`رفع وثيقة` (`document.upload`), and `إضافة طرف` (`party.manage`, which switches
to the الأطراف tab). `إضافة جلسة` and `إضافة مهمة` open their persisted
dossier-scoped workflows; `رفع وثيقة` raises a demo toast because no document
backend exists, and `إضافة طرف` lands on a tab whose own add control is disabled
until the case-party writes are wired.

`إنشاء ملف تبليغ` and `إنشاء ملف تنفيذ` are rendered **disabled**, with a
tooltip saying the module is not active yet. They are first-class records in
`AGENTS.md` §2 with no model, service, or screen behind them. Showing them
disabled makes the intended workflow visible without shipping a control that
silently does nothing; they become live when those modules land.

### الآجال tab

`apps/web/src/components/deadlines-panel.tsx` lists the file's deadlines from
`GET /dossiers/:id/deadlines` and exposes the lifecycle the API actually has.
Urgency is computed with `deadlineUrgency` from the contracts package over the
cabinet timezone — it is never a stored field, so a reminder job that fails to
run cannot make a missed period look met.

- **أجل جديد** and **تعديل** (`deadline.manage`) record a deadline and correct a
  pending one. The edit form deliberately omits the due date and says where
  moving it lives instead.
- **تأجيل** (`POST /deadlines/:id/reschedule`) takes the new date and a required
  reason; the deadline stays ساري, and the previous date survives in the audit
  history because no column preserves it.
- **إلغاء** (`POST /deadlines/:id/cancel`) takes a required reason. Cancellation
  is the only removal there is — there is no hard delete.
- **إنجاز** (`POST /deadlines/:id/complete`) accepts an optional note describing
  how the period was met; the member and the instant are stamped server-side.
- **تحقق** (`POST /deadlines/:id/verify`) needs `deadline.verify`, not
  `deadline.manage`: it is a second member confirming a critical date, takes no
  body, and is offered only until it has happened once — the API refuses a
  second verification rather than overwriting who checked.

### الموكل والأطراف tab

The file workspace answers two questions separately, and never in one list:

```text
الموكل
────────────────
شركة Atlas SARL
[عرض بيانات الموكل]

الأطراف
────────────────
شركة Beta SARL — مدعى عليه
محمد العلوي — مدعى عليه
[ربط طرف بالملف]
```

**الموكل** — `apps/web/src/components/dossier-client-panel.tsx`. It reads the
`isFirmClient` rows of `GET /dossiers/:dossierId/parties`, which is the single
source of truth for موكل المكتب (ADR 0009), and enriches them from
`GET /dossiers/:dossierId/clients` when the caller holds `client.view`: the
client id to open the client card with, the cabinet's client number, and the
relationship status. Without `client.view` the section still names the client and
links to the identity — losing a permission never hides who the file is for. A
party flagged موكل المكتب with no client registration arrives with
`clientId: null` and is shown as such, linking to the party card instead. The
panel also appears in the sidebar of the **نظرة عامة** tab, so من نمثل is
answered on the first screen of the file.

**الأطراف** — `apps/web/src/components/case-parties-panel.tsx`. The same request,
with the firm's own client **excluded**: this section is the people and
organizations the client's matter is against or with. Each row shows the name,
type, and legal role, and links to the party card. No موكل المكتب badge appears
here, because no client does.

- Implemented: **ربط طرف بالملف** (`components/link-party-dialog.tsx`), gated on
  `party.manage`, links an existing party or records a new one and links it, in
  that order (`POST /parties` then `POST /dossiers/:id/parties`). It sends
  `isFirmClient: false` and offers no control to change that: naming موكل المكتب
  is a representation decision made on the client screens
  (`POST /clients/:id/dossiers`). A party is never promoted to a client as a side
  effect of being linked to a file.
- Not wired: editing a role and unlinking. `PATCH` and `DELETE` on
  `/dossiers/:dossierId/parties/:casePartyId` are implemented in the API; no
  row-level control is shown rather than simulating a write.

When those land: **تعديل الصفة** edits the involvement only, and **إزالة من
الملف** unlinks with a confirmation that says plainly that the party's record is
not deleted. There is no global party deletion in the UI.

## الجلسات والمواعيد

Route: `apps/web/src/routes/calendrier.tsx`

- Implemented: responsive week/list views over permission-filtered API hearings,
  deadlines, and explicit dossier next actions. Date boundaries use
  `Africa/Casablanca`; loading, partial authorization denial, error, retry,
  truncation, and empty states are distinct.
- Implemented: **برمجة جلسة** on the header, gated on `hearing.manage`, opens the
  shared hearing dialog with a debounced file picker and writes through
  `POST /hearings`.
- Implemented: **أجل جديد** beside it, gated on `deadline.manage`, records a
  deadline through `POST /deadlines` with the same file picker.

## المهام

Route: `apps/web/src/routes/taches.tsx`

- Implemented: tenant- and dossier-scoped persistent tasks grouped into overdue,
  due-today, and upcoming using the shared timezone-aware contract helper.
- Implemented: status and “assigned to me” filters, validated creation with a
  searchable dossier picker, and server-side completion. Loading, denied, error,
  retry, empty, and bounded-result states are Arabic and accessible.
- Implemented: **تعديل**, **إلغاء المهمة**, and **إعادة فتح** on every row of
  this page and of the file's task tab (`components/task-row-actions.tsx`,
  gated on `task.manage`). Cancelling and reopening each demand a reason of at
  least three characters, which the API stores and repeats in the audit trail;
  correcting a task cannot reach its state at all, because completion,
  cancellation, and reopening each have one audited writer. A pending task
  offers edit and cancel, a completed one offers reopen, and a cancelled one
  offers neither.
- Implemented: the create and edit forms are the same dialog
  (`components/task-dialog.tsx`) and both assign the task to an active member
  or leave it with the file's team — the update sends an explicit `null` for
  the team case, which is not the same request as omitting the field.

## الوثائق

Route: `apps/web/src/routes/documents.tsx`

- Demo: the table renders fictional rows from `apps/web/src/lib/mock-data.ts`
  with dossier, document name, source classification, version, and upload date,
  plus an empty state. The upload dialog validates file type (PDF, DOCX, DOC,
  JPG, PNG) and size (20 MB max) and requires a file to be selected before
  submission. Upload is a coming-soon placeholder — it shows a toast, does not
  insert fabricated rows, and does not write to localStorage. Accessible labels
  are provided on the search input, filter controls, and form fields.
- There is no documents module in `apps/api` and no document model in the Prisma
  schema, so this screen — and the الوثائق tab on a dossier, which filters the
  same fixture — has nothing to wire to. Secure storage and versioning are listed
  under **Not Built** below.

## المساعدون

Route: `apps/web/src/routes/equipe.tsx`

- Implemented: member table and detail panel over the real
  `GET /api/v1/memberships`, for the lawyer and the assistants the cabinet
  employs.
- Implemented: the access-mode radios and permission switches persist through
  `PATCH /api/v1/memberships/:id`. The API is the enforcement point
  (`docs/security/permissions.md`); the screen shows what it stores and hides no
  control that the server would ignore.
- Not wired: inviting a member (`POST /invitations`) and revoking an invitation
  (`POST /invitations/:id/revoke`). Both endpoints exist; there is no UI for
  either, so a new assistant is still onboarded out of band.

## الإعدادات

Route: `apps/web/src/routes/parametres.tsx`

- Implemented: cabinet identity, timezone, and member notification preferences
  load from and save to `GET/PATCH /api/v1/settings`. Updates require
  `cabinet.manage`, are tenant-scoped, audited, and retain the dirty/cancel
  workflow. The interface-language selector was removed — the product is
  Arabic-only.

## المصاريف والأتعاب

The dossier finance workspace supports cabinet-scoped invoices and immutable
partial payments. Invoice numbers are generated automatically in sequence per
cabinet and cannot be entered or edited manually. Invoices have no due date;
the remaining balance is calculated from the payable total minus all recorded
payments. The lawyer can apply a fixed 20% TVA option; when selected, the PDF
shows the VAT amount and adds it to the total. Members with `invoice.view` can
download a PDF export containing the business, lawyer, and client names plus
the MOWAKIL mark, and every download is audited.

## Not Built

Secure file storage and document versioning, appointments as their own screen,
notification files (ملف التبليغ), enforcement files (ملف التنفيذ), legal
templates, procedural deadlines and law 58.25 rules, Word generation, reports,
archive, notification delivery, and AI features are deferred
to later production milestones.

Authentication, authorization, tenancy, parties, clients, dossiers, hearings,
deadlines, and tasks are implemented in `apps/api`. Two different gaps remain,
and this catalogue distinguishes them per screen:

- **No backend at all** — documents (screen, upload dialog, and the dossier
  documents tab) remain deferred. Settings, notifications, and dossier
  activity are backed by the API.
- **Backend implemented, UI not wired** — client create/edit/archive and file
  attachment, party create/edit and case-party linking, invitations, dossier
  delete, assignments, and dossier access rules including emergency access.
  Hearing, deadline, and task writes are wired.

## المساعد القانوني

توفّر صفحة **المساعد القانوني** (`/legal-assistant`) بحثاً داخلياً باللغة العربية داخل قاعدة المعرفة القانونية المغربية المرفقة. يمر السؤال عبر تطبيع عربي، وتصنيف مجال ونيّة، وتوسيع للمفاهيم، وترتيب واعٍ بالمجال والنفاذ، وفحص صلة قبل عرض أي سند. يعرض المسار نتائج المصدر المفهرس، ورقم القانون، وحالة النفاذ، وعدد الجريدة الرسمية، وتاريخ النشر، ورابط المصدر الرسمي.

### قواعد الاستخدام الحالية

- لا يقدّم المساعد استشارة قانونية نهائية ولا يجيب من خارج المصادر المفهرسة.
- لا يعتمد غياب السند على التطابق الحرفي فقط: أسئلة الدين، وصحة العقد، وآجال الطعن تحصل على توجيه حذر أو فجوة معرفية دقيقة، ولا تُستبدل بنصوص غير مرتبطة.
- لا تظهر بطاقة المصدر إلا بعد اجتياز فحص الصلة والمجال والاختصاص والنفاذ؛ ويمنع الفحص النهائي إسناد مادة إلى جواب لا تؤيده.
- لا يحسب المساعد آخر يوم للطعن من تاريخ التبليغ وحده، ولا يغيّر النص النافذ بأثر رجعي.
- يجب على المحامي مراجعة آخر نسخة من الجريدة الرسمية والتحقق من تاريخ النفاذ قبل اعتماد أي نتيجة.
- قاعدة البداية الحالية فهرس محدود للقانونين 58.25 و03.23 كما وردا في ملف `morocco_lawyer_chatbot_rag_starter_v1 (1)`؛ لا يوجد حالياً توليد LLM أو embedding/vector store أو full-text service. تفاصيل المسار والحدود والعتبات في `docs/architecture/legal-assistant-retrieval.md`. توسيع الفهرس أو إضافة توليد نصي آمن يتطلب مصدر خدمة واختبارات ومراجعة صلاحيات مستقلة.
