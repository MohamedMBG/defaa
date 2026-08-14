# 11. Dossier access rules and restriction self-access

Date: 2026-08-13

## Status

Accepted. Extends ADR 0010.

## Context

`DossierAccessRule` has existed since the first migration and
`canManageDossierAccessRule` since the contracts foundation, but nothing ever
called the helper: there was no endpoint for writing an explicit ALLOW or DENY on
a dossier.

Verification of ADR 0010 against a real database exposed what that gap cost.
`canAccessDossier` requires an explicit ALLOW on a restricted dossier for **every**
access mode — including `ALL_NON_RESTRICTED` and `ALL_EXCEPT_DENIED`. So a lawyer
who marked their own file confidential immediately lost access to it, and no API
existed to give it back. The integration suite hit this as a test failure before
a user could hit it as an incident.

Two decisions were needed: who may write these rules, and what happens when a
restriction would lock out the person applying it.

## Decision

### 1. A dedicated `dossier.manage_access` permission

`canManageDossierAccessRule` required `team.manage_access`, which only the OWNER
and ADMINISTRATOR presets hold. That made opening a confidential file to a
colleague a cabinet-administration act, when it is really case management: the
lawyer running the matter is the person who knows who should be on it.

A new `dossier.manage_access` is granted by the OWNER, ADMINISTRATOR, and LAWYER
presets. The helper accepts **either** it or `team.manage_access` — the latter is
kept because it has governed this surface since the helper was written and grants
nothing the new permission does not already give those same two presets.

`ASSOCIATE_LAWYER`, `LEGAL_ASSISTANT`, and the remaining presets do not receive
it. An assistant who genuinely needs it is granted it explicitly on their
membership, which is what the per-membership grant model is for. Migration
`20260813000300_dossier_manage_access_permission` backfills the preset-derived
grants; `CUSTOM` memberships are untouched.

The helper was extended, not replaced. Its two other rules — inactive actors
cannot write rules, and nobody may write a rule aimed at their own membership —
are unchanged and still enforce the important half of this surface.

### 2. Holding the permission is necessary, never sufficient

Every operation checks the **dossier first**: the caller must be able to reach the
file before any policy reason is computed. That ordering does two things at once.
An unreachable dossier stays a `404` with no policy detail attached, and a member
can never hand out access to a file they cannot open themselves — which would
otherwise be a straightforward privilege-escalation path for anyone holding
`dossier.manage_access` with a narrow access mode.

A denial on a dossier the caller _can_ reach is a `403`. At that point they have
already proved they may see the file, so the reason discloses nothing new.

### 3. Restriction never removes the restrictor's own access

When an update sets `isRestricted = true`, the same transaction guarantees the
caller keeps an effective ALLOW:

| Caller's existing rule                    | Outcome                                                     |
| ----------------------------------------- | ----------------------------------------------------------- |
| effective `ALLOW`                         | nothing written; the existing justification survives        |
| none                                      | an open-ended `ALLOW` is created for the caller and audited |
| `DENY` (effective or not)                 | **the whole update is rejected**, `409 CONFLICT`            |
| `ALLOW` not in effect (expired or future) | **rejected**, `409 CONFLICT`                                |

The two rejections are the point. Overwriting a DENY would silently reverse
someone else's decision to shut this caller out of a file, and rewriting a lapsed
rule would edit a human's access decision underneath them. The error names which
case occurred so the client can say what to fix.

The dossier update and the ALLOW share one transaction: both land or neither
does. A restricted dossier with no reachable member is not a state this code can
produce.

Creating a dossier that is already restricted takes the same guarantee, with no
conflict cases — a brand-new id cannot carry a pre-existing rule.

This is the one self-targeting ALLOW the system may write, and it is deliberately
**not** routed through `canManageDossierAccessRule`, whose `SELF_ACCESS_FORBIDDEN`
rule stands for every caller-requested write. It preserves access the caller
already had rather than granting new access, so it cannot escalate: the caller
had to reach the dossier to restrict it in the first place. It is audited as
`dossier.access_rule.self_preserved` at `WARNING` severity, because a rule the
system writes on the caller's own membership must be visible in the trail
regardless.

Un-restricting does **not** remove the rule. Deleting it automatically would
silently revoke an access decision that is now visible and reviewable; a human
revokes it when they mean to.

### 4. One rule per (dossier, membership); a duplicate is a conflict

The database has enforced `@@unique([membershipId, dossierId])` since the initial
migration, so "duplicate active rules" cannot exist. A second `POST` returns
`409 CONFLICT` rather than replacing the existing rule: silently overwriting an
access decision is how a DENY becomes an ALLOW without anyone noticing. Changing
a decision is an explicit `PATCH`.

`PATCH` cannot repoint a rule at a different membership or dossier — that would
carry the original justification onto a different decision. Revoke and create.

Revocation is a hard delete, matching `DossierAssignment`. A soft-deleted ALLOW
that still granted access, or a DENY that kept blocking someone already cleared,
would both be security bugs. The audit trail carries the history.

### 5. The reason is stored, never audited

`reason` is required on create (an access decision without a recorded
justification is not auditable) and capped at 500 characters. It is free text
written by one member about another, so it lives on the rule for review and is
**never** copied into audit metadata, which stays ids plus closed vocabulary
(`AGENTS.md` §6). An integration test asserts the reason, the dossier title, and
the dossier notes are all absent from the trail.

## Consequences

- The lockout that ADR 0010 verification uncovered is closed at both doors
  (create and update), transactionally, with no way to reach a restricted dossier
  that nobody can open.
- `canManageDossierAccessRule` is finally connected to a real endpoint and is
  covered by database-backed tests rather than unit tests alone.
- Reading rules needs only `dossier.view`. Knowing who may open a matter you
  already work on is ordinary case awareness, and rules name memberships, not
  personal data.
- A caller holding `dossier.manage_access` with a narrow access mode can still
  only write rules for the files they can open — narrower than the cabinet-wide
  `team.manage_access` this surface previously required.
- Listing is unpaginated, bounded by the uniqueness constraint: a cabinet cannot
  hold more rules on one file than it has members.
- Still absent: a way for an OWNER to recover a dossier whose only ALLOW was
  revoked. `ownerEmergencyAccess` exists in `canAccessDossier` but has no caller,
  and the audited-justification requirement it carries has no home yet.
