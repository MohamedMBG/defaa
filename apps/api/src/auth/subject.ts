import {
  type AuthzSubject,
  type DossierAccessMode,
  FUNCTIONAL_PERMISSIONS,
  type FunctionalPermission,
  type MembershipStatus,
} from "@dossier-calm/contracts";

const KNOWN_PERMISSIONS = new Set<string>(FUNCTIONAL_PERMISSIONS);

export interface MembershipSubjectInput {
  membershipStatus: MembershipStatus;
  accessMode: DossierAccessMode;
  /** Stored grant names; may contain values not in the current vocabulary. */
  permissions: string[];
}

/**
 * Builds the authorization subject from a resolved membership and its stored
 * permission grants. Grant names outside the current `FUNCTIONAL_PERMISSIONS`
 * vocabulary are dropped so a stale row can never widen access.
 */
export function buildAuthzSubject(input: MembershipSubjectInput): AuthzSubject {
  const permissions = new Set<FunctionalPermission>(
    input.permissions.filter((name): name is FunctionalPermission => KNOWN_PERMISSIONS.has(name)),
  );

  return {
    membershipStatus: input.membershipStatus,
    accessMode: input.accessMode,
    permissions,
  };
}
