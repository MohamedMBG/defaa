# 12. Dossier emergency access recovery

Date: 2026-08-13

## Status

Accepted. Extends ADR 0011.

## Context

ADR 0011 closed the lockout that happens _at_ restriction time: marking a dossier
confidential now guarantees the restrictor an effective ALLOW. It left one door
open, and named it as the outstanding gap.

A restricted dossier is reachable only through an explicit ALLOW —
`canAccessDossier` requires one under **every** access mode. Rules are revocable.
So a cabinet can reach a state where the last effective ALLOW on a confidential
file is gone, and then:

- nobody can open the dossier, the cabinet owner included;
- nobody can write a rule for it either, because
  `DossierAccessRuleService` resolves access to the dossier _before_ the write
  policy, precisely so a member cannot hand out a file they cannot open.

The file becomes permanently unreachable through the API. For a law firm that is
not an inconvenience: the matter still has hearings, deadlines, and a client.

The evaluator already anticipated this. `DossierAccessContext.ownerEmergencyAccess`
grants `OWNER_EMERGENCY` on a restricted dossier with no ALLOW, and the comment on
it has always said such access "MUST be audited and visibly justified by the
caller". The input existed with no caller.

## Decision

`POST /api/v1/dossiers/:id/emergency-access`, guarded by `cabinet.manage`,
recovers one dossier for the calling membership.

### 1. It feeds the evaluator; it does not bypass it

The service reads the stored facts — the dossier's `isRestricted`, the caller's
own rule, their assignment — sets `ownerEmergencyAccess: true`, and takes
`canAccessDossier`'s answer. Every existing invariant therefore still holds,
because they are all evaluated before the emergency branch:

| Situation                   | Result                                                 |
| --------------------------- | ------------------------------------------------------ |
| restricted, no rule         | recovered (`OWNER_EMERGENCY`)                          |
| explicit DENY on the caller | **refused** — deny is checked first                    |
| `accessMode: NONE`          | **refused** — checked before the emergency branch      |
| inactive membership         | **refused**                                            |
| not restricted              | ordinary access mode decides; break-glass adds nothing |

Writing a second authorization path would have meant maintaining two answers to
one question. There is one.

### 2. `cabinet.manage`, not a new permission

`cabinet.manage` is held by exactly the `OWNER` and `ADMINISTRATOR` presets and by
nothing else, which is precisely the intended audience. Adding a
`dossier.emergency_access` would have created a permission that could be granted
to an assistant, and break-glass is not a capability to delegate. The route guard
checks it and the service re-checks it, so the rule survives a controller
refactor.

### 3. It grants one dossier, durably

Emergency access alone would open the file for a single evaluation and leave the
cabinet in the same state a second later. Recovery therefore persists an
open-ended `ALLOW` for the caller's own membership on that one dossier, carrying
their justification as the rule's `reason`.

What it does **not** grant: anything cabinet-wide, any functional permission, any
other dossier, and any capability for another member. It is one row: one
membership, one file.

This is the second and last self-targeting ALLOW the system writes, alongside
ADR 0011's restriction self-preserve. Both are deliberately outside
`canManageDossierAccessRule`, whose `SELF_ACCESS_FORBIDDEN` rule governs every
caller-requested rule write. The difference: those two paths restore or preserve
reachability for someone who already holds the cabinet's highest trust, under an
audited justification, and cannot reach a second file.

### 4. It never overwrites an existing decision

Consistent with ADR 0011: if the caller already has a rule that is not an
effective ALLOW — an explicit DENY, a lapsed ALLOW, a not-yet-active one — the
operation is **refused** with a stable `409`, and the rule is left exactly as its
author wrote it. Recovery creates access where there is none; it does not
relitigate a decision someone made about the caller. A DENY is revoked
deliberately, by someone else, through the ordinary access-rule endpoint.

### 5. Safely repeatable

A second call finds the effective ALLOW, writes nothing, and reports
`created: false`. A rule that appears concurrently trips the
`(dossier, membership)` unique constraint, which is caught and treated the same
way. Reads and the write share one `withTenant` transaction, so a refusal leaves
no partial state.

### 6. Audited as the exceptional act it is

`dossier.emergency_access_recovered` at **CRITICAL** severity — the first use of
that level in the codebase, and the right one for break-glass. A refused attempt
on a dossier that exists is recorded as `dossier.emergency_access_refused` at
`WARNING`: someone reaching for a file they were deliberately kept out of is
worth knowing about.

Metadata is ids and closed vocabulary: dossier, access rule, membership, whether a
rule was created, and which decision reason granted it. The justification is
**not** copied into the trail — it lives on the rule, where a reviewer sees it
beside the access it bought, and the prefix `Emergency recovery: ` marks that rule
as break-glass in any listing. No title, note, or party data ever reaches the
audit event.

A permission denial that never entered the tenant transaction is not audited: it
has no dossier to reference, and logging it would let id-probing fill the trail.

## Consequences

- The last unreachable-dossier state the API could produce is now recoverable,
  and ADR 0011's outstanding gap is closed.
- Tenancy is unchanged: the lookup runs inside `withTenant`, so another cabinet's
  dossier yields no row and answers the same `404` as a nonexistent id. RLS, not
  application logic, is what makes those indistinguishable.
- An owner whose membership carries `accessMode: NONE` still cannot recover
  anything. That is deliberate — a membership given no dossier access at all was
  configured that way on purpose — but it means a cabinet can still strand itself
  by combining `NONE` with a revoked rule. The fix there is a membership update,
  which the team API already supports.
- Every recovery leaves a permanent, CRITICAL audit record and a visibly labelled
  access rule. Break-glass is available, never quiet.
- No schema change, no new permission, no new migration.
