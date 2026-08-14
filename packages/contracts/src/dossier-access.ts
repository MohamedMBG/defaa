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

/**
 * A validation issue in the shape controllers turn into problem-details errors.
 * Re-exported so consumers need no direct zod dependency of their own.
 */
export type DossierAccessRuleValidationIssue = z.ZodIssue;

/** Reason text is stored for auditability and is capped, never free-form prose. */
const reasonField = z.string().trim().min(1).max(500);

function checkWindowOrder(
  value: { validFrom?: Date; validUntil?: Date },
  ctx: z.RefinementCtx,
): void {
  if (
    value.validFrom !== undefined &&
    value.validUntil !== undefined &&
    value.validUntil <= value.validFrom
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["validUntil"],
      message: "validUntil must be after validFrom.",
    });
  }
}

/**
 * Body shape for creating a rule on one dossier. The dossier comes from the
 * route and the cabinet from the session, so neither appears here — a rule that
 * took its dossier from the body could be aimed at another cabinet's file.
 *
 * `reason` is required: an access decision without a recorded justification is
 * not auditable, and these decisions are exactly the ones a firm must be able to
 * explain later (AGENTS.md §2).
 */
export const dossierAccessRuleCreateSchema = z
  .object({
    membershipId: z.string().uuid(),
    effect: dossierAccessEffectSchema,
    reason: reasonField,
    validFrom: z.coerce.date().optional(),
    validUntil: z.coerce.date().optional(),
  })
  .strict()
  .superRefine(checkWindowOrder);

export type DossierAccessRuleCreate = z.infer<typeof dossierAccessRuleCreateSchema>;

/**
 * Changing an existing rule. The target membership is immutable: repointing a
 * rule at a different person would silently move an access decision and leave
 * the original justification attached to it. Revoke and create instead.
 */
export const dossierAccessRuleUpdateSchema = z
  .object({
    effect: dossierAccessEffectSchema.optional(),
    reason: reasonField.optional(),
    validFrom: z.coerce.date().optional(),
    validUntil: z.coerce.date().optional(),
  })
  .strict()
  .superRefine(checkWindowOrder)
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one access-rule field must be updated.",
  });

export type DossierAccessRuleUpdate = z.infer<typeof dossierAccessRuleUpdateSchema>;

/**
 * Validity-window ordering across a PATCH. Only one bound may be supplied, so
 * the check has to run against the merged result: the stored row is
 * authoritative for whatever the update omits.
 */
export function validateAccessRuleWindow(
  current: { validFrom: Date | null; validUntil: Date | null },
  update: DossierAccessRuleUpdate,
): { valid: true } | { valid: false; issues: z.ZodIssue[] } {
  const validFrom = update.validFrom ?? current.validFrom ?? undefined;
  const validUntil = update.validUntil ?? current.validUntil ?? undefined;

  if (validFrom !== undefined && validUntil !== undefined && validUntil <= validFrom) {
    return {
      valid: false,
      issues: [
        {
          code: z.ZodIssueCode.custom,
          path: ["validUntil"],
          message: "validUntil must be after validFrom.",
        },
      ],
    };
  }

  return { valid: true };
}

/**
 * Listing a dossier's rules. Bounded by the one-rule-per-membership uniqueness
 * constraint rather than by pagination: a cabinet cannot have more rules on one
 * file than it has members.
 *
 * Expired and not-yet-active rules are included by default — an administrator
 * reviewing who may open a file needs to see a DENY that lapsed yesterday.
 * `effectiveOnly` narrows to what `canAccessDossier` would actually apply now.
 */
export const dossierAccessRuleListQuerySchema = z
  .object({
    effect: dossierAccessEffectSchema.optional(),
    effectiveOnly: z.coerce.boolean().default(false),
  })
  .strict();

export type DossierAccessRuleListQuery = z.infer<typeof dossierAccessRuleListQuerySchema>;

// --- Emergency access recovery ----------------------------------------------

/**
 * Break-glass recovery on one dossier (ADR 0012). Body of
 * `POST /dossiers/:id/emergency-access`.
 *
 * The justification is the whole point of the operation: `canAccessDossier`
 * grants `OWNER_EMERGENCY` only on the understanding that the caller "MUST audit
 * and visibly justify it" (permissions.ts). It is stored on the resulting access
 * rule, where a reviewer sees it beside the access it created — never copied into
 * audit metadata, which stays ids and closed vocabulary.
 *
 * Nothing else is accepted: no cabinet, no membership, no effect, no validity
 * window. The rule this writes is always an open-ended ALLOW for the caller's own
 * membership on the dossier named in the route.
 */
export const dossierEmergencyAccessSchema = z
  .object({
    justification: reasonField,
  })
  .strict();

export type DossierEmergencyAccess = z.infer<typeof dossierEmergencyAccessSchema>;

/**
 * Marks a rule as break-glass in the rule listing itself, so an administrator
 * reviewing who may open a file can see at a glance which ALLOW was granted
 * under emergency recovery rather than deliberately.
 */
export const EMERGENCY_ACCESS_REASON_PREFIX = "Emergency recovery: ";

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
 * Permissions that authorise writing a per-dossier access rule. Either suffices:
 *
 * - `dossier.manage_access` — dossier-scoped, held by the OWNER, ADMINISTRATOR,
 *   and LAWYER presets, so the lawyer running a matter can open a confidential
 *   file to a colleague without cabinet-wide team administration;
 * - `team.manage_access` — the cabinet-wide team-administration capability,
 *   held only via the OWNER and ADMINISTRATOR presets. Accepted because it has
 *   governed this surface since the helper was written, and it grants nothing
 *   the first permission does not already give those two presets.
 */
export const DOSSIER_ACCESS_MANAGE_PERMISSIONS = [
  "dossier.manage_access",
  "team.manage_access",
] as const satisfies readonly FunctionalPermission[];

/**
 * May `actor` create/replace this dossier access rule? Requires an active
 * membership holding one of {@link DOSSIER_ACCESS_MANAGE_PERMISSIONS}. An actor
 * cannot set an ALLOW/DENY on their own membership (no self-granting access to a
 * restricted dossier, and no lifting a deny placed on themselves).
 *
 * Holding the permission is necessary, not sufficient: the caller must also be
 * able to reach the dossier itself, which the API resolves separately. Otherwise
 * a member could hand out access to a file they cannot open.
 *
 * The one self-targeting ALLOW the system may write is the automatic one created
 * when a caller restricts a dossier they can already access, which preserves
 * access rather than granting it. That path is deliberately not routed through
 * this helper (ADR 0011).
 */
export function canManageDossierAccessRule(
  actor: DossierAccessActor,
  rule: Pick<DossierAccessRuleInput, "membershipId">,
): DossierAccessManageDecision {
  if (actor.membershipStatus !== "ACTIVE") {
    return { granted: false, reason: "MEMBERSHIP_INACTIVE" };
  }

  if (!DOSSIER_ACCESS_MANAGE_PERMISSIONS.some((permission) => actor.permissions.has(permission))) {
    return {
      granted: false,
      reason: "MISSING_PERMISSION",
      missingPermission: "dossier.manage_access",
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
