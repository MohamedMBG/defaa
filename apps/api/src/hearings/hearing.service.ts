import {
  type AuthzSubject,
  type HearingCreate,
  type HearingListQuery,
  type HearingPurpose,
  type HearingResult,
  type HearingStatus,
  type HearingUpdate,
} from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";

/**
 * الجلسة — court hearings, tenant-scoped.
 *
 * Every read and write goes through `PrismaService.withTenant`, so RLS confines
 * it to the caller's cabinet. No method takes a cabinetId from a payload: it
 * comes from the authenticated session, and possessing a hearing id is never
 * authorization to read it.
 *
 * Two gates, always in this order (AGENTS.md §2):
 *
 * 1. the functional permission, checked by the guard on the route;
 * 2. access to the hearing's DOSSIER, resolved here through
 *    {@link DossierAccessResolver}. A hearing belongs to exactly one file, so a
 *    file the caller may not open has no visible hearings — absent from the
 *    list, absent from `total`, and a non-disclosing 404 by id.
 *
 * The outcome has exactly one writer. `status`, `result`, `resultRecordedAt`,
 * `resultRecordedBy`, `nextHearingId`, `cancelledAt`, `cancelledBy`, and
 * `cancelReason` are written only by {@link HearingService.recordResult}, which
 * needs `hearing.record_result`; {@link HearingService.update} builds its Prisma
 * payload field by field and can reach none of them. A settled hearing is
 * terminal: recording a second outcome is a conflict, never a silent overwrite
 * (AGENTS.md §10).
 */

export interface HearingContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

/**
 * What a hearing exposes over HTTP. An explicit field list rather than a row
 * spread, so a column added later is never disclosed by accident. The actor
 * columns (`createdBy`, `updatedBy`, `resultRecordedBy`, `cancelledBy`) stay
 * internal, matching `DossierSummary`.
 */
export interface HearingSummary {
  id: string;
  dossierId: string;
  scheduledAt: Date;
  purpose: HearingPurpose;
  purposeLabel: string | null;
  status: HearingStatus;
  court: string | null;
  chamber: string | null;
  courtroom: string | null;
  judgePanel: string | null;
  notes: string | null;
  result: string | null;
  resultRecordedAt: Date | null;
  nextHearingId: string | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
}

export interface HearingPage {
  items: HearingSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export type CreateHearingOutcome =
  | { status: "OK"; hearing: HearingSummary }
  /** The dossier does not exist, is in another cabinet, or is not reachable. */
  | { status: "DOSSIER_NOT_FOUND" };

export type UpdateHearingOutcome =
  | { status: "OK"; hearing: HearingSummary }
  | { status: "NOT_FOUND" }
  /** The sitting already has an outcome; its details are history now. */
  | { status: "ALREADY_SETTLED" }
  /** A free-text purpose label was supplied alongside a named purpose. */
  | { status: "PURPOSE_LABEL_NOT_ALLOWED" };

export interface HearingResultRecorded {
  hearing: HearingSummary;
  /** The follow-up sitting, when the outcome scheduled one. */
  followUpHearing: HearingSummary | null;
}

export type RecordHearingResultOutcome =
  | ({ status: "OK" } & HearingResultRecorded)
  | { status: "NOT_FOUND" }
  | { status: "ALREADY_SETTLED" };

export type ListDossierHearingsOutcome =
  | { status: "OK"; page: HearingPage }
  | { status: "DOSSIER_NOT_FOUND" };

const HEARING_SELECT = {
  id: true,
  dossierId: true,
  scheduledAt: true,
  purpose: true,
  purposeLabel: true,
  status: true,
  court: true,
  chamber: true,
  courtroom: true,
  judgePanel: true,
  notes: true,
  result: true,
  resultRecordedAt: true,
  nextHearingId: true,
  cancelledAt: true,
  cancelReason: true,
} satisfies Prisma.HearingSelect;

/** The follow-up sitting the record-result workflow may schedule. */
function followUpPurpose(
  outcome: HearingResult["status"],
  current: HearingPurpose,
): HearingPurpose {
  // حجز القضية للمداولة: pleadings are closed and the next date is the judgment.
  if (outcome === "ADJOURNED_FOR_DELIBERATION") return "JUDGMENT";
  // تأجيل: the same sitting, on another date.
  return current;
}

@Injectable()
export class HearingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  /**
   * Schedules a hearing on one dossier. `status` is always `SCHEDULED`: entering
   * a sitting that already took place is two audited calls — schedule it, then
   * record its result — never one write that could claim an outcome nobody
   * recorded.
   *
   * The dossier comes from the caller and is checked against their per-dossier
   * access before anything is written, so holding `hearing.manage` never lets a
   * member put a date in a file they cannot open.
   */
  async create(
    context: HearingContext,
    dossierId: string,
    input: HearingCreate,
  ): Promise<CreateHearingOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_FOUND" } as const;

