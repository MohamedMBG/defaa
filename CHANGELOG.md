# Changelog

## Unreleased

- The password field on the sign-in and account-creation screens now has an eye
  button that shows or hides the typed password. It starts hidden and never
  submits the form. Its accessible label describes the next action.
- The legal research corpus now includes the commercial register chapter of the
  Moroccan Trade Code (articles 27–78, including 1-42), law 88.17 on electronic
  company creation, and implementing decree 2.22.92, including its gradual
  rollout rule. Citations link to the Ministry of Justice source texts and
  identify the transcriptions as unverified.
- Security: cleared every high and critical `pnpm audit` advisory (seroval,
  proxy-addr, shell-quote, TanStack Start, undici, nodemailer, zod, vite, and
  others) through dependency overrides so the CI dependency audit passes again.
  `nodemailer` moves to 10.x and `zod` to 4.6.6, which validates UUID variant
  bits; test fixtures were updated accordingly. No API or schema change.
- Security fix: invoices and payments now honour per-dossier access. A member
  holding finance permissions could previously list, read, export, edit, issue,
  cancel, and record or list payments on invoices of a dossier they were
  explicitly denied. Every such operation now answers exactly as for a
  nonexistent invoice, and invoice lists and their totals leave out files the
  member may not open. `GET /dossiers/:dossierId/invoices` now answers `404`
  for a missing or inaccessible file instead of an empty page.
- Fixed the in-app assistant failing on every question: the default Groq model
  reasons before replying and its reasoning used the whole reply budget, so the
  reply came back empty. Reasoning is now kept low and the budget raised.
- Added an Arabic calendar picker beside all editable date and date-time fields,
  including hearings, deadlines, tasks, dossiers, clients, finances, and reports.
  Date-time pickers include a time control.
- Added **التقارير** for dossier counts by category and city and client counts
  by party type. Reports now sit under ملفات, show charts, and accept inclusive
  date filters for dossier opening and client relationship start. Counts respect
  each member's dossier access and view permissions; archived records are excluded.
- Added repeatable fictional demo data for an existing owner cabinet, including
  varied client types, dossier categories, and cities.
- The party list (`GET /api/v1/parties`) and a single party read now say whether
  the cabinet represents each party (`client: { id, status, reference } | null`,
  archived clients reading as `null`), and the list can be narrowed with
  `isClient=true|false`. Both require `client.view`: without it the field is
  omitted and the filter is refused with `403`.
- New dossier form: the client and the opponents are gathered under «الأطراف»
  in one search-and-add list (a green «+» appears after choosing), with a
  «الموكل» radio to mark the firm's client. The form is horizontal and fits a
  laptop screen.
- Dossiers and clients can be edited straight from their lists (pencil button),
  including the dossier's internal and court references.
- The active sidebar section shows a green «+» to create a record of that kind.
- Mandatory fields across forms carry a red asterisk.
- Opening a dossier can now name all of its parties in one atomic request: the
  firm's client as an existing client, an existing party, or a new identity, and
  the opponents and other parties, existing or new. Nothing is written unless
  every party resolves inside the cabinet and the member holds `party.manage`
  and `client.create` for the rows the intake creates.
- A dossier's court reference, court, city, chamber, opening date, and notes can
  now be cleared on update by sending `null`.
- Legal answering is now off by default everywhere rather than only in the
  production Compose file. The bundled corpus is `IMPORTED_UNVERIFIED`, so a
  deployment that forgets the variable no longer serves unread legal text to a
  lawyer. The Render and Fly previews set it off explicitly as well.
- `pnpm license verify` checks a licence file offline against the issuer public
  key and a cabinet identifier, reporting status and expiry. The delivery gate's
  "an altered or foreign key fails" evidence is produced with it, instead of by
  pasting a bad licence into a running cabinet.
- Documented the client delivery target explicitly: the single-host Compose
  stack. The Render and Fly runbooks and configuration now say in their own
  headers that they are previews carrying no storage, scanning, mail, licensing
  or backup obligations, and that no real cabinet data belongs on them.
- Added `docs/security/incident-response.md` (severities, per-incident
  procedures, and the controller/processor split under loi 09-08),
  `docs/product/delivery-agreement.md` (delivered and excluded scope, licence
  and renewal, support, backup ownership, CNDP and processing-agreement
  prerequisites, termination export), and
  `docs/runbooks/delivery-evidence-log.md` (the per-install record that the
  delivery gate was walked).

- The legal assistant now opens in «استخدام النظام» mode, so greetings and
  how-to questions are answered as product guidance rather than being treated
  as unsupported legal research. Legal analysis remains an explicit mode.
- API deployment images now include the legal corpus source files for the
  audited, out-of-band ingestion command; normal application startup still
  never writes legal-corpus records.

- Unified طلبات التبليغ والتنفيذ into one Arabic RTL workflow. Requests can now
  be started from a dossier's Documents tab or the global التبليغ والتنفيذ page,
  with one request-type selector, searchable dossier selection, shared dossier
  prefill, type-aware validation, and the existing PDF/DOCX generation path.
  Legacy notification and enforcement records remain accessible and retain their
  existing permissions and exports.

- Fixed the Render free-preview containers: the edge image no longer carries
  the low-port Caddy capability rejected by Render, and the API now runs its
  migration-and-start sequence from an image-owned entrypoint.

- Added a deterministic Arabic RTL workflow inside each dossier for طلبات
  التبليغ والتنفيذ. Lawyers can choose a notification copy, executory copy, or
  combined copy request, review prefilled dossier and decision data, save a
  versioned draft, approve it, preview the A4 form, and download or print PDF
  and editable Word output. Requests are tenant- and dossier-permission gated,
  audited, and retained in dossier history.

- Copy-request forms now keep the current preparation visible while typed values
  are validated, and prefill applicant details from the dossier's firm client
  when available. Each value remains editable for that document only.

- Fixed draft saving under the tenant database role. Generated-document history
  now resolves the creator's display name outside the tenant transaction, so
  saving a request no longer fails with a database permission error on the
  global identity table.

- Rebranded the product, workspace packages, deployment configuration, login
  theme, generated exports, and GitHub repository as DEFAA. New cabinet
  licences use the `DEFAA1`/`defaa` identity; valid legacy licences remain
  verifiable for their existing cabinet and expiry term.

- Asking for a provision by its number now returns the provision. «أعطني نص
  الفصل 230 من قانون الالتزامات والعقود» is answered from the stored official
  wording, quoted whole with its source and version line, without asking a model
  to reproduce law it half-remembers; research questions still go through the
  grounded pipeline. The same question is understood written as ق.ل.ع، ق ل ع،
  بالأرقام العربية، or by catalogue code. A number the corpus does not hold now
  says which of the two things went wrong — the law was not recognised, or the
  law was recognised and the text is not stored — instead of asking the user to
  name a law they already named.

- The legal assistant now opens in an explicit Moroccan-law analysis mode. It
  can analyze anonymized facts, separate known facts from assumptions and
  missing information, and suggest source-supported next steps with citations.
  Up to six prior chat messages clarify follow-up questions but are not treated
  as legal evidence; neither chat nor stored dossiers are changed. Product-use
  guidance remains available as a separate mode.

