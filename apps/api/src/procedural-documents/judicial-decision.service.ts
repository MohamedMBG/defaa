import {
  hasPermission,
  type AuthzSubject,
  type JudicialDecisionCreate,
  type JudicialDecisionListQuery,
  type JudicialDecisionUpdate,
  type JudicialDecisionView,
  type OperativeTextConfirm,
} from "@defaa/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";

/**
 * المقرر القضائي — recording the judgments, rulings, and orders a dossier holds.
 *
 * The service is deliberately dull: it stores what a lawyer typed and reads it
 * back. It derives exactly one thing, `totalAmountMad`, by adding the amount
 * parts that are actually recorded, and one thing it reads from elsewhere,
 * `serviceHistory`, from the service procedures that recorded a result. Nothing
 * else is inferred — least of all whether the decision is final, whether it has
 * been served, or what its operative part says.
 */

export interface DecisionContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export type DecisionOutcome =
  | { status: "OK"; decision: JudicialDecisionView }
  | { status: "NOT_FOUND" }
  | { status: "INVALID_REFERENCE" };

const DECISION_SELECT = {
  id: true,
  dossierId: true,
  type: true,
  number: true,
  decisionDate: true,
  issuingCourt: true,
  courtCaseNumber: true,
  rawOperativeText: true,
  confirmedOperativeText: true,
  operativeTextSource: true,
  operativeTextConfidence: true,
  operativeTextPage: true,
  operativeConfirmedAt: true,
  appealStatus: true,
  hasExecutoryCopy: true,
  executoryCopyIssuedAt: true,
  isProvisionallyEnforceable: true,
  principalAmountMad: true,
  compensationAmountMad: true,
  costsAmountMad: true,
  sourceDocumentId: true,
  notes: true,
  notificationFiles: {
    where: { status: { not: "CANCELLED" as const } },
    orderBy: [{ attemptNumber: "desc" as const }],
    select: {
      id: true,
      partyToNotifyId: true,
      status: true,
      attemptNumber: true,
      serviceDate: true,
      resultCode: true,
      returnedDocumentId: true,
      partyToNotify: { select: { displayName: true } },
    },
  },
} satisfies Prisma.JudicialDecisionSelect;

type DecisionRow = Prisma.JudicialDecisionGetPayload<{ select: typeof DECISION_SELECT }>;

