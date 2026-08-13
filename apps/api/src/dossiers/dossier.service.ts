import {
  type AuthzSubject,
  type DossierCreate,
  type DossierListQuery,
  type DossierUpdate,
  hasPermission,
  updateChangesRestriction,
} from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";

/**
 * الملف — dossier management, tenant-scoped.
 *
 * Every read and write goes through `PrismaService.withTenant`, so RLS confines
 * it to the caller's cabinet. No method takes a cabinetId from the caller's
 * payload: it comes from the authenticated session, and possessing a dossier id
 * is never authorization to read it.
 *
 * Two gates, always in this order (AGENTS.md §2):
 *
 * 1. the functional permission, checked by the guard on the route;
 * 2. access to THIS dossier, resolved here through {@link DossierAccessResolver}
 *    against the caller's access mode, assignments, and explicit rules.
 *
 * A dossier the caller may not reach is reported as missing, never as denied.
 */

export interface DossierContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export interface DossierSummary {
  id: string;
  internalReference: string;
  courtReference: string | null;
  title: string;
  category: string;
  stage: string;
  status: string;
  court: string | null;
  city: string | null;
  chamber: string | null;
  openedAt: Date | null;
  nextActionText: string | null;
  nextActionAt: Date | null;
  isRestricted: boolean;
  notes: string | null;
  archivedAt: Date | null;
}

export interface DossierPage {
  items: DossierSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export type CreateDossierOutcome =
  | { status: "OK"; dossier: DossierSummary }
  /** The cabinet already uses this internal reference. */
  | { status: "CONFLICT" }
  /** Marking a file confidential is a separate permission from creating one. */
  | { status: "RESTRICTION_DENIED" };

export type UpdateDossierOutcome =
  | { status: "OK"; dossier: DossierSummary }
  | { status: "NOT_FOUND" }
  | { status: "CONFLICT" }
  | { status: "RESTRICTION_DENIED" };

export type ArchiveDossierOutcome = { status: "OK" | "NOT_FOUND" };

const DOSSIER_SELECT = {
  id: true,
  internalReference: true,
  courtReference: true,
  title: true,
  category: true,
  stage: true,
  status: true,
  court: true,
  city: true,
  chamber: true,
  openedAt: true,
  nextActionText: true,
  nextActionAt: true,
  isRestricted: true,
  notes: true,
  archivedAt: true,
} satisfies Prisma.DossierSelect;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

@Injectable()
export class DossierService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  /**
   * The SQL shape of `canAccessDossier`, so a list stays correctly paginated and
   * correctly counted. Filtering after the page is fetched would leak: a denied
   * dossier would still consume a row of the page and still be counted, and a
   * count is a disclosure (AGENTS.md §2).
   *
   * The order mirrors the evaluator exactly — explicit DENY first, then the
   * restricted-needs-ALLOW rule, then the access mode — and every list result is
   * additionally passed back through the evaluator itself, so a future drift
   * between the two can only ever hide rows, never expose them.
   */
  private accessWhere(
    subject: AuthzSubject,
    membershipId: string,
    now: Date,
  ): Prisma.DossierWhereInput {
    const effective = {
      AND: [
        { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
        { OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
      ],
    };
    const allowed: Prisma.DossierWhereInput = {
      accessRules: { some: { membershipId, effect: "ALLOW" as const, ...effective } },
    };
    const denied: Prisma.DossierWhereInput = {
      accessRules: { some: { membershipId, effect: "DENY" as const, ...effective } },
    };
    const assigned: Prisma.DossierWhereInput = { assignments: { some: { membershipId } } };

    const byMode: Record<AuthzSubject["accessMode"], Prisma.DossierWhereInput> = {
      // Matches nothing, without a magic sentinel value.
      NONE: { id: { in: [] } },
      SELECTED_ONLY: allowed,
      ASSIGNED_ONLY: { OR: [assigned, allowed] },
      ALL_NON_RESTRICTED: {},
      ALL_EXCEPT_DENIED: {},
    };

    return {
      AND: [
        { NOT: denied },
        { OR: [{ isRestricted: false }, allowed] },
        byMode[subject.accessMode],
      ],
    };
  }

  /**
   * Opens a dossier. The internal reference is the cabinet's own file number and
   * is unique inside the cabinet; a collision is a conflict the caller must
   * resolve, never a silently renumbered file.
   */
  async create(context: DossierContext, input: DossierCreate): Promise<CreateDossierOutcome> {
    if (input.isRestricted && !hasPermission(context.actorSubject, "dossier.restrict")) {
      return { status: "RESTRICTION_DENIED" };
    }

    let dossier: DossierSummary;
    try {
      dossier = await this.prisma.withTenant(context.cabinetId, (tx) =>
        tx.dossier.create({
          data: {
            cabinetId: context.cabinetId,
            internalReference: input.internalReference,
            courtReference: input.courtReference,
            title: input.title,
            category: input.category,
            stage: input.stage,
            status: input.status,
            court: input.court,
            city: input.city,
            chamber: input.chamber,
            openedAt: input.openedAt,
            nextActionText: input.nextActionText,
            nextActionAt: input.nextActionAt,
            isRestricted: input.isRestricted,
            notes: input.notes,
            createdBy: context.actorUserId,
            updatedBy: context.actorUserId,
          },
          select: DOSSIER_SELECT,
        }),
      );
    } catch (error) {
      if (isUniqueViolation(error)) return { status: "CONFLICT" };
      throw error;
    }

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "dossier.created",
      requestId: context.requestId,
      // Ids and closed vocabulary only — never the title, the parties, or the
      // court reference, which are legal content (§6).
      metadata: {
        dossierId: dossier.id,
        category: dossier.category,
        stage: dossier.stage,
        status: dossier.status,
        isRestricted: dossier.isRestricted,
      },
    });

    return { status: "OK", dossier };
  }

