import {
  dossierAccessModeSchema,
  type CustomRoleCreate,
  type CustomRoleUpdate,
  functionalPermissionSchema,
  membershipStatusSchema,
  rolePresetSchema,
  type MembershipAdminUpdate,
  type InvitationCreate,
} from "@dossier-calm/contracts";
import { z } from "zod";

import { apiClient } from "./client";

/**
 * Response shape for `GET /api/v1/team/memberships` and
 * `PATCH /api/v1/team/memberships/:id`. Both answer the same `MembershipSummary`
 * that `TeamService` returns, so one schema covers the list and the result of an
 * update — the mutation's response is what refreshes the row.
 *
 * Validated here rather than shared through `@dossier-calm/contracts`, matching
 * `lib/api/clients.ts`: the contracts package owns the REQUEST vocabulary
 * (`membershipAdminUpdateSchema`, the permission and role enums), and this file
 * pins the response to what the endpoint actually returns. Nothing is invented:
 * there is no dossier count and no email here, because the endpoint returns
 * neither.
 *
 * `language` is deliberately permissive (`string`). The API stores `fr`/`ar`,
 * the UI never renders it, and a value outside that pair must not fail the whole
 * list.
 */
const membershipSummarySchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  displayName: z.string(),
  status: membershipStatusSchema,
  rolePreset: rolePresetSchema,
  accessMode: dossierAccessModeSchema,
  language: z.string(),
  /**
   * The reusable cabinet role this member was configured from, or null. It is
   * provenance, not authorization: `permissions` below is what the server
   * evaluates, and attaching a role is what copied them there.
   */
  customRoleId: z.string().uuid().nullable(),
  // Grant names outside the current vocabulary are dropped rather than rejected,
  // exactly as `buildAuthzSubject` does server-side: a stale row must never
  // break the screen, and it must never widen what the UI offers either.
  permissions: z.array(z.string()).transform((names) =>
    names.filter((name): name is z.infer<typeof functionalPermissionSchema> => {
      return functionalPermissionSchema.safeParse(name).success;
    }),
  ),
});

export type MembershipSummary = z.infer<typeof membershipSummarySchema>;

const membershipListSchema = z.array(membershipSummarySchema);

const invitationSummarySchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  rolePreset: rolePresetSchema,
  status: z.string(),
});

export type InvitationSummary = z.infer<typeof invitationSummarySchema>;

const invitationListSchema = z.array(invitationSummarySchema);

/** Every membership in the caller's cabinet. The API scopes it; there is no query. */
export async function listMemberships(signal?: AbortSignal): Promise<MembershipSummary[]> {
  const body = await apiClient.get<unknown>("/team/memberships", signal);
  return membershipListSchema.parse(body);
}

/**
 * Applies a membership change. The body is built with the contracts schema the
 * API parses it with, so an unknown field cannot be sent by accident.
 *
 * Authorization is the server's: `canAdministerMembershipUpdate` decides, and a
 * refusal arrives as `403 AUTHORIZATION_DENIED`. Hiding a control in the UI is
 * only an affordance.
 */
export async function updateMembership(
  membershipId: string,
  update: MembershipAdminUpdate,
): Promise<MembershipSummary> {
  const body = await apiClient.patch<unknown>(`/team/memberships/${membershipId}`, update);
  return membershipSummarySchema.parse(body);
}

/** List pending invitations in the current cabinet. */
export async function listInvitations(signal?: AbortSignal): Promise<InvitationSummary[]> {
  const body = await apiClient.get<unknown>("/team/invitations", signal);
  return invitationListSchema.parse(body);
}

/** Create a new invitation. */
export async function createInvitation(data: InvitationCreate): Promise<InvitationSummary> {
  const body = await apiClient.post<unknown>("/team/invitations", data);
  return invitationSummarySchema.parse(body);
}

/** Revoke a pending invitation. */
export async function revokeInvitation(invitationId: string): Promise<InvitationSummary> {
  const body = await apiClient.post<unknown>(`/team/invitations/${invitationId}/revoke`, {});
  return invitationSummarySchema.parse(body);
}

/**
 * Response shape for the `/team/custom-roles` endpoints. Pinned here for the
 * same reason `membershipSummarySchema` is: contracts owns the REQUEST
 * vocabulary (`customRoleCreateSchema`, `customRoleUpdateSchema`), and this
 * file pins what the endpoint actually returns.
 *
 * Permission names outside the current vocabulary are dropped rather than
 * rejected, exactly as the membership list does: a stale grant must not break
 * the screen, and it must not widen what the editor offers either.
 */
const customRoleSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  permissions: z.array(z.string()).transform((names) =>
    names.filter((name): name is z.infer<typeof functionalPermissionSchema> => {
      return functionalPermissionSchema.safeParse(name).success;
    }),
  ),
  memberCount: z.number().int().nonnegative(),
});

export type CustomRoleSummary = z.infer<typeof customRoleSummarySchema>;

const customRoleListSchema = z.array(customRoleSummarySchema);

/** Every reusable role in the caller's cabinet. The API scopes it; there is no query. */
export async function listCustomRoles(signal?: AbortSignal): Promise<CustomRoleSummary[]> {
  const body = await apiClient.get<unknown>("/team/custom-roles", signal);
  return customRoleListSchema.parse(body);
}

/** Create a reusable role. Server-side `canManageCustomRole` decides. */
export async function createCustomRole(data: CustomRoleCreate): Promise<CustomRoleSummary> {
  const body = await apiClient.post<unknown>("/team/custom-roles", data);
  return customRoleSummarySchema.parse(body);
}

/**
 * Apply a role change. Sending `permissions` rewrites the grants of every
 * member holding the role, in one transaction on the server.
 */
export async function updateCustomRole(
  roleId: string,
  update: CustomRoleUpdate,
): Promise<CustomRoleSummary> {
  const body = await apiClient.patch<unknown>(`/team/custom-roles/${roleId}`, update);
  return customRoleSummarySchema.parse(body);
}

/** Delete a role. The API answers 409 while any member still holds it. */
export async function deleteCustomRole(roleId: string): Promise<void> {
  await apiClient.delete<unknown>(`/team/custom-roles/${roleId}`);
}
