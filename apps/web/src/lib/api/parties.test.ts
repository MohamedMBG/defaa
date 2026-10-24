import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", () => ({ apiClient: { get: vi.fn(), post: vi.fn() } }));

import { apiClient } from "./client";
import { createParty, getParty, listDossierParties, listParties } from "./parties";

const mockedGet = vi.mocked(apiClient.get);
const mockedPost = vi.mocked(apiClient.post);

const emptyPage = { items: [], total: 0, page: 1, pageSize: 25 };

const PARTY_ID = "11111111-1111-1111-8111-111111111111";
const DOSSIER_ID = "22222222-2222-2222-8222-222222222222";
const CASE_PARTY_ID = "33333333-3333-3333-8333-333333333333";

beforeEach(() => {
  mockedGet.mockReset();
  mockedPost.mockReset();
  mockedGet.mockResolvedValue(emptyPage);
});

describe("listParties — query-string serialization", () => {
  it("always sends page and pageSize", async () => {
    await listParties({ page: 2, pageSize: 25 });
    expect(mockedGet).toHaveBeenCalledWith("/parties?page=2&pageSize=25", undefined);
  });

  it("includes search only when provided", async () => {
    await listParties({ search: "علوي", page: 1, pageSize: 25 });
    const [path] = mockedGet.mock.calls[0]!;
    expect(decodeURIComponent(path as string)).toContain("search=علوي");
  });

  it("omits search when absent", async () => {
    await listParties({ page: 1, pageSize: 25 });
    expect(mockedGet.mock.calls[0]![0]).not.toContain("search=");
  });

  it("includes type only when provided", async () => {
    await listParties({ type: "COMPANY", page: 1, pageSize: 25 });
    expect(mockedGet.mock.calls[0]![0]).toContain("type=COMPANY");
  });

  it("omits type when absent", async () => {
    await listParties({ page: 1, pageSize: 25 });
    expect(mockedGet.mock.calls[0]![0]).not.toContain("type=");
  });

  it("passes the search AbortSignal through to the API client", async () => {
    const controller = new AbortController();
    await listParties({ page: 1, pageSize: 25 }, controller.signal);
    expect(mockedGet.mock.calls[0]![1]).toBe(controller.signal);
  });

  it("requests a later page for server-side pagination", async () => {
    await listParties({ page: 3, pageSize: 10 });
    expect(mockedGet.mock.calls[0]![0]).toBe("/parties?page=3&pageSize=10");
  });
});

function partyRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PARTY_ID,
    type: "PERSON",
    displayName: "فاطمة الزهراء",
    nationalId: null,
    registrationNumber: null,
    iceNumber: null,
    legalRepresentative: null,
    phone: null,
    email: null,
    addressLine: null,
    city: null,
    notes: null,
    ...overrides,
  };
}

describe("createParty", () => {
  it("unwraps the API response envelope returned by POST /parties", async () => {
    mockedPost.mockResolvedValue({
      status: "OK",
      party: partyRow(),
      duplicates: [],
    });

    const result = await createParty({ type: "PERSON", displayName: "فاطمة الزهراء" });

    expect(mockedPost).toHaveBeenCalledWith("/parties", {
      type: "PERSON",
      displayName: "فاطمة الزهراء",
    });
    expect(result.displayName).toBe("فاطمة الزهراء");
  });
});

describe("listParties — response parsing", () => {
  it("parses a well-formed page", async () => {
    mockedGet.mockResolvedValue({ items: [partyRow()], total: 1, page: 1, pageSize: 25 });

    const result = await listParties({ page: 1, pageSize: 25 });
    expect(result.items[0]!.displayName).toBe("فاطمة الزهراء");
    expect(result.total).toBe(1);
  });

  it("accepts null optional fields rather than requiring undefined", async () => {
    mockedGet.mockResolvedValue({
      items: [partyRow({ phone: null, email: null, notes: null })],
      total: 1,
      page: 1,
      pageSize: 25,
    });

    const result = await listParties({ page: 1, pageSize: 25 });
    expect(result.items[0]!.phone).toBeNull();
  });

  it("rejects a response with a fabricated field not in the real contract", async () => {
    mockedGet.mockResolvedValue({
      items: [partyRow({ type: "not-a-real-type" })],
      total: 1,
      page: 1,
      pageSize: 25,
    });

    await expect(listParties({ page: 1, pageSize: 25 })).rejects.toBeTruthy();
  });
});

