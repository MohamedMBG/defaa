import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));

import { apiClient } from "./client";
import {
  createHearing,
  getHearing,
  listDossierHearings,
  listHearings,
  recordHearingResult,
  updateHearing,
} from "./hearings";

const mockedGet = vi.mocked(apiClient.get);
const mockedPost = vi.mocked(apiClient.post);
const mockedPatch = vi.mocked(apiClient.patch);

const DOSSIER_ID = "22222222-2222-2222-2222-222222222222";
const HEARING_ID = "11111111-1111-1111-1111-111111111111";

/** The exact `HearingSummary` the API answers with — no extra field. */
function hearingBody(overrides: Record<string, unknown> = {}) {
  return {
    id: HEARING_ID,
    dossierId: DOSSIER_ID,
    scheduledAt: "2026-09-01T09:00:00.000Z",
    purpose: "PLEADING",
    purposeLabel: null,
    status: "SCHEDULED",
    court: "محكمة الاستئناف بالدار البيضاء",
    chamber: null,
    courtroom: null,
    judgePanel: null,
    notes: null,
    result: null,
    resultRecordedAt: null,
    nextHearingId: null,
    cancelledAt: null,
    cancelReason: null,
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

describe("listHearings — query-string serialization", () => {
  it("always sends page and pageSize", async () => {
    await listHearings({ page: 2, pageSize: 25 });
    expect(mockedGet).toHaveBeenCalledWith("/hearings?page=2&pageSize=25", undefined);
  });

  it("sends the calendar window as ISO instants, from inclusive and to exclusive", async () => {
    await listHearings({
      from: new Date("2026-08-17T00:00:00.000Z"),
      to: new Date("2026-08-24T00:00:00.000Z"),
      page: 1,
      pageSize: 100,
    });
    const path = decodeURIComponent(mockedGet.mock.calls[0]![0] as string);
    expect(path).toContain("from=2026-08-17T00:00:00.000Z");
    expect(path).toContain("to=2026-08-24T00:00:00.000Z");
  });

  it("omits from and to when the caller asks for no window", async () => {
    await listHearings({ page: 1, pageSize: 25 });
    expect(mockedGet.mock.calls[0]![0]).not.toContain("from=");
    expect(mockedGet.mock.calls[0]![0]).not.toContain("to=");
  });

  it("includes status and dossierId only when provided", async () => {
    await listHearings({ status: "SCHEDULED", dossierId: DOSSIER_ID, page: 1, pageSize: 25 });
    const path = mockedGet.mock.calls[0]![0] as string;
    expect(path).toContain("status=SCHEDULED");
    expect(path).toContain(`dossierId=${DOSSIER_ID}`);
  });

  it("passes the AbortSignal through to the API client", async () => {
    const controller = new AbortController();
    await listHearings({ page: 1, pageSize: 25 }, controller.signal);
    expect(mockedGet.mock.calls[0]![1]).toBe(controller.signal);
  });
});

describe("listDossierHearings", () => {
  it("puts the dossier in the path and never repeats it in the query", async () => {
    await listDossierHearings(DOSSIER_ID, { page: 1, pageSize: 25 });
    const path = mockedGet.mock.calls[0]![0] as string;
    expect(path.startsWith(`/dossiers/${DOSSIER_ID}/hearings?`)).toBe(true);
    expect(path).not.toContain("dossierId=");
  });
});

describe("listHearings — response parsing", () => {
  it("parses a well-formed page and coerces every date field", async () => {
    mockedGet.mockResolvedValue({
      items: [
        hearingBody({
          status: "HELD",
          result: "أُجّلت القضية للمداولة",
          resultRecordedAt: "2026-09-01T11:00:00.000Z",
        }),
      ],
      total: 1,
      page: 1,
      pageSize: 25,
    });

    const result = await listHearings({ page: 1, pageSize: 25 });
    expect(result.items[0]!.scheduledAt).toBeInstanceOf(Date);
    expect(result.items[0]!.resultRecordedAt).toBeInstanceOf(Date);
    expect(result.items[0]!.court).toBe("محكمة الاستئناف بالدار البيضاء");
    expect(result.total).toBe(1);
  });

  it("keeps a null date null instead of coercing it to the epoch", async () => {
    mockedGet.mockResolvedValue({ items: [hearingBody()], total: 1, page: 1, pageSize: 25 });
    const result = await listHearings({ page: 1, pageSize: 25 });
    expect(result.items[0]!.resultRecordedAt).toBeNull();
    expect(result.items[0]!.cancelledAt).toBeNull();
  });

  it("rejects a status outside the real contract", async () => {
    mockedGet.mockResolvedValue({
      items: [hearingBody({ status: "CONFIRMED" })],
      total: 1,
      page: 1,
      pageSize: 25,
    });
    await expect(listHearings({ page: 1, pageSize: 25 })).rejects.toBeTruthy();
  });

  it("rejects a purpose outside the real contract", async () => {
    mockedGet.mockResolvedValue({
      items: [hearingBody({ purpose: "APPOINTMENT" })],
      total: 1,
      page: 1,
      pageSize: 25,
    });
    await expect(listHearings({ page: 1, pageSize: 25 })).rejects.toBeTruthy();
  });

  it("rejects a response missing a field the endpoint really returns", async () => {
    const { court: _court, ...withoutCourt } = hearingBody();
    mockedGet.mockResolvedValue({ items: [withoutCourt], total: 1, page: 1, pageSize: 25 });
    await expect(listHearings({ page: 1, pageSize: 25 })).rejects.toBeTruthy();
  });
});

describe("getHearing", () => {
  it("requests the hearing by id and passes the AbortSignal through", async () => {
    const controller = new AbortController();
    mockedGet.mockResolvedValue(hearingBody());
    const hearing = await getHearing(HEARING_ID, controller.signal);
    expect(mockedGet).toHaveBeenCalledWith(`/hearings/${HEARING_ID}`, controller.signal);
    expect(hearing.id).toBe(HEARING_ID);
  });
});

describe("createHearing", () => {
  it("sends the dossier beside the create fields and serialises dates as ISO strings", async () => {
    mockedPost.mockResolvedValue(hearingBody());
    await createHearing({
      dossierId: DOSSIER_ID,
      scheduledAt: new Date("2026-09-01T09:00:00.000Z"),
      purpose: "PLEADING",
    });

    expect(mockedPost).toHaveBeenCalledWith("/hearings", {
      dossierId: DOSSIER_ID,
      scheduledAt: "2026-09-01T09:00:00.000Z",
      purpose: "PLEADING",
    });
  });
});

describe("updateHearing", () => {
  it("patches only the supplied fields", async () => {
    mockedPatch.mockResolvedValue(hearingBody({ courtroom: "قاعة 3" }));
    const hearing = await updateHearing(HEARING_ID, { courtroom: "قاعة 3" });
    expect(mockedPatch).toHaveBeenCalledWith(`/hearings/${HEARING_ID}`, { courtroom: "قاعة 3" });
    expect(hearing.courtroom).toBe("قاعة 3");
  });
});

describe("recordHearingResult", () => {
  it("parses the settled hearing and the follow-up sitting it scheduled", async () => {
    mockedPost.mockResolvedValue({
      hearing: hearingBody({ status: "POSTPONED", result: "تأجيل", nextHearingId: DOSSIER_ID }),
      followUpHearing: hearingBody({
        id: "33333333-3333-3333-3333-333333333333",
        scheduledAt: "2026-10-01T09:00:00.000Z",
      }),
    });

    const response = await recordHearingResult(HEARING_ID, {
      status: "POSTPONED",
      result: "تأجيل",
      nextHearingAt: new Date("2026-10-01T09:00:00.000Z"),
    });

    expect(mockedPost).toHaveBeenCalledWith(`/hearings/${HEARING_ID}/result`, {
      status: "POSTPONED",
      result: "تأجيل",
      nextHearingAt: "2026-10-01T09:00:00.000Z",
    });
    expect(response.followUpHearing?.scheduledAt).toBeInstanceOf(Date);
  });

  it("accepts a null follow-up, which is what an outcome scheduling none returns", async () => {
    mockedPost.mockResolvedValue({
      hearing: hearingBody({ status: "HELD", result: "انعقدت الجلسة" }),
      followUpHearing: null,
    });

    const response = await recordHearingResult(HEARING_ID, {
      status: "HELD",
      result: "انعقدت الجلسة",
    });
    expect(response.followUpHearing).toBeNull();
  });
});