  /**
   * Paginated dossier list, bounded by the schema and narrowed to what the
   * caller may actually open. Archived files are excluded unless asked for.
   */
  async list(context: DossierContext, query: DossierListQuery): Promise<DossierPage> {
    const now = new Date();
    const filters: Prisma.DossierWhereInput[] = [
      this.accessWhere(context.actorSubject, context.actorMembershipId, now),
    ];

    if (!query.includeArchived) filters.push({ archivedAt: null });
    if (query.status) filters.push({ status: query.status });
    if (query.category) filters.push({ category: query.category });
    if (query.stage) filters.push({ stage: query.stage });
    if (query.search) {
      const search = query.search.trim();
      filters.push({
        OR: [
          { title: { contains: search, mode: "insensitive" } },
          { internalReference: { contains: search, mode: "insensitive" } },
          { courtReference: { contains: search, mode: "insensitive" } },
        ],
      });
    }

    const where: Prisma.DossierWhereInput = { AND: filters };
    const skip = (query.page - 1) * query.pageSize;

    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const [rows, total] = await Promise.all([
        tx.dossier.findMany({
          where,
          select: DOSSIER_SELECT,
          orderBy: [{ nextActionAt: { sort: "asc", nulls: "last" } }, { id: "asc" }],
          skip,
          take: query.pageSize,
        }),
        tx.dossier.count({ where }),
      ]);

      // Defence in depth: the page is re-checked by the evaluator itself, so the
      // SQL predicate above can only ever be the narrower of the two.
      const visible = await this.dossierAccess.accessibleDossierIds(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        rows.map((row) => row.id),
        now,
      );

      return {
        items: rows.filter((row) => visible.has(row.id)),
        total,
        page: query.page,
        pageSize: query.pageSize,
      };
    });
  }

  /**
   * Reads one dossier. A dossier in another cabinet, a dossier that does not
   * exist, and a dossier this caller may not open are all null here — the
   * controller turns every one of them into the same 404.
   */
  async findById(context: DossierContext, dossierId: string): Promise<DossierSummary | null> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return null;

      return tx.dossier.findFirst({ where: { id: dossierId }, select: DOSSIER_SELECT });
    });
  }

  /**
   * Updates the matter itself. It cannot reach the parties involved, the archive
   * state, or the tenant — the schema does not declare those fields and rejects
   * them. Changing confidentiality needs `dossier.restrict` on top of
   * `dossier.update`, because hiding a file from colleagues is a different act
   * from editing it.
   */
  async update(
    context: DossierContext,
    dossierId: string,
    update: DossierUpdate,
  ): Promise<UpdateDossierOutcome> {
    if (
      updateChangesRestriction(update) &&
      !hasPermission(context.actorSubject, "dossier.restrict")
    ) {
      return { status: "RESTRICTION_DENIED" };
    }

    let outcome: UpdateDossierOutcome & { previousRestricted?: boolean };
    try {
      outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        const canAccess = await this.dossierAccess.canAccess(
          tx,
          context.actorSubject,
          context.actorMembershipId,
          dossierId,
        );
        if (!canAccess) return { status: "NOT_FOUND" } as const;

        const existing = await tx.dossier.findFirst({
          where: { id: dossierId },
          select: { id: true, isRestricted: true },
        });
        if (!existing) return { status: "NOT_FOUND" } as const;

        const dossier = await tx.dossier.update({
          where: { id: existing.id },
          data: { ...update, version: { increment: 1 }, updatedBy: context.actorUserId },
          select: DOSSIER_SELECT,
        });
        return {
          status: "OK",
          dossier,
          previousRestricted: existing.isRestricted,
        } as const;
      });
    } catch (error) {
      if (isUniqueViolation(error)) return { status: "CONFLICT" };
      throw error;
    }

    if (outcome.status === "OK") {
      const restrictionChanged = outcome.previousRestricted !== outcome.dossier.isRestricted;
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: restrictionChanged ? "dossier.restriction_changed" : "dossier.updated",
        severity: restrictionChanged ? "WARNING" : "INFO",
        requestId: context.requestId,
        metadata: {
          dossierId,
          fields: Object.keys(update),
          ...(restrictionChanged ? { isRestricted: outcome.dossier.isRestricted } : {}),
        },
      });
    }

    return outcome.status === "OK" ? { status: "OK", dossier: outcome.dossier } : outcome;
  }

  /**
   * Archives a dossier — the only removal a dossier has. `archivedAt` and
   * `status = ARCHIVED` are written together because a database CHECK constraint
   * refuses to let them disagree, and because a file a firm must retain is never
   * actually deleted.
   *
   * Parties, links, and access rules are untouched: archiving a matter must not
   * rewrite the record of who was involved in it.
   */
  async archive(context: DossierContext, dossierId: string): Promise<ArchiveDossierOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "NOT_FOUND", changed: false } as const;

      const existing = await tx.dossier.findFirst({
        where: { id: dossierId },
        select: { id: true, archivedAt: true },
      });
      if (!existing) return { status: "NOT_FOUND", changed: false } as const;
      // Archiving twice is not an error; it is the state the caller asked for.
      if (existing.archivedAt) return { status: "OK", changed: false } as const;

      await tx.dossier.update({
        where: { id: existing.id },
        data: {
          status: "ARCHIVED",
          archivedAt: new Date(),
          archivedBy: context.actorUserId,
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
      });
      return { status: "OK", changed: true } as const;
    });

    if (outcome.changed) {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "dossier.archived",
        requestId: context.requestId,
        metadata: { dossierId },
      });
    }

    return { status: outcome.status };
  }
}
