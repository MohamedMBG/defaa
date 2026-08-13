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

## Target navigation vs prototype

The prototype predates that decision. It renders French by default with an
Arabic toggle, and its routes carry French names. The target sidebar
(`AGENTS.md` §4) and what exists today:

| Target (Arabic)   | Prototype route           | Gap                           |
| ----------------- | ------------------------- | ----------------------------- |
| لوحة التحكم       | `index.tsx`               | rename, Arabic-only           |
| الموكلون          | `clients.tsx`             | Arabic-only                   |
| الملفات           | `dossiers.tsx`            | Arabic-only                   |
| الجلسات           | inside `dossiers.$id.tsx` | needs its own screen          |
| المواعيد          | `calendrier.tsx`          | rename, split from hearings   |
| المهام            | `taches.tsx`              | rename                        |
| الوثائق           | `documents.tsx`           | rename                        |
| التبليغ           | —                         | not built                     |
| التنفيذ           | —                         | not built                     |
| النماذج القانونية | —                         | not built                     |
| المصاريف والأتعاب | —                         | not built                     |
| المساعدون         | `equipe.tsx`              | rename, reframe as assistants |
| التقارير          | —                         | not built                     |
| الأرشيف           | —                         | not built                     |
| الإعدادات         | `parametres.tsx`          | rename, pin to sidebar bottom |
| تسجيل الخروج      | —                         | pin to sidebar bottom         |

Realigning the routes and retiring the French catalogue is follow-up work; no
new French strings may be added in the meantime.

## Shell

- Implemented: responsive sidebar and top bar in `apps/web/src/components/app-layout.tsx`.
- Implemented: global search palette over local clients and dossiers.
- Implemented: "+ Nouveau" quick-action palette.
- Implemented: French/Arabic language control with RTL switch. Legacy — the
  product is Arabic-only per ADR 0007, so this control is scheduled for removal.
- Demo: notification bell shows a toast only.

## Aujourd'hui

Route: `apps/web/src/routes/index.tsx`

- Implemented: greeting and primary action.
- Implemented: actionable sections for today's hearings, urgent deadlines, and
  next actions.

## Clients

Route: `apps/web/src/routes/clients.tsx`

- Implemented: searchable table with client type, contact, dossier count,
  balance, and status.
- Implemented: add-client dialog adds a temporary local row and success toast.
- Implemented: empty/no-results state.

## Dossiers

Routes:

- `apps/web/src/routes/dossiers.tsx`
- `apps/web/src/routes/dossiers.$id.tsx`

Implemented:

- Searchable dossier list.
- One-minute workspace header.
- Tabs for overview, timeline, documents, hearings, tasks, and parties.
- Guided post-hearing outcome dialog updating local timeline and next action.

## Calendrier

Route: `apps/web/src/routes/calendrier.tsx`

- Implemented: week/list toggle over fictional events.
- Demo: two week cells still use fixed body copy.

## Taches

Route: `apps/web/src/routes/taches.tsx`

- Implemented: grouped overdue/today/upcoming tasks.
- Implemented: assignee filter and local checkbox completion.

## Documents

Route: `apps/web/src/routes/documents.tsx`

- Implemented: table with dossier, document name, source classification,
  version, and upload date.
- Demo: upload dialog does not select or store a real file.

## Equipe

Route: `apps/web/src/routes/equipe.tsx`

Target screen: المساعدون.

- Implemented: member table and detail panel.
- Demo: access radios and permission switches are local UI only and enforce
  nothing. The real functional and per-dossier authorization exists in the API
  (`docs/security/permissions.md`); this screen is not wired to it.

## Parametres

Route: `apps/web/src/routes/parametres.tsx`

- Demo: cabinet identity, language, timezone, and notification preference
  controls are placeholders.

## Not Built

Authentication wiring in the web app, persistence, file storage, hearings as
their own screen, appointments, notification files (ملف التبليغ), enforcement
files (ملف التنفيذ), legal templates, finances, reports, archive, notification
delivery, and AI features are deferred to later production milestones.

Authentication, authorization, and tenancy are implemented in `apps/api` — OIDC
login, sessions, functional permissions, per-dossier access rules, and
PostgreSQL RLS — but the prototype does not call them.
