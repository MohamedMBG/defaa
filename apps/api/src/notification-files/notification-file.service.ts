import {
  hasPermission,
  type AuthzSubject,
  type NotificationFileCreate,
  type NotificationFileListQuery,
  type NotificationFileStatus,
  type NotificationFileUpdate,
  type NotificationStepUpdate,
} from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";

export interface NotificationFileContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export interface NotificationFileSummary {
  id: string;
  dossierId: string;
  clientId: string;
  clientName: string;
  partyToNotifyId: string;
  partyToNotifyName: string;
  address: string;
  type: NotificationFileCreate["type"];
  subject: string;
  court: string;
  templateText: string | null;
  notes: string | null;
  status: NotificationFileStatus;
  responsibleMembershipId: string | null;
  responsibleName: string | null;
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

export type NotificationFileOutcome =
  | { status: "OK"; file: NotificationFileSummary }
  | { status: "NOT_FOUND" }
  | { status: "INVALID_REFERENCE" }
  | { status: "INVALID_STATUS"; current: NotificationFileStatus };
export type NotificationAttachmentOutcome =
  | { status: "OK" }
  | { status: "NOT_FOUND" }
  | { status: "CONFLICT" };

const FILE_SELECT = {
  id: true,
  dossierId: true,
  clientId: true,
  partyToNotifyId: true,
  address: true,
  type: true,
  subject: true,
  court: true,
  templateText: true,
  notes: true,
  status: true,
  responsibleMembershipId: true,
  client: { select: { party: { select: { displayName: true } } } },
  partyToNotify: { select: { displayName: true } },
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
} satisfies Prisma.NotificationFileSelect;

@Injectable()
export class NotificationFileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  async list(context: NotificationFileContext, query: NotificationFileListQuery) {
    if (!hasPermission(context.actorSubject, "notification_file.view")) {
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize };
    }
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
        : [...accessible];
      const where: Prisma.NotificationFileWhereInput = {
        dossierId: { in: dossierIds },
        ...(query.status ? { status: query.status } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.notificationFile.findMany({
          where,
          select: FILE_SELECT,
          orderBy: { updatedAt: "desc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.notificationFile.count({ where }),
      ]);
      return { items: rows.map(toSummary), total, page: query.page, pageSize: query.pageSize };
    });
  }

