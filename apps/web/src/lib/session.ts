import type { AuthzSubject, FunctionalPermission, SessionIdentity } from "@dossier-calm/contracts";

/**
 * The authorization subject backing `can()`. Rebuilt from the real
 * `GET /api/v1/auth/session` response by `setSessionIdentity` (see
 * `hooks/use-session.tsx`) — never from mock data. Until the session
 * resolves, or once it is cleared (logout, 401, no session), the subject
 * below denies every permission: `hasPermission` in `@dossier-calm/contracts`
 * requires `membershipStatus === "ACTIVE"`.
 *
 * This drives UI affordances only. Hiding a button is never authorization:
 * the API enforces every one of these permissions server-side on each
 * request (AGENTS.md §6).
 */
const NO_SESSION_SUBJECT: AuthzSubject = {
  membershipStatus: "DEACTIVATED",
  accessMode: "NONE",
  permissions: new Set(),
};

export let currentSubject: AuthzSubject = NO_SESSION_SUBJECT;

/** Called by the session layer whenever the resolved identity changes. */
export function setSessionIdentity(identity: SessionIdentity | null): void {
  currentSubject = identity
    ? {
        membershipStatus: identity.membership.status,
        accessMode: identity.membership.accessMode,
        permissions: new Set(identity.membership.permissions),
      }
    : NO_SESSION_SUBJECT;
}

/** Does the signed-in member hold a functional permission? */
export function can(permission: FunctionalPermission, subject: AuthzSubject = currentSubject) {
  return subject.membershipStatus === "ACTIVE" && subject.permissions.has(permission);
}