@Injectable()
export class JudicialDecisionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  async list(
    context: DecisionContext,
    query: JudicialDecisionListQuery,
  ): Promise<JudicialDecisionView[] | null> {
    if (!hasPermission(context.actorSubject, "decision.view")) return null;
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      if (!(await this.canAccess(tx, context, query.dossierId))) return null;
      const rows = await tx.judicialDecision.findMany({
        where: {
          dossierId: query.dossierId,
          deletedAt: null,
          ...(query.type ? { type: query.type } : {}),
        },
        select: DECISION_SELECT,
        // Newest decision first, but an undated one never outranks a dated one:
        // «the latest judgment» must not be answered by a row with no date.
        orderBy: [{ decisionDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      });
      return rows.map(toView);
    });
  }

  async findById(context: DecisionContext, id: string): Promise<JudicialDecisionView | null> {
    if (!hasPermission(context.actorSubject, "decision.view")) return null;
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const row = await this.loadAccessible(tx, context, id);
      return row ? toView(row) : null;
    });
  }

  async create(context: DecisionContext, input: JudicialDecisionCreate): Promise<DecisionOutcome> {
    if (!hasPermission(context.actorSubject, "decision.manage")) return { status: "NOT_FOUND" };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      if (!(await this.canAccess(tx, context, input.dossierId)))
        return { status: "NOT_FOUND" } as const;

      if (input.sourceDocumentId) {
        const document = await tx.document.findFirst({
          where: { id: input.sourceDocumentId, dossierId: input.dossierId, deletedAt: null },
          select: { id: true },
        });
        if (!document) return { status: "INVALID_REFERENCE" } as const;
      }

      const confirmed = input.confirmedOperativeText?.trim();
      const decision = await tx.judicialDecision.create({
        data: {
          cabinetId: context.cabinetId,
          dossierId: input.dossierId,
          type: input.type,
          number: input.number ?? null,
          decisionDate: input.decisionDate ?? null,
          issuingCourt: input.issuingCourt ?? null,
          courtCaseNumber: input.courtCaseNumber ?? null,
          rawOperativeText: input.rawOperativeText ?? null,
          // Text typed by a person IS confirmed text, and carries who and when.
          confirmedOperativeText: confirmed ?? null,
          operativeTextSource:
            input.operativeTextSource ??
            (confirmed ? "MANUAL" : input.rawOperativeText ? "EXTRACTED" : null),
          operativeTextConfidence: input.operativeTextConfidence ?? null,
          operativeTextPage: input.operativeTextPage ?? null,
          operativeConfirmedAt: confirmed ? new Date() : null,
          operativeConfirmedBy: confirmed ? context.actorUserId : null,
          appealStatus: input.appealStatus,
          hasExecutoryCopy: input.hasExecutoryCopy,
          executoryCopyIssuedAt: input.executoryCopyIssuedAt ?? null,
          isProvisionallyEnforceable: input.isProvisionallyEnforceable,
          principalAmountMad: input.principalAmountMad ?? null,
          compensationAmountMad: input.compensationAmountMad ?? null,
          costsAmountMad: input.costsAmountMad ?? null,
          sourceDocumentId: input.sourceDocumentId ?? null,
          notes: input.notes ?? null,
          createdBy: context.actorUserId,
          updatedBy: context.actorUserId,
        },
        select: DECISION_SELECT,
      });
      return { status: "OK", decision } as const;
    });

    if (result.status !== "OK") return result;
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "judicial_decision.created",
      requestId: context.requestId,
      metadata: {
        decisionId: result.decision.id,
        dossierId: result.decision.dossierId,
        type: result.decision.type,
      },
    });
    return { status: "OK", decision: toView(result.decision) };
  }

  async update(
    context: DecisionContext,
    id: string,
    input: JudicialDecisionUpdate,
  ): Promise<DecisionOutcome> {
    if (!hasPermission(context.actorSubject, "decision.manage")) return { status: "NOT_FOUND" };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.loadAccessible(tx, context, id);
      if (!existing) return { status: "NOT_FOUND" } as const;
      if (input.sourceDocumentId) {
        const document = await tx.document.findFirst({
          where: { id: input.sourceDocumentId, dossierId: existing.dossierId, deletedAt: null },
          select: { id: true },
        });
        if (!document) return { status: "INVALID_REFERENCE" } as const;
      }
      // Clearing the executory copy must clear its issue date too, or the row
      // would claim a copy was issued on a date while holding none.
      const clearsCopy = input.hasExecutoryCopy === false;
      const decision = await tx.judicialDecision.update({
        where: { id },
        data: {
          ...input,
          ...(clearsCopy ? { executoryCopyIssuedAt: null } : {}),
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: DECISION_SELECT,
      });
      return { status: "OK", decision } as const;
    });

    if (result.status !== "OK") return result;
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "judicial_decision.updated",
      requestId: context.requestId,
      metadata: {
        decisionId: id,
        dossierId: result.decision.dossierId,
        fields: Object.keys(input),
      },
    });
    return { status: "OK", decision: toView(result.decision) };
  }

  /**
   * Accepting منطوق الحكم.
   *
   * The extracted text is kept exactly as extraction produced it, and the text
   * the lawyer accepted is stored beside it. Only the accepted text is ever
   * printed in a document, and this endpoint is the only way it is written.
   */
  async confirmOperativeText(
    context: DecisionContext,
    id: string,
    input: OperativeTextConfirm,
  ): Promise<DecisionOutcome> {
    if (!hasPermission(context.actorSubject, "decision.manage")) return { status: "NOT_FOUND" };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.loadAccessible(tx, context, id);
      if (!existing) return { status: "NOT_FOUND" } as const;
      const decision = await tx.judicialDecision.update({
        where: { id },
        data: {
          confirmedOperativeText: input.confirmedOperativeText,
          operativeConfirmedAt: new Date(),
          operativeConfirmedBy: context.actorUserId,
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: DECISION_SELECT,
      });
      return { status: "OK", decision } as const;
    });
    if (result.status !== "OK") return result;
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "judicial_decision.operative_text_confirmed",
      requestId: context.requestId,
      metadata: {
        decisionId: id,
        dossierId: result.decision.dossierId,
        // The text itself is not audited: it is stored on the row, and copying
        // legal content into the audit log duplicates it without adding proof.
        length: input.confirmedOperativeText.length,
        matchedExtraction: result.decision.rawOperativeText === input.confirmedOperativeText,
      },
    });
    return { status: "OK", decision: toView(result.decision) };
  }

  /** Soft delete. A decision a request was built from is never destroyed. */
  async remove(
    context: DecisionContext,
    id: string,
  ): Promise<{ status: "OK" | "NOT_FOUND" | "IN_USE" }> {
    if (!hasPermission(context.actorSubject, "decision.manage")) return { status: "NOT_FOUND" };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.loadAccessible(tx, context, id);
      if (!existing) return { status: "NOT_FOUND" } as const;
      const used = await tx.proceduralDocument.count({ where: { decisionId: id } });
      if (used > 0) return { status: "IN_USE" } as const;
      await tx.judicialDecision.update({
        where: { id },
        data: { deletedAt: new Date(), deletedBy: context.actorUserId },
      });
      return { status: "OK", dossierId: existing.dossierId } as const;
    });
    if (result.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "judicial_decision.deleted",
        requestId: context.requestId,
        metadata: { decisionId: id, dossierId: result.dossierId },
      });
    }
    return { status: result.status };
  }

  private async canAccess(
    tx: Prisma.TransactionClient,
    context: DecisionContext,
    dossierId: string,
  ): Promise<boolean> {
    return this.dossierAccess.canAccess(
      tx,
      context.actorSubject,
      context.actorMembershipId,
      dossierId,
    );
  }

  private async loadAccessible(
    tx: Prisma.TransactionClient,
    context: DecisionContext,
    id: string,
  ): Promise<DecisionRow | null> {
    const row = await tx.judicialDecision.findFirst({
      where: { id, deletedAt: null },
      select: DECISION_SELECT,
    });
    if (!row) return null;
    return (await this.canAccess(tx, context, row.dossierId)) ? row : null;
  }
}

