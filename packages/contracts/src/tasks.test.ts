import { describe, expect, it } from "vitest";

import {
  TASK_PAGE_SIZE_MAX,
  taskCancelSchema,
  taskCompleteSchema,
  taskCreateSchema,
  taskListQuerySchema,
  taskReopenSchema,
  taskUpdateSchema,
  taskUrgency,
} from "./tasks.js";

const membershipId = "11111111-1111-4111-8111-111111111111";
const dossierId = "22222222-2222-4222-8222-222222222222";

describe("task contracts", () => {
  it("creates a minimal pending-task payload with a stable default priority", () => {
    const parsed = taskCreateSchema.parse({ title: " إعداد المذكرة ", dueAt: "2026-09-01" });
    expect(parsed.title).toBe("إعداد المذكرة");
    expect(parsed.priority).toBe("MEDIUM");
    expect(parsed.dueAt).toBeInstanceOf(Date);
  });

  it("accepts an explicit assignee and priority", () => {
    expect(
      taskCreateSchema.parse({
        title: "مراجعة الوثائق",
        dueAt: "2026-09-01T10:00:00Z",
        priority: "HIGH",
        assignedMembershipId: membershipId,
      }).assignedMembershipId,
    ).toBe(membershipId);
  });

  it.each(["status", "completedAt", "cancelledAt", "cabinetId", "dossierId", "version"])(
    "rejects mass assignment of %s on create",
    (field) => {
      expect(
        taskCreateSchema.safeParse({ title: "مهمة", dueAt: "2026-09-01", [field]: dossierId })
          .success,
      ).toBe(false);
    },
  );

  it("requires at least one ordinary update field", () => {
    expect(taskUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("supports clearing description and assignee explicitly", () => {
    expect(taskUpdateSchema.parse({ description: null, assignedMembershipId: null })).toEqual({
      description: null,
      assignedMembershipId: null,
    });
  });

  it("keeps lifecycle fields out of ordinary updates", () => {
    expect(taskUpdateSchema.safeParse({ status: "COMPLETED" }).success).toBe(false);
  });

  it("allows an empty completion body but rejects unknown fields", () => {
    expect(taskCompleteSchema.parse({})).toEqual({});
    expect(taskCompleteSchema.safeParse({ completedBy: membershipId }).success).toBe(false);
  });

  it.each([taskCancelSchema, taskReopenSchema])(
    "requires a meaningful lifecycle reason",
    (schema) => {
      expect(schema.safeParse({ reason: "لا" }).success).toBe(false);
      expect(schema.parse({ reason: "سُجلت العملية عن طريق الخطأ" }).reason).toContain("العملية");
    },
  );

  it("provides bounded list defaults", () => {
    expect(taskListQuerySchema.parse({})).toMatchObject({
      page: 1,
      pageSize: 25,
      onlyOverdue: false,
    });
    expect(taskListQuerySchema.safeParse({ pageSize: TASK_PAGE_SIZE_MAX + 1 }).success).toBe(false);
  });

  it("rejects reversed ranges and settled overdue queries", () => {
    expect(taskListQuerySchema.safeParse({ from: "2026-09-02", to: "2026-09-01" }).success).toBe(
      false,
    );
    expect(taskListQuerySchema.safeParse({ onlyOverdue: true, status: "COMPLETED" }).success).toBe(
      false,
    );
  });

  it("accepts dossier and assignee filters", () => {
    expect(
      taskListQuerySchema.parse({ dossierId, assignedMembershipId: membershipId }),
    ).toMatchObject({ dossierId, assignedMembershipId: membershipId });
  });
});

describe("task urgency", () => {
  const now = new Date("2026-08-26T12:00:00Z");

  it("marks pending past work overdue", () => {
    expect(taskUrgency({ status: "PENDING", dueAt: new Date("2026-08-26T10:00:00Z") }, now)).toBe(
      "OVERDUE",
    );
  });

  it("uses the cabinet calendar day for due-today", () => {
    expect(taskUrgency({ status: "PENDING", dueAt: new Date("2026-08-26T18:00:00Z") }, now)).toBe(
      "DUE_TODAY",
    );
  });

  it("never reports settled work as urgent", () => {
    expect(taskUrgency({ status: "COMPLETED", dueAt: new Date("2026-08-01T00:00:00Z") }, now)).toBe(
      "SETTLED",
    );
  });
});
