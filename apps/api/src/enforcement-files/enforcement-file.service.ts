import {
  hasPermission,
  type AuthzSubject,
  type EnforcementFileCreate,
  type EnforcementFileListQuery,
  type EnforcementFileStatus,
  type EnforcementFileUpdate,
  type EnforcementProgressRecord,
  type EnforcementStepUpdate,
} from "@defaa/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";

export interface EnforcementFileContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export interface EnforcementFileSummary {
  id: string;
  dossierId: string;
  clientId: string;
  debtorPartyId: string;
  clientName: string;
  debtorName: string;
  enforcementNumber: string | null;
  court: string;
  judgmentReference: string;
  judgmentDate: Date;
  subject: string;
  amountMad: number | null;
  responsibleMembershipId: string | null;
  responsibleName: string | null;
  status: EnforcementFileStatus;
  steps: Array<{
    id: string;
    sequence: number;
    label: string;
    status: "PENDING" | "COMPLETED" | "CANCELLED";
    dueAt: Date | null;
    completedAt: Date | null;
    notes: string | null;
  }>;
  attachments: Array<{ id: string; documentId: string }>;
}

export type EnforcementFileOutcome =
  | { status: "OK"; file: EnforcementFileSummary }
  | { status: "NOT_FOUND" }
  | { status: "INVALID_REFERENCE" }
  | { status: "INVALID_STATUS"; current: EnforcementFileStatus };
export type EnforcementAttachmentOutcome =
  | { status: "OK" }
  | { status: "NOT_FOUND" }
  | { status: "CONFLICT" };

const FILE_SELECT = {
  id: true,
  dossierId: true,
  clientId: true,
  debtorPartyId: true,
  enforcementNumber: true,
  court: true,
  judgmentReference: true,
  judgmentDate: true,
  subject: true,
  amountMad: true,
  responsibleMembershipId: true,
  status: true,
  client: { select: { party: { select: { displayName: true } } } },
  debtorParty: { select: { displayName: true } },
  responsibleMembership: { select: { user: { select: { displayName: true } } } },
  steps: {
    orderBy: { sequence: "asc" },
    select: {
      id: true,
      sequence: true,
      label: true,
      status: true,
      dueAt: true,
      completedAt: true,
      notes: true,
    },
  },
  attachments: { select: { id: true, documentId: true } },
} satisfies Prisma.EnforcementFileSelect;

