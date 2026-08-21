import {
  dossierAccessModeSchema,
  functionalPermissionSchema,
  membershipStatusSchema,
  rolePresetSchema,
  type MembershipAdminUpdate,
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
