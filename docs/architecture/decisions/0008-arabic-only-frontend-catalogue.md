# ADR 0008 - Arabic-Only Frontend Catalogue And Law-Firm Product Language

- Status: Accepted
- Date: 2026-08-09

## Context

ADR 0007 narrowed the product to internal law-firm software with an Arabic-only,
fully RTL interface, and left the frontend realignment as follow-up work. The web
prototype still diverged from that contract:

- `apps/web/src/lib/i18n.tsx` carried a French catalogue as the source of truth
  plus an Arabic catalogue at key parity, and `t()` fell back to French.
- `I18nProvider` defaulted to `fr`, persisted the choice in `localStorage`, and
  the top bar and the settings screen both exposed an FR/AR switch.
- `apps/web/src/lib/mock-data.ts` — court names, party names, task titles,
  document names, member roles, timeline labels — was entirely French, so even
  with the Arabic catalogue selected roughly half the visible text was French.
- Route `head` metadata, the 404 and error boundaries, and the server-side
  fallback error page were French or English.
- The sidebar carried a disabled `Finances / المالية` item pointing at a route
  that does not exist, and labelled the assistants screen `الفريق`.
- Terminology drifted: `اليوم` for the dashboard, `الفريق` for firm members,
  `فُتحت مؤخراً` for recent dossiers.

## Decision

Realign the frontend product language in one presentation-layer change. No
database, API contract, or schema change.

1. **Arabic is the only catalogue.** The French dictionary is deleted;
   `ar` is the source of truth; `Lang` is the single-member union `"ar"`; `dir`
   is constant `"rtl"`. `uiLocale = "ar-MA"` replaces the per-language locale
   helper used for date and currency formatting.
2. **No language switcher.** Removed from the top bar and from الإعدادات.
   `dir="rtl"` and `lang="ar"` are set on the server-rendered `<html>`, so there
   is no direction flash and no client-side locale state.
3. **Demo data is Arabic.** `mock-data.ts` holds fictional Moroccan Arabic
   records. `stage` and hearing-outcome values were renamed from French tokens
   (`délibéré`, `renvoi`) to English identifiers (`deliberation`,
   `postponement`), keeping code English and UI Arabic.
4. **Sidebar shows only working routes**, in three sections: core work, office
   management (المساعدون), and الإعدادات pinned at the bottom. The disabled
   `المالية` placeholder is removed.
5. **One terminology set**, documented in `docs/product/features.md`: موكل not
   عميل, الملف for the firm's file, المساعدون not الفريق, لوحة التحكم for the
   dashboard, and the إضافة/تعديل/حفظ/إلغاء action vocabulary.

## Alternatives considered

- **Keep the French catalogue as a dormant fallback.** Rejected: an unreachable
  ~300-string dictionary still has to be maintained by the parity test, and a
  `t()` fallback into French is exactly the leak the Arabic-only rule forbids.
- **Translate the catalogue but leave the mock data French.** Rejected: the
  visible product would still read as a French application, which is the problem
  being solved.
- **Rename routes to Arabic transliterations.** Rejected: routes are source-code
  identifiers under `AGENTS.md` §4, users never read them, and renaming would
  churn every `Link` and the generated route tree for no product gain.
- **Add the full target sidebar with disabled future items.** Rejected: the task
  and `AGENTS.md` §4 both require that a navigation item lead somewhere real.

## Consequences

- The catalogue parity test is replaced by Arabic-catalogue invariants: no empty
  value, no Latin-script user-facing text outside identifiers and file formats,
  and no use of `عميل` for legal clients.
- Any future non-Arabic interface needs a superseding ADR and a new catalogue
  layer; there is no switcher to re-enable.
- `packages/i18n` still declares `supportedLocales = ["fr", "ar"]` with
  `defaultLocale = "fr"`, and `membershipLanguageSchema`
  (`packages/contracts/src/team-policy.ts`) plus the Prisma defaults
  (`Cabinet.locale`, `Membership.language`, `Invitation.language`) still default
  to `fr`. These are backend values behind an authorisation-adjacent enum and a
  migration; narrowing them is deliberately out of scope here and remains
  follow-up work. `packages/i18n` currently has no consumers.
- `Client.language` in the web mock data is retained: it is the client's own
  correspondence language, not an interface setting, and it mirrors the column
  the API stores.
- `تسجيل الخروج` remains a disabled item in the account menu rather than a
  sidebar entry, because the web app is not wired to API authentication yet.
- The display font stack (Cormorant Garamond / Inter) has no Arabic coverage, so
  Arabic headings fall back to a system font. Choosing an Arabic display face is
  design work, tracked as follow-up, not part of this change.
