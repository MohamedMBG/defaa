import { z } from "zod";

import type { AuthzSubject, FunctionalPermission } from "./permissions.js";

/**
 * Per-dossier access-rule administration (Master Plan §8, Milestone 1). Pure and
 * side-effect free: decides whether an actor may set an explicit ALLOW/DENY for a
 * membership on a single dossier, and evaluates a rule's validity window. The
 * stored rules feed the `isExplicitlyAllowed` / `isExplicitlyDenied` inputs of
 * `canAccessDossier`; this module governs who may write them, not how they are
 * evaluated at access time.
 *
 * Controllers must parse input with dossierAccessRuleInputSchema before calling
 * canManageDossierAccessRule so client-supplied cabinet/actor fields cannot be
 * mass-assigned.
 */
export const dossierAccessEffectSchema = z.enum(["ALLOW", "DENY"]);
export type DossierAccessEffect = z.infer<typeof dossierAccessEffectSchema>;

export const dossierAccessRuleInputSchema = z
  .object({
    dossierId: z.string().uuid(),
    membershipId: z.string().uuid(),
    effect: dossierAccessEffectSchema,
    /** Required product-side for auditability of every grant/deny. */
    reason: z.string().trim().min(1).max(500),
    validFrom: z.coerce.date().optional(),
    validUntil: z.coerce.date().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.validFrom === undefined ||
      value.validUntil === undefined ||
      value.validUntil > value.validFrom,
    { message: "validUntil must be after validFrom.", path: ["validUntil"] },
  );

export type DossierAccessRuleInput = z.infer<typeof dossierAccessRuleInputSchema>;

export interface DossierAccessActor extends AuthzSubject {
  membershipId: string;
}

export type DossierAccessManageDenyReason =
  | "MEMBERSHIP_INACTIVE"
  | "MISSING_PERMISSION"
  | "SELF_ACCESS_FORBIDDEN";

export type DossierAccessManageDecision =
  | { granted: true; reason: "ALLOWED" }
  | {
      granted: false;
      reason: DossierAccessManageDenyReason;
      missingPermission?: FunctionalPermission;
    };

/**
 * May `actor` create/replace this dossier access rule? Requires an active
 * membership holding team.manage_access. An actor cannot set an ALLOW/DENY on
 * their own membership (no self-granting access to a restricted dossier, and no
 * lifting a deny placed on themselves).
 */
export function canManageDossierAccessRule(
  actor: DossierAccessActor,
  rule: Pick<DossierAccessRuleInput, "membershipId">,
): DossierAccessManageDecision {
  if (actor.membershipStatus !== "ACTIVE") {
    return { granted: false, reason: "MEMBERSHIP_INACTIVE" };
  }

  if (!actor.permissions.has("team.manage_access")) {
    return {
      granted: false,
      reason: "MISSING_PERMISSION",
      missingPermission: "team.manage_access",
    };
  }

  if (actor.membershipId === rule.membershipId) {
    return { granted: false, reason: "SELF_ACCESS_FORBIDDEN" };
  }

  return { granted: true, reason: "ALLOWED" };
}

/**
 * Is a rule in effect at `at`? Active from `validFrom` inclusive until
 * `validUntil` exclusive; missing bounds are open. An expired ALLOW must NOT be
 * treated as `isExplicitlyAllowed`, and an expired DENY must NOT keep blocking.
 */
export function isAccessRuleEffectiveAt(
  rule: { validFrom?: Date | null; validUntil?: Date | null },
  at: Date,
): boolean {
  if (rule.validFrom != null && at < rule.validFrom) return false;
  if (rule.validUntil != null && at >= rule.validUntil) return false;
  return true;
}