      const hearing = await tx.hearing.create({
        data: {
          cabinetId: context.cabinetId,
          dossierId,
          scheduledAt: input.scheduledAt,
          purpose: input.purpose,
          purposeLabel: input.purposeLabel,
          court: input.court,
          chamber: input.chamber,
          courtroom: input.courtroom,
          judgePanel: input.judgePanel,
          notes: input.notes,
          createdBy: context.actorUserId,
          updatedBy: context.actorUserId,
        },
        select: HEARING_SELECT,
      });
      return { status: "OK", hearing } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "hearing.created",
        requestId: context.requestId,
        // Ids and closed vocabulary only — never the bench, the courtroom, or
        // the notes, which are legal content (§6).
        metadata: {
          hearingId: outcome.hearing.id,
          dossierId,
          purpose: outcome.hearing.purpose,
          status: outcome.hearing.status,
        },
      });
    }

    return outcome;
  }

  /**
   * Paginated hearing list, bounded by the schema and narrowed to the files the
   * caller may actually open. `from`/`to` is the calendar window: جلسات اليوم and
   * الجلسات القادمة are this query with different bounds.
   */
  async list(context: HearingContext, query: HearingListQuery): Promise<HearingPage> {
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

      return this.queryPage(tx, query, dossierIds);
    });
  }

  /**
   * The hearings of ONE dossier, for the file's الجلسات tab. Paginated like the
   * global list; an unreachable file is reported as missing rather than as an
   * empty tab, because the caller named it.
   */
  async listForDossier(
    context: HearingContext,
    dossierId: string,
    query: HearingListQuery,
  ): Promise<ListDossierHearingsOutcome> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_FOUND" } as const;

      return { status: "OK", page: await this.queryPage(tx, query, [dossierId]) } as const;
    });
  }

  /**
   * Reads one hearing. A hearing in another cabinet, one that does not exist,
   * and one on a file this caller may not open are all null here — the
   * controller turns every one of them into the same 404.
   */
  async findById(context: HearingContext, hearingId: string): Promise<HearingSummary | null> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const hearing = await tx.hearing.findFirst({
        where: { id: hearingId },
        select: HEARING_SELECT,
      });
      if (!hearing) return null;

      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        hearing.dossierId,
      );
      return canAccess ? hearing : null;
    });
  }

  /**
   * Corrects the DETAILS of a sitting that has not been settled yet — its date,
   * purpose, court, bench, or notes.
   *
   * The Prisma payload is built field by field from the parsed value, never
   * spread from a body, so the outcome columns stay unreachable even if the
   * schema were widened later. A settled hearing refuses the edit: what a court
   * did on a given day is not corrected by a PATCH.
   */
  async update(
    context: HearingContext,
    hearingId: string,
    update: HearingUpdate,
  ): Promise<UpdateHearingOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await tx.hearing.findFirst({
        where: { id: hearingId },
        select: { id: true, dossierId: true, status: true, purpose: true, purposeLabel: true },
      });
      if (!existing) return { status: "NOT_FOUND" } as const;

      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        existing.dossierId,
      );
      if (!canAccess) return { status: "NOT_FOUND" } as const;

      if (existing.status !== "SCHEDULED") return { status: "ALREADY_SETTLED" } as const;

      // The contract checks the purpose/label pair WITHIN one payload; the
      // database CHECK checks the stored row. A partial update sits between the
      // two, so the merged value is checked here and the caller gets a 422 with
      // a field rather than a raw constraint error.
      const purpose = update.purpose ?? existing.purpose;
      let purposeLabel = update.purposeLabel ?? existing.purposeLabel;
      if (purpose !== "OTHER") {
        if (update.purposeLabel !== undefined) {
          return { status: "PURPOSE_LABEL_NOT_ALLOWED" } as const;
        }
        // Moving to a named purpose drops a label that no longer has a meaning;
        // the alternative is a row the caller can never make valid again,
        // because the update schema has no way to clear it.
        purposeLabel = null;
      }

      const data: Prisma.HearingUncheckedUpdateInput = {
        version: { increment: 1 },
        updatedBy: context.actorUserId,
        purpose,
        purposeLabel,
      };
      if (update.scheduledAt !== undefined) data.scheduledAt = update.scheduledAt;
      if (update.court !== undefined) data.court = update.court;
      if (update.chamber !== undefined) data.chamber = update.chamber;
      if (update.courtroom !== undefined) data.courtroom = update.courtroom;
      if (update.judgePanel !== undefined) data.judgePanel = update.judgePanel;
      if (update.notes !== undefined) data.notes = update.notes;

      const hearing = await tx.hearing.update({
        where: { id: existing.id },
        data,
        select: HEARING_SELECT,
      });
      return { status: "OK", hearing } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "hearing.updated",
        requestId: context.requestId,
        // Field NAMES, never their values.
        metadata: {
          hearingId,
          dossierId: outcome.hearing.dossierId,
          fields: Object.keys(update),
        },
      });
    }

    return outcome;
  }

  /**
   * The post-hearing workflow, collected once and applied atomically
   * (AGENTS.md §4).
   *
   * Inside ONE transaction — the one `withTenant` already opens, so nothing is
   * nested — this settles the hearing, schedules the follow-up sitting when the
   * outcome produced a new date, links the two through `nextHearingId`, and
   * updates the file's explicit next legal action. All of it lands or none of it
   * does: a half-updated file is worse than an unrecorded hearing.
   *
   * A hearing that already carries an outcome is refused. Recording a second
   * result would silently rewrite what a court did, which is the procedural
   * equivalent of editing history (AGENTS.md §10).
   */
  async recordResult(
    context: HearingContext,
    hearingId: string,
    input: HearingResult,
  ): Promise<RecordHearingResultOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await tx.hearing.findFirst({
        where: { id: hearingId },
        select: {
          id: true,
          dossierId: true,
          status: true,
          resultRecordedAt: true,
          purpose: true,
          purposeLabel: true,
          court: true,
          chamber: true,
        },
      });
      if (!existing) return { status: "NOT_FOUND" } as const;

      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        existing.dossierId,
      );
      if (!canAccess) return { status: "NOT_FOUND" } as const;

      if (existing.status !== "SCHEDULED" || existing.resultRecordedAt !== null) {
        return { status: "ALREADY_SETTLED" } as const;
      }

      const recordedAt = new Date();

      // The follow-up is written FIRST: `hearings.next_hearing_id` is a real
      // foreign key, so the sitting has to exist before the postponement can
      // point at it.
      let followUpHearing: HearingSummary | null = null;
      if (input.nextHearingAt !== undefined) {
        const purpose = followUpPurpose(input.status, existing.purpose);
        followUpHearing = await tx.hearing.create({
          data: {
            cabinetId: context.cabinetId,
            dossierId: existing.dossierId,
            scheduledAt: input.nextHearingAt,
            purpose,
            // The label travels with the purpose it belongs to, and only then:
            // a named purpose may not carry one (CHECK constraint).
            purposeLabel: purpose === "OTHER" ? existing.purposeLabel : null,
            // The forum carries over — the matter is still before this court —
            // while the room and the bench are announced per sitting and are
            // not yet known. The narrative of the sitting just held is never
            // copied onto the one still to come.
            court: existing.court,
            chamber: existing.chamber,
            createdBy: context.actorUserId,
            updatedBy: context.actorUserId,
          },
          select: HEARING_SELECT,
        });
      }

      const cancelled = input.status === "CANCELLED";
      const hearing = await tx.hearing.update({
        where: { id: existing.id },
        data: {
          status: input.status,
          result: input.result,
          resultRecordedAt: recordedAt,
          resultRecordedBy: context.actorUserId,
          nextHearingId: followUpHearing?.id ?? null,
          // Written together with the status because a CHECK constraint refuses
          // to let them disagree.
          cancelledAt: cancelled ? recordedAt : null,
          cancelledBy: cancelled ? context.actorUserId : null,
          cancelReason: cancelled ? (input.cancelReason ?? null) : null,
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: HEARING_SELECT,
      });

      const nextActionUpdated = input.nextActionText !== undefined;
      if (nextActionUpdated) {
        await tx.dossier.update({
          where: { id: existing.dossierId },
          data: {
            nextActionText: input.nextActionText,
            nextActionAt: input.nextActionAt ?? null,
            version: { increment: 1 },
            updatedBy: context.actorUserId,
          },
        });
      }

      return { status: "OK", hearing, followUpHearing, nextActionUpdated } as const;
    });

    if (outcome.status === "OK") {
      const cancelled = outcome.hearing.status === "CANCELLED";
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: cancelled ? "hearing.cancelled" : "hearing.result_recorded",
        // A sitting removed from the calendar is the hearing's only removal.
        severity: cancelled ? "WARNING" : "INFO",
        requestId: context.requestId,
        // Ids and closed vocabulary only: the result narrative and the
        // cancellation reason stay on the hearing row.
        metadata: {
          hearingId,
          dossierId: outcome.hearing.dossierId,
          status: outcome.hearing.status,
          followUpHearingId: outcome.followUpHearing?.id ?? null,
          nextActionUpdated: outcome.nextActionUpdated,
        },
      });

      if (outcome.followUpHearing) {
        await this.audit.record({
          cabinetId: context.cabinetId,
          actorUserId: context.actorUserId,
          action: "hearing.created",
          requestId: context.requestId,
          metadata: {
            hearingId: outcome.followUpHearing.id,
            dossierId: outcome.followUpHearing.dossierId,
            purpose: outcome.followUpHearing.purpose,
            status: outcome.followUpHearing.status,
            previousHearingId: hearingId,
          },
        });
      }

      return {
        status: "OK",
        hearing: outcome.hearing,
        followUpHearing: outcome.followUpHearing,
      };
    }

    return outcome;
  }

  /**
   * One page of hearings restricted to `dossierIds`, which the caller has
   * already resolved as accessible. Both the page and the count read the same
   * predicate, so `total` never counts a file the caller cannot open.
   */
  private async queryPage(
    tx: Prisma.TransactionClient,
    query: HearingListQuery,
    dossierIds: readonly string[],
  ): Promise<HearingPage> {
    if (dossierIds.length === 0) {
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize };
    }

    const filters: Prisma.HearingWhereInput[] = [{ dossierId: { in: [...dossierIds] } }];
    if (query.status) filters.push({ status: query.status });
    // Inclusive lower bound, exclusive upper bound — the contract's definition,
    // so two adjacent windows never report the same sitting twice.
    if (query.from) filters.push({ scheduledAt: { gte: query.from } });
    if (query.to) filters.push({ scheduledAt: { lt: query.to } });

    const where: Prisma.HearingWhereInput = { AND: filters };
    const skip = (query.page - 1) * query.pageSize;

    const [items, total] = await Promise.all([
      tx.hearing.findMany({
        where,
        select: HEARING_SELECT,
        orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
        skip,
        take: query.pageSize,
      }),
      tx.hearing.count({ where }),
    ]);

    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  /** `[dossierId]` when the caller may open it, `[]` otherwise. */
  private async oneVisibleDossier(
    tx: Prisma.TransactionClient,
    context: HearingContext,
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
