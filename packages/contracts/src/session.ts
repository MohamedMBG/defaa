import { z } from "zod";

import {
  type AuthzSubject,
  dossierAccessModeSchema,
  functionalPermissionSchema,
  membershipStatusSchema,
  rolePresetSchema,
} from "./permissions.js";

/**
 * The signed-in member's own session context, as returned by
 * `GET /api/v1/auth/session`.
 *
 * It answers exactly the questions a client cannot answer for itself: am I
 * signed in, who am I, which cabinet is active, which membership is active, and
 * what may that membership do. Nothing more — this is not a directory, not a
 * membership list, and not a place to learn about other people.
 *
 * Deliberately absent, and never to be added here:
 *
 * - the session id, the session cookie, its expiry, or any token;
 * - OIDC claims, the OIDC subject, or the identity provider's response;
 * - the user's email or any other identifier beyond the display name;
 * - any other membership the user holds, in this cabinet or another.
 *
 * `permissions` is the membership's EXPLICIT grant set — the same set the API's
 * permission guard evaluates — not the defaults implied by `rolePreset`. The two
 * diverge as soon as a grant is edited, and the grants are authoritative.
 *
 * A permission listed here is a UI affordance, never authorization. The API
 * re-checks every one of them server-side on each request (AGENTS.md §6).
 */

export const sessionUserSchema = z
  .object({
    id: z.string().uuid(),
    displayName: z.string(),
  })
  .strict();

export const sessionCabinetSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
  })
  .strict();

export const sessionMembershipSchema = z
  .object({
    id: z.string().uuid(),
    status: membershipStatusSchema,
    rolePreset: rolePresetSchema,
    accessMode: dossierAccessModeSchema,
    /**
     * The membership's interface language. `fr` rows are legacy from the
     * bilingual phase and are scheduled for removal (AGENTS.md §4); the
     * interface itself is Arabic-only regardless of this value.
     */
    language: z.string(),
    /** Explicit grants, sorted, and already filtered to the known vocabulary. */
    permissions: z.array(functionalPermissionSchema),
  })
  .strict();

export const sessionIdentitySchema = z
  .object({
    user: sessionUserSchema,
    cabinet: sessionCabinetSchema,
    membership: sessionMembershipSchema,
  })
  .strict();

export type SessionUser = z.infer<typeof sessionUserSchema>;
export type SessionCabinet = z.infer<typeof sessionCabinetSchema>;
export type SessionMembership = z.infer<typeof sessionMembershipSchema>;
export type SessionIdentity = z.infer<typeof sessionIdentitySchema>;

/**
 * Rebuilds the authorization subject from a session response, so a client
 * evaluating an affordance uses the same evaluator the API does rather than a
 * second, drifting copy of the rules.
 *
 * This decides what to SHOW. It never decides what is allowed: the API holds
 * that decision and re-makes it on every request.
 */
export function subjectFromSession(identity: SessionIdentity): AuthzSubject {
  return {
    membershipStatus: identity.membership.status,
    accessMode: identity.membership.accessMode,
    permissions: new Set(identity.membership.permissions),
  };
}
