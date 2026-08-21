import {
  DOSSIER_ACCESS_MODES,
  MEMBERSHIP_STATUSES,
  ROLE_PRESETS,
  type DossierAccessMode,
  type MembershipStatus,
  type RolePreset,
} from "@dossier-calm/contracts";

/**
 * The single mapping from the backend's team vocabulary to the Arabic
 * catalogue, mirroring `lib/client-labels.ts` and `lib/party-labels.ts`. No
 * component switches on a raw role, status, or access-mode string.
 */
export const rolePresetKey = (preset: RolePreset): string => `team.role.${preset}`;
export const membershipStatusKey = (status: MembershipStatus): string => `team.status.${status}`;
export const accessModeKey = (mode: DossierAccessMode): string => `team.access.${mode}`;

export function membershipStatusTone(
  status: MembershipStatus,
): "success" | "neutral" | "warning" | "navy" {
  switch (status) {
    case "ACTIVE":
      return "success";
    case "INVITED":
      return "navy";
    case "SUSPENDED":
      return "warning";
    case "DEACTIVATED":
    default:
      return "neutral";
  }
}

/**
 * Statuses an administrator may set. `INVITED` is excluded because it is not
 * assignable — `membershipStatusUpdateSchema` excludes it server-side, since a
 * membership becomes INVITED only by being invited.
 */
export const ASSIGNABLE_STATUSES = MEMBERSHIP_STATUSES.filter(
  (status): status is Exclude<MembershipStatus, "INVITED"> => status !== "INVITED",
);

export { DOSSIER_ACCESS_MODES, ROLE_PRESETS };
export type { DossierAccessMode, MembershipStatus, RolePreset };
