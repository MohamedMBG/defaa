import {
  type AuthzSubject,
  type TaskCancel,
  type TaskComplete,
  type TaskCreate,
  type TaskListQuery,
  type TaskPriority,
  type TaskReopen,
  type TaskStatus,
  type TaskUpdate,
} from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";

export interface TaskContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

/** Explicit response projection so future persistence columns are private by default. */
export interface TaskSummary {
  id: string;
  dossierId: string;
  title: string;
  description: string | null;
  priority: TaskPriority;
  dueAt: Date;
  status: TaskStatus;
  assignedMembershipId: string | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskPage {
  items: TaskSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export type CreateTaskOutcome =
  | { status: "OK"; task: TaskSummary }
  | { status: "DOSSIER_NOT_FOUND" }
  | { status: "ASSIGNEE_NOT_FOUND" };

export type UpdateTaskOutcome =
  | { status: "OK"; task: TaskSummary; previousDueAt?: Date }
  | { status: "NOT_FOUND" }
  | { status: "ALREADY_SETTLED" }
  | { status: "ASSIGNEE_NOT_FOUND" };

export type SettleTaskOutcome =
  | { status: "OK"; task: TaskSummary }
  | { status: "NOT_FOUND" }
  | { status: "ALREADY_SETTLED" };

export type ReopenTaskOutcome =
  | { status: "OK"; task: TaskSummary }
  | { status: "NOT_FOUND" }
  | { status: "NOT_COMPLETED" };

export type ListDossierTasksOutcome =
  | { status: "OK"; page: TaskPage }
  | { status: "DOSSIER_NOT_FOUND" };

const TASK_SELECT = {
  id: true,
  dossierId: true,
  title: true,
  description: true,
  priority: true,
  dueAt: true,
  status: true,
  assignedMembershipId: true,
  completedAt: true,
  cancelledAt: true,
  cancelReason: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TaskSelect;

const TASK_STATE_SELECT = {
  id: true,
  dossierId: true,
  status: true,
  dueAt: true,
} satisfies Prisma.TaskSelect;

@Injectable()
export class TaskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  async create(
    context: TaskContext,
    dossierId: string,
    input: TaskCreate,
  ): Promise<CreateTaskOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      if (!(await this.canAccessDossier(tx, context, dossierId))) {
        return { status: "DOSSIER_NOT_FOUND" } as const;
      }
      if (
        input.assignedMembershipId !== undefined &&
        !(await this.isActiveMembership(tx, input.assignedMembershipId))
      ) {
        return { status: "ASSIGNEE_NOT_FOUND" } as const;
      }

      const task = await tx.task.create({
        data: {
          cabinetId: context.cabinetId,
          dossierId,
          title: input.title,
          description: input.description,
          priority: input.priority,
          dueAt: input.dueAt,
          assignedMembershipId: input.assignedMembershipId,
          createdBy: context.actorUserId,
          updatedBy: context.actorUserId,
        },
        select: TASK_SELECT,
      });
      return { status: "OK", task } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "task.created",
        requestId: context.requestId,
        metadata: {
          taskId: outcome.task.id,
          dossierId,
          priority: outcome.task.priority,
          dueAt: outcome.task.dueAt.toISOString(),
          assignedMembershipId: outcome.task.assignedMembershipId,
        },
      });
    }
    return outcome;
  }

  async list(context: TaskContext, query: TaskListQuery): Promise<TaskPage> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const now = new Date();
      const dossierIds = query.dossierId
        ? (await this.canAccessDossier(tx, context, query.dossierId, now))
          ? [query.dossierId]
          : []
        : await this.dossierAccess.accessibleDossierIdsForCabinet(
            tx,
            context.actorSubject,
            context.actorMembershipId,
            now,
          );
      return this.queryPage(tx, query, dossierIds, now);
    });
  }

  async listForDossier(
    context: TaskContext,
    dossierId: string,
    query: TaskListQuery,
  ): Promise<ListDossierTasksOutcome> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const now = new Date();
      if (!(await this.canAccessDossier(tx, context, dossierId, now))) {
        return { status: "DOSSIER_NOT_FOUND" } as const;
      }
      return { status: "OK", page: await this.queryPage(tx, query, [dossierId], now) } as const;
    });
  }

  async findById(context: TaskContext, taskId: string): Promise<TaskSummary | null> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const task = await tx.task.findFirst({ where: { id: taskId }, select: TASK_SELECT });
      if (!task || !(await this.canAccessDossier(tx, context, task.dossierId))) return null;
      return task;
    });
  }

  async update(
    context: TaskContext,
    taskId: string,
    update: TaskUpdate,
  ): Promise<UpdateTaskOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.load(tx, context, taskId);
      if (existing.status !== "OK") return existing;
      if (existing.task.status !== "PENDING") return { status: "ALREADY_SETTLED" } as const;
      if (
        typeof update.assignedMembershipId === "string" &&
        !(await this.isActiveMembership(tx, update.assignedMembershipId))
      ) {
        return { status: "ASSIGNEE_NOT_FOUND" } as const;
      }

      const data: Prisma.TaskUncheckedUpdateManyInput = {
        version: { increment: 1 },
        updatedBy: context.actorUserId,
      };
      if (update.title !== undefined) data.title = update.title;
      if (update.description !== undefined) data.description = update.description;
      if (update.priority !== undefined) data.priority = update.priority;
      if (update.dueAt !== undefined) data.dueAt = update.dueAt;
      if (update.assignedMembershipId !== undefined) {
        data.assignedMembershipId = update.assignedMembershipId;
      }

      const changed = await tx.task.updateMany({
        where: { id: taskId, status: "PENDING", version: existing.task.version },
        data,
      });
      if (changed.count !== 1) return { status: "ALREADY_SETTLED" } as const;
      const task = await tx.task.findUniqueOrThrow({ where: { id: taskId }, select: TASK_SELECT });
      return {
        status: "OK",
        task,
        ...(update.dueAt !== undefined && update.dueAt.getTime() !== existing.task.dueAt.getTime()
          ? { previousDueAt: existing.task.dueAt }
          : {}),
      } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "task.updated",
        requestId: context.requestId,
        metadata: {
          taskId,
          dossierId: outcome.task.dossierId,
          fields: Object.keys(update),
          ...(outcome.previousDueAt
            ? {
                previousDueAt: outcome.previousDueAt.toISOString(),
                dueAt: outcome.task.dueAt.toISOString(),
              }
            : {}),
        },
      });
    }
    return outcome;
  }

  async complete(
    context: TaskContext,
    taskId: string,
    input: TaskComplete,
  ): Promise<SettleTaskOutcome> {
    return this.settle(context, taskId, "COMPLETED", input.note);
  }

  async cancel(
    context: TaskContext,
    taskId: string,
    input: TaskCancel,
  ): Promise<SettleTaskOutcome> {
    return this.settle(context, taskId, "CANCELLED", input.reason);
  }

  async reopen(
    context: TaskContext,
    taskId: string,
    input: TaskReopen,
  ): Promise<ReopenTaskOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.load(tx, context, taskId);
      if (existing.status !== "OK") return existing;
      if (existing.task.status !== "COMPLETED") return { status: "NOT_COMPLETED" } as const;

      const changed = await tx.task.updateMany({
        where: { id: taskId, status: "COMPLETED", version: existing.task.version },
        data: {
          status: "PENDING",
          completedAt: null,
          completedBy: null,
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
      });
      if (changed.count !== 1) return { status: "NOT_COMPLETED" } as const;
      const task = await tx.task.findUniqueOrThrow({ where: { id: taskId }, select: TASK_SELECT });
      return { status: "OK", task } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "task.reopened",
        severity: "WARNING",
        requestId: context.requestId,
        metadata: { taskId, dossierId: outcome.task.dossierId, reason: input.reason },
      });
    }
    return outcome;
  }

  private async settle(
    context: TaskContext,
    taskId: string,
    status: "COMPLETED" | "CANCELLED",
    noteOrReason: string | undefined,
  ): Promise<SettleTaskOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.load(tx, context, taskId);
      if (existing.status !== "OK") return existing;
      if (existing.task.status !== "PENDING") return { status: "ALREADY_SETTLED" } as const;
      const now = new Date();
      const data: Prisma.TaskUncheckedUpdateManyInput = {
        status,
        version: { increment: 1 },
        updatedBy: context.actorUserId,
        ...(status === "COMPLETED"
          ? { completedAt: now, completedBy: context.actorUserId }
          : {
              cancelledAt: now,
              cancelledBy: context.actorUserId,
              cancelReason: noteOrReason as string,
            }),
      };
      const changed = await tx.task.updateMany({
        where: { id: taskId, status: "PENDING", version: existing.task.version },
        data,
      });
      if (changed.count !== 1) return { status: "ALREADY_SETTLED" } as const;
      const task = await tx.task.findUniqueOrThrow({ where: { id: taskId }, select: TASK_SELECT });
      return { status: "OK", task } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: status === "COMPLETED" ? "task.completed" : "task.cancelled",
        severity: status === "CANCELLED" ? "WARNING" : "INFO",
        requestId: context.requestId,
        metadata: {
          taskId,
          dossierId: outcome.task.dossierId,
          dueAt: outcome.task.dueAt.toISOString(),
          ...(noteOrReason !== undefined
            ? { [status === "COMPLETED" ? "note" : "reason"]: noteOrReason }
            : {}),
        },
      });
    }
    return outcome;
  }

  private async queryPage(
    tx: Prisma.TransactionClient,
    query: TaskListQuery,
    dossierIds: readonly string[],
    now: Date,
  ): Promise<TaskPage> {
    if (dossierIds.length === 0) {
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize };
    }
    const filters: Prisma.TaskWhereInput[] = [{ dossierId: { in: [...dossierIds] } }];
    if (query.status) filters.push({ status: query.status });
    if (query.priority) filters.push({ priority: query.priority });
    if (query.assignedMembershipId) {
      filters.push({ assignedMembershipId: query.assignedMembershipId });
    }
    if (query.from) filters.push({ dueAt: { gte: query.from } });
    if (query.to) filters.push({ dueAt: { lt: query.to } });
    if (query.onlyOverdue) filters.push({ status: "PENDING", dueAt: { lt: now } });
    const where: Prisma.TaskWhereInput = { AND: filters };
    const [items, total] = await Promise.all([
      tx.task.findMany({
        where,
        select: TASK_SELECT,
        orderBy: [{ dueAt: "asc" }, { id: "asc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      tx.task.count({ where }),
    ]);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  private async load(
    tx: Prisma.TransactionClient,
    context: TaskContext,
    taskId: string,
  ): Promise<
    | {
        status: "OK";
        task: Prisma.TaskGetPayload<{
          select: typeof TASK_STATE_SELECT & { version: true };
        }>;
      }
    | { status: "NOT_FOUND" }
  > {
    const task = await tx.task.findFirst({
      where: { id: taskId },
      select: { ...TASK_STATE_SELECT, version: true },
    });
    if (!task || !(await this.canAccessDossier(tx, context, task.dossierId))) {
      return { status: "NOT_FOUND" };
    }
    return { status: "OK", task };
  }

  private async canAccessDossier(
    tx: Prisma.TransactionClient,
    context: TaskContext,
    dossierId: string,
    now?: Date,
  ): Promise<boolean> {
    return this.dossierAccess.canAccess(
      tx,
      context.actorSubject,
      context.actorMembershipId,
      dossierId,
      now,
    );
  }

  private async isActiveMembership(
    tx: Prisma.TransactionClient,
    membershipId: string,
  ): Promise<boolean> {
    return (
      (await tx.membership.findFirst({
        where: { id: membershipId, status: "ACTIVE", deletedAt: null },
        select: { id: true },
      })) !== null
    );
  }
}
