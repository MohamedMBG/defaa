# Dossier Calm

Build a polished frontend-only MVP for a Moroccan law-firm management web app, based closely on the attached selected design reference, but make it noticeably simpler, calmer, and easier for a first-time user.

PRODUCT GOAL
A lawyer, assistant, secretary, or trainee should open the app and immediately understand: where am I, what needs attention, and what should I do next? The central promise is: open the system and know what needs attention; open a dossier and understand it in one minute.

SCOPE: FRONTEND BASICS ONLY
Use fictional Moroccan legal data only. Do not add a database, authentication provider, backend, payments, external APIs, or AI features. Keep data in typed local mock data. Build responsive, accessible, working frontend navigation and interactions.

TECHNICAL BASE
React 19 + TypeScript (strict) + Tailwind CSS v4 + shadcn/ui over Radix. Build tool is Vite; routing is TanStack Router (file routes under `src/routes/`) via TanStack Start. Localisation is a custom in-repo helper (`src/lib/i18n.tsx`) with French and Arabic catalogues at parity and a full RTL switch. Professional outline icons (`lucide-react`), not emoji. CSS logical properties throughout so RTL mirrors correctly. No hard-coded scattered strings.

VISUAL DIRECTION
Follow the attached Option 1: deep navy sidebar, warm off-white main surface, muted gold accent, dark ink typography, restrained status red/orange/green, generous whitespace, light dividers, minimal shadows. Beautiful, premium, calm, trustworthy, and modern. Desktop-first with a strong responsive layout. Avoid gradients, glassmorphism, excessive rounded cards, cards inside cards, decorative charts, dense metric tiles, and visual clutter. Urgency must use icon/text as well as color. Keep animations subtle at 150–220ms and respect reduced motion.

SIMPLIFY THE ATTACHED TODAY SCREEN
Do not reproduce every panel from the reference. The home page should have:

- Compact top bar with global search, language selector, notification button, and profile menu.
- Clear greeting and one primary button: “+ Nouveau”.
- Three simple actionable sections only: “Audiences aujourd’hui”, “Échéances urgentes”, and “Prochaines actions”. Use clean grouped rows with dividers, not individual cards.
- A small secondary “Récemment ouverts” list only if space permits; hide it at smaller widths.
- No finance widgets, charts, vanity analytics, or long right column.
- Sidebar navigation: Aujourd’hui, Clients, Dossiers, Calendrier, Tâches, Documents, Équipe, Paramètres. Keep Finances visible but marked “Bientôt” or omit it for this MVP.

CORE PAGES AND INTERACTIONS

1. Aujourd’hui: described above. Rows navigate to the relevant dossier or page. Quick task checkboxes work. “Nouveau” opens a small command menu for Nouveau client, Nouveau dossier, Nouvelle audience, Ajouter une tâche, Téléverser un document.
2. Clients: searchable clean table/list with individual/organisation label, contact, number of dossiers, outstanding balance if relevant, and status. Add-client opens a short accessible dialog/form with name/type/phone/email/language; submitting adds a local temporary row and shows a success toast.
3. Dossiers: searchable/filterable list with internal reference, title/parties, client, court, stage, responsible person, next hearing/action, and status. Include empty/no-results state.
4. One-minute dossier workspace: a strong header showing internal reference, case title, court, responsible person, stage, confidentiality badge when applicable, next hearing, next legal action, and urgency. Tabs: Vue d’ensemble, Chronologie, Documents, Audiences, Tâches, Parties. Make Overview the functional MVP with last event, next action, deadlines, missing documents, responsible team member, and a short recent timeline. Include a prominent “Enregistrer le résultat d’audience” button that opens a simple 3-step guided modal (result, next date/action, confirmation) and then shows a local success state.
5. Calendrier: simple week/list toggle with fictional hearings and deadlines; no complex scheduler library needed.
6. Tâches: grouped by En retard / Aujourd’hui / À venir; filtering by responsible person; task completion works locally.
7. Documents: simple table with dossier, document name, source classification (Cabinet, Partie adverse, Tribunal, Client, Interne), status/version, uploaded date. Upload button opens a basic local dialog asking file, source, dossier, classification; no actual storage.
8. Équipe: simple member table with role, account status, dossier access summary, and main permissions. Member details open a panel showing functional permission toggles and dossier access modes: all dossiers, assigned only, selected dossiers, all except restricted. Use fictional data. Explain that restricted dossiers are hidden from unauthorized users. Do not build real authorization.
9. Paramètres: minimal preference sections for cabinet identity, language, timezone Africa/Casablanca, and notification defaults.

RESPONSIVE / ACCESSIBILITY

- Desktop sidebar collapses to icons; mobile uses a drawer and a compact bottom or top navigation pattern.
- Keyboard accessible menus, dialogs, tabs, forms, and focus states.
- WCAG AA contrast.
- Never rely on color alone.
- Long French labels must not clip.
- Basic Arabic shell must correctly switch to RTL without simply mirroring icons that should remain directional.

DATA / SAFETY
All examples must be fictional and clearly safe demo data. No real client data. Use current date 28 juillet 2026 and Africa/Casablanca. Preserve the domain rule Client → many Dossiers; hearings, deadlines, documents, parties, and finances belong to a dossier.

QUALITY BAR
The app must feel like a coherent product, not a collection of disconnected mock cards. Prioritize obvious flows, readable hierarchy, fast perceived performance, skeleton/empty states where useful, and restrained polish. Ensure routes and primary CTAs work. Use the attached image as the visual target while implementing the simpler information architecture above.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/2c17e043-0161-43b0-95f7-aff2ccad24e5).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Documentation

- `docs/architecture/overview.md` — current architecture (as implemented).
- `docs/architecture/decisions/` — ADRs (start with 0001: stack divergence).
- `docs/product/features.md` — per-screen implementation status.
- `CHANGELOG.md` — user-visible changes.
- `MASTER_IMPLEMENTATION_PLAN.md` / `AGENTS.md` — intended production system
  and contributor contract (authoritative for the eventual production build).

## Development

The project uses `bun`. You also need a current Node.js LTS.

```sh
git clone <this-repository-url>
cd dossier-calm
bun install
bun run dev
```

Quality gates:

```sh
bun run typecheck    # tsc --noEmit
bun run lint         # eslint
bun run format:check # prettier --check
bun run build        # production build
```