- قانون الالتزامات والعقود joins the corpus: 1,311 provisions parsed from the
  Ministry's consolidated text, with source checksum and page references. Its
  transcription remains `IMPORTED_UNVERIFIED` until compared article by
  article; the version line also states that later amendments have not been
  verified.

- Fixed the legal assistant answering nothing at all: its default model,
  `llama-3.3-70b-versatile`, had been decommissioned by Groq, so every research
  question failed with a provider 404. The default is now
  `openai/gpt-oss-120b`.

- Closed every open dependency advisory before delivery: `qs`, which parses
  every query string the API receives, is pinned to 6.16.0 or later through an
  override, and the build tooling (`vitest`, `turbo`) is on its patched
  versions. `pnpm audit` now reports nothing at any severity.

- Kept sidebar settings and logout accessible on shorter desktop screens by
  scrolling the navigation independently of its pinned footer.

- Added Chromium acceptance tests to CI for internal owner onboarding, session
  persistence, logout/login, dossier display and cross-cabinet HTTP isolation.
  The harness supports Windows paths and starts its own isolated application
  servers. Production deployment acceptance remains a separate delivery gate.

- Moroccan legal corpus: eight codes are now stored under
  `legal-data/legislation/` instead of the catalogue alone, so the assistant
  answers from real text for obligations and contracts, civil procedure, family
  law, real rights, judicial organisation, judicial officers, and two lease
  laws. Every article is `IMPORTED_UNVERIFIED` and the screen says so; the other
  nine catalogued codes still return a
  knowledge gap.
- CI builds the api, worker, and web container images on every pull request, and
  publishes them to `ghcr.io` for `main` and every `v*` tag. The production host
  pulls a pinned `IMAGE_TAG` instead of compiling the workspace itself.
- Backups now capture the database and the document bytes together as one
  verified pair, with the application quiesced and a `pair-<stamp>.sha256`
  marker that is written only when both halves succeed. Documents can be
  restored into an empty bucket, every byte re-checked on the way in. The
  off-host encrypted copy is still manual and still required.
- A systemd timer watches the host every five minutes and pages an HTTPS
  receiver with fixed operational codes: container health, public readiness, the
  deadline-reminder loop, a missing or stale backup pair, disk bytes and inodes,
  and the licence expiry. Containers log to the host journal. There are no
  time-series metrics and no dashboard.
- Issuing, delivering and renewing a cabinet licence is written down in
  `docs/runbooks/licensing.md`.
- Corpus extraction no longer loses articles to the PDF's own page furniture.
  The Ministry's page numbers and footnote marks were being welded onto article
  headings, which is what reduced the civil-procedure code to 4% coverage, and
  inserted `66-1`-style articles were buried inside the article they follow.
  Civil procedure and real rights join the corpus at 644 and 329 articles.

- Replaced the remaining hardcoded English finance and assistant invite UI copy
  with Arabic catalogue entries, including invoice dialogs, payment methods, and
  invoice status badges.
- Wired party identity editing through the existing server-side permission and
  validation path, with type-locked Arabic form behaviour and focused coverage.
- Added fail-closed ClamAV scanning for document uploads and explicit document
  lifecycle transitions with tenant-scoped immutable version lineage.
- Added the first internal `ملف التبليغ` slice: tenant-scoped records, linked
  procedural steps, server-side dossier permissions, audit events, API routes,
  and an Arabic index screen. Recipient communication is intentionally out of
  scope.
- Added the foundation of the internal `ملف التنفيذ` workflow: linked judgment,
  client, debtor, procedural steps, tenant isolation, permissions, audit events,
  API routes, and an Arabic list screen.
- Added audited Arabic-font PDF and Word-compatible exports for notification and
  enforcement files, with document attachment endpoints and duplicate guards.

