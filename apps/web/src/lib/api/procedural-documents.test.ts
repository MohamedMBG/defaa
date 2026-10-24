import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), getBlob: vi.fn() },
}));

import { apiClient } from "./client";
import {
  generateProceduralDocument,
  listProceduralDocuments,
  prepareProceduralDocument,
} from "./procedural-documents";

const mockedGet = vi.mocked(apiClient.get);
const mockedPost = vi.mocked(apiClient.post);

beforeEach(() => {
  mockedGet.mockReset();
  mockedPost.mockReset();
  mockedGet.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 });
});

describe("procedural document API client", () => {
  it("serializes the dossier history query", async () => {
    await listProceduralDocuments({
      dossierId: "11111111-1111-1111-8111-111111111111",
      page: 1,
      pageSize: 100,
    });
    expect(mockedGet).toHaveBeenCalledWith(
      "/procedural-documents?dossierId=11111111-1111-1111-8111-111111111111&page=1&pageSize=100",
      undefined,
    );
  });

  it("keeps preparation and generation on their deterministic endpoints", async () => {
    const input = {
      dossierId: "11111111-1111-1111-8111-111111111111",
      templateCode: "SERVICE_AND_EXECUTORY_COPY_REQUEST",
      targetPartyIds: [],
      overrides: [],
    };
    mockedPost.mockResolvedValue({ perParty: [], canGenerate: false });
    await prepareProceduralDocument(input);
    expect(mockedPost).toHaveBeenCalledWith("/procedural-documents/prepare", input, {
      signal: undefined,
    });

    mockedPost.mockResolvedValue({ documents: [] });
    await generateProceduralDocument({ ...input, acknowledgeWarnings: false });
    expect(mockedPost).toHaveBeenCalledWith("/procedural-documents", {
      ...input,
      acknowledgeWarnings: false,
    });
  });
});