describe("getParty", () => {
  it("requests the party by id and passes the AbortSignal through", async () => {
    const controller = new AbortController();
    mockedGet.mockResolvedValue({ ...partyRow(), caseParties: [] });

    const result = await getParty(PARTY_ID, controller.signal);

    expect(mockedGet).toHaveBeenCalledWith(`/parties/${PARTY_ID}`, controller.signal);
    expect(result.displayName).toBe("فاطمة الزهراء");
  });

  it("parses flattened caseParties with null roleLabel and notes", async () => {
    mockedGet.mockResolvedValue({
      ...partyRow(),
      caseParties: [
        {
          id: CASE_PARTY_ID,
          dossierId: DOSSIER_ID,
          partyId: PARTY_ID,
          role: "DEFENDANT",
          roleLabel: null,
          isFirmClient: true,
          notes: null,
        },
      ],
    });

    const result = await getParty(PARTY_ID);
    expect(result.caseParties).toHaveLength(1);
    expect(result.caseParties[0]!.dossierId).toBe(DOSSIER_ID);
    expect(result.caseParties[0]!.roleLabel).toBeNull();
    expect(result.caseParties[0]!.isFirmClient).toBe(true);
  });

  it("never fetches a second page or filters caseParties client-side — the response is used as-is", async () => {
    mockedGet.mockResolvedValue({ ...partyRow(), caseParties: [] });
    await getParty(PARTY_ID);
    expect(mockedGet).toHaveBeenCalledTimes(1);
  });

  it("rejects a response with a fabricated field not in the real contract", async () => {
    mockedGet.mockResolvedValue({ ...partyRow(), caseParties: [], type: "not-a-real-type" });
    await expect(getParty(PARTY_ID)).rejects.toBeTruthy();
  });
});

describe("listDossierParties", () => {
  it("requests the dossier's parties by dossier UUID and passes the AbortSignal through", async () => {
    const controller = new AbortController();
    mockedGet.mockResolvedValue([]);

    await listDossierParties(DOSSIER_ID, controller.signal);

    expect(mockedGet).toHaveBeenCalledWith(`/dossiers/${DOSSIER_ID}/parties`, controller.signal);
  });

  it("parses the flattened displayName/type carried on the link, not a nested party object", async () => {
    mockedGet.mockResolvedValue([
      {
        id: CASE_PARTY_ID,
        dossierId: DOSSIER_ID,
        partyId: PARTY_ID,
        role: "PLAINTIFF",
        roleLabel: null,
        isFirmClient: false,
        notes: null,
        displayName: "شركة الأطلس",
        type: "COMPANY",
      },
    ]);

    const result = await listDossierParties(DOSSIER_ID);
    expect(result[0]!.displayName).toBe("شركة الأطلس");
    expect(result[0]!.type).toBe("COMPANY");
    expect((result[0] as unknown as { party?: unknown }).party).toBeUndefined();
  });

  it("rejects a row missing the flattened displayName/type", async () => {
    mockedGet.mockResolvedValue([
      {
        id: CASE_PARTY_ID,
        dossierId: DOSSIER_ID,
        partyId: PARTY_ID,
        role: "PLAINTIFF",
        roleLabel: null,
        isFirmClient: false,
        notes: null,
      },
    ]);

    await expect(listDossierParties(DOSSIER_ID)).rejects.toBeTruthy();
  });
});
