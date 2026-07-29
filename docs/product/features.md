# Feature catalogue (prototype)

Status of each screen **as implemented** in the frontend prototype. All data
is fictional local mock data; "works" means the interaction works client-side
only, with no persistence or backend.

| Status | Meaning                           |
| ------ | --------------------------------- |
| ✅     | Implemented and interactive       |
| 🎭     | Visual/demo only — no real effect |

## Shell

- ✅ Responsive sidebar + top bar (`app-layout.tsx`); collapses to a drawer on
  mobile, direction-aware for RTL.
- ✅ Global search palette over clients + dossiers, Cmd/Ctrl+K
  (`global-search.tsx`).
- ✅ "+ Nouveau" quick-action palette (`new-menu.tsx`).
- ✅ FR / العربية language control with full RTL switch.
- 🎭 Notification bell (shows a toast; no notification system).

## Aujourd'hui (Today) — `index.tsx`

- ✅ Greeting + primary action.
- ✅ Three actionable sections: hearings today, urgent deadlines, next actions;
  rows navigate to the relevant record.

## Clients — `clients.tsx`

- ✅ Searchable table (individual/organisation, contact, dossier count,
  balance, status).
- ✅ Add-client dialog adds a temporary local row + success toast.
- ✅ Empty / no-results state.

## Dossiers — `dossiers.tsx` and workspace `dossiers.$id.tsx`

- ✅ Searchable list with reference, parties, court, stage, status.
- ✅ One-minute workspace header (references, court, responsible, stage,
  confidentiality badge, next hearing, next action).
- ✅ Tabs: Overview, Timeline, Documents, Hearings, Tasks, Parties.
- ✅ Guided post-hearing outcome dialog updating local timeline + next action.

## Calendrier — `calendrier.tsx`

- ✅ Week / list toggle over fictional events.
- 🎭 Two demo week cells contain fixed French body text (tags are localised).

## Tâches — `taches.tsx`

- ✅ Grouped En retard / Aujourd'hui / À venir, filter by assignee, checkbox
  completion (local).

## Documents — `documents.tsx`

- ✅ Table with dossier, name, source classification, status/version, date.
- 🎭 Upload dialog: no real file input or storage; submit only toasts.

## Équipe — `equipe.tsx`

- ✅ Member table (role, status, access summary, dossier count) + detail panel.
- 🎭 Access radios and permission switches are uncontrolled — no persistence,
  and they enforce nothing. Restricted-dossier access is a UI concept only.

## Paramètres — `parametres.tsx`

- 🎭 Preference sections (cabinet identity, language, timezone, notifications)
  are largely uncontrolled placeholders.

## Not built (deferred to production architecture)

Authentication, real authorization/tenancy, persistence, file storage,
finances, reporting, notifications delivery, and all AI features. See
`MASTER_IMPLEMENTATION_PLAN.md`.
