import {
  type AuthzSubject,
  type FunctionalPermission,
  type MembershipAdminUpdate,
  type RolePreset,
  type TeamPolicyDecision,
  canAdministerMembershipUpdate,
  canManageCustomRole,
} from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";

import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma.service.js";

export interface MembershipSummary {
  id: string;
  userId: string;
  /**
   * The member's name, the one thing a team screen cannot be built without.
   * Nothing else from `users` is exposed here — no email, no OIDC subject —
   * because naming a colleague inside your own cabinet is ordinary team
   * awareness while their login identity is not.
   */
  displayName: string;
  status: string;
  rolePreset: string;
  accessMode: string;
  language: string;
  permissions: string[];
  /** The reusable cabinet role this member was configured from, if any. */
  customRoleId: string | null;
}

export interface AdminContext {
  cabinetId: string;
  actorMembershipId: string;
  actorUserId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export type UpdateOutcome =
  | { status: "OK"; membership: MembershipSummary }
  | { status: "NOT_FOUND" }
  | { status: "DENIED"; decision: Extract<TeamPolicyDecision, { granted: false }> };

@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Names for the given users. `users` is global identity by design — no cabinet
   * column, no RLS policy, and no grant to the tenant role — so it cannot be
   * joined from inside a tenant transaction. It is read by primary key on the
   * base connection instead, the same pattern `SessionIdentityService` already
   * uses, and only ever for ids that came out of this cabinet's own memberships.
   */
  private async displayNames(userIds: string[]): Promise<Map<string, string>> {
    if (userIds.length === 0) return new Map();

    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(userIds)] } },
      select: { id: true, displayName: true },
    });

    return new Map(users.map((user) => [user.id, user.displayName]));
  }

  async listMemberships(cabinetId: string): Promise<MembershipSummary[]> {
    const rows = await this.prisma.withTenant(cabinetId, (tx) =>
      tx.membership.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          userId: true,
          status: true,
          rolePreset: true,
          accessMode: true,
          language: true,
          customRoleId: true,
          permissions: { select: { permission: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
    );

    const names = await this.displayNames(rows.map((row) => row.userId));

    return rows.map((row) => ({
      ...row,
      // A membership's user is guaranteed by the foreign key, so the fallback is
      // unreachable; it exists so a missing row could never crash the list.
      displayName: names.get(row.userId) ?? "",
      permissions: row.permissions.map((grant) => grant.permission),
    }));
  }

  /**
   * Applies a security-sensitive membership update: verifies the policy, writes
   * the change and any permission-grant replacement in one tenant-scoped
   * transaction, bumps `accessVersion` so the next request reloads the subject,
   * and appends an audit event. All authorization runs server-side.
   */
  async updateMembership(
    context: AdminContext,
    targetId: string,
    update: MembershipAdminUpdate,
  ): Promise<UpdateOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const target = await tx.membership.findFirst({
        where: { id: targetId, deletedAt: null },
        select: { id: true, status: true },
      });
      if (!target) return { status: "NOT_FOUND" } as const;

      const actor = await tx.membership.findFirst({
        where: { id: context.actorMembershipId },
        select: { rolePreset: true },
      });

      const decision = canAdministerMembershipUpdate(
        {
          ...context.actorSubject,
          membershipId: context.actorMembershipId,
          rolePreset: (actor?.rolePreset ?? "CUSTOM") as RolePreset,
        },
        { membershipId: target.id, status: target.status as never },
        update,
      );
      if (!decision.granted) return { status: "DENIED", decision } as const;

      // Attaching a role copies its permissions into the member's own grants,
      // which is exactly the escalation `canManageCustomRole` guards: an actor
      // without `cabinet.manage` must not hand out a permission they do not
      // hold, whether they type it or reach it through a role.
      let permissionsFromRole: FunctionalPermission[] | undefined;
      if (update.customRoleId !== undefined && update.customRoleId !== null) {
        const role = await tx.customRole.findFirst({
          where: { id: update.customRoleId },
          select: { permissions: { select: { permission: true } } },
        });
        if (!role) return { status: "NOT_FOUND" } as const;

        permissionsFromRole = role.permissions.map(
          (grant) => grant.permission as FunctionalPermission,
        );
        const roleDecision = canManageCustomRole(context.actorSubject, permissionsFromRole);
        if (!roleDecision.granted) return { status: "DENIED", decision: roleDecision } as const;
      }

      await tx.membership.update({
        where: { id: targetId },
        data: {
          rolePreset: update.rolePreset,
          accessMode: update.accessMode,
          status: update.status,
          language: update.language,
          ...(update.customRoleId !== undefined ? { customRoleId: update.customRoleId } : {}),
          accessVersion: { increment: 1 },
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
      });

      // An explicit permission list always wins over the role's: the caller
      // named the exact grants, and the role stays attached only as provenance.
      const nextPermissions = update.permissions ?? permissionsFromRole;
      if (nextPermissions !== undefined) {
        await tx.permissionGrant.deleteMany({ where: { membershipId: targetId } });
        if (nextPermissions.length > 0) {
          await tx.permissionGrant.createMany({
            data: nextPermissions.map((permission) => ({
              cabinetId: context.cabinetId,
              membershipId: targetId,
              permission,
              createdBy: context.actorUserId,
            })),
          });
        }
      }

      const updated = await tx.membership.findFirstOrThrow({
        where: { id: targetId },
        select: {
          id: true,
          userId: true,
          status: true,
          rolePreset: true,
          accessMode: true,
          language: true,
          customRoleId: true,
          permissions: { select: { permission: true } },
        },
      });

      return {
        status: "OK",
        membership: {
          ...updated,
          permissions: updated.permissions.map((grant) => grant.permission),
        },
      } as const;
    });

    if (outcome.status !== "OK") return outcome;

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "team.membership.updated",
      requestId: context.requestId,
      metadata: { targetMembershipId: targetId, fields: Object.keys(update) },
    });

    // Resolved after the transaction, on the base connection, for the same
    // reason `displayNames` documents: `users` is outside tenant scope.
    const names = await this.displayNames([outcome.membership.userId]);

    return {
      status: "OK",
      membership: {
        ...outcome.membership,
        displayName: names.get(outcome.membership.userId) ?? "",
      },
    };
  }
}
