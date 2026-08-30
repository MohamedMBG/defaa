import { z } from "zod";

import {
  type AuthzSubject,
  type FunctionalPermission,
  ROLE_PRESET_PERMISSIONS,
  dossierAccessModeSchema,
  functionalPermissionSchema,
  rolePresetSchema,
} from "./permissions.js";
import { membershipLanguageSchema } from "./team-policy.js";

/**
 * Team-invitation policy (Master Plan §8, Milestone 1). Pure and side-effect
 * free: decides whether an actor may invite a new membership and what functional
 * grants the invitation seeds. Controllers must parse the payload with
 * invitationCreateSchema before calling canInviteMembership so client-supplied
 * cabinet/user/status fields cannot be mass-assigned.
 */
export const invitationCreateSchema = z
  .object({
    email: z.string().email(),
    rolePreset: rolePresetSchema,
    accessMode: dossierAccessModeSchema.default("ASSIGNED_ONLY"),
    language: membershipLanguageSchema.default("fr"),
    /** Explicit grants that replace the preset seed when present. */
    permissions: z.array(functionalPermissionSchema).max(64).optional(),
  })
  .strict();

export type InvitationCreate = z.infer<typeof invitationCreateSchema>;

export const invitationAcceptSchema = z
  .object({
    token: z.string().uuid(),
    password: z.string().min(12).max(128),
    displayName: z.string().trim().min(2).max(160),
  })
  .strict();
export type InvitationAccept = z.infer<typeof invitationAcceptSchema>;

export type InvitationDenyReason =
  | "MEMBERSHIP_INACTIVE"
  | "MISSING_PERMISSION"
  | "OWNER_ROLE_REQUIRES_CABINET_MANAGE"
  | "CANNOT_GRANT_UNHELD_PERMISSION";

export type InvitationDecision =
  | { granted: true; reason: "ALLOWED" }
  | { granted: false; reason: InvitationDenyReason; missingPermission?: FunctionalPermission };

/**
 * The functional grants an accepted invitation would seed. Explicit permissions
 * override the preset defaults; otherwise the preset supplies them. Deduplicated
 * so the caller can persist one grant per permission.
 */
export function resolveInvitedPermissions(invite: InvitationCreate): FunctionalPermission[] {
  const source = invite.permissions ?? ROLE_PRESET_PERMISSIONS[invite.rolePreset];
  return [...new Set(source)];
}

/**
 * May `actor` create this invitation? Requires an active membership holding
 * team.invite. Owner presets require cabinet.manage, and an actor without
 * cabinet.manage cannot seed a permission they do not themselves hold (no
 * privilege escalation via invite). Returns the first failing gate so the caller
 * can audit the precise reason.
 */
export function canInviteMembership(
  actor: AuthzSubject,
  invite: InvitationCreate,
): InvitationDecision {
  if (actor.membershipStatus !== "ACTIVE") {
    return { granted: false, reason: "MEMBERSHIP_INACTIVE" };
  }

  if (!actor.permissions.has("team.invite")) {
    return { granted: false, reason: "MISSING_PERMISSION", missingPermission: "team.invite" };
  }

  if (invite.rolePreset === "OWNER" && !actor.permissions.has("cabinet.manage")) {
    return { granted: false, reason: "OWNER_ROLE_REQUIRES_CABINET_MANAGE" };
  }

  if (!actor.permissions.has("cabinet.manage")) {
    for (const permission of resolveInvitedPermissions(invite)) {
      if (!actor.permissions.has(permission)) {
        return {
          granted: false,
          reason: "CANNOT_GRANT_UNHELD_PERMISSION",
          missingPermission: permission,
        };
      }
    }
  }

  return { granted: true, reason: "ALLOWED" };
}

/**
 * Guards the INVITED → ACTIVE transition. Only a membership still in INVITED may
 * be accepted, and the accepting OIDC identity must match the invited email so a
 * different signed-in user cannot claim someone else's invitation.
 */
export function canAcceptInvitation(
  membershipStatus: AuthzSubject["membershipStatus"],
  invitedEmail: string,
  acceptingEmail: string,
): { granted: true } | { granted: false; reason: "NOT_INVITED" | "IDENTITY_MISMATCH" } {
  if (membershipStatus !== "INVITED") return { granted: false, reason: "NOT_INVITED" };
  if (invitedEmail.trim().toLowerCase() !== acceptingEmail.trim().toLowerCase()) {
    return { granted: false, reason: "IDENTITY_MISMATCH" };
  }
  return { granted: true };
}
