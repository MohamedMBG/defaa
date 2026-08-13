import type { CasePartyCreate, CasePartyUpdate } from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma.service.js";
import { DossierAccessResolver } from "./dossier-access.resolver.js";
import type { CasePartySummary, PartyContext } from "./party.service.js";

/**
 * CaseParty — the link between a dossier and a party (الأطراف), carrying the
 * legal role that only makes sense in that one matter.
 *
 * Every operation gates on TWO independent checks:
 *
 * 1. the dossier: the caller must be able to access this specific dossier, which
 *    the guard's functional permission does not establish on its own;
 * 2. the party: it must belong to the caller's cabinet, which RLS enforces.
 *
 * A denial is always reported as NOT_FOUND. Telling a caller "denied" for a
 * dossier they cannot see confirms it exists.
 */

export type LinkOutcome =
  | { status: "OK"; caseParty: CasePartySummary }
  | { status: "DOSSIER_NOT_ACCESSIBLE" }
  | { status: "PARTY_NOT_FOUND" };

export type UnlinkOutcome = { status: "OK" | "NOT_FOUND" | "DOSSIER_NOT_ACCESSIBLE" };

export type UpdateLinkOutcome =
  | { status: "OK"; caseParty: CasePartySummary }
  | { status: "NOT_FOUND" }
  | { status: "DOSSIER_NOT_ACCESSIBLE" };

const CASE_PARTY_SELECT = {
  id: true,
  dossierId: true,
  partyId: true,
  role: true,
  roleLabel: true,
  isFirmClient: true,
  notes: true,
} satisfies Prisma.CasePartySelect;

@Injectable()
export class CasePartyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  /**
   * Attaches an existing party to a dossier with a case-specific role.
   *
   * Re-adding a party removed earlier revives the soft-deleted link instead of
   * inserting a second row, so a dossier's involvement history stays one
   * readable record per (party, role) rather than a stack of tombstones.
   */
  async linkToDossier(
    context: PartyContext,
    dossierId: string,
    input: CasePartyCreate,
  ): Promise<LinkOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

      // Tenant-scoped: a party id from another cabinet cannot be seen here, so a
      // caller cannot pull a foreign party into their own dossier by guessing.
      const party = await tx.party.findFirst({
        where: { id: input.partyId, deletedAt: null },
        select: { id: true },
      });
      if (!party) return { status: "PARTY_NOT_FOUND" } as const;

      const existing = await tx.caseParty.findFirst({
        where: { dossierId, partyId: party.id, role: input.role },
        select: { id: true, deletedAt: true },
      });

      if (existing) {
        const caseParty = await tx.caseParty.update({
          where: { id: existing.id },
          data: {
            roleLabel: input.roleLabel ?? null,
            isFirmClient: input.isFirmClient,
            notes: input.notes ?? null,
            deletedAt: null,
            deletedBy: null,
            version: { increment: 1 },
            updatedBy: context.actorUserId,
          },
          select: CASE_PARTY_SELECT,
        });
        return { status: "OK", caseParty, revived: existing.deletedAt !== null } as const;
      }

      const caseParty = await tx.caseParty.create({
        data: {
          cabinetId: context.cabinetId,
          dossierId,
          partyId: party.id,
          role: input.role,
          roleLabel: input.roleLabel,
          isFirmClient: input.isFirmClient,
          notes: input.notes,
          createdBy: context.actorUserId,
          updatedBy: context.actorUserId,
        },
        select: CASE_PARTY_SELECT,
      });
      return { status: "OK", caseParty, revived: false } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "party.linked_to_dossier",
        requestId: context.requestId,
        metadata: {
          dossierId,
          partyId: outcome.caseParty.partyId,
          casePartyId: outcome.caseParty.id,
          role: outcome.caseParty.role,
          isFirmClient: outcome.caseParty.isFirmClient,
          revived: outcome.revived,
        },
      });
    }

    return outcome;
  }

  /**
   * Changes a party's involvement in one dossier — role, firm-client flag, or
   * notes. It touches no global party identity. A role change is audited with
   * both the old and the new value: who was مدعى عليه and became مستأنف is legal
   * history.
   */
  async updateLink(
    context: PartyContext,
    dossierId: string,
    casePartyId: string,
    update: CasePartyUpdate,
  ): Promise<UpdateLinkOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

      // Scoped by dossierId too: a link id alone must not reach another dossier.
      const existing = await tx.caseParty.findFirst({
        where: { id: casePartyId, dossierId, deletedAt: null },
        select: { id: true, role: true },
      });
      if (!existing) return { status: "NOT_FOUND" } as const;

      const caseParty = await tx.caseParty.update({
        where: { id: existing.id },
        data: { ...update, version: { increment: 1 }, updatedBy: context.actorUserId },
        select: CASE_PARTY_SELECT,
      });
      return { status: "OK", caseParty, previousRole: existing.role } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action:
          outcome.previousRole === outcome.caseParty.role
            ? "party.case_link_updated"
            : "party.case_role_changed",
        requestId: context.requestId,
        metadata: {
          dossierId,
          casePartyId,
          partyId: outcome.caseParty.partyId,
          previousRole: outcome.previousRole,
          role: outcome.caseParty.role,
          fields: Object.keys(update),
        },
      });
    }

    return outcome;
  }

  /**
   * Removes a party FROM a dossier. Soft delete: the link is deactivated, the
   * global party record is untouched, and the fact that this party was once
   * involved remains recoverable. Never cascades.
   */
  async unlinkFromDossier(
    context: PartyContext,
    dossierId: string,
    casePartyId: string,
  ): Promise<UnlinkOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

      const existing = await tx.caseParty.findFirst({
        where: { id: casePartyId, dossierId, deletedAt: null },
        select: { id: true, partyId: true },
      });
      if (!existing) return { status: "NOT_FOUND" } as const;

      await tx.caseParty.update({
        where: { id: existing.id },
        data: {
          deletedAt: new Date(),
          deletedBy: context.actorUserId,
          version: { increment: 1 },
        },
      });
      return { status: "OK", partyId: existing.partyId } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "party.removed_from_dossier",
        requestId: context.requestId,
        metadata: { dossierId, casePartyId, partyId: outcome.partyId },
      });
    }

    return { status: outcome.status };
  }

  /**
   * Lists a dossier's parties with their identity, in one query — the dossier
   * workspace needs the name next to the role, and fetching parties per link
   * would be an N+1.
   */
  async listForDossier(
    context: PartyContext,
    dossierId: string,
  ): Promise<
    | { status: "OK"; caseParties: (CasePartySummary & { displayName: string; type: string })[] }
    | { status: "DOSSIER_NOT_ACCESSIBLE" }
  > {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

      const rows = await tx.caseParty.findMany({
        where: { dossierId, deletedAt: null },
        select: {
          ...CASE_PARTY_SELECT,
          party: { select: { displayName: true, type: true } },
        },
        orderBy: [{ isFirmClient: "desc" }, { createdAt: "asc" }],
      });

      return {
        status: "OK",
        caseParties: rows.map(({ party, ...link }) => ({
          ...link,
          displayName: party.displayName,
          type: party.type,
        })),
      } as const;
    });
  }
}
