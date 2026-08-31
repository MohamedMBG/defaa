import {
  type AuthzSubject,
  type CustomRoleCreate,
  type CustomRoleUpdate,
  type FunctionalPermission,
  type TeamPolicyDecision,
  canManageCustomRole,
} from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";

import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma.service.js";

export interface CustomRoleSummary {
  id: string;
  name: string;
  description: string | null;
  permissions: FunctionalPermission[];
  memberCount: number;
}

export interface CustomRoleContext {
  cabinetId: string;
  actorUserId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export type CustomRoleOutcome<T> =
  | { status: "OK"; value: T }
  | { status: "NOT_FOUND" }
  | { status: "IN_USE" }
  | { status: "CONFLICT" }
  | { status: "DENIED"; decision: Extract<TeamPolicyDecision, { granted: false }> };

function toSummary(role: {
  id: string;
  name: string;
  description: string | null;
  permissions: { permission: string }[];
  _count: { memberships: number };
}): CustomRoleSummary {
  return {
    id: role.id,
    name: role.name,
    description: role.description,
    // Input validation ensures every persisted name is a known permission.
    permissions: role.permissions.map((row) => row.permission as FunctionalPermission),
    memberCount: role._count.memberships,
  };
}

@Injectable()
export class CustomRoleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(cabinetId: string): Promise<CustomRoleSummary[]> {
    const roles = await this.prisma.withTenant(cabinetId, (tx) =>
      tx.customRole.findMany({
        select: {
          id: true,
          name: true,
          description: true,
          permissions: { select: { permission: true }, orderBy: { permission: "asc" } },
          _count: { select: { memberships: { where: { deletedAt: null } } } },
        },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      }),
    );
    return roles.map(toSummary);
  }

  async create(
    context: CustomRoleContext,
    input: CustomRoleCreate,
  ): Promise<CustomRoleOutcome<CustomRoleSummary>> {
    const decision = canManageCustomRole(context.actorSubject, input.permissions);
    if (!decision.granted) return { status: "DENIED", decision };

    try {
      const role = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        const created = await tx.customRole.create({
          data: {
            cabinetId: context.cabinetId,
            name: input.name,
            description: input.description ?? null,
            createdBy: context.actorUserId,
            updatedBy: context.actorUserId,
          },
          select: { id: true },
        });
        if (input.permissions.length > 0) {
          await tx.customRolePermission.createMany({
            data: input.permissions.map((permission) => ({
              cabinetId: context.cabinetId,
              customRoleId: created.id,
              permission,
            })),
          });
        }
        return tx.customRole.findFirstOrThrow({
          where: { id: created.id },
          select: {
            id: true,
            name: true,
            description: true,
            permissions: { select: { permission: true }, orderBy: { permission: "asc" } },
            _count: { select: { memberships: { where: { deletedAt: null } } } },
          },
        });
      });
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "team.custom_role.created",
        requestId: context.requestId,
        metadata: { customRoleId: role.id },
      });
      return { status: "OK", value: toSummary(role) };
    } catch (error: unknown) {
      if (isUniqueViolation(error)) return { status: "CONFLICT" };
      throw error;
    }
  }

  async update(
    context: CustomRoleContext,
    id: string,
    input: CustomRoleUpdate,
  ): Promise<CustomRoleOutcome<CustomRoleSummary>> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const current = await tx.customRole.findFirst({
        where: { id },
        select: { id: true, permissions: { select: { permission: true } } },
      });
      if (!current) return { status: "NOT_FOUND" } as const;

      const nextPermissions = input.permissions ?? current.permissions.map((row) => row.permission);
      const decision = canManageCustomRole(
        context.actorSubject,
        nextPermissions as FunctionalPermission[],
      );
      if (!decision.granted) return { status: "DENIED", decision } as const;

      try {
        await tx.customRole.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            updatedBy: context.actorUserId,
            version: { increment: 1 },
          },
        });

        if (input.permissions !== undefined) {
          await tx.customRolePermission.deleteMany({ where: { customRoleId: id } });
          if (input.permissions.length > 0) {
            await tx.customRolePermission.createMany({
              data: input.permissions.map((permission) => ({
                cabinetId: context.cabinetId,
                customRoleId: id,
                permission,
              })),
            });
          }
        }
        const role = await tx.customRole.findFirstOrThrow({
          where: { id },
          select: {
            id: true,
            name: true,
            description: true,
            permissions: { select: { permission: true }, orderBy: { permission: "asc" } },
            _count: { select: { memberships: { where: { deletedAt: null } } } },
          },
        });

        // The request-time authorization source is the membership's explicit
        // grant set. Refresh every attached member in this same transaction so
        // role changes take effect together and no stale role grants remain.
        if (input.permissions !== undefined) {
          const permissionsToSynchronize = input.permissions;
          const memberships = await tx.membership.findMany({
            where: { customRoleId: id, deletedAt: null },
            select: { id: true },
          });
          if (memberships.length > 0) {
            const membershipIds = memberships.map((membership) => membership.id);
            await tx.permissionGrant.deleteMany({ where: { membershipId: { in: membershipIds } } });
            if (permissionsToSynchronize.length > 0) {
              await tx.permissionGrant.createMany({
                data: membershipIds.flatMap((membershipId) =>
                  permissionsToSynchronize.map((permission) => ({
                    cabinetId: context.cabinetId,
                    membershipId,
                    permission,
                    createdBy: context.actorUserId,
                  })),
                ),
              });
            }
            await tx.membership.updateMany({
              where: { id: { in: membershipIds } },
              data: {
                accessVersion: { increment: 1 },
                version: { increment: 1 },
                updatedBy: context.actorUserId,
              },
            });
          }
        }
        return { status: "OK", value: toSummary(role) } as const;
      } catch (error: unknown) {
        if (isUniqueViolation(error)) return { status: "CONFLICT" } as const;
        throw error;
      }
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "team.custom_role.updated",
        requestId: context.requestId,
        metadata: { customRoleId: id, fields: Object.keys(input) },
      });
    }
    return outcome;
  }

  async remove(context: CustomRoleContext, id: string): Promise<CustomRoleOutcome<undefined>> {
    const decision = canManageCustomRole(context.actorSubject, []);
    if (!decision.granted) return { status: "DENIED", decision };

    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const role = await tx.customRole.findFirst({
        where: { id },
        select: { _count: { select: { memberships: { where: { deletedAt: null } } } } },
      });
      if (!role) return { status: "NOT_FOUND" } as const;
      if (role._count.memberships > 0) return { status: "IN_USE" } as const;
      await tx.customRole.delete({ where: { id } });
      return { status: "OK", value: undefined } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "team.custom_role.deleted",
        requestId: context.requestId,
        metadata: { customRoleId: id },
      });
    }
    return outcome;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
