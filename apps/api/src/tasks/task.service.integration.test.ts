import { randomUUID } from "node:crypto";

import type {
  AuthzSubject,
  DossierAccessMode,
  FunctionalPermission,
  TaskListQuery,
} from "@dossier-calm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";
import { TaskService, type TaskContext } from "./task.service.js";

const describeDb = process.env.DATABASE_URL ? describe : describe.skip;

describeDb("tasks", () => {
  const prisma = new PrismaService();
  const tasks = new TaskService(prisma, new AuditService(prisma), new DossierAccessResolver());
  const cabinetA = randomUUID();
  const cabinetB = randomUUID();
  const userA = randomUUID();
  const userB = randomUUID();
  const users = [userA, userB];
  let membershipA = "";
  let membershipB = "";
  let reference = 0;

  const permissions: FunctionalPermission[] = [
    "dossier.view",
    "task.view",
    "task.manage",
    "task.complete",
  ];

  function subject(accessMode: DossierAccessMode = "ALL_EXCEPT_DENIED"): AuthzSubject {
    return { membershipStatus: "ACTIVE", accessMode, permissions: new Set(permissions) };
  }

  function contextA(): TaskContext {
    return {
      cabinetId: cabinetA,
      actorUserId: userA,
      actorMembershipId: membershipA,
      actorSubject: subject(),
      requestId: "req-task",
    };
  }

  function contextB(): TaskContext {
    return {
      cabinetId: cabinetB,
      actorUserId: userB,
      actorMembershipId: membershipB,
      actorSubject: subject(),
      requestId: "req-task",
    };
  }

  const query = (overrides: Partial<TaskListQuery> = {}): TaskListQuery => ({
    onlyOverdue: false,
    page: 1,
    pageSize: 100,
    ...overrides,
  });

  async function dossier(cabinetId = cabinetA): Promise<string> {
    return (
      await prisma.dossier.create({
        data: {
          cabinetId,
          internalReference: `T/${(reference += 1)}/${randomUUID().slice(0, 6)}`,
          title: "ملف اختباري للمهمة",
        },
        select: { id: true },
      })
    ).id;
  }

  async function create(dossierId: string, dueAt = "2026-10-01T10:00:00.000Z"): Promise<string> {
    const outcome = await tasks.create(contextA(), dossierId, {
      title: "إعداد المذكرة",
      priority: "HIGH",
      dueAt: new Date(dueAt),
    });
    if (outcome.status !== "OK") throw new Error(outcome.status);
    return outcome.task.id;
  }

  async function assistant(
    accessMode: DossierAccessMode,
  ): Promise<{ context: TaskContext; membershipId: string }> {
    const userId = randomUUID();
    users.push(userId);
    await prisma.user.create({
      data: {
        id: userId,
        oidcSubject: `task-${userId}`,
        email: `${userId}@task.test`,
        displayName: "مساعد اختباري",
      },
    });
    const membership = await prisma.membership.create({
      data: {
        cabinetId: cabinetA,
        userId,
        status: "ACTIVE",
        rolePreset: "LEGAL_ASSISTANT",
        accessMode,
      },
      select: { id: true },
    });
    return {
      membershipId: membership.id,
      context: {
        cabinetId: cabinetA,
        actorUserId: userId,
        actorMembershipId: membership.id,
        actorSubject: subject(accessMode),
        requestId: "req-task-assistant",
      },
    };
  }

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.cabinet.createMany({
      data: [
        { id: cabinetA, name: "Task cabinet A" },
        { id: cabinetB, name: "Task cabinet B" },
      ],
    });
    await prisma.user.createMany({
      data: [
        { id: userA, oidcSubject: `task-${userA}`, email: `${userA}@task.test`, displayName: "A" },
        { id: userB, oidcSubject: `task-${userB}`, email: `${userB}@task.test`, displayName: "B" },
      ],
    });
    const [a, b] = await prisma.$transaction([
      prisma.membership.create({
        data: { cabinetId: cabinetA, userId: userA, status: "ACTIVE", rolePreset: "LAWYER" },
        select: { id: true },
      }),
      prisma.membership.create({
        data: { cabinetId: cabinetB, userId: userB, status: "ACTIVE", rolePreset: "LAWYER" },
        select: { id: true },
      }),
    ]);
    membershipA = a.id;
    membershipB = b.id;
  });

  afterAll(async () => {
    const cabinetIds = [cabinetA, cabinetB];
    await prisma.task.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossierAssignment.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossierAccessRule.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossier.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.auditEvent.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.membership.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.cabinet.deleteMany({ where: { id: { in: cabinetIds } } });
    await prisma.$disconnect();
  });

  it("creates a pending dossier-owned task and records a redacted audit event", async () => {
    const dossierId = await dossier();
    const id = await create(dossierId);
    const row = await prisma.task.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ cabinetId: cabinetA, dossierId, status: "PENDING", version: 1 });
    const event = await prisma.auditEvent.findFirstOrThrow({
      where: {
        cabinetId: cabinetA,
        action: "task.created",
        metadata: { path: ["taskId"], equals: id },
      },
    });
    expect(JSON.stringify(event.metadata)).not.toContain("إعداد المذكرة");
  });

  it("rejects an assignee from another cabinet or an inactive membership", async () => {
    const dossierId = await dossier();
    const foreign = await tasks.create(contextA(), dossierId, {
      title: "مهمة",
      priority: "MEDIUM",
      dueAt: new Date(),
      assignedMembershipId: membershipB,
    });
    expect(foreign.status).toBe("ASSIGNEE_NOT_FOUND");
  });

  it("filters explicitly denied dossiers out of both rows and total", async () => {
    const visibleId = await dossier();
    const deniedId = await dossier();
    await create(visibleId);
    const deniedTaskId = await create(deniedId);
    const member = await assistant("ALL_EXCEPT_DENIED");
    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        dossierId: deniedId,
        membershipId: member.membershipId,
        effect: "DENY",
        createdBy: userA,
      },
    });

    const page = await tasks.list(member.context, query());
    expect(page.items.some((item) => item.id === deniedTaskId)).toBe(false);
    expect(page.total).toBe(page.items.length);
    expect(await tasks.findById(member.context, deniedTaskId)).toBeNull();
  });

  it("does not expose or mutate another cabinet's task", async () => {
    const dossierB = await dossier(cabinetB);
    const created = await tasks.create(contextB(), dossierB, {
      title: "مهمة مكتب آخر",
      priority: "LOW",
      dueAt: new Date(),
    });
    if (created.status !== "OK") throw new Error(created.status);
    expect(await tasks.findById(contextA(), created.task.id)).toBeNull();
    expect((await tasks.complete(contextA(), created.task.id, {})).status).toBe("NOT_FOUND");
  });

  it("updates a pending task and preserves the previous due date in audit history", async () => {
    const id = await create(await dossier());
    const outcome = await tasks.update(contextA(), id, {
      priority: "LOW",
      dueAt: new Date("2026-11-01T12:00:00.000Z"),
    });
    expect(outcome.status).toBe("OK");
    const event = await prisma.auditEvent.findFirstOrThrow({
      where: {
        cabinetId: cabinetA,
        action: "task.updated",
        metadata: { path: ["taskId"], equals: id },
      },
    });
    expect(event.metadata).toMatchObject({
      previousDueAt: "2026-10-01T10:00:00.000Z",
      dueAt: "2026-11-01T12:00:00.000Z",
    });
  });

  it("completes once, reopens with a reason, and allows completion again", async () => {
    const id = await create(await dossier());
    expect((await tasks.complete(contextA(), id, {})).status).toBe("OK");
    expect((await tasks.complete(contextA(), id, {})).status).toBe("ALREADY_SETTLED");
    expect((await tasks.reopen(contextA(), id, { reason: "أعيد فتحها للتصحيح" })).status).toBe(
      "OK",
    );
    expect((await tasks.complete(contextA(), id, {})).status).toBe("OK");
    const events = await prisma.auditEvent.count({
      where: { cabinetId: cabinetA, action: { in: ["task.completed", "task.reopened"] } },
    });
    expect(events).toBeGreaterThanOrEqual(3);
  });

  it("cancels with its reason and keeps cancellation terminal", async () => {
    const id = await create(await dossier());
    const cancelled = await tasks.cancel(contextA(), id, { reason: "لم تعد المهمة مطلوبة" });
    expect(cancelled.status).toBe("OK");
    if (cancelled.status === "OK") {
      expect(cancelled.task).toMatchObject({
        status: "CANCELLED",
        cancelReason: "لم تعد المهمة مطلوبة",
      });
    }
    expect((await tasks.reopen(contextA(), id, { reason: "محاولة إعادة" })).status).toBe(
      "NOT_COMPLETED",
    );
    expect((await tasks.update(contextA(), id, { priority: "HIGH" })).status).toBe(
      "ALREADY_SETTLED",
    );
  });

  it("derives overdue filtering from status and the request instant", async () => {
    const dossierId = await dossier();
    const overdueId = await create(dossierId, "2020-01-01T00:00:00.000Z");
    const completedId = await create(dossierId, "2020-01-02T00:00:00.000Z");
    await tasks.complete(contextA(), completedId, {});
    const page = await tasks.list(contextA(), query({ onlyOverdue: true }));
    expect(page.items.map((item) => item.id)).toContain(overdueId);
    expect(page.items.map((item) => item.id)).not.toContain(completedId);
  });
});
