import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", () => ({ apiClient: { get: vi.fn() } }));

import { apiClient } from "./client";
import { listClients } from "./clients";

const mockedGet = vi.mocked(apiClient.get);

const emptyPage = { items: [], total: 0, page: 1, pageSize: 25 };

beforeEach(() => {
  mockedGet.mockReset();
  mockedGet.mockResolvedValue(emptyPage);
});

describe("listClients — query-string serialization", () => {
  it("always sends page and pageSize", async () => {
    await listClients({ page: 2, pageSize: 25 });
    expect(mockedGet).toHaveBeenCalledWith("/clients?page=2&pageSize=25", undefined);
  });

  it("includes search only when provided", async () => {
    await listClients({ search: "علوي", page: 1, pageSize: 25 });
    const [path] = mockedGet.mock.calls[0]!;
    expect(decodeURIComponent(path as string)).toContain("search=علوي");
  });

  it("omits search when absent", async () => {
    await listClients({ page: 1, pageSize: 25 });
    expect(mockedGet.mock.calls[0]![0]).not.toContain("search=");
  });

  it("includes status only when provided", async () => {
    await listClients({ status: "ACTIVE", page: 1, pageSize: 25 });
    expect(mockedGet.mock.calls[0]![0]).toContain("status=ACTIVE");
  });

  it("includes includeArchived only when true", async () => {
    await listClients({ page: 1, pageSize: 25, includeArchived: true });
    expect(mockedGet.mock.calls[0]![0]).toContain("includeArchived=true");
  });

  it("omits includeArchived when false", async () => {
    await listClients({ page: 1, pageSize: 25, includeArchived: false });
    expect(mockedGet.mock.calls[0]![0]).not.toContain("includeArchived");
  });

  it("passes the search AbortSignal through to the API client", async () => {
    const controller = new AbortController();
    await listClients({ page: 1, pageSize: 25 }, controller.signal);
    expect(mockedGet.mock.calls[0]![1]).toBe(controller.signal);
  });
});

describe("listClients — response parsing", () => {
  it("parses a well-formed page and coerces date fields", async () => {
    mockedGet.mockResolvedValue({
      items: [
        {
          id: "11111111-1111-1111-1111-111111111111",
          partyId: "22222222-2222-2222-2222-222222222222",
          reference: "REF-1",
          status: "ACTIVE",
          clientSince: "2026-01-01T00:00:00.000Z",
          notes: null,
          archivedAt: null,
          displayName: "فاطمة الزهراء",
          partyType: "PERSON",
        },
      ],
      total: 1,
      page: 1,
      pageSize: 25,
    });

    const result = await listClients({ page: 1, pageSize: 25 });
    expect(result.items[0]!.displayName).toBe("فاطمة الزهراء");
    expect(result.items[0]!.clientSince).toBeInstanceOf(Date);
    expect(result.total).toBe(1);
  });

  it("rejects a response with a fabricated field not in the real contract", async () => {
    mockedGet.mockResolvedValue({
      items: [
        {
          id: "11111111-1111-1111-1111-111111111111",
          partyId: "22222222-2222-2222-2222-222222222222",
          reference: null,
          status: "not-a-real-status",
          clientSince: null,
          notes: null,
          archivedAt: null,
          displayName: "x",
          partyType: "PERSON",
        },
      ],
      total: 1,
      page: 1,
      pageSize: 25,
    });

    await expect(listClients({ page: 1, pageSize: 25 })).rejects.toBeTruthy();
  });
});
