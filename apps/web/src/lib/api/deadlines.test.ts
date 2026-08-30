import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));

import { apiClient } from "./client";
import {
  cancelDeadline,
  completeDeadline,
  createDeadline,
  getDeadline,
  listDeadlines,
  listDossierDeadlines,
  rescheduleDeadline,
  updateDeadline,
  verifyDeadline,
} from "./deadlines";

const mockedGet = vi.mocked(apiClient.get);
const mockedPost = vi.mocked(apiClient.post);
const mockedPatch = vi.mocked(apiClient.patch);

const DOSSIER_ID = "22222222-2222-2222-2222-222222222222";
const DEADLINE_ID = "11111111-1111-1111-1111-111111111111";
const MEMBERSHIP_ID = "44444444-4444-4444-4444-444444444444";

/** The exact `DeadlineSummary` the API answers with — and no `isOverdue` field. */
function deadlineBody(overrides: Record<string, unknown> = {}) {
  return {
    id: DEADLINE_ID,
    dossierId: DOSSIER_ID,
    title: "أجل الاستئناف",
    kind: "APPEAL",
    dueAt: "2026-10-01T00:00:00.000Z",
    isCritical: true,
    status: "PENDING",
    completedAt: null,
    cancelledAt: null,
    cancelReason: null,
    verifiedAt: null,
    responsibleMembershipId: null,
    emails: [],
    notes: null,
    ...overrides,
  };
}

const emptyPage = { items: [], total: 0, page: 1, pageSize: 25 };

beforeEach(() => {
  mockedGet.mockReset();
  mockedPost.mockReset();
  mockedPatch.mockReset();
  mockedGet.mockResolvedValue(emptyPage);
});

describe("listDeadlines — query-string serialization", () => {
  it("always sends page and pageSize", async () => {
    await listDeadlines({ page: 2, pageSize: 25 });
    expect(mockedGet).toHaveBeenCalledWith("/deadlines?page=2&pageSize=25", undefined);
  });

  it("sends the window as ISO instants, from inclusive and to exclusive", async () => {
    await listDeadlines({
      from: new Date("2026-08-17T00:00:00.000Z"),
      to: new Date("2026-08-24T00:00:00.000Z"),
      page: 1,
      pageSize: 100,
    });
    const path = decodeURIComponent(mockedGet.mock.calls[0]![0] as string);
    expect(path).toContain("from=2026-08-17T00:00:00.000Z");
    expect(path).toContain("to=2026-08-24T00:00:00.000Z");
  });

  it("includes status, kind and responsible member only when provided", async () => {
    await listDeadlines({
      status: "PENDING",
      kind: "APPEAL",
      responsibleMembershipId: MEMBERSHIP_ID,
      page: 1,
      pageSize: 25,
    });
    const path = mockedGet.mock.calls[0]![0] as string;
    expect(path).toContain("status=PENDING");
    expect(path).toContain("kind=APPEAL");
    expect(path).toContain(`responsibleMembershipId=${MEMBERSHIP_ID}`);
  });

  it("includes onlyOverdue only when true", async () => {
    await listDeadlines({ onlyOverdue: true, page: 1, pageSize: 25 });
    expect(mockedGet.mock.calls[0]![0]).toContain("onlyOverdue=true");
  });

  it("omits onlyOverdue when false", async () => {
    await listDeadlines({ onlyOverdue: false, page: 1, pageSize: 25 });
    expect(mockedGet.mock.calls[0]![0]).not.toContain("onlyOverdue");
  });

  it("passes the AbortSignal through to the API client", async () => {
    const controller = new AbortController();
    await listDeadlines({ page: 1, pageSize: 25 }, controller.signal);
    expect(mockedGet.mock.calls[0]![1]).toBe(controller.signal);
  });
});

describe("listDossierDeadlines", () => {
  it("puts the dossier in the path and never repeats it in the query", async () => {
    await listDossierDeadlines(DOSSIER_ID, { page: 1, pageSize: 25 });
    const path = mockedGet.mock.calls[0]![0] as string;
    expect(path.startsWith(`/dossiers/${DOSSIER_ID}/deadlines?`)).toBe(true);
    expect(path).not.toContain("dossierId=");
  });
});

