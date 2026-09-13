import { z } from "zod";

import {
  type AuthzSubject,
  type FunctionalPermission,
  type MembershipStatus,
  type RolePreset,
  functionalPermissionSchema,
  membershipStatusSchema,
  rolePresetSchema,
  dossierAccessModeSchema,
} from "./permissions.js";

export const membershipLanguageSchema = z.enum(["fr", "ar"]);

export const membershipStatusUpdateSchema = membershipStatusSchema.exclude(["INVITED"]);

export const membershipAdminUpdateSchema = z
  .object({
    rolePreset: rolePresetSchema.optional(),
    permissions: z.array(functionalPermissionSchema).max(64).optional(),
    /**
     * Configure this member from a reusable cabinet role, or `null` to detach
     * from one. Detaching keeps the grants the member already has; it only stops
     * later edits of that role from rewriting them. Sending a role id copies the
     * role's permissions into the member's own grants, so this is a permission
     * update and `canManageCustomRole` gates the copied set server-side.
     */
    customRoleId: z.string().uuid().nullable().optional(),
    accessMode: dossierAccessModeSchema.optional(),
    status: membershipStatusUpdateSchema.optional(),
    language: membershipLanguageSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one membership field must be updated.",
  });

export type MembershipAdminUpdate = z.infer<typeof membershipAdminUpdateSchema>;

export interface TeamPolicySubject extends AuthzSubject {
  membershipId: string;
  rolePreset: RolePreset;
}

export interface TeamPolicyTarget {
  membershipId: string;
  status: MembershipStatus;
}

export type TeamPolicyDenyReason =
  | "MEMBERSHIP_INACTIVE"
  | "TARGET_INACTIVE"
  | "SELF_MODIFICATION_FORBIDDEN"
  | "MISSING_PERMISSION"
  | "OWNER_ROLE_REQUIRES_CABINET_MANAGE"
  | "CANNOT_GRANT_UNHELD_PERMISSION";

export type TeamPolicyDecision =
  | { granted: true; reason: "ALLOWED" }
  | { granted: false; reason: TeamPolicyDenyReason; missingPermission?: FunctionalPermission };

function needsPermissionUpdate(update: MembershipAdminUpdate): boolean {
  return (
    update.rolePreset !== undefined ||
    update.permissions !== undefined ||
    update.customRoleId !== undefined
  );
}

function needsAccessUpdate(update: MembershipAdminUpdate): boolean {
  return update.accessMode !== undefined || update.status !== undefined;
}

function isActive(subject: Pick<AuthzSubject, "membershipStatus">): boolean {
  return subject.membershipStatus === "ACTIVE";
}

function missingRequiredPermission(
  actor: TeamPolicySubject,
  update: MembershipAdminUpdate,
): FunctionalPermission | undefined {
  if (needsPermissionUpdate(update) && !actor.permissions.has("team.manage_roles")) {
    return "team.manage_roles";
  }

  if (needsAccessUpdate(update) && !actor.permissions.has("team.manage_access")) {
    return "team.manage_access";
  }

  if (update.language !== undefined && !actor.permissions.has("team.manage_access")) {
    return "team.manage_access";
  }

  return undefined;
}

/**
 * Pure policy for security-sensitive membership administration. Controllers must
 * parse updates with membershipAdminUpdateSchema before calling this function so
 * client-supplied cabinet/user/cache fields cannot be mass-assigned.
 */
export function canAdministerMembershipUpdate(
  actor: TeamPolicySubject,
  target: TeamPolicyTarget,
  update: MembershipAdminUpdate,
): TeamPolicyDecision {
  if (!isActive(actor)) return { granted: false, reason: "MEMBERSHIP_INACTIVE" };

  if (target.status === "DEACTIVATED") {
    return { granted: false, reason: "TARGET_INACTIVE" };
  }

  if (actor.membershipId === target.membershipId) {
    return { granted: false, reason: "SELF_MODIFICATION_FORBIDDEN" };
  }

  const missingPermission = missingRequiredPermission(actor, update);
  if (missingPermission) {
    return { granted: false, reason: "MISSING_PERMISSION", missingPermission };
  }

  if (update.rolePreset === "OWNER" && !actor.permissions.has("cabinet.manage")) {
    return { granted: false, reason: "OWNER_ROLE_REQUIRES_CABINET_MANAGE" };
  }

  if (update.permissions !== undefined && !actor.permissions.has("cabinet.manage")) {
    for (const permission of update.permissions) {
      if (!actor.permissions.has(permission)) {
        return { granted: false, reason: "CANNOT_GRANT_UNHELD_PERMISSION" };
      }
    }
  }

  return { granted: true, reason: "ALLOWED" };
}
