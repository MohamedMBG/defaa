import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

import { apiClient } from "./client";
import {
  archiveDossier,
  createDossierAccessRule,
  getDossier,
  listDossierAccessRules,
  listDossiers,
  revokeDossierAccessRule,
  updateDossierAccessRule,
} from "./dossiers";

const mockedGet = vi.mocked(apiClient.get);
const mockedPost = vi.mocked(apiClient.post);
const mockedPatch = vi.mocked(apiClient.patch);
const mockedDelete = vi.mocked(apiClient.delete);

const emptyPage = { items: [], total: 0, page: 1, pageSize: 25 };

beforeEach(() => {
  mockedGet.mockReset();
  mockedGet.mockResolvedValue(emptyPage);
});

describe("listDossiers — query-string serialization", () => {
  it("always sends page and pageSize", async () => {
    await listDossiers({ page: 2, pageSize: 25 });
    expect(mockedGet).toHaveBeenCalledWith("/dossiers?page=2&pageSize=25", undefined);
  });

  it("includes search only when provided", async () => {
    await listDossiers({ search: "علوي", page: 1, pageSize: 25 });
    const [path] = mockedGet.mock.calls[0]!;
    expect(decodeURIComponent(path as string)).toContain("search=علوي");
  });

  it("omits search when absent", async () => {
    await listDossiers({ page: 1, pageSize: 25 });
    expect(mockedGet.mock.calls[0]![0]).not.toContain("search=");
  });

  it("includes status only when provided", async () => {
    await listDossiers({ status: "ACTIVE", page: 1, pageSize: 25 });
    expect(mockedGet.mock.calls[0]![0]).toContain("status=ACTIVE");
  });

  it("includes category only when provided", async () => {
    await listDossiers({ category: "CIVIL", page: 1, pageSize: 25 });
    expect(mockedGet.mock.calls[0]![0]).toContain("category=CIVIL");
  });

  it("includes includeArchived only when true", async () => {
    await listDossiers({ page: 1, pageSize: 25, includeArchived: true });
    expect(mockedGet.mock.calls[0]![0]).toContain("includeArchived=true");
  });

  it("omits includeArchived when false", async () => {
    await listDossiers({ page: 1, pageSize: 25, includeArchived: false });
    expect(mockedGet.mock.calls[0]![0]).not.toContain("includeArchived");
  });

  it("passes the search AbortSignal through to the API client", async () => {
    const controller = new AbortController();
    await listDossiers({ page: 1, pageSize: 25 }, controller.signal);
    expect(mockedGet.mock.calls[0]![1]).toBe(controller.signal);
  });
});

