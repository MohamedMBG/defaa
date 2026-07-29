# Feature Catalogue

Status of each screen as implemented in the frontend prototype. All data is
fictional local mock data; "works" means the interaction works client-side only,
with no persistence or backend enforcement.

| Status      | Meaning                          |
| ----------- | -------------------------------- |
| Implemented | Implemented and interactive      |
| Demo        | Visual/demo only, no real effect |

## Shell

- Implemented: responsive sidebar and top bar in `apps/web/src/components/app-layout.tsx`.
- Implemented: global search palette over local clients and dossiers.
- Implemented: "+ Nouveau" quick-action palette.
- Implemented: French/Arabic language control with RTL switch.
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

- Implemented: member table and detail panel.
- Demo: access radios and permission switches are local UI only and enforce
  nothing.

## Parametres

Route: `apps/web/src/routes/parametres.tsx`

- Demo: cabinet identity, language, timezone, and notification preference
  controls are placeholders.

## Not Built

Authentication, real authorization/tenancy, persistence, file storage,
finances, reporting, notification delivery, and AI features are deferred to the
production milestones in `MASTER_IMPLEMENTATION_PLAN.md`.
