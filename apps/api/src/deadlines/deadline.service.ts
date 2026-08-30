import {
  type AuthzSubject,
  type DeadlineCancel,
  type DeadlineComplete,
  type DeadlineCreate,
  type DeadlineKind,
  type DeadlineListQuery,
  type DeadlineReschedule,
  type DeadlineStatus,
  type DeadlineUpdate,
} from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";

/**
 * الأجل — legal deadlines, tenant-scoped.
 *
 * A deadline is a safety-critical domain record, not a notification
 * (AGENTS.md §2). Everything this service refuses to do is the point of it:
 *
 * - it stays `PENDING` until a human completes it, cancels it WITH A REASON, or
 *   formally reschedules it. Each is its own method and its own audited write;
 * - `dueAt` is unreachable through {@link DeadlineService.update}. Moving a legal
 *   deadline is {@link DeadlineService.reschedule}, which demands a reason and
 *   records the PREVIOUS value in the audit history, because that value has no
 *   column to survive in;
 * - `verifiedAt`/`verifiedBy` are written only by {@link DeadlineService.verify}
 *   under `deadline.verify`, so nobody verifies a critical date by editing the
 *   record they are supposed to be checking;
 * - a settled deadline is terminal. Completing, cancelling, rescheduling, or
 *   verifying one is a conflict, never a silent overwrite (AGENTS.md §10);
 * - overdue is derived, never stored: `onlyOverdue` is computed from `dueAt` and
 *   `status` against the request instant, so a reminder job that fails to run
 *   cannot make a missed period look met.
 *
 * Every read and write runs inside `PrismaService.withTenant`, and every one of
 * them additionally resolves access to the deadline's DOSSIER through
 * {@link DossierAccessResolver}. A file the caller may not open has no visible
 * deadlines — absent from the list, absent from `total`, and a non-disclosing
 * 404 by id.
 */

export interface DeadlineContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

/**
 * What a deadline exposes over HTTP. An explicit field list rather than a row
 * spread, so a column added later is never disclosed by accident. The actor
 * columns (`createdBy`, `updatedBy`, `completedBy`, `cancelledBy`, `verifiedBy`)
 * stay internal, matching `DossierSummary`.
 *
 * `isOverdue`/`deadlineUrgency` in `@dossier-calm/contracts` derive urgency from
 * `status` and `dueAt`; both are here, so the caller computes it against its own
 * instant and timezone rather than trusting a stored flag.
 */
export interface DeadlineSummary {
  id: string;
  dossierId: string;
  title: string;
  kind: DeadlineKind;
  dueAt: Date;
  isCritical: boolean;
  status: DeadlineStatus;
  completedAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  verifiedAt: Date | null;
  responsibleMembershipId: string | null;
  emails: string[];
  notes: string | null;
}

export interface DeadlinePage {
  items: DeadlineSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export type CreateDeadlineOutcome =
  | { status: "OK"; deadline: DeadlineSummary }
  /** The dossier does not exist, is in another cabinet, or is not reachable. */
  | { status: "DOSSIER_NOT_FOUND" }
  /** No such ACTIVE membership in this cabinet. */
  | { status: "RESPONSIBLE_NOT_FOUND" };

export type UpdateDeadlineOutcome =
  | { status: "OK"; deadline: DeadlineSummary }
  | { status: "NOT_FOUND" }
  | { status: "ALREADY_SETTLED" }
  | { status: "RESPONSIBLE_NOT_FOUND" };

export type SettleDeadlineOutcome =
  | { status: "OK"; deadline: DeadlineSummary }
  | { status: "NOT_FOUND" }
  | { status: "ALREADY_SETTLED" };

export type VerifyDeadlineOutcome =
  | { status: "OK"; deadline: DeadlineSummary }
  | { status: "NOT_FOUND" }
  | { status: "ALREADY_SETTLED" }
  /** A second verification would overwrite who actually checked the date. */
  | { status: "ALREADY_VERIFIED" };

export type ListDossierDeadlinesOutcome =
  | { status: "OK"; page: DeadlinePage }
  | { status: "DOSSIER_NOT_FOUND" };

const DEADLINE_SELECT = {
  id: true,
  dossierId: true,
  title: true,
  kind: true,
  dueAt: true,
  isCritical: true,
  status: true,
  completedAt: true,
  cancelledAt: true,
  cancelReason: true,
  verifiedAt: true,
  responsibleMembershipId: true,
  emails: true,
  notes: true,
} satisfies Prisma.DeadlineSelect;

/** The columns every settle/verify path needs before it decides. */
const DEADLINE_STATE_SELECT = {
  id: true,
  dossierId: true,
  status: true,
  dueAt: true,
  verifiedAt: true,
} satisfies Prisma.DeadlineSelect;

@Injectable()
export class DeadlineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  /**
   * Records a deadline on one dossier. It is always `PENDING`: a deadline that
   * is already met, already cancelled, or already verified is not a state the
   * API can produce, because each of those facts has exactly one writer.
   */
  async create(
    context: DeadlineContext,
    dossierId: string,
    input: DeadlineCreate,
  ): Promise<CreateDeadlineOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_FOUND" } as const;

