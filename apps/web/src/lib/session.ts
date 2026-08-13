import {
  ROLE_PRESET_PERMISSIONS,
  type AuthzSubject,
  type DossierAccessMode,
  type FunctionalPermission,
} from "@dossier-calm/contracts";

import { currentMember, type CabinetMember } from "./mock-data";

/**
 * The signed-in member's authorization subject.
 *
 * The web app is not yet wired to the API's OIDC session, so the subject is
 * derived locally from the prototype's current member. It is built from the same
 * `ROLE_PRESET_PERMISSIONS` table the API seeds real grants from, and it has the
 * same `AuthzSubject` shape the contracts evaluator consumes — so replacing this
 * module with the session the API returns changes nothing downstream.
 *
 * This drives UI affordances only. Hiding a button is never authorization: the
 * API enforces every one of these permissions server-side on each request
 * (AGENTS.md §6).
 */

/** Maps the prototype's member access field onto the real access-mode vocabulary. */
const ACCESS_MODES: Record<CabinetMember["access"], DossierAccessMode> = {
  all: "ALL_NON_RESTRICTED",
  allExcept: "ALL_EXCEPT_DENIED",
  assigned: "ASSIGNED_ONLY",
  selected: "SELECTED_ONLY",
};

export function subjectFor(member: CabinetMember): AuthzSubject {
  return {
    membershipStatus: member.status === "active" ? "ACTIVE" : "SUSPENDED",
    accessMode: ACCESS_MODES[member.access],
    permissions: new Set(ROLE_PRESET_PERMISSIONS[member.rolePreset]),
  };
}

export const currentSubject: AuthzSubject = subjectFor(currentMember);

/** Does the signed-in member hold a functional permission? */
export function can(permission: FunctionalPermission, subject: AuthzSubject = currentSubject) {
  return subject.membershipStatus === "ACTIVE" && subject.permissions.has(permission);
}
