import { hasPermission } from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";
import type { DossierContext } from "./dossier.service.js";

/**
 * DossierAssignment — who is responsible for a file.
 *
 * This is what `ASSIGNED_ONLY` reads. Creating an assignment therefore widens
 * someone's access, so every write gates on THREE independent checks:
 *
 * 1. `dossier.assign` on the caller. Its own permission, not `dossier.update`:
 *    LEGAL_ASSISTANT holds `dossier.update`, and an assistant who may edit a
 *    matter must not thereby be able to hand a colleague access to it. Held by
 *    the OWNER, ADMINISTRATOR, and LAWYER presets, and grantable explicitly on
 *    any membership. The route guard checks it too; it is repeated here so the
 *    rule survives a controller refactor.
 * 2. the dossier: the caller must be able to reach this specific file, which no
 *    functional permission establishes on its own;
 * 3. the target: the membership must be ACTIVE in the caller's cabinet, which
 *    RLS confines and the status check completes.
 *
 * An assignment grants no dossier action by itself — it only satisfies
 * `isAssigned`; the assignee still needs their own functional permissions. And
 * it is not an override: an explicit DENY still wins over it, and a restricted
 * dossier still needs an explicit ALLOW. `canAccessDossier` in
 * `@dossier-calm/contracts` remains the authority (`canAccessDossier`).
 *
 * Every denial is reported as NOT_FOUND, except a missing `dossier.assign`,
 * which is the caller's own permission and discloses nothing about the file.
 */

export interface AssignmentSummary {
  id: string;
  dossierId: string;
  membershipId: string;
  createdAt: Date;
}

export type AssignOutcome =
  | { status: "OK"; assignment: AssignmentSummary }
  | { status: "DOSSIER_NOT_ACCESSIBLE" }
  | { status: "MEMBERSHIP_NOT_FOUND" }
  | { status: "PERMISSION_DENIED" }
  | { status: "CONFLICT" };

export type UnassignOutcome = {
  status: "OK" | "NOT_FOUND" | "DOSSIER_NOT_ACCESSIBLE" | "PERMISSION_DENIED";
};

export type ListAssignmentsOutcome =
  | { status: "OK"; assignments: AssignmentSummary[] }
  | { status: "DOSSIER_NOT_ACCESSIBLE" };

const ASSIGNMENT_SELECT = {
  id: true,
  dossierId: true,
  membershipId: true,
  createdAt: true,
} satisfies Prisma.DossierAssignmentSelect;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

@Injectable()
export class DossierAssignmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  async listForDossier(
    context: DossierContext,
    dossierId: string,
  ): Promise<ListAssignmentsOutcome> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

      const assignments = await tx.dossierAssignment.findMany({
        where: { dossierId },
        select: ASSIGNMENT_SELECT,
        orderBy: { createdAt: "asc" },
      });
      return { status: "OK", assignments } as const;
    });
  }

  /**
   * Makes one membership responsible for one dossier. A second identical
   * assignment is a conflict rather than a silent no-op: the caller believes
   * they changed something, and the unique constraint says otherwise.
   */
  async assign(
    context: DossierContext,
    dossierId: string,
    membershipId: string,
  ): Promise<AssignOutcome> {
    if (!hasPermission(context.actorSubject, "dossier.assign")) {
      return { status: "PERMISSION_DENIED" };
    }

    let outcome: AssignOutcome;
    try {
      outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        const canAccess = await this.dossierAccess.canAccess(
          tx,
          context.actorSubject,
          context.actorMembershipId,
          dossierId,
        );
        if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

        // Tenant-scoped: a membership from another cabinet cannot be seen here,
        // so a caller cannot assign an outsider to their file by guessing an id.
        // An inactive or removed membership is refused — assigning work to a
        // suspended account would hand it access it must not have.
        const membership = await tx.membership.findFirst({
          where: { id: membershipId, status: "ACTIVE", deletedAt: null },
          select: { id: true },
        });
        if (!membership) return { status: "MEMBERSHIP_NOT_FOUND" } as const;

        const assignment = await tx.dossierAssignment.create({
          data: {
            cabinetId: context.cabinetId,
            dossierId,
            membershipId: membership.id,
            createdBy: context.actorUserId,
          },
          select: ASSIGNMENT_SELECT,
        });
        return { status: "OK", assignment } as const;
      });
    } catch (error) {
      if (isUniqueViolation(error)) return { status: "CONFLICT" };
      throw error;
    }

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "dossier.assigned",
        // Assignment widens access, so it is a security-relevant change.
        severity: "WARNING",
        requestId: context.requestId,
        metadata: { dossierId, membershipId, assignmentId: outcome.assignment.id },
      });
    }

    return outcome;
  }

  /**
   * Removes responsibility. Hard delete on purpose: under `ASSIGNED_ONLY` a
   * lingering soft-deleted row would keep granting access, so the row goes and
   * the audit trail carries the history instead.
   */
  async unassign(
    context: DossierContext,
    dossierId: string,
    membershipId: string,
  ): Promise<UnassignOutcome> {
    if (!hasPermission(context.actorSubject, "dossier.assign")) {
      return { status: "PERMISSION_DENIED" };
    }

    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

      const existing = await tx.dossierAssignment.findFirst({
        where: { dossierId, membershipId },
        select: { id: true },
      });
      if (!existing) return { status: "NOT_FOUND" } as const;

      await tx.dossierAssignment.delete({ where: { id: existing.id } });
      return { status: "OK", assignmentId: existing.id } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "dossier.unassigned",
        severity: "WARNING",
        requestId: context.requestId,
        metadata: { dossierId, membershipId, assignmentId: outcome.assignmentId },
      });
    }

    return { status: outcome.status };
  }
}