describe("listDeadlines — response parsing", () => {
  it("parses a well-formed page and coerces every date field", async () => {
    mockedGet.mockResolvedValue({
      items: [deadlineBody({ verifiedAt: "2026-09-20T10:00:00.000Z" })],
      total: 1,
      page: 1,
      pageSize: 25,
    });

    const result = await listDeadlines({ page: 1, pageSize: 25 });
    expect(result.items[0]!.dueAt).toBeInstanceOf(Date);
    expect(result.items[0]!.verifiedAt).toBeInstanceOf(Date);
    expect(result.items[0]!.emails).toEqual([]);
    expect(result.items[0]!.title).toBe("أجل الاستئناف");
  });

  it("keeps a null date null instead of coercing it to the epoch", async () => {
    mockedGet.mockResolvedValue({ items: [deadlineBody()], total: 1, page: 1, pageSize: 25 });
    const result = await listDeadlines({ page: 1, pageSize: 25 });
    expect(result.items[0]!.completedAt).toBeNull();
    expect(result.items[0]!.verifiedAt).toBeNull();
  });

  it("rejects a status outside the real contract, including a dismissal", async () => {
    mockedGet.mockResolvedValue({
      items: [deadlineBody({ status: "DISMISSED" })],
      total: 1,
      page: 1,
      pageSize: 25,
    });
    await expect(listDeadlines({ page: 1, pageSize: 25 })).rejects.toBeTruthy();
  });

  it("rejects a kind outside the real contract", async () => {
    mockedGet.mockResolvedValue({
      items: [deadlineBody({ kind: "HEARING" })],
      total: 1,
      page: 1,
      pageSize: 25,
    });
    await expect(listDeadlines({ page: 1, pageSize: 25 })).rejects.toBeTruthy();
  });
});

describe("getDeadline", () => {
  it("requests the deadline by id and passes the AbortSignal through", async () => {
    const controller = new AbortController();
    mockedGet.mockResolvedValue(deadlineBody());
    const deadline = await getDeadline(DEADLINE_ID, controller.signal);
    expect(mockedGet).toHaveBeenCalledWith(`/deadlines/${DEADLINE_ID}`, controller.signal);
    expect(deadline.id).toBe(DEADLINE_ID);
  });
});

describe("write operations", () => {
  it("creates with the dossier beside the create fields and an ISO date", async () => {
    mockedPost.mockResolvedValue(deadlineBody());
    await createDeadline({
      dossierId: DOSSIER_ID,
      title: "أجل الاستئناف",
      kind: "APPEAL",
      dueAt: new Date("2026-10-01T00:00:00.000Z"),
      isCritical: true,
      emails: ["lawyer@example.invalid"],
    });

    expect(mockedPost).toHaveBeenCalledWith("/deadlines", {
      dossierId: DOSSIER_ID,
      title: "أجل الاستئناف",
      kind: "APPEAL",
      dueAt: "2026-10-01T00:00:00.000Z",
      isCritical: true,
      emails: ["lawyer@example.invalid"],
    });
  });

  it("keeps an explicit null responsible member, which hands the deadline back to the team", async () => {
    mockedPatch.mockResolvedValue(deadlineBody());
    await updateDeadline(DEADLINE_ID, { responsibleMembershipId: null });
    expect(mockedPatch).toHaveBeenCalledWith(`/deadlines/${DEADLINE_ID}`, {
      responsibleMembershipId: null,
    });
  });

  it("completes through the dedicated endpoint", async () => {
    mockedPost.mockResolvedValue(
      deadlineBody({ status: "COMPLETED", completedAt: "2026-09-30T09:00:00.000Z" }),
    );
    const deadline = await completeDeadline(DEADLINE_ID, { note: "وصل الإيداع رقم 120" });
    expect(mockedPost).toHaveBeenCalledWith(`/deadlines/${DEADLINE_ID}/complete`, {
      note: "وصل الإيداع رقم 120",
    });
    expect(deadline.status).toBe("COMPLETED");
    expect(deadline.completedAt).toBeInstanceOf(Date);
  });

  it("cancels with the reason the contract requires", async () => {
    mockedPost.mockResolvedValue(
      deadlineBody({
        status: "CANCELLED",
        cancelledAt: "2026-09-30T09:00:00.000Z",
        cancelReason: "تم الصلح بين الطرفين",
      }),
    );
    const deadline = await cancelDeadline(DEADLINE_ID, { reason: "تم الصلح بين الطرفين" });
    expect(mockedPost).toHaveBeenCalledWith(`/deadlines/${DEADLINE_ID}/cancel`, {
      reason: "تم الصلح بين الطرفين",
    });
    expect(deadline.cancelReason).toBe("تم الصلح بين الطرفين");
  });

  it("reschedules with a new date and a reason, and the deadline stays pending", async () => {
    mockedPost.mockResolvedValue(deadlineBody({ dueAt: "2026-11-01T00:00:00.000Z" }));
    const deadline = await rescheduleDeadline(DEADLINE_ID, {
      dueAt: new Date("2026-11-01T00:00:00.000Z"),
      reason: "تمديد الأجل من المحكمة",
    });
    expect(mockedPost).toHaveBeenCalledWith(`/deadlines/${DEADLINE_ID}/reschedule`, {
      dueAt: "2026-11-01T00:00:00.000Z",
      reason: "تمديد الأجل من المحكمة",
    });
    expect(deadline.status).toBe("PENDING");
  });

  it("verifies with no body at all", async () => {
    mockedPost.mockResolvedValue(deadlineBody({ verifiedAt: "2026-09-21T09:00:00.000Z" }));
    const deadline = await verifyDeadline(DEADLINE_ID);
    expect(mockedPost).toHaveBeenCalledWith(`/deadlines/${DEADLINE_ID}/verify`);
    expect(deadline.verifiedAt).toBeInstanceOf(Date);
  });
});
