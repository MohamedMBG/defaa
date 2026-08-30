import { afterEach, describe, expect, it, vi } from "vitest";

import { completeTask, createTask, listDossierTasks, listTasks, reopenTask } from "./tasks";

const UUID = "10000000-0000-4000-8000-000000000001";
const DOSSIER_ID = "20000000-0000-4000-8000-000000000002";

const row = {
  id: UUID,
  dossierId: DOSSIER_ID,
  title: "إعداد المذكرة",
  description: null,
  priority: "HIGH",
  dueAt: "2026-10-01T10:00:00.000Z",
  status: "PENDING",
  assignedMembershipId: null,
  completedAt: null,
  cancelledAt: null,
  cancelReason: null,
  createdAt: "2026-09-01T10:00:00.000Z",
  updatedAt: "2026-09-01T10:00:00.000Z",
};

afterEach(() => vi.restoreAllMocks());

describe("task API", () => {
  it("serializes filters and converts response timestamps to Date", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ items: [row], total: 1, page: 1, pageSize: 25 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const result = await listTasks({
      status: "PENDING",
      assignedMembershipId: UUID,
      page: 1,
      pageSize: 25,
    });
    expect(fetchMock.mock.calls[0]?.[0]).toContain("status=PENDING");
    expect(fetchMock.mock.calls[0]?.[0]).toContain(`assignedMembershipId=${UUID}`);
    expect(result.items[0]?.dueAt).toBeInstanceOf(Date);
  });

  it("uses the dossier-scoped route without duplicating dossierId", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ items: [], total: 0, page: 1, pageSize: 25 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await listDossierTasks(DOSSIER_ID, { page: 1, pageSize: 25 });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/v1/dossiers/${DOSSIER_ID}/tasks?page=1&pageSize=25`,
    );
  });

  it("serializes create dates and cannot send lifecycle fields through its type", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(row), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await createTask({
      dossierId: DOSSIER_ID,
      title: "إعداد المذكرة",
      priority: "HIGH",
      dueAt: new Date("2026-10-01T10:00:00.000Z"),
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      dossierId: DOSSIER_ID,
      dueAt: "2026-10-01T10:00:00.000Z",
    });
  });

  it("uses dedicated completion and reopening endpoints", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify(row), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    await completeTask(UUID);
    await reopenTask(UUID, { reason: "إعادة الفتح للتصحيح" });
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      `/api/v1/tasks/${UUID}/complete`,
      `/api/v1/tasks/${UUID}/reopen`,
    ]);
  });

  it("rejects a malformed server response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ items: [{ ...row, status: "DONE" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(listTasks({ page: 1, pageSize: 25 })).rejects.toThrow();
  });
});
