import type { AuthzSubject, DossierNoteCreate } from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";

export interface ActivityContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export type ActivityEvent = {
  id: string;
  kind: "DOSSIER" | "HEARING" | "DEADLINE" | "TASK" | "DOCUMENT" | "NOTE";
  text: string;
  occurredAt: Date;
};

@Injectable()
export class ActivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dossierAccess: DossierAccessResolver,
    private readonly audit: AuditService,
  ) {}

  async list(context: ActivityContext, dossierId: string): Promise<ActivityEvent[] | null> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      if (
        !(await this.dossierAccess.canAccess(
          tx,
          context.actorSubject,
          context.actorMembershipId,
          dossierId,
        ))
      ) {
        return null;
      }

      const [dossier, hearings, deadlines, tasks, documents, notes] = await Promise.all([
        tx.dossier.findFirst({
          where: { id: dossierId },
          select: { id: true, title: true, createdAt: true },
        }),
        tx.hearing.findMany({
          where: { dossierId },
          select: { id: true, purpose: true, status: true, createdAt: true },
        }),
        tx.deadline.findMany({
          where: { dossierId },
          select: { id: true, title: true, status: true, createdAt: true },
        }),
        tx.task.findMany({
          where: { dossierId },
          select: { id: true, title: true, status: true, createdAt: true },
        }),
        tx.document.findMany({
          where: { dossierId, deletedAt: null },
          select: { id: true, name: true, createdAt: true },
        }),
        tx.dossierNote.findMany({
          where: { dossierId },
          select: { id: true, text: true, createdAt: true },
        }),
      ]);
      if (!dossier) return null;

      return [
        {
          id: dossier.id,
          kind: "DOSSIER" as const,
          text: dossier.title,
          occurredAt: dossier.createdAt,
        },
        ...hearings.map((item) => ({
          id: item.id,
          kind: "HEARING" as const,
          text: "",
          occurredAt: item.createdAt,
        })),
        ...deadlines.map((item) => ({
          id: item.id,
          kind: "DEADLINE" as const,
          text: item.title,
          occurredAt: item.createdAt,
        })),
        ...tasks.map((item) => ({
          id: item.id,
          kind: "TASK" as const,
          text: item.title,
          occurredAt: item.createdAt,
        })),
        ...documents.map((item) => ({
          id: item.id,
          kind: "DOCUMENT" as const,
          text: item.name,
          occurredAt: item.createdAt,
        })),
        ...notes.map((item) => ({
          id: item.id,
          kind: "NOTE" as const,
          text: item.text,
          occurredAt: item.createdAt,
        })),
      ].sort((left, right) => right.occurredAt.getTime() - left.occurredAt.getTime());
    });
  }

  async addNote(
    context: ActivityContext,
    dossierId: string,
    input: DossierNoteCreate,
  ): Promise<ActivityEvent | null> {
    const note = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      if (
        !(await this.dossierAccess.canAccess(
          tx,
          context.actorSubject,
          context.actorMembershipId,
          dossierId,
        ))
      ) {
        return null;
      }
      return tx.dossierNote.create({
        data: {
          cabinetId: context.cabinetId,
          dossierId,
          authorId: context.actorUserId,
          text: input.text,
        },
        select: { id: true, text: true, createdAt: true },
      });
    });
    if (!note) return null;

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "dossier.note_added",
      requestId: context.requestId,
      metadata: { dossierId, noteId: note.id },
    });
    return { id: note.id, kind: "NOTE", text: note.text, occurredAt: note.createdAt };
  }
}
