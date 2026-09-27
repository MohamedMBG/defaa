import type { FunctionalPermission, SessionIdentity } from "@defaa/contracts";
import { Injectable } from "@nestjs/common";

import { PrismaService } from "../prisma.service.js";
import type { TenantRequest } from "../request-context.js";

/**
 * Projects the request's ALREADY-RESOLVED session context into the response
 * `GET /api/v1/auth/session` returns.
 *
 * It resolves no session of its own. {@link AuthContextMiddleware} is the single
 * session-resolution path: it verifies the cookie, loads the session through
 * {@link SessionService.findValid}, and sets `authzSubject`, `cabinetId`,
 * `userId`, and `membershipId` on the request. This service only reads those and
 * fetches the two display fields — the user's name and the cabinet's name — that
 * the subject does not carry. No cabinet, user, or membership id is ever taken
 * from the request body, query, or a header.
 *
 * `permissions`, `status`, and `accessMode` come from `request.authzSubject`,
 * the very object `PermissionsGuard` evaluates, so what the UI is told it may do
 * and what the API will actually allow cannot drift apart. They are NOT re-read
 * from the database and are NOT derived from the role preset.
 */

/** Membership fields the subject does not carry and the response needs. */
const MEMBERSHIP_SELECT = {
  id: true,
  rolePreset: true,
  language: true,
  cabinet: { select: { id: true, name: true } },
} as const;

@Injectable()
export class SessionIdentityService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The caller's own session context, or `null` when the request carries no
   * usable one. Every `null` is reported to the caller as the same 401: a
   * missing cookie, a tampered one, an expired or revoked session, and a
   * membership or cabinet that has since gone are indistinguishable.
   */
  async findForRequest(request: TenantRequest): Promise<SessionIdentity | null> {
    const { authzSubject, cabinetId, userId, membershipId } = request;
    if (!authzSubject || !cabinetId || !userId || !membershipId) return null;

    // Tenant-scoped: RLS confines `memberships` and `cabinets` to the session's
    // cabinet, so this cannot read another cabinet's row even if the ids were
    // wrong. The membership is additionally bound to the session's user.
    const membership = await this.prisma.withTenant(cabinetId, (tx) =>
      tx.membership.findFirst({
        where: { id: membershipId, userId },
        select: MEMBERSHIP_SELECT,
      }),
    );
    if (!membership) return null;

    // `users` is global identity by design — no cabinet column, no RLS policy,
    // and no grant to the tenant role — so it cannot be joined from inside the
    // tenant transaction. Read it by primary key under the auth bootstrap role,
    // the same pattern session resolution itself already uses for `sessions`.
    // The id comes from the session, never from the request.
    const user = await this.prisma.withAuthBootstrap((tx) =>
      tx.user.findUnique({
        where: { id: userId },
        select: { id: true, displayName: true },
      }),
    );
    if (!user) return null;

    return {
      user: { id: user.id, displayName: user.displayName },
      cabinet: { id: membership.cabinet.id, name: membership.cabinet.name },
      membership: {
        id: membership.id,
        status: authzSubject.membershipStatus,
        rolePreset: membership.rolePreset,
        accessMode: authzSubject.accessMode,
        language: membership.language,
        // Sorted so the response is stable across requests and diffable in tests.
        permissions: [...authzSubject.permissions].sort() as FunctionalPermission[],
      },
    };
  }
}