@Injectable()
export class EnforcementFileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  async list(context: EnforcementFileContext, query: EnforcementFileListQuery) {
    if (!hasPermission(context.actorSubject, "enforcement.view"))
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize };
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const accessible = await this.dossierAccess.accessibleDossierIdsForCabinet(
        tx,
        context.actorSubject,
        context.actorMembershipId,
      );
      const dossierIds = query.dossierId
        ? accessible.includes(query.dossierId)
          ? [query.dossierId]
          : []
        : accessible;
      const where: Prisma.EnforcementFileWhereInput = {
        dossierId: { in: dossierIds },
        ...(query.status ? { status: query.status } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.enforcementFile.findMany({
          where,
          select: FILE_SELECT,
          orderBy: { updatedAt: "desc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.enforcementFile.count({ where }),
      ]);
      return { items: rows.map(toSummary), total, page: query.page, pageSize: query.pageSize };
    });
  }

  async findById(context: EnforcementFileContext, id: string) {
    if (!hasPermission(context.actorSubject, "enforcement.view")) return null;
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const row = await this.loadAccessible(tx, context, id);
      return row ? toSummary(row) : null;
    });
  }

  async create(
    context: EnforcementFileContext,
    input: EnforcementFileCreate,
  ): Promise<EnforcementFileOutcome> {
    if (!hasPermission(context.actorSubject, "enforcement.manage")) return { status: "NOT_FOUND" };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      if (
        !(await this.dossierAccess.canAccess(
          tx,
          context.actorSubject,
          context.actorMembershipId,
          input.dossierId,
        ))
      )
        return { status: "NOT_FOUND" } as const;
      const [client, debtor, responsible] = await Promise.all([
        tx.client.findFirst({
          where: { id: input.clientId, status: { not: "ARCHIVED" } },
          select: { id: true },
        }),
        tx.caseParty.findFirst({
          where: { dossierId: input.dossierId, partyId: input.debtorPartyId, deletedAt: null },
          select: { id: true },
        }),
        input.responsibleMembershipId
          ? tx.membership.findFirst({
              where: { id: input.responsibleMembershipId, status: "ACTIVE", deletedAt: null },
              select: { id: true },
            })
          : Promise.resolve(null),
      ]);
      if (!client || !debtor || (input.responsibleMembershipId && !responsible))
        return { status: "INVALID_REFERENCE" } as const;
      const clientLink = await tx.caseParty.findFirst({
        where: {
          dossierId: input.dossierId,
          isFirmClient: true,
          deletedAt: null,
          party: { clients: { some: { id: input.clientId } } },
        },
        select: { id: true },
      });
      if (!clientLink) return { status: "INVALID_REFERENCE" } as const;
      const file = await tx.enforcementFile.create({
        data: {
          cabinetId: context.cabinetId,
          dossierId: input.dossierId,
          clientId: input.clientId,
          debtorPartyId: input.debtorPartyId,
          enforcementNumber: input.enforcementNumber,
          court: input.court,
          judgmentReference: input.judgmentReference,
          judgmentDate: input.judgmentDate,
          subject: input.subject,
          amountMad: input.amountMad,
          responsibleMembershipId: input.responsibleMembershipId,
          createdBy: context.actorUserId,
          updatedBy: context.actorUserId,
          steps: {
            create: input.steps.map((step, index) => ({
              cabinetId: context.cabinetId,
              sequence: index + 1,
              label: step.label,
              dueAt: step.dueAt,
            })),
          },
        },
        select: FILE_SELECT,
      });
      return { status: "OK", file } as const;
    });
    if (result.status !== "OK") return result;
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "enforcement_file.created",
      requestId: context.requestId,
      metadata: { enforcementFileId: result.file.id, dossierId: result.file.dossierId },
    });
    return { status: "OK", file: toSummary(result.file) };
  }

  async update(
    context: EnforcementFileContext,
    id: string,
    input: EnforcementFileUpdate,
  ): Promise<EnforcementFileOutcome> {
    if (!hasPermission(context.actorSubject, "enforcement.manage")) return { status: "NOT_FOUND" };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.loadAccessible(tx, context, id);
      if (!existing) return { status: "NOT_FOUND" } as const;
      if (input.status && !validTransition(existing.status, input.status))
        return { status: "INVALID_STATUS", current: existing.status } as const;
      const { status, ...fields } = input;
      const file = await tx.enforcementFile.update({
        where: { id },
        data: {
          ...fields,
          ...(status ? { status } : {}),
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: FILE_SELECT,
      });
      return { status: "OK", file } as const;
    });
    if (result.status !== "OK") return result;
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "enforcement_file.updated",
      requestId: context.requestId,
      metadata: {
        enforcementFileId: id,
        dossierId: result.file.dossierId,
        fields: Object.keys(input),
      },
    });
    return { status: "OK", file: toSummary(result.file) };
  }

  async updateStep(
    context: EnforcementFileContext,
    fileId: string,
    stepId: string,
    input: EnforcementStepUpdate,
  ) {
    if (!hasPermission(context.actorSubject, "enforcement.manage"))
      return { status: "NOT_FOUND" as const };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const file = await this.loadAccessible(tx, context, fileId);
      if (!file) return { status: "NOT_FOUND" as const };
      const step = await tx.enforcementProcedureStep.findFirst({
        where: { id: stepId, enforcementFileId: fileId },
        select: { id: true },
      });
      if (!step) return { status: "NOT_FOUND" as const };
      const data: Prisma.EnforcementProcedureStepUpdateInput = { ...input };
      if (input.status === "COMPLETED") {
        data.completedAt = new Date();
        data.completedBy = context.actorUserId;
      }
      if (input.status && input.status !== "COMPLETED") {
        data.completedAt = null;
        data.completedBy = null;
      }
      await tx.enforcementProcedureStep.update({ where: { id: step.id }, data });
      return { status: "OK" as const, dossierId: file.dossierId };
    });
    if (result.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "enforcement_file.step_updated",
        requestId: context.requestId,
        metadata: {
          enforcementFileId: fileId,
          dossierId: result.dossierId,
          stepId,
          fields: Object.keys(input),
        },
      });
      return { status: "OK" as const };
    }
    return result;
  }

  /**
   * تتبع التنفيذ — record what has actually happened in the enforcement file.
   *
   * Every figure here is entered, never derived: `recoveredAmountMad` is what
   * the record says was collected, and the remainder a reader is shown is the
   * difference between two recorded numbers. No interest is computed, and no
   * missing figure is estimated. Nor is a status inferred from an amount — a
   * partial recovery does not by itself mean PARTIALLY_EXECUTED, because the
   * file may be recording an instalment under an agreed schedule.
   */
  async recordProgress(
    context: EnforcementFileContext,
    id: string,
    input: EnforcementProgressRecord,
  ): Promise<EnforcementFileOutcome> {
    if (!hasPermission(context.actorSubject, "enforcement.manage")) return { status: "NOT_FOUND" };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.loadAccessible(tx, context, id);
      if (!existing) return { status: "NOT_FOUND" } as const;
      if (input.status && !validTransition(existing.status, input.status)) {
        return { status: "INVALID_STATUS", current: existing.status } as const;
      }
      const { status, ...fields } = input;
      const file = await tx.enforcementFile.update({
        where: { id },
        data: {
          ...fields,
          ...(status ? { status } : {}),
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: FILE_SELECT,
      });
      return { status: "OK", file } as const;
    });
    if (result.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "enforcement_file.progress_recorded",
        requestId: context.requestId,
        metadata: {
          enforcementFileId: id,
          dossierId: result.file.dossierId,
          fields: Object.keys(input),
          status: result.file.status,
        },
      });
      return { status: "OK", file: toSummary(result.file) };
    }
    return result;
  }

  async attachDocument(
    context: EnforcementFileContext,
    fileId: string,
    documentId: string,
  ): Promise<EnforcementAttachmentOutcome> {
    if (
      !hasPermission(context.actorSubject, "enforcement.manage") ||
      !hasPermission(context.actorSubject, "document.view")
    )
      return { status: "NOT_FOUND" };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const file = await this.loadAccessible(tx, context, fileId);
      if (!file) return { status: "NOT_FOUND" } as const;
      const document = await tx.document.findFirst({
        where: { id: documentId, dossierId: file.dossierId, deletedAt: null },
        select: { id: true, isInternal: true },
      });
      if (
        !document ||
        (document.isInternal && !hasPermission(context.actorSubject, "document.view_internal"))
      )
        return { status: "NOT_FOUND" } as const;
      const existing = await tx.enforcementFileAttachment.findFirst({
        where: { enforcementFileId: fileId, documentId },
        select: { id: true },
      });
      if (existing) return { status: "CONFLICT" } as const;
      await tx.enforcementFileAttachment.create({
        data: {
          cabinetId: context.cabinetId,
          enforcementFileId: fileId,
          documentId,
          createdBy: context.actorUserId,
        },
      });
      return { status: "OK" as const, dossierId: file.dossierId };
    });
    if (result.status === "OK")
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "enforcement_file.document_attached",
        requestId: context.requestId,
        metadata: { enforcementFileId: fileId, documentId, dossierId: result.dossierId },
      });
    return result;
  }

  async detachDocument(
    context: EnforcementFileContext,
    fileId: string,
    documentId: string,
  ): Promise<EnforcementAttachmentOutcome> {
    if (!hasPermission(context.actorSubject, "enforcement.manage")) return { status: "NOT_FOUND" };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const file = await this.loadAccessible(tx, context, fileId);
      if (!file) return { status: "NOT_FOUND" } as const;
      const attachment = await tx.enforcementFileAttachment.findFirst({
        where: { enforcementFileId: fileId, documentId },
        select: { id: true },
      });
      if (!attachment) return { status: "NOT_FOUND" } as const;
      await tx.enforcementFileAttachment.delete({ where: { id: attachment.id } });
      return { status: "OK" as const, dossierId: file.dossierId };
    });
    if (result.status === "OK")
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "enforcement_file.document_detached",
        requestId: context.requestId,
        metadata: { enforcementFileId: fileId, documentId, dossierId: result.dossierId },
      });
    return result;
  }

  private async loadAccessible(
    tx: Prisma.TransactionClient,
    context: EnforcementFileContext,
    id: string,
  ) {
    const row = await tx.enforcementFile.findFirst({ where: { id }, select: FILE_SELECT });
    if (
      !row ||
      !(await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        row.dossierId,
      ))
    )
      return null;
    return row;
  }
}