All notable user-visible changes to this project are documented here.
The format is loosely based on [Keep a Changelog](https://keepachangelog.com/).
The application is under active development and is not yet a production release.
Authentication, team, party, client, dossier, hearing, deadline, task, calendar,
and dashboard workflows are API-backed; document and several office-operation
surfaces remain explicitly fictional or incomplete.

## [Unreleased]

### Added

- **قاعدة المعرفة القانونية** — المساعد القانوني أصبح يجيب انطلاقاً من نصوص
  قانونية مغربية مخزَّنة ومُوثَّقة المصدر، لا من ذاكرة النموذج. عند طرح سؤال،
  يستخرج النظام أولاً الإحالات الصريحة («الفصل 230 من قانون الالتزامات
  والعقود»، «الفصل 230 ق.ل.ع»، «المادة 49 من مدونة الأسرة»)، ثم يبحث في قاعدة
  النصوص بثلاث طرق مجتمعة — مطابقة الفصل بالضبط، والبحث النصي الكامل، والبحث
  الدلالي — ويرتّب النتائج ويتحقق من صلتها، ولا يُرسل إلى النموذج سوى المقاطع
  المختارة. الجواب يعرض مراجعه في بطاقات مستقلة: اسم القانون، رقم الفصل، الجهة
  الناشرة، رابط المصدر إن وُجد، ومؤشرات «مصدر رسمي متحقق منه» و«نص منسوخ أو
  معدَّل». لا يمكن للنموذج أن يخترع مرجعاً: فهو لا يرى إلا معرّفات مبهمة
  (`SOURCE_1`, `SOURCE_2`) للمقاطع التي زُوِّد بها فعلاً، وكل معرّف لا يقابل
  مقطعاً يُرفض ويُحذف من الجواب. وإذا لم تكفِ المراجع المتوفرة، يصرّح المساعد
  بذلك بوضوح بدل الإجابة من فصل مجاور.

  Backend: `LegalKnowledgeModule` with `POST /api/v1/legal/ask` and
  `GET /api/v1/legal/codes` (both `dossier.view`). Hybrid retrieval over
  `legal_chunks` — exact reference, PostgreSQL full-text, and pgvector cosine —
  fused by rank, reranked on authority/currency/overlap features, and gated by a
  multi-signal relevance check before Groq is called at all. Legislation is
  shared reference data readable by every cabinet; a firm's private material is
  confined to it by row-level security, and no tenant connection can write the
  shared corpus. Article versions are never overwritten: an amendment retires
  the previous text, which stays retrievable for questions about earlier facts.
  See ADR 0016 and `docs/architecture/moroccan-legal-knowledge-base.md`.

- **استيراد النصوص القانونية**: `pnpm legal:ingest`, `pnpm legal:reindex`, and
  `pnpm legal:verify` import Moroccan legal sources from `legal-data/` —
  article-boundary chunking, Arabic normalization for search only, content
  hashing, and provenance per document. Idempotent: re-running updates what
  changed and creates no duplicate article. `legal-data/catalog.json` ships the
  canonical identity and aliases for sixteen Moroccan codes (ق.ل.ع، المسطرة
  المدنية، القانون الجنائي، المسطرة الجنائية، مدونة التجارة، مدونة الأسرة،
  مدونة الشغل، الشركات، الكراء السكني والتجاري، الحقوق العينية، التحفيظ
  العقاري، المحاكم التجارية، التنظيم القضائي، مهنة المحاماة). Six of the
  sixteen now ship their text as well — قانون المسطرة المدنية (58.25)، مدونة
  الأسرة، مدونة الحقوق العينية، قانون التنظيم القضائي، وقانونا الكراء السكني
  والتجاري — roughly 1,600 articles taken from بوابة عدالة and stored as
  `IMPORTED_UNVERIFIED`, meaning extracted from the official PDF but not yet
  read back against the publication article by article. The remaining ten codes
  still have identity and aliases only, and a question about them returns a
  knowledge gap rather than an answer. See `legal-data/README.md`.

- **اقتناء المصادر القانونية الرسمية بأمان**: أضيف سجل لروابط بوابة عدالة
  الرسمية وأمر `pnpm legal:fetch` لتحميلها وإعداد نسخة للمراجعة خارج المتن
  القانوني المعتمد. يتحقق الأمر من اكتمال أرقام المواد ومن عيوب ترتيب الحروف
  العربية، ولا يكتب النص المستخرج آلياً داخل قاعدة المعرفة. كما أدرج قانون
  المسطرة المدنية رقم 58.25 النافذ ابتداء من 23 غشت 2026 بدل النص المنسوخ،
  وأصبح `legal:verify` يعمل دون قاعدة بيانات ويبلغ عن القانون المطلوب إذا غاب
  ملفه التعريفي.

- المساعدون والملفات: أصبحت الصلاحيات الوظيفية قابلة للتخصيص لكل مساعد من
  شاشة المساعدين، بأسماء عربية واضحة. وأضيف تبويب **الوصول إلى الملف** داخل
  كل ملف للمخولين، حيث يمكن منح مساعد الوصول إلى ذلك الملف أو منعه منه
  صراحةً مع سبب محفوظ، ثم تعديل القرار أو إلغاؤه. تُنفذ هذه القرارات على
  الخادم وتُسجَّل في التدقيق؛ لا يكفي إخفاء واجهة أو تصفيتها في المتصفح.

- المساعد القانوني: أصبح مساعداً داخلياً لاستخدام النظام عبر Groq، مع ردود
  عربية، حماية من إرسال بيانات الملفات والموكلين، وتدقيق لا يحفظ نص المحادثة.
  كما أضيفت إمكانية فتح نموذج **إضافة طرف** من صفحة الأطراف للمستخدم المخوّل.

- المصاريف والأتعاب: أرقام الفواتير تُولّد تلقائياً بتسلسل خاص بكل مكتب، مع
  إمكانية تحميل نسخة PDF. أزيل تاريخ الاستحقاق من الفاتورة؛ ويمكن تسجيل دفعات
  جزئية متعددة إلى حين تسوية الرصيد. يمكن للمحامي اختيار إضافة TVA بنسبة 20٪،
  وتظهر بيانات المكتب والمحامي والموكل والشعار في نسخة PDF.

- المساعد القانوني: أضيف مسار استرجاع عربي واعٍ بالمجال والمفاهيم، مع بوابة
  صلة وفحص للاختصاص والنفاذ وسلامة الإسناد. أسئلة صحة العقد والدين وآجال
  الاستئناف لا تستبدل بفصول غير مرتبطة، وتحصل على فجوة معرفية أو أسئلة متابعة
  دقيقة عندما لا يكفي الفهرس الحالي.

- الملفات: أضيفت تصنيفات **مؤسسة الرئيس** إلى نوع الملف، ومنها الاستعجالي،
  الأمر بالأداء، الأوامر المبنية على طلب، الحجوزات، الإنذارات، الإحالة، وغرفة
  المشورة.

- الموكل: التعديل والأرشفة والربط بالملفات — the client card now edits the
  representation (reference, status, client-since, notes) without touching the
  party's identity, which stays on the party card it links out to. **أرشفة
  الموكل** is the soft delete: it keeps the record, the party, and every past
  designation, and only removes the client from the default list — offered just
  to `client.archive` and hidden once the client is already archived, with
  restoring done by setting the client back to `ACTIVE`. **ربط بملف** records
  that the firm acts for the client in a chosen file, asking the legal role the
  file's party list needs, and each file row carries **إزالة من الملف** that ends
  the representation while leaving the party in the file.

- الإعدادات والإشعارات وسجل النشاط — cabinet settings now persist through a
  tenant-scoped API, the notification bell reads and marks persisted member
  notifications, and dossier activity loads durable dossier records and
  append-only internal notes instead of browser-only state.

- الموكل والأطراف — the file workspace now answers "من هو موكلي؟" and "من هم
  الأطراف؟" as two separate questions. The dossier's **الموكل** gets its own
  section naming the person or company the firm represents, with a link into
  their client card and the cabinet's client number, and it also sits in the
  sidebar of نظرة عامة so the answer is on the first screen of the file. The
  **الأطراف** section beside it lists only the people and organizations the
  client's matter is against or with — the firm's own client no longer appears
  there behind a badge. **ربط طرف بالملف** links an existing party or records a
  new one and links it, and it can never register that party as a client: naming
  موكل المكتب stays a decision made on the client screens.

- إضافة ملف now starts with **الموكل**. Opening a file asks first who the firm
  represents and in what legal capacity in that specific matter, then the file's
  own details, and it links the two in one write the way the API does. The form
  previously omitted the client entirely and was rejected by its own validation,
  so no dossier could be created from the Arabic application at all.

- المهمة — the task lifecycle the API already exposed is now reachable. Every
  row on المهام and on the file's task tab offers تعديل, إلغاء المهمة, and
  إعادة فتح according to the task's own state, and the two that change state
  demand a reason that is stored and audited. Creating and correcting a task now
  share one dialog, and both can assign it to an active member or leave it with
  the file's team.

- الأجل — the Arabic application now records and settles deadlines. A new
  الآجال tab on the file lists that dossier's deadlines with urgency computed in
  the cabinet timezone, and the calendar gains **أجل جديد** beside the hearing
  action. Every state change goes through the endpoint that owns it rather than
  a field edit: rescheduling takes the new date and a required reason so the
  previous one survives in the audit history, cancellation takes a required
  reason because it is the only removal there is, completion accepts an optional
  note describing how the period was met, and verification of a critical date is
  a separate `deadline.verify` action that the API refuses to repeat. The edit
  form omits the due date entirely and points at تأجيل, so no silent PATCH can
  move an appeal period.

- الجلسة — the Arabic application now writes hearings instead of only reading
  them. A sitting is scheduled from the file's quick actions or from the calendar
  through one dialog that validates with `hearingCreateSchema`, the schema the
  API parses with; the same dialog corrects an unsettled sitting through
  `PATCH /hearings/:id`, sending only the fields that carry a value so a blank
  optional field never erases a stored court or bench. The file's الجلسات tab
  lists that dossier's real sittings with their status, purpose, court, recorded
  result, and cancellation reason, and الجلسة القادمة in the header is now the
  file's own earliest scheduled sitting. The post-hearing dialog is wired to
  `POST /hearings/:id/result`: the outcome, its follow-up sitting, and the
  file's next legal action are collected once and applied in a single atomic
  call, and the confirmation step lists exactly those records — the timeline
  event and the reminder it used to promise have no backend and are no longer
  claimed. Every control is gated on the permission the API enforces
  (`hearing.manage` to schedule or correct, `hearing.record_result` to settle),
  a second outcome is refused with the API's own `HEARING_ALREADY_SETTLED`
  message rather than overwritten, and the prototype's local-state outcome
  assistant is removed.

- المهمة — persistent dossier tasks across contracts, Prisma/PostgreSQL, NestJS,
  and the Arabic web application (`20260826000000_task`). Tasks are always owned
  by one cabinet and one dossier, may be assigned only to an active member of
  that cabinet, and use `PENDING`, `COMPLETED`, or `CANCELLED` rather than hard
  deletion. Completion, reasoned cancellation, and reasoned reopening are
  dedicated audited operations; ordinary updates cannot mass-assign lifecycle
  state, and due-date changes preserve both the previous and new values in the
  audit trail. Version-conditional writes prevent concurrent lifecycle clicks
  from both succeeding. Forced RLS and composite tenant foreign keys protect
  every row even outside the service layer, while inaccessible dossiers vanish
  from both results and counts and remain indistinguishable from missing records
  by id. The task page now loads real bounded data, groups urgency in the
  Casablanca timezone, filters by state or the signed-in assignee, creates tasks
  through a searchable dossier picker, and persists completion. The dashboard
  and dossier task tab use the same source and permission boundary. The
  development seed contains fictional overdue, due-today, upcoming, and
  completed tasks; database and API integration suites cover tenancy, explicit
  denial, lifecycle, audit redaction, and idempotency.

- الجلسة and الأجل — the `Hearing` and `Deadline` models in
  `packages/database` and their contracts in `packages/contracts` (migration
  `20260822000000_hearing_and_deadline`). A hearing records one sitting of a
  court on one file: when it sits, why, in which court, chamber, room, and
  before which bench, and — once it has taken place — what it produced. Court
  and chamber are stored on the hearing rather than read from the file, because
  a matter moves from first instance to appeal and each past sitting must keep
  saying where it actually sat. A hearing is **never deleted**: cancellation is
  the only removal, with a stamped time and a required reason, and a
  postponement links the old sitting to the new one so تأجيل reads as a chain.
  The outcome has exactly one writer — the record-result operation — so a
  hearing marked as held with no result, or one still scheduled while carrying
  a result, is not a state the system can reach; database CHECK constraints say
  the same under concurrency.
  A deadline is treated as the safety-critical record it is: it stays active
  until a person completes it, cancels it **with a stored reason**, or formally
  reschedules it, and the status vocabulary deliberately contains no
  "dismissed" and no "snoozed" value, so reading or clearing a future
  notification has nothing to write and can never mark an appeal period as met.
  Moving a date is a separate operation that demands a reason, because the
  previous value has to survive in the audit history — the ordinary edit cannot
  reach the date at all. Critical deadlines carry independent verification by a
  second member, which is its own permission and writes only its own two
  columns, so nobody can verify a date by editing the record they are checking.
  Overdue is computed from the date, the state, and an explicit instant rather
  than stored, so a reminder job that fails to run can never make a missed
  deadline look met, and "due today" is decided in the cabinet's timezone rather
  than the server's. Both records are tenant-owned under the existing row-level
  security, both reference their file with a composite key that makes attaching
  one to another cabinet's matter impossible even for a superuser, and deleting
  a file can never erase what happened in it. Purely additive with nothing to
  backfill: no existing column was read or reinterpreted, and **no permission
  was added and no role preset widened** — the six hearing and deadline
  permissions have existed since the authorization core landed. `pnpm db:seed`
  now writes a few fictional dossiers with an overdue deadline, one due today, a
  verified critical deadline, and a postponed hearing so those screens have
  something real to render.
  The HTTP surface for both now exists in `apps/api` — the calendar and the
  file's الجلسات and الآجال tabs, scheduling, correcting, the post-hearing
  workflow, and the four deadline transitions. The rules above are enforced
  rather than merely modelled: recording a hearing result settles the sitting,
  schedules the follow-up, links the two, and updates the file's next legal
  action in **one transaction**, so a lawyer who loses their connection midway
  finds the file as it was rather than half-updated; a sitting or a period that
  has already been settled refuses a second outcome instead of quietly
  overwriting the first; moving a deadline records the date it had, the date it
  now has, and the reason, because nothing else keeps that history; and a member
  answerable for a deadline must be an active colleague in the same firm.
  Every list, every count, and every lookup by id is filtered by the caller's
  access to the underlying file before the query runs — so a file a member may
  not open contributes no row, no calendar entry, and no number to a dashboard,
  and asking for one of its hearings by id is answered exactly as though it did
  not exist. The Arabic screens follow in the next slice.
- The الملفات list (`/dossiers`) is wired to the real `GET /api/v1/dossiers`
  (ADR 0010): server-side search, status filter, and pagination, mirroring the
  الموكلون list. `apps/web/src/lib/api/dossiers.ts` validates the response
  against the actual `DossierSummary` shape, so the table shows only fields the
  endpoint really returns — no client name, responsible member, or urgency, all
  of which the mock rows fabricated. The dossier detail route and its tabs are
  unchanged and still run on mock data.

- The dossier detail route (`/dossiers/:id`) is wired to the real
  `GET /api/v1/dossiers/:id`: identity header, restricted badge, and the
  explicit next action come from the live record; loading, unauthorized, and
  not-found states are handled explicitly, and a missing dossier reads the
  same as one the caller cannot access — the API itself never discloses the
  difference. The timeline and hearings tabs, which previously showed the same
  fixed set of fake events for every dossier regardless of its id, now show an
  honest empty state on a real dossier instead: no timeline or hearing backend
  exists yet, and showing invented history for a real legal file would be
  fabrication. Documents and tasks still filter local mock rows by the
  dossier's reference and so read empty too, and the post-hearing dialog
  remains a local-only demo.

- `GET /api/v1/auth/session` — the caller's own session context: their user id
  and display name, the active cabinet, and the active membership's status, role
  preset, dossier access mode, language, and explicit permission grants. It is
  the one endpoint a client may call before it knows anything about itself, and
  it unblocks the web app, which until now had no way to tell whether anyone was
  signed in. Public at the controller level like its sibling auth routes — a
  permission requirement would be circular — and `404` while
  `AUTH_SESSIONS_ENABLED=false`.
  It **resolves no session of its own**: it reads what `AuthContextMiddleware`
  already resolved from the signed cookie, so the cookie is still verified in
  exactly one place, and `permissions`, `status`, and `accessMode` come from the
  very subject the permission guard evaluates rather than a second query or the
  role preset's defaults — what the interface is told it may do and what the API
  will actually allow cannot drift apart. The response covers the **active**
  cabinet and membership only: a user with memberships in several cabinets learns
  nothing about the others. Every unauthenticated cause — no cookie, tampered
  cookie, expired session, revoked session — returns one identical `401`, and a
  non-ACTIVE membership is reported honestly with its status rather than refused,
  preserving the middleware's existing policy that leaves that refusal to the
  guard's `403`. No session id, token, OIDC claim, email, other membership, or
  internal column is returned, and the shared `sessionIdentitySchema` in
  `@defaa/contracts` is `.strict()` so the shape cannot grow silently.
  No permission was added, no preset widened, no model, migration, RLS policy, or
  database grant changed.

- الموكل — the client model and `/api/v1/clients` (ADR 0013). `Client` is the
  firm's representation relationship with a `Party`, not a second copy of that
  party: it stores the party reference, an optional cabinet client number,
  status, since-date, and relationship notes, and no name, CIN, RC, ICE, phone,
  or address at all. So the same human is a client of one cabinet and an ordinary
  opposing party in another with one identity row apiece, a client exists before
  any dossier does, one client holds many dossiers, and one dossier has many
  clients. A party may be a client at most once per cabinet — enforced by the
  database, and re-registering an archived client revives that same row rather
  than stacking a second. A composite foreign key makes a client that references
  another cabinet's party impossible even for a superuser.
  **No Client–Dossier table was added**: `case_parties.is_firm_client` remains
  the single source of truth for موكل المكتب, unchanged and not reinterpreted, so
  `POST /clients/:id/dossiers` writes exactly that flag and requires a legal role,
  and unlinking clears it while leaving the party in the file — their involvement
  is legal history, only the representation ended. Existing party and case-party
  behaviour is untouched, and nothing was backfilled. `DELETE /clients/:id`
  archives under the same CHECK constraint a dossier uses. The existing
  `client.view` / `client.create` / `client.update` / `client.archive`
  permissions were reused with no preset widened; every dossier-touching route
  additionally resolves per-dossier access, so a client never becomes a way to
  see a file, and every write is audited with ids only.
- Emergency access recovery — `POST /api/v1/dossiers/:id/emergency-access`
  (ADR 0012). Access rules are revocable, so a cabinet could revoke the last
  effective ALLOW on a confidential file and strand it permanently: nobody could
  open it, and nobody could write a rule for it either, because the write path
  resolves dossier access first. An owner or administrator (`cabinet.manage`) can
  now recover one such file with a required justification. It is not a bypass —
  the service feeds the evaluator's own `ownerEmergencyAccess` input and takes its
  answer, so an explicit DENY still refuses, a membership with no dossier access
  still refuses, and an existing rule is never rewritten. Recovery persists an
  open-ended ALLOW for the caller on that one dossier and nothing else: no
  cabinet-wide grant, no functional permission, no second file. Repeating it
  writes no second rule. Every recovery is audited at CRITICAL severity and every
  refusal at WARNING, with ids only — the justification is stored on the rule,
  labelled as break-glass, where a reviewer sees it beside the access it bought.
- Per-dossier access rules under `/api/v1/dossiers/:id/access-rules` — list,
  create, update, and revoke the explicit ALLOW/DENY exceptions that decide who
  may open one file (ADR 0011). `DossierAccessRule` and
  `canManageDossierAccessRule` had existed since the foundation with nothing
  calling them; this connects them. Rules carry a required reason and an optional
  validity window (`validFrom` inclusive, `validUntil` exclusive), one per
  (dossier, membership) — a duplicate is refused rather than overwriting an
  existing decision, and revoking removes the row so a stale ALLOW can never keep
  granting access. Reading needs `dossier.view`; writing needs the new
  `dossier.manage_access`, held by the OWNER, ADMINISTRATOR, and LAWYER presets
  (`20260813000300_dossier_manage_access_permission` backfills it) so a lawyer can
  open their own confidential file to a colleague without cabinet-wide team
  administration. An assistant receives it only by explicit grant. The dossier is
  resolved before the policy check, so nobody can hand out access to a file they
  cannot open themselves, and an unreachable file stays a `404`.
- Restricting a dossier no longer locks out the person doing it. Because a
  confidential file requires an explicit ALLOW under every access mode, marking
  one — or creating one already marked — now guarantees the caller an effective
  ALLOW in the same transaction: created if absent, left alone if already there,
  and the whole operation refused with a stable `409` if the caller carries a DENY
  or a lapsed rule, because reversing someone else's decision about them silently
  would be worse than refusing. The dossier update and the rule both land or
  neither does, and the automatic rule is audited as
  `dossier.access_rule.self_preserved`.
- الملف — `Dossier` and `DossierAssignment` in `packages/database`,
  `packages/contracts`, and `apps/api/src/dossiers/` (ADR 0010, migration
  `20260813000000_dossier`). A dossier carries the matter itself: the cabinet's
  own file number (unique per cabinet), the tribunal reference, title, category,
  procedural stage, lifecycle status, court/city/chamber, opening date, the
  explicit next action and its date, a confidentiality flag, and notes. It
  carries no party identity fields and no `clientId`, so who is involved —
  including موكل المكتب — stays in `Party`/`CaseParty` and is never stored twice.
  `DELETE` archives rather than deletes: `status = ARCHIVED` and `archived_at`
  are written together, a database CHECK keeps them from disagreeing, and the
  file's parties, links, and access rules survive untouched.
- `case_parties.dossier_id` and `dossier_access_rules.dossier_id` are now real
  foreign keys (`20260813000100_dossier_foreign_keys`). Both columns had pointed
  at a table that did not exist. The migration counts orphaned rows and aborts
  with an actionable message rather than deleting them — they record who was
  involved in a matter and what access was decided — with both remediations
  documented in `docs/runbooks/migrations.md`. It is a separate migration from
  the table creation precisely so the abort leaves `dossiers` in place and the
  documented recovery is possible.
- `dossier.assign`, a dedicated permission for staffing a file, held by the
  OWNER, ADMINISTRATOR, and LAWYER presets and grantable explicitly on any
  membership (`20260813000200_dossier_assign_permission` backfills it). Adding a
  colleague to a dossier no longer rides on `dossier.update`, which the
  LEGAL_ASSISTANT preset holds: an assistant who may edit a matter must not
  thereby be able to hand a colleague access to it. A lawyer can staff their own
  file without any team-administration permission. The assignment itself grants
  no dossier action — it only satisfies `isAssigned`, and `canAccessDossier`
  stays authoritative.
- Per-dossier access is evaluated against real data. `DossierAccessResolver` no
  longer hardcodes `isRestricted` and `isAssigned`: it reads the dossier's flag,
  the caller's assignments, and their effective access rules, and defers the
  decision to the unchanged `canAccessDossier`. All five access modes now
  behave as specified — an explicit DENY beats an assignment and an ALLOW, an
  `ASSIGNED_ONLY` member sees exactly their assignments, `SELECTED_ONLY` reads
  only explicit ALLOWs, and a confidential file stays invisible without one.
  Dossier lists are filtered in SQL so pagination and totals never disclose a
  file the caller cannot open, then re-checked by the evaluator itself.
- Dossier endpoints under `/api/v1/dossiers`: list (paginated, searchable by
  title or either reference, filterable by status/category/stage, archived
  hidden by default), read, create, update, archive, and assignment
  list/create/remove. Reads need `dossier.view`, writes `dossier.create` /
  `dossier.update` / `dossier.archive`, and changing a file's confidentiality
  additionally needs `dossier.restrict`. Every denial is `404` — an inaccessible
  file, another cabinet's file, and a nonexistent id are indistinguishable — and
  every write is audited with ids and closed vocabulary only.
- Development bootstrap: `pnpm db:seed` creates a fictional development cabinet,
  one ACTIVE OWNER membership, and that membership's grants, then leaves a
  PENDING OWNER invitation so a real OIDC login can claim it through the
  ordinary accept-on-login path. Idempotent, refuses to run with
  `NODE_ENV=production`, prints no secret, and changes no policy. It exists
  because nothing in the application creates a cabinet and nothing should — a
  firm is onboarded out of band, never through public registration
  (`AGENTS.md` §1.1). See `docs/runbooks/local-development.md`.

### Changed

- المساعد القانوني: نصوص القانون لم تعد مخزّنة داخل المتصفح. الفهرس المحلي
  المضمَّن في واجهة الويب أُزيل لأن نسخة ثانية من القانون تُصان بشكل منفصل لا
  يمكن إلا أن تتعارض مع قاعدة المعرفة؛ أصبح الخادم هو المرجع الوحيد. ما بقي في
  المتصفح هو تحديد الوجهة فقط: سؤال عن استعمال النظام أم سؤال قانوني.

  `apps/web/src/lib/legal-assistant.ts` is reduced to that routing decision.

- `POST /api/v1/assistant/legal-research` is replaced by
  `POST /api/v1/legal/ask`. The old route asked Groq to recall Moroccan law and
  rebuilt its "sources" by pattern-matching article numbers out of the model's
  own answer, attaching a portal home page to each — provenance the system never
  had. It existed only in unreleased work. `POST /api/v1/assistant/chat` is
  unchanged and remains product-use guidance only.

- `LEGAL_RESEARCH_MODEL` now names the model that writes the answer from
  retrieved passages and accepts any Groq model id; it defaults to
  `llama-3.3-70b-versatile`.

- Local PostgreSQL moves to `pgvector/pgvector:pg16` (same server and major
  version, plus the `vector` extension). Run `pnpm infra:up` and
  `pnpm db:migrate` after pulling. A managed deployment must have pgvector
  available before migrating.

### Fixed

- إضافة ملف could never succeed. The form built a payload without the client the
  API requires, so its own validation rejected every submission before a request
  was sent. It now asks for الموكل first.

- The Arabic labels of the dossier intake form were missing from the catalogue
  entirely, so the dialog rendered raw key names (`dossier.field.title`) as field
  labels. The file list's موضوع column was headed **الموضوع / الأطراف** although
  it shows only the subject, and the search box promised searching **بالطرف**
  although the endpoint matches the subject and the two references. Both now say
  what they do.

- Dossier detail was unreachable: TanStack flat routing made `dossiers.tsx` the
  parent layout of `dossiers.$id.tsx`, and the list component renders no
  `<Outlet />`, so `/dossiers/:id` silently rendered the dossier list instead of
  the file. The list routes are now `dossiers.index.tsx` and `parties.index.tsx`,
  which lets the router supply a pathless parent that renders the outlet. URLs
  are unchanged.

### Changed

- The web prototype now reads as a single Arabic law-firm product (ADR 0008).
  The French catalogue, the FR/AR switcher, and the interface-language setting
  are removed; `apps/web/src/lib/i18n.tsx` holds one Arabic catalogue and the
  document is server-rendered with `lang="ar" dir="rtl"`. The fictional demo
  data, page titles, meta descriptions, the 404 and error screens, and the
  server-side fallback error page are Arabic. Terminology is standardised:
  لوحة التحكم for the dashboard, الموكلون (never العملاء), الملفات، الجلسات
  والمواعيد، المهام، الوثائق، المساعدون (was الفريق)، الإعدادات, and the
  إضافة/تعديل/حفظ/إلغاء action vocabulary. The sidebar is grouped into core work,
  office management, and a pinned الإعدادات, and the disabled `المالية`
  placeholder — a navigation item with no route — is gone. Empty states were
  added to the dashboard deadline/task sections, the calendar list, the document
  table, and the assistants table. Presentation layer only: no schema, migration,
  API contract, or route change.

- Product scope narrowed to internal law-firm software, recorded in ADR 0007 and
  `AGENTS.md`. The system serves only lawyers and the assistants they create —
  no client portal, public registration, public case tracking, lawyer directory,
  consultation requests, or marketplace. The user interface is Arabic-only and
  fully RTL; source-code identifiers stay English. The sidebar, dashboard, and
  dossier workspace are respecified around law-firm operations, and ملف التبليغ
  and ملف التنفيذ become first-class dossier-linked records. Documentation only:
  no runtime behaviour changed. The prototype's French catalogue and the `fr`
  locale are now legacy and scheduled for removal; they must not be extended.

### Added

- Client detail page (`/clients/:id`): clicking a موكل opens their record —
  identity header with type, account status and file count, **معلومات الموكل**
  showing only the fields that client has, and **ملفات الموكل** listing every
  file the firm holds for them, each opening the file workspace. The file list
  and the count beside the name are filtered through the same per-file access
  rule as the party screens, so a confidential file the viewer cannot open is
  absent rather than hinted at.
- Quick actions on the file workspace: إضافة جلسة، إضافة مهمة، رفع وثيقة، and
  إضافة طرف, each gated on the permission the API enforces for it. إنشاء ملف
  تبليغ and إنشاء ملف تنفيذ appear disabled with a "not active yet" tooltip —
  they have no model or service behind them, so they are shown as the intended
  workflow rather than as controls that would do nothing.
- الأطراف UI in `apps/web`: a parties list (paginated, debounced search over
  name/CIN/RC/ICE/phone, type filter), a party detail page showing only the
  fields that party has, create/edit forms that adapt to the party type, and an
  الأطراف tab in the file workspace. From a file, a party can be picked from the
  cabinet's existing records or created and linked in one pass; both paths end on
  the same **الصفة في الملف** + **موكل المكتب** step. Removing a party from a
  file unlinks it and says so — the party record is never deleted. Party types
  and legal roles resolve through one mapping over the `PARTY_TYPES`/`PARTY_ROLES`
  vocabularies in `@defaa/contracts`, and the create form validates with
  the same `partyCreateSchema` the API parses with, so the client cannot accept
  what the server refuses. Reads are gated on `party.view` and writes on
  `party.manage`; a party's related files — and the count derived from them — are
  filtered through the production `canAccessDossier` evaluator, so a file the
  viewer cannot open never appears and cannot be inferred.
- الأطراف — `Party` and `CaseParty` in `packages/database`, `packages/contracts`,
  and `apps/api/src/parties/` (ADR 0009, migration `20260809000000_party`). A
  dossier is no longer limited to one client and one opponent: it holds any
  number of parties in any combination of roles. `Party` is a reusable identity
  (person, company, organisation, administration) with type-appropriate optional
  identifiers — a person has a CIN, an entity an RC/ICE — and no legal role.
  `CaseParty` carries the role, because the same person is مدعى عليه in one file
  and مستأنف in the next, plus `isFirmClient`, the explicit marker for
  موكل المكتب (the firm acts for the plaintiff in one matter and the defendant in
  another, so it is never inferred from the role). REST routes under `/parties`
  and `/dossiers/:id/parties` create, update, search (paginated), link, relink,
  and unlink; all tenant-scoped under RLS, gated by the new `party.view` and the
  existing `party.manage`, and additionally filtered by per-dossier access so a
  party never discloses a file the caller cannot open. Unlinking and archiving
  are soft deletes that preserve case history, and party identifiers are indexed
  but never unique — duplicate detection is advisory, reported for a human to
  merge, never a blocked write. Additive migration: no existing table, column, or
  row was altered, and `party.view` is backfilled to every membership already
  holding `party.manage`.
- Invitation list & revoke in `apps/api`: `GET /api/v1/team/invitations`
  (`team.view`) lists the cabinet's still-pending invitations, and
  `POST /api/v1/team/invitations/:id/revoke` (`team.invite`) sets a pending
  invitation to `REVOKED` so `acceptForLogin` can no longer consume it. Both
  are tenant-scoped through `withTenant`; revoke is non-disclosing
  (`404` for missing, already-revoked, or cross-cabinet invitations) and
  audited (`team.invitation.revoked`). Resend is intentionally omitted until
  email delivery exists — there is nothing to send yet.
- Cross-cabinet tenant-isolation integration suite in `apps/api`
  (`tenant-isolation.integration.test.ts`, M1 exit gate): proves the
  `withTenant` + RLS repository pattern denies cross-cabinet access at the
  service layer — `listMemberships` returns only the caller's cabinet rows,
  `updateMembership` on another cabinet's membership is non-disclosing
  (`NOT_FOUND`, never a `DENIED` that would confirm the row exists), and
  invitation uniqueness is cabinet-scoped so a pending invite in one cabinet
  never leaks as a false `409` in another. DB-gated like the sibling
  integration tests; runs in CI against live Postgres.
- Team invitations end-to-end in `apps/api`: `POST /api/v1/team/invitations`
  (`team.invite`) creates a pending `Invitation` (migration
  `20260804010000_invitation`, tenant-owned with RLS) after the
  `canInviteMembership` policy, seeding the accepted membership's grants;
  duplicate emails return `409`. Invitees have no OIDC identity yet, so the
  invitation — not a placeholder user — holds the pending state. On the invitee's
  first sign-in, `completeLogin` consumes a pending invitation matching their
  verified email, creating and activating their membership with the seeded
  grants and marking the invitation accepted. Both paths are audited. Verified
  end-to-end against a live Postgres (create, duplicate, deny, and accept-on-login).
- Team membership administration API in `apps/api`: `GET /api/v1/team/memberships`
  (lists the cabinet's memberships) and `PATCH /api/v1/team/memberships/:id`
  (role preset, granular permissions, access mode, status, language). The
  permission guard gates the routes; `TeamService` re-checks the full
  `canAdministerMembershipUpdate` policy server-side, applies the change and any
  permission-grant replacement in one tenant-scoped (`withTenant`) transaction,
  bumps `accessVersion` so the change takes effect on the next request, and
  writes an audit event. Denials (self-modification, missing permission,
  deactivated target, unheld-permission grant, owner-preset without
  `cabinet.manage`) return non-disclosing responses. A live-Postgres integration
  test covers the apply path (grants, `accessVersion`, audit) and every deny
  path.
- Append-only `AuditService` writing security/administrative events on the base
  connection (outside the tenant transaction, so a tenant-scoped failure cannot
  roll back the audit trail), with redacted id-only metadata.
- The authentication middleware now also exposes the resolved caller's user and
  membership ids on the request, for audit attribution and self-modification
  checks.
- OIDC login endpoints in `apps/api` (`GET /api/v1/auth/login`,
  `GET /api/v1/auth/callback`, `POST /api/v1/auth/logout`) completing the
  authentication loop. `AuthService` drives the authorization-code flow
  framework-free: `beginLogin` stores state/nonce/PKCE-verifier in a short-lived
  HMAC-signed auth-request cookie and redirects to the provider; `completeLogin`
  validates the returned state (CSRF), exchanges the code, verifies the id_token,
  provisions the `User`, resolves the first active membership, and opens a
  session; `logout` revokes it. The controller is thin Express glue setting
  HTTP-only/`Secure`/`SameSite` cookies. Every `completeLogin` branch (disabled,
  missing/expired auth request, state mismatch, verification failure, no active
  membership, success) is unit-tested with mocked collaborators. Cabinet
  selection for users with multiple memberships is deferred.
- OpenID Connect client in `apps/api` (`auth/oidc-client.ts`) adding the network
  and signature steps to the protocol core: provider discovery
  (`/.well-known/openid-configuration`), authorization-code exchange at the token
  endpoint, and id_token verification against the provider JWKS via `jose`
  (RS256 signature, then issuer/audience/expiry/nonce claim checks). HTTP and
  key-resolution dependencies are injectable, so discovery, exchange, and every
  verification path (valid, wrong-nonce, wrong-key) are covered offline. The
  login/callback/logout endpoints that drive it land in the following slice.
- Session store and authentication middleware in `apps/api`, connecting the
  session cookie to request authorization. A `Session` Prisma model (migration
  `20260804000000_session`, tenant-owned with RLS) holds the authoritative
  identity, expiry, and revocation; `SessionService` creates, resolves (only
  when unexpired and unrevoked), and revokes sessions on the base connection
  since the tenant is unknown pre-auth. `AuthContextMiddleware` reads the signed
  cookie, resolves the session and membership, and sets `request.authzSubject`
  (consumed by the permission guard) and the request cabinet id (consumed by
  `PrismaService.withTenant`); any failure leaves the request unauthenticated.
  `buildAuthzSubject` drops grant names outside the current permission
  vocabulary so a stale row cannot widen access. No-op when sessions are
  disabled. The OIDC login/callback/logout endpoints that create and revoke
  these sessions land in the following slice.
- Signed session-cookie core in `apps/api` (`auth/session-cookie.ts`):
  HMAC-SHA256 signing of an opaque session id + expiry with `SESSION_SECRET`,
  and constant-time verification that rejects tampered, wrong-secret, malformed,
  or expired cookies before any database lookup. The authoritative session
  record (user, membership, revocation) lives in the database; the session store
  and the middleware that resolves a cookie to `request.authzSubject` land in
  following slices.
- NestJS request tenant-context and permission enforcement in `apps/api`: a
  request-context middleware that stamps every request with a correlation
  `requestId` (honouring an inbound `x-request-id`), a `@RequirePermission`
  route decorator, and a global `PermissionsGuard` that turns the pure
  `authorization` decisions into request enforcement — 401 when
  unauthenticated, non-disclosing 403 for inactive membership or a missing
  permission. Routes without the decorator stay public. Resolving the caller's
  membership onto the request (`authzSubject`) remains the OIDC session layer's
  job in a later slice; database-connection scoping to `dossier_app` with the
  per-request `app.current_cabinet_id` setting also lands separately.
- Runtime tenant Row-Level Security enforcement: `PrismaService.withTenant`
  runs each tenant-scoped query in a transaction that drops to the non-superuser
  `dossier_app` role and sets the `app.current_cabinet_id` GUC via bound
  parameter (`SET LOCAL`, so pooled connections never leak tenant context), so
  RLS is enforced at runtime rather than bypassed by a superuser connection. The
  `cabinetId` is UUID-validated before it reaches the database. A live-Postgres
  integration test proves per-cabinet read isolation, `WITH CHECK` rejection of
  cross-cabinet writes, and non-UUID rejection. The database package now
  generates the Prisma client as its build step so dependent apps type-check and
  build against it.
- OpenID Connect protocol core in `apps/api` (`auth/oidc.ts`), dependency-free
  and provider-independent: authorization-code request building with PKCE
  (RFC 7636, S256), `state`/`nonce` generation, callback validation with state
  (CSRF) checking, and id_token claim validation (issuer, audience/`azp`,
  expiry with clock skew, nonce replay, subject). Discovery, token exchange,
  JWKS signature verification, and session persistence land in later slices.
- Identity and tenancy schema: `User` (global OIDC identity), `Membership`,
  `PermissionGrant`, and `DossierAccessRule` Prisma models with the first real
  migration (`20260730000000_init`) and an offline schema/migration parity test.
- PostgreSQL Row-Level Security as tenant defence-in-depth (Plan §6, §8):
  migration `20260803120000_tenant_rls` enabling forced RLS on `cabinets`,
  `memberships`, `permission_grants`, and `dossier_access_rules`, keyed on an
  `app.current_cabinet_id` connection setting via `app_current_cabinet_id()`; a
  non-superuser `dossier_app` role; and a live-Postgres integration test proving
  per-cabinet isolation, fail-closed behaviour when unscoped, and `WITH CHECK`
  rejection of cross-cabinet writes. CI now runs a Postgres service and applies
  migrations so the isolation test executes on every pull request.
- Pure authorization core in `@defaa/contracts`: functional permission
  vocabulary, role-preset default grants, dossier access modes, and
  `hasPermission` / `canAccessDossier` / `canPerformOnDossier` evaluation with
  auditable deny reasons (explicit-deny precedence, restricted-dossier allow
  requirement, owner emergency access).
- Team membership administration policy in `@defaa/contracts`: strict
  update schema, mass-assignment rejection, self-modification denial, required
  `team.manage_roles` / `team.manage_access` gates, owner-preset protection, and
  unheld-permission grant checks.
- Team invitation policy in `@defaa/contracts`: strict invitation payload
  schema, preset/explicit grant seeding, `team.invite` requirement, owner-preset
  protection, no-escalation grant checks, and an INVITED → ACTIVE acceptance
  guard that binds acceptance to the invited email.
- Per-dossier access-rule policy in `@defaa/contracts`: strict
  allow/deny input schema (required audit reason, validity window), a
  `team.manage_access` gate, self-access denial, and an
  `isAccessRuleEffectiveAt` validity-window evaluator so expired allows/denies
  stop applying.
- API authorization-denial helpers that map missing authentication,
  functional-permission denials, and dossier-access denials to standard
  problem-details responses, including non-disclosing `404` responses for
  inaccessible dossiers.
- OIDC/session runtime configuration guard in `@defaa/config`, including
  disabled-by-default local sessions, required issuer/client/session settings
  when enabled, and production HTTPS/secure-cookie validation.
- pnpm/Turborepo workspace foundation with `apps/web`, `apps/api`,
  `apps/worker`, and shared `packages/*`.
- NestJS API skeleton with liveness, readiness, and version endpoints.
- Worker health server skeleton.
- Prisma database package with initial `Cabinet` and `AuditEvent` schema shell.
- Local Docker Compose dependencies for PostgreSQL, Redis, MinIO, Keycloak,
  Mailpit, and ClamAV.
- Runtime environment validation and structured logging/redaction packages.
- GitHub Actions CI skeleton for format, lint, typecheck, tests, build,
  migration schema validation, dependency audit, and secret scan.
- Baseline product, API, architecture, security, testing, and local development
  documentation.
- Full Arabic message catalogue at parity with French, plus `{token}`
  interpolation in the `t(key, params)` i18n helper.
- Global command palette (Cmd/Ctrl+K) searching local clients and dossiers,
  with direction-aware layout for RTL.
- Guided post-hearing outcome workflow on the dossier workspace (result,
  next date/deadline/action/responsible/reminder, review step) that updates
  the local timeline and next action.
- `typecheck` and `format:check` scripts.
- Baseline project documentation under `docs/` and this changelog.

### Changed

- المساعد القانوني: أسئلة القانون المغربي تُجاب من الفهرس المحلي المتحقق مع
  روابط مباشرة إلى المراجع الرسمية المتاحة. وعند غياب سند في الفهرس، يمكنه
  البحث عبر الإنترنت في بوابتي وزارة العدل والأمانة العامة للحكومة فقط، مع
  إظهار الروابط الرسمية المتحققة. لا تُرسل أسئلة تتضمن بيانات ملف أو موكل أو
  معرّفات شخصية، ولا يعرض المساعد رأياً قانونياً مخصصاً أو سنداً غير متحقق.

- الهوية البصرية: اعتماد شعار DEFAA البحري على الخلفيات الفاتحة والشعار
  الأبيض على الخلفيات الداكنة في واجهة التطبيق.

- Moved the existing frontend prototype into `apps/web`.
- Switched repository package management from Bun to pnpm for the production
  foundation.
- Routed the remaining hardcoded French UI strings through i18n across Today,
  dossiers, documents, calendar, team, tasks, and clients.

### Fixed

- المصاريف والأتعاب: إصلاح تحميل PDF للفواتير. قراءة هوية المحامي الموقّع
  أصبحت خارج معاملة قاعدة البيانات المحصورة بالمكتب، بينما تبقى الفاتورة
  ومعطيات الموكل ضمن نطاق المكتب وصلاحياته.

- واجهة المكتب: توحيد الهوامش والمسافات في رأس الصفحة ومساحة العمل والتذييل،
  واعتماد ثلاثة عروض ثابتة لصفحات القوائم، ومساحات العمل المركزة، وتفاصيل
  الموكلين والأطراف. تبقى المحاذاة منطقية ومتجاوبة مع RTL على الهاتف وسطح
  المكتب.

- الملف: عند إضافة ملف جديد أصبح **مرجع المحامي** و**مرجع المحكمة** اختياريين،
  مع توليد مرجع داخلي مؤقت تلقائياً عند ترك مرجع المحامي فارغاً.

- الموكل: إصلاح حفظ موكل جديد — فكّ استجابة إنشاء الطرف المغلّفة من `POST
/parties` قبل إنشاء علاقة الموكل، بدلاً من عرض خطأ اتصال عام بعد نجاح إنشاء
  الهوية.

- Shared `CommandDialog` now renders an accessible (screen-reader-only)
  dialog title and description, clearing the Radix "DialogContent requires a
  DialogTitle" warning for the search and new-record palettes.
- Windows CRLF lint noise settled via `.gitattributes` and Prettier
  `endOfLine` configuration.

### Known limitations

- `__root.tsx` error and 404 copy is still hardcoded French (it renders
  outside the i18n provider).
- Some team-access radios, permission switches, and settings inputs are
  uncontrolled (no persistence yet).
- The document upload dialog is a visual demo; no file is selected or stored.
- Automated coverage is still early: database-level tenant isolation is tested,
  but application-level authorization enforcement, E2E, and accessibility checks
  are not yet in place.

### Added

- Added an internal Arabic legal assistant page backed by the supplied Moroccan-law starter corpus, with source links, publication metadata, and explicit non-advice guardrails.
- Added retrieval support for questions about الزيادة بالسدس in judicial real-estate auctions, with الفصل 479 and the official Ministry of Justice source.

# Unreleased

- Added native email/password owner onboarding at `/signup`, signed sessions,
  optional OIDC compatibility, and invitation join links with optional SMTP delivery.

## Unreleased

- Refined the app-shell branding so the Arabic-first DEFAA lockup is the primary visual anchor and the approved flat symbol is used at small sizes.
