# ADR 0007 - Law-Firm-Only Product Scope And Arabic-Only Interface

- Status: Accepted
- Date: 2026-08-07

## Context

The product was being built as a Moroccan law-firm system with a bilingual
French/Arabic interface, and its planned capability list included a "secure
client portal" alongside the internal cabinet features. The frontend prototype
reflects that: French is the source-of-truth message catalogue in
`apps/web/src/lib/i18n.tsx`, `packages/i18n` exposes `supportedLocales`
`["fr", "ar"]` with `defaultLocale = "fr"`, and the membership administration
schema accepts a `language` of `fr` or `ar`.

A product clarification narrowed the scope. The system is internal law-firm
software. Its only users are the lawyer or firm administrator and the assistants
that account creates. Nobody outside the cabinet signs in — not clients, courts,
bailiffs, opposing counsel, or the public. The interface is Arabic-only and
fully RTL.

This conflicted with the contributor contract in `AGENTS.md`, which required
French and Arabic as first-class languages, listed a client portal under cabinet
operations, and specified a nine-item French/English navigation.

## Decision

Narrow the product scope and record it in `AGENTS.md` as the binding contract:

1. **Internal firm software only.** No client portal, public registration,
   public case tracking, lawyer directory or ratings, consultation requests, or
   legal-services marketplace. `AGENTS.md` §1.1 lists these as prohibited.
2. **Arabic-only, fully RTL user interface.** French and English are excluded
   from visible UI except for official legal identifiers and technical values
   issued in that form (tribunal reference, ICE, RC). Source-code identifiers,
   routes, database columns, API fields, and permission names stay English.
3. **Lawyer-and-assistant user model.** The primary account belongs to the
   lawyer or firm administrator and creates assistant accounts, each carrying an
   explicit functional permission set plus per-dossier allow/deny rules, all
   enforced server-side.
4. **Operations-centred navigation** — the fourteen-item Arabic sidebar and the
   ten-tab dossier workspace in `AGENTS.md` §4 replace the previous nine-item
   navigation.
5. **Keep the existing design system.** The scope change is not a redesign.

The French locale is retired by attrition rather than by an immediate migration.
It must not be extended; its removal is scheduled separately.

## Alternatives considered

- **Keep bilingual French/Arabic.** Rejected: the target users are Moroccan law
  firms working in Arabic, and maintaining a second catalogue costs real effort
  in every screen and every test for a language the product no longer targets.
- **Strip French immediately.** Rejected for this change: it would rewrite the
  whole prototype catalogue, flip `defaultLocale`, and require a migration
  narrowing the membership `language` enum — an authorisation-adjacent schema
  change bundled into a documentation update, against `AGENTS.md` §8.
- **Keep the client portal as a later milestone.** Rejected: it is now an
  explicit non-goal, not deferred work, and leaving it on the roadmap invites it
  back into designs.

## Consequences

- `AGENTS.md` §1, §2, §3, §4, and §10 are rewritten around the narrowed scope.
- The prototype diverges from the contract until the frontend is realigned: it
  still renders French by default, still exposes a language switcher, and its
  routes are French-named (`clients`, `dossiers`, `calendrier`, `taches`,
  `equipe`, `parametres`). Route and catalogue realignment is follow-up work.
- `FUNCTIONAL_PERMISSIONS` in `packages/contracts/src/permissions.ts` does not
  yet cover the notification file, the enforcement file, appointments, document
  generation, or the expenses/fees split. Those additions are follow-up work;
  the vocabulary is additive, so existing grants stay valid.
- The per-dossier authorisation the clarification requires already exists:
  `DossierAccessRule` with allow/deny and deny precedence, `canAccessDossier`,
  `canPerformOnDossier`, the global `PermissionsGuard`, and PostgreSQL RLS. No
  authorisation rework is implied.
- `Dossier`, `NotificationFile`, and `EnforcementFile` are still unimplemented
  models. `DossierAccessRule.dossier_id` remains without a foreign key until the
  dossier model lands.
- Any future requirement for a non-Arabic interface or an external user needs a
  superseding ADR.

## Note on `MASTER_IMPLEMENTATION_PLAN.md`

That file is listed in `.gitignore`, was never committed, and is not present in
the working tree. Documents that cited it as authoritative — `README.md`,
`docs/architecture/overview.md`, `docs/api/README.md`, and
`docs/product/features.md` — now point at `AGENTS.md` and the ADRs instead. ADR
0001 still references it as historical context and is left unedited, as ADRs
record the situation at their date. The "Master Plan §8" comment in
`packages/contracts/src/permissions.ts` is likewise left as a historical
pointer; `docs/security/permissions.md` is the current authority for that
module.