  async findById(
    context: NotificationFileContext,
    id: string,
  ): Promise<NotificationFileSummary | null> {
    if (!hasPermission(context.actorSubject, "notification_file.view")) return null;
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const row = await this.loadAccessible(tx, context, id);
      return row ? toSummary(row) : null;
    });
  }

  async create(
    context: NotificationFileContext,
    input: NotificationFileCreate,
  ): Promise<NotificationFileOutcome> {
    if (!hasPermission(context.actorSubject, "notification_file.manage"))
      return { status: "NOT_FOUND" };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      if (
        !(await this.dossierAccess.canAccess(
          tx,
          context.actorSubject,
          context.actorMembershipId,
          input.dossierId,
        ))
      ) {
        return { status: "NOT_FOUND" } as const;
      }
      const [client, recipient, responsible] = await Promise.all([
        tx.client.findFirst({
          where: { id: input.clientId, status: { not: "ARCHIVED" } },
          select: { id: true },
        }),
        tx.caseParty.findFirst({
          where: { dossierId: input.dossierId, partyId: input.partyToNotifyId, deletedAt: null },
          select: { id: true },
        }),
        input.responsibleMembershipId
          ? tx.membership.findFirst({
              where: { id: input.responsibleMembershipId, status: "ACTIVE", deletedAt: null },
              select: { id: true },
            })
          : Promise.resolve(null),
      ]);
      if (!client || !recipient || (input.responsibleMembershipId && !responsible)) {
        return { status: "INVALID_REFERENCE" } as const;
      }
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

      const file = await tx.notificationFile.create({
        data: {
          cabinetId: context.cabinetId,
          dossierId: input.dossierId,
          clientId: input.clientId,
          partyToNotifyId: input.partyToNotifyId,
          address: input.address,
          type: input.type,
          subject: input.subject,
          court: input.court,
          templateText: input.templateText,
          notes: input.notes,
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
    if (result.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "notification_file.created",
        requestId: context.requestId,
        metadata: { notificationFileId: result.file.id, dossierId: result.file.dossierId },
      });
      return { status: "OK", file: toSummary(result.file) };
    }
    return result;
  }

  async update(
    context: NotificationFileContext,
    id: string,
    input: NotificationFileUpdate,
  ): Promise<NotificationFileOutcome> {
    if (!hasPermission(context.actorSubject, "notification_file.manage"))
      return { status: "NOT_FOUND" };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.loadAccessible(tx, context, id);
      if (!existing) return { status: "NOT_FOUND" } as const;
      if (input.status && !validTransition(existing.status, input.status)) {
        return { status: "INVALID_STATUS", current: existing.status } as const;
      }
      const { status, ...fields } = input;
      const file = await tx.notificationFile.update({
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
        action: "notification_file.updated",
        requestId: context.requestId,
        metadata: {
          notificationFileId: id,
          dossierId: result.file.dossierId,
          fields: Object.keys(input),
        },
      });
      return { status: "OK", file: toSummary(result.file) };
    }
    return result;
  }

  async updateStep(
    context: NotificationFileContext,
    fileId: string,
    stepId: string,
    input: NotificationStepUpdate,
  ) {
    if (!hasPermission(context.actorSubject, "notification_file.manage"))
      return { status: "NOT_FOUND" as const };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const file = await this.loadAccessible(tx, context, fileId);
      if (!file) return { status: "NOT_FOUND" as const };
      const step = await tx.notificationProcedureStep.findFirst({
        where: { id: stepId, notificationFileId: fileId },
        select: { id: true },
      });
      if (!step) return { status: "NOT_FOUND" as const };
      const data: Prisma.NotificationProcedureStepUpdateInput = { ...input };
      if (input.status === "COMPLETED") {
        data.completedAt = new Date();
        data.completedBy = context.actorUserId;
      }
      if (input.status && input.status !== "COMPLETED") {
        data.completedAt = null;
        data.completedBy = null;
      }
      await tx.notificationProcedureStep.update({ where: { id: step.id }, data });
      return { status: "OK" as const, dossierId: file.dossierId };
    });
    if (result.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "notification_file.step_updated",
        requestId: context.requestId,
        metadata: {
          notificationFileId: fileId,
          dossierId: result.dossierId,
          stepId,
          fields: Object.keys(input),
        },
      });
      return { status: "OK" as const };
    }
    return result;
  }

  async attachDocument(
    context: NotificationFileContext,
    fileId: string,
    documentId: string,
  ): Promise<NotificationAttachmentOutcome> {
    if (
      !hasPermission(context.actorSubject, "notification_file.manage") ||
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
      const existing = await tx.notificationFileAttachment.findFirst({
        where: { notificationFileId: fileId, documentId },
        select: { id: true },
      });
      if (existing) return { status: "CONFLICT" } as const;
      await tx.notificationFileAttachment.create({
        data: {
          cabinetId: context.cabinetId,
          notificationFileId: fileId,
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
        action: "notification_file.document_attached",
        requestId: context.requestId,
        metadata: { notificationFileId: fileId, documentId, dossierId: result.dossierId },
      });
    return result;
  }

  async detachDocument(
    context: NotificationFileContext,
    fileId: string,
    documentId: string,
  ): Promise<NotificationAttachmentOutcome> {
    if (!hasPermission(context.actorSubject, "notification_file.manage"))
      return { status: "NOT_FOUND" };
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const file = await this.loadAccessible(tx, context, fileId);
      if (!file) return { status: "NOT_FOUND" } as const;
      const attachment = await tx.notificationFileAttachment.findFirst({
        where: { notificationFileId: fileId, documentId },
        select: { id: true },
      });
      if (!attachment) return { status: "NOT_FOUND" } as const;
      await tx.notificationFileAttachment.delete({ where: { id: attachment.id } });
      return { status: "OK" as const, dossierId: file.dossierId };
    });
    if (result.status === "OK")
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "notification_file.document_detached",
        requestId: context.requestId,
        metadata: { notificationFileId: fileId, documentId, dossierId: result.dossierId },
      });
    return result;
  }

  private async loadAccessible(
    tx: Prisma.TransactionClient,
    context: NotificationFileContext,
    id: string,
  ) {
    const row = await tx.notificationFile.findFirst({ where: { id }, select: FILE_SELECT });
    if (!row) return null;
    if (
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

function validTransition(current: NotificationFileStatus, next: NotificationFileStatus): boolean {
  if (current === "COMPLETED" || current === "CANCELLED") return false;
  if (next === "CANCELLED") return true;
  const allowed: Record<
    Exclude<NotificationFileStatus, "CANCELLED">,
    NotificationFileStatus | null
  > = {
    DRAFT: "PREPARED",
    PREPARED: "IN_PROGRESS",
    IN_PROGRESS: "COMPLETED",
    COMPLETED: null,
  };
  return allowed[current] === next;
}

function toSummary(row: any): NotificationFileSummary {
  return {
    id: row.id,
    dossierId: row.dossierId,
    clientId: row.clientId,
    clientName: row.client.party.displayName,
    partyToNotifyId: row.partyToNotifyId,
    partyToNotifyName: row.partyToNotify.displayName,
    address: row.address,
    type: row.type,
    subject: row.subject,
    court: row.court,
    templateText: row.templateText,
    notes: row.notes,
    status: row.status,
    responsibleMembershipId: row.responsibleMembershipId,
    responsibleName: row.responsibleMembership?.user.displayName ?? null,
    steps: row.steps,
    attachments: row.attachments,
  };
}