describe("listDossiers — response parsing", () => {
  it("parses a well-formed page and coerces date fields", async () => {
    mockedGet.mockResolvedValue({
      items: [
        {
          id: "11111111-1111-1111-8111-111111111111",
          internalReference: "REF-1",
          courtReference: null,
          title: "نزاع عقاري",
          category: "REAL_ESTATE",
          stage: "PLEADING",
          status: "ACTIVE",
          court: "المحكمة الابتدائية بالرباط",
          city: "الرباط",
          chamber: null,
          openedAt: "2026-01-01T00:00:00.000Z",
          nextActionText: "إيداع مذكرة جوابية",
          nextActionAt: "2026-02-01T00:00:00.000Z",
          isRestricted: false,
          notes: null,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 25,
    });

    const result = await listDossiers({ page: 1, pageSize: 25 });
    expect(result.items[0]!.title).toBe("نزاع عقاري");
    expect(result.items[0]!.openedAt).toBeInstanceOf(Date);
    expect(result.total).toBe(1);
  });

  it("rejects a response with a fabricated field not in the real contract", async () => {
    mockedGet.mockResolvedValue({
      items: [
        {
          id: "11111111-1111-1111-8111-111111111111",
          internalReference: "REF-1",
          courtReference: null,
          title: "x",
          category: "not-a-real-category",
          stage: "PLEADING",
          status: "ACTIVE",
          court: null,
          city: null,
          chamber: null,
          openedAt: null,
          nextActionText: null,
          nextActionAt: null,
          isRestricted: false,
          notes: null,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 25,
    });

    await expect(listDossiers({ page: 1, pageSize: 25 })).rejects.toBeTruthy();
  });
});

describe("getDossier", () => {
  it("requests the dossier by id and passes the AbortSignal through", async () => {
    const controller = new AbortController();
    mockedGet.mockResolvedValue({
      id: "11111111-1111-1111-8111-111111111111",
      internalReference: "REF-1",
      courtReference: null,
      title: "نزاع عقاري",
      category: "REAL_ESTATE",
      stage: "PLEADING",
      status: "ACTIVE",
      court: null,
      city: null,
      chamber: null,
      openedAt: null,
      nextActionText: null,
      nextActionAt: null,
      isRestricted: false,
      notes: null,
    });

    const result = await getDossier("11111111-1111-1111-8111-111111111111", controller.signal);

    expect(mockedGet).toHaveBeenCalledWith(
      "/dossiers/11111111-1111-1111-8111-111111111111",
      controller.signal,
    );
    expect(result.title).toBe("نزاع عقاري");
  });

  it("rejects a response with a fabricated field not in the real contract", async () => {
    mockedGet.mockResolvedValue({
      id: "11111111-1111-1111-8111-111111111111",
      internalReference: "REF-1",
      courtReference: null,
      title: "x",
      category: "CIVIL",
      stage: "PLEADING",
      status: "not-a-real-status",
      court: null,
      city: null,
      chamber: null,
      openedAt: null,
      nextActionText: null,
      nextActionAt: null,
      isRestricted: false,
      notes: null,
    });

    await expect(getDossier("11111111-1111-1111-8111-111111111111")).rejects.toBeTruthy();
  });
});

describe("archiveDossier", () => {
  it("sends DELETE to the dossier path and resolves on the empty 204 body", async () => {
    mockedDelete.mockReset();
    mockedDelete.mockResolvedValue(undefined);

    await expect(archiveDossier("11111111-1111-1111-8111-111111111111")).resolves.toBeUndefined();
    expect(mockedDelete).toHaveBeenCalledWith("/dossiers/11111111-1111-1111-8111-111111111111");
  });

  it("propagates the API failure instead of reporting a removal that did not happen", async () => {
    mockedDelete.mockReset();
    mockedDelete.mockRejectedValue(new Error("403"));

    await expect(archiveDossier("11111111-1111-1111-8111-111111111111")).rejects.toBeTruthy();
  });
});

describe("dossier access rules", () => {
  const dossierId = "11111111-1111-1111-8111-111111111111";
  const membershipId = "22222222-2222-2222-8222-222222222222";
  const rule = {
    id: "33333333-3333-3333-8333-333333333333",
    dossierId,
    membershipId,
    effect: "DENY",
    reason: "ملف سري",
    validFrom: null,
    validUntil: null,
    createdAt: "2026-09-01T00:00:00.000Z",
    isEffective: true,
  };

  it("uses the dossier-scoped, audited rule endpoints", async () => {
    const controller = new AbortController();
    mockedGet.mockResolvedValue([rule]);
    mockedPost.mockResolvedValue(rule);
    mockedPatch.mockResolvedValue({ ...rule, effect: "ALLOW" });
    mockedDelete.mockResolvedValue(undefined);

    await expect(listDossierAccessRules(dossierId, controller.signal)).resolves.toHaveLength(1);
    await createDossierAccessRule(dossierId, {
      membershipId,
      effect: "DENY",
      reason: "ملف سري",
    });
    await updateDossierAccessRule(dossierId, rule.id, { effect: "ALLOW" });
    await revokeDossierAccessRule(dossierId, rule.id);

    expect(mockedGet).toHaveBeenCalledWith(
      `/dossiers/${dossierId}/access-rules`,
      controller.signal,
    );
    expect(mockedPost).toHaveBeenCalledWith(`/dossiers/${dossierId}/access-rules`, {
      membershipId,
      effect: "DENY",
      reason: "ملف سري",
    });
    expect(mockedPatch).toHaveBeenCalledWith(`/dossiers/${dossierId}/access-rules/${rule.id}`, {
      effect: "ALLOW",
    });
    expect(mockedDelete).toHaveBeenCalledWith(`/dossiers/${dossierId}/access-rules/${rule.id}`);
  });

  it("rejects an invalid access-rule response", async () => {
    mockedGet.mockResolvedValue([{ ...rule, effect: "MAYBE" }]);
    await expect(listDossierAccessRules(dossierId)).rejects.toBeTruthy();
  });
});
