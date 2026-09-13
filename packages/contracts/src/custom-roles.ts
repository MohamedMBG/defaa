import { z } from "zod";

import {
  type AuthzSubject,
  type FunctionalPermission,
  functionalPermissionSchema,
} from "./permissions.js";
import type { TeamPolicyDecision } from "./team-policy.js";

/** A reusable, cabinet-owned role. It is never a global role catalogue. */
const customRoleFields = {
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).nullable().optional(),
  permissions: z.array(functionalPermissionSchema).max(64),
};

export const customRoleCreateSchema = z.object(customRoleFields).strict();
export type CustomRoleCreate = z.infer<typeof customRoleCreateSchema>;

export const customRoleUpdateSchema = z
  .object({
    name: customRoleFields.name.optional(),
    description: customRoleFields.description,
    permissions: customRoleFields.permissions.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one custom-role field must be updated.",
  });
export type CustomRoleUpdate = z.infer<typeof customRoleUpdateSchema>;

/**
 * Pure policy for administering the cabinet's reusable roles. Mirrors the rules
 * `canAdministerMembershipUpdate` applies to a single membership, because a role
 * is only a way of writing the same grants to several members at once:
 *
 * - the actor's own membership must be ACTIVE;
 * - editing the role catalogue requires `team.manage_roles`;
 * - an actor without `cabinet.manage` cannot put a permission into a role that
 *   the actor does not hold, so a role can never be used to escalate.
 *
 * `permissions` is the role's resulting permission set, not the delta. Deletion
 * passes an empty set: it grants nothing, and only the two checks above apply.
 */
export function canManageCustomRole(
  actor: AuthzSubject,
  permissions: readonly FunctionalPermission[],
): TeamPolicyDecision {
  if (actor.membershipStatus !== "ACTIVE") {
    return { granted: false, reason: "MEMBERSHIP_INACTIVE" };
  }

  if (!actor.permissions.has("team.manage_roles")) {
    return { granted: false, reason: "MISSING_PERMISSION", missingPermission: "team.manage_roles" };
  }

  if (!actor.permissions.has("cabinet.manage")) {
    for (const permission of permissions) {
      if (!actor.permissions.has(permission)) {
        return { granted: false, reason: "CANNOT_GRANT_UNHELD_PERMISSION" };
      }
    }
  }

  return { granted: true, reason: "ALLOWED" };
}