/**
 * Where an enforcement procedure may go next.
 *
 * REQUESTED is where `generate` leaves a procedure: the practice has filed a
 * request. FILE_OPENED means كتابة الضبط registered it and opened a file
 * (المادة 480 من القانون 58.25). Neither is reachable from the other direction,
 * and COMPLETED — «تم التنفيذ» — is reachable only from a state where
 * enforcement was actually under way.
 *
 * DRAFT → IN_PROGRESS is kept because rows created before the procedural
 * document feature use it, and their history must stay advanceable.
 */
function validTransition(current: EnforcementFileStatus, next: EnforcementFileStatus): boolean {
  if (current === "COMPLETED" || current === "CANCELLED") return false;
  if (next === "CANCELLED") return true;
  const allowed: Record<EnforcementFileStatus, readonly EnforcementFileStatus[]> = {
    DRAFT: ["REQUESTED", "IN_PROGRESS"],
    REQUESTED: ["FILE_OPENED", "IN_PROGRESS", "FAILED"],
    FILE_OPENED: ["IN_PROGRESS", "FAILED"],
    IN_PROGRESS: ["PARTIALLY_EXECUTED", "SUSPENDED", "FAILED", "COMPLETED"],
    PARTIALLY_EXECUTED: ["IN_PROGRESS", "SUSPENDED", "FAILED", "COMPLETED"],
    SUSPENDED: ["IN_PROGRESS"],
    // A stalled enforcement resumes rather than starting again: the file
    // number, the amounts recovered so far, and the history all still apply.
    FAILED: ["IN_PROGRESS"],
    COMPLETED: [],
    CANCELLED: [],
  };
  return allowed[current].includes(next);
}

function toSummary(row: any): EnforcementFileSummary {
  return {
    id: row.id,
    dossierId: row.dossierId,
    clientId: row.clientId,
    debtorPartyId: row.debtorPartyId,
    clientName: row.client.party.displayName,
    debtorName: row.debtorParty.displayName,
    enforcementNumber: row.enforcementNumber,
    court: row.court,
    judgmentReference: row.judgmentReference,
    judgmentDate: row.judgmentDate,
    subject: row.subject,
    amountMad: row.amountMad === null ? null : Number(row.amountMad),
    responsibleMembershipId: row.responsibleMembershipId,
    responsibleName: row.responsibleMembership?.user.displayName ?? null,
    status: row.status,
    steps: row.steps,
    attachments: row.attachments,
  };
}