function decimal(value: Prisma.Decimal | null): string | null {
  return value === null ? null : value.toFixed(2);
}

function toView(row: DecisionRow): JudicialDecisionView {
  const parts = [row.principalAmountMad, row.compensationAmountMad, row.costsAmountMad].filter(
    (part): part is Prisma.Decimal => part !== null,
  );
  return {
    id: row.id,
    dossierId: row.dossierId,
    type: row.type,
    number: row.number,
    decisionDate: row.decisionDate?.toISOString() ?? null,
    issuingCourt: row.issuingCourt,
    courtCaseNumber: row.courtCaseNumber,
    rawOperativeText: row.rawOperativeText,
    confirmedOperativeText: row.confirmedOperativeText,
    operativeTextSource: row.operativeTextSource,
    operativeTextConfidence:
      row.operativeTextConfidence === null ? null : Number(row.operativeTextConfidence),
    operativeTextPage: row.operativeTextPage,
    operativeConfirmedAt: row.operativeConfirmedAt?.toISOString() ?? null,
    appealStatus: row.appealStatus,
    hasExecutoryCopy: row.hasExecutoryCopy,
    executoryCopyIssuedAt: row.executoryCopyIssuedAt?.toISOString() ?? null,
    isProvisionallyEnforceable: row.isProvisionallyEnforceable,
    principalAmountMad: decimal(row.principalAmountMad),
    compensationAmountMad: decimal(row.compensationAmountMad),
    costsAmountMad: decimal(row.costsAmountMad),
    // Null rather than "0.00" when nothing is recorded: a decision whose award
    // was never entered has no total, and printing zero would be a figure.
    totalAmountMad:
      parts.length === 0
        ? null
        : parts.reduce((sum, part) => sum.add(part), new Prisma.Decimal(0)).toFixed(2),
    sourceDocumentId: row.sourceDocumentId,
    notes: row.notes,
    serviceHistory: row.notificationFiles.map((file) => ({
      notificationFileId: file.id,
      partyId: file.partyToNotifyId,
      partyName: file.partyToNotify.displayName,
      status: file.status,
      attemptNumber: file.attemptNumber,
      serviceDate: file.serviceDate?.toISOString() ?? null,
      resultCode: file.resultCode,
      returnedDocumentId: file.returnedDocumentId,
    })),
  };
}
