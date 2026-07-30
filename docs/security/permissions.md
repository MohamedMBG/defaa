# Permission Model

Authorization is enforced on the server in this order:

1. Authenticated user.
2. Active cabinet membership.
3. Functional permission.
4. Dossier access rule.
5. Document confidentiality permission.
6. Field/action permission.

Steps 2–4 are implemented as pure, testable evaluation in
`@dossier-calm/contracts` (`packages/contracts/src/permissions.ts`). Steps 1,
5, and 6 arrive with later Milestone 1 slices (sessions, documents). No
prototype UI control is a security boundary; the API calls these same functions
server-side on every request.

## Evaluation core (implemented)

- `FUNCTIONAL_PERMISSIONS` — the functional permission vocabulary (Plan §8).
- `ROLE_PRESET_PERMISSIONS` — default grants per role preset. Presets are
  **defaults only**; a membership stores its explicit grant set and may diverge.
  `CUSTOM` starts empty (least privilege).
- `hasPermission(subject, permission)` — functional check. Inactive membership
  is never granted.
- `canAccessDossier(subject, ctx)` — dossier discovery/access by access mode
  plus explicit allow/deny.
- `canPerformOnDossier(subject, permission, ctx)` — full pipeline: functional
  permission first, then dossier access.

Each returns a decision with a machine-readable `reason` so callers can audit
the exact deny path and a denial can map to a non-disclosing response.

## Invariants

- **Explicit deny always wins** — over role, assignment, explicit allow, access
  mode, and owner emergency access.
- **Restricted dossiers require an explicit allow** — assignment or a broad
  access mode is not enough. Cabinet owner emergency access may open one without
  an allow, but the caller MUST audit and visibly justify it.
- Access modes: `ALL_NON_RESTRICTED`, `ASSIGNED_ONLY`, `SELECTED_ONLY`,
  `ALL_EXCEPT_DENIED`, `NONE`.

Behaviour is pinned by `packages/contracts/src/permissions.test.ts` (deny
precedence, restricted access, every access mode, and the full pipeline).