      if (input.responsibleMembershipId !== undefined) {
        const known = await this.isActiveMembership(tx, input.responsibleMembershipId);
        if (!known) return { status: "RESPONSIBLE_NOT_FOUND" } as const;
      }

      const deadline = await tx.deadline.create({
        data: {
          cabinetId: context.cabinetId,
          dossierId,
          title: input.title,
          kind: input.kind,
          dueAt: input.dueAt,
          isCritical: input.isCritical,
          responsibleMembershipId: input.responsibleMembershipId,
          emails: input.emails,
          notes: input.notes,
          createdBy: context.actorUserId,
          updatedBy: context.actorUserId,
        },
        select: DEADLINE_SELECT,
      });
      return { status: "OK", deadline } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "deadline.created",
        // A critical period is the one whose loss ends a client's case.
        severity: outcome.deadline.isCritical ? "WARNING" : "INFO",
        requestId: context.requestId,
        // Ids and closed vocabulary only — never the title or the notes, which
        // are legal content (§6). The date is recorded because a deadline's
        // whole history is its dates (§2).
        metadata: {
          deadlineId: outcome.deadline.id,
          dossierId,
          kind: outcome.deadline.kind,
          isCritical: outcome.deadline.isCritical,
          dueAt: outcome.deadline.dueAt.toISOString(),
          responsibleMembershipId: outcome.deadline.responsibleMembershipId,
          reminderEmailCount: outcome.deadline.emails.length,
        },
      });
    }

    return outcome;
  }

  /**
   * Paginated deadline list, bounded by the schema and narrowed to the files the
   * caller may actually open. `onlyOverdue` is the dashboard's question —
   * الآجال المتأخرة — and is derived here from `dueAt` and `status` against the
   * request instant.
   */
  async list(context: DeadlineContext, query: DeadlineListQuery): Promise<DeadlinePage> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const now = new Date();
      const dossierIds = query.dossierId
        ? await this.oneVisibleDossier(tx, context, query.dossierId, now)
        : await this.dossierAccess.accessibleDossierIdsForCabinet(
            tx,
            context.actorSubject,
            context.actorMembershipId,
            now,
          );

      return this.queryPage(tx, query, dossierIds, now);
    });
  }

  /**
   * The deadlines of ONE dossier, for the file workspace. Paginated like the
   * global list; an unreachable file is reported as missing rather than as an
   * empty tab, because the caller named it.
   */
  async listForDossier(
    context: DeadlineContext,
    dossierId: string,
    query: DeadlineListQuery,
  ): Promise<ListDossierDeadlinesOutcome> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const now = new Date();
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
        now,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_FOUND" } as const;

      return { status: "OK", page: await this.queryPage(tx, query, [dossierId], now) } as const;
    });
  }

  /**
   * Reads one deadline. A deadline in another cabinet, one that does not exist,
   * and one on a file this caller may not open are all null here — the
   * controller turns every one of them into the same 404.
   */
  async findById(context: DeadlineContext, deadlineId: string): Promise<DeadlineSummary | null> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const deadline = await tx.deadline.findFirst({
        where: { id: deadlineId },
        select: DEADLINE_SELECT,
      });
      if (!deadline) return null;

      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        deadline.dossierId,
      );
      return canAccess ? deadline : null;
    });
  }

  /**
   * Corrects the DESCRIPTION of a pending deadline — title, kind, criticality,
   * responsible member, notes.
   *
   * The Prisma payload is built field by field, so `dueAt`, `status`, the
   * completion/cancellation columns, and the verification pair stay unreachable
   * even if the schema were widened later. A settled deadline refuses the edit.
   */
  async update(
    context: DeadlineContext,
    deadlineId: string,
    update: DeadlineUpdate,
  ): Promise<UpdateDeadlineOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.load(tx, context, deadlineId);
      if (existing.status !== "OK") return existing;
      if (existing.deadline.status !== "PENDING") return { status: "ALREADY_SETTLED" } as const;

      if (typeof update.responsibleMembershipId === "string") {
        const known = await this.isActiveMembership(tx, update.responsibleMembershipId);
        if (!known) return { status: "RESPONSIBLE_NOT_FOUND" } as const;
      }

      const data: Prisma.DeadlineUncheckedUpdateInput = {
        version: { increment: 1 },
        updatedBy: context.actorUserId,
      };
      if (update.title !== undefined) data.title = update.title;
      if (update.kind !== undefined) data.kind = update.kind;
      if (update.isCritical !== undefined) data.isCritical = update.isCritical;
      if (update.notes !== undefined) data.notes = update.notes;
      if (update.emails !== undefined) data.emails = update.emails;
      if (update.responsibleMembershipId !== undefined) {
        // Explicit null hands the deadline back to the file's team; absent means
        // "leave the current owner alone", which is a different request.
        data.responsibleMembershipId = update.responsibleMembershipId;
      }

      const deadline = await tx.deadline.update({
        where: { id: existing.deadline.id },
        data,
        select: DEADLINE_SELECT,
      });
      return { status: "OK", deadline } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "deadline.updated",
        requestId: context.requestId,
        // Field NAMES, never their values.
        metadata: {
          deadlineId,
          dossierId: outcome.deadline.dossierId,
          fields: Object.keys(update),
          isCritical: outcome.deadline.isCritical,
          reminderEmailCount: outcome.deadline.emails.length,
        },
      });
    }

    return outcome;
  }

  /**
   * Marks the work done. Completion needs no justification — the deadline was
   * met — but the optional note says HOW: a filing receipt number, the counter
   * that accepted it. There is no column for it, so it is preserved in the audit
   * event, which is the only place it can survive.
   *
   * Reading or dismissing a reminder never reaches this method: `DeadlineStatus`
   * offers the notification layer nothing to write (AGENTS.md §2).
   */
  async complete(
    context: DeadlineContext,
    deadlineId: string,
    input: DeadlineComplete,
  ): Promise<SettleDeadlineOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.load(tx, context, deadlineId);
      if (existing.status !== "OK") return existing;
      if (existing.deadline.status !== "PENDING") return { status: "ALREADY_SETTLED" } as const;

      const deadline = await tx.deadline.update({
        where: { id: existing.deadline.id },
        data: {
          status: "COMPLETED",
          // Written together with the status because a CHECK constraint refuses
          // to let them disagree.
          completedAt: new Date(),
          completedBy: context.actorUserId,
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: DEADLINE_SELECT,
      });
      return { status: "OK", deadline } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "deadline.completed",
        requestId: context.requestId,
        metadata: {
          deadlineId,
          dossierId: outcome.deadline.dossierId,
          kind: outcome.deadline.kind,
          isCritical: outcome.deadline.isCritical,
          dueAt: outcome.deadline.dueAt.toISOString(),
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
      });
    }

    return outcome;
  }

  /**
   * Ends a deadline that no longer applies. This is a deadline's ONLY removal —
   * there is no hard delete and no `deletedAt`, so the row, its reason, and its
   * history survive.
   *
   * The reason is required by the schema, stored on the row, and repeated in the
   * audit event, because a legal deadline that vanished with no explanation is
   * exactly the silent removal AGENTS.md §10 forbids.
   */
  async cancel(
    context: DeadlineContext,
    deadlineId: string,
    input: DeadlineCancel,
  ): Promise<SettleDeadlineOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.load(tx, context, deadlineId);
      if (existing.status !== "OK") return existing;
      if (existing.deadline.status !== "PENDING") return { status: "ALREADY_SETTLED" } as const;

      const deadline = await tx.deadline.update({
        where: { id: existing.deadline.id },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelledBy: context.actorUserId,
          cancelReason: input.reason,
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: DEADLINE_SELECT,
      });
      return { status: "OK", deadline } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "deadline.cancelled",
        // Ending a safety-critical record is a change a reviewer must find.
        severity: "WARNING",
        requestId: context.requestId,
        metadata: {
          deadlineId,
          dossierId: outcome.deadline.dossierId,
          kind: outcome.deadline.kind,
          isCritical: outcome.deadline.isCritical,
          dueAt: outcome.deadline.dueAt.toISOString(),
          reason: input.reason,
        },
      });
    }

    return outcome;
  }

  /**
   * Moves a deadline to a new date, preserving the old one.
   *
   * `deadlines` has no column for a previous date and deliberately no history
   * table, so the audit event IS the preservation AGENTS.md §2 requires: it
   * carries the value the date had, the value it now has, and the reason the
   * caller gave. Rescheduling never settles a deadline — it stays `PENDING`.
   */
  async reschedule(
    context: DeadlineContext,
    deadlineId: string,
    input: DeadlineReschedule,
  ): Promise<SettleDeadlineOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.load(tx, context, deadlineId);
      if (existing.status !== "OK") return existing;
      if (existing.deadline.status !== "PENDING") return { status: "ALREADY_SETTLED" } as const;

      const previousDueAt = existing.deadline.dueAt;
      const deadline = await tx.deadline.update({
        where: { id: existing.deadline.id },
        data: {
          dueAt: input.dueAt,
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: DEADLINE_SELECT,
      });
      return { status: "OK", deadline, previousDueAt } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "deadline.rescheduled",
        // Moving a legal period is the change a firm is most likely to be asked
        // to justify later.
        severity: "WARNING",
        requestId: context.requestId,
        metadata: {
          deadlineId,
          dossierId: outcome.deadline.dossierId,
          kind: outcome.deadline.kind,
          isCritical: outcome.deadline.isCritical,
          previousDueAt: outcome.previousDueAt.toISOString(),
          dueAt: outcome.deadline.dueAt.toISOString(),
          reason: input.reason,
        },
      });
      return { status: "OK", deadline: outcome.deadline };
    }

    return outcome;
  }

  /**
   * Independent verification: a second member checked the date against its
   * source document (AGENTS.md §2).
   *
   * Its own permission (`deadline.verify`) and its own method, writing
   * `verifiedAt`/`verifiedBy` and nothing else — the pair a CHECK constraint
   * refuses to let disagree. Re-verifying is refused rather than allowed to
   * overwrite who actually looked, and a settled deadline has nothing left to
   * verify.
   */
  async verify(context: DeadlineContext, deadlineId: string): Promise<VerifyDeadlineOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.load(tx, context, deadlineId);
      if (existing.status !== "OK") return existing;
      if (existing.deadline.status !== "PENDING") return { status: "ALREADY_SETTLED" } as const;
      if (existing.deadline.verifiedAt !== null) return { status: "ALREADY_VERIFIED" } as const;

      const deadline = await tx.deadline.update({
        where: { id: existing.deadline.id },
        data: {
          verifiedAt: new Date(),
          verifiedBy: context.actorUserId,
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: DEADLINE_SELECT,
      });
      return { status: "OK", deadline } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "deadline.verified",
        requestId: context.requestId,
        metadata: {
          deadlineId,
          dossierId: outcome.deadline.dossierId,
          kind: outcome.deadline.kind,
          isCritical: outcome.deadline.isCritical,
          dueAt: outcome.deadline.dueAt.toISOString(),
        },
      });
    }

    return outcome;
  }

  /**
   * One page of deadlines restricted to `dossierIds`, which the caller has
   * already resolved as accessible. Both the page and the count read the same
   * predicate, so `total` never counts a file the caller cannot open.
   */
  private async queryPage(
    tx: Prisma.TransactionClient,
    query: DeadlineListQuery,
    dossierIds: readonly string[],
    now: Date,
  ): Promise<DeadlinePage> {
    if (dossierIds.length === 0) {
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize };
    }

    const filters: Prisma.DeadlineWhereInput[] = [{ dossierId: { in: [...dossierIds] } }];
    if (query.status) filters.push({ status: query.status });
    if (query.kind) filters.push({ kind: query.kind });
    if (query.responsibleMembershipId) {
      filters.push({ responsibleMembershipId: query.responsibleMembershipId });
    }
    // Inclusive lower bound, exclusive upper bound — the contract's definition.
    if (query.from) filters.push({ dueAt: { gte: query.from } });
    if (query.to) filters.push({ dueAt: { lt: query.to } });
    if (query.onlyOverdue) {
      // The SQL form of `isOverdue`: pending and strictly past. A settled
      // deadline is never overdue however far behind its date sits, and at
      // exactly `dueAt` the period has not yet lapsed.
      filters.push({ status: "PENDING", dueAt: { lt: now } });
    }

    const where: Prisma.DeadlineWhereInput = { AND: filters };
    const skip = (query.page - 1) * query.pageSize;

    const [items, total] = await Promise.all([
      tx.deadline.findMany({
        where,
        select: DEADLINE_SELECT,
        orderBy: [{ dueAt: "asc" }, { id: "asc" }],
        skip,
        take: query.pageSize,
      }),
      tx.deadline.count({ where }),
    ]);

    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  /**
   * The deadline plus the per-dossier gate, for every write path. A deadline in
   * another cabinet, one that does not exist, and one on a file the caller may
   * not open are the same NOT_FOUND.
   */
  private async load(
    tx: Prisma.TransactionClient,
    context: DeadlineContext,
    deadlineId: string,
  ): Promise<
    | {
        status: "OK";
        deadline: Prisma.DeadlineGetPayload<{ select: typeof DEADLINE_STATE_SELECT }>;
      }
    | { status: "NOT_FOUND" }
  > {
    const deadline = await tx.deadline.findFirst({
      where: { id: deadlineId },
      select: DEADLINE_STATE_SELECT,
    });
    if (!deadline) return { status: "NOT_FOUND" };

    const canAccess = await this.dossierAccess.canAccess(
      tx,
      context.actorSubject,
      context.actorMembershipId,
      deadline.dossierId,
    );
    if (!canAccess) return { status: "NOT_FOUND" };

    return { status: "OK", deadline };
  }

  /**
   * Is this an ACTIVE membership of the caller's cabinet? Tenant-scoped, so a
   * membership from another cabinet finds no row and cannot be made answerable
   * for this firm's deadline. Checked here rather than left to the composite
   * foreign key, so the caller gets a field-level 422 instead of a raw
   * constraint error.
   */
  private async isActiveMembership(
    tx: Prisma.TransactionClient,
    membershipId: string,
  ): Promise<boolean> {
    const membership = await tx.membership.findFirst({
      where: { id: membershipId, status: "ACTIVE", deletedAt: null },
      select: { id: true },
    });
    return membership !== null;
  }

  /** `[dossierId]` when the caller may open it, `[]` otherwise. */
  private async oneVisibleDossier(
    tx: Prisma.TransactionClient,
    context: DeadlineContext,
    dossierId: string,
    now: Date,
  ): Promise<string[]> {
    const canAccess = await this.dossierAccess.canAccess(
      tx,
      context.actorSubject,
      context.actorMembershipId,
      dossierId,
      now,
    );
    return canAccess ? [dossierId] : [];
  }
}
